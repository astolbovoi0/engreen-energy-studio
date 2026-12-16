"""Project CAPEX additions from sizing to financial results."""
import copy
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'public'))
import model
from test_existing_assets import fixture as retained_project
from test_investment import preliminary
from test_scenario_constraints import priority_project


def line(key, component, basis, rate, quantity=1, enabled=True):
    return dict(id=key, label=key, component=component, basis=basis, rate=rate,
                quantity=quantity, enabled=enabled)


def run(p):
    return model.run(p, log=lambda _: None)['results'][0]['result']


class CapexLinesTests(unittest.TestCase):
    def test_bases_exclude_all_percentages_and_preserve_six_original_items(self):
        p = preliminary()
        base = run(p)['boq']
        p['capex_lines'] = [
            line('Site fee', 'other', 'percent', 5),
            line('PV tax', 'pv', 'percent', 10),
            line('Supports', 'pv', 'fixed', 50, 2),
            line('Mounting', 'pv', 'unit', 5, 999),
            line('PV margin', 'pv', 'percent', 20),
            line('PCS installation', 'power', 'unit', 10),
            line('Permit', 'other', 'fixed', 20),
            line('Discarded estimate', 'other', 'fixed', None, enabled=False),
        ]
        saved = copy.deepcopy(p)
        b = run(p)['boq']
        self.assertEqual(p, saved)
        self.assertEqual(b['items'], base['items'])
        self.assertEqual(b['base_gross'], 2550)
        self.assertEqual([(x['quantity'], x['cost']) for x in b['capex_lines']],
                         [(2820, 141), (1150, 115), (2, 100), (10, 50),
                          (1150, 230), (10, 100), (1, 20)])
        self.assertEqual(b['assets'], dict(pv=1495, battery=400, power=400, diesel=800, grid=0))
        self.assertEqual(b['gross'], 3306)
        self.assertEqual(b['totals'][93], b['gross'])
        self.assertAlmostEqual(b['grants'], 440.05)
        self.assertAlmostEqual(b['equity'], 2855.95)
        p['capex_lines'].reverse()
        self.assertEqual(run(p)['boq']['gross'], b['gross'])

    def test_disabled_missing_and_detailed_mode_do_not_change_financials(self):
        p = preliminary()
        expected = run(p)
        self.assertEqual(expected['boq']['base_gross'], expected['boq']['gross'])
        self.assertEqual(expected['boq']['capex_lines'], [])
        for lines in ([], [line('Optional', 'pv', 'unit', 999, enabled=False)]):
            p['capex_lines'] = lines
            self.assertEqual(run(p), expected)
        p['settings'].update(investment_mode='Detailed BoQ', diesel_pf=.8, shipping_capacity=200)
        p['boq_rates'] = {key: 0 for key in p['boq_rates']}
        p['boq_rates']['21'] = 100
        expected = run(p)
        p['capex_lines'] = [line('Dormant', 'pv', 'unit', None), line('Site', 'other', 'fixed', 500)]
        self.assertEqual(run(p), expected)

    def test_project_percentages_use_updated_assets_and_solar_lcoe_excludes_non_solar(self):
        p = preliminary()
        p['profiles'][0]['pv_capacity_factor'] = .8
        p['components']['pv'].update(om=5, replacement_year=1, replacement_pct=20, residual=10)
        before = run(p)
        p['capex_lines'] = [
            line('PV', 'pv', 'fixed', 100), line('Battery', 'battery', 'unit', 3),
            line('PCS', 'power', 'unit', 2), line('Generator', 'diesel', 'unit', 2),
            line('Permits', 'other', 'fixed', 30),
        ]
        after = run(p)
        self.assertEqual(before['dispatch'], after['dispatch'])
        f, original = after['financial'], before['financial']
        row = f['years'][0]
        self.assertEqual((row['om'], row['replacement'], row['residual']), (55, 220, 110))
        extra_equity = 100*.9 + 60*.8 + 20 + 40*.75 + 30*.95
        self.assertAlmostEqual(original['npv'] - f['npv'], extra_equity + (5+20-10)/1.05)
        a = after['annual'][0]
        solar = (a['pv'] - a['curtail']) / 1.05
        self.assertAlmostEqual(f['lcoe_gross'] - original['lcoe_gross'], (180 + 15/1.05) / solar)

    def test_only_new_capacity_is_charged_and_baseline_stays_independent(self):
        for method in ('Independent amounts', 'Estimate from project costs'):
            p = retained_project()
            p['settings']['bau_cost_mode'] = method
            before = model.run(p, log=lambda _: None)['results'][0]
            p['capex_lines'] = [
                line('Foundation', 'pv', 'fixed', 100), line('Mounts', 'pv', 'unit', 10),
                line('PV margin', 'pv', 'percent', 10),
            ]
            after = model.run(p, log=lambda _: None)['results'][0]
            self.assertEqual(after['bau'], before['bau'])
            self.assertEqual(after['result']['new_sizes']['pv'], 5)
            self.assertEqual(after['result']['boq']['assets']['pv'], 715)
            p['components']['pv']['fixed'] = 65
            b = run(p)['boq']
            self.assertEqual(b['assets']['pv'], 0)
            self.assertEqual([x['cost'] for x in b['capex_lines']], [0, 0, 0])

    def test_grid_follows_connection_or_distribution_and_pcs_can_have_zero_base(self):
        for system, distribution, expected in [('Off-grid', False, 0), ('Off-grid', True, 165),
                                                ('Grid connected', False, 165)]:
            p = preliminary()
            p['settings'].update(system=system, capex_grid=100, capex_power=0,
                                 power_mode='C-rate', c_rate=.25)
            p['configuration']['distribution'] = distribution
            p['capex_lines'] = [line('Grid fee', 'grid', 'fixed', 25, 2),
                                line('Grid tax', 'grid', 'percent', 10),
                                line('Converter', 'power', 'unit', 5)]
            b = run(p)['boq']
            self.assertEqual(b['assets']['grid'], expected)
            self.assertEqual(b['assets']['power'], 25)

    def test_separate_budgets_cover_components_and_shared_budget_includes_other(self):
        p = preliminary()
        p['capex_lines'] = [line('PV work', 'pv', 'unit', 10), line('PCS', 'power', 'fixed', 50),
                            line('Battery', 'battery', 'unit', 3), line('Permit', 'other', 'fixed', 90)]
        for pv, bess, accepted in [(1100, 810, True), (1099, 810, False), (1100, 809, False)]:
            p['scenarios'][0].update(budget_mode='Separate', pv_budget=pv, bess_budget=bess)
            self.assertEqual(run(p)['within_budget'], accepted)
        for total, accepted in [(2850, True), (2849, False)]:
            p['scenarios'][0].update(budget_mode='Shared', total_budget=total)
            self.assertEqual(run(p)['within_budget'], accepted)

    def test_search_reprices_candidates_including_zero_capacity(self):
        p = priority_project()
        p['scenarios'][0]['run_without_budget'] = True
        p['settings'].update(investment_mode='Preliminary component costs', capex_pv=100,
                             capex_diesel=400, capex_other=0, pv_size_step=1, diesel_size_step=1)
        p['capex_lines'] = [line('PV foundation', 'pv', 'fixed', 120),
                            line('Diesel installation', 'diesel', 'unit', 50)]
        for method in ('Genetic algorithm', 'Fast search', 'Complete search'):
            with self.subTest(method=method):
                p['settings']['search_method'] = method
                limited, free = [x['result'] for x in model.run(p, log=lambda _: None)['results']]
                self.assertTrue(limited['feasible'])
                self.assertEqual(limited['sizes']['pv'], 0)
                self.assertEqual(limited['sizes']['diesel'], 2)
                self.assertEqual(limited['boq']['gross'], 900)
                self.assertGreater(free['sizes']['pv'], 0)
                self.assertEqual(free['boq']['assets']['pv'], 120 + 100 * free['sizes']['pv'])

    def test_manual_size_and_scenario_recalculate_percentage_bases(self):
        p = preliminary()
        p['capex_lines'] = [line('PV work', 'pv', 'unit', 5), line('PV tax', 'pv', 'percent', 10)]
        p['scenarios'].append({**p['scenarios'][0], 'name': 'New quote',
                               'changes': [dict(target='settings.capex_pv', value=200)]})
        manual = dict(pv=4, battery=20, power=10, diesel=20, grid=0)
        cases = model.run(p, {'Base': manual}, log=lambda _: None)['results']
        self.assertEqual([x['result']['boq']['assets']['pv'] for x in cases], [462, 2255])
        self.assertEqual([x['result']['boq']['capex_lines'][1]['quantity'] for x in cases], [420, 2050])

    def test_validation_rejects_invalid_active_rows(self):
        sample = line('Work', 'pv', 'fixed', 10)
        for change in [dict(rate=-1), dict(rate=float('inf')), dict(rate=True),
                       dict(quantity=None), dict(quantity=-1), dict(enabled='yes'),
                       dict(id=''), dict(label=' '), dict(component='unknown'),
                       dict(basis='unknown'), dict(component='grid', basis='unit'),
                       dict(component='other', basis='unit')]:
            with self.subTest(change=change), self.assertRaisesRegex(ValueError, 'CAPEX line'):
                run({**preliminary(), 'capex_lines': [{**sample, **change}]})
        for lines in [None, {}, [sample, sample]]:
            with self.subTest(lines=lines), self.assertRaisesRegex(ValueError, 'CAPEX line'):
                run({**preliminary(), 'capex_lines': lines})


if __name__ == '__main__':
    unittest.main()
