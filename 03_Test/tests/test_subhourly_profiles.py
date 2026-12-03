"""Full-year subhourly import, dispatch, economics and calendar regression tests."""
import copy
import io
import sys
import unittest
from datetime import datetime, timedelta
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'public'))
import model
import project_io
import dispatch_report
import openpyxl
from test_relevant_inputs import project
from test_diesel_phases import fixture as diesel_project


def annual_project(step, year=2027, import_csv=False):
    p = project()
    p['settings'].update(step=step, period_mode='Full year', prices='Profile', use_bau=True)
    p['bau_components']['grid']['fixed'] = 100
    start, end = datetime(year, 1, 1), datetime(year + 1, 1, 1)
    count = round((end - start).total_seconds() / (step * 3600))
    p['profiles'] = [dict(
        profile='Base', timestamp=(start + timedelta(hours=i * step)).isoformat(sep=' '),
        load_kWh=(10 + int(i * step) % 24) * step,
        grid_price=(10 + int(i * step) % 24) / 100, export_price=0,
    ) for i in range(count)]
    if import_csv:
        text = 'timestamp;load_kWh;grid_price;export_price\n' + ''.join(
            f"{r['timestamp']};{r['load_kWh']};{r['grid_price']};0\n" for r in p['profiles'])
        parsed = project_io.parse_import(io.BytesIO(text.encode()), 'quarter-hour.csv', dict(
            header_row=1, delimiter='semicolon', decimal='dot', profile_name='Base',
            mapping={'timestamp': 0, 'load_kWh': 1, 'grid_price': 2, 'export_price': 3}))
        if parsed['summary']['inferred_step'] != step:
            raise AssertionError('The CSV importer did not infer the original resolution.')
        p['profiles'] = parsed['profiles']
    return p


class SubhourlyProfilesTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.runs = {}
        for step in (1, .5, .25):
            p = annual_project(step, import_csv=step == .25)
            cls.runs[step] = model.run(p, log=lambda _: None)['results'][0]

    def test_full_year_equivalent_energy_costs_and_bau_at_all_resolutions(self):
        expected_energy = 365 * sum(10 + hour for hour in range(24))
        expected_cost = 365 * sum((10 + hour) ** 2 / 100 for hour in range(24))
        for step, entry in self.runs.items():
            with self.subTest(step=step):
                result, bau = entry['result'], entry['bau']
                rows = result['dispatch']
                self.assertEqual(len(rows), round(8760 / step))
                self.assertEqual(len(bau['dispatch']), len(rows))
                self.assertEqual(rows[0]['timestamp'], '2027-01-01 00:00:00')
                self.assertEqual(datetime.fromisoformat(rows[-1]['timestamp']) + timedelta(hours=step), datetime(2028, 1, 1))
                self.assertEqual(rows[-1]['source_row'], len(rows) + 6)
                self.assertEqual(result['annual'][0]['sample_hours'], 8760)
                self.assertEqual(result['annual'][0]['factor'], 1)
                self.assertEqual(result['annual'][0]['load'], expected_energy)
                self.assertEqual(result['annual'][0]['grid'], expected_energy)
                self.assertAlmostEqual(result['annual'][0]['grid_cost'], expected_cost, places=6)
                self.assertAlmostEqual(result['financial']['years'][0]['grid_cost'], expected_cost, places=6)
                self.assertEqual(rows[0]['raw_load'], 10, 'Interval kWh must be divided by the actual step.')
                self.assertEqual(result['npv'], 0, 'Identical candidate and BAU must have zero incremental NPV.')
                self.assertEqual(result['annual'], bau['annual'])
        first = self.runs[1]['result']['financial']['npv']
        for entry in self.runs.values():
            self.assertAlmostEqual(entry['result']['financial']['npv'], first, places=6)

    def test_leap_year_keeps_all_35136_intervals_and_8784_hours(self):
        p = annual_project(.25, 2028)
        entry = model.run(p, log=lambda _: None)['results'][0]['result']
        self.assertEqual(len(entry['dispatch']), 35136)
        self.assertEqual(entry['dispatch'][-1]['timestamp'], '2028-12-31 23:45:00')
        self.assertEqual(entry['annual'][0]['factor'], 1)
        self.assertEqual(entry['annual'][0]['sample_hours'], 8784)
        self.assertEqual(entry['annual'][0]['load'], 366 * sum(10 + hour for hour in range(24)))
        self.assertEqual(sum(r['timestamp'].startswith('2028-02-29') for r in entry['dispatch']), 96)

    def test_quarter_hour_optimization_uses_the_complete_year_and_same_bau(self):
        p = annual_project(.25)
        p['settings'].update(study='Optimize', objective='Max NPV', search_method='Complete search',
            pv_size_step=1, pv_mode='AC factor', investment_mode='Preliminary component costs',
            capex_pv=100, capex_battery=0, capex_power=0, capex_diesel=0, capex_grid=0, capex_other=0,
            grant_other=0, community_contribution=0)
        p['configuration']['components']['pv'] = True
        for component in p['components'].values():
            component.update(optimize=False, om=0, grant=0, replacement_pct=0, residual=0)
        p['components']['pv'].update(fixed=0, optimize=True, min=0, max=2)
        for i, row in enumerate(p['profiles']):
            row['pv_capacity_factor'] = .5 if 8 <= int(i * .25) % 24 < 16 else 0
        entry = model.run(p, log=lambda _: None)['results'][0]
        self.assertTrue(entry['search']['complete'])
        self.assertEqual(entry['search']['evaluations'], 3)
        self.assertEqual(entry['result']['sizes']['pv'], 2)
        self.assertEqual(len(entry['result']['dispatch']), 35040)
        self.assertEqual(len(entry['bau']['dispatch']), 35040)
        self.assertEqual(entry['result']['annual'][0]['pv'], 365 * 8)
        expected_savings = 365 * sum((10 + hour) / 100 for hour in range(8, 16))
        self.assertAlmostEqual(entry['bau']['annual'][0]['grid_cost'] - entry['result']['annual'][0]['grid_cost'], expected_savings, places=6)
        expected_npv = expected_savings / (1 + p['years'][0]['discount'] / 100) - 200
        self.assertAlmostEqual(entry['result']['npv'], expected_npv, places=6)

    def test_calendar_errors_after_row_8760_are_not_ignored(self):
        p = annual_project(.25)
        for index in (9000, 35039):
            bad = copy.deepcopy(p)
            bad['profiles'][index]['timestamp'] = bad['profiles'][index - 1]['timestamp']
            with self.subTest(index=index), self.assertRaisesRegex(ValueError, 'duplicate timestamp or interval gap'):
                model.validate(bad)
        bad = copy.deepcopy(p)
        bad['profiles'].pop(30000)
        with self.assertRaisesRegex(ValueError, 'duplicate timestamp or interval gap'):
            model.validate(bad)
        bad = copy.deepcopy(p)
        bad['profiles'].pop()
        with self.assertRaisesRegex(ValueError, 'not a full year'):
            model.validate(bad)

    def test_quarter_hour_full_year_excel_import_and_dispatch_export_keep_every_row(self):
        source = annual_project(.25)
        book = openpyxl.Workbook(write_only=True)
        sheet = book.create_sheet('Measured')
        sheet.append(['timestamp', 'load_kWh'])
        for row in source['profiles']:
            sheet.append([datetime.fromisoformat(row['timestamp']), row['load_kWh']])
        binary = io.BytesIO()
        book.save(binary)
        parsed = project_io.parse_import(binary, 'quarter-hour.xlsx', dict(
            sheet='Measured', header_row=1, profile_name='Base', mapping={'timestamp': 0, 'load_kWh': 1}))
        self.assertEqual(len(parsed['profiles']), 35040)
        self.assertEqual(parsed['summary']['inferred_step'], .25)
        self.assertEqual(parsed['profiles'][-1]['timestamp'], '2027-12-31 23:45:00')
        self.assertEqual(sum(r['load_kWh'] for r in parsed['profiles']), 188340)

        entry = self.runs[.25]
        run = dict(project=source, results=[entry])
        report = dispatch_report.export_dispatch(run)
        self.assertEqual(report['row_count'], 35040)
        exported = openpyxl.load_workbook(io.BytesIO(report['xlsx']), read_only=True, data_only=True)
        try:
            self.assertEqual([name for name in exported.sheetnames if name.startswith('Dispatch')], ['Dispatch 1'])
            count, last = 0, None
            for record in exported['Dispatch 1'].iter_rows(min_row=8, values_only=True):
                count += 1
                last = record
            self.assertEqual(count, 35040)
            self.assertEqual(last[2], datetime(2027, 12, 31, 23, 45))
            self.assertEqual(last[4], 33)
        finally:
            exported.close()

    def test_pvgis_interval_overlap_preserves_energy_at_quarter_hour_timezone(self):
        start = datetime(2027, 1, 1)
        factors = [(hour % 5) / 10 for hour in range(25)]
        data = {'outputs': {'hourly': [dict(
            time=(start + timedelta(hours=i)).strftime('%Y%m%d:%H%M'), P=factor * 1000,
        ) for i, factor in enumerate(factors)]}}
        expected = factors[0] * .75 + sum(factors[1:24]) + factors[24] * .25
        for step in (1, .5, .25):
            p = project()
            p['settings'].update(step=step, utc_offset=5.75)
            p['profiles'] = [dict(profile='Base', timestamp=(start + timedelta(hours=6 + i * step)).isoformat(sep=' '), load_kW=1)
                             for i in range(round(24 / step))]
            result = project_io.apply_pvgis(p, data, 'test-fixture')
            with self.subTest(step=step):
                self.assertAlmostEqual(sum(r['pv_capacity_factor'] * step for r in result['profiles']), expected)
                self.assertEqual(result['sources'][-1]['leap_fills'], 0)

    def test_five_minute_diesel_startup_is_not_rounded_to_a_whole_interval(self):
        for step in (1, .5, .25):
            p = diesel_project(hours=round(1 / step), step=step, startup_load_scope='All load')
            p['components']['battery']['fixed'] = 0
            result = model.run(p, log=lambda _: None)['results'][0]['result']
            rows = result['dispatch']
            with self.subTest(step=step):
                self.assertAlmostEqual(sum(r['unserved'] * step for r in rows), 10 * 5 / 60)
                self.assertAlmostEqual(sum(r['diesel'] * step for r in rows), 10 * 55 / 60)
                self.assertAlmostEqual(rows[0]['diesel_startup_h'], 5 / 60)
                self.assertTrue(all(r['diesel_startup_h'] == 0 for r in rows[1:]))


if __name__ == '__main__':
    unittest.main()
