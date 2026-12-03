"""Independent adversarial review of constrained Pareto sizing.

The oracle deliberately uses pairwise comparisons and independently reconstructs
objective values from cash flows/energy, rather than the production sweep or
the exported Pareto-metric helper.
"""
import copy
import itertools
import math
import random
import sys
import unittest
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'public'))
import model
import pareto
from test_sizing_search import project as sizing_project


def brute_front(candidates):
    eligible = [row for row in candidates if row['_valid']]
    if not eligible:
        return []
    feasible = [row for row in eligible if row['feasible']]
    if feasible:
        eligible = feasible
    else:
        least = min(row['violation'] for row in eligible)
        eligible = [row for row in eligible if row['violation'] == least]
    answer = []
    for candidate in eligible:
        dominated = any(
            all(a <= b for a, b in zip(other['_vector'], candidate['_vector']))
            and any(a < b for a, b in zip(other['_vector'], candidate['_vector']))
            for other in eligible
        )
        if not dominated:
            answer.append(candidate)
    unique = {}
    for row in answer:
        vector = row['_vector']
        if vector not in unique or row['_tie'] < unique[vector]['_tie']:
            unique[vector] = row
    return list(unique.values())


def candidate(vector, identity, feasible=True, violation=0, valid=True, gross=0):
    return dict(_vector=tuple(vector), _tie=(gross, (identity,)), _valid=valid,
                feasible=feasible, violation=violation)


def independent_candidate(result, baseline, objectives):
    financial = result['financial']
    values = {
        'Max NPV': financial['npv'] - baseline['financial']['npv'] if baseline else None,
        'Min LCOE': financial['lcoe_net'],
        'Max load served': 100 * sum(year['served'] for year in result['annual']) / sum(year['load'] for year in result['annual']),
        'Min CO2': sum(year['emissions'] for year in financial['years']),
    }
    selected = [values[goal] for goal in objectives]
    valid = all(value is not None and math.isfinite(value) for value in selected)
    vector = tuple(-value if goal in ('Max NPV', 'Max load served') else value
                   for goal, value in zip(objectives, selected)) if valid else ()
    point = candidate(vector, 0, result['feasible'], result['violation'], valid)
    point['_tie'] = (result['boq']['gross'], tuple(result['sizes'][key] for key in model.KEYS))
    point['sizes'] = result['sizes']
    return point


def point_vector(point, objectives):
    keys = {'Max NPV': 'npv_vs_bau', 'Min LCOE': 'lcoe_net',
            'Max load served': 'served_pct', 'Min CO2': 'emissions_kg'}
    return tuple((-1 if goal in ('Max NPV', 'Max load served') else 1) * point['values'][keys[goal]] for goal in objectives)


def reviewed_project(objectives, budget='None'):
    project = sizing_project()
    project['settings'].update(objective='Multi-objective', pareto_objectives=objectives,
                               grid_emissions=.6, diesel_emissions=2.68,
                               budget_policy='Best objective')
    project['configuration']['emissions'] = 'Min CO2' in objectives
    project['scenarios'][0]['budget_mode'] = budget
    return project


