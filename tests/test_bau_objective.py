"""Regressions for an explicit BAU reference and incremental NPV."""
import copy
import json
import sys
import unittest
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'public'))
import model
from progress import PREFIX
from test_relevant_inputs import project


def reference_project(capex_pv=250,bau_capex=0):
    p=project()
    p['settings'].update(use_bau=True,retain_bau_sizes=False,life=3,
        investment_mode='Preliminary component costs',capex_pv=capex_pv,
        capex_battery=0,capex_power=0,capex_diesel=0,capex_grid=0,capex_other=0,
        grant_other=0,community_contribution=0,pv_mode='AC factor',
        grid_mode='Profile',unserved_cost=7,limit_unserved=False,
        limit_priority_unserved=False,search_method='Complete search',pv_size_step=2)
    p['configuration']['components']['pv']=True
    for scope in ['components','bau_components']:
        for component in p[scope].values():
            component.update(fixed=0,min=0,max=0,optimize=False,grant=0,om=0,
                replacement_year=0,replacement_pct=0,residual=0)
        p[scope]['grid']['fixed']=100
    p['components']['pv'].update(fixed=4,grant=20,om=2,replacement_year=2,
        replacement_pct=30,residual=15)
    p['bau_initial_capex']=bau_capex
    first=p['years'][0]
    p['years']=[{**first,'year':i+1,'discount':rate,'grid_factor':1+i*.1,
        'om_factor':1+i*.05,'replacement_factor':1,'unserved_factor':1+i*.2}
        for i,rate in enumerate([0,5,12])]
    for hour,row in enumerate(p['profiles']):
        row.update(pv_capacity_factor=.8 if 6<=hour<18 else 0,
            grid_available=0 if hour==12 else 1)
    return p


