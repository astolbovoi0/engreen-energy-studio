"""Start thresholds are one-time controls. Average service pools eligible hours."""
import io
import json
import sys
import unittest
from datetime import datetime, timedelta
from pathlib import Path

ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT/'public'))
import annual_reports, demand, model, openpyxl, project_io, reports
from test_diesel_phases import fixture, ExcelValues
from test_service_periods import solve, window


def island(**settings):
    p=fixture(hours=4, diesel_min_start_pct=30, **settings)
    p['components']['battery']['fixed']=p['components']['power']['fixed']=0
    for row,pv in zip(p['profiles'],[.5,.4,.7,1]):
        row['pv_capacity_factor']=pv
    return p


def grid():
    p=fixture(hours=5, system='Grid connected', grid_mode='Profile', dispatch_order='grid,diesel,battery',
              startup_hours=0, diesel_min_start_pct=30, diesel_mode='Dispatchable')
    p['components']['grid']['fixed']=4
    p['components']['battery']['fixed']=p['components']['power']['fixed']=0
    for row,load in zip(p['profiles'],[9,10,6,4,9]):
        row.update(load_kW=load,priority_load_kW=0,grid_available=1)
    return p


def weeks(**settings):
    p=window(hours=20,service_period='Weekly',service_min=90,service_scope='Total',service_aggregation='Average')
    p['settings'].update(settings)
    for i,row in enumerate(p['profiles']):
        row.update(timestamp=(datetime(2026,1,4,20)+timedelta(hours=i)).isoformat(),grid_available=int(i!=0))
    return p


def workbook(p):
    run=model.run(p,log=lambda _:None)
    return reports.export_workbook(ROOT/'public/Engreen_Master.xlsx',run)


class DieselStart(unittest.TestCase):
    def test_post_pv_load_at_threshold_starts_then_can_fall(self):
        for trigger in ['At outage start','When needed']:
            result=solve(island(startup_hours=0,diesel_start_trigger=trigger))['result']
            rows=result['dispatch']
            self.assertEqual([d['diesel_start_command'] for d in rows],[0,1,0,0])
            self.assertEqual([d['diesel'] for d in rows],[0,6,3,0])
            self.assertEqual(rows[0]['unserved'],5)

    def test_soc_fallback_and_startup_timer(self):
        p=island(startup_hours=1.25)
        d=solve(p)['result']['dispatch']
        self.assertEqual([r['diesel_startup_h'] for r in d],[0,1,.25,0])
        self.assertAlmostEqual(d[2]['diesel'],2.25)
        p['components']['battery']['fixed']=20
        p['components']['power']['fixed']=10
        d=solve(p)['result']['dispatch']
        self.assertEqual(d[0]['discharge'],5)
        self.assertEqual(d[0]['unserved'],0)
        p['settings']['diesel_start_trigger']='When needed'
        self.assertFalse(any(r['diesel_start_command'] for r in solve(p)['result']['dispatch']))

    def test_dispatchable_uses_residual_at_its_position(self):
        d=solve(grid())['result']['dispatch']
        self.assertEqual([r['diesel'] for r in d],[0,6,2,0,0])

    def test_valid_range_and_legacy(self):
        p=island(startup_hours=0)
        del p['settings']['diesel_min_start_pct']
        self.assertEqual(solve(p)['result']['dispatch'][0]['diesel'],5)
        for bad in [-1,100.1,'oops']:
            p['settings']['diesel_min_start_pct']=bad
            with self.assertRaisesRegex(ValueError,'Minimum diesel start'):
                solve(p)

    def test_excel_dispatch_reacts_to_start_threshold_edits(self):
        for p in [island(startup_hours=1.25),grid()]:
            p['settings'].update(service_aggregation='Average',pv_loss_allocation='Year 5 shares')
            data=workbook(p)
            restored=project_io.read_workbook(io.BytesIO(data))
            for key in ('diesel_min_start_pct','service_aggregation','pv_loss_allocation'):
                self.assertEqual(restored['settings'][key],p['settings'][key])
            book=openpyxl.load_workbook(io.BytesIO(data))
            first=json.loads(book['Methodology']['B40'].value)[0]['dispatch_ranges']['1'][0]
            for threshold in [30,0,100]:
                book['Operating life'][f'B{demand.DIESEL_START_ROW}']=threshold
                p['settings']['diesel_min_start_pct']=threshold
                calc=ExcelValues(book)
                for i,row in enumerate(solve(p)['result']['dispatch'],first):
                    for col,key in [('AS','diesel_start_command'),('AC','diesel'),('AD','unserved'),('AX','diesel_ready')]:
                        self.assertAlmostEqual(calc.value('Energy',col+str(i)),row[key],places=8)


class ServiceAverage(unittest.TestCase):
    def test_pooled_service_not_mean_of_period_percentages(self):
        p=weeks()
        result=solve(p)['result']
        service=result['service']
        self.assertTrue(result['feasible'])
        self.assertEqual(service['coverage_pct'],95)
        self.assertEqual(service['failed'],1)
        self.assertEqual(service['shortfall_h'],0)
        self.assertAlmostEqual(service['period_shortfall_h'],.6)
        self.assertEqual(service['violations'][0]['coverage_pct'],75)
        del p['settings']['service_aggregation']
        self.assertFalse(solve(p)['result']['feasible'])

    def test_equality_passes_and_only_aggregate_deficit_binds(self):
        for unit,minimum in [('Percent',90),('Hours',151.2)]:
            p=weeks(service_unit=unit,service_min=minimum)
            p['profiles'][1]['grid_available']=0
            result=solve(p)['result']
            self.assertTrue(result['feasible'])
            self.assertAlmostEqual(result['service']['required_h'],18)
            p['profiles'][2]['grid_available']=0
            result=solve(p)['result']
            self.assertFalse(result['feasible'])
            self.assertAlmostEqual(result['service']['shortfall_h'],1)

    def test_fast_study_no_invented_periods(self):
        for allocation in ['End points','Year 5 shares']:
            for unit,minimum in [('Percent',90),('Hours',151.2)]:
                p=weeks(life=20,growth_enabled=True,estimate_energy=True,pv_degradation_pct=.5,pv_loss_allocation=allocation,
                        service_unit=unit,service_min=minimum)
                p['years']=[{**p['years'][0],'year':i} for i in range(1,21)]
                r=solve(p)['result']
                s=r['service']
                self.assertTrue(r['feasible'])
                self.assertEqual(s['estimated_years'],14)
                self.assertEqual(s['periods'],12)
                self.assertEqual(s['failed'],6)
                self.assertAlmostEqual(s['required_h'],360)
                self.assertEqual(s['served_h'],380)
                self.assertEqual([row['year'] for row in s['violations']],[1,2,3,4,5,20])
                self.assertIsNone(r['annual'][5]['service']['worst'])

    def test_observed_periods_explained_in_both_excel_reports(self):
        p=weeks()
        for data in [annual_reports.export(solve(p),'energy'),workbook(p)]:
            book=openpyxl.load_workbook(io.BytesIO(data))
            periods=book['Service periods']
            self.assertEqual(periods['D4'].value,'2026-W01')
            self.assertEqual(periods['G4'].value,'Average')
            self.assertEqual(periods['M4'].value,'Met')
            self.assertEqual(periods['K4'].value,'=MAX(0,J4-I4)')
            self.assertEqual(periods['L4'].value,'=I4/H4')


if __name__=='__main__':
    unittest.main()
