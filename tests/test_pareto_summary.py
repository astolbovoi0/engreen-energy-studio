"""Original frontier membership and ZIP codes survive global Excel export."""
import io
import unittest

import openpyxl
from test_grid_charging import sample
import flex_report
import model


class ParetoSummary(unittest.TestCase):
    def workbook(self, saved, rows=None, method='Full horizon'):
        run = model.run(sample(), log=lambda _: None, dispatch_limit=1)
        entry = run['results'][0]
        sizes = entry['result']['sizes']
        points = [dict(id=f'pareto-{i}', sizes=dict(sizes, pv=pv), feasible=ok)
                  for i, (pv, ok) in enumerate(saved, 1)]
        search = entry['search']
        search['pareto'] = dict(points=points, sizing_method=method)
        if rows is not None:
            search['candidate_rows_v1'] = [
                [full, pv, *[sizes[key] for key in model.KEYS[1:]], 0, 0,
                 True, 0, -100, None, None, 0, 0, 100, 'NO_BAU_REFERENCE']
                for full, pv in rows]
        data = flex_report.export(run['project'], entry, log=lambda _: None)
        return openpyxl.load_workbook(io.BytesIO(data))

    def test_selected_manual_design_is_linked_but_not_on_front(self):
        book = self.workbook([(10, True)], [(1, 10), (0, 10), (1, 15)])
        candidates, front = book['CANDIDATES'], book['PARETO_FRONT']
        self.assertEqual([c.value for c in candidates['Q'][1:]], [True, False, False, False])
        self.assertEqual(candidates['U2'].value, 'N1_P001')
        self.assertEqual(candidates['U5'].value, 'N1_P002')
        self.assertTrue(candidates['T5'].value)
        self.assertEqual(front['Y9'].value, 1)
        self.assertEqual(front['Y10'].value, 4)
        self.assertIn('Fuori fronte', front['W10'].value)
        self.assertIn('ZIP Pareto', front['A7'].value)
        self.assertEqual(candidates['U2'].hyperlink.location, "'ECON_FLOWS__N1_P001'!A1")

    def test_quick_uses_screening_row_once(self):
        book = self.workbook([(20, True)], [(0, 20), (1, 20)], 'Representative year')
        self.assertTrue(book['CANDIDATES']['Q2'].value)
        self.assertFalse(book['CANDIDATES']['Q3'].value)
        self.assertEqual(book['PARETO_FRONT']['Y9'].value, 1)

    def test_diagnostics_without_candidate_history_are_not_pareto_designs(self):
        book = self.workbook([(20, False)])
        self.assertFalse(book['CANDIDATES']['Q2'].value)
        self.assertIn('Diagnostica', book['PARETO_FRONT']['W9'].value)
        self.assertNotIn('ZIP', book['PARETO_FRONT']['A7'].value)
