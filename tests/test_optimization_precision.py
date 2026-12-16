"""Numerical checks of search basis, shortlist bounds and paired cache isolation."""
import copy
import json
import unittest
from unittest.mock import patch

from test_sizing_year_only import study, solve
from test_sizing_search import project, run
import model
from progress import PREFIX


class PrecisionTests(unittest.TestCase):
    def test_projected_and_full_objectives_can_choose_different_sizes(self):
        p=study()
        p['settings']['capex_pv']=1500
        # The fifth year is sunny, while the other seven have no solar yield.
        legacy=solve(p)
        p['settings']['optimization_precision']='Quick'
        quick=solve(p)
        self.assertEqual(quick['search'],legacy['search'])
        self.assertEqual(quick['result']['sizes']['pv'],6)
        self.assertLess(quick['result']['npv'],0)
        for precision in ('Standard','Detailed'):
            p['settings']['optimization_precision']=precision
            previous=copy.deepcopy(p)
            a=solve(p)
            self.assertEqual(p,previous)
            self.assertEqual(a['result']['sizes']['pv'],0)
            self.assertEqual(a['search']['sizing_npv'],a['result']['npv'])
            self.assertEqual(a['search']['full_horizon_designs'],4)
            self.assertTrue(a['search']['complete'])
            self.assertEqual(a['search']['screening_designs'],4 if precision=='Standard' else 0)

    def test_standard_controls_the_low_cost_design_and_checks_valid_neighbours(self):
        p=study()
        p['components']['pv']['max']=22
        p['settings'].update(optimization_precision='Standard',capex_pv=1500,pv_size_step=1)
        p['scenarios'][0].update(run_without_budget=True,budget_mode='Separate',pv_budget=19500,bess_budget=0)
        original=model.evaluate
        full=[]
        def trace(project,z,*args,**kwargs):
            if len(project['years'])>1 and len(args)==3:full.append(z['pv'])
            return original(project,z,*args,**kwargs)
        messages=[]
        with patch.object(model,'evaluate',side_effect=trace):
            entries=model.run(p,log=messages.append)['results']
        self.assertEqual(len(full),len(set(full)))
        self.assertIn(0,full)
        self.assertIn(1,full)
        for entry in entries:
            info=entry['search']
            self.assertTrue(info['verification_changed_sizes'])
            self.assertTrue(info['screening_complete'])
            self.assertFalse(info['complete'])
            self.assertEqual(entry['result']['sizes']['pv'],0)
            self.assertLessEqual(info['neighbour_rounds'],3)
            self.assertLessEqual(info['full_horizon_designs'],9+2*3)
            self.assertTrue(entry['result']['within_budget'])
        self.assertGreater(entries[1]['search']['full_horizon_reused'],0)
        events=[json.loads(line[len(PREFIX):]) for line in messages if line.startswith(PREFIX)]
        ends=[e for e in events if e['kind']=='search_complete']
        self.assertEqual(len(ends),2)
        for event,entry in zip(ends,entries):
            self.assertEqual(event['best']['sizes'],entry['result']['sizes'])
            self.assertEqual(event['best']['npv'],entry['result']['npv'])

    def test_detailed_replays_the_same_growth_schedule_as_final_for_each_candidate(self):
        for estimate in [False,True]:
            p=study(20)
            p['settings'].update(optimization_precision='Detailed',growth_enabled=True,
                estimate_energy=estimate,pv_loss_allocation='End points',post_growth_pct=2)
            original=model.operate
            calls=[]
            def trace(project,sizes,groups,calendars,detail=False,*args,**kwargs):
                annual,dispatch=original(project,sizes,groups,calendars,detail,*args,**kwargs)
                if not detail:
                    self.assertFalse(dispatch)
                    self.assertEqual(len(annual),20)
                    self.assertEqual(sum(bool(y.get('estimated')) for y in annual),14 if estimate else 0)
                    calls.append(sizes['pv'])
                return annual,dispatch
            with patch.object(model,'operate',side_effect=trace):
                a=solve(p)
            self.assertCountEqual(calls,[0,2,4,6])
            self.assertAlmostEqual(a['result']['npv'],a['search']['sizing_npv'])
            self.assertEqual(a['search']['sizing_feasible'],a['result']['feasible'])

    def test_pareto_rebuilds_every_displayed_vector_on_the_final_basis(self):
        p=study()
        p['settings'].update(objective='Multi-objective',pareto_objectives=['Max NPV','Max load served'],
                             annual_state_mode='Continuous',capex_pv=1500)
        entries={}
        for precision in ('Standard','Detailed'):
            p['settings']['optimization_precision']=precision
            a=solve(p)
            data=a['search']['pareto']
            self.assertTrue(data['exact'])
            self.assertEqual(data['optimization_precision'],precision)
            self.assertEqual(data['evaluations'],4)
            for row in data['points']:
                r=run(p,overrides={a['name']:row['sizes']})['results'][0]['result']
                self.assertAlmostEqual(row['values']['npv_vs_bau'],r['npv'])
                self.assertAlmostEqual(row['values']['served_pct'],r['served_pct'])
                self.assertEqual(row['feasible'],r['feasible'])
                self.assertFalse('annual' in row or 'dispatch' in row)
            entries[precision]=data['points']
        self.assertEqual(entries['Standard'],entries['Detailed'])

    def test_pareto_approximation_never_claims_an_exact_full_front(self):
        p=study()
        p['components']['pv']['max']=60
        p['settings'].update(optimization_precision='Standard',objective='Multi-objective',
                             pareto_objectives=['Max NPV','Max IRR'],pv_size_step=1)
        a=solve(p)
        info=a['search']
        self.assertTrue(info['screening_complete'])
        self.assertFalse(info['complete'])
        self.assertFalse(info['pareto']['exact'])
        self.assertEqual(info['pareto']['evaluations'],info['full_horizon_designs'])
        self.assertLessEqual(info['full_horizon_designs'],25+3*2*3)
        self.assertAlmostEqual(info['sizing_npv'],a['result']['npv'])

    def test_one_year_needs_no_verification_pass(self):
        p=project()
        for mode in ('Quick','Standard','Detailed'):
            p['settings']['optimization_precision']=mode
            for entry in run(p)['results']:
                info=entry['search']
                self.assertEqual(info['screening_designs'],0)
                self.assertEqual(info['full_horizon_designs'],info['evaluations'])
                self.assertEqual(info['neighbour_designs'],0)
                self.assertEqual(info['sizing_npv'],entry['result']['npv'])

    def test_ga_initial_population_guard_preserves_small_grids_and_legacy_runs(self):
        p=project()
        p['settings'].update(search_method='Genetic algorithm',population=6,ga_max_evaluations=6,elite=1,tournament=2)
        run(p)
        p['settings']['optimization_precision']='Standard'
        with self.assertRaisesRegex(ValueError,'population'):run(p)
        p['settings']['ga_max_evaluations']=12
        run(p)
        p['settings'].update(ga_max_evaluations=6)
        p['components']['pv']['max']=2
        run(p)
        p['settings']['optimization_precision']='invalid'
        with self.assertRaisesRegex(ValueError,'precision'):run(p)
        p['settings']['study']='Simulate'
        run(p)


if __name__=='__main__':unittest.main()
