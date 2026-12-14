"""Independent evaluation of the formulas shipped by the Excel cash-flow export."""
import base64
import io
import json
import re
import sys
import unittest
from pathlib import Path

import openpyxl
from openpyxl.utils import get_column_letter as col

PUBLIC=Path(__file__).resolve().parents[1]/'public'
sys.path.insert(0,str(PUBLIC))
import bridge
import cash_flow_report
import irr
import model
import reports
from test_bau_objective import reference_project
from test_diesel_phases import ExcelValues
from test_existing_assets import fixture as retained_assets
from test_relevant_inputs import project


def mini_grid(years=6):
    p=reference_project()
    p['settings'].update(life=years,operation_year=2026,growth_enabled=True,
                         revenue_mode='Retail and export',community_contribution=75,
                         om_mode='ADV itemized',monitoring_threshold=3,monitoring_fixed=23,
                         monitoring_per_kw=2,billing_pct=3,repairs_pct=1.3,
                         watchmen=1,watchman_salary=250)
    p['configuration'].update(demand_categories=True,capacity_revenue=True)
    p['demand_plan']=dict(basis='kWh',categories=[
        dict(name='Homes',opening_users=4,users=[5,6,10,12,20],energy=[61,72,93,114,175],tariff=[.13],fee=[1.5]),
        dict(name='Shops',users=[2,5,4,7,9],energy=[120,190,220,250,350],tariff=[.23,.28],fee=[4.2]),
        dict(name='Clinic',users=[1],energy=[70],tariff=[.11],fee=[0]),
        dict(name='School',users=[0,1],energy=[0,42],tariff=[.21],fee=[15]),
    ])
    p['years']=[dict(p['years'][min(2,i)],year=i+1,revenue_multiplier=1 if i<2 else 1.5,
                     capacity_revenue=110+10*i) for i in range(years)]
    return p


def simulate(p):
    return model.run(p,log=lambda _:None)['results'][0]


def standalone(run):
    return openpyxl.load_workbook(io.BytesIO(cash_flow_report.export_cash_flow(run)))


def address(book,label,year=0,sheet='Cash Flow'):
    for cell in book[sheet]['B']:
        if cell.value==label:
            return col(year+4)+str(cell.row)
    raise AssertionError((sheet,label))


def value(calc,label,year=0,sheet='Cash Flow'):
    return calc.value(sheet,address(calc.book,label,year,sheet))


class DiscountedPaybackTests(unittest.TestCase):
    def test_first_crossing_reversal_and_unavailable(self):
        rows=[dict(year=i+1,factor=f) for i,f in enumerate([.8,.5,.4,.3])]
        paid=irr.discounted_payback([-100,100,40,-12,500],rows)
        self.assertEqual(paid,dict(discounted_pbp=2,discounted_pbp_status='RECOVERED',discounted_pbp_reversal_year=3))
        for outlay,status in [(-500,'NOT_REACHED'),(0,'NO_INCREMENTAL_INVESTMENT'),(30,'NO_INCREMENTAL_INVESTMENT')]:
            result=irr.discounted_payback([outlay,100,40,-12,500],rows)
            self.assertIsNone(result['discounted_pbp'])
            self.assertIsNone(result['discounted_pbp_reversal_year'])
            self.assertEqual(result['discounted_pbp_status'],status)
        self.assertEqual(irr.incremental_returns({})['discounted_pbp_status'],'NO_BAU_REFERENCE')

    def test_avoided_unserved_energy_does_not_repay_a_cash_outlay(self):
        def stream(outlay,cash,ens):
            return dict(net_capex=outlay,npv=-outlay+.8*cash,
                        years=[dict(year=1,factor=.8,cash=cash,unserved_cost=ens)])
        result=irr.incremental_returns(stream(100,90,0),stream(0,-100,100))
        self.assertEqual(result['incremental_cash_flows'],[-100,190])
        self.assertEqual(result['financial_incremental_cash_flows'],[-100,90])
        self.assertEqual(result['discounted_pbp_status'],'NOT_REACHED')


