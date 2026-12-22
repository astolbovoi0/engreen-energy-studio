"""Solar-only previews for uploaded or pasted local time series."""
from datetime import datetime
import io
from pathlib import Path
import sys
import unittest

import openpyxl

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'public'))
import project_io


def parse(text, name='solar.csv', **options):
    source = io.BytesIO(text.encode('utf-8')) if isinstance(text, str) else text
    detected = project_io.inspect_import(source, name, as_profile=True)
    config = {k: detected[k] for k in ('mapping', 'decimal', 'date_format', 'header_row', 'sheet')}
    config.update(scope='solar', delimiter=detected['delimiter'] or 'auto')
    return project_io.parse_import(source, name, {**config, **options})


class SolarImportTests(unittest.TestCase):
    def test_csv_decimal_comma_and_extra_columns(self):
        x = parse('timestamp;pv_capacity_factor;load_kW;grid_available;grid_price\n'
                  '2027-01-01 09:00;0,35;obsolete;x;0,35\n'
                  '2027-01-01 10:00;0,55;17;0;0,55\n')
        self.assertEqual(x['profiles'][0], dict(profile='Base', timestamp='2027-01-01 09:00:00',
                                                pv_capacity_factor=.35))
        self.assertEqual(x['source']['mapping'], {'timestamp': 0, 'pv_capacity_factor': 1})
        self.assertEqual(x['summary']['inferred_step'], 1)
        self.assertFalse(x['summary']['warnings'])

    def test_paste_supplies_absolute_power_without_assuming_installed_size(self):
        x = parse('Data e ora\tProduzione FV (kW)\n'
                  '01/02/2027 08:00\t0\n01/02/2027 08:15\t12,4\n', 'paste.tsv',
                  date_format='dmy', profile_name='Year 2')
        self.assertEqual(x['profiles'][1], dict(profile='Year 2', timestamp='2027-02-01 08:15:00',
                                                pv_power_kW=12.4))
        self.assertEqual(x['summary']['inferred_step'], .25)
        self.assertNotIn('pv_power_kW', project_io.PROFILE_FIELDS)

    def test_excel_preserves_solar_field_and_local_time(self):
        b = openpyxl.Workbook()
        b.active.append(['Profile', 'Timestamp', 'Irradiance (W/m²)', 'load_kWh'])
        b.active.append(['Summer', datetime(2027, 2, 1, 10), 789, 52])
        b.active.append(['Summer', datetime(2027, 2, 1, 10, 30), 0, 0])
        data = io.BytesIO()
        b.save(data)
        x = parse(data, 'profiles.xlsx')
        self.assertEqual(x['profiles'][0], dict(profile='Summer', timestamp='2027-02-01 10:00:00',
                                                irradiance_W_m2=789))
        self.assertEqual(x['summary']['inferred_step'], .5)

    def test_require_time_and_one_solar_column(self):
        table = ('timestamp,pv_power_kW,pv_capacity_factor,load_kW\n'
                 '2027-01-01 00:00,40,0.5,32\n')
        with self.assertRaisesRegex(ValueError, 'exactly one'):
            parse(table)
        with self.assertRaisesRegex(ValueError, 'exactly one'):
            parse(table, mapping={'timestamp': 0, 'load_kW': 3})
        with self.assertRaisesRegex(ValueError, 'interval start'):
            parse(table, mapping={'pv_power_kW': 1})
        with self.assertRaisesRegex(ValueError, 'only once'):
            parse(table, mapping={'timestamp': 0, 'pv_power_kW': 0})
        x = parse(table, mapping={'timestamp': 0, 'pv_capacity_factor': 2, 'load_kW': 3})
        self.assertEqual(x['profiles'][0]['pv_capacity_factor'], .5)
        self.assertNotIn('load_kW', x['profiles'][0])
        # A normal full-table import still treats only legacy fields as project columns.
        original = parse(table, scope='all', profile_name='Load')
        self.assertEqual(original['profiles'][0]['load_kW'], 32)
        self.assertNotIn('pv_power_kW', original['profiles'][0])

    def test_missing_or_invalid_solar_readings_are_never_replaced(self):
        for field in ('pv_power_kW', 'irradiance_W_m2', 'pv_capacity_factor'):
            for value in ('', '-0.01', 'NaN', 'invalid', '1e500'):
                with self.subTest(field=field, value=value), self.assertRaisesRegex(ValueError, 'Row 2'):
                    parse(f'timestamp,{field}\n2027-01-01 00:00,{value}\n')
        with self.assertRaisesRegex(ValueError, 'between 0 and 1'):
            parse('timestamp,pv_capacity_factor\n2027-01-01 00:00,1.01\n')
        with self.assertRaisesRegex(ValueError, 'interval start is missing'):
            parse('timestamp,pv_capacity_factor\n,0\n')
        with self.assertRaisesRegex(ValueError, 'duplicate'):
            parse('timestamp,pv_power_kW\n2027-01-01 00:00,0\n2027-01-01 00:00,0\n')

