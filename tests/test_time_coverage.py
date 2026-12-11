"""Excel percentile semantics, effective constraints and BAU separation."""
import copy,io,sys,unittest
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'public'))
import model,existing_assets,reports,project_io,investment,json,openpyxl
from test_diesel_phases import fixture,ExcelValues

def project(step=1):
    p=fixture(hours=5,system='Grid connected',grid_mode='Always available',step=step,
        reserve_design_enforced=True,reserve_coverage_pct=80,startup_hours=1/6,rte=.9025,
        dod=.9,reserve=5,initial_soc_mode='Minimum plus reserve')
    p['components']['battery']['fixed']=100;p['settings']['c_rate']=.28
    p['components']['grid']['fixed']=200
    for row,power in zip(p['profiles'],[10,10,10,10,100]):row.update(load_kW=110,priority_load_kW=power)
    return p

class TimeCoverageTests(unittest.TestCase):
    def test_separate_distribution_losses_preserve_infrastructure_and_excel(self):
        p=project()
        p['configuration'].update(distribution_losses=True,distribution=False)
        p['settings'].update(distribution_loss=.04,load_margin=10)
        p['settings']['poles']=200
        p['boq_rates']['51']=50
        before=copy.deepcopy(p)
        run=model.run(p,log=lambda _:None)
        self.assertEqual(p,before)
        result=run['results'][0]['result']
        self.assertAlmostEqual(result['dispatch'][0]['bus_load'],110*1.1*1.04)
        self.assertAlmostEqual(result['reserve_status']['critical_peak_kW'],100*1.1*1.04)
        self.assertAlmostEqual(result['reserve_status']['critical_design_kW'],28*1.1*1.04)
        raw=reports.export_workbook(Path(__file__).resolve().parents[1]/'public/Engreen_Master.xlsx',run)
        q=project_io.read_workbook(io.BytesIO(raw))
        self.assertEqual(q['configuration'],p['configuration'])
        self.assertAlmostEqual(q['settings']['distribution_loss'],.04)
        repeated=model.run(q,log=lambda _:None)['results'][0]['result']
        for key,value in result['reserve_status'].items():
            if isinstance(value,float):self.assertAlmostEqual(repeated['reserve_status'][key],value,places=10)
            else:self.assertEqual(repeated['reserve_status'][key],value)
        p['configuration']['distribution_losses']=False
        without=model.run(p,log=lambda _:None)['results'][0]['result']
        self.assertEqual(without['boq']['gross'],result['boq']['gross'])
        self.assertAlmostEqual(without['dispatch'][0]['bus_load'],110*1.1)

    def test_interpolated_percentile_not_fraction_of_peak_and_same_power_at_all_steps(self):
        for step in [1,.5,.25]:
            p=project(step);grouped,_=model.validate(p);r=model.reserve_requirements(p,grouped)
            self.assertAlmostEqual(r['critical_design_kW'],28)
            self.assertEqual(r['critical_peak_kW'],100)
            self.assertNotEqual(r['critical_design_kW'],.8*r['critical_peak_kW'])
            self.assertAlmostEqual(r['minimum_stored_reserve_kWh'],28/6/.95)
            self.assertEqual(r['observed_time_coverage_pct'],80)
            self.assertEqual(r['covered_hours'],4*step)
            self.assertEqual(r['profile_hours'],5*step)

    def test_constraint_uses_selected_percentile_without_rewriting_reserve_or_dispatch(self):
        p=project();original=copy.deepcopy(p);a=model.run(p,log=lambda _:None)['results'][0]['result']
        self.assertTrue(a['feasible']);self.assertEqual(p,original)
        p['settings']['reserve_coverage_pct']=100
        b=model.run(p,log=lambda _:None)['results'][0]['result']
        self.assertFalse(b['feasible']);self.assertEqual(a['dispatch'],b['dispatch'])
        self.assertAlmostEqual(b['constraint_violations']['battery_power_shortfall_kW'],72)
        self.assertEqual(p['settings']['reserve'],5)
        del p['settings']['reserve_coverage_pct']
        legacy=model.run(p,log=lambda _:None)['results'][0]['result']
        self.assertEqual(legacy,b)

    def test_lower_percentile_does_not_relax_critical_energy_service_limit(self):
        p=project();p['settings'].update(grid_mode='Profile',limit_priority_unserved=True,priority_unserved_pct=0)
        outcome=model.run(p,log=lambda _:None)['results'][0]['result']
        self.assertFalse(outcome['feasible']);self.assertGreater(outcome['priority_service_violation'],0)

    def test_bounds_and_empty_invalid_values_are_rejected(self):
        for value in [-1,101,None,'',True,float('nan')]:
            p=project();p['settings']['reserve_coverage_pct']=value
            with self.assertRaisesRegex(ValueError,'time coverage'):model.validate(p)
        p=project();grouped,_=model.validate(p)
        for value,expected in [(0,10),(100,100)]:
            p['settings']['reserve_coverage_pct']=value
            self.assertEqual(model.reserve_requirements(p,grouped)['critical_design_kW'],expected)
        p['settings']['reserve_coverage_pct']=80;p['years'].append(dict(p['years'][0]))
        self.assertAlmostEqual(model.reserve_requirements(p,grouped)['critical_design_kW'],28)

    def test_bau_independent_power_does_not_change_project_c_rate_and_roundtrips(self):
        p=project();p['settings'].update(use_bau=True,power_mode='C-rate',c_rate=.5,bau_power_mode='Independent')
        p['configuration']['bau_components'].update(battery=True,diesel=True)
        p['bau_components']['battery']['fixed']=40;p['bau_components']['power']['fixed']=7
        saved=copy.deepcopy(p['components']);entry=model.run(p,log=lambda _:None)['results'][0]
        self.assertEqual(entry['bau']['sizes']['power'],7);self.assertEqual(entry['result']['sizes']['power'],50)
        self.assertEqual(p['components'],saved)
        p['settings'].update(bau_power_mode='C-rate',bau_c_rate=.2)
        run=model.run(p,log=lambda _:None);self.assertEqual(run['results'][0]['bau']['sizes']['power'],8)
        data=reports.export_workbook(str(Path(__file__).resolve().parents[1]/'public/Engreen_Master.xlsx'),run)
        q=project_io.read_workbook(io.BytesIO(data));self.assertEqual(q['settings']['reserve_coverage_pct'],80)
        self.assertEqual(q['settings']['bau_power_mode'],'C-rate');self.assertEqual(q['settings']['bau_c_rate'],.2)
        self.assertEqual(q['bau_components']['power']['fixed'],7)
        self.assertEqual({k:v for k,v in q['components'].items() if k!='power'},{k:v for k,v in saved.items() if k!='power'})
        self.assertEqual(q['components']['power']['fixed'],50);self.assertFalse(q['components']['power']['optimize'])
        model.validate(q)
        q['settings'].pop('bau_power_mode');q['settings'].pop('bau_c_rate')
        self.assertEqual(existing_assets.reference(q)['power'],20)

    def test_retained_pcs_uses_the_bau_power_without_double_counting_and_excel_agrees(self):
        p=project();p['settings'].update(use_bau=True,retain_bau_sizes=True,power_mode='C-rate',c_rate=.5,bau_power_mode='Independent')
        p['configuration']['bau_components']['battery']=True
        p['bau_components']['battery']['fixed']=40;p['bau_components']['power']['fixed']=7
        run=model.run(p,log=lambda _:None);entry=run['results'][0]
        self.assertEqual(entry['result']['total_sizes']['power'],50)
        self.assertEqual(entry['result']['retained_sizes']['power'],7)
        self.assertEqual(entry['result']['new_sizes']['power'],43)
        w=openpyxl.load_workbook(io.BytesIO(reports.export_workbook(Path(__file__).resolve().parents[1]/'public/Engreen_Master.xlsx',run)))
        calc=ExcelValues(w);mapping=json.loads(w['Methodology']['B40'].value)[0]
        for ref_key,result_key in [('total_size_refs','total_sizes'),('new_size_refs','new_sizes'),('retained_size_refs','retained_sizes')]:
            sheet,ref=mapping[ref_key]['power'].split('!');self.assertAlmostEqual(calc.value(sheet,ref),entry['result'][result_key]['power'])
        p['settings']['study']='Optimize';p['components']['battery'].update(optimize=True,min=0,max=0)
        self.assertEqual(existing_assets.cost_capacity(p,'power',0),13)
        p['settings'].update(bau_power_mode='C-rate',bau_c_rate=None)
        with self.assertRaisesRegex(ValueError,'BAU battery C-rate'):model.validate(p)

if __name__=='__main__':unittest.main()
