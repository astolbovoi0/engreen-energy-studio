"""Sizing consumes a single physical year. The final study keeps its chronology."""
import copy
import unittest
from unittest.mock import patch

from test_bau_objective import reference_project
import model


def study(life=8):
    p=reference_project()
    p['settings'].update(study='Optimize', life=life, compare_dispatch=False,
                         pv_degradation_pct=1)
    p['components']['pv'].update(optimize=True,min=0,max=6)
    p['years']=[dict(p['years'][0],year=i,profile='Design' if i==min(5,life) else 'Other',
                     discount=5,grid_factor=1.3 if i==min(5,life) else 1)
                for i in range(1,life+1)]
    p['profiles']=[dict(row,profile=name,pv_capacity_factor=solar,grid_available=1,load_kW=load)
                   for name,solar,load in [('Design',.6,5),('Other',0,2)] for row in p['profiles']
                   if name=='Design' or life>1]
    return p


def solve(p):
    return model.run(p,log=lambda _:None)['results'][0]


class SizingYearTests(unittest.TestCase):
    def test_search_uses_actual_year_five_and_final_replays_all_years(self):
        p=study()
        original=copy.deepcopy(p)
        operate=model.operate
        calls=[]

        def trace(project,sizes,groups,calendar,detail=False,*args,**kwargs):
            annual,dispatch=operate(project,sizes,groups,calendar,detail,*args,**kwargs)
            calls.append((bool(project.get('_baseline')),detail,[a['year'] for a in annual],
                          [a['pv_factor'] for a in annual],calendar))
            return annual,dispatch

        with patch.object(model,'operate',side_effect=trace):
            entry=solve(p)
        self.assertEqual(p,original)
        self.assertEqual([x[:3] for x in calls if x[1]],
                         [(True,True,list(range(1,9))),(False,True,list(range(1,9)))])
        candidates=[x for x in calls if not x[0] and not x[1]]
        self.assertEqual(len(candidates),entry['search']['evaluations'])
        self.assertGreater(len(candidates),1)
        for _,_,years,degradation,calendar in candidates:
            self.assertEqual(years,[5])
            self.assertAlmostEqual(degradation[0],.99**4)
            self.assertIs(calendar,calls[0][-1])
        self.assertEqual(entry['result']['sizing_year']['year'],5)
        self.assertEqual(entry['search']['sizing_profile'],'Design')
        self.assertEqual(entry['result']['sizes']['pv'],6)
        self.assertNotEqual(entry['search']['sizing_npv'],entry['result']['npv'])
        for row in p['profiles']:
            if row['profile']=='Design':row['pv_capacity_factor']=0
        self.assertEqual(solve(p)['result']['sizes']['pv'],0)

    def test_other_years_do_not_change_candidates_objectives_or_frontier(self):
        for method,objective in [
                ('Complete search','Max IRR'),('Fast search','Max NPV'),
                ('Genetic algorithm','Max NPV'),('Complete search','Multi-objective'),
                ('Genetic algorithm','Multi-objective')]:
            with self.subTest(method=method,objective=objective):
                p=study()
                p['settings'].update(search_method=method,objective=objective,
                                     pareto_objectives=['Max NPV','Max load served'])
                a=solve(p)
                for year in p['years']:
                    if year['year']!=5:year.update(grid_factor=8,discount=14,om_factor=2)
                for row in p['profiles']:
                    if row['profile']=='Other':row.update(pv_capacity_factor=1,load_kW=30)
                b=solve(p)
                self.assertEqual(a['history'],b['history'])
                self.assertEqual(a['result']['sizes'],b['result']['sizes'])
                self.assertEqual(a['search']['sizing_year'],5)
                for key in ('sizing_npv','sizing_irr','sizing_feasible'):
                    self.assertEqual(a['search'][key],b['search'][key])
                if objective=='Multi-objective':
                    self.assertEqual(a['search']['pareto']['sizing_year'],5)
                    self.assertEqual(a['search']['pareto']['points'],b['search']['pareto']['points'])
                self.assertNotEqual(a['result']['npv'],b['result']['npv'])

    def test_representative_economic_score_keeps_replacement_and_terminal_value(self):
        p=study()
        search=solve(p)['search']
        # Independent full simulation of eight copies of the fifth year.
        p['settings'].update(study='Simulate',pv_degradation_pct=0)
        p['components']['pv'].update(optimize=False,fixed=6)
        p['years']=[dict(p['years'][4],year=n) for n in range(1,9)]
        for r in p['profiles']:r['pv_capacity_factor']*=.99**4
        final=solve(p)['result']
        self.assertGreater(final['financial']['years'][1]['replacement'],0)
        self.assertGreater(final['financial']['years'][-1]['residual'],0)
        self.assertAlmostEqual(search['sizing_npv'],final['npv'])
        self.assertAlmostEqual(search['sizing_irr'],final['irr'])

    def test_single_year_and_short_projects_fall_back_to_last_available_year(self):
        for life in (1,3):
            entry=solve(study(life))
            self.assertEqual(entry['search']['sizing_year'],life)
            self.assertEqual(len(entry['result']['annual']),life)
            if life==1:
                self.assertEqual(entry['search']['sizing_npv'],entry['result']['npv'])
                self.assertEqual(entry['search']['sizing_irr'],entry['result']['irr'])

    def test_service_in_final_study_is_rechecked_without_resizing(self):
        p=study()
        p['settings'].update(service_enabled=True,service_period='Weekly',service_unit='Percent',
                             service_min=90,service_aggregation='Average')
        for row in p['profiles']:
            if row['profile']=='Other':row['grid_available']=0
        entry=solve(p)
        self.assertTrue(entry['search']['sizing_feasible'])
        self.assertFalse(entry['result']['feasible'])
        self.assertEqual(entry['result']['service']['coverage_pct'],12.5)

    def test_fast_projection_runs_only_for_final_and_bau_dispatches(self):
        for mode in ('End points','Year 5 shares'):
            p=study(20)
            p['settings'].update(growth_enabled=True,estimate_energy=True,pv_loss_allocation=mode,
                                 service_enabled=True,service_period='Weekly',service_unit='Percent',
                                 service_min=90,service_aggregation='Average')
            entry=solve(p)
            for key in ('bau','result'):
                annual=entry[key]['annual']
                self.assertEqual([a['year'] for a in annual if not a.get('estimated')],[1,2,3,4,5,20])
                self.assertEqual(len(annual),20)
                self.assertEqual(len(entry[key]['financial']['years']),20)
                self.assertTrue(all('service' in a for a in annual))
            self.assertEqual(entry['result']['service']['estimated_years'],14)
            self.assertEqual(entry['search']['sizing_year'],5)
            p['settings']['estimate_energy']=False
            full=solve(p)
            self.assertEqual(entry['search']['sizing_npv'],full['search']['sizing_npv'])
            self.assertEqual(entry['result']['sizes'],full['result']['sizes'])

    def test_continuous_bau_inventory_isolated_for_both_budget_variants(self):
        p=study()
        p['settings'].update(annual_state_mode='Continuous',initial_soc=100)
        p['configuration']['bau_components']['battery']=True
        p['bau_components']['battery'].update(fixed=10)
        p['scenarios'][0].update(run_without_budget=True,budget_mode='Separate',pv_budget=600,bess_budget=100)
        entries=model.run(p,log=lambda _:None)['results']
        self.assertEqual([r['budget_variant'] for r in entries],['within','without'])
        p['settings']['annual_state_mode']='Repeat initial state'
        repeated=model.run(p,log=lambda _:None)['results']
        for a,b in zip(entries,repeated):
            self.assertNotEqual(a['bau']['annual'][4]['starting_soc'],b['bau']['annual'][4]['starting_soc'])
            self.assertEqual(a['search']['sizing_npv'],b['search']['sizing_npv'])
            self.assertEqual(a['history'],b['history'])

    def test_connection_fees_not_repeated_in_representative_cash_flows(self):
        for life in (1,8):
            p=study(life)
            p['configuration'].update(demand_categories=True)
            p['settings'].update(revenue_mode='Retail and export')
            p['demand_plan']=dict(basis='kWh',categories=[
                dict(name='Village',opening_users=0,users=[3,4,5,6,7][:life],energy=[100],
                     tariff=[.1,.1,.3,.5,.7][:life],fee=[15])])
            schedule=model._financial_schedule
            projections=[]
            def trace(project,z,annual,b,baseline):
                result=schedule(project,z,annual,b,baseline)
                if not baseline:projections.append(result['years'])
                return result
            with patch.object(model,'_financial_schedule',side_effect=trace):
                entry=solve(p)
            self.assertGreater(len(projections),1)
            for candidate in projections[:-1]:
                self.assertEqual([r['connection_fees'] for r in candidate],[45] if life==1 else [0]*life)
                self.assertTrue(all(r['categories'][0]['tariff']==(.1 if life==1 else .7) for r in candidate))
            self.assertEqual(entry['result']['financial']['years'][0]['connection_fees'],45)

