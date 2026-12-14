"""Independent numerical oracles and integration checks for Pareto sizing."""
import copy
import itertools
import json
import math
import sys
import unittest
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'public'))
import model,pareto
from progress import PREFIX
from test_sizing_search import project as sizing_project


def project(goals=None):
    p=sizing_project()
    p['settings'].update(objective='Multi-objective',pareto_objectives=goals or ['Max NPV','Max load served'],
        capex_pv=5000,capex_battery=4000,grid_emissions=.6,diesel_emissions=2.7)
    p['configuration']['emissions']=True
    p['scenarios'][0]['budget_mode']='None'
    return p


def vectors(entry):
    data=entry['search']['pareto']
    return {tuple(point['values'][goal['key']] for goal in data['objectives']) for point in data['points']}


def oracle(candidates,directions):
    """Exhaustive pairwise dominance, deliberately independent of the sweep."""
    if not candidates:return set()
    best=min((not feasible,0 if feasible else violation) for values,feasible,violation in candidates)
    rows=[values for values,feasible,violation in candidates if (not feasible,0 if feasible else violation)==best]
    def dominates(a,b):
        pairs=[(x if direction=='min' else -x,y if direction=='min' else -y) for x,y,direction in zip(a,b,directions)]
        return all(x<=y for x,y in pairs) and any(x<y for x,y in pairs)
    return {row for row in rows if not any(dominates(other,row) for other in rows)}


