"""System Autonomy in the global workbook, including all exported designs."""
import io
import unittest

import openpyxl

from test_grid_charging import sample
import flex_report
import model


def workbook(diesel=False, sunshine=False, second_design=False):
    p = sample(use_battery_grid=False, initial_soc=100, grid_charge_enabled=False,
               grid_mode='Always available')
    p['autonomy'] = dict(enabled=True, day='Average', year=1, scope='Total',
                         minimum=0, include_diesel=diesel, tank=100, fill=100)
    if sunshine:
        for row in p['profiles'][3:]:
            row['pv_capacity_factor'] = 1
    run = model.run(p, log=lambda _: None)
    entry = run['results'][0]
    if second_design:
        sizes = entry['result']['sizes']
        entry['search']['pareto'] = dict(points=[
            dict(id='first', sizes=sizes, feasible=True),
            dict(id='second', sizes=dict(sizes, battery=30, power=15), feasible=True)])
    data = flex_report.export(run['project'], entry, log=lambda _: None)
    return openpyxl.load_workbook(io.BytesIO(data))


class AutonomyExportTests(unittest.TestCase):
    def test_numeric_results_and_navigation_for_each_design(self):
        book = workbook(second_design=True)
        summary, starts = book['SYSTEM_AUTONOMY'], book['SYSTEM_AUTONOMY_24H']
        self.assertEqual(book['DASHBOARD']['I27'].hyperlink.location, "'SYSTEM_AUTONOMY'!A1")
        self.assertIn('media', book['DASHBOARD']['I27'].value)
        self.assertEqual(starts.max_row, 49)
        for index, expected in enumerate((2, 3)):
            row, first = index+2, index*24+2
            code = f'N1_P00{index+1}'
            self.assertEqual(summary[f'A{row}'].hyperlink.location, f"'SYSTEM_AUTONOMY_24H'!A{first}")
            self.assertEqual(summary[f'B{row}'].value, 'Solo KPI')
            self.assertEqual(summary[f'D{row}'].value, expected)
            self.assertEqual(summary[f'E{row}'].value, expected)
            self.assertEqual(summary[f'G{row}'].value, 100)
            self.assertEqual(summary[f'H{row}'].value, 'Escluso')
            self.assertIsNone(summary[f'O{row}'].value)
            for h in range(24):
                r = first+h
                self.assertEqual(starts[f'A{r}'].value, code)
                self.assertEqual(starts[f'A{r}'].hyperlink.location, f"'SYSTEM_AUTONOMY'!A{row}")
                self.assertEqual(starts[f'B{r}'].value, f'{h:02d}:00')
                self.assertEqual(starts[f'C{r}'].value, expected)
                self.assertEqual(starts[f'E{r}'].value, 'Sì' if h+expected>24 else 'No')
                self.assertIsNone(starts[f'I{r}'].value)
        self.assertEqual(book['DISPATCH__N1_P001'].max_row, 25)

    def test_24_hour_cap_preserves_numbers_in_excel(self):
        book = workbook(diesel=True)
        summary, starts = book['SYSTEM_AUTONOMY'], book['SYSTEM_AUTONOMY_24H']
        for cell in (summary['D2'], summary['E2'], starts['C25']):
            self.assertEqual(cell.value, 24)
            self.assertIn('>24 h', cell.number_format)
        self.assertEqual(summary['H2'].value, 'Incluso')
        self.assertEqual(summary['I2'].value, 24)
        self.assertGreater(starts['I2'].value, 0)
        self.assertIn('>24 h', book['DASHBOARD']['I27'].value)

    def test_capped_mean_with_a_shorter_minimum(self):
        book = workbook(sunshine=True)
        summary, starts = book['SYSTEM_AUTONOMY'], book['SYSTEM_AUTONOMY_24H']
        durations = [c.value for c in starts['C'][1:]]
        self.assertEqual(summary['I2'].value, 2)
        self.assertEqual(summary['D2'].value, min(durations))
        self.assertNotIn('>24 h', summary['D2'].number_format)
        self.assertAlmostEqual(summary['E2'].value, sum(durations)/24)
        self.assertIn('≥', summary['E2'].number_format)
