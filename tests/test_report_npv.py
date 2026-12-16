"""Native financial report formulas preserve incremental NPV and missing BAU."""
import io
import json
import sys
import unittest
from pathlib import Path

ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT/'public'))
import model
import openpyxl
import reports
from test_bau_objective import reference_project
from test_diesel_phases import ExcelValues


def workbook(project):
    result=model.run(project,log=lambda _:None)
    raw=reports.export_workbook(ROOT/'public/Engreen_Master.xlsx',result)
    book=openpyxl.load_workbook(io.BytesIO(raw))
    return result,book,ExcelValues(book),json.loads(book['Methodology']['B40'].value)


def mapped_value(calc,mapping,key):
    sheet,address=mapping[key].split('!')
    return calc.value(sheet.strip("'"),address)


class FinancialReportNpvTests(unittest.TestCase):
    def test_native_incremental_npv_keeps_grants_year_zero_and_bau_capex(self):
        p=reference_project(capex_pv=250,bau_capex=700)
        p['settings']['community_contribution']=30
        result,book,calc,maps=workbook(p)
        entry=result['results'][0];r=entry['result'];m=maps[0]
        self.assertAlmostEqual(mapped_value(calc,m,'absolute_npv'),r['financial']['npv'],places=7)
        self.assertAlmostEqual(mapped_value(calc,m,'objective_npv'),r['financial']['npv']-entry['bau']['financial']['npv'],places=7)
        self.assertAlmostEqual(mapped_value(calc,m,'objective_npv'),r['npv'],places=7)
        self.assertAlmostEqual(mapped_value(calc,m,'boq_gross'),r['boq']['gross'],places=7)
        self.assertAlmostEqual(mapped_value(calc,m,'grants'),r['boq']['grants'],places=7)
        self.assertAlmostEqual(mapped_value(calc,m,'net_investment'),r['boq']['equity'],places=7)
        absolute_row=int(m['absolute_npv'].split('!H')[1]);offset=absolute_row-6
        self.assertEqual(calc.value('Business Plan',f'D{offset+66}'),-r['boq']['equity'])
        self.assertEqual(book['Business Plan'][f'F{offset+7}'].value,'NPV versus BAU')
        self.assertIn('detail',book['Business Plan'][f'F{offset+6}'].value)
        self.assertIn('monetized unserved energy',book['Business Plan'][f'F{offset+9}'].value)

    def test_no_bau_leaves_main_npv_blank_and_absolute_npv_available_as_detail(self):
        p=reference_project();p['settings']['use_bau']=False
        result,book,calc,maps=workbook(p)
        r=result['results'][0]['result'];m=maps[0]
        self.assertEqual(m['absolute_npv'],"'Business Plan'!H6")
        self.assertEqual(m['objective_npv'],"'Business Plan'!H7")
        self.assertEqual(book['Business Plan']['H7'].value,'=""')
        self.assertEqual(mapped_value(calc,m,'objective_npv'),'')
        self.assertAlmostEqual(mapped_value(calc,m,'absolute_npv'),r['financial']['npv'],places=7)
        self.assertEqual(calc.value('Business Plan','D66'),-r['boq']['equity'])
        self.assertIn('BAU reference missing',book['Business Plan']['F9'].value)

    def test_paired_report_uses_valid_incremental_values_and_preserves_a_zero_benefit(self):
        p=reference_project();p['settings'].update(study='Optimize',objective='Max load served')
        p['components']['pv'].update(optimize=True,min=0,max=6)
        p['scenarios'][0].update(run_without_budget=True,budget_mode='Shared',total_budget=0)
        result,book,calc,maps=workbook(p)
        self.assertEqual(len(result['results']),2)
        self.assertAlmostEqual(result['results'][0]['result']['npv'],0,places=7)
        ws=book['Budget comparison'];row=next(cell.row for cell in ws['A'] if cell.value=='NPV - Versus BAU')
        a,b=result['results']
        self.assertAlmostEqual(calc.value(ws.title,f'B{row}'),a['result']['npv'],places=7)
        self.assertAlmostEqual(calc.value(ws.title,f'C{row}'),b['result']['npv'],places=7)
        self.assertAlmostEqual(calc.value(ws.title,f'D{row}'),b['result']['npv']-a['result']['npv'],places=7)

    def test_paired_report_without_bau_does_not_convert_missing_benefits_to_zero(self):
        p=reference_project();p['settings'].update(use_bau=False,study='Optimize',objective='Max load served')
        p['components']['pv'].update(optimize=True,min=0,max=6)
        p['scenarios'][0].update(run_without_budget=True,budget_mode='Shared',total_budget=1000)
        result,book,calc,maps=workbook(p)
        self.assertEqual(len(result['results']),2)
        ws=book['Budget comparison'];row=next(cell.row for cell in ws['A'] if cell.value=='NPV - Versus BAU')
        for column in ['B','C','D']:self.assertEqual(calc.value(ws.title,f'{column}{row}'),'')
        for m,entry in zip(maps,result['results']):
            self.assertEqual(mapped_value(calc,m,'objective_npv'),'')
            self.assertAlmostEqual(mapped_value(calc,m,'absolute_npv'),entry['result']['financial']['npv'],places=7)
        self.assertTrue(any('NPV comparison unavailable' in str(cell.value) for cell in ws['A']))


if __name__=='__main__':unittest.main()
