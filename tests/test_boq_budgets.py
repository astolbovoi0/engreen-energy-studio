"""Reconcile total project costs with the portion subject to investment limits."""
import copy
import unittest

from test_capex_lines import line
from test_capex_currency import quoted_project
from test_existing_assets import fixture as retained_project
from test_investment import preliminary
from test_pareto import project as pareto_project
from test_sizing_search import project, run
import currency_inputs
import model
import sizing_search


def linked(row, component, basis, rate, included=True, parts=None):
    item = line(str(row), component, basis, rate)
    item.update(boq_row=row, include_in_budget=included)
    if parts is not None:
        item['boq_basis'] = parts
    return item


def first(p):
    return run(p)['results'][0]['result']


class BoqBudgetTests(unittest.TestCase):
    def test_exclusion_only_changes_spend_under_the_limit(self):
        p = preliminary()
        p['components']['pv'].update(om=5, replacement_year=1, replacement_pct=20, residual=10)
        p['capex_lines'] = [
            line('Survey', 'other', 'fixed', 100),
            line('Racking', 'pv', 'unit', 10),
            line('Insurance', 'pv', 'percent', 10),
            line('Installation', 'power', 'unit', 4),
            line('Disabled', 'battery', 'unit', 300, enabled=False)
        ]
        p['scenarios'][0].update(budget_mode='Shared', total_budget=2660)
        original = first(p)
        self.assertFalse(original['within_budget'])
        for i in (0, 1, 3):
            p['capex_lines'][i]['include_in_budget'] = False
        changed = first(p)
        self.assertTrue(changed['within_budget'])
        self.assertEqual(changed['financial'], original['financial'])
        for key in ('gross', 'equity', 'grants', 'assets'):
            self.assertEqual(changed['boq'][key], original['boq'][key])
        b = changed['boq']
        self.assertEqual((b['gross'], b['budget_gross']), (2900, 2660))
        self.assertEqual(b['capex_lines'][2]['quantity'], 1100)
        self.assertEqual(b['budget_assets'], dict(pv=1110, battery=400, power=300, grid=0, diesel=800))
        for pv, bess, expected in [(1110, 700, True), (1109, 700, False), (1110, 699, False)]:
            p['scenarios'][0].update(budget_mode='Separate', pv_budget=pv, bess_budget=bess)
            self.assertEqual(first(p)['within_budget'], expected)

    def test_full_workbook_replaces_base_and_recalculates_nested_charges(self):
        p = preliminary()
        p['boq_link'] = 'full'
        p['scenarios'][0].update(budget_mode='Shared', total_budget=1655,
                                  changes=[dict(target='settings.capex_pv', value=999)])
        p['capex_lines'] = [
            linked(102, 'other', 'percent', 10, True, [21, 22, 25, 100, 101]),
            linked(21, 'pv', 'unit', 80),
            linked(22, 'pv', 'unit', 20),
            linked(25, 'battery', 'unit', 20),
            linked(100, 'other', 'percent', 5, True, [21, 22, 25]),
            linked(101, 'other', 'percent', 15, False, [21, 22, 25]),
        ]
        before = copy.deepcopy(p)
        r = first(p)
        self.assertEqual(before, p)
        self.assertTrue(r['within_budget'])
        self.assertEqual(r['boq']['base_gross'], 0)
        self.assertEqual(r['boq']['gross'], 1848)
        self.assertEqual(r['boq']['budget_gross'], 1638)
        self.assertEqual(r['boq']['capex_lines'][0]['quantity'], 1680)
        p['components']['pv']['fixed'] = 0
        b = first(p)['boq']
        self.assertEqual((b['gross'], b['budget_gross']), (528, 468))

    def test_hybrid_charge_uses_base_plus_selected_workbook_rows_once(self):
        p = preliminary()
        p['boq_link'] = 'extras'
        p['capex_lines'] = [
            line('Manual', 'pv', 'unit', 50),
            linked(15, 'other', 'fixed', 200, False),
            linked(99, 'other', 'percent', 10, True, ['pv', 'battery', 'power', 15])
        ]
        b = first(p)['boq']
        self.assertEqual(b['capex_lines'][2]['quantity'], 1900)
        self.assertEqual((b['gross'], b['budget_gross']), (3440, 3240))
        p['capex_lines'][1]['enabled'] = False
        self.assertEqual(first(p)['boq']['capex_lines'][1]['quantity'], 1700)

    def test_manual_override_cannot_buy_unpriced_equipment(self):
        p = preliminary()
        p['boq_link'] = 'full'
        p['components']['pv']['fixed'] = 0
        p['capex_lines'] = [linked(85, 'pv', 'unit', 2),
                            linked(25, 'battery', 'unit', 20),
                            linked(28, 'diesel', 'unit', 40)]
        z = first(p)['sizes']
        z['pv'] = 1
        with self.assertRaisesRegex(ValueError, 'PV unit price'):
            run(p, {'Base': z})
        p['capex_lines'].append(linked(21, 'pv', 'unit', 90, False))
        b = run(p, {'Base': z})['results'][0]['result']['boq']
        self.assertEqual((b['gross'], b['budget_gross']), (1292, 1202))

    def test_native_boq_includes_spares_excludes_items_and_preserves_tax(self):
        p = preliminary()
        p['settings'].update(investment_mode='Detailed BoQ', diesel_pf=.8, shipping_capacity=200,
                             pv_spares=2, vat=10, logistics=0, duties=0, epc=0)
        p['configuration']['extra_costs'] = True
        p['boq_rates'] = dict.fromkeys(p['boq_rates'], 0)
        p['boq_rates'].update({'15': 50, '21': 100, '25': 20, '30': 30, '28': 32})
        p['scenarios'][0].update(budget_mode='Shared', total_budget=1220)
        original = first(p)
        self.assertFalse(original['within_budget'])
        p['boq_budget'] = {'21': False, '30': False, '89': False, '15': False}
        r = first(p)
        self.assertEqual(r['financial'], original['financial'])
        self.assertTrue(r['within_budget'])
        self.assertEqual(r['boq']['totals'][89], 252)
        self.assertEqual(r['boq']['budget_gross'], 1220)
        self.assertEqual(r['boq']['budget_assets'], dict(pv=20, battery=400, power=0, grid=0, diesel=800))
        p['scenarios'][0].update(budget_mode='Separate', pv_budget=20, bess_budget=400)
        self.assertTrue(first(p)['within_budget'])
        p['scenarios'][0]['pv_budget'] = 19
        self.assertFalse(first(p)['within_budget'])

    def test_optimization_counts_only_eligible_costs_and_audits_next_step(self):
        p = project()
        p['settings']['budget_policy'] = 'Use available budget'
        p['boq_link'] = 'full'
        p['capex_lines'] = [linked(21, 'pv', 'unit', 100),
                            linked(22, 'pv', 'unit', 200, False),
                            linked(25, 'battery', 'unit', 35),
                            linked(15, 'other', 'fixed', 500, False)]
        for policy, expected in [('Separate', .9), ('Shared', 1)]:
            p['scenarios'][0].update(budget_mode=policy, total_budget=270)
            for search in ('Complete search', 'Fast search', 'Genetic algorithm'):
                with self.subTest(policy=policy, search=search):
                    p['settings']['search_method'] = search
                    constrained, free = run(p)['results']
                    r = constrained['result']
                    self.assertTrue(r['within_budget'])
                    self.assertEqual((r['sizes']['pv'], r['sizes']['battery']), (2, 2))
                    self.assertEqual((r['boq']['gross'], r['boq']['budget_gross']), (1170, 270))
                    self.assertAlmostEqual(sizing_search.utilization(r['boq'], constrained['case']), expected)
                    self.assertEqual(r['audit']['status'], 'ok')
                    pv = r['audit']['steps'][0]
                    self.assertEqual((pv['delta_gross'], pv['delta_limit'], pv['status']), (600, 200, 'over'))
                    self.assertTrue(free['result']['within_budget'])
                    self.assertEqual(free['budget_variant'], 'without')

    def test_pareto_keeps_valid_candidates_with_excluded_lump_sum(self):
        p = pareto_project()
        p['scenarios'][0].update(budget_mode='Shared', total_budget=10000)
        p['capex_lines'] = [linked(15, 'other', 'fixed', 20000, False)]
        constrained, _ = run(p)['results']
        points = constrained['search']['pareto']['points']
        self.assertTrue(points)
        for point in points:
            self.assertGreater(point['gross_capex'], 10000)
            self.assertLessEqual(point['gross_capex'] - 20000, 10000)

    def test_retained_equipment_values_bau_only_when_using_project_rates(self):
        for source in ('boq_link', 'boq_snapshot'):
            p = retained_project()
            p[source] = 'full'
            for key in p['settings']:
                if key.startswith('capex_'):
                    p['settings'][key] = 0
            p['capex_lines'] = [linked(21, 'pv', 'unit', 80),
                                linked(22, 'pv', 'unit', 20, False),
                                linked(85, 'pv', 'unit', 5),
                                linked(15, 'other', 'fixed', 100)]
            self.assertEqual(run(p)['results'][0]['bau']['financial']['years'][0]['om'], 2340)
            p['settings']['bau_cost_mode'] = 'Estimate from project costs'
            entry = run(p)['results'][0]
            self.assertEqual(entry['bau']['financial']['years'][0]['om'], 195)
            self.assertEqual(entry['bau']['boq']['assets']['pv'], 6500)
            self.assertEqual(entry['bau']['boq']['gross'], 0)
            self.assertEqual(entry['result']['boq']['gross'], 625)
            self.assertEqual(entry['result']['boq']['budget_gross'], 525)

    def test_reporting_converts_eligible_amounts_once(self):
        p = quoted_project()
        p['capex_lines'][1]['include_in_budget'] = False
        p['capex_lines'][0]['include_in_budget'] = False
        original = run(p)
        converted = currency_inputs.report_result(original)
        for data, gross, eligible, cap in [(original, 1045, 845, 900), (converted, 836, 676, 720)]:
            entry = data['results'][0]
            b = entry['result']['boq']
            self.assertEqual((b['gross'], b['budget_gross'], b['budget_assets']['pv']), (gross, eligible, eligible))
            self.assertEqual(entry['case']['total_budget'], cap)
            self.assertTrue(entry['result']['within_budget'])

    def test_invalid_budget_flags_and_charge_references_are_rejected(self):
        for updates in [dict(include_in_budget='False'), dict(boq_basis=[101]), dict(boq_basis=[21, 21]),
                        dict(boq_basis=['invalid']), dict(boq_basis=[True]), dict(boq_basis=[102])]:
            p = preliminary()
            p['capex_lines'] = [{**linked(101, 'other', 'percent', 5, True, [21]), **updates}]
            with self.subTest(updates=updates), self.assertRaisesRegex(ValueError, 'CAPEX line'):
                run(p)
        for invalid in [{'93': False}, {'21': 'False'}, [], {'89': 1}]:
            p = project()
            p['settings']['investment_mode'] = 'Detailed BoQ'
            p['boq_budget'] = invalid
            with self.subTest(invalid=invalid), self.assertRaisesRegex(ValueError, 'BoQ budget choices'):
                run(p)
