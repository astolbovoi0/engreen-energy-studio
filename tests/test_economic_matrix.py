"""Known-answer simulations for investment, search and annual cash flows.

The two-hour sample is a calibration case, not a forecast. It starts with an
empty battery, uses no export and has an unconstrained grid. One sunny hour
requires 1 kWh and a dark hour requires 2 kWh. At 0.5 C, each 2 kWh of
storage can shift 1 kWh. Each kWh saved per sample is worth 438 per year.
"""
import itertools
import unittest

from test_sizing_search import project, run


def calibration(mode='None'):
    p = project()
    p['settings'].update(initial_soc=0, distribution_loss=0, objective='Max NPV',
                         pv_size_step=1, battery_size_step=2, buy_price=.1,
                         capex_battery=60, capex_power=20, capex_pv=120)
    p['years'][0].update(discount=0)
    p['components']['pv']['max'] = 5
    p['components']['battery']['max'] = 6
    p['profiles'] = p['profiles'][:2]
    for i, row in enumerate(p['profiles']):
        row.update(grid_available=1, pv_capacity_factor=1-i, load_kW=i+1, priority_load_kW=0)
    p['scenarios'][0].update(budget_mode=mode, pv_budget=290, bess_budget=240, total_budget=380)
    return p


def expected_values(pv, battery):
    """Single-year economics independent of the model's dispatcher and ranking."""
    capex = 120*pv + 70*battery
    # LCOE is measured at the PV bus, so charging counts once even if
    # the last kWh remains stored. Savings count only displaced imports.
    charge = min(max(0, pv-1), battery/2)
    bus = min(1, pv) + charge
    avoided = min(1, pv) + min(charge, 2)
    return dict(gross=capex, npv=438*avoided-capex,
                irr=438*avoided/capex-1 if avoided else None,
                lcoe=capex/(4380*bus) if bus else None,
                grid=4380*(3-avoided))


def allowed(mode):
    for pv, battery in itertools.product(range(6), range(0, 7, 2)):
        if mode == 'Separate' and (120*pv > 290 or 70*battery > 240):
            continue
        if mode == 'Shared' and 120*pv + 70*battery > 380:
            continue
        yield (pv, battery), expected_values(pv, battery)


def sizes(result):
    return result['sizes']['pv'], result['sizes']['battery']


