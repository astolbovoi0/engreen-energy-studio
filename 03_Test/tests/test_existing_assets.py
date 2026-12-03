import copy,io,json,sys,unittest
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT/'public'))
import model,reports,openpyxl
from test_investment import preliminary
from test_diesel_phases import ExcelValues

def fixture():
    p=preliminary();p['settings'].update(system='Grid connected',use_bau=True,bau_cost_mode='Independent amounts',retain_bau_sizes=True,existing_pv_blackout_bau=False,existing_pv_blackout_project=True,grid_mode='Profile',reserve=0,capex_grid=0)
    p['configuration']['bau_components']['pv']=True
    p['bau_components']['pv'].update(fixed=65,om=3,replacement_year=1,replacement_pct=100,residual=5)
    p['settings'].update(bau_om_pv=2340,bau_replacement_pv=6000,bau_residual_pv=500)
    p['components']['pv']['fixed']=70
    for r in p['profiles']:r.update(pv_capacity_factor=.5,grid_available=0)
    return p

class ExistingAssetsTests(unittest.TestCase):
    def test_fixed_diesel_is_final_total_and_does_not_buy_or_add_the_existing_set(self):
        p=fixture();p['configuration']['bau_components']['diesel']=True;p['bau_components']['diesel']['fixed']=560;p['components']['diesel']['fixed']=560;p['settings']['capex_diesel']=None
        a=model.run(p,log=lambda _:None)['results'][0]['result']
        self.assertEqual(a['total_sizes']['diesel'],560);self.assertEqual(a['retained_sizes']['diesel'],560);self.assertEqual(a['new_sizes']['diesel'],0);self.assertEqual(a['boq']['assets']['diesel'],0)
        p['components']['diesel']['fixed']=600;p['settings']['capex_diesel']=500
        b=model.run(p,log=lambda _:None)['results'][0]['result'];self.assertEqual(b['total_sizes']['diesel'],600);self.assertEqual(b['new_sizes']['diesel'],40);self.assertEqual(b['boq']['assets']['diesel'],20000)
    def test_optimized_components_add_to_the_reference_and_c_rate_uses_total_bess(self):
        import existing_assets
        p=fixture();p['settings'].update(study='Optimize',power_mode='C-rate',c_rate=.5)
        p['configuration']['bau_components'].update(battery=True,diesel=True);p['bau_components']['battery']['fixed']=100;p['bau_components']['diesel']['fixed']=560
        p['components']['pv'].update(optimize=True,min=0,max=500);p['components']['battery'].update(optimize=True,min=0,max=500);p['components']['diesel'].update(optimize=False,fixed=560)
        z=dict(pv=325,battery=50,power=25,diesel=560,grid=1000);a=existing_assets.resolve(p,z)
        self.assertEqual(a['total'],dict(pv=390,battery=150,power=75,diesel=560,grid=1000));self.assertEqual(a['new']['diesel'],0);self.assertEqual(a['new']['power'],25)
    def test_excel_matches_mixed_optimized_additions_and_fixed_diesel(self):
        p=fixture();p['settings'].update(study='Optimize',search_method='Complete search',pv_size_step=5,capex_diesel=100)
        p['configuration']['bau_components']['diesel']=True;p['bau_components']['diesel']['fixed']=560;p['components']['diesel'].update(fixed=560,optimize=False)
        p['components']['pv'].update(optimize=True,min=0,max=5)
        for k in ['battery','power','grid']:p['components'][k]['optimize']=False
        result=model.run(p,log=lambda _:None);w=openpyxl.load_workbook(io.BytesIO(reports.export_workbook(ROOT/'public/Engreen_Master.xlsx',result)));calc=ExcelValues(w);entry=result['results'][0];mapping=json.loads(w['Methodology']['B40'].value)[0]
        for key in model.KEYS:
            for ref_key,result_key in [('total_size_refs','total_sizes'),('new_size_refs','new_sizes'),('retained_size_refs','retained_sizes')]:
                sheet,ref=mapping[ref_key][key].split('!');self.assertAlmostEqual(calc.value(sheet,ref),entry['result'][result_key][key])
        sheet,ref=mapping['absolute_npv'].split('!');self.assertAlmostEqual(calc.value(sheet.strip("'"),ref),entry['result']['financial']['npv'],places=7)
    def test_missing_retention_never_infers_project_pv_from_the_baseline(self):
        p=fixture();del p['settings']['retain_bau_sizes']
        a=model.run(p,log=lambda _:None)['results'][0]['result']
        self.assertEqual(a['existing_pv_kWp'],0);self.assertEqual(a['dispatch'][0]['pv'],35);self.assertEqual(p['bau_components']['pv']['fixed'],65)
    def test_retention_choice_applies_to_optimized_and_fixed_capacities(self):
        for study in ['Simulate','Optimize']:
            for enabled in [False,True]:
                p=fixture();p['settings'].update(study=study,retain_bau_sizes=enabled,search_method='Complete search',pv_size_step=5)
                for c in p['components'].values():c['optimize']=False
                p['components']['pv'].update(optimize=study=='Optimize',min=0,max=5)
                a=model.run(p,log=lambda _:None)['results'][0]['result']
                expected_existing=(65 if study=='Optimize' else min(65,a['sizes']['pv'])) if enabled else 0
                expected_total=a['sizes']['pv']+(65 if enabled and study=='Optimize' else 0)
                self.assertEqual(a['existing_pv_kWp'],expected_existing)
                self.assertEqual(a['total_pv_kWp'],expected_total)
                self.assertEqual(a['boq']['assets']['pv'],(expected_total-expected_existing)*p['settings']['capex_pv'])
    def test_retained_pv_adds_production_without_acquisition_or_grants(self):
        p=fixture();old=copy.deepcopy(p);a=model.run(p,log=lambda _:None)['results'][0];r=a['result']
        self.assertEqual(p,old);self.assertEqual(r['sizes']['pv'],70);self.assertEqual(r['new_sizes']['pv'],5);self.assertEqual(r['existing_pv_kWp'],65);self.assertEqual(r['total_pv_kWp'],70)
        self.assertEqual(r['dispatch'][0]['pv'],35);self.assertEqual(a['bau']['dispatch'][0]['pv'],0)
        self.assertEqual(r['boq']['assets']['pv'],500);self.assertEqual(a['bau']['financial']['gross_capex'],0)
        p['settings']['retain_bau_sizes']=False;b=model.run(p,log=lambda _:None)['results'][0]['result']
        self.assertEqual(b['dispatch'][0]['pv'],35);self.assertEqual(b['boq']['assets']['pv'],7000)
    def test_independent_existing_costs_ignore_new_prices_and_apply_in_both_systems(self):
        p=fixture();a=model.run(p,log=lambda _:None)['results'][0];y=a['bau']['financial']['years'][0]
        self.assertEqual(y['om'],2340);self.assertEqual(y['replacement'],6000);self.assertEqual(y['residual'],500)
        p['settings']['capex_pv']=99999;b=model.run(p,log=lambda _:None)['results'][0]
        self.assertEqual(a['bau']['financial'],b['bau']['financial'])
        p['settings']['retain_bau_sizes']=False;c=model.run(p,log=lambda _:None)['results'][0]
        self.assertAlmostEqual(b['result']['financial']['years'][0]['om']-c['result']['financial']['years'][0]['om'],2340)
    def test_bau_outage_availability_is_independent(self):
        p=fixture();p['settings'].update(existing_pv_blackout_bau=True,existing_pv_blackout_project=False)
        a=model.run(p,log=lambda _:None)['results'][0]
        self.assertEqual(a['bau']['dispatch'][0]['pv'],32.5);self.assertEqual(a['result']['dispatch'][0]['pv'],2.5)
    def test_native_excel_agrees_and_retains_explicit_costs_on_reimport(self):
        import project_io
        p=fixture();result=model.run(p,log=lambda _:None);w=openpyxl.load_workbook(io.BytesIO(reports.export_workbook(ROOT/'public/Engreen_Master.xlsx',result)))
        calc=ExcelValues(w);maps=json.loads(w['Methodology']['B40'].value)
        for entry,mapping in zip(result['results'],maps):
            sheet,ref=mapping['absolute_npv'].split('!');self.assertAlmostEqual(calc.value(sheet.strip("'"),ref),entry['result']['financial']['npv'],places=7)
        out=io.BytesIO();w.save(out);q=project_io.read_workbook(io.BytesIO(out.getvalue()))
        self.assertEqual(q['settings']['bau_om_pv'],2340);self.assertEqual(q['settings']['retain_bau_sizes'],True)

if __name__=='__main__':unittest.main()
