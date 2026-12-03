"""Currency-boundary regressions: source prices, budgets, BAU and native Excel."""
import copy,io,json,sys,unittest
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT/'public'))
import model,currency_inputs,reports,project_io,openpyxl
from test_bau_objective import reference_project
from test_diesel_phases import ExcelValues

def project():
    p=reference_project(capex_pv=100,bau_capex=50)
    p['settings'].update(base_currency='USD',display_currency='GBP',fx_rate=.8,fx_date='2026-12-01',fx_source='Fixed test assumption',buy_price=2,unserved_cost=70)
    p['configuration']['capacity_revenue']=True
    for year in p['years']:year['capacity_revenue']=5000
    p['scenarios'][0].update(budget_mode='Shared',total_budget=450)
    p['currency_inputs']={'groups':{'pv':'EUR','grid_purchase':'ZAR','revenue':'ZAR','existing_assets':'EUR','unserved':'ZAR','budget':'EUR'},'rates':{
        'EUR':{'rate':2,'base':'USD','date':'2026-12-01','source':'Fixed test assumption'},
        'ZAR':{'rate':.1,'base':'USD','date':'2026-12-01','source':'Fixed test assumption'}}}
    return p

def manually_converted(p):
    q=copy.deepcopy(p);q.pop('currency_inputs')
    q['settings']['capex_pv']*=2;q['bau_initial_capex']*=2
    q['settings']['buy_price']*=.1;q['settings']['unserved_cost']*=.1;q['settings']['sell_price']*=.1
    for year in q['years']:
        for key in ['hh_tariff','business_tariff','anchor_tariff','hh_fee','business_fee','anchor_fee','capacity_revenue']:year[key]*=.1
    for case in q['scenarios']:
        for key in ['total_budget','pv_budget','bess_budget']:case[key]*=2
        for change in case.get('changes',[]):
            if change['target']=='settings.capex_pv':change['value']*=2
            if change['target'].endswith('.capacity_revenue'):change['value']*=.1
    return q

