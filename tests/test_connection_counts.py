"""Customer counts describe an existing total load independently of energy allocation."""
import copy
import io
import unittest

import openpyxl

from test_demand_plan import study, solve
from test_cash_flow_report import PUBLIC, ExcelValues, mini_grid, standalone, value
import project_io
import reports


def connections():
    p=study()
    p['settings']['revenue_mode']='Export only'
    # One category with only counts and one with unused pricing and energy inputs.
    p['demand_plan']['basis']='Users'
    first,second=p['demand_plan']['categories']
    for key in ('energy','tariff','fee'):
        first.pop(key)
    second['energy']=[0]
    return p


class ConnectionCounts(unittest.TestCase):
    def test_grand_total_profile_metadata_and_editable_values_round_trip(self):
        p=connections()
        names=['Year '+str(i) for i in range(1,6)]
        p['grand_total']=dict(first=names[0],last=names[-1],names=names,method='linear',notes='ä'*5200)
        p['profiles']=[dict(p['profiles'][0],profile=name,load_kW=10+2*i) for i,name in enumerate(names)]
        for i,year in enumerate(p['years']):year['profile']=names[min(i,4)]
        book=openpyxl.load_workbook(PUBLIC/'Engreen_Master.xlsx')
        reports.fill_inputs(book,copy.deepcopy(p))
        reports.save_input_metadata(book,p)
        output=io.BytesIO()
        book.save(output)
        output.seek(0)
        restored=project_io.read_workbook(output)
        self.assertEqual(restored['grand_total'],p['grand_total'])
        self.assertEqual([r['load_kW'] for r in restored['profiles']],[10,12,14,16,18])
        self.assertEqual([y['profile'] for y in restored['years']],names+[names[-1]])

    def test_connections_never_allocate_or_rescale_the_total_profile(self):
        p=connections()
        original=copy.deepcopy(p)
        entry=solve(p)['results'][0]
        self.assertEqual(original,p)
        p['configuration']['demand_categories']=False
        reference=solve(p)['results'][0]
        for side in ('result','bau'):
            actual,expected=entry[side],reference[side]
            # Disabled categories include three unused legacy zero columns.
            self.assertEqual(actual['dispatch'],[{k:v for k,v in row.items() if k not in ('hh','business','anchor')}
                                                for row in expected['dispatch']])
            self.assertEqual(actual['annual'],expected['annual'])
            self.assertEqual(actual['financial']['npv'],expected['financial']['npv'])
            rows=actual['financial']['years']
            self.assertEqual([y['categories'][0]['users'] for y in rows],[5,10,8,13,20,20])
            self.assertEqual([y['categories'][0]['new_users'] for y in rows],[2,5,0,5,7,0])
            for row,baseline in zip(rows,expected['financial']['years']):
                self.assertEqual(row['cash'],baseline['cash'])
                for category in row['categories']:
                    self.assertIsNone(category['served'])
                    self.assertIsNone(category['share'])
                    self.assertEqual(category['retail'],0)
                    self.assertEqual(category['connection_fees'],0)

    def test_retail_requires_energy_and_counts_are_whole_numbers(self):
        p=connections()
        p['settings']['revenue_mode']='Retail and export'
        with self.assertRaisesRegex(ValueError,'kWh or percentage'):
            solve(p)
        for bad in ([],[-1],[1.5],[True],[1]*6):
            p=connections()
            p['demand_plan']['categories'][0]['users']=bad
            with self.subTest(users=bad),self.assertRaises(ValueError):
                solve(p)

    def test_cash_flow_counts_survive_both_excel_exports_and_reimport(self):
        p=mini_grid()
        p['profiles']=p['profiles'][11:14]
        p['settings']['revenue_mode']='Export only'
        p['demand_plan']=connections()['demand_plan']
        p['demand_plan']['saved_basis']='kWh'
        p['demand_plan']['categories'][1]['tariff']=[None]
        report=solve(p)
        run=report['results'][0]
        data=reports.export_workbook(PUBLIC/'Engreen_Master.xlsx',report)
        full=openpyxl.load_workbook(io.BytesIO(data))
        for book in (standalone(run),full):
            calc=ExcelValues(book)
            self.assertEqual([value(calc,'Active connections',n) for n in range(1,7)],[7,12,11,17,25,25])
            self.assertAlmostEqual(value(calc,'Economic NPV vs BAU'),run['result']['npv'],places=5)
            labels={c.value for title in ('CF Inputs','CF Detail') for c in book[title]['B']}
            self.assertTrue(labels.isdisjoint({'Share of delivered energy','Allocated energy','Delivered · A'}))
        self.assertEqual(full['Demand']['B1'].value,'Users')
        self.assertIsNone(full['Demand']['E5'].value)
        full['Demand']['C5']=99
        calc=ExcelValues(full)
        self.assertEqual(value(calc,'Active connections',1),101)
        self.assertAlmostEqual(value(calc,'Economic NPV vs BAU'),run['result']['npv'],places=5)
        restored=project_io.read_workbook(io.BytesIO(data))
        self.assertEqual(restored['demand_plan']['basis'],'Users')
        self.assertEqual(restored['demand_plan']['saved_basis'],'kWh')
        self.assertEqual(restored['demand_plan'],p['demand_plan'])
        again=solve(restored)['results'][0]
        self.assertEqual(again['result']['financial']['years'][0]['categories'],
                         run['result']['financial']['years'][0]['categories'])


if __name__=='__main__':unittest.main()
