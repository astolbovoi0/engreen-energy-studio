"""Advanced Economics is an optional reporting-currency snapshot."""
import io
import unittest

import openpyxl

from test_relevant_inputs import project
import annual_reports
import model


def entry():
    p=project()
    p['settings'].update(base_currency='USD',display_currency='ZAR',fx_rate=2,
                         fx_date='2026-01-01',fx_source='Test assumption')
    run=model.run(p,log=lambda _:None)['results'][0]
    run['finance_statement']={
        'currency':'ZAR','description':'Project cash flows','notices':['=user text'],
        'periods':[{'year':-1,'label':'Build 1'},{'year':0,'label':'Year 0'},{'year':1,'label':'Year 1'}],
        'kpis':[{'label':'Project NPV','value':120,'unit':''},
                {'label':'Project IRR','value':.12,'unit':'%'},
                {'label':'Equity IRR','value':None,'unit':'%'}],
        'sections':[{'name':'Project cash flow','note':'After tax','lines':[
            {'label':'Project cash flow','unit':'','total':True,'values':[-100,0,220]},
            {'label':'DSCR','unit':'×','total':False,'values':[None,None,1.35]},
        ]}],
    }
    return run


def book(run,kind='combined'):
    return openpyxl.load_workbook(io.BytesIO(annual_reports.export(run,kind)))


class StatementExport(unittest.TestCase):
    def test_combined_preserves_display_values_and_periods(self):
        run=entry()
        wb=book(run)
        self.assertIn('Cash Flow',wb.sheetnames)
        ws=wb['Financial Statement']
        data={row[0].value:row[1:] for row in ws.iter_rows(min_col=2)}
        self.assertEqual(ws.freeze_panes,'D3')
        self.assertEqual(data['Project NPV'][0].value,'ZAR')
        self.assertEqual(data['Project NPV'][1].value,120)
        self.assertEqual(data['Project IRR'][1].value,.12)
        self.assertEqual(data['Project IRR'][1].number_format,'0.00%')
        self.assertIsNone(data['Equity IRR'][1].value)
        self.assertEqual([cell.value for cell in data['Project cash flow'][1:]],[-100,0,220])
        initial=data['Project cash flow'][1]
        self.assertEqual(initial.font.color.rgb[-6:],'000000')
        self.assertNotIn('[Red]',initial.number_format)
        self.assertEqual([cell.value for cell in data['DSCR'][1:]],[None,None,1.35])
        self.assertTrue(any([c.value for c in row]==['Build 1','Year 0','Year 1']
                            for row in ws.iter_rows(min_col=4)))
        self.assertTrue(all(c.data_type!='f' for row in ws for c in row))

    def test_no_extra_sheet_for_basic_or_energy(self):
        run=entry()
        self.assertNotIn('Financial Statement',book(run,'energy').sheetnames)
        del run['finance_statement']
        self.assertNotIn('Financial Statement',book(run).sheetnames)

    def test_incomplete_or_wrong_currency_statements_are_rejected(self):
        for field,value in [('currency','USD'),('periods',[])]:
            with self.subTest(field=field),self.assertRaisesRegex(ValueError,'matching currency'):
                run=entry()
                run['finance_statement'][field]=value
                book(run)
        run=entry()
        run['finance_statement']['sections'][0]['lines'][0]['values'].pop()
        with self.assertRaisesRegex(ValueError,'missing an annual value'):
            book(run)
