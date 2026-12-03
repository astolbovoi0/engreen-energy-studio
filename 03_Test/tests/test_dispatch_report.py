"""Readability and lossless dispatch export, including subhourly intervals."""
import base64
import contextlib
import copy
import io
import json
import sys
import unittest
import zipfile
from datetime import datetime
from pathlib import Path
from xml.etree import ElementTree as ET

import openpyxl

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'public'))
import bridge
import dispatch_report


def fixture():
    row = dict(
        year=1, profile='Load profile', source_row=7,
        timestamp='2027-01-01 00:00:00', raw_load=100.123456789,
        load=100.123456789, bus_load=104.12839506056, pv=20,
        pv_to_load=20, charge=0, discharge=25.123456789, grid=59.00493827156,
        diesel=0, export=0, curtail=0, unserved=0, served=100.123456789,
        priority=60, priority_unserved=0, soc_start=150, soc_end=143.5,
        grid_available=1, outage_step=0, diesel_ready=0, diesel_start_command=0,
        diesel_startup_h=0, diesel_running_h=0, diesel_islanded_h=0,
        diesel_delay_remaining_h=0, diesel_to_load=0, diesel_to_battery=0,
        pv_charge=0, startup_priority_unserved_kWh=0,
        startup_nonpriority_unserved_kWh=0, startup_battery_discharge_kWh=0,
        grid_price=.28, export_price=0, hh=0, business=0, anchor=0,
    )
    outage = dict(row, timestamp='2027-01-01 00:15:00', source_row=8,
                  grid_available=0, outage_step=1, grid=0, diesel_startup_h=5/60,
                  diesel_running_h=10/60, startup_battery_discharge_kWh=2.5,
                  diesel_to_load=55.00493827156, unserved=4, priority_unserved=None)
    settings = {'name': 'Sample plant', 'step': .25, 'base_currency': 'USD',
                'distribution_loss': .04, 'life': 1}
    return {'version': 2, 'project': {'settings': settings}, 'results': [{
        'name': 'Base', 'inputs': {'settings': settings},
        'result': {'dispatch': [row, outage]},
        'bau': {'dispatch': [dict(row, load=999999)]},
    }]}


def saved(run, **kwargs):
    report = dispatch_report.export_dispatch(run, **kwargs)
    return report, openpyxl.load_workbook(io.BytesIO(report['xlsx']))


