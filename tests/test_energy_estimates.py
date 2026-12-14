"""Sparse dispatch, annual energy estimates and scheduled priorities."""
import copy
import io
import json
import subprocess
import unittest
from unittest.mock import patch

import openpyxl
from test_cash_flow_report import mini_grid
from test_diesel_phases import fixture, ROOT
from test_post_growth import growing, solve
from test_service_periods import window
from test_sizing_search import project as sizing_project
import demand
import model


def schedule(p,life=20,**settings):
    p['settings'].update(life=life,**settings)
    p['years']=[dict(p['years'][0],year=i) for i in range(1,life+1)]
    return p


class EnergyEstimates(unittest.TestCase):
    def test_physical_anchors_linear_flows_and_actual_year_prices(self):
        p=mini_grid(20)
        p['settings'].update(growth_enabled=True,estimate_energy=True,post_growth_pct=2,pv_degradation_pct=1,
                             prices='Profile',export_limit=50)
        p['configuration']['grid_export']=True
        p['components']['pv'].update(fixed=22,replacement_year=9)
        for i,r in enumerate(p['profiles']):
            r.update(grid_price=.2+i/100,export_price=.11+i/100)
        p['years'][8].update(grid_factor=3,export_factor=2,revenue_multiplier=4,discount=15)
        original=copy.deepcopy(p)
        with patch.object(model,'availability',wraps=model.availability) as calendar:
            entry=solve(p)['results'][0]
        self.assertEqual(original,p)
        self.assertEqual([c.args[-1] for c in calendar.call_args_list],[1,2,3,4,5,20])
        full=copy.deepcopy(p)
        full['settings'].pop('estimate_energy')
        reference=solve(full)['results'][0]
        for side in ('result','bau'):
            rows=entry[side]['annual']
            self.assertEqual([r['year'] for r in rows if r['estimated']],list(range(6,20)))
            self.assertEqual({r['year'] for r in entry[side]['dispatch']},{1,2,3,4,5,20})
            for i in (0,1,2,3,4,19):
                self.assertEqual(rows[i],dict(reference[side]['annual'][i],estimated=False))
            for i in range(5,19):
                row=rows[i]
                for k in ('load','served','unserved','priority_unserved','grid','pv','charge','export',
                          'curtail','discharge','diesel','diesel_to_load','diesel_to_battery',
                          'pv_factor','demand_factor','base_grid_cost','base_export_revenue'):
                    self.assertAlmostEqual(row[k],rows[4][k]+(rows[19][k]-rows[4][k])*(i-4)/15)
                self.assertAlmostEqual(row['load'],row['served']+row['unserved'])
            cash=entry[side]['financial']['years'][8]
            self.assertAlmostEqual(cash['grid_cost'],3*rows[8]['base_grid_cost'])
            self.assertAlmostEqual(cash['export_revenue'],2*rows[8]['base_export_revenue'])
            self.assertEqual(cash['revenue_multiplier'],4)
            self.assertAlmostEqual(cash['factor'],entry[side]['financial']['years'][7]['factor']/1.15)
            self.assertEqual(cash['replacement'],reference[side]['financial']['years'][8]['replacement'])
        self.assertGreater(entry['result']['financial']['years'][8]['replacement'],0)
        self.assertAlmostEqual(entry['result']['annual'][-1]['pv_factor'],.99**19)
        self.assertEqual(entry['result']['sizing_year']['year'],5)
        self.assertAlmostEqual(entry['result']['npv'],entry['result']['financial']['npv']-entry['bau']['financial']['npv'])

    def test_window_replay_and_continuous_state(self):
        p=schedule(fixture(hours=1),growth_enabled=True,estimate_energy=True,annual_state_mode='Continuous',
                   startup_hours=5.25,compare_dispatch=False,use_bau=True)
        p['components']['battery']['fixed']=100
        full=solve(p)['results'][0]['result']
        narrow=solve(p,dispatch_limit=1)
        self.assertEqual(narrow['dispatch_window']['total_rows'],12)
        self.assertNotIn('dispatch_window',solve(p,dispatch_limit=12))
        rows=narrow['results'][0]['result']['annual']
        self.assertEqual(rows[-1]['starting_soc'],rows[4]['ending_soc'])
        self.assertAlmostEqual(rows[-1]['dispatch_start'][1],.25)
        self.assertNotIn('dispatch_start',rows[5])
        self.assertEqual(model.dispatch_year(narrow,'Base',20)['dispatch'],full['dispatch'][-1:])
        with self.assertRaisesRegex(ValueError,'annual estimates'):
            model.dispatch_year(narrow,'Base',6)

    def test_scheduled_normal_and_outage_order_keep_bau_and_cache_separate(self):
        p=schedule(fixture(hours=2),system='Grid connected',grid_mode='Profile',startup_hours=0,
                   use_battery_grid=True,use_bau=True,annual_state_mode='Repeat initial state',
                   dispatch_order='grid,battery,diesel',outage_dispatch_order='Diesel, then Battery',
                   dispatch_change_year=3,later_dispatch_order='battery,grid,diesel',
                   later_outage_dispatch_order='Battery, then Diesel',growth_enabled=True,estimate_energy=True)
        p['profiles'][0]['grid_available']=1
        p['configuration']['bau_components'].update(battery=True,diesel=True)
        p['bau_components']=copy.deepcopy(p['components'])
        entry=solve(p)['results'][0]
        annual=entry['result']['annual']
        self.assertGreater(annual[1]['grid'],0)
        self.assertGreater(annual[1]['diesel'],0)
        self.assertEqual(annual[2]['grid']+annual[2]['diesel'],0)
        self.assertGreater(annual[2]['discharge'],0)
        for r in entry['bau']['annual']:
            self.assertEqual(r['grid'],annual[0]['grid'])
            self.assertEqual(r['diesel'],annual[0]['diesel'])
        q=copy.deepcopy(p)
        grouped,_=model.validate(q)
        calendars={y['year']:[1,0] for y in model.simulated_years(q['settings'],q['years'])}
        self.assertEqual(model.operate(q,model.sizes(q),grouped,calendars)[0],annual)
        paged=solve(p,dispatch_limit=1)
        self.assertEqual(model.dispatch_year(paged,'Base',3)['dispatch'],entry['result']['dispatch'][4:6])
        p['settings'].update(estimate_energy=False,dispatch_change_year=12)
        detailed=solve(p)['results'][0]['result']
        self.assertGreater(detailed['annual'][10]['diesel'],0)
        self.assertEqual(detailed['annual'][11]['diesel'],0)

    def test_constraints_and_short_projects(self):
        p=growing(20,estimate_energy=True)
        with self.assertRaisesRegex(ValueError,'minimum service hours'):
            solve(p)
        p['settings'].update(service_enabled=False,growth_enabled=False)
        ordinary=solve(p)['results'][0]['result']
        self.assertEqual(len(ordinary['annual']),20)
        self.assertFalse(any(row.get('estimated',False) for row in ordinary['annual']))
        self.assertNotIn('sizing_year',ordinary)  # Fixed-size non-growth simulations do not perform sizing.
        self.assertEqual(model.sizing_reference_index(p),4)  # Custom profiles still use Y5 when sizing is requested.
        p['settings'].update(growth_enabled=True,dispatch_change_year=6)
        with self.assertRaisesRegex(ValueError,'dispatch change after year 5'):
            solve(p)
        for value in (1,3.5,21,True):
            p['settings']['dispatch_change_year']=value
            with self.assertRaisesRegex(ValueError,'Dispatch change year'):
                solve(p)
        p['settings'].update(dispatch_change_year=5,later_dispatch_order='grid,grid,battery')
        with self.assertRaisesRegex(ValueError,'Later dispatch order'):
            solve(p)
        p['settings'].update(later_dispatch_order=None,later_outage_dispatch_order='Other')
        with self.assertRaisesRegex(ValueError,'later outage'):
            solve(p)
        short=growing(6,estimate_energy=True,dispatch_change_year=6)
        actual=solve(short)['results'][0]['result']
        self.assertEqual(len(actual['dispatch']),6)
        short['settings'].pop('estimate_energy')
        self.assertEqual(solve(short)['results'][0]['result'],actual)

    def test_warning_adoption_preserves_bau_assumptions_and_currency(self):
        # Use the site's own adoption and input preparation between model runs.
        script="""
import fs from 'node:fs';
import {promoteSelectedScenario} from './app/project-state.ts';
import {applyAlternative} from './app/dispatch-policy.ts';
import {prepareInputs} from './app/workflow.ts';
const {run,start}=JSON.parse(fs.readFileSync(0,'utf8'));
const entry=run.results[0],p=promoteSelectedScenario(run,entry.name);
const w=entry.result.dispatch_warnings[0];
p.settings=applyAlternative(p.settings,w.key,w.proposed,start);
p.settings.inputs_reviewed=true;
process.stdout.write(JSON.stringify(prepareInputs(p)));
"""
        for first,start in ((3,1),(3,3),(9,9)):
            with self.subTest(first=first,start=start):
                p=schedule(window(hours=1),service_enabled=False,growth_enabled=True,estimate_energy=True,
                           use_bau=True,diesel_mode='Dispatchable',prices='Constant',buy_price=5,
                           dispatch_order='grid,diesel,battery',annual_state_mode='Repeat initial state')
                p['configuration']['bau_components']['diesel']=True
                for scope in ('components','bau_components'):
                    p[scope]['diesel']['fixed']=20
                    p[scope]['grid']['fixed']=20
                p['currency_inputs']=dict(groups=dict(grid_purchase='ZAR'),
                    rates=dict(ZAR=dict(base='USD',rate=.05,date='2027-01-01',source='Test')))
                for y in p['years']:
                    y.update(diesel_price=2,diesel_yield=4,grid_factor=3 if y['year']>=first else 1)
                original=solve(p)
                entry=original['results'][0]
                warning,=entry['result']['dispatch_warnings']
                self.assertEqual(warning['first_year'],first)
                adopted=json.loads(subprocess.run(['node','--input-type=module','-e',script],
                    input=json.dumps(dict(run=original,start=start)),text=True,cwd=ROOT,
                    capture_output=True,check=True,timeout=30).stdout)
                self.assertEqual(adopted['settings']['buy_price'],5)
                self.assertEqual(adopted['currency_inputs'],p['currency_inputs'])
                self.assertEqual(adopted['settings']['estimate_energy'],start<=5)
                self.assertEqual(adopted['settings']['bau_dispatch_order'],warning['current'])
                revised=solve(adopted)['results'][0]
                if start>5:
                    p['settings']['estimate_energy']=False
                    entry=solve(p)['results'][0]
                self.assertEqual(revised['bau'],entry['bau'])
                self.assertEqual(revised['inputs']['settings']['buy_price'],.25)
                for row in revised['result']['annual']:
                    self.assertEqual(row['grid']>0,row['year']<start)
                    self.assertEqual(row['diesel']>0,row['year']>=start)
                if start==1:
                    delta=revised['result']['npv']-entry['result']['npv']
                    self.assertAlmostEqual(delta,warning['delta_npv'])

    def test_active_reserve_and_optimizer(self):
        p=schedule(sizing_project(),growth_enabled=True,estimate_energy=True,reserve_design_enforced=True,
                   pv_degradation_pct=1,dispatch_change_year=4,later_dispatch_order='grid,battery,diesel')
        entries=solve(p)['results']
        self.assertEqual(len(entries),2)
        for e in entries:
            self.assertEqual(len(e['result']['dispatch']),6*len(p['profiles']))
            self.assertEqual(len(e['result']['annual']),20)
            self.assertTrue(e['search']['complete'])
        p['configuration']['components']['diesel']=True
        with self.assertRaisesRegex(ValueError,'battery reserve'):
            solve(p)
        p['settings']['grid_mode']='Always available'
        self.assertTrue(solve(p)['results'][0]['result']['annual'][5]['estimated'])

    def test_study_settings_survive_excel(self):
        p=growing(20,estimate_energy=True,service_enabled=False,dispatch_change_year=4,
                  later_dispatch_order='grid,battery,diesel',later_outage_dispatch_order='Diesel, then Battery')
        w=openpyxl.Workbook()
        w.active.title='Years'
        demand.write_study(w,p,lambda ws,i,labels:ws.append(labels))
        stream=io.BytesIO()
        w.save(stream)
        saved=openpyxl.load_workbook(stream)
        self.assertEqual(saved['Years']['Y12'].value,'=Y$11+(Y$26-Y$11)*1/15')
        self.assertEqual(saved['Years']['Z25'].value,'=Z$11+(Z$26-Z$11)*14/15')
        restored=dict(years=copy.deepcopy(p['years']),settings={})
        demand.read_study(saved,restored)
        for key in ('estimate_energy','dispatch_change_year','later_dispatch_order','later_outage_dispatch_order'):
            self.assertEqual(restored['settings'][key],p['settings'][key])


if __name__=='__main__':unittest.main()
