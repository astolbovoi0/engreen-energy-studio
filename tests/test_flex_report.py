"""Global FlexZA workbook round trip, including windowed dispatch."""
import io
import json
import sys
import unittest
from pathlib import Path
from zipfile import ZipFile

import openpyxl
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'public'))
import model, flex_report
from test_pareto import project
from test_diesel_phases import fixture


class GlobalWorkbook(unittest.TestCase):
    def workbook(self, run):
        entry=run['results'][0]
        before=json.dumps(entry,sort_keys=True)
        data=flex_report.export(run['project'],entry,log=lambda _:None)
        self.assertEqual(before,json.dumps(entry,sort_keys=True))
        with ZipFile(io.BytesIO(data)) as archive:
            self.assertIsNone(archive.testzip())
        return openpyxl.load_workbook(io.BytesIO(data))

    def test_all_frontier_pairs_and_candidate_phases(self):
        p=project()
        run=model.run(p,log=lambda _:None,dispatch_limit=1)
        entry=run['results'][0]
        front=entry['search']['pareto']['points']
        entry['result']['dispatch']=[]
        book=self.workbook(run)
        self.assertEqual(book.sheetnames[:4], ['DASHBOARD','RUN_SUMMARY','PARETO_FRONT','CANDIDATES'])
        self.assertEqual(book.sheetnames[-2:], ['GA_HISTORY','RUN_INFO'])
        self.assertEqual(len(book.sheetnames),6+2*len(front))
        self.assertEqual(book['CANDIDATES'].max_row,len(entry['search']['candidate_rows_v1'])+1)
        for i,point in enumerate(front,1):
            code='N1_P%03d'%i
            sheet=book['DISPATCH__'+code]
            self.assertEqual(sheet.max_row,len(p['profiles'])+1)
            self.assertEqual(sheet.max_column,39)
            self.assertEqual(sheet['B2'].value,10)
            self.assertEqual(sheet['A2'].value.year,2027)
            self.assertEqual(book['PARETO_FRONT'].cell(i+8,26).hyperlink.location,"'DISPATCH__"+code+"'!A1")
            flows=book['ECON_FLOWS__'+code]
            self.assertEqual(flows.freeze_panes,'I5')
            self.assertEqual(flows['E44'].value,'=SUM(I44:J44)')
            self.assertIn(str(point['metrics']['npv_vs_bau']),flows['E45'].value)
            self.assertEqual(flows['I5'].value,'=$E$10')
            self.assertEqual(flows['J44'].value,'=J37*J43')
            self.assertEqual(flows['J49'].value,'=SUM($I44:J44)')
            self.assertIn('!E50',book['PARETO_FRONT'].cell(i+8,28).value)
            self.assertIn('!E51',book['PARETO_FRONT'].cell(i+8,29).value)
        self.assertAlmostEqual(book['DASHBOARD']['A10'].value,entry['result']['npv'])

    def test_fixed_sizes_no_bau_subhourly_and_independent_dispatch(self):
        p=fixture(hours=6,step=.25,use_bau=False)
        run=model.run(p,log=lambda _:None,dispatch_limit=1)
        book=self.workbook(run)
        tab=book['DISPATCH__N1_P001']
        self.assertEqual(tab.max_row,7)
        self.assertEqual(tab['A3'].value.minute,15)
        self.assertEqual(len(book.sheetnames),8)
        entry=run['results'][0]
        self.assertEqual(len(model.dispatch_year(run,entry['name'],1)['dispatch']),6)
