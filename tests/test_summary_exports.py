"""Exercise the browser payload, including independently recalculating the XLSX."""
import ast
import base64
import io
import json
import math
import sys
import unittest
from pathlib import Path

import openpyxl

PUBLIC=Path(__file__).resolve().parents[1]/'public'
sys.path.insert(0,str(PUBLIC))
import annual_reports
import bridge
import model
import project_io
import reports
from test_cash_flow_report import address, mini_grid, simulate, standalone, value
from test_diesel_phases import ExcelValues, fixture
from test_existing_assets import fixture as retained_assets
from test_relevant_inputs import project


class Values(ExcelValues):
    def node(self,n):
        if isinstance(n,ast.Call) and n.func.id=='ROUND':
            assert self.node(n.args[1])==0
            return math.floor(self.node(n.args[0])+.5)
        return super().node(n)


def workbook(run,kind):
    entry=dict(name=run['name'],inputs=dict(run['inputs'],profiles=run['result']['dispatch'][:1],profile_patterns=[]),
               result=dict(run['result'],dispatch=[]),bau=dict(run['bau'],dispatch=[]) if run.get('bau') else None)
    payload=json.loads(bridge.handle('annual_report',json.dumps(dict(run=entry,kind=kind))))
    return openpyxl.load_workbook(io.BytesIO(base64.b64decode(payload['xlsx'])))


def detailed():
    p=mini_grid(8)
    p['settings'].update(investment_mode='Detailed BoQ',container_units=1,mv_poles=10,mv_line=42,poles=15,
                         main_line=100,connections=45,pv_spares=5,meter_spares=10,duties=12,vat=18,epc=5,
                         logistics=2,shipping_capacity=100,display_currency='EUR',fx_rate=2,fx_date='2026-01-01',
                         fx_source='Test')
    p['configuration'].update(extra_costs=True,distribution=True)
    p['boq_rates']=project_io.new_project()['boq_rates']
    return p


