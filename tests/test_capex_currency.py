"""Additional CAPEX prices use calculation currency until reporting."""
import copy
import sys
import unittest
from pathlib import Path

sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'public'))
import currency_inputs
import model
from test_currency_inputs import project


def quoted_project():
    # PV is quoted in EUR at 2 USD/EUR. All additional prices are already
    # USD. The reporting currency is GBP at 0.8 GBP/USD.
    p=project()
    p['capex_lines']=[
        dict(id='a',label='Freight',component='other',basis='fixed',quantity=2,rate=50,enabled=True),
        dict(id='b',label='Mounts',component='pv',basis='unit',quantity=1,rate=25,enabled=True),
        dict(id='c',label='Design',component='pv',basis='percent',quantity=1,rate=5,enabled=True),
        dict(id='d',label='Spare',component='pv',basis='fixed',quantity=1,rate=30,enabled=False),
    ]
    return p


class CapexCurrencyTests(unittest.TestCase):
    def test_source_currency_only_applies_to_base_quote(self):
        p=quoted_project()
        p['settings']['display_currency']='USD'
        expected=copy.deepcopy(p['capex_lines'])
        reported=currency_inputs.report_result(dict(project=p,results=[]))['project']
        self.assertEqual(reported['settings']['capex_pv'],200)
        self.assertEqual(reported['capex_lines'],expected)

    def test_report_converts_costs_and_percent_base_but_preserves_physical_quantities(self):
        original=model.run(quoted_project(),log=lambda _:None)
        before=copy.deepcopy(original)
        report=currency_inputs.report_result(original)
        self.assertEqual(original,before)
        run=report['results'][0]
        for editable in [report['project'],run['inputs']]:
            self.assertEqual([row['rate'] for row in editable['capex_lines']],[40,20,5,24])
            self.assertEqual([row['quantity'] for row in editable['capex_lines']],[2,1,1,1])
            self.assertFalse(editable['capex_lines'][3]['enabled'])
        converted=run['result']['boq']
        self.assertEqual(converted['base_gross'],640)
        self.assertEqual(converted['gross'],836)
        rows=converted['capex_lines']
        self.assertEqual([(row['quantity'],row['rate'],row['cost']) for row in rows],
                         [(2,40,80),(4,20,80),(720,5,36)])
        self.assertEqual(converted['base_gross']+sum(row['cost'] for row in rows),converted['gross'])
        self.assertEqual(currency_inputs.report_result(report),report)
        rerun=model.run(report['project'],log=lambda _:None)['results'][0]['result']['boq']
        self.assertEqual(rerun['capex_lines'],rows)
        self.assertEqual(rerun['gross'],converted['gross'])

    def test_shared_budget_variants_convert_base_and_additional_rates_once(self):
        p=quoted_project()
        p['scenarios'][0]['run_without_budget']=True
        p['settings']['study']='Optimize'
        p['components']['pv'].update(optimize=True,min=0,max=6)
        original=model.run(p,log=lambda _:None)
        report=currency_inputs.report_result(original)
        self.assertEqual(len(report['results']),2)
        for source,run in zip(original['results'],report['results']):
            self.assertEqual(run['inputs']['settings']['capex_pv'],160)
            self.assertEqual([row['rate'] for row in run['inputs']['capex_lines']],[40,20,5,24])
            self.assertEqual([row['rate'] for row in run['result']['boq']['capex_lines']],[40,20,5])
            for scope in ['result','bau']:
                self.assertAlmostEqual(run[scope]['boq']['gross'],source[scope]['boq']['gross']*.8)
                self.assertAlmostEqual(run[scope]['financial']['net_capex'],source[scope]['financial']['net_capex']*.8)


if __name__=='__main__':unittest.main()
