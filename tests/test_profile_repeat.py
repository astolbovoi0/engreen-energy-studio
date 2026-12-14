import copy,io,json,sys,tempfile,unittest
from datetime import datetime,timedelta
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'public'))
import model,project_io,reports

def project(step=1):
    p=project_io.new_project();p['settings'].update(life=1,step=step,pv_mode='No PV',system='Off-grid',distribution_loss=0,rte=1,dod=1,initial_soc=100,c_rate=1,inputs_reviewed=True,limit_unserved=False,limit_priority_unserved=False)
    p['years']=p['years'][:1];p['years'][0].update(households=1,hh_share=100)
    p['components']['battery']['fixed']=36
    for k in p['boq_rates']:p['boq_rates'][k]=0
    first=datetime(2027,1,1)
    p['profiles']=[dict(profile='Base',timestamp=(first+timedelta(hours=i*step)).isoformat(sep=' '),load_kW=1,load_kWh=step,pv_capacity_factor=.2,grid_available=1,grid_price=.2,export_price=.1,priority_load_kW=.5) for i in range(round(24/step))]
    return p

class RepeatTests(unittest.TestCase):
    def test_day_to_year_keeps_power(self):
        p=project();out=project_io.repeat_profile(p,'Base','Full year',columns='All columns');q=out['project']
        self.assertEqual(len(p['profiles']),24);self.assertEqual(len(q['profiles']),8760)
        self.assertEqual(q['profiles'][-1]['timestamp'],'2027-12-31 23:00:00')
        self.assertEqual(sum(r['load_kWh'] for r in q['profiles']),8760)
        self.assertEqual(q['profiles'][24]['grid_price'],.2);self.assertEqual(out['summary']['annualization_factor'],1)
        self.assertEqual(len(q['profile_patterns'][0]['rows']),24)
    def test_subhour_and_leap_year(self):
        p=project(.25);o=project_io.repeat_profile(p,'Base','Full year','2028-01-01 00:00',columns='Load only')
        self.assertEqual(o['summary']['output_rows'],35136);self.assertEqual(o['summary']['output_days'],366)
        self.assertEqual(sum(r['load_kWh'] for r in o['project']['profiles']),8784)
        self.assertNotIn('pv_capacity_factor',o['project']['profiles'][0]);self.assertNotIn('grid_available',o['project']['profiles'][0])
        self.assertEqual(o['project']['profiles'][0]['priority_load_kW'],.5)
    def test_missing_times_require_explicit_start(self):
        p=project()
        for r in p['profiles']:r.pop('timestamp')
        with self.assertRaisesRegex(ValueError,'start date'):project_io.repeat_profile(p,'Base','Full year')
        o=project_io.repeat_profile(p,'Base','Full year','2027-10-01 00:00')
        self.assertEqual(o['summary']['output_days'],366)
    def test_invalid_patterns_and_no_silent_annualization(self):
        p=project();p['profiles'].pop()
        with self.assertRaisesRegex(ValueError,'complete days'):project_io.repeat_profile(p,'Base','Full year')
        p=project();p['profiles'][12]['timestamp']=p['profiles'][11]['timestamp']
        with self.assertRaisesRegex(ValueError,'gap'):project_io.repeat_profile(p,'Base','Full year')
        with self.assertRaisesRegex(ValueError,'Confirm annualization'):project_io.repeat_profile(project(),'Base','Custom days',days=2)
        with self.assertRaisesRegex(ValueError,'disagree'):
            p=project();p['profiles'][1]['load_kWh']=2;project_io.repeat_profile(p,'Base','Full year')
    def test_soc_carries_to_next_day(self):
        q=project_io.repeat_profile(project(),'Base','Custom days',days=2,annualize=True)['project'];q['settings']['inputs_reviewed']=True
        result=model.run(q,log=lambda _:None)['results'][0]['result'];d=result['dispatch']
        self.assertEqual(len(d),48);self.assertEqual(d[24]['soc_start'],12);self.assertEqual(d[-1]['soc_end'],0)
        self.assertEqual(result['annual'][0]['factor'],182.5);self.assertEqual(result['annual'][0]['unserved'],2190)
    def test_rebuild_and_restore_original(self):
        p=project();q=project_io.repeat_profile(p,'Base','Full year')['project']
        q=project_io.repeat_profile(q,'Base','Custom days',days=3,annualize=True)['project']
        self.assertEqual(len(q['profiles']),72);self.assertEqual(len(q['profile_patterns'][0]['rows']),24)
        restored=project_io.restore_pattern(q,'Base');self.assertEqual(restored['profiles'],p['profiles']);self.assertEqual(restored['settings']['period_mode'],'Full year')
    def test_one_column_csv(self):
        with tempfile.TemporaryDirectory() as folder:
            path=Path(folder)/'day.csv';path.write_text('load_kW\n'+'1\n'*24)
            self.assertEqual(len(project_io.import_profile(path,'day.csv')),24)
    def test_excel_preserves_original_and_expansion(self):
        q=project_io.repeat_profile(project(),'Base','Custom days',days=2,annualize=True)['project'];q['settings']['inputs_reviewed']=True
        r=model.run(q,log=lambda _:None);b=reports.export_workbook(str(Path(__file__).resolve().parents[1]/'public/Engreen_Master.xlsx'),r)
        loaded=project_io.read_workbook(io.BytesIO(b))
        self.assertEqual(len(loaded['profiles']),48);self.assertEqual(len(loaded['profile_patterns'][0]['rows']),24)
        self.assertEqual(loaded['sources'][-1]['output_days'],2)
        self.assertEqual(len(project_io.restore_pattern(loaded,'Base')['profiles']),24)

if __name__=='__main__':unittest.main()