class CurrencyInputsTests(unittest.TestCase):
    def test_mixed_input_prices_match_independent_manual_conversion_and_preserve_sources(self):
        p=project();before=copy.deepcopy(p)
        actual=model.run(p,log=lambda _:None);expected=model.run(manually_converted(p),log=lambda _:None)
        self.assertEqual(p,before)
        a=actual['results'][0];b=expected['results'][0]
        for key in ['result','bau']:self.assertEqual(a[key],b[key])
        self.assertEqual(a['case']['total_budget'],900)
        self.assertTrue(a['result']['within_budget'])
        self.assertEqual(a['inputs']['settings']['capex_pv'],200)
        self.assertEqual(a['inputs']['currency_inputs']['groups'],{})
        self.assertEqual(actual['project']['settings']['capex_pv'],100)
        self.assertEqual(actual['project']['currency_inputs']['groups']['pv'],'EUR')

    def test_scenario_overrides_are_entered_in_their_source_currency(self):
        p=project();second=copy.deepcopy(p['scenarios'][0]);second.update(name='Higher quote',changes=[{'target':'settings.capex_pv','value':150},{'target':'years.2.capacity_revenue','value':9000}]);p['scenarios'].append(second)
        actual=model.run(p,log=lambda _:None);expected=model.run(manually_converted(p),log=lambda _:None)
        for a,b in zip(actual['results'],expected['results']):
            self.assertEqual(a['result'],b['result']);self.assertEqual(a['bau'],b['bau'])
        self.assertEqual(actual['results'][1]['inputs']['settings']['capex_pv'],300)
        self.assertEqual(actual['results'][1]['inputs']['years'][1]['capacity_revenue'],900)

    def test_missing_stale_or_invalid_rates_cannot_be_used(self):
        for mutate,match in [
            (lambda p:p['currency_inputs']['rates'].pop('EUR'),'enter how many'),
            (lambda p:p['currency_inputs']['rates']['EUR'].update(base='GBP'),'different calculation currency'),
            (lambda p:p['currency_inputs']['rates']['EUR'].update(rate=0),'enter how many'),
            (lambda p:p['currency_inputs']['rates']['EUR'].update(source=''),'source'),
            (lambda p:p['currency_inputs']['rates']['EUR'].update(date=''),'date'),
        ]:
            p=project();mutate(p)
            with self.subTest(match=match),self.assertRaisesRegex(ValueError,match):model.run(p,log=lambda _:None)

    def test_normalized_inputs_can_be_validated_resized_and_reused_without_double_fx(self):
        p=project();first=model.run(p,log=lambda _:None);run=first['results'][0]
        normalized={**copy.deepcopy(run['inputs']),'profiles':copy.deepcopy(p['profiles']),'scenarios':[{**run['case'],'changes':[]}]}
        # Source profile has no imported prices in this constant-price fixture.
        again=model.run(normalized,log=lambda _:None)['results'][0]
        self.assertEqual(again['result'],run['result']);self.assertEqual(again['bau'],run['bau'])
        overrides={run['name']:{**run['result']['sizes'],'pv':5}}
        resized=model.run(first['project'],overrides,log=lambda _:None)['results'][0]
        expected=model.run(manually_converted(p),overrides,log=lambda _:None)['results'][0]
        self.assertEqual(resized['result'],expected['result'])
        normalized['components']['pv']['fixed']=5
        promoted=model.run(normalized,log=lambda _:None)['results'][0]
        self.assertEqual(promoted['result'],resized['result'])

    def test_reporting_conversion_changes_money_only_including_bau_and_budget(self):
        original=model.run(project(),log=lambda _:None);before=copy.deepcopy(original)
        reported=currency_inputs.report_result(original);a=original['results'][0];b=reported['results'][0]
        self.assertEqual(original,before);self.assertEqual(reported['project']['settings']['base_currency'],'GBP')
        for key in ['result','bau']:
            self.assertAlmostEqual(b[key]['financial']['npv'],a[key]['financial']['npv']*.8)
            self.assertEqual(b[key]['annual'][0]['load'],a[key]['annual'][0]['load'])
            self.assertEqual(b[key]['sizes'],a[key]['sizes'])
        self.assertEqual(a['result']['irr'],b['result']['irr'])
        self.assertEqual(a['result']['financial']['years'][0]['factor'],b['result']['financial']['years'][0]['factor'])
        self.assertAlmostEqual(b['case']['total_budget'],a['case']['total_budget']*.8)
        self.assertAlmostEqual(b['result']['dispatch'][0]['grid_price'],a['result']['dispatch'][0]['grid_price']*.8)

    def test_excel_output_formulas_reconcile_in_reporting_currency_and_reimport(self):
        result=model.run(project(),log=lambda _:None);raw=reports.export_workbook(ROOT/'public/Engreen_Master.xlsx',result)
        book=openpyxl.load_workbook(io.BytesIO(raw));self.assertIn('Currency assumptions',book.sheetnames)
        calc=ExcelValues(book);mapping=json.loads(book['Methodology']['B40'].value)[0]
        for key,expected in [('absolute_npv',result['results'][0]['result']['financial']['npv']),('bau_absolute_npv',result['results'][0]['bau']['financial']['npv'])]:
            sheet,address=mapping[key].split('!');self.assertAlmostEqual(calc.value(sheet.strip("'"),address),expected*.8,places=7)
        restored=project_io.read_workbook(io.BytesIO(raw));restored['settings']['inputs_reviewed']=True
        self.assertEqual(restored['settings']['base_currency'],'GBP');self.assertEqual(restored['settings']['fx_rate'],1)
        rerun=model.run(restored,log=lambda _:None)['results'][0]
        self.assertAlmostEqual(rerun['result']['npv'],result['results'][0]['result']['npv']*.8)
        self.assertAlmostEqual(rerun['result']['boq']['gross'],result['results'][0]['result']['boq']['gross']*.8)
        self.assertAlmostEqual(rerun['result']['irr'],result['results'][0]['result']['irr'])

    def test_all_monetary_input_groups_cover_schema_currency_fields(self):
        schema=json.loads((ROOT/'public/schema.json').read_text())
        for rows in schema['groups'].values():
            for key,_,label,unit,*_ in rows:
                if 'currency' in unit:self.assertIsNotNone(currency_inputs.group_for('settings.'+key),label)
        for item in schema['boq_items']:self.assertIsNotNone(currency_inputs.group_for('boq_rates.'+str(item['row'])))

    def test_reporting_preserves_original_pattern_tariff_units_when_restored(self):
        p=project();p['settings']['prices']='Profile'
        for row in p['profiles']:row.update(grid_price=2,export_price=1)
        repeated=project_io.repeat_profile(p,'Base','Custom days',days=2,columns='All columns',annualize=True)['project'];repeated['settings']['inputs_reviewed']=True
        result=model.run(repeated,log=lambda _:None)
        self.assertAlmostEqual(result['results'][0]['inputs']['profile_patterns'][0]['rows'][0]['grid_price'],.2)
        reported=currency_inputs.report_result(result)
        self.assertAlmostEqual(reported['project']['profiles'][0]['grid_price'],.16)
        self.assertAlmostEqual(reported['project']['profile_patterns'][0]['rows'][0]['grid_price'],.16)
        restored=project_io.restore_pattern(reported['project'],'Base');restored['settings']['inputs_reviewed']=True
        rerun=model.run(restored,log=lambda _:None)['results'][0]
        self.assertAlmostEqual(rerun['result']['annual'][0]['grid_cost'],result['results'][0]['result']['annual'][0]['grid_cost']*.8)

if __name__=='__main__':unittest.main()
