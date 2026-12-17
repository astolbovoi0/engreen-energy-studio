"""Independent reference-day checks and sizing integration."""
import io
import openpyxl
from pathlib import Path
import sys
import unittest

sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'public'))
import model
from test_diesel_phases import fixture


def project(**kw):
    p=fixture(hours=48,initial_soc=100,startup_hours=0,diesel_start_trigger='When needed',
              outage_dispatch_order='Diesel, then Battery',battery_running_scope='Disabled',
              diesel_charge_battery=False,load_margin=0)
    p['autonomy']=dict(enabled=True,year=1,minimum=4,duration=72,scope='Total',day='Typical',
                       start=0,soc=100,tank=10,fill=100)
    p['autonomy'].update(kw)
    return p


def result(p):
    return model.run(p,log=lambda _:None)['results'][0]['result']


class AutonomyTests(unittest.TestCase):
    def test_tank_battery_and_exact_fractional_loss(self):
        p=project(fill=37.5)
        x=result(p)
        a=x['autonomy']
        self.assertAlmostEqual(a['hours'],3.5)  # 20 kWh + 3.75 L x 4 kWh/L at 10 kW
        self.assertAlmostEqual(a['fuel_used_l'],3.75)
        self.assertFalse(x['feasible'])
        self.assertAlmostEqual(x['constraint_violations']['autonomy_shortfall_h'],.5)
        p['autonomy']['minimum']=3.5
        self.assertTrue(result(p)['autonomy']['passed'])

    def test_same_finance_and_no_reset_or_refuelling(self):
        p=project(tank=75)
        x=result(p)
        self.assertAlmostEqual(x['autonomy']['hours'],32)
        p.pop('autonomy')
        y=result(p)
        self.assertNotIn('autonomy',y)
        self.assertEqual(x['npv'],y['npv'])
        self.assertEqual(x['annual'],y['annual'])

    def test_worst_typical_specific_start_and_critical_only(self):
        p=project(tank=0,day='Specific',date='2027-01-02',start=60)
        for row in p['profiles'][24:]:row['pv_capacity_factor']=1
        self.assertTrue(result(p)['autonomy']['lower_bound'])
        p['autonomy'].update(day='Worst')
        a=result(p)['autonomy']
        self.assertEqual(a['date'],'2027-01-01')
        self.assertAlmostEqual(a['hours'],2)
        p['autonomy'].update(day='Typical',scope='Priority')
        self.assertAlmostEqual(result(p)['autonomy']['hours'],5)

    def test_startup_delay_and_step(self):
        p=project(soc=0)
        p['settings']['startup_hours']=.25
        self.assertEqual(result(p)['autonomy']['hours'],0)
        p['autonomy']['start']=15
        with self.assertRaisesRegex(ValueError,'start time'):result(p)

    def test_inactive_and_grid_cases(self):
        p=project(tank=None)
        with self.assertRaisesRegex(ValueError,'tank capacity'):result(p)
        p['autonomy']['enabled']=False
        self.assertNotIn('autonomy',result(p))
        p['autonomy']['enabled']=True
        p['settings'].update(system='Grid connected',grid_mode='Always available')
        self.assertNotIn('autonomy',result(p))

    def test_optimizer_excludes_undersized_storage(self):
        p=project(tank=0,minimum=3)
        p['settings'].update(study='Optimize',search_method='Complete search',battery_size_step=10,
                             investment_mode='Preliminary component costs',capex_pv=0,capex_battery=100,
                             capex_power=0,capex_grid=0,capex_diesel=0,capex_other=0,objective='Max NPV',use_bau=True)
        p['components']['battery'].update(optimize=True,min=20,max=40)
        out=result(p)
        self.assertTrue(out['autonomy']['passed'])
        self.assertEqual(out['sizes']['battery'],30)

    def test_service_and_autonomy_independent_and_combined(self):
        p=project(tank=0,minimum=4)
        p['settings'].update(service_enabled=True,service_min=100,service_period='Daily',
                             service_unit='Percent',service_scope='Total',service_aggregation='Each period')
        a=result(p)
        self.assertAlmostEqual(a['service']['shortfall_h'],0)
        self.assertFalse(a['autonomy']['passed'])
        self.assertFalse(a['feasible'])
        p['components']['diesel']['fixed']=0
        both=result(p)
        self.assertGreater(both['service']['shortfall_h'],0)
        self.assertGreater(both['constraint_violations']['service_hours_shortfall_h'],0)
        self.assertGreater(both['constraint_violations']['autonomy_shortfall_h'],0)
        p['autonomy']['minimum']=1
        b=result(p)
        self.assertTrue(b['autonomy']['passed'])
        self.assertFalse(b['feasible'])
        p.pop('autonomy')
        c=result(p)
        self.assertEqual(c['service'],b['service'])
        self.assertNotIn('autonomy',c)

    def test_quarter_hour_and_export(self):
        import flex_report
        p=fixture(hours=96,step=.25,initial_soc=100,startup_hours=0,diesel_start_trigger='When needed',load_margin=0)
        p['autonomy']=project(tank=0,start=15)['autonomy']
        run=model.run(p,log=lambda _:None)
        entry=run['results'][0]
        self.assertAlmostEqual(entry['result']['autonomy']['hours'],2)
        data=flex_report.export(run['project'],entry,log=lambda _:None)
        book=openpyxl.load_workbook(io.BytesIO(data))
        self.assertEqual(book['SYSTEM_AUTONOMY']['D2'].value,2)
        self.assertEqual(book['SYSTEM_AUTONOMY']['K2'].value,'00:15')

    def test_profile_and_diesel_yield_follow_design_year(self):
        p=project(year=2)
        p['settings']['life']=2
        p['years'].append({**p['years'][0],'year':2,'diesel_yield':2})
        self.assertAlmostEqual(result(p)['autonomy']['hours'],4)


