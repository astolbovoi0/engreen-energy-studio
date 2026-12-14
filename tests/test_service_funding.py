import copy,io,sys,unittest
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT/'public'))
import openpyxl,model,project_io,reports
from test_diesel_phases import fixture

def limited():
    p=fixture(hours=4);p['settings'].update(startup_hours=0,unserved_cost=1,limit_unserved=True,max_unserved_pct=0,limit_priority_unserved=True,priority_unserved_pct=0)
    p['components']['battery']['fixed']=0;p['components']['diesel']['fixed']=2
    return p

def result(p):return model.run(p,log=lambda _:None)['results'][0]['result']

class ServiceFundingTests(unittest.TestCase):
    def test_limits_are_independent_and_do_not_hide_unserved_energy(self):
        p=limited();old=result(p)
        self.assertGreater(old['total_service_violation'],0);self.assertGreater(old['priority_service_violation'],0)
        for total,priority in [(False,True),(True,False),(False,False)]:
            q=copy.deepcopy(p);q['settings'].update(limit_unserved=total,limit_priority_unserved=priority);r=result(q)
            self.assertEqual(r['unserved'],old['unserved']);self.assertEqual(r['financial']['years'][0]['unserved_cost'],old['financial']['years'][0]['unserved_cost'])
            self.assertEqual(r['total_service_violation']>0,total);self.assertEqual(r['priority_service_violation']>0,priority)
            self.assertEqual(r['feasible'],not total and not priority)
    def test_disabled_threshold_can_be_blank_and_is_retained(self):
        p=limited();p['settings'].update(limit_unserved=False,limit_priority_unserved=False,max_unserved_pct=None,priority_unserved_pct=None)
        self.assertTrue(result(p)['feasible']);self.assertIsNone(p['settings']['max_unserved_pct'])
        p['settings']['limit_unserved']=True
        with self.assertRaisesRegex(ValueError,'number is required'):result(p)
    def test_scenario_can_disable_limits_without_changing_reference(self):
        p=limited();p['scenarios'].append({**copy.deepcopy(p['scenarios'][0]),'name':'No maxima','changes':[{'target':'settings.limit_unserved','value':False},{'target':'settings.limit_priority_unserved','value':False}]})
        r=model.run(p,log=lambda _:None)['results'];self.assertFalse(r[0]['result']['feasible']);self.assertTrue(r[1]['result']['feasible'])
        self.assertTrue(p['settings']['limit_unserved'])
    def test_legacy_missing_flags_do_not_activate_limits_and_currency_is_required(self):
        p=limited();del p['settings']['limit_unserved'];del p['settings']['limit_priority_unserved'];self.assertTrue(result(p)['feasible'])
        p['settings']['base_currency']=''
        with self.assertRaisesRegex(ValueError,'currency code'):result(p)
    def test_component_grants_and_other_costs_have_separate_bases(self):
        p=fixture();p['configuration']['extra_costs']=True;p['settings'].update(grant_other=10,community_contribution=20)
        for k,grant in [('pv',30),('battery',40),('power',50),('diesel',60)]:p['components'][k]['grant']=grant
        p['boq_rates'].update({'15':1000,'21':100,'24':100,'25':20,'30':20,'28':100})
        r=result(p);b=r['boq'];expected=sum(b['assets'][k]*p['components'][k]['grant']/100 for k in model.KEYS)+(b['gross']-sum(b['assets'].values()))*.1
        self.assertAlmostEqual(b['grants'],expected);self.assertAlmostEqual(b['equity'],b['gross']-expected-20)
        self.assertEqual(r['financial']['gross_capex'],b['gross'])
    def test_distribution_grant_is_available_without_grid_import(self):
        p=fixture();p['configuration']['distribution']=True;p['settings']['main_line']=100;p['boq_rates']['53']=2;p['components']['grid']['grant']=50
        r=result(p);self.assertEqual(r['sizes']['grid'],0);self.assertEqual(r['boq']['assets']['grid'],200);self.assertEqual(r['boq']['grants'],100)
        p['configuration']['distribution']=False;self.assertEqual(result(p)['boq']['grants'],0)
    def test_excel_roundtrip_retains_switches_and_component_grants(self):
        p=limited();p['settings'].update(limit_unserved=False,limit_priority_unserved=False);p['components']['diesel']['grant']=30
        r=model.run(p,log=lambda _:None);raw=reports.export_workbook(ROOT/'public/Engreen_Master.xlsx',r);w=openpyxl.load_workbook(io.BytesIO(raw))
        q=project_io.read_workbook(io.BytesIO(raw));self.assertFalse(q['settings']['limit_unserved']);self.assertFalse(q['settings']['limit_priority_unserved']);self.assertEqual(q['components']['diesel']['grant'],30)
        check=next(row for row in w['Energy'].iter_rows(max_col=2) if row[0].value=='Service target check')[1].value
        self.assertIn(reports.refs()['limit_unserved'],check);self.assertIn(reports.refs()['limit_priority_unserved'],check);self.assertIn('No service maxima',check)
        self.assertIn('Components!G10',w['Business Plan']['D27'].value)

if __name__=='__main__':unittest.main()
