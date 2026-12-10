"""The Excel calculations must agree with the site after edits as well as at export."""
import copy
import io
import json
import unittest

import openpyxl
from test_diesel_phases import ExcelValues
from test_investment import ROOT, preliminary
from test_existing_assets import fixture as retained_project
import annual_reports
import model
import project_io
import reports


def estimate():
    p=preliminary()
    p['profiles'][0]['pv_capacity_factor']=.8
    # Percentages entered first, so incorrect stacking or row-order dependence is visible.
    p['capex_lines']=[
        dict(id='1',label='Contingency',component='other',basis='percent',rate=5,quantity=1,enabled=True),
        dict(id='2',label='Engineering',component='pv',basis='percent',rate=10,quantity=1,enabled=True),
        dict(id='3',label='Wiring',component='pv',basis='unit',rate=10,quantity=1,enabled=True),
        dict(id='4',label='=2+3',component='pv',basis='fixed',rate=10,quantity=2,enabled=True),
        dict(id='5',label='Option',component='other',basis='fixed',rate=750,quantity=2,enabled=False),
        dict(id='6',label='Connection',component='grid',basis='fixed',rate=100,quantity=1,enabled=True)]
    return p


def run(p):
    return model.run(p,log=lambda _:None)


def workbook(result):
    raw=reports.export_workbook(ROOT/'public/Engreen_Master.xlsx',result)
    return openpyxl.load_workbook(io.BytesIO(raw)),raw


class CapexExportTests(unittest.TestCase):
    def test_full_report_live_prices_sizes_and_round_trip(self):
        p=estimate()
        result=run(p)
        book,raw=workbook(result)
        self.assertEqual(book['CAPEX lines']['A8'].data_type,'s')
        self.assertEqual(project_io.read_workbook(io.BytesIO(raw))['capex_lines'],p['capex_lines'])
        self.assertAlmostEqual(ExcelValues(book).value('Investment','E12'),2915.50)
        size_row=json.loads(book['Methodology']['B40'].value)[0]['size_row']
        for size in [10,6,0]:
            p['components']['pv']['fixed']=size
            book['Energy'].cell(size_row,3,size)
            p['capex_lines'][2]['rate']=book['CAPEX lines']['E7'].value=7
            p['capex_lines'][3]['quantity']=book['CAPEX lines']['D8'].value=4
            expected=run(p)['results'][0]['result']
            calc=ExcelValues(book)
            for address,key in [('E12','gross'),('E13','grants'),('E15','equity')]:
                self.assertAlmostEqual(calc.value('Investment',address),expected['boq'][key])
            self.assertAlmostEqual(calc.value('Business Plan','H6'),expected['financial']['npv'])
            if size:
                self.assertAlmostEqual(calc.value('Business Plan','H24'),expected['financial']['lcoe_gross'])

    def test_scenarios_with_reference_do_not_share_capex_blocks(self):
        p=retained_project()
        p['settings']['bau_cost_mode']='Estimate from project costs'
        p['capex_lines']=estimate()['capex_lines']
        p['scenarios'].append({**copy.deepcopy(p['scenarios'][0]),'name':'New quote',
                               'changes':[dict(target='settings.capex_pv',value=200)]})
        result=run(p)
        book,_=workbook(result)
        calc=ExcelValues(book)
        self.assertAlmostEqual(calc.value('Investment','E5'),(5*100+5*10+2*10)*1.1)
        for scenario,refs in zip(result['results'],json.loads(book['Methodology']['B40'].value)):
            for name,expected in [('boq_gross',scenario['result']['boq']['gross']),
                                  ('absolute_npv',scenario['result']['financial']['npv']),
                                  ('bau_absolute_npv',scenario['bau']['financial']['npv'])]:
                sheet,address=refs[name].split('!')
                self.assertAlmostEqual(calc.value(sheet.strip("'"),address),expected)

    def test_compact_and_financial_exports_scale_rates_once(self):
        p=estimate()
        display='USD' if p['settings']['base_currency']=='EUR' else 'EUR'
        p['settings'].update(display_currency=display,fx_rate=2,fx_source='Manual',fx_date='2026-12-10')
        scenario=run(p)['results'][0]
        costs=scenario['result']['boq']
        for kind in ('combined','boq','finance'):
            book=openpyxl.load_workbook(io.BytesIO(annual_reports.export(scenario,kind)))
            self.assertEqual(book['CAPEX lines']['E5'].value,5)
            self.assertEqual(book['CAPEX lines']['E7'].value,20)
            calc=ExcelValues(book)
            self.assertAlmostEqual(calc.value('BoQ','G5'),2*costs['gross'])
            if kind=='finance':self.assertEqual(book.active.title,'Cash Flow')
            if kind!='boq':
                self.assertAlmostEqual(calc.value('CF Assets','C9'),2*costs['gross'])
                self.assertAlmostEqual(calc.value('CF Assets','E9'),2*costs['grants'])
                self.assertAlmostEqual(calc.value('CF Assets','C3'),2*costs['assets']['pv'])


if __name__=='__main__':
    unittest.main()
