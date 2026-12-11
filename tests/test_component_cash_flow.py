"""Recalculate the compact workbooks independently of the optimization model."""
import unittest

from test_cash_flow_report import address, mini_grid, retained_assets, simulate, standalone, value
from test_investment import preliminary
from test_summary_exports import Values, workbook


class ComponentCashFlowTests(unittest.TestCase):
    def check_workbooks(self, run):
        for book in (standalone(run), workbook(run, 'combined')):
            calc = Values(book)
            for side, prefix in [('result', 'Project'), ('bau', 'BAU')]:
                if not run.get(side):
                    continue
                finance = run[side]['financial']
                for name, key in [('Absolute economic NPV', 'npv'), ('LCOE · PV + BESS', 'lcoe_gross')]:
                    actual = value(calc, prefix+' · '+name, 0, 'CF Detail')
                    if finance[key] is None:
                        self.assertEqual(actual, 'n.a.')
                    else:
                        self.assertAlmostEqual(actual, finance[key], places=6)
            for i, year in enumerate(run['result']['financial']['years'], 1):
                self.assertAlmostEqual(value(calc, 'Operations and maintenance', i, 'CF Detail'), year['om'])
                self.assertAlmostEqual(value(calc, 'Replacement costs', i), year['replacement'])
            for ws in (book['CF Inputs'], book['CF Detail']):
                for row in ws:
                    for cell in row:
                        if cell.data_type == 'f':
                            self.assertLess(len(cell.value), 90, cell.value)

    def test_pv_battery_pcs_and_diesel_are_factored_once(self):
        p = preliminary()
        p['profiles'][0]['pv_capacity_factor'] = 1
        for key in ('pv','battery','power','diesel'):
            p['components'][key].update(om=2, replacement_year=1, replacement_pct=40)
        p['years'][0].update(om_factor=3, om_factor_pv=1, om_factor_battery=0, om_factor_power=1.2,
                             replacement_factor=2, replacement_factor_battery=1.5, replacement_factor_diesel=0)
        run = simulate(p)
        self.check_workbooks(run)
        book = standalone(run)
        def edit(label, number):
            book['CF Inputs'][address(book, label, 1, 'CF Inputs')] = number
        original = Values(book)
        self.assertAlmostEqual(value(original,'Operations and maintenance',1,'CF Detail'),
                               .02*(1000 + 0 + 300*1.2 + 800*3))
        self.assertAlmostEqual(value(original,'Replacement costs',1), .4*(1000*2 + 400*1.5 + 300*2))
        edit('O&M multiplier', 5)
        edit('BESS · Replacement multiplier', 0)
        changed = Values(book)
        self.assertAlmostEqual(value(changed,'Operations and maintenance',1,'CF Detail'),
                               .02*(1000 + 0 + 300*1.2 + 800*5))
        self.assertAlmostEqual(value(changed,'Replacement costs',1), .4*(1000*2 + 300*2))

    def test_annual_inheritance_with_itemized_costs_and_partial_bau_budget(self):
        p = mini_grid()
        p['settings'].update(capex_other=500, capex_grid=80, bau_cost_mode='Estimate from project costs')
        p['configuration']['bau_components']['pv'] = True
        p['bau_components']['pv'].update(fixed=2, replacement_year=2, replacement_pct=20)
        p['bau_initial_capex'] = 175
        p['years'][1].update(om_factor_pv=0.25, om_factor_grid=4, replacement_factor_pv=0.4)
        run = simulate(p)
        self.check_workbooks(run)
        book = standalone(run)
        calc = Values(book)
        for i, year in enumerate(p['years'], 1):
            self.assertEqual(value(calc, 'PV · O&M multiplier', i, 'CF Inputs'),
                             year.get('om_factor_pv', year['om_factor']))

    def test_existing_independent_costs_and_retained_fractions(self):
        for itemized in (True, False):
            p = retained_assets()
            p['settings'].update(existing_pv_blackout_bau=True,
                                 om_mode='ADV itemized' if itemized else 'Component percentages')
            p['components']['pv']['fixed'] = 26
            p['years'][0].update(om_factor_pv=1.5, replacement_factor_pv=.25)
            self.check_workbooks(simulate(p))


if __name__ == '__main__':
    unittest.main()
