"""System autonomy on a virtual day drawn from the ordinary project dispatch."""
import unittest
from unittest.mock import patch

from test_autonomy import fixture, model, project, result


def grid_project(**options):
    p = project()
    p['settings'].update(system='Grid connected', grid_mode='Always available',
                         use_battery_grid=False)
    p['autonomy'] = dict(enabled=True, day='Average', year=1, scope='Total',
                         minimum=0, include_diesel=False)
    p['autonomy'].update(options)
    return p


def storage_search(minimum):
    p = grid_project(minimum=minimum)
    p['settings'].update(study='Optimize', search_method='Complete search',
                         battery_size_step=10, investment_mode='Preliminary component costs',
                         capex_pv=0, capex_battery=100, capex_power=0, capex_grid=0,
                         capex_diesel=0, capex_other=0, objective='Max NPV', use_bau=True)
    p['components']['battery'].update(optimize=True, min=20, max=40)
    return p


class AverageAutonomyTests(unittest.TestCase):
    def test_virtual_day_does_not_extend_real_year_or_change_service_and_costs(self):
        p = grid_project()
        p['settings'].update(period_mode='Full year',grid_mode='Profile',use_battery_grid=True,
                             service_enabled=True,service_min=90,service_period='Daily',
                             service_unit='Percent',service_scope='Total',service_aggregation='Each period')
        p['components']['pv']['fixed'] = 20
        p['profiles'] = fixture(hours=8760)['profiles']
        for i, row in enumerate(p['profiles']):
            row.update(grid_available=int(i%24 != 18),pv_capacity_factor=int(7<=i%24<17))
        tested = result(p)
        p.pop('autonomy')
        normal = result(p)
        self.assertEqual(len(tested['dispatch']), 8760)
        self.assertEqual(tested['autonomy']['days_considered'], 365)
        self.assertAlmostEqual(tested['autonomy']['soc'],
                               100*sum(r['soc_end'] for r in normal['dispatch'])/(8760*20))
        for key in ('annual', 'dispatch', 'service', 'financial', 'npv'):
            self.assertEqual(tested[key], normal[key])

    def test_generator_charging_obeys_priority_and_battery_headroom(self):
        p = grid_project(include_diesel=True, tank=20, fill=100)
        p['settings'].update(initial_soc=75,diesel_start_trigger='At outage start',
                             diesel_charge_battery=True,diesel_charge_target='Full battery')
        p['profiles'] = p['profiles'][:24]
        p['components']['pv']['fixed'] = 20
        p['profiles'][-1]['pv_capacity_factor'] = 1
        p['profiles'][0]['load_kW'] = 35
        # Full after the last interval only. Demand at midnight exceeds available power.
        for order, expected in [('diesel,pv,grid', 5*23/24/4),('pv,grid,diesel',0)]:
            p['settings']['charge_order'] = order
            trial = result(p)['autonomy']['trials'][23]
            self.assertAlmostEqual(trial['hours'], 1)
            self.assertAlmostEqual(trial['fuel_used_l'], expected)
            self.assertAlmostEqual(trial['end_soc_pct'], 100)

    def test_midnight_and_first_unserved_quarter_hour(self):
        p = grid_project(minimum=1)
        p['settings']['step'] = .25
        p['profiles'] = fixture(hours=96, step=.25)['profiles']
        p['configuration']['components']['battery'] = False
        p['settings']['charge_order'] = None  # Inactive storage input.
        for i, row in enumerate(p['profiles']):
            row['pv_capacity_factor'] = int(i != 1)  # Loss of supply at 00:15 only.
        x = result(p)
        a = x['autonomy']
        self.assertEqual([t['start'] for t in a['trials']], list(range(0, 1440, 60)))
        self.assertEqual([t['hours'] for t in a['trials']],
                         [(-hour) % 24 + .25 for hour in range(24)])
        self.assertEqual(a['mean_h'], 11.75)
        self.assertEqual(a['hours'], a['min_h'])
        self.assertEqual(a['min_h'], .25)
        self.assertEqual(a['start'], 0)
        self.assertIsNone(a['soc'])
        self.assertFalse(x['feasible'])
        self.assertAlmostEqual(x['constraint_violations']['autonomy_shortfall_h'], .75)

    def test_average_actual_ac_production_and_load_by_time_slot(self):
        p = grid_project()
        p['settings']['pv_inverter_kw'] = 6
        for i, row in enumerate(p['profiles']):
            row.update(load_kW=10 if i < 24 else 6, pv_capacity_factor=int(i < 24))
        # Mean load 8 kW. Clipped PV is (6 + 0)/2 = 3 kW. 20 kWh covers 4 h.
        a = result(p)['autonomy']
        self.assertEqual(a['days_considered'], 2)
        self.assertEqual([t['hours'] for t in a['trials']], [4] * 24)
        p['autonomy']['scope'] = 'Priority'  # 4 kW critical demand.
        self.assertAlmostEqual(result(p)['autonomy']['min_h'], 20)

    def test_reference_year_soc_without_retaining_hourly_dispatch(self):
        p = grid_project(year=2)
        p['settings'].update(initial_soc=0, life=2)
        p['components']['pv']['fixed'] = 20
        p['years'].append(dict(p['years'][0], year=2, profile='Peak'))
        p['profiles'] += [dict(row, profile='Peak', pv_capacity_factor=int(i % 24 == 0))
                          for i, row in enumerate(p['profiles'])]
        x = result(p)
        a = x['autonomy']
        # Year 1 is empty. Year 2 has 24 endpoints at 10 kWh and 24 at 20 kWh.
        self.assertAlmostEqual(a['soc'], 75)
        self.assertAlmostEqual(a['trials'][1]['hours'], 1.5)
        limited = model.run(p, log=lambda _: None, dispatch_limit=1)['results'][0]['result']
        self.assertEqual(limited['autonomy'], a)

    def test_blackout_releases_reserve_down_to_dod_floor(self):
        p = grid_project()
        p['settings'].update(dod=.8, reserve=10, use_battery_grid=True)
        x = result(p)
        # In normal operation the 20 kWh BESS retains 4 kWh floor + 10 kWh reserve.
        self.assertEqual(x['dispatch'][0]['soc_end'], 14)
        self.assertAlmostEqual(x['autonomy']['soc'], 70)
        for t in x['autonomy']['trials']:
            self.assertAlmostEqual(t['hours'], 1)
            self.assertAlmostEqual(t['end_soc_pct'], 20)

    def test_diesel_only_changes_the_virtual_test(self):
        p = grid_project()
        p['settings'].update(system='Off-grid', diesel_start_trigger='At outage start',
                             service_enabled=True, service_min=100, service_period='Daily',
                             service_unit='Percent', service_scope='Total',
                             service_aggregation='Each period')
        excluded = result(p)
        self.assertGreater(excluded['annual'][0]['diesel'], 0)
        self.assertFalse(excluded['autonomy']['include_diesel'])
        for t in excluded['autonomy']['trials']:
            self.assertAlmostEqual(t['hours'], 2)
            self.assertEqual(t['fuel_used_l'], 0)
        p['autonomy'].update(include_diesel=True, tank=5, fill=25)
        included = result(p)
        for t in included['autonomy']['trials']:
            # Each independent trial starts with 1.25 litres (5 kWh) and 20 kWh stored.
            self.assertAlmostEqual(t['hours'], 2.5)
            self.assertAlmostEqual(t['fuel_used_l'], 1.25)
        p.pop('autonomy')
        normal = result(p)
        for key in ('annual', 'dispatch', 'service', 'financial', 'npv'):
            self.assertEqual(excluded[key], normal[key])
            self.assertEqual(included[key], normal[key])

    def test_duration_cap_and_no_reset_at_midnight(self):
        p = grid_project(minimum=24)
        p['components']['pv']['fixed'] = 20
        for i, row in enumerate(p['profiles']):
            row['pv_capacity_factor'] = int(i % 24 not in (0, 1, 22, 23))
        a = result(p)['autonomy']
        self.assertTrue(a['trials'][0]['lower_bound'])
        self.assertEqual(a['trials'][0]['hours'], 24)
        self.assertEqual(a['trials'][23]['hours'], 2)
        self.assertFalse(a['lower_bound'])
        self.assertFalse(a['passed'])
        self.assertAlmostEqual(a['mean_h'], sum(t['hours'] for t in a['trials']) / 24)
        for row in p['profiles']:
            row['pv_capacity_factor'] = 1
        a = result(p)['autonomy']
        self.assertTrue(a['passed'])
        self.assertTrue(a['lower_bound'])
        self.assertEqual((a['min_h'], a['mean_h']), (24, 24))

    def test_grid_optimizer_uses_minimum_and_preserves_service_target(self):
        p = storage_search(3)
        p['settings'].update(service_enabled=True, service_min=100, service_period='Daily',
                             service_unit='Percent', service_scope='Total',
                             service_aggregation='Each period')
        x = result(p)
        self.assertEqual(x['sizes']['battery'], 30)
        self.assertAlmostEqual(x['service']['shortfall_h'], 0)
        self.assertAlmostEqual(x['autonomy']['min_h'], 3)
        self.assertTrue(x['feasible'])
        p['autonomy']['minimum'] = 0
        with patch.object(model.autonomy, 'evaluate', wraps=model.autonomy.evaluate) as trials:
            reported = result(p)
        self.assertEqual(reported['sizes']['battery'], 20)
        self.assertEqual(len(reported['autonomy']['trials']), 24)
        self.assertEqual(trials.call_count, 1)

    def test_quick_search_uses_correct_reference_year_and_inventory(self):
        p = storage_search(2.9)
        p['settings'].update(life=2, optimization_precision='Quick', initial_soc=0)
        p['components']['pv']['fixed'] = 20
        p['years'].append(dict(p['years'][0], year=2, profile='No PV'))
        p['profiles'] += [dict(row, profile='No PV') for row in p['profiles']]
        # A 30 kWh battery fills in the first three hours of year 1. Sizing on
        # year 2 in isolation would see an empty battery for every candidate.
        for row in p['profiles'][:3]:
            row['pv_capacity_factor'] = 1
        for mode, year, expected_h in [('Repeat initial state', 1, 2.9375),
                                       ('Continuous', 2, 3)]:
            with self.subTest(mode=mode, year=year):
                p['settings']['annual_state_mode'] = mode
                p['autonomy']['year'] = year
                x = result(p)
                self.assertEqual(x['sizing_year']['year'], 2)
                self.assertEqual(x['sizes']['battery'], 30)
                self.assertAlmostEqual(x['autonomy']['min_h'], expected_h)
                self.assertTrue(x['feasible'])

    def test_incomplete_day_and_out_of_range_targets_are_rejected(self):
        for minimum in (-1, 24.01):
            with self.assertRaisesRegex(ValueError, 'System autonomy'):
                result(grid_project(minimum=minimum))
        p = grid_project()
        p['profiles'] = p['profiles'][:23]
        with self.assertRaisesRegex(ValueError, 'System autonomy'):
            result(p)

    def test_growth_and_degradation_follow_the_physical_year(self):
        p = grid_project(year=5)
        p['settings'].update(life=20, growth_enabled=True, estimate_energy=True,
                             post_growth_pct=.5, pv_degradation_pct=.5)
        p['years'] = [dict(p['years'][0], year=i) for i in range(1, 21)]
        for row in p['profiles']:
            row['pv_capacity_factor'] = .5
        for year in (5, 20):
            p['autonomy']['year'] = year
            deficit = 10 * 1.005 ** (year - 5) - 5 * .995 ** (year - 1)
            self.assertAlmostEqual(result(p)['autonomy']['min_h'], 20 / deficit)
        p['autonomy']['year'] = 6
        with self.assertRaisesRegex(ValueError, 'System autonomy'):
            result(p)
