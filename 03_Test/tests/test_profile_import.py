import copy,hashlib,io,json,sys,unittest,warnings,zipfile,xml.etree.ElementTree as ET
from pathlib import Path
import openpyxl
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'public'))
import project_io,reports

def text_file(text):return io.BytesIO(text.encode('utf-8'))

def parse(text,**changes):
    source=text_file(text);inspection=project_io.inspect_import(source,'table.csv')
    options=dict(header_row=inspection['header_row'],mapping=inspection['mapping'],delimiter=inspection['delimiter'],decimal=inspection['decimal'],date_format='iso',profile_name='Base')
    options.update(changes)
    return project_io.parse_import(source,'table.csv',options)

def reference_tables():
    tables={name:[[None]*10 for _ in range(6)] for name in ['Run','Rules','GA','Components','BAU','Economics','Scenarios','Profiles']}
    settings={
        'Run':{'project_name':'Reference','study':'Simulate fixed sizes','scenario_method':'Optimize each scenario','time_step_h':.5,'project_lifetime_years':1,'profile_use':'Annualize period','calendar':'From profile','start_date':None,'pv_source':'From profile','grid_source':'From profile','price_mode':'Constant','buy_price':None,'sell_price':None,'priority_mode':'None','grid_export_limit_kW':0,'load_shed_penalty_eur_per_kWh':5,'include_load_shed_penalty_in_npv':True,'grid_emission_factor_kgCO2_per_kWh':0,'diesel_emission_factor_kgCO2_per_kWh':0,'accepted':False},
        'Rules':{'battery_fixed_c_rate':.5,'battery_charge_eff':.95,'battery_discharge_eff':.95,'initial_battery_soc_pct':50,'rule_min_soc_grid_available_pct':10,'rule_min_soc_blackout_pct':10,'rule_blackout_reserve_kWh':0,'rule_use_battery_when_grid_available':True,'rule_dispatch_order_grid_available':'battery,grid,diesel','rule_diesel_mode':'backup_only','blackout_period':'weekly','blackout_seed':42,'max_unserved_energy_kWh':0,'min_served_load_pct':100,'max_priority_unserved_pct':0},
        'GA':{'ga_population_size':28,'ga_generations':18,'ga_elite_count':2,'ga_mutation_rate':.14,'ga_tournament_size':3,'ga_seed':42},
    }
    for sheet,values in settings.items():
        for key,value in values.items():tables[sheet].append([key,value,None,None,None,key])
    for sheet in ['Components','BAU']:
        for key in project_io.KEYS:tables[sheet].append([key,0,0,'kW',0,0,'NONE',0,0,''])
        tables[sheet][8][1]='=B8*Rules!B7';tables[sheet][8][2]='=C8*Rules!B7'
    tables['Economics'].append([1,5,1,1,None,None,1,1,1])
    tables['Scenarios'].append([True,'Base','separate',0,0,0,0])
    # Prepared formula columns must not be interpreted as supplied demand.
    tables['Profiles'].append([None]*8+['=B7','',None,None])
    return tables

def set_reference(tables,key,value):
    for sheet in ['Run','Rules','GA']:
        for row in tables[sheet][6:]:
            if row[5]==key:row[1]=value;return
    raise KeyError(key)

def workbook_with_print_metadata(invalid=True,cell_error=False):
    w=openpyxl.Workbook();sheet=w.active;sheet.title='Profiles'
    sheet.append(['timestamp','load_kW']);sheet.append(['2027-01-01 00:00',2]);sheet.append(['2027-01-01 01:00',3])
    w.create_sheet('Lookup');binary=io.BytesIO();w.save(binary)
    ns={'m':'http://schemas.openxmlformats.org/spreadsheetml/2006/main'};prefix='{'+ns['m']+'}';output=io.BytesIO()
    with zipfile.ZipFile(binary) as source,zipfile.ZipFile(output,'w') as target:
        for info in source.infolist():
            raw=source.read(info.filename)
            if info.filename=='xl/workbook.xml':
                root=ET.fromstring(raw);names=root.find('m:definedNames',ns)
                if names is None:names=ET.SubElement(root,prefix+'definedNames')
                for name,value,scope in [('_xlnm.Print_Titles','#N/A' if invalid else "'Profiles'!$1:$1",'0'),('_xlnm.Print_Area','#N/A' if invalid else "'Profiles'!$A$1:$B$3",'0'),('_xlnm.Print_Titles',"'Lookup'!$1:$1",'1'),('BusinessInput',"'Profiles'!$B$2",None),('BrokenBusinessInput','#REF!',None)]:
                    attrs={'name':name}
                    if scope is not None:attrs['localSheetId']=scope
                    node=ET.SubElement(names,prefix+'definedName',attrs);node.text=value
                raw=ET.tostring(root)
            if cell_error and info.filename=='xl/worksheets/sheet1.xml':
                root=ET.fromstring(raw);cell=root.find(".//m:c[@r='B3']",ns);cell.attrib['t']='e';cell.find('m:v',ns).text='#DIV/0!'
                formula=ET.SubElement(cell,prefix+'f');formula.text='1/0';raw=ET.tostring(root)
            target.writestr(info,raw)
    return output

