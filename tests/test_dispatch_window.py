"""Browser interval windows are exact replays, never a smaller simulation."""
import base64
import contextlib
import copy
import io
import json
from pathlib import Path
import sys
import unittest

sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'public'))
import openpyxl
import model
import bridge
from test_diesel_phases import fixture
from test_currency_inputs import project as budget_project


def call(action, payload):
    with contextlib.redirect_stdout(io.StringIO()):
        return json.loads(bridge.handle(action,json.dumps(payload)))


def growing_project(mode='Continuous'):
    p=fixture(hours=3,step=.25,startup_hours=1,life=6,growth_enabled=True,
              service_enabled=True,service_min=80,service_unit='Percent',
              pv_degradation_pct=.5,use_bau=True,annual_state_mode=mode)
    p['profiles'] += [{**row,'profile':'Mature','load_kW':12,'pv_capacity_factor':.25} for row in p['profiles']]
    p['years']=[{**p['years'][0],'year':i,'profile':'Mature' if i==5 else 'Base'} for i in range(1,7)]
    p['scenarios'].append({**p['scenarios'][0],'name':'Flat','changes':[dict(target='years.5.profile',value='Base')]})
    return p


def year_request(run, index, year):
    entry=run['results'][index];project=run['project'];result=entry['result']
    selected=result['annual'][year-1]['profile']
    rows=[{**row,'_row':i} for i,row in enumerate(project['profiles'],7) if row['profile']==selected]
    subset=dict(dispatch_window=run['dispatch_window'],
                project=dict(settings=project['settings'],currency_inputs=project.get('currency_inputs'),profiles=rows),
                results=[dict(name=entry['name'],case=entry['case'],inputs=entry['inputs'],
                              result=dict(sizes=result['sizes'],annual=result['annual']))])
    return dict(scenario=entry['name'],year=year,result=subset)


class DispatchWindow(unittest.TestCase):
    def test_full_trajectory_including_carried_startup_and_all_scenarios(self):
        for mode in ['Continuous','Repeat initial state']:
            p=growing_project(mode)
            full=call('run',dict(project=p))
            self.assertEqual(full,call('run',dict(project=p,dispatch_limit=72)))
            run=call('run',dict(project=p,dispatch_limit=71))
            self.assertEqual(run['dispatch_window'],dict(total_rows=72,scenario='Base',year=1))
            self.assertEqual(run['results'][0]['result']['dispatch'],full['results'][0]['result']['dispatch'][:3])
            self.assertEqual(run['results'][1]['result']['dispatch'],[])
            for i,entry in enumerate(run['results']):
                self.assertEqual(entry['bau']['dispatch'],[])
                for key in ['bau','result']:
                    expected=full['results'][i][key]
                    observed=copy.deepcopy(entry[key])
                    for row in observed['annual']:
                        row.pop('dispatch_start')
                    observed.pop('dispatch')
                    self.assertEqual(observed,{k:v for k,v in expected.items() if k!='dispatch'})
                for year in range(1,7):
                    page=call('dispatch_year',year_request(run,i,year))
                    expected=[d for d in full['results'][i]['result']['dispatch'] if d['year']==year]
                    self.assertEqual(page,dict(scenario=entry['name'],year=year,dispatch=expected))
            if mode=='Continuous':
                self.assertEqual(run['results'][0]['result']['annual'][1]['dispatch_start'],[False,.25,3])

    def test_random_grid_and_interval_prices_are_replayed_once(self):
        p=growing_project()
        p['settings'].update(system='Grid connected',grid_mode='Random',prices='Profile',
                             outage_period='daily',outage_seed=142,base_currency='USD',
                             display_currency='GBP',fx_rate=.8,fx_date='2026-12-01',fx_source='Fixed')
        p['currency_inputs']={'groups':{'grid_purchase':'ZAR'},
                              'rates':{'ZAR':{'rate':.1,'base':'USD','date':'2026-12-01','source':'Fixed'}}}
        for r in p['profiles']:r['grid_price']=3
        for case in p['scenarios']:case['outage_hours']=.25
        full=call('run',dict(project=p))
        run=call('run',dict(project=p,dispatch_limit=1))
        payload=year_request(run,0,6)
        rows=call('dispatch_year',payload)['dispatch']
        self.assertEqual(rows,full['results'][0]['result']['dispatch'][-3:])
        self.assertAlmostEqual(rows[0]['grid_price'],.3)
        self.assertEqual(rows[0]['source_row'],10)
        self.assertEqual(sum(row['grid_available'] for row in rows),2)
        book=call('dispatch_export',payload)
        self.assertEqual(book['row_count'],3)
        self.assertTrue(book['filename'].endswith('_year_6.xlsx'))
        workbook=openpyxl.load_workbook(io.BytesIO(base64.b64decode(book['xlsx'])))
        self.assertIn('Dispatch 6',workbook.sheetnames)
        self.assertNotIn('Dispatch 1',workbook.sheetnames)
        self.assertEqual(workbook['Dispatch 6']['B8'].value,6)

    def test_budget_variants_share_bau_and_replay_selected_sizes(self):
        p=budget_project()
        p['settings']['study']='Optimize'
        p['scenarios'][0]['run_without_budget']=True
        p['components']['pv'].update(optimize=True,min=0,max=5)
        full=call('run',dict(project=p))
        run=call('run',dict(project=p,dispatch_limit=1))
        self.assertEqual(len(run['results']),2)
        self.assertEqual(run['dispatch_window']['total_rows'],3*len(full['results'][0]['result']['dispatch']))
        for i in [0,1]:
            self.assertEqual(call('dispatch_year',year_request(run,i,1))['dispatch'],
                             [row for row in full['results'][i]['result']['dispatch'] if row['year']==1])

    def test_no_silent_partial_export_or_replay_from_modified_data(self):
        run=call('run',dict(project=growing_project(),dispatch_limit=1))
        with self.assertRaisesRegex(ValueError,'cash flow'):call('export',run)
        with self.assertRaisesRegex(ValueError,'year'):call('dispatch_export',dict(scenario='Base',result=run))
        with self.assertRaisesRegex(ValueError,'scenario'):model.dispatch_year(run,'Bad scenario',1)
        with self.assertRaisesRegex(ValueError,'year'):model.dispatch_year(run,'Base',7)
        req=year_request(run,0,6)
        req['result']['project']['profiles'][0]['load_kW']+=.01
        with self.assertRaisesRegex(ValueError,'match'):call('dispatch_year',req)


if __name__=='__main__':unittest.main()
