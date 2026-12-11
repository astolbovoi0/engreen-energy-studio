"""Opt-in reserve design and independent representative-year operating states."""
import copy
import sys
import unittest
from pathlib import Path

sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'public'))
import model,system_config
from test_diesel_phases import fixture


def result(project):return model.run(project,log=lambda _:None)['results'][0]['result']


class ReferenceOperatingModesTests(unittest.TestCase):
    def test_initial_energy_is_candidate_specific_and_bau_has_no_project_reserve(self):
        settings=dict(dod=.9,reserve=42,initial_soc=None,initial_soc_mode='Minimum plus reserve',reserve_design_enforced=True)
        for capacity,expected in [(500,92),(1000,142),(20,20)]:
            state=model.battery_state(settings,{'battery':capacity})
            self.assertAlmostEqual(state['initial_soc_kWh'],expected)
            self.assertAlmostEqual(state['initial_soc_capacity_shortfall_kWh'],max(0,capacity*.1+42-capacity))
        self.assertAlmostEqual(model.battery_state(settings,{'battery':500},True)['initial_soc_kWh'],50)
        legacy={**settings,'initial_soc_mode':'Fixed percentage','initial_soc':50,'reserve_design_enforced':False}
        self.assertEqual(model.battery_state(legacy,{'battery':500},True)['selected_stored_reserve_kWh'],42)
        self.assertEqual(model.battery_state(legacy,{'battery':500})['initial_soc_kWh'],250)

    def test_conservative_power_constraint_is_enforced_even_without_unserved_energy(self):
        p=fixture(system='Grid connected',grid_mode='Always available',startup_hours=.5,reserve=3,rte=.9025,dod=.9,
            initial_soc_mode='Minimum plus reserve',reserve_design_enforced=True)
        p['settings']['c_rate']=3/p['components']['battery']['fixed']
        outcome=result(p)
        self.assertEqual(outcome['unserved'],0)
        self.assertFalse(outcome['feasible'])
        self.assertEqual(outcome['constraint_violations'],{'battery_power_shortfall_kW':1.})
        self.assertAlmostEqual(outcome['reserve_status']['minimum_stored_reserve_kWh'],4*.5/.95)
        p['settings']['reserve_extra_power_kW']=2
        outcome=result(p)
        self.assertEqual(outcome['reserve_status']['required_battery_power_kW'],6)
        self.assertAlmostEqual(outcome['constraint_violations']['selected_reserve_shortfall_kWh'],6*.5/.95-3)

    def test_minimum_plus_reserve_does_not_impose_the_project_reserve_on_a_small_bau_battery(self):
        p=fixture(system='Grid connected',grid_mode='Always available',use_bau=True,reserve=3,dod=.9,
            initial_soc_mode='Minimum plus reserve',reserve_design_enforced=False)
        p['configuration']['bau_components']['battery']=True
        p['bau_components']['battery']['fixed']=1;p['bau_components']['power']['fixed']=1
        entry=model.run(p,log=lambda _:None)['results'][0]
        self.assertAlmostEqual(entry['bau']['dispatch'][0]['soc_start'],.1)
        self.assertAlmostEqual(entry['result']['dispatch'][0]['soc_start'],5)

    def test_reserve_must_exist_before_outage_even_if_sun_covers_that_outage(self):
        p=fixture(system='Grid connected',grid_mode='Profile',initial_soc=0,reserve=3,reserve_design_enforced=True,
            startup_hours=.25,startup_load_scope='Priority load only',diesel_start_trigger='When needed')
        for row in p['profiles']:row['pv_capacity_factor']=2
        outcome=result(p)
        self.assertEqual(outcome['unserved'],0)
        self.assertFalse(outcome['feasible'])
        self.assertEqual(outcome['constraint_violations'],{'reserve_at_blackout_start_shortfall_kWh':3.})
        self.assertEqual(outcome['reserve_status']['maximum_outage_start_shortfall_kWh'],3)

    def test_impossible_initial_target_is_capped_for_diagnostics_and_infeasible(self):
        p=fixture(system='Grid connected',grid_mode='Always available',reserve=3,dod=.9,
            initial_soc_mode='Minimum plus reserve',reserve_design_enforced=True)
        p['components']['battery']['fixed']=2
        outcome=result(p)
        self.assertAlmostEqual(outcome['dispatch'][0]['soc_start'],2)
        self.assertFalse(outcome['feasible'])
        self.assertAlmostEqual(outcome['constraint_violations']['initial_soc_capacity_shortfall_kWh'],1.2)
        self.assertAlmostEqual(outcome['constraint_violations']['reserve_capacity_shortfall_kWh'],1.2)

    def test_annual_reset_restarts_diesel_timer_while_legacy_mode_carries_it_forward(self):
        p=fixture(hours=1,startup_hours=1.5)
        p['components']['battery']['fixed']=0;p['settings']['life']=2
        p['years']=[{**p['years'][0],'year':year} for year in [1,2]]
        continuous=result(p)
        self.assertEqual([row['diesel'] for row in continuous['dispatch']],[0,5])
        p['settings']['annual_state_mode']='Repeat initial state'
        repeating=result(p)
        self.assertEqual([row['diesel'] for row in repeating['dispatch']],[0,0])
        self.assertEqual([row['diesel_start_command'] for row in repeating['dispatch']],[1,1])

    def test_repeated_year_cache_matches_full_dispatch_with_different_annual_prices(self):
        p=fixture(system='Grid connected',grid_mode='Profile',startup_hours=.25,initial_soc_mode='Minimum plus reserve',
            annual_state_mode='Repeat initial state',reserve=3,dod=.9,prices='Constant',buy_price=.2,sell_price=.1,
            startup_load_scope='Priority load only',outage_dispatch_order='Diesel, then Battery',battery_running_scope='Disabled')
        p['configuration']['grid_export']=True;p['settings']['export_limit']=100;p['settings']['life']=3
        for index,row in enumerate(p['profiles']):row.update(grid_available=0 if index==1 else 1,pv_capacity_factor=3 if index==0 else 0)
        first=p['years'][0]
        p['years']=[{**first,'year':i+1,'grid_factor':grid,'export_factor':export,'diesel_price':price,'diesel_yield':yield_}
            for i,(grid,export,price,yield_) in enumerate([(0,0,1,2),(2,3,2,4),(.5,1,3,5)])]
        grouped,_=model.validate(p);sizes=model.sizes(p)
        calendars={year['year']:model.availability(grouped[year['profile']],p['settings'],p['scenarios'][0],year['year']) for year in p['years']}
        fast,_=model.operate(p,sizes,grouped,calendars,False)
        detailed,dispatch=model.operate(p,sizes,grouped,calendars,True)
        self.assertTrue(dispatch);self.assertEqual(len(fast),3)
        for actual,expected in zip(fast,detailed):
            self.assertEqual(actual.keys(),expected.keys())
            for key in actual:
                if isinstance(actual[key],(int,float)):self.assertAlmostEqual(actual[key],expected[key],places=7,msg=key)
                else:self.assertEqual(actual[key],expected[key])
        self.assertEqual(fast[0]['grid_cost'],0);self.assertGreater(fast[1]['grid_cost'],0)
        self.assertEqual(fast[0]['export_revenue'],0);self.assertGreater(fast[1]['export_revenue'],0)
        self.assertGreater(fast[0]['diesel'],0)
        financial=model.finance(p,sizes,fast,model.boq(p,sizes))
        for year,physical,cash in zip(p['years'],fast,financial['years']):
            self.assertAlmostEqual(cash['diesel_cost'],physical['diesel']/year['diesel_yield']*year['diesel_price'])
        # A different realized calendar cannot use the previous physical year.
        calendars[2]=[1]*len(p['profiles'])
        different,_=model.operate(p,sizes,grouped,calendars,False)
        self.assertEqual(different[1]['diesel'],0)
        self.assertGreater(different[0]['diesel'],0)

    def test_optional_controls_do_not_mutate_legacy_saved_project_and_allow_explicit_scenarios(self):
        p=fixture()
        for key in model.OPERATING_DEFAULTS:p['settings'].pop(key,None)
        original=copy.deepcopy(p)
        run=model.run(p,log=lambda _:None)
        self.assertEqual(p,original)
        self.assertTrue(all(key not in run['project']['settings'] for key in model.OPERATING_DEFAULTS))
        case={**p['scenarios'][0],'changes':[
            {'target':'settings.initial_soc_mode','value':'Minimum plus reserve'},
            {'target':'settings.annual_state_mode','value':'Repeat initial state'},
            {'target':'settings.reserve_design_enforced','value':True},
            {'target':'settings.reserve_extra_power_kW','value':2}]}
        q=model.scenario_project(p,case);model.validate(q)
        self.assertEqual(q['settings']['reserve_extra_power_kW'],2)
        self.assertTrue(q['settings']['reserve_design_enforced'])
        self.assertTrue(all(key not in p['settings'] for key in model.OPERATING_DEFAULTS))

    def test_excluded_equipment_neutralizes_only_present_optional_controls(self):
        for excluded in [('battery',),('diesel',),('battery','diesel')]:
            with self.subTest(excluded=excluded):
                p=fixture(reserve_design_enforced=True,reserve_extra_power_kW=5,
                    initial_soc_mode='Minimum plus reserve',annual_state_mode='Repeat initial state',priority_mode='None')
                for component in excluded:p['configuration']['components'][component]=False
                original=copy.deepcopy(p);q=copy.deepcopy(p);model.validate(q)
                self.assertFalse(q['settings']['reserve_design_enforced']);self.assertEqual(q['settings']['reserve_extra_power_kW'],0)
                self.assertFalse(system_config.target_enabled(p,'settings.reserve_design_enforced'))
                self.assertFalse(system_config.target_enabled(p,'settings.reserve_extra_power_kW'))
                self.assertEqual(q['settings']['initial_soc_mode'],'Fixed percentage' if 'battery' in excluded else 'Minimum plus reserve')
                self.assertEqual(q['settings']['annual_state_mode'],'Continuous' if len(excluded)==2 else 'Repeat initial state')
                self.assertEqual(p,original)
                legacy=copy.deepcopy(p)
                for key in model.OPERATING_DEFAULTS:legacy['settings'].pop(key,None)
                model.validate(legacy)
                self.assertTrue(all(key not in legacy['settings'] for key in model.OPERATING_DEFAULTS))

    def test_selected_zero_size_candidates_keep_the_reserve_design_constraint(self):
        p=fixture(reserve_design_enforced=True,reserve_extra_power_kW=2,
            initial_soc_mode='Minimum plus reserve',annual_state_mode='Repeat initial state')
        p['components']['battery']['fixed']=0;p['components']['power']['fixed']=0
        outcome=result(p)
        self.assertFalse(outcome['feasible'])
        self.assertEqual(outcome['constraint_violations']['battery_power_shortfall_kW'],6)
        self.assertTrue(system_config.target_enabled(p,'settings.reserve_design_enforced'))

    def test_bau_only_equipment_keeps_normal_operating_rules_without_candidate_design_constraints(self):
        p=fixture(system='Grid connected',grid_mode='Always available',use_bau=True,
            reserve=3,reserve_design_enforced=True,reserve_extra_power_kW=5,
            initial_soc_mode='Fixed percentage',initial_soc=50,priority_mode='None',
            startup_hours=.25,startup_load_scope='All load',battery_running_scope='All load',
            diesel_start_trigger='At outage start',diesel_charge_battery=True)
        p['configuration']['components'].update(battery=False,diesel=False)
        p['configuration']['bau_components'].update(battery=True,diesel=True)
        for key,value in dict(battery=20,power=10,diesel=20,grid=100).items():p['bau_components'][key]['fixed']=value
        original=copy.deepcopy(p)
        prepared=copy.deepcopy(p);model.validate(prepared)
        self.assertFalse(prepared['settings']['reserve_design_enforced'])
        self.assertEqual(prepared['settings']['reserve_extra_power_kW'],0)
        for key in ['reserve','startup_hours','initial_soc_mode','initial_soc','diesel_start_trigger','diesel_charge_battery']:
            self.assertEqual(prepared['settings'][key],p['settings'][key])
        self.assertFalse(system_config.target_enabled(p,'settings.reserve_design_enforced'))
        self.assertFalse(system_config.target_enabled(p,'settings.reserve_extra_power_kW'))
        self.assertEqual(p,original)
        entry=model.run(p,log=lambda _:None)['results'][0]
        self.assertTrue(entry['result']['feasible'])
        self.assertEqual(entry['result']['total_sizes']['power'],0)
        self.assertNotIn('battery_power_shortfall_kW',entry['result'].get('constraint_violations',{}))
        # A supplied outage still uses the normal BAU startup and reserve settings.
        p['settings']['grid_mode']='Profile'
        entry=model.run(p,log=lambda _:None)['results'][0]
        expected=copy.deepcopy(p);expected['settings']['reserve_design_enforced']=False
        reference=model.run(expected,log=lambda _:None)['results'][0]
        self.assertEqual(entry['bau']['dispatch'],reference['bau']['dispatch'])
        self.assertEqual(entry['result']['dispatch'],reference['result']['dispatch'])
        self.assertEqual(entry['bau']['dispatch'][0]['diesel_startup_h'],.25)
        self.assertEqual(entry['bau']['dispatch'][0]['soc_start'],10)
        # Re-enabling the candidate preserves the original policy and margin,
        # even when the candidate's selected sizes are zero.
        p['configuration']['components'].update(battery=True,diesel=True)
        p['settings']['priority_mode']='Profile'
        for key in ['battery','power','diesel']:p['components'][key]['fixed']=0
        prepared=copy.deepcopy(p);model.validate(prepared)
        self.assertTrue(prepared['settings']['reserve_design_enforced'])
        self.assertEqual(prepared['settings']['reserve_extra_power_kW'],5)
        self.assertEqual(prepared['settings']['reserve'],3)
        self.assertEqual(result(p)['constraint_violations']['battery_power_shortfall_kW'],9)


if __name__=='__main__':unittest.main()