class CashFlowReportTests(unittest.TestCase):
    def verify(self,book,run,fx=1):
        calc=ExcelValues(book)
        for sheet in book:
            if not sheet.title.startswith(('Cash Flow','CF ')):
                continue
            for row in sheet.rows:
                for c in row:
                    if c.data_type=='f':
                        self.assertFalse(set(re.findall(r'[A-Z]+\(',c.value)) - {'IF(','SUM(','MAX('},c.value)
                        self.assertLessEqual(c.value.count('IF('),1,c.value)
                        self.assertLess(len(c.value),90,c.value)
                        calc.value(sheet.title,c.coordinate)
        result=run['result']
        fin=result['financial']
        def check(label,expected,n=0):
            self.assertAlmostEqual(value(calc,label,n),fx*expected,places=6,msg=(label,n))
        check('Net investment',-fin['net_capex'])
        check('Cash flow without contributions',-fin['gross_capex'])
        check('Grant',result['boq']['grants'])
        balance=-fin['net_capex']
        for n,year in enumerate(fin['years'],1):
            check('EBITDA',year['revenue']-year['opex'],n)
            check('Cash flow with contributions',year['cash']+year['unserved_cost'],n)
            balance+=year['cash']+year['unserved_cost']
            check('Cumulative cash flow with contributions',balance,n)
            self.assertAlmostEqual(value(calc,'Discount factor',n),year['factor'])
        if run.get('bau'):
            check('Economic NPV vs BAU',result['npv'])
            check('Difference from saved NPV',0)
            for n,expected in enumerate(result['financial_incremental_cash_flows']):
                check('Incremental financial cash flow',expected,n)
            expected={'NOT_REACHED':'Not reached','NO_INCREMENTAL_INVESTMENT':'No outlay'}.get(result['discounted_pbp_status'],result['discounted_pbp'])
            self.assertEqual(value(calc,'Discounted payback vs BAU'),expected)
        return calc

    def test_standalone_reconciles_existing_new_no_bau_and_no_outlay(self):
        for case in (project(),reference_project(),reference_project(0),retained_assets()):
            run=simulate(case)
            self.verify(standalone(run),run)

    def test_bridge_full_horizon_in_report_currency_and_no_dispatch(self):
        p=mini_grid(20)
        p['settings'].update(display_currency='EUR',fx_rate=2,fx_source='Manual',fx_date='2026-12-10')
        run=simulate(p)
        for side in ('result','bau'):
            run[side].pop('dispatch',None)
        run['inputs'].pop('profiles',None)
        payload=json.loads(bridge.handle('cash_flow_export',json.dumps(dict(run=run))))
        book=openpyxl.load_workbook(io.BytesIO(base64.b64decode(payload['xlsx'])))
        calc=self.verify(book,run,2)
        self.assertEqual(book.sheetnames,['Cash Flow','CF Inputs','CF Detail','CF Assets','CF Validation'])
        self.assertEqual(calc.value('Cash Flow','D1'),2025)
        self.assertEqual(calc.value('Cash Flow','X1'),2045)
        self.assertEqual(book['Cash Flow'].freeze_panes,'E3')
        self.assertEqual(book['Cash Flow'].page_setup.fitToWidth,1)
        self.assertAlmostEqual(value(calc,'Electricity tariff · Homes',3),.13*1.5*2)
        self.assertEqual(value(calc,'Connection fee · Homes',1),3)
        self.assertEqual(value(calc,'Connection fee · Shops',3),0)
        self.assertEqual(value(calc,'Active connections',20),31)
        self.assertEqual(value(calc,'Active connections',5),31)
        self.assertAlmostEqual(value(calc,'Fully served hours · total load',1),run['result']['annual'][0]['service_pct']/100)

    def test_flexza_style_cf_rebuilds_every_year_and_keeps_all_numbers_black(self):
        for run in (simulate(reference_project()),simulate(mini_grid(6))):
            book=standalone(run)
            self.assertEqual(book.sheetnames[-1],'CF Validation')
            calc=self.verify(book,run)
            money=run['inputs']['settings']['base_currency']
            for sheet in book:
                for cells in sheet:
                    for cell in cells:
                        if cell.data_type!='f' and not isinstance(cell.value,(int,float)):
                            continue
                        self.assertNotIn('[Red]',cell.number_format,
                                         (sheet.title,cell.coordinate))
                        if cell.row>2 and cell.value is not None:
                            self.assertEqual(cell.font.color.type,'rgb',
                                             (sheet.title,cell.coordinate))
                            self.assertEqual(cell.font.color.rgb[-6:],'000000',
                                             (sheet.title,cell.coordinate))
            check=lambda label,n=0:value(calc,label,n,'CF Validation')
            self.assertAlmostEqual(check('Project NPV difference | should be zero'),0,places=6)
            for year in range(0,len(run['result']['annual'])+1):
                self.assertAlmostEqual(check('Excel minus engine | yearly check',year),0,places=6)
                if run.get('bau'):
                    self.assertAlmostEqual(check('NPV difference | should be zero'),0,places=6)
                    self.assertAlmostEqual(value(calc,'OPEX (grid + diesel + O&M)',max(1,year)),
                                           sum(value(calc,label,max(1,year)) for label in
                                               ['Grid purchases','Diesel fuel','Fixed and variable O&M']),
                                           places=6)
            if run['result']['financial'].get('lcoe_gross') is not None:
                self.assertAlmostEqual(check('LCOE difference | should be zero'),0,places=6)
            # A linked, editable price/rate must recalculate the independent Excel
            # model, causing the fixed snapshot to differ until Engreen is rerun.
            i=2
            before=check('Project NPV difference | should be zero')
            book['CF Inputs'][address(book,'Fuel price',i,'CF Inputs')]=2*(
                run['inputs']['years'][i-1]['diesel_price'] or 1)
            recalc=ExcelValues(book)
            if run['result']['annual'][i-1]['diesel']>0:
                self.assertNotAlmostEqual(value(recalc,'Project NPV difference | should be zero',0,'CF Validation'),
                                          before,places=4)


    def test_linked_assumptions_are_editable_and_year_five_repeats(self):
        run=simulate(mini_grid())
        book=standalone(run)
        before=self.verify(book,run)
        def edit(label,n,amount):
            book['CF Inputs'][address(book,label,n,'CF Inputs')]=amount
        edit('Sales tariff multiplier',2,2)
        edit('WACC / discount rate',1,.2)
        edit('Homes · active users',5,24)
        edit('Homes',5,240)
        after=ExcelValues(book)
        self.assertAlmostEqual(value(after,'Discount factor',1),1/1.2)
        self.assertAlmostEqual(value(after,'Electricity sales · Homes',2),2*value(before,'Electricity sales · Homes',2))
        self.assertEqual(value(after,'Active connections',6),35)
        self.assertEqual(value(after,'Connection fee · Homes',6),0)
        self.assertAlmostEqual(value(after,'Electricity sales · Homes',6),
                               run['result']['annual'][5]['served']*240/(240+350+70+42)*.13*1.5)
        self.assertNotAlmostEqual(value(after,'Difference from saved NPV'),0)

    def test_profile_prices_with_zero_purchase_multiplier(self):
        p=reference_project()
        p['settings']['prices']='Profile'
        p['years'][0]['grid_factor']=0
        for i,r in enumerate(p['profiles']):
            r.update(grid_price=.1+i*.01,export_price=0)
        run=simulate(p)
        book=standalone(run)
        self.verify(book,run)
        book['CF Inputs'][address(book,'Grid purchase price multiplier',1,'CF Inputs')]=1
        cost=value(ExcelValues(book),'Grid purchases · annual amount',1,'CF Detail')
        self.assertAlmostEqual(cost,run['result']['annual'][0]['base_grid_cost'])
        self.assertGreater(cost,0)

    def test_complete_workbook_follows_live_business_plan_and_customer_inputs(self):
        p=mini_grid()
        p['settings'].update(pv_degradation_pct=1.8)
        p['profiles']=p['profiles'][11:14]
        report=model.run(p,log=lambda _:None)
        run=report['results'][0]
        output=reports.export_workbook(PUBLIC/'Engreen_Master.xlsx',report)
        book=openpyxl.load_workbook(io.BytesIO(output))
        before=self.verify(book,run)
        self.assertNotIn('CF Assets',book.sheetnames)
        prior=value(before,'Electricity sales · Homes',1)
        old_npv=value(before,'Economic NPV vs BAU')
        book['Years']['X7']=1.5
        book['Years']['I7']=8
        book['Demand']['C5']=12
        book['Demand']['F5']=.26
        calc=ExcelValues(book)
        self.assertAlmostEqual(value(calc,'Electricity sales · Homes',1),prior*3)
        self.assertAlmostEqual(value(calc,'Connection fee · Homes',1),12)
        self.assertAlmostEqual(value(calc,'Discount factor',1),1/1.08)
        new_npv=value(calc,'Economic NPV vs BAU')
        self.assertNotAlmostEqual(new_npv,old_npv)
        links=json.loads(book['Methodology']['B40'].value)[0]
        self.assertAlmostEqual(new_npv,calc.value(*links['objective_npv'].replace("'","").split('!')),places=6)

    def test_percentages_and_single_tariff_legacy_categories(self):
        p=reference_project()
        p['configuration']['demand_categories']=True
        p['settings'].update(revenue_mode='Retail and export')
        for n,y in enumerate(p['years'],1):
            y.update(households=2*n,businesses=5,anchors=3,hh_share=40,business_share=45,anchor_share=15,
                     hh_fee=4,business_fee=1.5,anchor_fee=2,hh_tariff=.5,business_tariff=.75,anchor_tariff=1,
                     revenue_multiplier=n)
        run=simulate(p)
        for row in run['result']['financial']['years']:
            row.pop('categories')
        calc=self.verify(standalone(run),run)
        self.assertEqual(value(calc,'Electricity tariff · Businesses',3),2.25)
        self.assertEqual(value(calc,'Connection fee · Households',2),8)
        p=mini_grid()
        p['demand_plan']['basis']='Percent'
        for row,share in zip(p['demand_plan']['categories'],[30,55,15,0]):
            row['energy']=[share]
        run=simulate(p)
        self.verify(standalone(run),run)

if __name__=='__main__':
    unittest.main()
