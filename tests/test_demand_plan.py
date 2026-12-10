"""Annual demand allocation, independent retail prices and synthetic BusPlan input."""
import copy
import io
from pathlib import Path
import sys
import unittest

sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'public'))
import openpyxl
import currency_inputs
import demand
import model
import reports
from test_relevant_inputs import project


def study():
    p=project()
    p['configuration'].update(demand_categories=True,capacity_revenue=True)
    p['settings'].update(use_bau=True,life=6,growth_enabled=True,
                         revenue_mode='Retail and export',buy_price=.1)
    p['bau_components']['grid']['fixed']=5
    p['years']=[{**p['years'][0],'year':i,'revenue_multiplier':multiplier,
                 'om_factor':1.2**(i-1),'capacity_revenue':11}
                for i,multiplier in enumerate([1,1.2,0,2,1.5,1.8],1)]
    p['demand_plan']=dict(basis='kWh',categories=[
        dict(name='A',opening_users=3,users=[5,10,8,13,20],energy=[40,60,70,90,100],
             tariff=[.2,.2,.2,.2,.2,.3],fee=[5]),
        dict(name='B',opening_users=0,users=[2,2,3,4,5],energy=[60,40,30,30,30],
             tariff=[.4],fee=[6])])
    return p


def solve(p):
    return model.run(p,log=lambda line:None)


def workbook():
    """Minimal synthetic, recalculated output with two active categories."""
    book=openpyxl.Workbook()
    ws=book.active
    ws.title='Output for BusPlan'
    for column in range(8,13):
        i=column-7
        ws.cell(41,column,2028+i)
        ws.cell(42,column,i)
        # One explicitly empty category and the remaining rows left blank.
        for r in range(44,47):
            named={44:'A',45:'B'}.get(r)
            if named:
                ws.cell(r,3,named)
                ws.cell(r+28,3,named)
            ws.cell(r,column,{44:100*i,45:200}.get(r,0))
            ws.cell(r+28,column,{44:i,45:2}.get(r,0))
        ws.cell(70,column,100*i+200)
        ws.cell(98,column,i+2)
    ws['U33']=9
    return book


def serialized(book):
    out=io.BytesIO()
    book.save(out)
    out.seek(0)
    return out


