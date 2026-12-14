"""Synthetic regressions for scenario preparation and admissible GA designs."""
import copy,itertools,sys,unittest
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'public'))
import model
from test_relevant_inputs import project

def priority_project(diesel_max=2):
    p=project();p['settings'].update(system='Off-grid',study='Optimize',objective='Max load served',pv_mode='AC factor',priority_mode='Profile',limit_priority_unserved=True,priority_unserved_pct=0,limit_unserved=True,max_unserved_pct=100,startup_hours=0,population=12,generations=8,elite=2,tournament=3,seed=123)
    p['configuration']['components'].update(pv=True,diesel=True)
    p['boq_rates']={key:0 for key in p['boq_rates']};p['boq_rates'].update({'21':100,'28':320})
    for key,upper in [('pv',10),('diesel',diesel_max)]:p['components'][key].update(fixed=0,min=0,max=upper,optimize=True,om=0)
    for hour,row in enumerate(p['profiles']):
        day=6<=hour<18;row.update(load_kW=10 if day else 2,priority_load_kW=0 if day else 2,pv_capacity_factor=1 if day else 0)
    p['scenarios'][0].update(budget_mode='Shared',total_budget=1000)
    return p

def battery_project():
    p=project();p['configuration']['components']['battery']=True
    p['settings'].update(reserve=60,dod=.8,initial_soc=50)
    p['components']['battery'].update(fixed=100,min=0,max=100,optimize=False)
    p['boq_rates'].update({'24':1000,'25':300,'30':150})
    return p

class ScenarioConstraintsTests(unittest.TestCase):
    def test_load_served_objective_prefers_feasible_priority_candidate(self):
        result=model.run(priority_project(),log=lambda _:None)['results'][0]['result']
        self.assertTrue(result['feasible']);self.assertEqual(result['annual'][0]['priority_unserved'],0)
        self.assertLessEqual(result['boq']['gross'],1000)
        self.assertAlmostEqual(result['sizes']['diesel'],2)

    def test_without_feasible_candidate_minimizes_violation(self):
        result=model.run(priority_project(1),log=lambda _:None)['results'][0]['result']
        self.assertFalse(result['feasible']);self.assertAlmostEqual(result['violation'],12*365)
        self.assertAlmostEqual(result['sizes']['diesel'],1)
        self.assertLessEqual(result['boq']['gross'],1000)

    def test_fixed_reserve_cannot_exceed_usable_capacity(self):
        p=battery_project();p['settings']['reserve']=81
        with self.assertRaisesRegex(ValueError,'reserve 81 kWh exceeds 80 kWh'):model.validate(p)

    def test_bau_reserve_is_checked_against_bau_size(self):
        p=battery_project();p['settings'].update(use_bau=True,reserve=41)
        p['configuration']['bau_components']['battery']=True;p['bau_components']['battery']['fixed']=50
        with self.assertRaisesRegex(ValueError,'40 kWh usable battery energy in BAU'):model.validate(p)

    def test_optimization_maximum_must_fit_reserve(self):
        p=battery_project();p['settings'].update(study='Optimize',objective='Max load served',reserve=81);p['components']['battery']['optimize']=True
        with self.assertRaisesRegex(ValueError,'optimization maximum'):model.validate(p)

    def test_selected_size_shortfall_is_explicit_without_changing_energy(self):
        p=battery_project();z={'pv':0,'battery':50,'power':25,'diesel':0,'grid':100}
        result=model.run(p,{'Base':z},log=lambda _:None)['results'][0]['result']
        self.assertEqual(result['continuity_violation'],0)
        self.assertAlmostEqual(result['reserve_shortfall_kWh'],20)
        self.assertFalse(result['feasible']);self.assertEqual(result['served_pct'],100)
        self.assertEqual(result['annual'][0]['grid'],24*10*365)

    def test_reserve_equality_allowed_without_new_initial_soc_rule(self):
        p=battery_project();p['settings']['reserve']=80
        model.validate(p)
        self.assertEqual(p['settings']['initial_soc'],50)

    def test_ga_rejects_insufficient_reserve_candidates(self):
        p=battery_project();p['settings'].update(study='Optimize',objective='Max load served',population=12,generations=8,elite=2,tournament=3,seed=123)
        p['components']['battery']['optimize']=True
        result=model.run(p,log=lambda _:None)['results'][0]['result']
        self.assertTrue(result['feasible']);self.assertGreaterEqual(result['sizes']['battery']*.8,60-1e-7)

    def test_gates_use_final_scenario_and_specific_year_wins(self):
        p=project();p['settings'].update(system='Off-grid',life=2);p['years'].append({**p['years'][0],'year':2})
        changes=[{'target':'years.*.grid_factor','value':2},{'target':'settings.buy_price','value':.4},{'target':'settings.system','value':'Grid connected'},{'target':'years.2.grid_factor','value':3}]
        for order in itertools.permutations(changes):
            case={**p['scenarios'][0],'changes':list(order)}
            q=model.scenario_project(p,case);model.validate(q)
            self.assertEqual(q['settings']['buy_price'],.4);self.assertEqual([y['grid_factor'] for y in q['years']],[2,3])
        self.assertEqual(p['settings']['system'],'Off-grid')

if __name__=='__main__':unittest.main()
