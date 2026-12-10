"""Demand after year five uses the supplied year-five curve as its source."""
import copy
import io
import unittest

import openpyxl
from test_cash_flow_report import ExcelValues, PUBLIC, mini_grid, standalone, value
from test_service_periods import window
import demand
import model
import project_io
import reports


def growing(years=7, **opts):
    p=window(hours=1,life=years,growth_enabled=True,post_growth_pct=10,use_bau=True,
             annual_state_mode='Repeat initial state',load_margin=10)
    p['settings'].update(opts)
    p['components']['grid']['fixed']=12
    p['profiles'].append(dict(p['profiles'][0],profile='Fifth',load_kW=10,priority_load_kW=4))
    p['profiles'][0].update(load_kW=7,priority_load_kW=3)
    p['years']=[dict(p['years'][0],year=i,profile='Fifth' if i==5 else 'Base') for i in range(1,years+1)]
    return p


def solve(p, **kwargs):
    return model.run(p,log=lambda _:None,**kwargs)


class PostGrowth(unittest.TestCase):
    def test_design_and_yearly_dispatch_are_distinct(self):
        p=growing()
        before=copy.deepcopy(p)
        entry=solve(p)['results'][0]
        self.assertEqual(p,before)
        for side in ['result','bau']:
            rows=entry[side]['dispatch']
            for i,row in enumerate(rows,1):
                growth=1.1**max(0,i-5)
                self.assertEqual(row['raw_load'],7 if i<5 else 10)
                self.assertAlmostEqual(row['load'],row['raw_load']*1.1*growth)
                self.assertAlmostEqual(row['priority'],(3 if i<5 else 4)*1.1*growth)
                self.assertEqual(row['grid_price'],rows[0]['grid_price'])
        result=entry['result']
        self.assertEqual(result['sizing_year']['year'],5)
        self.assertEqual(result['sizing_year']['load'],11*8760)
        self.assertEqual([w['year'] for w in result['service']['violations']],[6,7])
        self.assertFalse(result['feasible'])
        q=copy.deepcopy(p)
        grouped,_=model.validate(q)
        self.assertAlmostEqual(model.reserve_requirements(q,grouped)['critical_design_kW'],4.4)
        # Search reuses restarted years only when physical demand matches.
        quick,_=model.operate(q,model.sizes(q),grouped,{i:[1] for i in range(1,8)})
        self.assertEqual([y['load'] for y in quick],[y['load'] for y in result['annual']])
        paged=solve(p,dispatch_limit=1)
        replay=model.dispatch_year(paged,entry['name'],7)
        self.assertEqual(replay['dispatch'],result['dispatch'][-1:])

    def test_growth_only_affects_demand_not_sunlight_users_or_prices(self):
        p=mini_grid(20)
        p['profiles']=p['profiles'][11:14]
        original=solve(p)['results'][0]
        p['settings']['post_growth_pct']=2
        changed=solve(p)['results'][0]
        for side in ('result','bau'):
            a,b=original[side],changed[side]
            for i,row in enumerate(b['annual']):
                self.assertAlmostEqual(row['load'],a['annual'][i]['load']*1.02**max(0,i-4),places=6)
                self.assertEqual(row['pv'],a['annual'][i]['pv'])
                for c,d in zip(a['financial']['years'][i]['categories'],b['financial']['years'][i]['categories']):
                    for key in ('users','new_users','effective_tariff','share','fee'):
                        self.assertEqual(c[key],d[key])

    def test_legacy_disabled_and_invalid_inputs(self):
        p=growing(post_growth_pct=0)
        original=solve(p)['results'][0]['result']
        del p['settings']['post_growth_pct']
        self.assertEqual(original,solve(p)['results'][0]['result'])
        for rate in [-1,True,None,float('nan'),1e300]:
            with self.subTest(rate=rate),self.assertRaisesRegex(ValueError,'growth after year 5'):
                solve(growing(post_growth_pct=rate))
        off=growing(growth_enabled=False)
        disabled=solve(off)['results'][0]['result']
        off['settings'].pop('post_growth_pct')
        self.assertEqual(disabled,solve(off)['results'][0]['result'])

    def test_workbook_formulas_and_import(self):
        p=growing()
        report=solve(p)
        entry=report['results'][0]
        full=reports.export_workbook(PUBLIC/'Engreen_Master.xlsx',report)
        restored=project_io.read_workbook(io.BytesIO(full))
        self.assertEqual(restored['settings']['post_growth_pct'],10)
        book=openpyxl.load_workbook(io.BytesIO(full))
        calc=ExcelValues(book)
        self.assertEqual(calc.value('Years','Z11'),1)
        self.assertAlmostEqual(calc.value('Years','Z13'),1.21)
        for wb in [book,standalone(entry)]:
            self.assertAlmostEqual(value(ExcelValues(wb),'Demand factor after year 5',7,'CF Inputs'),1.21)
        for year in [5,6,7]:
            dispatch=entry['result']['dispatch'][year-1]
            self.assertAlmostEqual(calc.value('Energy','J'+str(119+year)),dispatch['load'])
            self.assertAlmostEqual(calc.value('Energy','F'+str(119+year))*1.1,dispatch['priority'])
            self.assertAlmostEqual(calc.value('Energy','B'+str(18+year)),dispatch['load']*8760)
        book['Operating life']['B'+str(demand.GROWTH_ROW)]=0
        self.assertAlmostEqual(ExcelValues(book).value('Energy','J126'),11)

    def test_scenario_workbook_links_the_resolved_factor(self):
        p=growing()
        p['scenarios'][0]['changes']=[dict(target='settings.post_growth_pct',value=2)]
        report=solve(p)
        full=reports.export_workbook(PUBLIC/'Engreen_Master.xlsx',report)
        book=openpyxl.load_workbook(io.BytesIO(full))
        calc=ExcelValues(book)
        self.assertAlmostEqual(calc.value('Energy','J126'),11*1.02**2)
        self.assertAlmostEqual(value(calc,'Demand factor after year 5',7,'CF Inputs'),1.02**2)
