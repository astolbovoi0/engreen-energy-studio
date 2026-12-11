"""Period service, mature reference load and dispatch economics are independent."""
import copy
import sys
import unittest
from datetime import datetime, timedelta
from pathlib import Path

sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'public'))
import model
from test_diesel_phases import fixture
from test_sizing_search import project as sizing_project


def solve(p):
    return model.run(p,log=lambda line:None)['results'][0]


def window(hours=24, **values):
    p=fixture(hours=hours, service_enabled=True, limit_unserved=False, limit_priority_unserved=False,
              service_period='Daily', service_min=100, service_unit='Percent', startup_hours=0,
              grid_mode='Profile', system='Grid connected')
    p['settings'].update(values)
    p['components']['battery']['fixed']=0
    p['components']['diesel']['fixed']=0
    for row in p['profiles']:
        row['grid_available']=1
    return p


class ServicePeriods(unittest.TestCase):
    def test_mature_year_meets_energy_limit_independently(self):
        p=window(hours=1,life=5,growth_enabled=True,service_enabled=False,
                 limit_unserved=True,max_unserved_pct=15)
        p['components']['grid']['fixed']=10
        p['profiles'].append({**p['profiles'][0],'profile':'Full','load_kW':15})
        p['years']=[{**p['years'][0],'year':i,'profile':'Full' if i==5 else 'Base'} for i in range(1,6)]
        r=solve(p)['result']
        self.assertGreater(r['served_pct'],85)
        self.assertEqual(r['sizing_year']['year'],5)
        self.assertFalse(r['feasible'])
        p['settings']['growth_enabled']=False
        self.assertTrue(solve(p)['result']['feasible'])

    def test_every_week_not_horizon_average_or_energy_share(self):
        p=window(hours=336,service_period='Weekly',service_min=150,service_unit='Hours')
        for i,row in enumerate(p['profiles']):
            row.update(timestamp=(datetime(2027,1,4)+timedelta(hours=i)).isoformat(),
                       grid_available=int(i<168 or i>=188),load_kW=10 if i<168 else 4)
        r=solve(p)['result']
        self.assertGreater(r['served_pct'],95)
        self.assertEqual(r['annual'][0]['service_hours'],316)
        self.assertFalse(r['feasible'])
        self.assertEqual(r['service']['failed'],1)
        self.assertEqual(r['service']['worst']['period'],'2027-W02')
        self.assertEqual(r['service']['shortfall_h'],2)
        self.assertEqual(r['service']['violations'][0]['served_h'],148)

    def test_no_credit_for_zero_demand_or_partial_power(self):
        p=window(hours=48,service_min=60)
        p['components']['grid']['fixed']=9
        for i,row in enumerate(p['profiles']):
            row.update(load_kW=[10,5][i] if i<2 else 0,priority_load_kW=4 if i<2 else 0)
        r=solve(p)['result']
        self.assertEqual(r['service']['periods'],1)
        self.assertEqual(r['annual'][0]['service_pct'],50)
        self.assertAlmostEqual(r['service']['shortfall_h'],.2)
        p['settings']['service_scope']='Priority'
        r=solve(p)['result']
        self.assertTrue(r['feasible'])
        self.assertEqual(r['annual'][0]['service_hours'],2)
        for row in p['profiles']:
            row['priority_load_kW']=0
        with self.assertRaisesRegex(ValueError,'nonzero priority'):
            solve(p)

    def test_startup_and_subhourly_endpoints_in_both_scopes(self):
        for step in [1,.5,.25]:
            p=fixture(hours=int(1/step),service_enabled=True,service_min=99,step=step,
                      service_unit='Percent',startup_load_scope='Priority load only',
                      limit_unserved=False,limit_priority_unserved=False,
                      reserve_design_enforced=True,reserve=2)
            r=solve(p)['result']
            self.assertAlmostEqual(r['annual'][0]['service_hours'],55/60)
            self.assertAlmostEqual(r['service']['shortfall_h'],.99-55/60)
            self.assertFalse(r['feasible'])
            self.assertIn('service_hours_shortfall_h',r['constraint_violations'])
            p['settings']['service_scope']='Priority'
            self.assertTrue(solve(p)['result']['feasible'])

    def test_month_boundary_splits_an_interval_and_prorates_actual_elapsed_time(self):
        p=window(hours=1,service_period='Monthly',service_min=672,service_unit='Hours')
        p['profiles'][0].update(timestamp='2028-01-31 23:30:00',grid_available=0)
        r=solve(p)['result']
        january,february=r['service']['violations']
        self.assertTrue(january['partial'])
        self.assertAlmostEqual(january['required_h'],.5*28/31)
        self.assertAlmostEqual(february['required_h'],.5*28/29)
        self.assertEqual(january['demand_h'],.5)
        self.assertEqual(february['demand_h'],.5)
        self.assertAlmostEqual(r['annual'][0]['demand_hours'],1)

    def test_energy_feasibility_and_time_feasibility_govern_all_search_modes(self):
        for objective in ['Max NPV','Multi-objective']:
            p=sizing_project()
            p['scenarios'][0]['budget_mode']='None'
            p['settings'].update(service_enabled=True,service_min=100,service_unit='Percent',
                                 service_period='Daily',objective=objective,capex_pv=20000,
                                 pareto_objectives=['Max NPV','Max load served'])
            p['components']['battery'].update(optimize=False, fixed=0)
            for row in p['profiles']:
                row.update(load_kW=2,priority_load_kW=0,pv_capacity_factor=.5)
            run=solve(p)
            self.assertEqual(run['result']['sizes']['pv'],4)
            self.assertTrue(run['result']['feasible'])
            if objective=='Multi-objective':
                self.assertTrue(all(point['feasible'] for point in run['search']['pareto']['points']))

    def test_mature_load_only_for_reserve_and_lifetime_degradation_for_both_systems(self):
        p=window(hours=1,life=20,annual_state_mode='Repeat initial state',growth_enabled=True,
                 pv_degradation_pct=1,use_bau=True)
        p['configuration']['bau_components']['pv']=True
        p['bau_components']['pv']['fixed']=5
        p['profiles'][0].update(pv_capacity_factor=1,priority_load_kW=9)
        p['profiles'].append({**p['profiles'][0],'profile':'Mature','priority_load_kW':7,'load_kW':20})
        p['years']=[{**p['years'][0],'year':i,'profile':'Mature' if i==5 else 'Base'} for i in range(1,21)]
        q=copy.deepcopy(p)
        grouped,_=model.validate(q)
        self.assertEqual(model.reserve_requirements(q,grouped)['critical_design_kW'],7)
        run=solve(p)
        for name,capacity in [('result',10), ('bau',5)]:
            rows=run[name]['annual']
            self.assertEqual(rows[4]['load'],20*8760)
            self.assertEqual(rows[19]['load'],rows[4]['load'])
            self.assertAlmostEqual(rows[19]['pv'],capacity*.99**19*8760)
            self.assertEqual(rows[0]['pv'],capacity*8760)
        quick,_=model.operate(q,model.sizes(q),grouped,{i:[1] for i in range(1,21)})
        self.assertAlmostEqual(quick[19]['pv'],run['result']['annual'][19]['pv'])

    def test_fixed_capacity_comparison_identifies_first_profitable_year_and_keeps_bau(self):
        p=window(hours=1,life=3,use_bau=True,diesel_mode='Dispatchable',prices='Constant',buy_price=.25,
                 dispatch_order='grid,diesel,battery',annual_state_mode='Repeat initial state')
        p['configuration']['bau_components']['diesel']=True
        for scope in ['components','bau_components']:
            p[scope]['diesel']['fixed']=20
            p[scope]['grid']['fixed']=20
        p['years']=[{**p['years'][0],'year':i,'discount':10,'diesel_price':2,
                     'diesel_yield':4,'grid_factor':k} for i,k in enumerate([1,3,4],1)]
        original=copy.deepcopy(p)
        initial=solve(p)
        warning,=initial['result']['dispatch_warnings']
        self.assertEqual(warning['first_year'],2)
        self.assertEqual(warning['better_years'],[2,3])
        self.assertGreater(warning['delta_npv'],0)
        self.assertAlmostEqual(warning['years'][0]['delta_cash'],-.25*10*8760)
        self.assertEqual(original,p)
        p['settings'].update(bau_dispatch_order=warning['current'],dispatch_order=warning['proposed'])
        revised=solve(p)
        self.assertEqual(initial['bau'],revised['bau'])
        self.assertAlmostEqual(revised['result']['npv']-initial['result']['npv'],warning['delta_npv'])
        p['settings']['compare_dispatch']=False
        self.assertEqual(solve(p)['result']['dispatch_warnings'],[])

    def test_infeasible_order_is_not_recommended(self):
        p=fixture(hours=2,service_enabled=True,service_min=100,service_unit='Percent',
                  system='Grid connected',grid_mode='Profile',startup_hours=1,prices='Constant',
                  dispatch_order='grid,battery,diesel',buy_price=.2,use_battery_grid=True,c_rate=1)
        p['components']['battery']['fixed']=10
        p['profiles'][0]['grid_available']=1
        r=solve(p)['result']
        self.assertTrue(r['feasible'])
        self.assertFalse(r['dispatch_warnings'])
        p['settings']['dispatch_order']='battery,grid,diesel'
        alternative=solve(p)['result']
        self.assertGreater(alternative['npv'],r['npv'])
        self.assertFalse(alternative['feasible'])

    def test_validation_checks_inputs_only_when_relevant(self):
        p=window(service_enabled=False,service_min=None)
        solve(p)
        p['settings']['service_enabled']=True
        for field, value in [('service_min',None), ('service_min',101), ('service_period','Yearly'),
                            ('service_scope','Critical'), ('pv_degradation_pct',101)]:
            q=copy.deepcopy(p)
            q['settings']['service_min']=75
            q['settings'][field]=value
            with self.assertRaises(ValueError):
                solve(q)


if __name__=='__main__':unittest.main()
