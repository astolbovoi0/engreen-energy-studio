"""Fixed C-rate links sizing, dispatch constraints and initial PCS costs."""
import copy
import sys
import unittest
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'public'))
import model
from test_investment import preliminary
from test_sizing_search import project as sizing_project
from test_pareto import project as pareto_project
from test_diesel_phases import fixture


def run(p,overrides=None):
    return model.run(p,overrides,log=lambda _:None)


class BessCRateTests(unittest.TestCase):
    def test_legacy_independent_mode_requires_explicit_review_and_active_rate_is_required(self):
        p=preliminary();p['settings']['power_mode']='Independent'
        with self.assertRaisesRegex(ValueError,'Review the project C-rate'):
            run(p)
        for rate in [None,'',0,-1,True,float('nan')]:
            p=preliminary();p['settings']['c_rate']=rate
            with self.subTest(rate=rate),self.assertRaisesRegex(ValueError,'Battery C-rate'):
                run(p)

    def test_existing_bau_pcs_does_not_require_an_unused_project_c_rate(self):
        p=preliminary();p['configuration']['components']['battery']=False
        p['settings'].update(c_rate=None,use_bau=True,bau_power_mode='Independent')
        p['configuration']['bau_components']['battery']=True
        p['bau_components']['battery']['fixed']=20;p['bau_components']['power']['fixed']=7
        entry=run(p)['results'][0]
        self.assertEqual(entry['result']['total_sizes']['power'],0)
        self.assertEqual(entry['bau']['sizes']['power'],7)

    def test_stale_power_inputs_have_no_effect_but_pcs_price_still_counts(self):
        p=preliminary();baseline=run(p)['results'][0]['result']
        p['components']['power'].update(fixed=None,min='unused',max=-1,optimize=True)
        p['settings']['power_size_step']=None
        result=run(p)['results'][0]['result']
        self.assertEqual(result,baseline)
        self.assertEqual(result['sizes']['power'],10)
        self.assertEqual(result['boq']['assets']['power'],300)
        self.assertIsNone(p['components']['power']['fixed'])

    def test_every_search_prices_only_capacity_and_keeps_c_rate_fixed(self):
        for method in ['Fast search','Complete search','Genetic algorithm']:
            p=sizing_project();p['components']['power'].update(min=1000,max=2000,optimize=True)
            p['settings'].update(search_method=method,ga_max_evaluations=12,population=6,generations=4)
            seen=[];original=model.evaluate
            def capture(project,z,*args,**kwargs):
                seen.append((z['battery'],z['power']))
                return original(project,z,*args,**kwargs)
            with self.subTest(method=method),patch.object(model,'evaluate',side_effect=capture):
                result=run(p)
            self.assertTrue(seen)
            self.assertTrue(all(power==energy*.5 for energy,power in seen))
            for entry in result['results']:
                self.assertNotIn('power',[axis['key'] for axis in entry['search']['axes']])
                design=entry['result'];self.assertEqual(design['total_sizes']['power'],design['total_sizes']['battery']*.5)
                self.assertEqual(design['boq']['assets']['power'],design['new_sizes']['power']*30)

    def test_pareto_points_keep_the_same_energy_power_relation(self):
        for method in ['Complete search','Genetic algorithm']:
            p=pareto_project();p['components']['power'].update(optimize=True,min=1,max=999)
            p['settings'].update(search_method=method,ga_max_evaluations=12,population=6,generations=4)
            entry=run(p)['results'][0]
            self.assertNotIn('power',[axis['key'] for axis in entry['search']['axes']])
            points=entry['search']['pareto']['points'];self.assertGreater(len(points),1)
            self.assertTrue(all(point['total_sizes']['power']==point['total_sizes']['battery']*.5 for point in points))

    def test_manual_sizes_and_scenarios_cannot_reintroduce_free_power(self):
        p=preliminary();p['scenarios'][0]['changes']=[
            {'target':'components.power.fixed','value':999},
            {'target':'components.power.optimize','value':True},
            {'target':'settings.power_mode','value':'Independent'},
            {'target':'settings.power_size_step','value':None},
            {'target':'settings.c_rate','value':.25}]
        manual=dict(pv=10,battery=24,power=None,diesel=20,grid=0)
        saved=copy.deepcopy(p)
        entry=run(p,{'Base':manual})['results'][0]
        self.assertEqual(entry['inputs']['settings']['c_rate'],.25)
        self.assertEqual(entry['result']['sizes']['power'],6)
        self.assertEqual(entry['result']['boq']['assets']['power'],180)
        self.assertEqual(p,saved)

    def test_retained_bau_power_stays_known_while_total_project_power_is_derived(self):
        p=preliminary();p['settings'].update(use_bau=True,retain_bau_sizes=True,bau_power_mode='Independent')
        p['configuration']['bau_components']['battery']=True
        p['bau_components']['battery']['fixed']=20;p['bau_components']['power']['fixed']=7
        entry=run(p,{'Base':dict(pv=10,battery=40,power=999,diesel=20,grid=0)})['results'][0]
        self.assertEqual(entry['bau']['sizes']['power'],7)
        self.assertEqual(entry['result']['total_sizes']['power'],20)
        self.assertEqual(entry['result']['new_sizes']['power'],13)
        self.assertEqual(entry['result']['boq']['assets']['power'],390)

    def test_manual_repricing_requires_a_pcs_price_even_without_added_energy(self):
        p=fixture(c_rate=1,use_bau=True,retain_bau_sizes=True,bau_power_mode='Independent',bau_cost_mode='Independent amounts')
        p['configuration']['bau_components']['battery']=True
        p['bau_components']['battery']['fixed']=20;p['bau_components']['power']['fixed']=7
        p['components']['battery']['fixed']=7;p['boq_rates']['30']=None
        manual=dict(pv=10,battery=15,power=0,diesel=20,grid=0)
        with self.assertRaisesRegex(ValueError,'Selected design requires BoQ unit rate row 30'):
            run(p,{'Base':manual})
        p['boq_rates']['30']=9
        result=run(p,{'Base':manual})['results'][0]['result']
        self.assertEqual(result['new_sizes']['battery'],0)
        self.assertEqual(result['new_sizes']['power'],8)
        self.assertEqual(result['boq']['assets']['power'],72)

    def test_power_requirement_constrains_energy_through_c_rate(self):
        p=preliminary();p['settings'].update(system='Grid connected',grid_mode='Always available',reserve_design_enforced=True,
            startup_hours=.25,reserve=1,dod=1,rte=1,initial_soc_mode='Minimum plus reserve',capex_grid=0,c_rate=.25)
        p['components']['grid']['fixed']=100
        for capacity,shortfall in [(12,1),(16,0)]:
            p['components']['battery']['fixed']=capacity
            result=run(p)['results'][0]['result']
            self.assertEqual(result['reserve_status']['required_battery_power_kW'],4)
            self.assertEqual(result['constraint_violations'].get('battery_power_shortfall_kW',0),shortfall)
            self.assertEqual(result['total_sizes']['power'],capacity*.25)


if __name__=='__main__':unittest.main()
