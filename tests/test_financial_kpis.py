"""Financial KPI cover sheets and the unchanged source calculations."""
import copy
import io
import sys
import unittest
from pathlib import Path

import openpyxl
from openpyxl.utils import get_column_letter

PUBLIC = Path(__file__).resolve().parents[1]/'public'
sys.path.insert(0,str(PUBLIC))
import annual_reports
import cash_flow_report
import model
import project_io
import reports
from test_bau_objective import reference_project
from test_cash_flow_report import mini_grid, simulate, standalone, project
from test_diesel_phases import ExcelValues
from test_irr_reports import CertificateValues


def labels(sheet):
    return [c.value for c in sheet['B']]


def read(calc, label, year=1, scenario=0):
    ws = calc.book['Financial KPIs']
    rows = [c.row for c in ws['B'] if c.value == label]
    return calc.value(ws.title,get_column_letter(3+year)+str(rows[scenario]))


class KpiSelectionTests(unittest.TestCase):
    def test_selected_only_reporting_currency_and_yearly_formulas(self):
        p = mini_grid()
        p['settings'].update(display_currency='EUR',fx_rate=2,fx_source='Manual',fx_date='2026-12-10')
        run = simulate(p)
        run['financial_kpis'] = ['net_capex','grants','revenue','opex','ebitda','savings',
                                 'financial_irr','financial_npv','payback','lcoe']
        book = standalone(run)
        ws = book.active
        self.assertEqual(ws.title, 'Financial KPIs')
        self.assertEqual(book.sheetnames[0], ws.title)
        self.assertNotIn('Economic NPV vs BAU', labels(ws))
        self.assertNotIn('Gross CAPEX', labels(ws))
        self.assertNotIn('Economic IRR vs BAU', labels(ws))
        self.assertIn('EUR', [cell.value for cell in ws['C']])
        calc = ExcelValues(book)
        r = run['result']
        self.assertAlmostEqual(read(calc,'Net initial investment'),2*r['financial']['net_capex'])
        self.assertAlmostEqual(read(calc,'Grants'),2*r['boq']['grants'])
        self.assertAlmostEqual(read(calc,'LCOE · PV + BESS'),2*r['financial']['lcoe_net'])
        self.assertAlmostEqual(read(calc,'Financial IRR vs BAU'),r['financial_irr'])
        self.assertEqual(read(calc,'Discounted payback vs BAU'),r['discounted_pbp'])
        discounted = r['financial_incremental_cash_flows'][0]
        for n, y in enumerate(r['financial']['years'],1):
            discounted += r['financial_incremental_cash_flows'][n] * y['factor']
            self.assertAlmostEqual(read(calc,'Total revenue',n),2*y['revenue'])
            self.assertAlmostEqual(read(calc,'OPEX',n),2*y['opex'])
            self.assertAlmostEqual(read(calc,'EBITDA',n),2*(y['revenue']-y['opex']))
            self.assertAlmostEqual(read(calc,'OPEX savings vs BAU',n),
                                   2*(run['bau']['financial']['years'][n-1]['opex']-y['opex']))
        self.assertAlmostEqual(read(calc,'Financial NPV vs BAU'),2*discounted)
        self.assertEqual(run['inputs']['settings']['base_currency'],'USD')
        for label in ('Economic NPV vs BAU','Economic IRR vs BAU at simulation'):
            self.assertTrue(book['Cash Flow'].row_dimensions[labels(book['Cash Flow']).index(label)+1].hidden)

    def test_legacy_empty_and_inapplicable(self):
        run = simulate(project())
        self.assertNotIn('Financial KPIs', standalone(run))
        run['financial_kpis'] = []
        self.assertNotIn('Financial KPIs', standalone(run))
        run['financial_kpis'] = ['irr','savings','lcoe','npv','capex','capex','invalid']
        ws = standalone(run).active
        self.assertEqual(ws.title,'Financial KPIs')
        self.assertEqual([x for x in labels(ws) if x in cash_flow_report._KPI_LABELS.values()], ['Gross CAPEX'])

    def test_non_financial_reports_unaffected(self):
        run = simulate(reference_project())
        run['financial_kpis'] = ['npv']
        for kind in ('energy','boq','combined'):
            book = openpyxl.load_workbook(io.BytesIO(annual_reports.export(run, kind)))
            self.assertEqual('Financial KPIs' in book,kind=='combined')
            if kind=='combined':
                self.assertEqual(book.active.title,'Financial KPIs')
                self.assertAlmostEqual(read(ExcelValues(book),'Economic NPV vs BAU'),run['result']['npv'])

    def test_all_scenarios_link_independent_ledgers_and_reopen(self):
        p = reference_project()
        p['scenarios'].append(dict(copy.deepcopy(p['scenarios'][0]),name='Alternative',
                                   changes=[{'target':'settings.buy_price','value':.48}]))
        data = model.run(p,log=lambda _:None)
        keys = ['irr','npv','ebitda']
        data['project']['financial_kpis'] = ['payback']
        data['financial_kpis'] = keys
        raw = reports.export_workbook(PUBLIC/'Engreen_Master.xlsx',data)
        book = openpyxl.load_workbook(io.BytesIO(raw))
        self.assertEqual(book.active.title,'Financial KPIs')
        self.assertEqual(labels(book.active).count('EBITDA'),2)
        self.assertNotIn('Discounted payback vs BAU',labels(book.active))
        self.assertEqual(project_io.read_workbook(io.BytesIO(raw))['financial_kpis'],keys)
        calc = CertificateValues(book)
        for i,scenario in enumerate(data['results']):
            result = scenario['result']
            self.assertAlmostEqual(read(calc,'Economic NPV vs BAU',scenario=i),result['npv'])
            self.assertAlmostEqual(read(calc,'Economic IRR vs BAU',scenario=i),result['irr'])
            for n,y in enumerate(result['financial']['years'],1):
                self.assertAlmostEqual(read(calc,'EBITDA',year=n,scenario=i),y['revenue']-y['opex'])
        book['Energy']['C7']=5
        self.assertEqual(read(CertificateValues(book),'Economic IRR vs BAU'),'n.a.')
        self.assertEqual(data['project']['financial_kpis'],['payback'])
