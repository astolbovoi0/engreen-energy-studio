"""Incremental IRR roots, undefined handling and objective/search integration."""
import copy
import json
import math
import sys
import unittest
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'public'))
import irr,model,pareto,sizing_search
from test_bau_objective import reference_project
from test_sizing_search import project as sizing_project


def finance(net_capex,cash,unserved=0,factor=.9):
    return dict(net_capex=net_capex,npv=-net_capex+cash*factor,
        years=[dict(year=1,factor=factor,cash=cash,unserved_cost=unserved)])


class IrrTests(unittest.TestCase):
    def test_known_roots_zero_negative_and_above_one_hundred_percent(self):
        for flows,expected in [([-100,110],.1),([-100,100],0),([-100,50],-.5),([-100,350],2.5),([-100,60,60],(-140+math.sqrt(27600))/200)]:
            for scale in [1,1e-9,1e9]:
                with self.subTest(flows=flows,scale=scale):
                    result=irr.annual_irr([value*scale for value in flows])
                    self.assertEqual(result['status'],'OK_UNIQUE')
                    self.assertAlmostEqual(result['value'],expected,places=11)
                    self.assertAlmostEqual(sum(value/(1+result['value'])**year for year,value in enumerate(flows)),0,places=8)

    def test_missing_multiple_and_tangent_roots_are_not_arbitrary_numeric_returns(self):
        cases=[([], 'INVALID_CASH_FLOW'),([None,1],'INVALID_CASH_FLOW'),([False,1],'INVALID_CASH_FLOW'),([-1,float('nan')],'INVALID_CASH_FLOW'),
            ([0,100],'ZERO_INITIAL_INVESTMENT'),([100,-110],'NO_INITIAL_OUTFLOW'),([-100,-10],'NO_SIGN_CHANGE'),
            ([-100,230,-132],'MULTIPLE_ROOTS'),([-100,200,-100],'AMBIGUOUS_REPEATED_OR_CLOSE_ROOTS')]
        for flows,status in cases:
            with self.subTest(flows=flows):
                result=irr.annual_irr(flows)
                self.assertEqual(result['status'],status);self.assertIsNone(result['value'])
                json.dumps(result,allow_nan=False)
        self.assertEqual([round(value,9) for value in irr.annual_irr([-100,230,-132])['roots']],[.1,.2])

    def test_incremental_initial_investment_and_unserved_value_are_separate(self):
        project,baseline=finance(150,120,20),finance(50,10,30)
        result=irr.incremental_returns(project,baseline)
        self.assertEqual(result['incremental_cash_flows'],[-100,110])
        self.assertEqual(result['financial_incremental_cash_flows'],[-100,100])
        self.assertAlmostEqual(result['irr'],.1);self.assertAlmostEqual(result['financial_irr'],0)
        self.assertEqual(result['irr_basis'],'Versus BAU');self.assertEqual(result['irr_scope'],'economic_including_ens')
        self.assertAlmostEqual(result['npv_cash_flow_reconciliation'],0)
        self.assertNotEqual(result['irr'],irr.annual_irr([-150,120])['value'])
        unavailable=irr.incremental_returns(project)
        self.assertIsNone(unavailable['irr']);self.assertEqual(unavailable['irr_status'],'NO_BAU_REFERENCE')

    def test_inconsistent_baseline_years_and_cash_flow_reconciliation_fail(self):
        project,baseline=finance(150,120),finance(50,10)
        for field,value in [('year',2),('factor',.8)]:
            other=copy.deepcopy(baseline);other['years'][0][field]=value
            with self.assertRaisesRegex(ValueError,'same years'):irr.incremental_returns(project,other)
        project['npv']+=1
        with self.assertRaisesRegex(ValueError,'reconcile'):irr.incremental_returns(project,baseline)

    def test_max_irr_requires_bau_in_single_and_multi_before_dispatch(self):
        for objective,goals in [('Max IRR',None),('Multi-objective',['Max IRR','Max load served'])]:
            p=reference_project();p['settings'].update(study='Optimize',objective=objective,use_bau=False)
            if goals:p['settings']['pareto_objectives']=goals
            with patch.object(model,'operate') as operating:
                with self.assertRaisesRegex(ValueError,'Max IRR optimization requires a BAU reference'):model.run(p,log=lambda _:None)
                operating.assert_not_called()

    def test_complete_search_maximizes_return_and_excludes_undefined_even_when_npv_is_high(self):
        p=sizing_project();p['settings'].update(objective='Max IRR',pv_size_step=1)
        p['components']['pv'].update(min=0,max=2);p['components']['battery']['optimize']=False
        case={**p['scenarios'][0],'budget_mode':'None'};model.validate(p)
        flows={0:[0,1000],1:[-100,130],2:[-300,360]}
        def cost(sizes):
            amount=-flows[int(sizes['pv'])][0]
            return dict(gross=amount,equity=amount,assets=dict(pv=amount,battery=0,power=0))
        def evaluate(sizes):
            cash=flows[int(sizes['pv'])];root=irr.annual_irr(cash)
            return dict(sizes=sizes,feasible=True,violation=0,npv=cash[0]+cash[1]/1.1,
                irr=root['value'],irr_status=root['status'],unserved=0,boq=cost(sizes),financial={'npc':0})
        selected,history,info=sizing_search.search(p,case,model.KEYS,model.sizes(p),cost,model.budget_ok,evaluate,log=lambda _:None)
        self.assertEqual(selected['pv'],1);self.assertEqual(info['evaluations'],3)
        self.assertEqual(info['undefined_objectives_count'],1);self.assertEqual(info['eligible_designs'],2)
        self.assertAlmostEqual(history[-1]['irr'],.3)
        for root_status in ['ZERO_INITIAL_INVESTMENT','MULTIPLE_ROOTS']:
            invalid={**evaluate(selected),'irr':None,'irr_status':root_status,'npv':1e9}
            negative={**evaluate(selected),'irr':-.5,'npv':-100}
            self.assertLess(sizing_search.ranking(p,negative,case),sizing_search.ranking(p,invalid,case))

    def test_search_reports_diagnostic_when_every_irr_is_undefined(self):
        p=sizing_project();p['settings']['objective']='Max IRR';model.validate(p)
        case={**p['scenarios'][0],'budget_mode':'None'}
        def evaluate(sizes):return dict(sizes=sizes,feasible=True,violation=0,npv=100,irr=None,irr_status='ZERO_INITIAL_INVESTMENT',unserved=0,financial={'npc':0})
        _,_,info=sizing_search.search(p,case,model.KEYS,model.sizes(p),lambda sizes:model.boq(p,sizes),model.budget_ok,evaluate,log=lambda _:None)
        self.assertEqual(info['objective_status'],'NO_FEASIBLE_UNIQUE_IRR')
        self.assertEqual(info['undefined_objectives_count'],info['evaluations']);self.assertIn('diagnostic',info['status'])

    def test_real_model_returns_cash_flow_roots_and_pareto_uses_percent_points(self):
        p=reference_project();p['settings'].update(study='Optimize',objective='Multi-objective',pareto_objectives=['Max NPV','Max IRR'])
        p['components']['pv'].update(optimize=True,min=0,max=6)
        entry=model.run(p,log=lambda _:None)['results'][0];result=entry['result'];front=entry['search']['pareto']
        self.assertTrue(front['points']);self.assertGreater(front['undefined_objectives_count'],0)
        goal=next(goal for goal in front['objectives'] if goal['name']=='Max IRR')
        self.assertEqual((goal['key'],goal['direction'],goal['unit']),('irr_vs_bau_pct','max','%'))
        self.assertAlmostEqual(result['pareto_metrics']['irr_vs_bau_pct'],100*result['irr'])
        flows=[-result['financial']['net_capex']+entry['bau']['financial']['net_capex']]+[
            project['cash']-baseline['cash'] for project,baseline in zip(result['financial']['years'],entry['bau']['financial']['years'])]
        self.assertEqual(flows,result['incremental_cash_flows'])
        self.assertAlmostEqual(sum(value/(1+result['irr'])**year for year,value in enumerate(flows)),0,places=6)
        self.assertTrue(all(point['irr_status']=='OK_UNIQUE' for point in front['points']))
        json.dumps(entry,allow_nan=False)


if __name__=='__main__':unittest.main()
