"""Prepared annual demand only. No conversion, day replication or interpolation on import."""
import io, json, sys, unittest
from datetime import datetime,timedelta
from pathlib import Path

sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'public'))
import openpyxl, project_io


def workbook(headers,rows,title='Profiles',cover=False):
    w=openpyxl.Workbook(write_only=True)
    if cover:
        s=w.create_sheet('Introduction')
        if title=='Grand Total':s.append(['Use annual profiles only.'])
    sh=w.create_sheet(title)
    sh.append(headers)
    for row in rows:sh.append(row)
    buf=io.BytesIO()
    w.save(buf)
    w.close()
    return buf


class AnnualDemandImport(unittest.TestCase):
    def test_partial_year_set_keeps_raw_values_and_never_interpolates(self):
        raw=workbook(['Year 1','Anno 2','Y3','Year 5'],([i,None,i+50,5] for i in range(8760)),cover=True)
        before=raw.getvalue()
        data=project_io.grand_total_preview(raw)
        self.assertEqual((data['year'],data['days'],data['step']),(None,365,1))
        self.assertEqual(data['values'],[list(range(8760)),None,list(range(50,8810)),None,[5]*8760])
        self.assertEqual(before,raw.getvalue())
        json.dumps(data,allow_nan=False)

    def test_all_five_with_half_hour_leap_calendar_and_sheet_selection(self):
        start=datetime(2028,1,1)
        raw=workbook(['Timestamp','Y5','Y4','Year 2','Y1','Anno 3'],
            ([start+timedelta(minutes=30*i),10,4.5,2,0.1,7] for i in range(17568)),title='Grand Total',cover=True)
        data=project_io.grand_total_preview(raw)
        self.assertEqual((data['year'],data['days'],data['step']),(2028,366,.5))
        self.assertEqual(data['values'],[[n]*17568 for n in [.1,2,7,4.5,10]])

    def test_quarter_hour_from_count(self):
        raw=workbook(['y1','Y5'],([10,18] for i in range(35040)))
        data=project_io.grand_total_preview(raw)
        self.assertEqual((data['year'],data['days'],data['step']),(None,365,.25))
        self.assertEqual(data['values'][1:4],[None,None,None])

    def test_local_timestamp_text_and_calendar_end(self):
        for year in [2026,2028]:
            start=datetime(year,1,1)
            raw=workbook(['Timestamp','Y1','Y5'],([(start+timedelta(hours=i)).strftime('%Y-%m-%d %H:%M'),1,5] for i in range(8760)))
            if year==2026:self.assertEqual(project_io.grand_total_preview(raw)['year'],year)
            else:
                with self.assertRaisesRegex(ValueError,'29 February'):project_io.grand_total_preview(raw)

    def test_wrong_inputs_never_silently_replace_provided_series(self):
        dates=['Timestamp','Y1','Y5']
        first=['2026-01-01 00:00',1,5]
        for header,body,reason in [
            (['Year 1','Year 5'],[[1,5]]*24,'typical day'),
            (['Year 1','Y1','Year 5'],[],'twice'),
            (['Y1','Year 2'],[],'Supply Year 1'),
            (['Year 1','Year 5'],[[1,5],[],[1,5]],'Row 3'),
            (['Y1','Y2','Y5'],[[1,None,5],[1,3,5]],'missing the first'),
            (['Y1','Y2','Y5'],[[1,2,5],[1,None,5],[1,3,5]],'blank'),
            (['Y1','Y2','Y5'],[[1,'=2+2',5]],'Recalculate'),
            (['Y1','Y5'],[[1,-1]],'non-negative'),
            (['Y1','Y5'],[[True,5]],'non-negative'),
            (['Y1','Y5'],[[1,2,3]],'without a year heading'),
            (dates,[['2026-01-02 00:00',1,5]],'1 January'),
            (dates,[first,['2026-01-01 00:05',1,5]],'15, 30 or 60'),
            (dates,[first,['2026-01-01 01:00',1,5],['2026-01-01 03:00',1,5]],'expected'),
            (dates,[first,['2026-01-01 01:00',1,5],['2026-01-01 01:00',1,5]],'duplicate'),
        ]:
            with self.subTest(reason=reason):
                with self.assertRaisesRegex(ValueError,reason):
                    project_io.grand_total_preview(workbook(header,body))
        with self.assertRaisesRegex(ValueError,'annual profiles'):
            project_io.grand_total_preview(workbook(['Grand Total'],[[1]],title='Load profile RECAP'))
