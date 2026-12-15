"""Pareto export data, live selection flag and editable objective round trips."""
import copy
import io
import json
import sys
import unittest
from pathlib import Path

ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT/'public'))
import model
import openpyxl
import project_io
import reports
from test_diesel_phases import ExcelValues
from test_sizing_search import project


def input_book(p):
    book=openpyxl.load_workbook(ROOT/'public/Engreen_Master.xlsx')
    reports.fill_inputs(book,copy.deepcopy(p))
    return book


def read_book(book):
    data=io.BytesIO();book.save(data);data.seek(0)
    return project_io.read_workbook(data)


class ParetoReportTests(unittest.TestCase):
    def test_precision_workbook_roundtrip_and_legacy_input(self):
        for level in ('Quick','Standard','Detailed',None):
            with self.subTest(level=level):
                p=project()
                if level:p['settings']['optimization_precision']=level
                restored=read_book(input_book(p))
                self.assertEqual(restored['settings'].get('optimization_precision'),level)

    def test_two_and_three_objective_selections_roundtrip_without_changing_order(self):
        for goals in [['Max NPV','Min LCOE'],['Min CO2','Max load served','Min LCOE']]:
            with self.subTest(goals=goals):
                p=project();p['settings'].update(objective='Multi-objective',pareto_objectives=goals)
                book=input_book(p)
                self.assertEqual(book['Objective selection']['A1'].value,'Engreen objective selection v1')
                restored=read_book(book)
                self.assertEqual(restored['settings']['objective'],'Multi-objective')
                self.assertEqual(restored['settings']['pareto_objectives'],goals)
                book['Objective selection']['B5']='Min LCOE';book['Objective selection']['B6']='Min CO2';book['Objective selection']['B7']=None
                self.assertEqual(read_book(book)['settings']['pareto_objectives'],['Min LCOE','Min CO2'])

    def test_missing_multi_selection_errors_and_legacy_single_goal_is_unchanged(self):
        p=project();p['settings'].update(objective='Multi-objective',pareto_objectives=['Max NPV','Max load served'])
        book=input_book(p);del book['Objective selection']
        with self.assertRaisesRegex(ValueError,'no objective pair has been assumed'):read_book(book)
        p['settings']['objective']='Max NPV';p['settings'].pop('pareto_objectives',None)
        book=input_book(p);restored=read_book(book)
        self.assertEqual(restored['settings']['objective'],'Max NPV')
        self.assertNotIn('Objective selection',book.sheetnames)
        p['settings']['pareto_objectives']=['Min LCOE']
        restored=read_book(input_book(p))
        self.assertEqual(restored['settings']['objective'],'Max NPV')
        self.assertEqual(restored['settings']['pareto_objectives'],['Min LCOE'],'an inactive draft must not block a single-objective import')

    def test_invalid_or_duplicate_goals_and_scenario_goal_arrays_are_explicit(self):
        p=project();p['settings'].update(objective='Multi-objective',pareto_objectives=['Max NPV','Max load served'])
        book=input_book(p);book['Objective selection']['B6']='Max NPV'
        with self.assertRaisesRegex(ValueError,'duplicates'):read_book(book)
        book['Objective selection']['B6']='Not an objective'
        with self.assertRaisesRegex(ValueError,'unknown objective'):read_book(book)
        book['Objective selection']['B6']=None
        with self.assertRaisesRegex(ValueError,'two or three distinct'):read_book(book)
        p['scenarios'][0]['changes']=[dict(target='settings.pareto_objectives',value=['Min LCOE','Min CO2'])]
        restored=read_book(input_book(p))
        self.assertEqual(restored['scenarios'][0]['changes'][0]['value'],['Min LCOE','Min CO2'])

    def test_actual_frontier_exports_all_points_units_and_a_capacity_linked_selected_flag(self):
        p=project();p['settings'].update(objective='Multi-objective',pareto_objectives=['Max NPV','Max load served'])
        result=model.run(p,log=lambda _:None)
        raw=reports.export_workbook(ROOT/'public/Engreen_Master.xlsx',result)
        book=openpyxl.load_workbook(io.BytesIO(raw));calc=ExcelValues(book)
        maps=json.loads(book['Methodology']['B40'].value)
        for index,(entry,mapping) in enumerate(zip(result['results'],maps),1):
            ws=book[f'Pareto {index}'];front=entry['search']['pareto'];points=front['points']
            self.assertGreater(len(points),0)
            self.assertEqual(ws.max_row,9+len(points))
            self.assertIn('USD',ws.cell(9,7).value)
            self.assertIn('%',ws.cell(9,8).value)
            displayed=[]
            for row,point in enumerate(points,10):
                self.assertEqual(ws.cell(row,1).value,point['id'])
                for column,objective in enumerate(front['objectives'],7):self.assertAlmostEqual(ws.cell(row,column).value,point['values'][objective['key']],places=8)
                if calc.value(ws.title,f'B{row}')=='Displayed':displayed.append(point)
            self.assertEqual(len(displayed),1)
            self.assertEqual(displayed[0]['sizes'],entry['result']['sizes'])
            book['Energy'][f'C{mapping["size_row"]}']=999999
            changed=ExcelValues(book)
            self.assertTrue(all(changed.value(ws.title,f'B{row}')=='' for row in range(10,ws.max_row+1)))
        restored=project_io.read_workbook(io.BytesIO(raw))
        self.assertEqual(restored['settings']['pareto_objectives'],['Max NPV','Max load served'])


if __name__=='__main__':unittest.main()
