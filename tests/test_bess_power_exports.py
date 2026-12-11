"""The report and import preserve the project C-rate sizing policy."""
import copy
import io
import json
from pathlib import Path
import sys
import unittest

sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'public'))
import openpyxl
import annual_reports
import model
import project_io
import reports
from test_diesel_phases import fixture, ExcelValues

ROOT=Path(__file__).resolve().parents[1]

def workbook(result):
    return openpyxl.load_workbook(io.BytesIO(reports.export_workbook(ROOT/'public/Engreen_Master.xlsx',result)))

def set_setting(book,key,value):
    sheet,address=reports.refs()[key].split('!')
    book[sheet.strip("'")][address]=value

class BessPowerExportsTests(unittest.TestCase):
    def test_selected_power_always_follows_kwh_in_manual_and_scenario_reports(self):
        p=fixture(hours=2)
        p['settings'].update(c_rate=.25)
        p['scenarios'].append({**copy.deepcopy(p['scenarios'][0]),'name':'Other C-rate','changes':[{'target':'settings.c_rate','value':.75}]})
        original=model.run(p,log=lambda _:None)
        overrides={r['name']:{**r['result']['sizes'],'battery':12,'power':999} for r in original['results']}
        result=model.run(p,overrides,log=lambda _:None)
        book=workbook(result)
        maps=json.loads(book['Methodology']['B40'].value)
        for entry,mapping in zip(result['results'],maps):
            size=mapping['size_row'];power_row=size+2
            self.assertEqual(book['Energy'].cell(power_row,3).data_type,'f')
            book['Energy'].cell(size+1,3,16)
            self.assertAlmostEqual(ExcelValues(book).value('Energy',f'C{power_row}'),16*entry['inputs']['settings']['c_rate'])
        self.assertEqual(book['Components']['B9'].data_type,'f')
        self.assertEqual(book['Components']['C9'].data_type,'f')
        self.assertEqual(book['Components']['D9'].data_type,'f')
        self.assertFalse(book['Components']['E9'].value)
        stream=io.BytesIO();book.save(stream)
        restored=project_io.read_workbook(io.BytesIO(stream.getvalue()))
        self.assertEqual(restored['components']['power']['fixed'],p['components']['battery']['fixed']*.25)
        model.validate(restored)

    def test_legacy_independent_import_requires_rate_and_preserves_reference_power(self):
        p=fixture(hours=1)
        result=model.run(p,log=lambda _:None)
        book=workbook(result)
        set_setting(book,'power_mode','Independent');set_setting(book,'c_rate',.7)
        set_setting(book,'bau_power_mode','Follow project')
        book['Components']['B9']=17
        book['Components']['E9']=True
        book['BAU']['B9']=13
        changes=book.create_sheet('Scenario changes')
        changes.append(['Scenario','Variable','Value'])
        name=p['scenarios'][0]['name']
        changes.append([name,'components.power.max',9000])
        changes.append([name,'settings.power_mode','Independent'])
        stream=io.BytesIO();book.save(stream)
        q=project_io.read_workbook(io.BytesIO(stream.getvalue()))
        self.assertEqual(q['settings']['power_mode'],'C-rate')
        self.assertIsNone(q['settings']['c_rate'])
        self.assertEqual(q['settings']['bau_power_mode'],'Independent')
        self.assertEqual(q['bau_components']['power']['fixed'],13)
        self.assertEqual(q['components']['power']['fixed'],17)
        self.assertFalse(q['components']['power']['optimize'])
        self.assertEqual(q['bess_power_legacy']['c_rate'],.7)
        self.assertTrue(q['bess_power_legacy']['power']['optimize'])
        self.assertEqual(q['scenarios'][0]['changes'],[])
        self.assertEqual(len(q['scenarios'][0]['entered_changes']),2)
        with self.assertRaisesRegex(ValueError,'C-rate|c_rate'):model.validate(q)

    def test_compact_capex_keeps_retained_power_and_derived_additions(self):
        p=fixture(hours=2)
        p['settings'].update(investment_mode='Preliminary component costs',capex_pv=0,capex_battery=20,
            capex_power=30,capex_diesel=0,capex_grid=0,capex_other=0,
            use_bau=True,retain_bau_sizes=True,bau_power_mode='Independent',c_rate=.5)
        p['configuration']['bau_components']['battery']=True
        p['bau_components']['battery']['fixed']=10;p['bau_components']['power']['fixed']=2
        run=model.run(p,log=lambda _:None)['results'][0]
        book=openpyxl.Workbook();sheet=book.active;sheet.title='BoQ'
        annual_reports.preliminary_sheet(sheet,run)
        power=next(i for i,row in enumerate(run['result']['boq']['items'],9) if row['component']=='power')
        energy=next(i for i,row in enumerate(run['result']['boq']['items'],9) if row['component']=='battery')
        self.assertEqual(sheet[f'E{power}'].data_type,'f')
        calc=ExcelValues(book)
        self.assertAlmostEqual(calc.value('BoQ',f'E{power}'),run['result']['new_sizes']['power'])
        sheet[f'E{energy}']=30
        self.assertAlmostEqual(ExcelValues(book).value('BoQ',f'E{power}'),(30+10)*.5-2)

if __name__=='__main__':unittest.main()