class ImportTests(unittest.TestCase):
    def test_decimal_comma_aliases_and_half_hour(self):
        out=parse('Data/ora;Potenza kW;Energia kWh\n31/12/2027 00:00;1,5;0,75\n31/12/2027 00:30;2,0;1,0\n',date_format='dmy')
        self.assertEqual(out['profiles'][0]['load_kW'],1.5)
        self.assertEqual(out['profiles'][0]['load_kWh'],.75)
        self.assertEqual(out['summary']['inferred_step'],.5)
        self.assertEqual(out['summary']['profiles'][0]['first'],'2027-12-31 00:00:00')

    def test_missing_values_remain_missing_and_zero_is_explicit(self):
        out=parse('timestamp;load_kW;grid_available\n2027-01-01 00:00;;0\n2027-01-01 01:00;0;1\n')
        self.assertIsNone(out['profiles'][0]['load_kW']);self.assertEqual(out['profiles'][0]['grid_available'],0)
        self.assertEqual(out['profiles'][1]['load_kW'],0)
        self.assertEqual(out['summary']['profiles'][0]['load_missing'],1)
        self.assertTrue(out['summary']['warnings'])

    def test_no_invented_time_for_one_column_profile(self):
        out=parse('load_kW\n1\n2\n3\n')
        self.assertEqual(len(out['profiles']),3);self.assertNotIn('timestamp',out['profiles'][0]);self.assertIsNone(out['summary']['inferred_step'])
        self.assertIn('timestamps',out['summary']['warnings'][0])

    def test_date_format_choice_changes_ambiguous_date_explicitly(self):
        raw='timestamp;load_kW\n02/03/2027 00:00;1\n02/03/2027 01:00;1\n'
        with self.assertRaisesRegex(ValueError,'selected format'):parse(raw)
        self.assertTrue(parse(raw,date_format='dmy')['profiles'][0]['timestamp'].startswith('2027-03-02'))
        self.assertTrue(parse(raw,date_format='mdy')['profiles'][0]['timestamp'].startswith('2027-02-03'))
        with self.assertRaisesRegex(ValueError,'local standard time'):parse('timestamp;load_kW\n2027-01-01T00:00:00Z;1\n')

    def test_duplicates_rejected_and_gaps_reported(self):
        with self.assertRaisesRegex(ValueError,'duplicate or reversed'):parse('timestamp;load_kW\n2027-01-01 00:00;1\n2027-01-01 00:00;2\n')
        out=parse('timestamp;load_kW\n2027-01-01 00:00;1\n2027-01-01 01:00;2\n2027-01-01 03:00;3\n')
        self.assertIsNone(out['summary']['inferred_step']);self.assertIn('irregular',out['summary']['warnings'][0])

    def test_mapping_and_header_are_explicit(self):
        source=text_file('A comment\nWhen;Demand\n2027-01-01 00:00;2\n2027-01-01 00:15;3\n')
        seen=project_io.inspect_import(source,'table.csv',header_row=2,delimiter='semicolon')
        self.assertEqual(seen['headers'],['When','Demand'])
        out=project_io.parse_import(source,'table.csv',dict(header_row=2,delimiter='semicolon',mapping={'timestamp':0,'load_kW':1},profile_name='Measured'))
        self.assertEqual(out['summary']['inferred_step'],.25);self.assertEqual(out['profiles'][0]['profile'],'Measured')
        with self.assertRaisesRegex(ValueError,'only once'):project_io.parse_import(source,'table.csv',dict(header_row=2,delimiter='semicolon',mapping={'timestamp':0,'load_kW':0},profile_name='Base'))
        with self.assertRaisesRegex(ValueError,'present in the table'):project_io.parse_import(source,'table.csv',dict(header_row=2,delimiter='semicolon',mapping={'load_kW':40},profile_name='Base'))

    def test_number_formats_do_not_cross_coerce(self):
        self.assertEqual(project_io._import_number('1.234,56','comma','Load'),1234.56)
        self.assertEqual(project_io._import_number('1,234.56','dot','Load'),1234.56)
        self.assertEqual(project_io._import_number(',5','comma','Load'),.5)
        self.assertEqual(project_io._import_number('.5','dot','Load'),.5)
        with self.assertRaisesRegex(ValueError,'decimal point'):project_io._import_number('1,5','dot','Load')
        with self.assertRaisesRegex(ValueError,'decimal comma'):project_io._import_number('1.5','comma','Load')

    def test_explicit_price_currency_is_not_lost(self):
        out=parse('load_kW;grid_price_eur_per_kWh\n1;0,125\n')
        self.assertEqual(out['source']['price_currencies'],{'grid_price':'EUR'})
        self.assertEqual(out['profiles'][0]['grid_price'],.125)

    def test_profile_only_workbook_and_sheet_selection(self):
        w=openpyxl.Workbook();w.active.title='Notes';w.active.append(['Read me'])
        data=w.create_sheet('Measured');data.append(['When','Average demand']);data.append(['2027-01-01 00:00',2]);data.append(['2027-01-01 01:00',3])
        binary=io.BytesIO();w.save(binary)
        seen=project_io.inspect_import(binary,'measurements.xlsx',sheet='Measured')
        self.assertEqual(seen['kind'],'profiles');self.assertEqual(seen['sheets'],['Notes','Measured'])
        out=project_io.parse_import(binary,'measurements.xlsx',dict(sheet='Measured',header_row=1,mapping={'timestamp':0,'load_kW':1},profile_name='Measured'))
        self.assertEqual(out['summary']['inferred_step'],1);self.assertEqual(len(out['profiles']),2)

    def test_invalid_print_metadata_is_ignored_with_visible_provenance(self):
        source=workbook_with_print_metadata();before=hashlib.sha256(source.getvalue()).hexdigest()
        with warnings.catch_warnings():
            warnings.simplefilter('ignore',UserWarning)
            with self.assertRaises(ValueError):openpyxl.load_workbook(source,read_only=True)
        seen=project_io.inspect_import(source,'profile.xlsx')
        self.assertEqual(len(seen['warnings']),2);self.assertTrue(all(isinstance(item,str) for item in seen['warnings']))
        self.assertTrue(all('original file were kept unchanged' in item for item in seen['warnings']))
        out=project_io.parse_import(source,'profile.xlsx',dict(mapping=seen['mapping'],header_row=seen['header_row'],profile_name='Base'))
        self.assertEqual([row['load_kW'] for row in out['profiles']],[2,3]);self.assertEqual(len(out['summary']['warnings']),2)
        self.assertEqual({item['name'] for item in out['source']['import_warnings']},{'_xlnm.Print_Area','_xlnm.Print_Titles'})
        loaded,notes=project_io._load_import_workbook(source,read_only=False,data_only=False)
        self.assertEqual(loaded.defined_names['BusinessInput'].attr_text,"'Profiles'!$B$2")
        self.assertEqual(loaded.defined_names['BrokenBusinessInput'].attr_text,'#REF!')
        self.assertEqual(loaded['Lookup'].print_title_rows,'$1:$1');loaded.close()
        self.assertEqual(hashlib.sha256(source.getvalue()).hexdigest(),before)

    def test_valid_print_metadata_is_preserved(self):
        loaded,notes=project_io._load_import_workbook(workbook_with_print_metadata(invalid=False),read_only=False)
        self.assertEqual(notes,[]);self.assertEqual(loaded['Profiles'].print_title_rows,'$1:$1')
        self.assertIn('$A$1:$B$3',str(loaded['Profiles'].print_area));loaded.close()

    def test_print_metadata_repair_does_not_hide_data_or_formula_errors(self):
        source=workbook_with_print_metadata(cell_error=True)
        loaded,_=project_io._load_import_workbook(source,read_only=True,data_only=False)
        self.assertEqual(loaded['Profiles']['B3'].value,'=1/0');loaded.close()
        loaded,_=project_io._load_import_workbook(source,read_only=True,data_only=True)
        self.assertEqual(loaded['Profiles']['B3'].value,'#DIV/0!');loaded.close()
        with self.assertRaisesRegex(ValueError,'Row 3, load_kW'):project_io.parse_import(source,'profile.xlsx',dict(mapping={'timestamp':0,'load_kW':1},header_row=1,profile_name='Base'))

    def test_bundled_site_workbook_is_a_project_not_a_profile(self):
        file=Path(__file__).resolve().parents[1]/'public/Engreen_Master.xlsx'
        seen=project_io.inspect_import(file,file.name)
        self.assertEqual(seen['kind'],'project');self.assertEqual(seen['project_format'],'Engreen site workbook')
        self.assertEqual(seen['summary']['intervals'],0)

    def test_reference_blank_profiles_and_mapped_assumptions(self):
        tables=reference_tables();p=project_io._reference_project(tables,'Reference.xlsx')
        self.assertEqual(p['profiles'],[]);self.assertIsNone(p['settings']['buy_price'])
        self.assertAlmostEqual(p['settings']['rte'],.9025);self.assertEqual(p['settings']['dod'],.9)
        self.assertEqual(p['settings']['max_unserved_pct'],0);self.assertEqual(p['settings']['step'],.5)
        self.assertEqual(p['settings']['startup_hours'],1);self.assertNotIn('model_kind',p['settings'])
        self.assertTrue(all(value is None for key,value in p['boq_rates'].items() if key not in ['75','76']))
        self.assertTrue(any(item['cell']=='Run!B7' and item['value']=='Reference' for item in p['reference_import']['provenance']))
        self.assertTrue(any(item['code']=='capital_costs' for item in p['reference_import']['compatibility']))

    def test_reference_incompatible_values_are_not_silently_mapped(self):
        tables=reference_tables()
        for key,value in [('battery_discharge_eff',.85),('rule_min_soc_blackout_pct',5),('include_load_shed_penalty_in_npv',False),('diesel_emission_factor_kgCO2_per_kWh',.8),('max_unserved_energy_kWh',100)]:set_reference(tables,key,value)
        p=project_io._reference_project(tables,'Reference.xlsx')
        for key in ['rte','dod','unserved_cost','diesel_emissions']:self.assertIsNone(p['settings'][key])
        self.assertEqual(p['reference_import']['parameters']['diesel_emission_factor_kgCO2_per_kWh'],.8)
        codes={item['code'] for item in p['reference_import']['compatibility']}
        self.assertTrue({'battery_efficiencies','battery_floors','unserved_financial_policy','diesel_emissions_units','absolute_unserved_target'}.issubset(codes))
        self.assertTrue(p['configuration']['emissions'])

    def test_reference_capacity_formulas_and_generator_units(self):
        tables=reference_tables();tables['Components'][7][1]=24;tables['Components'][7][2]=36
        tables['Components'][9][1]=10;tables['Components'][9][4]=400
        p=project_io._reference_project(tables,'Reference.xlsx')
        self.assertEqual(p['components']['power']['fixed'],12);self.assertEqual(p['components']['power']['max'],18)
        self.assertIsNone(p['settings']['diesel_pf']);self.assertEqual(p['components']['diesel']['fixed'],10)
        self.assertEqual(p['reference_import']['component_unit_costs']['components']['diesel'],400)
        self.assertTrue(any(x['code']=='diesel_equipment_pricing' for x in p['reference_import']['compatibility']))
        tables['Components'][6][1]='=10*2'
        p=project_io._reference_project(tables,'Reference.xlsx')
        self.assertIsNone(p['components']['pv']['fixed']);self.assertTrue(p['configuration']['components']['pv'])
        item=next(x for x in p['reference_import']['provenance'] if x['cell']=='Components!B7')
        self.assertEqual(item['value'],'=10*2');self.assertEqual(item['status'],'review')

    def test_large_provenance_roundtrip_in_chunks(self):
        p=project_io._reference_project(reference_tables(),'Reference.xlsx')
        p['reference_import']['original_detail']='= source note '+'é'*45000
        p['sources'].append(dict(kind='Long audit record',description='a'*40000))
        path=Path(__file__).resolve().parents[1]/'public/Engreen_Master.xlsx';w=openpyxl.load_workbook(path)
        reports.fill_inputs(w,copy.deepcopy(p));reports.save_input_metadata(w,p)
        binary=io.BytesIO();w.save(binary)
        self.assertLess(len(w['Methodology']['B42'].value),30000)
        self.assertTrue(all(len(row[2].value)<=30000 and row[2].data_type=='s' for row in w['Import metadata'].iter_rows(min_row=5,max_col=3)))
        imported=project_io.read_workbook(binary)
        self.assertEqual(imported['reference_import'],p['reference_import']);self.assertEqual(imported['sources'],p['sources'])
        self.assertEqual(imported['profiles'],[])

if __name__=='__main__':unittest.main()