class BauObjectiveTests(unittest.TestCase):
    def test_npv_is_cash_flow_difference_with_explicit_year_zero_and_cumulative_discount(self):
        for capex_pv,bau_capex in [(0,0),(250,0),(250,700)]:
            with self.subTest(capex_pv=capex_pv,bau_capex=bau_capex):
                p=reference_project(capex_pv,bau_capex)
                run=model.run(p,log=lambda _:None)['results'][0]
                result=run['result'];finance=result['financial'];bau=run['bau']['financial']
                initial_difference=finance['net_capex']-bau['net_capex']
                expected=-initial_difference;factor=1
                for year,project_flow,reference_flow in zip(p['years'],finance['years'],bau['years']):
                    factor/=1+year['discount']/100
                    self.assertAlmostEqual(project_flow['factor'],factor)
                    self.assertAlmostEqual(reference_flow['factor'],factor)
                    expected+=(project_flow['cash']-reference_flow['cash'])*factor
                self.assertEqual(result['npv_basis'],'Versus BAU')
                self.assertAlmostEqual(result['npv'],expected,places=7)
                self.assertAlmostEqual(result['npv'],finance['npv']-bau['npv'],places=7)
                self.assertAlmostEqual(finance['net_capex'],4*capex_pv*.8)
                self.assertEqual(bau['net_capex'],bau_capex)
                self.assertGreater(bau['years'][0]['unserved_cost']-finance['years'][0]['unserved_cost'],0)
                for current,reference in zip(result['dispatch'],run['bau']['dispatch']):
                    for key in ['year','timestamp','raw_load','grid_available','grid_price']:
                        self.assertEqual(current[key],reference[key])

    def test_bau_finishes_before_candidates_and_is_reused_for_budget_comparison(self):
        p=reference_project();p['settings']['study']='Optimize'
        p['components']['pv'].update(optimize=True,min=0,max=6)
        p['scenarios'][0].update(run_without_budget=True,budget_mode='Shared',total_budget=1000)
        calls=[];calendars=[]
        original_operate=model.operate;original_finance=model.finance;original_evaluate=model.evaluate
        def operating(inputs,sizes,grouped,calendar,*args,**kwargs):
            calls.append('bau_dispatch' if inputs.get('_baseline') else 'project_dispatch')
            calendars.append(calendar)
            return original_operate(inputs,sizes,grouped,calendar,*args,**kwargs)
        def financial(inputs,sizes,annual,boq,baseline=False):
            result=original_finance(inputs,sizes,annual,boq,baseline)
            calls.append('bau_finance' if baseline else 'project_finance')
            return result
        def candidate(inputs,sizes,grouped,calendar,bau=None,*args,**kwargs):
            self.assertIn('bau_finance',calls)
            self.assertIsNotNone(bau)
            calls.append('candidate')
            return original_evaluate(inputs,sizes,grouped,calendar,bau,*args,**kwargs)
        with patch.object(model,'operate',side_effect=operating),patch.object(model,'finance',side_effect=financial),patch.object(model,'evaluate',side_effect=candidate):
            run=model.run(p,log=lambda _:None)
        self.assertEqual(calls[:3],['bau_dispatch','bau_finance','candidate'])
        self.assertEqual(calls.count('bau_dispatch'),1)
        self.assertEqual(calls.count('bau_finance'),1)
        self.assertGreater(calls.count('candidate'),2)
        self.assertTrue(all(calendar is calendars[0] for calendar in calendars))
        self.assertEqual([r['budget_variant'] for r in run['results']],['within','without'])
        self.assertEqual(run['results'][1]['bau_ref'],run['results'][0]['name'])

    def test_max_npv_optimization_requires_explicit_bau_before_simulation(self):
        p=reference_project();p['settings'].update(study='Optimize',use_bau=False)
        with patch.object(model,'operate') as operating:
            with self.assertRaisesRegex(ValueError,'Max NPV optimization requires a BAU reference'):
                model.run(p,log=lambda _:None)
            operating.assert_not_called()
        self.assertFalse(p['settings']['use_bau'],'validation must not invent a reference')

    def test_disabled_bau_scenario_override_is_rejected(self):
        p=reference_project();p['settings']['study']='Optimize'
        p['scenarios'][0]['changes']=[{'target':'settings.use_bau','value':False}]
        with patch.object(model,'operate') as operating:
            with self.assertRaisesRegex(ValueError,'Max NPV optimization requires a BAU reference'):
                model.run(p,log=lambda _:None)
            operating.assert_not_called()
        self.assertTrue(p['settings']['use_bau'])

    def test_scenario_can_explicitly_enable_its_reference(self):
        p=reference_project();p['settings'].update(study='Optimize',use_bau=False)
        p['components']['pv'].update(optimize=True,min=0,max=2)
        p['scenarios'][0]['changes']=[{'target':'settings.use_bau','value':True}]
        result=model.run(p,log=lambda _:None)['results'][0]
        self.assertIsNotNone(result['bau'])
        self.assertEqual(result['result']['npv_basis'],'Versus BAU')
        self.assertFalse(p['settings']['use_bau'])

    def test_simulation_without_bau_keeps_absolute_value_only_as_financial_detail(self):
        p=reference_project();p['settings']['use_bau']=False
        before=copy.deepcopy(p);lines=[]
        run=model.run(p,log=lines.append)['results'][0]
        self.assertIsNone(run['bau'])
        self.assertEqual(run['result']['npv_basis'],'Absolute')
        self.assertEqual(run['result']['npv'],run['result']['financial']['npv'])
        self.assertEqual(p,before)
        events=[json.loads(line[len(PREFIX):]) for line in lines if line.startswith(PREFIX)]
        finished=next(e for e in events if e['kind']=='solution_complete')
        self.assertNotIn('NPV',finished['message'])
        self.assertEqual(finished['best']['npv'],run['result']['npv'])

    def test_load_served_optimization_can_run_without_bau(self):
        p=reference_project();p['settings'].update(study='Optimize',objective='Max load served',use_bau=False)
        p['components']['pv'].update(optimize=True,min=0,max=2)
        run=model.run(p,log=lambda _:None)['results'][0]
        self.assertIsNone(run['bau'])
        self.assertEqual(run['search']['method'],'Complete search')


if __name__=='__main__':unittest.main()