class ParetoIndependentReviewTests(unittest.TestCase):
    def test_sweep_matches_pairwise_oracle_with_ties_and_constraints(self):
        for dimensions, seed in itertools.product((2, 3), range(8)):
            rng = random.Random(seed)
            population = [candidate([rng.randrange(12) for _ in range(dimensions)], i,
                                    feasible=i % 4 != 0, violation=i % 3 + 1,
                                    valid=i % 11 != 0, gross=rng.randrange(100))
                          for i in range(90)]
            self.assertEqual(
                {(row['_vector'], row['_tie']) for row in pareto.frontier(population)},
                {(row['_vector'], row['_tie']) for row in brute_front(population)},
                (dimensions, seed),
            )
        # A spectacular objective value cannot displace a feasible design.
        points = [candidate((100, 100), 0), candidate((-1000, -1000), 1, False, .1)]
        self.assertEqual(pareto.frontier(points), [points[0]])
        # With no feasible design, only the least violated diagnostics remain.
        points = [candidate((100, 100), 0, False, 1), candidate((-1000, -1000), 1, False, 2)]
        self.assertEqual(pareto.frontier(points), [points[0]])

    def test_rank_and_crowding_preserve_tradeoff_extremes_with_constant_axis(self):
        points = [candidate((1, 0, 10), 0), candidate((1, 5, 5), 1),
                  candidate((1, 10, 0), 2), candidate((1, 7, 7), 3),
                  candidate((1, 9, 9), 4)]
        ranks, distances = pareto.rank_and_crowding(points)
        self.assertEqual([ranks[i] for i in range(5)], [0, 0, 0, 1, 2])
        self.assertTrue(math.isinf(distances[0]) and math.isinf(distances[2]))
        self.assertEqual(distances[1], 2)
        self.assertEqual(pareto.environmental_selection(points, 2), [points[0], points[2]])
        equal = [candidate((5, 5, 5), i) for i in range(3)]
        self.assertEqual(pareto.crowding(equal, [0, 1, 2]), {0: 0, 1: 0, 2: 0})

    def test_complete_real_model_matches_all_admissible_grid_designs(self):
        configurations = [
            (['Max NPV', 'Max load served'], 'Separate', False),
            (['Min LCOE', 'Max load served', 'Min CO2'], 'Shared', False),
            (['Max NPV', 'Max load served', 'Min CO2'], 'Separate', True),
        ]
        for objectives, budget, constrained in configurations:
            with self.subTest(objectives=objectives, budget=budget, constrained=constrained):
                project = reviewed_project(objectives, budget)
                project['scenarios'][0]['total_budget'] = 300
                if constrained:
                    project['settings'].update(limit_unserved=True, max_unserved_pct=42)
                output = model.run(project, log=lambda _: None)
                self.assertEqual(len(output['results']), 2)
                for entry in output['results']:
                    effective = model.scenario_project(copy.deepcopy(project), entry['case'])
                    groups, _ = model.validate(effective)
                    calendars = {year['year']: model.availability(groups[year['profile']], effective['settings'], entry['case'], year['year']) for year in effective['years']}
                    candidates = []
                    for pv, battery in itertools.product((0, 2, 4), repeat=2):
                        sizes = dict(pv=pv, battery=battery, power=.5 * battery, diesel=0, grid=100)
                        investment = model.boq(effective, sizes)
                        if model.budget_ok(investment, entry['case']) and investment['equity'] >= 0:
                            result = model.evaluate(effective, sizes, groups, calendars, entry['bau'])
                            candidates.append(independent_candidate(result, entry['bau'], objectives))
                    expected = brute_front(candidates)
                    actual = entry['search']['pareto']
                    self.assertTrue(actual['exact'])
                    self.assertEqual({tuple(point['sizes'][key] for key in model.KEYS) for point in actual['points']},
                                     {tuple(point['sizes'][key] for key in model.KEYS) for point in expected})
                    by_sizes = {tuple(point['sizes'][key] for key in model.KEYS): point for point in expected}
                    for point in actual['points']:
                        self.assertTrue(model.budget_ok(model.boq(effective, point['sizes']), entry['case']))
                        oracle = by_sizes[tuple(point['sizes'][key] for key in model.KEYS)]
                        for shown, calculated in zip(point_vector(point, objectives), oracle['_vector']):
                            self.assertAlmostEqual(shown, calculated, places=8)
                    if any(point['feasible'] for point in candidates):
                        self.assertTrue(all(point['feasible'] for point in actual['points']))

    def test_sampled_front_is_nondominated_among_actual_evaluations_and_marked_approximate(self):
        objectives = ['Max NPV', 'Max load served', 'Min CO2']
        project = reviewed_project(objectives)
        project['settings'].update(search_method='Genetic algorithm', population=4,
                                   ga_max_evaluations=4, generations=8)
        project['components']['pv']['max'] = 100
        project['components']['battery']['max'] = 100
        original = model.evaluate
        evaluated = []
        def capture(*args, **kwargs):
            result = original(*args, **kwargs)
            detail = args[5] if len(args) > 5 else kwargs.get('detail', False)
            if not detail:
                evaluated.append(result)
            return result
        with patch.object(model, 'evaluate', side_effect=capture):
            entry = model.run(project, log=lambda _: None)['results'][0]
        frontier = entry['search']['pareto']
        self.assertFalse(frontier['exact'])
        self.assertLessEqual(len(evaluated), 4)
        expected = brute_front([independent_candidate(row, entry['bau'], objectives) for row in evaluated])
        self.assertEqual({tuple(point['sizes'][key] for key in model.KEYS) for point in frontier['points']},
                         {tuple(point['sizes'][key] for key in model.KEYS) for point in expected})

    def test_undefined_lcoe_is_excluded_and_npv_needs_a_bau(self):
        project = reviewed_project(['Min LCOE', 'Max load served'])
        project['settings'].update(system='Off-grid', use_bau=False)
        project['components']['grid']['fixed'] = 0
        entry = model.run(project, log=lambda _: None)['results'][0]
        frontier = entry['search']['pareto']
        self.assertGreaterEqual(frontier['undefined_objectives_count'], 1)
        self.assertTrue(all(point['values']['lcoe_net'] is not None and point['values']['served_pct'] > 0 for point in frontier['points']))
        self.assertTrue(all(point['metrics']['npv_vs_bau'] is None for point in frontier['points']))
        project['settings']['pareto_objectives'] = ['Max NPV', 'Max load served']
        with self.assertRaisesRegex(ValueError, 'BAU reference'):
            model.run(project, log=lambda _: None)

    def test_every_lcoe_undefined_yields_an_empty_front_and_explicit_status(self):
        project = reviewed_project(['Min LCOE', 'Max load served'])
        project['settings'].update(system='Off-grid', use_bau=False)
        project['components']['grid']['fixed'] = 0
        project['components']['pv']['max'] = 0
        project['components']['battery']['max'] = 0
        entry = model.run(project, log=lambda _: None)['results'][0]
        self.assertEqual(entry['search']['pareto']['points'], [])
        self.assertIsNone(entry['search']['pareto']['representative_id'])
        self.assertIsNone(entry['result']['financial']['lcoe_net'])
        self.assertIn('defined', entry['search']['pareto']['status'])

    def test_selecting_a_frontier_alternative_recalculates_its_full_dispatch(self):
        objectives = ['Max NPV', 'Max load served']
        project = reviewed_project(objectives)
        project['settings'].update(capex_pv=10000, capex_battery=5000)
        run = model.run(project, log=lambda _: None)
        entry = run['results'][0]
        alternatives = entry['search']['pareto']['points']
        self.assertGreater(len(alternatives), 1)
        chosen = next(point for point in alternatives if point['sizes'] != entry['result']['sizes'])
        selected = model.run(project, {entry['name']: chosen['sizes']}, log=lambda _: None)['results'][0]
        self.assertTrue(selected['manual_override'])
        self.assertEqual(selected['result']['sizes'], chosen['sizes'])
        self.assertEqual(len(selected['result']['dispatch']), len(project['profiles']))
        self.assertTrue(selected['result']['feasible'])
        self.assertAlmostEqual(selected['result']['pareto_metrics']['npv_vs_bau'], chosen['values']['npv_vs_bau'])
        self.assertAlmostEqual(selected['result']['served_pct'], chosen['values']['served_pct'])

    def test_budget_frontier_seeds_do_not_consume_the_unrestricted_simulation_budget(self):
        project = reviewed_project(['Max NPV', 'Max load served'], 'Shared')
        project['settings'].update(search_method='Genetic algorithm', population=4,
                                   ga_max_evaluations=4, pv_size_step=1, capex_pv=10000)
        project['components']['pv']['max'] = 6
        project['components']['battery'].update(optimize=False, fixed=0)
        project['scenarios'][0]['total_budget'] = 30000
        original = model.evaluate
        simulations = []
        def capture(*args, **kwargs):
            result = original(*args, **kwargs)
            detail = args[5] if len(args) > 5 else kwargs.get('detail', False)
            if not detail:
                simulations.append(tuple(result['sizes'][key] for key in model.KEYS))
            return result
        with patch.object(model, 'evaluate', side_effect=capture):
            within, unrestricted = model.run(project, log=lambda _: None)['results']
        bounded_sizes = {point['sizes']['pv'] for point in within['search']['pareto']['points']}
        unrestricted_sizes = {point['sizes']['pv'] for point in unrestricted['search']['pareto']['points']}
        self.assertEqual(bounded_sizes, {0, 1, 2, 3})
        self.assertTrue(bounded_sizes.issubset(unrestricted_sizes))
        self.assertIn(6, unrestricted_sizes)
        self.assertTrue(all(entry['search']['evaluations'] <= 4 for entry in (within, unrestricted)))
        self.assertGreaterEqual(unrestricted['search']['reused_evaluations'], 4)
        self.assertEqual(len(simulations), sum(entry['search']['evaluations'] for entry in (within, unrestricted)))
        self.assertEqual(len(simulations), len(set(simulations)))


if __name__ == '__main__':
    unittest.main()