class DispatchExportTests(unittest.TestCase):
    def test_numeric_dates_units_and_source_values_survive(self):
        run = fixture()
        original = copy.deepcopy(run)
        report, book = saved(run, scenario='Base')
        self.addCleanup(book.close)
        self.assertEqual(report['row_count'], 2)
        self.assertEqual(report['filename'], 'Sample_plant_Base_dispatch.xlsx')
        self.assertEqual(book.sheetnames, ['Dispatch 1', 'Dettagli 1', 'Guida'])
        sheet = book['Dispatch 1']
        self.assertEqual(sheet['C8'].value, datetime(2027, 1, 1))
        self.assertEqual(sheet['C9'].value, datetime(2027, 1, 1, 0, 15))
        self.assertEqual(sheet['C8'].data_type, 'd')
        self.assertEqual(sheet['E8'].value, run['results'][0]['result']['dispatch'][0]['load'])
        self.assertEqual(sheet['E8'].data_type, 'n')
        self.assertEqual(sheet['E8'].number_format, dispatch_report.NUMBER_FORMAT)
        self.assertEqual(sheet['D8'].value, 1)
        self.assertEqual(sheet['D9'].value, 0)
        self.assertEqual(sheet['L8'].value, 0)
        self.assertIsNone(sheet['L9'].value)
        self.assertEqual(sheet['E7'].value, 'Carico richiesto\n(kW)')
        self.assertEqual(sheet['N7'].value, 'Energia BESS iniziale\n(kWh)')
        details = book['Dettagli 1']
        columns = {cell.value: cell.column for cell in details[7] if cell.value}
        self.assertAlmostEqual(details.cell(9, columns['Tempo di avviamento diesel\n(h)']).value, 5/60)
        self.assertEqual(details.cell(9, columns['Energia BESS erogata in avvio\n(kWh)']).value, 2.5)
        self.assertEqual(details.cell(9, columns['Data e ora originali']).value, '2027-01-01 00:15:00')
        self.assertEqual(run, original)

    def test_filters_panes_band_print_and_blackout_highlight(self):
        _, book = saved(fixture())
        self.addCleanup(book.close)
        main = book['Dispatch 1']
        self.assertEqual(main.freeze_panes, 'D8')
        self.assertEqual(main.auto_filter.ref, 'B7:O9')
        self.assertEqual(main.print_title_rows, '$1:$7')
        self.assertIn('$B$2:$O$9', str(main.print_area))
        self.assertEqual(main.page_setup.orientation, 'landscape')
        self.assertEqual(main.page_setup.fitToWidth, 1)
        self.assertEqual(main.page_setup.fitToHeight, 0)
        self.assertTrue(main.sheet_properties.pageSetUpPr.fitToPage)
        self.assertFalse(main.sheet_view.showGridLines)
        self.assertGreaterEqual(main.column_dimensions['C'].width, 21)
        self.assertTrue(main['L7'].alignment.wrap_text)
        self.assertGreaterEqual(main.row_dimensions[7].height, 50)
        self.assertNotEqual(main['E8'].fill.fgColor.rgb, main['E9'].fill.fgColor.rgb)
        ranges = list(main.conditional_formatting)
        self.assertEqual(str(ranges[0].sqref), 'B8:O9')
        self.assertEqual(main.conditional_formatting[ranges[0]][0].formula, ['AND($D8<>"",$D8=0)'])

    def test_extra_columns_missing_data_and_formula_injection(self):
        run = fixture()
        selected = run['results'][0]
        selected['name'] = '=2+2'
        selected['inputs']['settings']['name'] = '=HYPERLINK("https://example.com","x")'
        row = selected['result']['dispatch'][0]
        row['profile'] = '=1+1'
        row['future_signal'] = 7.654321
        row['source_note'] = '@SUM(A1:A3)'
        row['timestamp'] = '2027-01-01T00:00:00+02:00'
        _, book = saved(run, scenario='=2+2')
        self.addCleanup(book.close)
        details = book['Dettagli 1']
        headers = {cell.value: cell.column for cell in details[7] if cell.value}
        self.assertEqual(details.cell(8, headers['Profilo']).value, '=1+1')
        self.assertEqual(details.cell(8, headers['Profilo']).data_type, 's')
        self.assertEqual(details.cell(8, headers['Future signal']).value, 7.654321)
        self.assertIsNone(details.cell(9, headers['Future signal']).value)
        self.assertEqual(details.cell(8, headers['Data e ora originali']).value, row['timestamp'])
        self.assertEqual(details['C8'].value, datetime(2027, 1, 1))
        self.assertEqual(book['Guida']['C6'].value, '=2+2')
        for sheet in book:
            for cells in sheet:
                self.assertFalse(any(cell.data_type == 'f' for cell in cells))

    def test_multiple_years_and_row_limit_preserve_all_intervals(self):
        run = fixture()
        original = run['results'][0]['result']['dispatch']
        rows = [original[0], original[1], dict(original[0], source_row=9),
                dict(original[0], year=2), dict(original[1], year=2)]
        run['results'][0]['result']['dispatch'] = rows
        report, book = saved(run, max_rows_per_sheet=2)
        self.addCleanup(book.close)
        self.assertEqual(report['row_count'], 5)
        names = [name for name in book.sheetnames if name.startswith('Dispatch')]
        self.assertEqual(names, ['Dispatch 1 (1)', 'Dispatch 1 (2)', 'Dispatch 2'])
        self.assertEqual(sum(book[name].max_row - 7 for name in names), 5)
        self.assertEqual(book['Dispatch 2']['B8'].value, 2)
        self.assertEqual(book['Dispatch 2']['C8'].value, book['Dispatch 1 (1)']['C8'].value)
        self.assertEqual(sum(book[name].max_row - 7 for name in book.sheetnames if name.startswith('Dettagli')), 5)

    def test_bridge_selects_only_requested_scenario_and_emits_xlsx(self):
        run = fixture()
        alternative = copy.deepcopy(run['results'][0])
        alternative['name'] = 'Alternative'
        alternative['result']['dispatch'][0]['load'] = 321
        run['results'].append(alternative)
        with contextlib.redirect_stdout(io.StringIO()) as progress:
            report = json.loads(bridge.handle('dispatch_export', json.dumps({'result': run, 'scenario': 'Alternative'})))
        content = base64.b64decode(report['xlsx'])
        book = openpyxl.load_workbook(io.BytesIO(content))
        self.addCleanup(book.close)
        self.assertEqual(book['Dispatch 1']['E8'].value, 321)
        self.assertEqual(report['scenario'], 'Alternative')
        self.assertEqual(report['row_count'], 2)
        self.assertIn('__ENGREEN_PROGRESS__', progress.getvalue())
        with zipfile.ZipFile(io.BytesIO(content)) as archive:
            ns = {'m': 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'}
            tree = ET.fromstring(archive.read('xl/worksheets/sheet1.xml'))
            self.assertEqual(tree.find('m:autoFilter', ns).attrib['ref'], 'B7:O9')
            self.assertIsNone(tree.find('.//m:f', ns))

    def test_empty_or_ambiguous_dispatch_is_not_a_blank_success(self):
        run = fixture()
        run['results'].append(copy.deepcopy(run['results'][0]))
        with self.assertRaisesRegex(ValueError, 'Select the scenario'):
            dispatch_report.export_dispatch(run)
        with self.assertRaisesRegex(ValueError, 'ambiguous'):
            dispatch_report.export_dispatch(run, 'Base')
        run = fixture()
        run['results'][0]['result']['dispatch'] = []
        with self.assertRaisesRegex(ValueError, 'no saved dispatch'):
            dispatch_report.export_dispatch(run)


if __name__ == '__main__':
    unittest.main()
