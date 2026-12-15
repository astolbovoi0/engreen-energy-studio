"""Reprice exported cost rows and recompute the ceiling separately from cash flows."""
import io
import json
import unittest

import openpyxl
from test_diesel_phases import ExcelValues
from test_flexible_cost_exports import run, workbook
from test_existing_assets import fixture as retained
from test_investment import preliminary
from test_sizing_search import project as sizing_project
import annual_reports
import project_io


def item(row, component, basis, rate, included=True, parts=None):
    line=dict(id='boq-'+str(row),label='Cost '+str(row),boq_row=row,enabled=True,
              include_in_budget=included,component=component,basis=basis,quantity=1,rate=rate)
    if parts is not None:line['boq_basis']=parts
    return line


def data(book):
    out=io.BytesIO()
    book.save(out)
    out.seek(0)
    return out


class BudgetWorkbookTests(unittest.TestCase):
    def test_linked_charges_apply_to_eligible_costs_even_when_outside_budget(self):
        p=preliminary()
        p['boq_link']='extras'
        p['capex_lines']=[
            item(102,'other','percent',5,False,['pv',15,100,101]),
            item(101,'other','percent',15,True,['pv',15]),
            item(100,'other','percent',10,False,['pv',16]),
            item(15,'other','fixed',200,False),
            {**item(16,'other','fixed',1000),'enabled':False},
        ]
        p['scenarios'][0].update(budget_mode='Shared',total_budget=2730)
        result=run(p)
        b=result['results'][0]['result']['boq']
        self.assertAlmostEqual(b['gross'],3104)
        self.assertAlmostEqual(b['budget_gross'],2730)
        book,raw=workbook(result)
        calc=ExcelValues(book)
        self.assertEqual(calc.value('Energy','B15'),'Within budget')
        self.assertEqual(calc.value('Energy','G15'),2730)
        self.assertEqual(calc.value('Energy','K15'),374)
        self.assertAlmostEqual(calc.value('Investment','E12'),3104)
        restored=project_io.read_workbook(io.BytesIO(raw))
        self.assertEqual(restored['boq_snapshot'],'extras')
        self.assertEqual(restored['capex_lines'],p['capex_lines'])
        book['CAPEX lines']['H8']='Yes'
        calc=ExcelValues(book)
        self.assertEqual(calc.value('Energy','B15'),'EXCEEDS BUDGET')
        self.assertAlmostEqual(calc.value('Investment','E12'),3104)
        restored=project_io.read_workbook(data(book))
        self.assertTrue(restored['capex_lines'][3]['include_in_budget'])
        self.assertAlmostEqual(run(restored)['results'][0]['result']['boq']['budget_gross'],2930)
        compact=openpyxl.load_workbook(io.BytesIO(annual_reports.export(result['results'][0],'combined')))
        calc=ExcelValues(compact)
        self.assertAlmostEqual(calc.value('BoQ','G5'),3104)
        line=next(c.row for c in compact['BoQ']['C'] if c.value=='Outside the budget')
        self.assertEqual(calc.value('BoQ','G'+str(line)),374)

    def test_separate_budgets_reprice_both_solutions(self):
        p=sizing_project()
        p['capex_lines']=[item(21,'pv','unit',999,False),item(25,'battery','unit',500,False),
                          item(15,'other','fixed',10)]
        p['settings']['budget_policy']='Use available budget'
        result=run(p)
        book,_=workbook(result)
        comparisons=book['Budget comparison']
        rows={c.value:c.row for c in comparisons['A']}
        calc=ExcelValues(book)
        for col,entry in zip('BC',result['results']):
            b=entry['result']['boq']
            assets=b['budget_assets']
            pv,battery=assets['pv'],assets['battery']+assets['power']
            for name,expected in [('PV · counted against budget',pv),('BESS + PCS · counted against budget',battery),
                                  ('Outside the budget',b['gross']-pv-battery)]:
                self.assertAlmostEqual(calc.value('Budget comparison',col+str(rows[name])),expected)
            verdict='Within original budget' if entry['result']['within_reference_budget'] else 'Exceeds original budget'
            self.assertEqual(calc.value('Budget comparison',col+str(rows['Original budget check'])),verdict)

    def test_linked_equipment_prices_apply_to_bau_but_extra_work_does_not(self):
        p=retained()
        p['settings'].update(bau_cost_mode='Estimate from project costs',capex_pv=0,capex_battery=0,
                             capex_diesel=0,capex_power=0,capex_other=0)
        p['boq_link']='full'
        p['capex_lines']=[item(15,'other','fixed',400),item(21,'pv','unit',100),item(22,'pv','unit',20),
                          item(85,'pv','unit',5)]
        result=run(p)
        book,raw=workbook(result)
        mapping=json.loads(book['Methodology']['B40'].value)[0]
        calc=ExcelValues(book)
        expected=result['results'][0]
        self.assertAlmostEqual(calc.value('Investment','E12'),1025)
        for key,side in [('absolute_npv','result'),('bau_absolute_npv','bau')]:
            sheet,cell=mapping[key].split('!')
            self.assertAlmostEqual(calc.value(sheet.strip("'"),cell),expected[side]['financial']['npv'])
        restored=project_io.read_workbook(io.BytesIO(raw))
        self.assertEqual(restored['boq_snapshot'],'full')
        self.assertEqual(run(restored)['results'][0]['bau']['boq']['assets']['pv'],7800)

    def test_detailed_exclusions_use_logical_row_numbers_and_survive_reimport(self):
        p=preliminary()
        p['settings'].update(investment_mode='Detailed BoQ',diesel_pf=.8,shipping_capacity=200)
        p['boq_rates']={k:0 for k in p['boq_rates']}
        p['boq_rates'].update({'21':100,'25':20,'30':30})
        p['boq_budget']={'21':False,'30':False}
        p['scenarios'][0].update(budget_mode='Separate',pv_budget=0,bess_budget=400)
        book,raw=workbook(run(p))
        calc=ExcelValues(book)
        self.assertEqual(calc.value('BoQ','G29'),300)
        self.assertEqual(calc.value('BoQ','I29'),0)
        self.assertEqual(calc.value('Energy','B15'),'Within budget')
        self.assertEqual(calc.value('Energy','G16'),400)
        self.assertEqual(project_io.read_workbook(io.BytesIO(raw))['boq_budget'],p['boq_budget'])


if __name__=='__main__':unittest.main()
