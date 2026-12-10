import io,json,unittest,sys,base64
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'public'))
import openpyxl,bridge,project_io

class AnnualTemplate(unittest.TestCase):
    def test_only_timestamps_and_supplied_customers(self):
        data=json.loads(bridge.handle('grand_total_template',json.dumps(dict(year=2026,step=1))))
        source=io.BytesIO(base64.b64decode(data['xlsx']))
        wb=openpyxl.load_workbook(source)
        s=wb['Grand Total']
        self.assertEqual(s.max_row,8761)
        self.assertEqual([c.value for c in s[1]],['Timestamp']+['Year '+str(n) for n in range(1,6)])
        self.assertEqual(s['A8761'].value.isoformat(),'2026-12-31T23:00:00')
        self.assertTrue(all(c.value is None for c in s[2][1:]))
        for i in range(2,8762):
            s.cell(i,2,5)
            s.cell(i,4,12)
            s.cell(i,6,16)
        filled=io.BytesIO();wb.save(filled);wb.close()
        report=project_io.grand_total_preview(filled)
        self.assertEqual(report['year'],2026)
        self.assertEqual([None if x is None else x[0] for x in report['values']],[5,None,12,None,16])

    def test_invalid_interval(self):
        with self.assertRaises(ValueError):
            bridge.handle('grand_total_template',json.dumps(dict(year=2026,step=2)))
