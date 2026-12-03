import copy,io,json,sys,unittest
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'public'))
import model,project_io,reports,system_config
ROOT=Path(__file__).resolve().parents[1]
def fixture():return json.loads((ROOT/'tests/system-fixture.json').read_text())

class SystemOptionsTests(unittest.TestCase):
    def test_pv_bess_only_and_excluded_stale_values(self):
        p=fixture();p['components']['diesel']['fixed']=999;p['boq_rates']['28']=999;p['years'][0]['capacity_revenue']=999999
        result=model.run(p,log=lambda _:None)['results'][0]['result']
        self.assertEqual(result['sizes']['diesel'],0)
        self.assertTrue(all(d['diesel']==0 and d['export']==0 for d in result['dispatch']))
        self.assertEqual(result['financial']['years'][0]['capacity_revenue'],0)
        self.assertEqual(result['boq']['assets']['diesel'],0)
        self.assertEqual(result['load'],87600)
    def test_reenabled_diesel_requires_real_values(self):
        p=fixture();p['configuration']['components']['diesel']=True;p['components']['diesel']['fixed']=None
        with self.assertRaisesRegex(ValueError,'diesel fixed'):model.run(p,log=lambda _:None)
    def test_annual_categories_are_opt_in(self):
        p=fixture();model.validate(p)
        p['configuration']['demand_categories']=True
        with self.assertRaisesRegex(ValueError,'category shares'):model.validate(p)
    def test_scenario_cannot_reactivate_excluded_equipment(self):
        p=fixture();p['scenarios'][0]['changes']=[{'target':'components.diesel.fixed','value':100}]
        with self.assertRaisesRegex(ValueError,'excluded component'):model.run(p,log=lambda _:None)
    def test_size_override_cannot_reactivate_excluded_equipment(self):
        p=fixture();z=dict(pv=2,battery=3,power=1.5,diesel=100,grid=100)
        with self.assertRaisesRegex(ValueError,'excluded component'):model.run(p,{p['scenarios'][0]['name']:z},log=lambda _:None)
    def test_bau_diesel_is_independent(self):
        p=fixture();p['settings']['use_bau']=True;p['configuration']['bau_components']['diesel']=True
        p['bau_components']['diesel']['fixed']=10;p['years'][0].update(diesel_price=2,diesel_yield=3)
        p['settings'].update(startup_hours=0,grid_mode='Profile');p['boq_rates']['28']=100
        for row in p['profiles']:row['grid_available']=0
        out=model.run(p,log=lambda _:None)['results'][0]
        self.assertGreater(out['bau']['annual'][0]['diesel'],0);self.assertEqual(out['result']['annual'][0]['diesel'],0)
    def test_export_roundtrip_and_bms_zero_when_no_battery(self):
        p=fixture();p['components']['battery']['fixed']=0
        r=model.run(p,log=lambda _:None);self.assertEqual(r['results'][0]['result']['boq']['totals'][24],0)
        raw=reports.export_workbook(str(ROOT/'public/Engreen_Master.xlsx'),r)
        q=project_io.read_workbook(io.BytesIO(raw));self.assertEqual(q['configuration'],p['configuration']);model.validate(q)
        self.assertEqual(q['configuration']['components']['diesel'],False)

if __name__=='__main__':unittest.main()