class EconomicMatrix(unittest.TestCase):
    def test_fixed_dispatch_and_returns_on_the_whole_small_grid(self):
        for (pv, battery), expected in allowed('None'):
            with self.subTest(pv=pv, battery=battery):
                p = calibration()
                p['settings']['study'] = 'Simulate'
                p['components']['pv'].update(fixed=pv, optimize=False)
                p['components']['battery'].update(fixed=battery, optimize=False)
                entry = run(p)['results'][0]
                r = entry['result']
                self.assertAlmostEqual(entry['bau']['financial']['npv'], -1314)
                self.assertAlmostEqual(r['annual'][0]['grid'], expected['grid'])
                self.assertEqual(r['boq']['gross'], expected['gross'])
                self.assertAlmostEqual(r['npv'], expected['npv'])
                self.assertAlmostEqual(r['irr'], expected['irr'])
                self.assertAlmostEqual(r['financial']['lcoe_net'], expected['lcoe'])

    def test_complete_search_matches_independent_budget_and_objective_oracles(self):
        for mode, goal in itertools.product(('Shared', 'Separate', 'None'), ('Max NPV', 'Max IRR')):
            with self.subTest(mode=mode, goal=goal):
                p = calibration(mode)
                p['settings']['objective'] = goal
                entries = run(p)['results']
                self.assertEqual(len(entries), 1 if mode == 'None' else 2)
                for entry in entries:
                    options = dict(allowed(entry['case']['budget_mode']))
                    key = 'npv' if goal == 'Max NPV' else 'irr'
                    best = max((z for z in options if options[z][key] is not None),
                               key=lambda z: options[z][key])
                    self.assertTrue(entry['search']['complete'])
                    self.assertEqual(entry['search']['evaluations'], len(options))
                    self.assertEqual(sizes(entry['result']), best)
                    self.assertAlmostEqual(entry['result'][key], options[best][key])
                    self.assertAlmostEqual(entry['search']['sizing_'+key], options[best][key])
                    self.assertEqual(entry['result']['within_reference_budget'],
                                     best in dict(allowed(mode)))

    def test_two_and_three_objective_fronts_and_cache_counts(self):
        # The three efficient designs serve successively more of the load
        # from solar, with rising NPV and falling IRR. Each budget removes
        # the last point. Every other design is dominated or has no IRR.
        for mode, n in itertools.product(('Shared', 'Separate', 'None'), (2, 3)):
            with self.subTest(mode=mode, objectives=n):
                p = calibration(mode)
                p['settings'].update(objective='Multi-objective',
                                     pareto_objectives=['Max NPV', 'Max IRR', 'Min LCOE'][:n])
                entries = run(p)['results']
                for entry in entries:
                    search = entry['search']
                    front = search['pareto']
                    options = dict(allowed(entry['case']['budget_mode']))
                    expected = {(1, 0), (2, 2), (3, 4)} & options.keys()
                    self.assertTrue(front['exact'])
                    self.assertEqual(search['evaluated_designs'], len(options))
                    self.assertEqual(search['evaluations'] + search['reused_evaluations'], len(options))
                    self.assertEqual({sizes(point) for point in front['points']}, expected)
                    self.assertEqual(len(front['points']), len(expected))
                    for point in front['points']:
                        values = point['values']
                        ref = options[sizes(point)]
                        self.assertAlmostEqual(values['npv_vs_bau'], ref['npv'])
                        self.assertAlmostEqual(values['irr_vs_bau_pct'], 100*ref['irr'])
                        if n == 3:
                            self.assertAlmostEqual(values['lcoe_net'], ref['lcoe'])
                        if point['id'] == front['representative_id']:
                            self.assertEqual(sizes(entry['result']), sizes(point))
                self.assertEqual(sum(e['search']['evaluations'] for e in entries), 24)

    def test_spending_preference_is_separate_from_max_npv(self):
        p = calibration('Shared')
        p['scenarios'][0]['total_budget'] = 400
        best, free = run(p)['results']
        p['settings']['budget_policy'] = 'Use available budget'
        spent, still_free = run(p)['results']
        self.assertEqual(best['result']['boq']['gross'], 380)
        self.assertEqual(spent['result']['boq']['gross'], 400)
        self.assertGreater(best['result']['npv'], spent['result']['npv'])
        self.assertEqual(sizes(free['result']), (3, 4))
        self.assertEqual(free['result']['npv'], still_free['result']['npv'])

    def test_existing_battery_can_absorb_added_solar_with_zero_storage_budget(self):
        p = calibration('Separate')
        p['settings'].update(retain_bau_sizes=True, bau_cost_mode='Independent amounts',
                             bau_om_pv=17, bau_om_battery=8, bau_om_power=4)
        p['configuration']['bau_components'].update(pv=True, battery=True)
        p['bau_components']['pv']['fixed'] = 1
        p['bau_components']['battery']['fixed'] = 2
        p['scenarios'][0].update(pv_budget=240, bess_budget=0)
        within, free = run(p)['results']
        for entry, addition, capex, npv in ((within, (1, 0), 120, 318), (free, (2, 2), 380, 496)):
            r = entry['result']
            self.assertEqual(sizes(r), addition)
            self.assertEqual(r['total_sizes']['pv'], 1 + addition[0])
            self.assertEqual(r['total_sizes']['battery'], 2 + addition[1])
            self.assertEqual(r['new_sizes']['power'], addition[1]/2)
            self.assertEqual(r['boq']['gross'], capex)
            for case in (r, entry['bau']):
                self.assertEqual(case['financial']['years'][0]['om'], 29)
            self.assertAlmostEqual(r['npv'], npv)

    def test_sampling_stops_and_history_agree_even_at_initial_population_cap(self):
        # For a large grid, cap before any generation, then allow one
        # generation. A tiny grid is exhausted before the cap instead.
        for method in ('Fast search', 'Genetic algorithm'):
            for maximum, limit, generations, reason, completed in (
                    (100, 4, 3, 'Simulation limit reached', 0),
                    (100, 90, 1, 'Generation limit reached', 1),
                    (1, 4, 3, 'All grid combinations checked', 0)):
                with self.subTest(method=method, maximum=maximum, limit=limit):
                    p = calibration()
                    p['settings'].update(search_method=method, fast_evaluations=limit,
                                         ga_max_evaluations=limit, population=8, generations=generations)
                    p['components']['pv']['max'] = p['components']['battery']['max'] = maximum
                    entry = run(p)['results'][0]
                    search, history = entry['search'], entry['history']
                    self.assertEqual(search['stop_reason'], reason)
                    self.assertEqual(search['complete'], maximum == 1)
                    self.assertEqual(search['generations_completed'], completed)
                    self.assertEqual([h['generation'] for h in history], list(range(completed+1)))
                    self.assertEqual(history[-1]['evaluations'], search['evaluations'])
                    self.assertLessEqual(search['evaluations'], limit)
                    self.assertAlmostEqual(history[-1]['npv'], entry['result']['npv'])

    def test_limited_pareto_spends_only_the_new_simulation_allowance(self):
        p = calibration('Separate')
        p['settings'].update(search_method='Genetic algorithm', population=8,
                             ga_max_evaluations=4, objective='Multi-objective',
                             pareto_objectives=['Max NPV', 'Max IRR'])
        within, free = run(p)['results']
        self.assertEqual(within['search']['generations_completed'], 0)
        self.assertGreater(free['search']['generations_completed'], 0)
        for entry in (within, free):
            search = entry['search']
            self.assertEqual(search['evaluations'], 4)
            self.assertFalse(search['pareto']['exact'])
            self.assertEqual(search['generations_completed'], entry['history'][-1]['generation'])
            for point in search['pareto']['points']:
                ref = expected_values(*sizes(point))
                self.assertAlmostEqual(point['values']['npv_vs_bau'], ref['npv'])
                self.assertAlmostEqual(point['values']['irr_vs_bau_pct'], 100*ref['irr'])
        self.assertGreaterEqual(free['search']['reused_evaluations'], len(within['search']['pareto']['points']))

    def test_twenty_year_discounted_cash_flows_and_interpolated_solar(self):
        # Each kWh of PV directly avoids an import. Only physical energy is
        # interpolated. Changes of tariff, discount and cost apply each year.
        for growth, estimate, allocation in ((False, True, 'End points'), (True, False, 'End points'),
                                             (True, True, 'End points'), (True, True, 'Year 5 shares')):
            with self.subTest(growth=growth, estimate=estimate, allocation=allocation):
                p = calibration()
                p['settings'].update(study='Simulate', life=20, annual_state_mode='Repeat initial state',
                                     pv_degradation_pct=1., growth_enabled=growth,
                                     estimate_energy=estimate, pv_loss_allocation=allocation)
                p['years'] = [dict(p['years'][0], year=i, discount=3+i%4, grid_factor=1+.02*i,
                                   om_factor=1+.05*i, replacement_factor=.8) for i in range(1, 21)]
                p['components']['pv'].update(fixed=1, optimize=False, grant=20, om=2,
                                             replacement_year=7, replacement_pct=40, residual=10)
                p['components']['battery'].update(fixed=0, optimize=False)
                r = run(p)['results'][0]['result']
                self.assertEqual(len(r['dispatch']), 12 if growth and estimate else 40)
                self.assertEqual(r['financial']['net_capex'], 96)
                npv, factor = -96, 1.
                for i, (year, row) in enumerate(zip(r['annual'], r['financial']['years'], strict=True), 1):
                    interpolated = growth and estimate and 5 < i < 20
                    fraction = .99**(i-1)
                    if interpolated:
                        fraction = .99**4 + (.99**19 - .99**4) * (i-5)/15
                    self.assertEqual(bool(year.get('estimated')), interpolated)
                    self.assertAlmostEqual(year['pv'], 4380*fraction)
                    factor /= 1 + (3+i%4)/100
                    maintenance = 2.4 * (1+.05*i)
                    replacement = 38.4 if i == 7 else 0
                    credit = 12 if i == 20 else 0
                    npv += (438*fraction*(1+.02*i) - maintenance - replacement + credit) * factor
                    self.assertAlmostEqual(row['factor'], factor)
                    self.assertAlmostEqual(row['replacement'], replacement)
                    self.assertAlmostEqual(row['residual'], credit)
                self.assertAlmostEqual(r['npv'], npv)


if __name__ == '__main__':
    unittest.main()
