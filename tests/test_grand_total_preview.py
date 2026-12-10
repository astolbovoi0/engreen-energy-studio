import datetime, io, sys, unittest
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'public'))
import openpyxl, project_io


def sample(choice=2,gap=False,wrong_hour=False):
    w=openpyxl.Workbook()
    sh=w.active
    sh.title='Load profile RECAP'
    sh['AF5']='Daily energy (Wh/d)'
    w.create_sheet('Supply')['AG1']=choice
    w.create_sheet('Output for BusPlan')['H41']=2027
    for j in range(24):
        sh.cell(5,7+j,datetime.time(j))
    if wrong_hour:sh['G5']=datetime.time(2)
    for number,wh in [(36,1000),(71,1200),(106,2000),(141,2500)]:
        sh.cell(number,5,'Grand Total')
        for j in range(24):
            if not (gap and number==71 and j==2):sh.cell(number,7+j,wh+j)
    sh['AG36']=8200
    sh['AG106']=16400
    raw=io.BytesIO()
    w.save(raw)
    w.close()
    return raw


class GrandTotalInput(unittest.TestCase):
    def test_selected_endpoints(self):
        for choice,start,end in [(1,1000,2000),(2,1200,2500)]:
            raw=sample(choice)
            before=raw.getvalue()
            result=project_io.grand_total_preview(raw)
            self.assertEqual(result['operation_year'],2027)
            self.assertEqual(result['reference'],[8200,16400])
            self.assertEqual(result['first'],list(range(start,start+24)))
            self.assertEqual(result['last'],list(range(end,end+24)))
            self.assertEqual(raw.getvalue(),before)

    def test_reject_gaps_or_unrecognised_source(self):
        for options in [dict(choice=3),dict(gap=True),dict(wrong_hour=True)]:
            with self.assertRaises(ValueError):project_io.grand_total_preview(sample(**options))
