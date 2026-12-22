"""A candidate report opens on its own MAX-style summary and chart."""
import io
import unittest

import openpyxl

from test_grid_charging import sample
import annual_reports
import model


def candidate(bau=True):
    p = sample(use_bau=bau)
    p['bau_components']['grid']['fixed'] = 100
    run = model.run(p, log=lambda _: None)['results'][0]
    run.update(design_code='N1_P002', financial_kpis=['capex', 'npv', 'irr', 'payback', 'lcoe'])
    return run


def book(run):
    return openpyxl.load_workbook(io.BytesIO(annual_reports.export(run, 'combined')))


def row_for(ws, label, column='B'):
    return next(c.row for c in ws[column] if c.value == label)


class DesignDashboard(unittest.TestCase):
    def test_project_kpis_link_to_the_candidates_ledgers(self):
        run = candidate()
        wb = book(run)
        ws = wb.active
        self.assertEqual(ws.title, 'Dashboard')
        self.assertEqual(wb.sheetnames[0], 'Dashboard')
        self.assertIn('N1_P002', ws['A1'].value)
        self.assertIn(run['name'], ws['A1'].value)
        self.assertEqual(ws['A3'].fill.fgColor.rgb[-6:], '1F4E78')
        self.assertEqual(ws['J4'].value, run['result']['total_sizes']['pv'])
        self.assertEqual(ws['J5'].value, run['result']['total_sizes']['battery'])
        cash = wb['Cash Flow']
        self.assertEqual(ws['B5'].value, "='Cash Flow'!D"+str(row_for(cash, 'Economic NPV vs BAU')))
        self.assertEqual(ws['B5'].font.color.rgb[-6:], '000000')
        self.assertFalse(any('[Red]' in c.number_format for tab in wb for row in tab for c in row))
        y = row_for(cash, 'Incremental financial cash flow')
        self.assertEqual(ws['E15'].value, f"='Cash Flow'!D{y}")
        self.assertEqual(ws['E16'].value, f"='Cash Flow'!E{y}")
        self.assertEqual(ws['F16'].value, '=SUM(E15:E16)')
        self.assertEqual(len(ws._charts), 1)
        self.assertEqual(ws._charts[0].series[0].val.numRef.f, "'Dashboard'!$F$15:$F$16")
        self.assertNotIn('Financial Statement', wb.sheetnames)

    def test_without_bau_or_selected_returns(self):
        run = candidate(False)
        run['financial_kpis'] = ['npv', 'irr', 'payback']
        wb = book(run)
        ws = wb.active
        self.assertNotIn('Financial KPIs', wb.sheetnames)
        self.assertFalse(any('BAU' in str(c.value) for row in ws for c in row))
        self.assertEqual(ws['A3'].value, 'Study basis')
        self.assertEqual(ws['E3'].value, 'Energy in year 1')
        y = row_for(wb['Cash Flow'], 'Subsidized cash flow')
        self.assertEqual(ws['E16'].value, f"='Cash Flow'!E{y}")
        del run['design_code']
        self.assertNotIn('Dashboard', book(run).sheetnames)

    def test_advanced_build_periods_and_debt_coverage(self):
        run = candidate()
        run['finance_statement'] = {
            'currency': 'USD', 'description': 'Project minus BAU', 'notices': [],
            'periods': [{'year': y, 'label': str(y)} for y in (-1, 0, 1)],
            'kpis': [{'label': 'Minimum DSCR', 'value': 1.15, 'unit': '×'},
                     {'label': 'Target DSCR', 'value': 1.20, 'unit': '×'}],
            'sections': [{'name': 'Project cash flow', 'note': 'Annual amounts', 'lines': [
                {'label': key, 'unit': unit, 'values': values, 'total': False}
                for key, unit, values in [('Revenue', '', [0, 0, 200]), ('EBITDA', '', [0, 0, 191]),
                                          ('Project cash flow', '', [-50, -60, 191]),
                                          ('DSCR', '×', [None, None, 1.15])]]}],
        }
        wb = book(run)
        ws = wb.active
        self.assertEqual([ws[f'A{i}'].value for i in range(15, 18)], [-1, 0, 1])
        self.assertIsNone(ws['B16'].value)
        self.assertIn("'Energy'!E", ws['B17'].value)
        st = wb['Financial Statement']
        payoff = max(c.row for c in st['B'] if c.value == 'Project cash flow')
        self.assertEqual(ws['E15'].value, f"='Financial Statement'!D{payoff}")
        self.assertEqual(ws['E17'].value, f"='Financial Statement'!F{payoff}")
        self.assertEqual(ws['F17'].value, '=SUM(E15:E17)')
        self.assertEqual(ws['F6'].value, 1)
        self.assertIn('Below target', ws['J11'].value)
        self.assertIsNone(ws['G16'].value)
        self.assertEqual(ws['G17'].value, "='Financial Statement'!F"+str(row_for(st, 'DSCR')))