class SummaryExports(unittest.TestCase):
    def test_windowed_project_annual_report_covers_every_year_without_dispatch(self):
        p=mini_grid(20)
        data=model.run(p,dispatch_limit=1,log=lambda _:None)
        self.assertIn('dispatch_window',data)
        run=data['results'][0]
        book=workbook(run,'energy')
        self.assertEqual(book.sheetnames,['Energy','BAU Energy'])
        for sheet,side in zip(book.sheetnames,['result','bau']):
            self.assertEqual(book[sheet].max_column,24)
            calc=Values(book)
            for year,a in enumerate(run[side]['annual'],1):
                self.assertEqual(value(calc,'Annual energy basis',year,sheet),'Simulated')
                self.assertAlmostEqual(value(calc,'Grid purchases',year,sheet),a['grid'])
                self.assertAlmostEqual(value(calc,'Fully served hours in profile period',year,sheet),a['service_hours'])
        combined=workbook(run,'combined')
        self.assertEqual(combined.sheetnames,['Energy','BAU Energy','BoQ','Cash Flow','CF Inputs','CF Detail','CF Assets','CF Validation'])
        self.assertAlmostEqual(value(Values(combined),'Economic NPV vs BAU'),run['result']['npv'],places=6)
        self.assertLess(sum(w.max_row for w in combined),650,'including explicit year-by-year validation sheet')

    def test_annual_interpolation_is_visible_and_links_to_finances(self):
        p=mini_grid(20)
        p['settings'].update(growth_enabled=True,estimate_energy=True,pv_degradation_pct=.5,post_growth_pct=1)
        data=model.run(p,log=lambda _:None)
        run=data['results'][0]
        with self.assertRaisesRegex(ValueError,'annual workbook'):
            reports.export_workbook(PUBLIC/'Engreen_Master.xlsx',data)
        book=workbook(run,'combined')
        finance=standalone(run)
        self.assertEqual(finance.sheetnames,['Cash Flow','CF Inputs','CF Detail','CF Assets','CF Validation'])
        for w in [book,finance]:
            calc=Values(w)
            self.assertAlmostEqual(value(calc,'Economic NPV vs BAU'),run['result']['npv'],places=6)
            for i in range(1,21):
                self.assertEqual(value(calc,'Annual energy basis',i),'Estimated' if 5<i<20 else 'Simulated')
        for sheet,side in [('Energy','result'),('BAU Energy','bau')]:
            calc=Values(book)
            for year,a in enumerate(run[side]['annual'],1):
                for label,key in [('PV generation','pv'),('Grid purchases','grid'),('Demand','load'),('Delivered energy','served')]:
                    self.assertEqual(book[sheet][address(book,label,year,sheet)].data_type=='f',5<year<20)
                    self.assertAlmostEqual(value(calc,label,year,sheet),a[key])
        energy=book['Energy']
        energy[address(book,'Grid purchases',5,'Energy')]=100
        energy[address(book,'Grid purchases',20,'Energy')]=120
        calc=Values(book)
        self.assertAlmostEqual(value(calc,'Grid purchases',6,'Energy'),100+20/15)
        self.assertAlmostEqual(value(calc,'Grid purchases',6,'CF Detail'),100+20/15)
        self.assertNotAlmostEqual(value(calc,'Difference from saved NPV'),0)

    def test_boq_standalone_and_combined_have_identical_tax_and_equipment_bases(self):
        p=detailed()
        run=simulate(p)
        b=run['result']['boq']
        for kind in ['boq','combined']:
            book=workbook(run,kind)
            if kind=='boq':
                self.assertEqual(book.sheetnames,['BoQ'])
            calc=Values(book)
            self.assertEqual(book['BoQ']['G8'].value,'Total (EUR)')
            self.assertEqual(book['BoQ']['F76'].value,'=F65')
            self.assertEqual(book['BoQ']['F75'].value,'=F21')
            for key,total in b['totals'].items():
                i=reports.boq_row(1,key)
                self.assertAlmostEqual(calc.value('BoQ',f'G{i}'),total*2,msg=str(key))
            self.assertAlmostEqual(calc.value('BoQ','G5'),b['gross']*2)
            if kind=='combined':
                for i,key in enumerate(model.KEYS,3):
                    self.assertAlmostEqual(calc.value('CF Assets',f'C{i}'),b['assets'][key]*2)
                self.assertAlmostEqual(value(calc,'Economic NPV vs BAU'),2*run['result']['npv'],places=6)
                # A price change must recalculate spares, VAT, EPC, grants, O&M and replacements.
                p['boq_rates']['21']+=100
                expected=simulate(p)['result']
                book['BoQ']['F21'].value+=200
                updated=Values(book)
                self.assertAlmostEqual(value(updated,'Cash flow without contributions'),-2*expected['boq']['gross'])
                self.assertAlmostEqual(value(updated,'Economic NPV vs BAU'),2*expected['npv'],places=6)

    def test_preliminary_costs_charge_only_new_assets_and_no_bau_is_supported(self):
        run=simulate(retained_assets())
        book=workbook(run,'boq')
        self.assertEqual(book.sheetnames,['BoQ'])
        self.assertIn('Component estimate',book['BoQ']['B1'].value)
        self.assertEqual(book['BoQ']['E9'].value,run['result']['new_sizes']['pv'])
        self.assertAlmostEqual(Values(book).value('BoQ','G5'),run['result']['boq']['gross'])
        book=workbook(simulate(project()),'combined')
        self.assertNotIn('BAU Energy',book.sheetnames)
        self.assertNotIn('Economic NPV vs BAU',[c.value for c in book['Cash Flow']['B']])

    def test_formula_workbook_uses_scheduled_priorities_for_project(self):
        p=fixture(hours=4,life=2,system='Grid connected',grid_mode='Profile',diesel_mode='Dispatchable',
                  dispatch_order='grid,battery,diesel',outage_dispatch_order='Battery, then Diesel',
                  dispatch_change_year=2,later_dispatch_order='diesel,battery,grid',later_outage_dispatch_order='Diesel, then Battery',
                  annual_state_mode='Repeat initial state')
        p['years'].append(dict(p['years'][0],year=2))
        for r,ok in zip(p['profiles'],[1,0,1,0]):
            r['grid_available']=ok
        data=model.run(p,log=lambda _:None)
        rows=data['results'][0]['result']['dispatch']
        self.assertNotEqual(rows[0]['grid'],rows[4]['grid'])
        book=openpyxl.load_workbook(io.BytesIO(reports.export_workbook(PUBLIC/'Engreen_Master.xlsx',data)))
        start=json.loads(book['Methodology']['B40'].value)[0]['dispatch_ranges']['1'][0]
        calc=Values(book)
        for i,d in enumerate(rows,start):
            for letter,key in [('AA','grid'),('AC','diesel'),('AB','discharge')]:
                self.assertAlmostEqual(calc.value('Energy',letter+str(i)),d[key],places=7)

    def test_discounted_costs_irr_fuel_and_emissions(self):
        for p in [detailed(),retained_assets(),mini_grid(20)]:
            p['configuration']['emissions']=True
            p['settings'].update(grid_emissions=.4,diesel_emissions=2.3)
            run=simulate(p)
            book=workbook(run,'combined')
            calc=Values(book)
            fx=p['settings']['fx_rate']
            for side,name,sheet in [('result','Project','Energy'),('bau','BAU','BAU Energy')]:
                f=run[side]['financial']
                for label,key in [('Absolute economic NPV','npv'),('NPC after support','npc'),
                                  ('LCOE · PV + BESS','lcoe_gross')]:
                    actual=value(calc,name+' · '+label,0,'CF Detail')
                    if f[key] is None:
                        self.assertEqual(actual,'n.a.')
                    else:
                        self.assertAlmostEqual(actual,fx*f[key],places=6)
                for n,y in enumerate(f['years'],1):
                    self.assertAlmostEqual(value(calc,'Fuel consumption',n,sheet),y['fuel_litres'])
                    self.assertAlmostEqual(value(calc,'Operating emissions',n,sheet),y['emissions'])
            for label,key in [('Economic','irr'),('Financial','financial_irr')]:
                actual=value(calc,label+' IRR vs BAU at simulation')
                expected=run['result'][key]
                if expected is None:
                    self.assertEqual(actual,'n.a.')
                else:
                    self.assertAlmostEqual(actual,expected)

    def test_invalid_output_type_fails_explicitly(self):
        with self.assertRaisesRegex(ValueError,'annual report'):
            annual_reports.export({},'unknown')


if __name__=='__main__':
    unittest.main()
