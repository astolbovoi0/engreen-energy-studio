"""Incremental IRR exports, editable flows and optional operating-state parity."""
import ast,copy,io,json,sys,unittest
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT/'public'))
import openpyxl,model,project_io,reports
from test_bau_objective import reference_project
from test_diesel_phases import ExcelValues,fixture

class CertificateValues(ExcelValues):
    def node(self,n):
        if isinstance(n,ast.Call) and n.func.id=='ABS':return abs(self.node(n.args[0]))
        return super().node(n)

def exported(p):
    result=model.run(p,log=lambda _:None)
    book=openpyxl.load_workbook(io.BytesIO(reports.export_workbook(ROOT/'public/Engreen_Master.xlsx',result)))
    return result,book,json.loads(book['Methodology']['B40'].value)

def reopened(book):
    stream=io.BytesIO();book.save(stream);stream.seek(0);return project_io.read_workbook(stream)

class InvestmentReturnReportTests(unittest.TestCase):
    def test_objective_choices_and_optional_controls_roundtrip(self):
        for objective,goals in [('Max IRR',None),('Multi-objective',['Max IRR','Max NPV','Min LCOE'])]:
            p=reference_project();p['settings']['objective']=objective
            if goals:p['settings']['pareto_objectives']=goals
            p['settings'].update(initial_soc_mode='Minimum plus reserve',annual_state_mode='Repeat initial state',reserve_design_enforced=True,reserve_extra_power_kW=15)
            book=openpyxl.load_workbook(ROOT/'public/Engreen_Master.xlsx');reports.fill_inputs(book,p);loaded=reopened(book)
            self.assertEqual(loaded['settings']['objective'],objective)
            if goals:self.assertEqual(loaded['settings']['pareto_objectives'],goals)
            for key,default in reports.OPTIONAL_OPERATING_DEFAULTS.items():self.assertEqual(loaded['settings'][key],p['settings'].get(key,default))
            address=reports.refs()['objective'].split('!')[1].replace('$','');sheet=book['Project']
            validations=[dv for dv in sheet.data_validations.dataValidation if address in dv]
            self.assertTrue(validations);self.assertTrue(all('Max IRR' in dv.formula1 for dv in validations))

    def test_incremental_flows_and_certified_rates_link_to_bau_and_invalidate_on_edit(self):
        result,book,maps=exported(reference_project());r=result['results'][0]['result'];calc=CertificateValues(book)
        self.assertEqual(r['irr_status'],'OK_UNIQUE');self.assertEqual(r['financial_irr_status'],'OK_UNIQUE')
        for i,(economic,financial) in enumerate(zip(r['incremental_cash_flows'],r['financial_incremental_cash_flows']),10):
            self.assertAlmostEqual(calc.value('Investment returns',f'D{i}'),economic,places=7)
            self.assertAlmostEqual(calc.value('Investment returns',f'G{i}'),financial,places=7)
        self.assertAlmostEqual(calc.value('Investment returns','D6'),r['irr'],places=9)
        self.assertAlmostEqual(calc.value('Investment returns','D7'),r['financial_irr'],places=9)
        bp_row=int(maps[0]['absolute_npv'].split('!H')[1])-2
        self.assertAlmostEqual(calc.value('Business Plan',f'H{bp_row}'),r['irr'],places=9)
        book['Components']['F7']=5;changed=CertificateValues(book)
        self.assertEqual(changed.value('Investment returns','E6'),'RERUN_REQUIRED');self.assertEqual(changed.value('Investment returns','D6'),'n.a.')
        self.assertEqual(changed.value('Business Plan',f'H{bp_row}'),'n.a.')

    def test_discounted_payback_appears_in_business_plan_and_links_to_editable_cash_flow(self):
        for bau in (True,False):
            p=reference_project()
            p['settings']['use_bau']=bau
            _,book,_=exported(p)
            bp=book['Business Plan']
            matches=[cell.row for cell in bp['F'] if cell.value=='Discounted PBP versus BAU [years]']
            self.assertEqual(len(matches),1)
            cell=bp[f'H{matches[0]}']
            if bau:
                flow=book['Cash Flow']
                rows=[item.row for item in flow['B'] if item.value=='Discounted payback vs BAU']
                self.assertEqual(len(rows),1)
                self.assertEqual(cell.value,f"='Cash Flow'!D{rows[0]}")
                eval_formula=CertificateValues(book)
                self.assertEqual(eval_formula.value('Business Plan',cell.coordinate),
                                 eval_formula.value('Cash Flow',f'D{rows[0]}'))
            else:
                self.assertEqual(cell.value,'BAU required')

    def test_missing_bau_and_undefined_returns_are_not_zero_or_absolute_irr(self):
        p=reference_project();p['settings']['use_bau']=False
        _,book,_=exported(p);calc=CertificateValues(book)
        self.assertEqual(calc.value('Investment returns','E6'),'NO_BAU_REFERENCE');self.assertEqual(calc.value('Investment returns','D6'),'n.a.')
        result,book,_=exported(reference_project(capex_pv=0));calc=CertificateValues(book)
        self.assertEqual(result['results'][0]['result']['irr_status'],'ZERO_INITIAL_INVESTMENT')
        self.assertEqual(calc.value('Investment returns','E6'),'ZERO_INITIAL_INVESTMENT');self.assertEqual(calc.value('Investment returns','D6'),'n.a.')

    def test_export_defaults_do_not_mutate_legacy_operating_settings(self):
        p=reference_project()
        for key in reports.OPTIONAL_OPERATING_DEFAULTS:p['settings'].pop(key,None)
        before=copy.deepcopy(p['settings']);book=openpyxl.load_workbook(ROOT/'public/Engreen_Master.xlsx');reports.fill_inputs(book,p)
        self.assertEqual(p['settings'],before)
        for key,value in reports.OPTIONAL_OPERATING_DEFAULTS.items():
            sheet,cell=reports.refs()[key].split('!');self.assertEqual(book[sheet.strip("'")][cell].value,value)

    def test_native_dispatch_matches_minimum_reserve_and_both_annual_state_policies(self):
        for mode in ['Continuous','Repeat initial state']:
            p=fixture(hours=4,initial_soc_mode='Minimum plus reserve',annual_state_mode=mode,reserve=8,dod=.8,rte=.81,life=2)
            p['years'].append({**p['years'][0],'year':2});result,book,maps=exported(p);r=result['results'][0]['result'];calc=CertificateValues(book)
            self.assertAlmostEqual(r['dispatch'][0]['soc_start'],12)
            for year,ranges in maps[0]['dispatch_ranges'].items():
                rows=[row for row in r['dispatch'] if row['year']==int(year)]
                for at,d in zip(range(ranges[0],ranges[1]+1),rows):
                    for column,key in [('M','soc_start'),('AF','soc_end'),('AB','discharge'),('AC','diesel'),('AU','diesel_startup_h'),('AX','diesel_ready'),('AY','diesel_delay_remaining_h')]:
                        self.assertAlmostEqual(calc.value('Energy',f'{column}{at}'),d[key],places=8,msg=f'{mode} {at} {key}')
            if mode=='Repeat initial state':self.assertAlmostEqual(r['dispatch'][4]['soc_start'],12)
            else:self.assertAlmostEqual(r['dispatch'][4]['soc_start'],r['dispatch'][3]['soc_end'])

    def test_native_bau_uses_technical_floor_without_project_reserve(self):
        p=fixture(hours=2,initial_soc_mode='Minimum plus reserve',reserve_design_enforced=True,reserve=8,dod=.8,rte=.81,use_bau=True)
        p['configuration']['bau_components'].update(battery=True,diesel=True,pv=False)
        for key,value in [('battery',20),('power',10),('diesel',20)]:p['bau_components'][key].update(fixed=value,optimize=False)
        result,book,maps=exported(p);entry=result['results'][0];calc=CertificateValues(book)
        self.assertAlmostEqual(entry['bau']['dispatch'][0]['soc_start'],4)
        # The BAU dispatch immediately follows the project's dispatch and a four-row gap.
        start=maps[0]['dispatch_ranges']['1'][1]+5
        for at,d in enumerate(entry['bau']['dispatch'],start):
            for column,key in [('M','soc_start'),('AF','soc_end'),('AB','discharge'),('AC','diesel')]:self.assertAlmostEqual(calc.value('Energy',f'{column}{at}'),d[key],places=8)

if __name__=='__main__':unittest.main()