class ParetoTests(unittest.TestCase):
    def test_complete_two_and_three_objective_fronts_match_brute_force_dispatch(self):
        for goals in [['Max NPV','Max load served'],['Max NPV','Min LCOE','Max load served'],['Max NPV','Max load served','Min CO2']]:
            with self.subTest(goals=goals):
                p=project(goals);entry=model.run(p,log=lambda _:None)['results'][0]
                q=model.scenario_project(p,p['scenarios'][0]);grouped,_=model.validate(q)
                calendar={y['year']:model.availability(grouped[y['profile']],q['settings'],p['scenarios'][0],y['year']) for y in q['years']}
                expected=[];data=entry['search']['pareto']
                for pv,battery in itertools.product([0,2,4],repeat=2):
                    result=model.evaluate(q,dict(pv=pv,battery=battery,power=battery*.5,diesel=0,grid=100),grouped,calendar,entry['bau'])
                    metrics=dict(npv_vs_bau=result['financial']['npv']-entry['bau']['financial']['npv'],
                        lcoe_net=result['financial']['lcoe_net'],served_pct=result['served_pct'],
                        emissions_kg=sum(row['emissions'] for row in result['financial']['years']))
                    if 'Min LCOE' in goals and metrics['lcoe_net'] is None:continue
                    expected.append((tuple(metrics[goal['key']] for goal in data['objectives']),result['feasible'],result['violation']))
                self.assertEqual(vectors(entry),oracle(expected,[goal['direction'] for goal in data['objectives']]))
                self.assertTrue(data['exact']);self.assertEqual(entry['search']['evaluations'],9)
                self.assertGreater(len(data['points']),1,'opposing costs and service must retain real trade-offs')
                self.assertEqual(next(point for point in data['points'] if point['id']==data['representative_id'])['sizes'],entry['result']['sizes'])
                self.assertIn('not a recommendation',data['representative_rule'])
                self.assertTrue(all('dispatch' not in point and 'annual' not in point and 'financial' not in point for point in data['points']))

    def test_zero_npv_is_valid_and_metrics_do_not_read_an_arbitrary_score(self):
        entry=model.run(project(),log=lambda _:None)['results'][0]
        self.assertIn(0,[point['metrics']['npv_vs_bau'] for point in entry['search']['pareto']['points']])
        for point in entry['search']['pareto']['points']:
            self.assertIn('priority_unserved_kwh',point['metrics'])
            self.assertGreaterEqual(point['metrics']['priority_unserved_kwh'],0)
            self.assertLessEqual(point['metrics']['priority_unserved_kwh'],point['metrics']['unserved_kwh']+1e-6)
        result=copy.deepcopy(entry['result']);result['npv']=987654321
        expected=result['financial']['npv']-entry['bau']['financial']['npv']
        self.assertEqual(pareto.metrics(result,entry['bau'])['npv_vs_bau'],expected)
        self.assertIsNone(pareto.metrics(result,None)['npv_vs_bau'])

    def test_shared_and_separate_budgets_are_hard_constraints_and_preserve_unconstrained_front(self):
        for mode,amounts in [('Shared',{'total_budget':19000}),('Separate',{'pv_budget':10000,'bess_budget':8100})]:
            with self.subTest(mode=mode):
                p=project();p['scenarios'][0].update(budget_mode=mode,**amounts)
                within,without=model.run(p,log=lambda _:None)['results']
                q=model.scenario_project(p,p['scenarios'][0]);model.validate(q)
                for point in within['search']['pareto']['points']:
                    self.assertTrue(model.budget_ok(model.boq(q,point['sizes']),p['scenarios'][0]))
                self.assertGreater(len(without['search']['pareto']['points']),len(within['search']['pareto']['points']))
                self.assertEqual(without['bau_ref'],within['name'])
                self.assertEqual(within['search']['budget_policy'],'Hard budget constraint')

    def test_nsga_ii_ranks_and_crowding_preserve_both_objective_extremes(self):
        def candidate(vector,tag):return {'_vector':vector,'_valid':True,'feasible':True,'violation':0,'_tie':(tag,()),'tag':tag}
        population=[candidate(vector,i) for i,vector in enumerate([(0,10),(2,8),(5,5),(8,2),(10,0),(11,11)])]
        fronts=pareto.nondominated_sort(population);self.assertEqual(fronts,[[0,1,2,3,4],[5]])
        distance=pareto.crowding(population,fronts[0]);self.assertTrue(math.isinf(distance[0]));self.assertTrue(math.isinf(distance[4]));self.assertGreater(distance[2],0)
        selected=pareto.environmental_selection(population,2)
        self.assertEqual({candidate['tag'] for candidate in selected},{0,4})
        superior_but_infeasible=candidate((-100,-100),6);superior_but_infeasible.update(feasible=False,violation=.1)
        self.assertTrue(pareto.dominates(population[5],superior_but_infeasible))

    def test_nsga_ii_is_reproducible_bounded_and_archives_all_evaluated_tradeoffs(self):
        p=project();p['settings'].update(search_method='Genetic algorithm',population=8,generations=10,
            seed=123,mutation=.8,ga_max_evaluations=18,ga_stall_generations=0,elite=None,fast_evaluations=None)
        p['components']['pv']['max']=30;p['components']['battery']['max']=30
        original=copy.deepcopy(p);seen=[];combined=[];actual_evaluate=model.evaluate;selection=pareto.environmental_selection
        def evaluate(*args,**kwargs):
            result=actual_evaluate(*args,**kwargs)
            detail=kwargs.get('detail',args[5] if len(args)>5 else False)
            if not detail:seen.append(((result['pareto_metrics']['npv_vs_bau'],result['served_pct']),result['feasible'],result['violation']))
            return result
        def select(population,size):combined.append((len(population),size));return selection(population,size)
        with patch.object(model,'evaluate',side_effect=evaluate),patch.object(pareto,'environmental_selection',side_effect=select):
            first=model.run(p,log=lambda _:None)['results'][0]
        second=model.run(p,log=lambda _:None)['results'][0]
        self.assertEqual(p,original);self.assertEqual(first,second)
        self.assertEqual(first['search']['algorithm'],'NSGA-II');self.assertFalse(first['search']['pareto']['exact'])
        self.assertLessEqual(first['search']['evaluations'],18)
        self.assertTrue(any(total>size for total,size in combined),'environmental selection must combine parents and offspring')
        self.assertEqual(vectors(first),oracle(seen,['max','max']))

    def test_lcoe_undefined_at_zero_served_is_excluded_and_never_becomes_zero(self):
        p=project(['Min LCOE','Max load served']);p['settings'].update(use_bau=False,system='Off-grid')
        p['configuration']['components']['battery']=False;p['components']['battery']['optimize']=False
        result=model.run(p,log=lambda _:None)['results'][0];data=result['search']['pareto']
        self.assertGreater(data['undefined_objectives_count'],0)
        self.assertTrue(data['points']);self.assertTrue(all(point['values']['lcoe_net']>0 for point in data['points']))
        p['components']['pv']['max']=0
        result=model.run(p,log=lambda _:None)['results'][0];data=result['search']['pareto']
        self.assertEqual(data['points'],[]);self.assertIsNone(data['representative_id'])
        self.assertIn('positive PV generation after curtailment',data['status']);self.assertIsNone(result['result']['financial']['lcoe_net'])
        json.dumps(result,allow_nan=False)

    def test_empty_budget_front_still_computes_without_budget_alternative(self):
        p=project();p['components']['pv']['min']=2;p['scenarios'][0].update(budget_mode='Shared',total_budget=1)
        within,without=model.run(p,log=lambda _:None)['results']
        self.assertEqual(within['search']['pareto']['points'],[])
        self.assertEqual(within['search']['pareto']['status'],'No design within budget.')
        self.assertTrue(without['search']['pareto']['points'])

    def test_reference_fast_spending_policy_and_goal_validation(self):
        cases=[({'use_bau':False},'BAU reference'),({'search_method':'Fast search'},'Fast search'),
            ({'pareto_objectives':['Max NPV']},'2 or 3'),({'pareto_objectives':['Max NPV','Max NPV']},'distinct'),
            ({'pareto_objectives':['Max NPV','Min LCOE','Max load served','Min CO2']},'2 or 3')]
        for changes,error in cases:
            with self.subTest(changes=changes):
                p=project();p['settings'].update(changes)
                with self.assertRaisesRegex(ValueError,error):model.run(p,log=lambda _:None)
        p=project();p['settings']['budget_policy']='Use available budget';p['scenarios'][0].update(budget_mode='Shared',total_budget=19000)
        with self.assertRaisesRegex(ValueError,'hard spending limit'):model.run(p,log=lambda _:None)
        p=project();p['scenarios'][0]['changes']=[{'target':'settings.use_bau','value':False}]
        with self.assertRaisesRegex(ValueError,'BAU reference'):model.run(p,log=lambda _:None)

    def test_emissions_need_enabled_assessment_and_active_factors(self):
        p=project(['Min CO2','Max load served']);p['settings']['use_bau']=False
        entry=model.run(p,log=lambda _:None)['results'][0]
        self.assertGreater(entry['result']['pareto_metrics']['emissions_kg'],0)
        self.assertAlmostEqual(entry['result']['pareto_metrics']['emissions_kg'],sum(row['emissions'] for row in entry['result']['financial']['years']))
        p['configuration']['emissions']=False
        with self.assertRaisesRegex(ValueError,'Emissions assessment'):model.run(p,log=lambda _:None)
        p['configuration']['emissions']=True;p['settings']['grid_emissions']=None
        with self.assertRaisesRegex(ValueError,'grid_emissions'):model.run(p,log=lambda _:None)

    def test_explicit_scenario_goals_work_without_inserting_defaults_in_legacy_single_mode(self):
        p=sizing_project();self.assertNotIn('pareto_objectives',p['settings'])
        single=model.run(p,log=lambda _:None)
        self.assertNotIn('pareto_objectives',single['project']['settings'])
        q=copy.deepcopy(p);q['settings']['pareto_objectives']=['Min LCOE','Max load served']
        ignored=model.run(q,log=lambda _:None)
        for before,after in zip(single['results'],ignored['results']):
            for key in ['result','bau','history','search']:self.assertEqual(before[key],after[key])
        p['scenarios'][0]['changes']=[{'target':'settings.objective','value':'Multi-objective'},
            {'target':'settings.pareto_objectives','value':['Min LCOE','Max load served']}]
        run=model.run(p,log=lambda _:None)['results'][0]
        self.assertEqual([goal['name'] for goal in run['search']['pareto']['objectives']],['Min LCOE','Max load served'])
        self.assertNotIn('pareto_objectives',p['settings'])

    def test_complete_search_does_not_require_unused_genetic_inputs(self):
        p=project()
        for key in ['population','generations','elite','tournament','mutation','seed','fast_evaluations','ga_max_evaluations','ga_stall_generations']:p['settings'][key]=None
        result=model.run(p,log=lambda _:None)['results'][0]
        self.assertTrue(result['search']['pareto']['exact'])

    def test_progress_identifies_each_resolved_objective_and_never_promises_a_unique_best(self):
        p=project();p['scenarios'].append({**p['scenarios'][0],'name':'Single','changes':[{'target':'settings.objective','value':'Max NPV'}]})
        lines=[];model.run(p,log=lines.append)
        events=[json.loads(line[len(PREFIX):]) for line in lines if line.startswith(PREFIX)]
        contexts=[event for event in events if event['kind']=='stage' and event['phase']=='Preparing outage calendar']
        self.assertEqual([event['objective'] for event in contexts],['Multi-objective','Max NPV'])
        multi=[event for event in events if event.get('objective')=='Multi-objective' and event.get('scenario')=='Base']
        self.assertTrue(any(event.get('pareto_count',0)>1 for event in multi))
        self.assertFalse(any('New best design' in event['message'] for event in multi))


if __name__=='__main__':unittest.main()
