"""Year-five mix, physical limits and service reporting in fast mode."""
import sys
import unittest
from datetime import datetime, timedelta
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'public'))
from solar_projection import project_annual
from test_service_periods import solve, window


def endpoint(year, pv, grid, diesel, **overrides):
    point = dict(year=year, pv=pv, grid=grid, diesel=diesel, curtail=0.,
                 charge=5., discharge=4., served=pv+grid+diesel-1,
                 diesel_to_battery=0., diesel_to_load=diesel, blackout_h=0.,
                 service_hours=8760, demand_hours=8760, sample_hours=8760, factor=1,
                 base_grid_cost=grid*.2, base_export_revenue=0.)
    return {**point, **overrides}


def estimate(first, last, y=10, grid_kw=10):
    return project_annual({'diesel_mode':'Dispatchable'},
                          dict(year=y, profile='Base', grid_factor=2., export_factor=1.),
                          first, last, dict(grid=grid_kw, diesel=10))


class SolarProjection(unittest.TestCase):
    def test_loss_uses_starting_mix_preserves_balance_and_tariff(self):
        first=endpoint(5,100,60,40)
        last=endpoint(20,70,100,30,base_grid_cost=99.)
        for y in range(6,20):
            row=estimate(first,last,y)
            self.assertEqual(row['allocation_basis'],5)
            self.assertTrue(row['estimated'])
            self.assertAlmostEqual(row['pv'],100-2*(y-5))
            self.assertAlmostEqual(row['grid'],60+1.2*(y-5))
            self.assertAlmostEqual(row['diesel'],40+.8*(y-5))
            self.assertAlmostEqual(row['grid_cost'],row['grid']*.4)
            self.assertAlmostEqual(row['pv']+row['grid']+row['diesel']+row['discharge'],
                                   row['served']+row['charge'])
        self.assertEqual((last['grid'],last['diesel']),(100,30))

    def test_no_need_for_extra_energy_when_only_curtailment_disappears(self):
        row=estimate(endpoint(5,100,60,40,curtail=30.,served=169),
                     endpoint(20,70,60,40))
        self.assertEqual((row['grid'],row['diesel'],row['curtail']),(60,40,20))
        self.assertEqual(row['pv']-row['curtail']+row['grid']+row['diesel']-1,row['served'])

    def test_last_mix_if_no_first_import_and_no_phantom_supply(self):
        row=estimate(endpoint(5,100,0,0),endpoint(20,70,6,24))
        self.assertEqual((row['allocation_basis'],row['grid'],row['diesel']),(20,2,8))
        zero=estimate(endpoint(5,100,0,0),endpoint(20,100,0,0))
        self.assertIsNone(zero['allocation_basis'])
        self.assertEqual(zero['grid']+zero['diesel'],0.)

    def test_limits_and_battery_charging_override_split(self):
        first=endpoint(5,100,60,40)
        last=endpoint(20,70,60,70)
        row=estimate(first,last,grid_kw=60/8760)
        self.assertTrue(row['allocation_limited'])
        self.assertAlmostEqual(row['grid'],60.)
        self.assertAlmostEqual(row['diesel'],50.)
        row=estimate(endpoint(5,100,100,0),endpoint(20,70,100,30,diesel_to_battery=30.))
        self.assertAlmostEqual(row['diesel'],row['diesel_to_battery'])
        self.assertAlmostEqual(row['diesel_to_load'],0.)

    def test_two_weeks_average_qualifies_with_one_warning(self):
        p=window(hours=336,service_period='Weekly',service_min=90,
                 service_scope='Total',service_aggregation='Average')
        p['settings']['max_unserved_pct']=None
        for i,row in enumerate(p['profiles']):
            row.update(timestamp=(datetime(2027,1,4)+timedelta(hours=i)).isoformat(),
                       grid_available=int(i>=17),load_kW=10,priority_load_kW=0)
        r=solve(p)['result']
        self.assertTrue(r['feasible'])
        self.assertEqual(r['service']['failed'],1)
        self.assertAlmostEqual(r['service']['coverage_pct'],31900/336)
        self.assertAlmostEqual(r['service']['worst']['coverage_pct'],15100/168)
        p['settings']['service_aggregation']='Each period'
        self.assertFalse(solve(p)['result']['feasible'])
