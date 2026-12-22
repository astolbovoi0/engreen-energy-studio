"""One replay per Pareto design, validated against every original operating year."""
import io
import json
from pathlib import Path
from unittest.mock import patch
import unittest

import openpyxl
from test_pareto import project
import bridge
import flex_report
import model


def study(limit=None):
    p = project()
    p['settings'].update(life=3, annual_state_mode='Continuous',
                         base_currency='USD', display_currency='ZAR', fx_rate=2,
                         fx_source='Test rate', fx_date='2026-01-01')
    p['years'] = [dict(p['years'][0], year=n) for n in range(1, 4)]
    return model.run(p, log=lambda _: None, dispatch_limit=limit)


class ParetoArchive(unittest.TestCase):
    def test_raw_states_work_for_full_and_windowed_runs(self):
        for limit in (None, 1):
            with self.subTest(limit=limit):
                run = study(limit)
                entry = run['results'][0]
                before = json.dumps(entry, sort_keys=True)
                designs = []
                data = flex_report.export(run['project'], entry, log=lambda _: None, archive_designs=designs)
                self.assertEqual(before, json.dumps(entry, sort_keys=True))
                book = openpyxl.load_workbook(io.BytesIO(data))
                front = entry['search']['pareto']['points']
                self.assertEqual(len(designs), len(front))
                self.assertGreater(len(front), 1)
                p, groups, calendars = flex_report._context(run['project'], entry)
                for i, design in enumerate(designs, 1):
                    code, result = design['code'], design['result']
                    self.assertEqual(code, 'N1_P%03d' % i)
                    self.assertEqual(result['sizes'], front[i-1]['sizes'])
                    self.assertEqual(result['dispatch'], [])
                    self.assertEqual(len(result['financial']['years']), 3)
                    self.assertAlmostEqual(book['PARETO_FRONT'].cell(i+8, 7).value, 2*result['npv'])
                    expected = model.evaluate(p, result['sizes'], groups, calendars, entry.get('bau'), True)
                    self.assertAlmostEqual(result['npv'], expected['npv'])
                    replay = dict(run, results=[dict(entry, result=result)])
                    for year in range(1, 4):
                        dispatch = model.dispatch_year(replay, entry['name'], year)['dispatch']
                        self.assertEqual(dispatch, [row for row in expected['dispatch'] if row['year'] == year])
                book.close()

    def test_only_saved_front_members_get_folders_and_binary_dispatch(self):
        run = study()
        entry = run['results'][0]
        # Retain two original points and an infeasible diagnostic. The manual
        # selection outside the front remains available in the global workbook.
        others = [p for p in entry['search']['pareto']['points'] if p['sizes'] != entry['result']['sizes']]
        entry['search']['pareto']['points'] = [others[0], dict(others[1], feasible=False), others[2]]
        with patch.object(Path, 'write_bytes') as write, patch('builtins.print'):
            payload = dict(project=run['project'], entry=entry, pareto_archive=True)
            out = json.loads(bridge.handle('global_report', json.dumps(payload)))
            self.assertEqual([d['code'] for d in out['designs']], ['N1_P001', 'N1_P003'])
            self.assertTrue(write.call_args.args[0].startswith(b'PK'))
            replay = dict(run, dispatch_window={'year': 3}, results=[dict(entry, result=out['designs'][1]['result'])])
            packet = dict(result=replay, scenario=entry['name'], year=3, archive_binary=True)
            self.assertEqual(bridge.handle('dispatch_export', json.dumps(packet)), '{}')
            book = openpyxl.load_workbook(io.BytesIO(write.call_args.args[0]))
            self.assertIn('Dispatch 3', book.sheetnames)
            book.close()
            entry['search']['pareto']['points'] = []
            with self.assertRaisesRegex(ValueError, 'no feasible Pareto'):
                bridge.handle('global_report', json.dumps(payload))
