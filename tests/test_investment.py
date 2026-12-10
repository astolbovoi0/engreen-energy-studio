import copy,io,json,sys,unittest
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT/'public'))
import openpyxl,investment,model,project_io,reports
from test_diesel_phases import fixture,ExcelValues

def preliminary():
    p=fixture();p['settings'].update(investment_mode='Preliminary component costs',capex_pv=100,capex_battery=20,capex_power=30,capex_diesel=40,capex_grid=None,capex_other=50,grant_other=5,community_contribution=10,limit_unserved=False,limit_priority_unserved=False,diesel_pf=None,shipping_capacity=None)
    for k,v in [('pv',10),('battery',20),('power',0),('diesel',25)]:p['components'][k]['grant']=v
    p['boq_rates']={k:None for k in p['boq_rates']}
    return p

class InvestmentTests(unittest.TestCase):
    def test_preliminary_has_real_financials_without_boq_prices(self):
        p=preliminary();original=copy.deepcopy(p);r=model.run(p,log=lambda _:None)['results'][0]['result']
        self.assertEqual(p,original);self.assertEqual(r['boq']['gross'],2550);self.assertEqual(r['boq']['grants'],382.5);self.assertEqual(r['boq']['equity'],2157.5)
        self.assertIsInstance(r['financial']['npv'],float);self.assertIsNone(r['financial']['lcoe_gross']) # fixture produces no PV
        self.assertEqual(r['boq']['method'],'Preliminary component costs');self.assertEqual(r['boq']['quantities'],{})
    def test_missing_cost_rejected_but_explicit_zero_allowed(self):
        p=preliminary();p['settings']['capex_pv']=None
        with self.assertRaisesRegex(ValueError,'Installed PV cost'):model.run(p,log=lambda _:None)
        p['settings']['capex_pv']=0;model.run(p,log=lambda _:None)
    def test_unused_detailed_data_neither_blocks_nor_enters_the_estimate(self):
        p=preliminary();p['configuration']['extra_costs']=True;p['settings'].update(vat=None,logistics=None,epc=None,container_units=None)
        p['boq_rates']['21']='unused stale quote';r=model.run(p,log=lambda _:None)['results'][0]['result'];self.assertEqual(r['boq']['gross'],2550)
        self.assertEqual(p['boq_rates']['21'],'unused stale quote')
    def test_equivalent_detailed_estimate_produces_same_npv_lcoe_and_dispatch(self):
        p=preliminary();a=model.run(p,log=lambda _:None)['results'][0]['result'];q=copy.deepcopy(p)
        q['settings'].update(investment_mode='Detailed BoQ',diesel_pf=.8,shipping_capacity=200,pv_spares=0,logistics=0,duties=0,vat=0,epc=0);q['configuration']['extra_costs']=True
        q['boq_rates']={k:0 for k in q['boq_rates']};q['boq_rates'].update({'15':50,'21':100,'25':20,'30':30,'28':32})
        b=model.run(q,log=lambda _:None)['results'][0]['result']
        self.assertEqual(a['dispatch'],b['dispatch']);self.assertEqual(a['boq']['assets'],b['boq']['assets']);self.assertAlmostEqual(a['financial']['npv'],b['financial']['npv']);self.assertAlmostEqual(a['financial']['lcoe_net'],b['financial']['lcoe_net'])
    def test_cost_scenario_and_budgets_use_preliminary_assets(self):
        p=preliminary();p['scenarios'][0].update(budget_mode='Shared',total_budget=2500)
        p['scenarios'].append({**copy.deepcopy(p['scenarios'][0]),'name':'PV quote 2','total_budget':4000,'changes':[{'target':'settings.capex_pv','value':200}]})
        r=model.run(p,log=lambda _:None)['results'];self.assertFalse(r[0]['result']['within_budget']);self.assertTrue(r[1]['result']['within_budget']);self.assertEqual(r[1]['result']['boq']['gross'],3550)
    def test_unused_boq_scenario_values_are_retained_and_do_not_affect_preliminary_npv(self):
        p=preliminary();a=model.run(p,log=lambda _:None)['results'][0]['result'];p['scenarios'][0]['changes']=[{'target':'boq_rates.21','value':None},{'target':'settings.vat','value':None}]
        b=model.run(p,log=lambda _:None)['results'][0]['result'];self.assertEqual(a['financial'],b['financial']);self.assertEqual(len(p['scenarios'][0]['changes']),2)
    def test_optimizer_uses_preliminary_costs_for_candidate_budgets(self):
        from test_scenario_constraints import priority_project
        p=priority_project();p['settings'].update(investment_mode='Preliminary component costs',capex_pv=100,capex_diesel=400,capex_other=0)
        p['boq_rates']={k:None for k in p['boq_rates']};r=model.run(p,log=lambda _:None)['results'][0]['result']
        self.assertTrue(r['feasible']);self.assertLessEqual(r['boq']['gross'],1000+1e-8);self.assertAlmostEqual(r['sizes']['diesel'],2)
    def test_selected_size_and_ga_require_active_prices(self):
        p=preliminary();p['components']['pv']['fixed']=0;p['settings']['capex_pv']=None
        r=model.run(p,log=lambda _:None);z=r['results'][0]['result']['sizes'];z['pv']=5
        with self.assertRaisesRegex(ValueError,'Installed PV cost'):model.run(p,{'Base':z},log=lambda _:None)
        p['settings'].update(study='Optimize',population=4,generations=1,elite=1,tournament=2);p['components']['pv'].update(optimize=True,min=0,max=10)
        with self.assertRaisesRegex(ValueError,'Installed PV cost'):model.run(p,log=lambda _:None)
    def test_detailed_mode_still_requires_item_prices_and_mode_is_project_wide(self):
        p=preliminary();p['settings'].update(investment_mode='Detailed BoQ',diesel_pf=.8,shipping_capacity=200)
        with self.assertRaisesRegex(ValueError,'BoQ unit rate'):model.run(p,log=lambda _:None)
        p=preliminary();p['scenarios'][0]['changes']=[{'target':'settings.investment_mode','value':'Detailed BoQ'}]
        with self.assertRaisesRegex(ValueError,'unsupported scenario variable'):model.run(p,log=lambda _:None)
    def test_export_omits_boq_and_native_financial_kpi_recalculate(self):
        p=preliminary();p['profiles'][0]['pv_capacity_factor']=.8;p['boq_rates']['21']=1234 # retained detail for a later study
        result=model.run(p,log=lambda _:None);raw=reports.export_workbook(ROOT/'public/Engreen_Master.xlsx',result);w=openpyxl.load_workbook(io.BytesIO(raw))
        self.assertNotIn('BoQ',w.sheetnames);self.assertIn('Investment',w.sheetnames);self.assertEqual(w['BoQ rates'].sheet_state,'hidden')
        calc=ExcelValues(w);r=result['results'][0]['result']
        for cell,key in [('H6','npv'),('H24','lcoe_gross')]:self.assertAlmostEqual(calc.value('Business Plan',cell),r['financial'][key],places=7,msg=key)
        self.assertIsNone(w['Business Plan']['H25'].value)
        self.assertAlmostEqual(calc.value('Investment','E12'),r['boq']['gross']);self.assertAlmostEqual(calc.value('Investment','E15'),r['boq']['equity'])
        restored=project_io.read_workbook(io.BytesIO(raw));self.assertEqual(restored['settings']['investment_mode'],'Preliminary component costs');self.assertEqual(restored['boq_rates']['21'],1234)
        # Native selected capacities and unit-cost inputs both remain editable.
        price=reports.refs()['capex_pv'];sheet,address=price.split('!');w[sheet.strip("'")][address]=200
        size_row=json.loads(w['Methodology']['B40'].value)[0]['size_row'];w['Energy'].cell(size_row,3,7)
        p['settings']['capex_pv']=200;p['components']['pv']['fixed']=7;expected=model.run(p,log=lambda _:None)['results'][0]['result']
        calc=ExcelValues(w)
        for cell,key in [('H6','npv'),('H24','lcoe_gross')]:self.assertAlmostEqual(calc.value('Business Plan',cell),expected['financial'][key],places=7,msg=key)
    def test_preliminary_scenarios_and_bau_export_with_their_own_inputs(self):
        p=preliminary();p['settings']['use_bau']=True;p['configuration']['bau_components']['diesel']=True;p['bau_components']['diesel']['fixed']=15
        p['scenarios'].append({**copy.deepcopy(p['scenarios'][0]),'name':'Quote two','changes':[{'target':'settings.capex_diesel','value':50}]})
        r=model.run(p,log=lambda _:None);raw=reports.export_workbook(ROOT/'public/Engreen_Master.xlsx',r);w=openpyxl.load_workbook(io.BytesIO(raw));maps=json.loads(w['Methodology']['B40'].value);calc=ExcelValues(w)
        for case,mapping in zip(r['results'],maps):
            sheet,cell=mapping['absolute_npv'].split('!');self.assertAlmostEqual(calc.value(sheet.strip("'"),cell),case['result']['financial']['npv'],places=7)
        self.assertNotIn('BoQ',w.sheetnames)

if __name__=='__main__':unittest.main()