class DemandPlan(unittest.TestCase):
    def test_new_users_and_retail_apply_to_actual_served_energy_in_project_and_bau(self):
        p=study()
        original=copy.deepcopy(p)
        entry=solve(p)['results'][0]
        self.assertEqual(p,original)
        weighted=[.32, .28, .26, .25, (.2*100+.4*30)/130, (.3*100+.4*30)/130]
        prices=[x*y for x,y in zip(weighted,[1,1.2,0,2,1.5,1.8])]
        for key,annual_kwh in [('result',87600),('bau',43800)]:
            years=entry[key]['financial']['years']
            self.assertEqual([y['categories'][0]['new_users'] for y in years],[2,5,0,5,7,0])
            self.assertEqual([y['connection_fees'] for y in years],[22,25,6,31,41,0])
            for row,price in zip(years,prices):
                self.assertAlmostEqual(sum(c['served'] for c in row['categories']),annual_kwh)
                self.assertAlmostEqual(row['retail'],annual_kwh*price)
                self.assertAlmostEqual(row['revenue'],annual_kwh*price+row['connection_fees']+11)
                self.assertAlmostEqual(row['grid_cost'],annual_kwh*.1)
            self.assertEqual(years[-1]['categories'][0]['users'],20)
            self.assertEqual(years[-1]['categories'][0]['effective_tariff'],.3*1.8)
        # Equal connections and capacity revenues cancel in the BAU comparison.
        expected=sum((87600-43800)*(price-.1)/1.05**i for i,price in enumerate(prices,1))
        self.assertAlmostEqual(entry['result']['npv'],expected)

    def test_annual_kwh_only_allocates_dispatch_and_percent_basis_is_equivalent(self):
        p=study()
        reference=solve(p)['results'][0]
        p['demand_plan']['basis']='Percent'
        a,b=p['demand_plan']['categories']
        totals=[x+y for x,y in zip(a['energy'],b['energy'])]
        for category in [a,b]:
            category['energy']=[value/total*100 for value,total in zip(category['energy'],totals)]
        changed=solve(p)['results'][0]
        for key in ['result','bau']:
            self.assertEqual(changed[key]['dispatch'],reference[key]['dispatch'])
            self.assertAlmostEqual(changed[key]['financial']['npv'],reference[key]['financial']['npv'])

    def test_scenario_overrides_prices_independently_of_grid_and_calendar_name(self):
        p=study()
        p['settings'].update(grid_mode='Random',outage_period='daily',outage_seed=145)
        p['scenarios'][0].update(name='Price case',outage_hours=4,changes=[
            dict(target='years.6.revenue_multiplier',value=.75),
            dict(target='years.*.revenue_multiplier',value=1.1)])
        initial=solve(p)['results'][0]
        self.assertEqual([r['revenue_multiplier'] for r in initial['result']['financial']['years']],[1.1]*5+[.75])
        promoted={**initial['inputs'],'profiles':p['profiles'],
                  'scenarios':[{**initial['case'],'name':'Base','changes':[]}]}
        p2=solve(promoted)['results'][0]
        for key in ['result','bau']:
            self.assertEqual(initial[key]['dispatch'],p2[key]['dispatch'])
            self.assertEqual(initial[key]['financial'],p2[key]['financial'])

    def test_fx_on_fees_and_tariffs_exactly_once_and_no_conversion_on_users(self):
        p=study()
        p['settings'].update(base_currency='USD',display_currency='EUR',fx_rate=.8,
                             fx_date='2026-12-01',fx_source='Test')
        p['currency_inputs']=dict(groups={'revenue':'ZAR'},
            rates={'ZAR':dict(rate=.1,base='USD',date='2026-12-01',source='Test')})
        raw=solve(p)
        report=currency_inputs.report_result(raw)
        self.assertEqual(p['demand_plan'],raw['project']['demand_plan'])
        for output,rate in [(raw,.1),(report,.08)]:
            entry=output['results'][0]
            for key,annual_kwh in [('result',87600),('bau',43800)]:
                row=entry[key]['financial']['years'][0]
                self.assertAlmostEqual(row['connection_fees'],22*rate)
                self.assertAlmostEqual(row['retail'],annual_kwh*.32*rate)
                self.assertAlmostEqual(row['categories'][0]['effective_tariff'],.2*rate)
                self.assertEqual(row['categories'][0]['users'],5)
                self.assertEqual(row['categories'][0]['served'],annual_kwh*.4)
            self.assertAlmostEqual(entry['inputs']['demand_plan']['categories'][0]['fee'][0],5*rate)
        repeated=solve(report['project'])['results'][0]
        self.assertAlmostEqual(report['results'][0]['result']['npv'],repeated['result']['npv'])

    def test_legacy_category_counts_repeat_without_freezing_tariffs(self):
        p=study()
        del p['demand_plan']
        for i,row in enumerate(p['years'],1):
            row.update(households=i,hh_share=100,hh_fee=2,hh_tariff=.1*i)
        annual=solve(p)['results'][0]['result']['financial']['years']
        self.assertEqual([r['categories'][0]['users'] for r in annual],[1,2,3,4,5,5])
        self.assertEqual(annual[-1]['connection_fees'],0)
        self.assertAlmostEqual(annual[-1]['retail'],87600*.6*1.8)

    def test_invalid_categories_multipliers_and_stale_scenario_overrides(self):
        for field,bad in [('name','b'),('name','=1+1'),('opening_users',-.5),
                          ('users',[1.5]),('users',[0]),('users',[1]*6),
                          ('tariff',[None]),('fee',[-1]),('energy',[float('nan')])]:
            p=study()
            p['demand_plan']['categories'][0][field]=bad
            with self.subTest(field=field,bad=bad),self.assertRaises(ValueError):
                solve(p)
        for value in [-.1,None,True,float('inf')]:
            p=study()
            p['years'][0]['revenue_multiplier']=value
            with self.assertRaises(ValueError):solve(p)
        for target,value in [('years.6.profile','Base'),('years.1.hh_tariff',.2)]:
            p=study()
            p['scenarios'][0]['changes']=[dict(target=target,value=value)]
            with self.assertRaises(ValueError):solve(p)
        p=study()
        p['demand_plan']['basis']='Percent'
        with self.assertRaisesRegex(ValueError,'100%'):solve(p)

    def test_operating_life_and_demand_input_sheet_round_trip(self):
        p=study()
        p['settings'].update(operation_year=2029,pv_degradation_pct=.5,service_enabled=True,
                             service_min=95,service_period='Weekly',service_unit='Percent')
        book=openpyxl.Workbook()
        book.active.title='Years'
        refs=demand.write_study(book,p,reports.header)
        self.assertEqual(refs[-1]['revenue_multiplier'],'Years!X12')
        self.assertEqual(book['Demand']['C20'].value,'=C17')
        self.assertEqual(book['Demand']['D20'].value,'=D17')
        saved=openpyxl.load_workbook(serialized(book))
        imported=dict(settings={},years=[dict(year=i) for i in range(1,7)])
        demand.read_study(saved,imported)
        self.assertEqual(p['demand_plan'],imported['demand_plan'])
        self.assertEqual([r.get('revenue_multiplier',1) for r in imported['years']],
                         [r['revenue_multiplier'] for r in p['years']])
        for k,v in imported['settings'].items():self.assertEqual(v,p['settings'][k])

    def test_import_checks_annual_values_sizing_difference_and_linear_interpolation(self):
        out=demand.preview(serialized(workbook()))
        self.assertEqual(out['calendar'],list(range(2029,2034)))
        self.assertEqual(out['counts'],[3,4,5,6,7])
        self.assertEqual(out['energy'],[300,400,500,600,700])
        self.assertEqual([row['name'] for row in out['plan']['categories']],['A','B'])
        self.assertEqual(out['plan']['categories'][0]['tariff'],[None])
        self.assertTrue(any('U33' in text for text in out['warnings']))
        self.assertTrue(any('straight line' in text for text in out['warnings']))
        p=study()
        p['demand_plan']=out['plan']
        with self.assertRaisesRegex(ValueError,'tariff'):solve(p)
        p['settings']['revenue_mode']='Export only'
        result=solve(p)['results'][0]['result']
        self.assertEqual(result['financial']['years'][0]['retail'],0)
        self.assertAlmostEqual(result['financial']['years'][0]['categories'][0]['share'],100/3)

    def test_import_rejects_bad_totals_headers_and_missing_cached_values(self):
        for field,value in [('I42',4),('L41',2036),('H70',35),('L98',10),
                            ('I72',.5),('C72','Wrong row'),('I44','=1+1')]:
            book=workbook()
            book.active[field]=value
            with self.subTest(field=field),self.assertRaises(ValueError):
                demand.preview(serialized(book))


if __name__=='__main__':unittest.main()
