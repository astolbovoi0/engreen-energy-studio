"""A fixed project inverter limits new solar AC output at each time step."""
import unittest

from test_autonomy import project as autonomy_project
from test_grid_charging import sample, solve
import model


class FixedPVInverter(unittest.TestCase):
    def test_clipping_precedes_dispatch_and_is_separate_from_curtailment(self):
        p = sample(grid_charge_enabled=False, pv_inverter_kw=12)
        for row in p['profiles']:
            row['pv_capacity_factor'] = .8  # 20 kWp produces 16 kW before clipping.
        result = solve(p)
        first, last = result['dispatch'][0], result['dispatch'][-1]
        self.assertEqual((first['pv'], first['pv_clipping']), (12, 4))
        self.assertEqual((first['pv_to_load'], first['pv_charge'], first['curtail']), (10, 2, 0))
        self.assertEqual((last['pv_charge'], last['curtail'], last['pv_clipping']), (0, 2, 4))
        self.assertEqual(result['sizes']['power'], 10)  # Battery PCS follows its C-rate.
        annual = result['annual'][0]
        self.assertEqual(annual['pv'], 12 * 8760)
        self.assertEqual(annual['pv_clipping'], 4 * 8760)
        self.assertEqual(annual['curtail'], (24 * 2 - 20) * 365)
        self.assertEqual(result['audit']['status'], 'ok')

    def test_legacy_and_blank_limit_preserve_production_and_pricing(self):
        p = sample(grid_charge_enabled=False)
        p['profiles'][0]['pv_capacity_factor'] = .8
        p['boq_rates']['23'] = 30
        legacy = solve(p)
        self.assertEqual(legacy['dispatch'][0]['pv'], 16)
        self.assertNotIn('pv_clipping', legacy['dispatch'][0])
        self.assertNotIn('pv_clipping', legacy['annual'][0])
        self.assertEqual(legacy['boq']['quantities'][23], 20)
        p['settings']['pv_inverter_kw'] = None
        self.assertEqual(solve(p), legacy)

    def test_limit_must_be_positive_and_finite_only_for_active_project_pv(self):
        for invalid in (0, -1, True, float('nan'), float('inf'), 'invalid'):
            with self.subTest(limit=invalid), self.assertRaises(ValueError):
                solve(sample(pv_inverter_kw=invalid))
        p = sample(pv_inverter_kw=-1, use_bau=True)
        p['configuration']['components']['pv'] = False
        p['configuration']['bau_components']['pv'] = True
        p['bau_components']['pv']['fixed'] = 16
        p['bau_components']['grid']['fixed'] = 15
        p['profiles'][0]['pv_capacity_factor'] = 1
        entry = model.run(p, log=lambda _: None)['results'][0]
        self.assertEqual(entry['bau']['dispatch'][0]['pv'], 16)
        self.assertEqual(entry['result']['dispatch'][0]['pv'], 0)

    def test_retained_pv_and_bau_keep_their_own_output_and_costs(self):
        p = sample(use_bau=True, retain_bau_sizes=True, pv_inverter_kw=12,
                   existing_pv_blackout_project=False, existing_pv_blackout_bau=True,
                   bau_cost_mode='Estimate from project costs')
        p['configuration']['bau_components']['pv'] = True
        p['bau_components']['pv']['fixed'] = 16
        p['bau_components']['grid']['fixed'] = 15
        p['components']['pv']['fixed'] = 36
        p['boq_rates']['23'] = 30
        for row in p['profiles']:
            row['pv_capacity_factor'] = 1
        p['profiles'][1]['grid_available'] = 0
        entry = model.run(p, log=lambda _: None)['results'][0]
        result, bau = entry['result'], entry['bau']
        self.assertEqual([r['pv'] for r in bau['dispatch'][:2]], [16, 16])
        self.assertEqual([r['pv'] for r in result['dispatch'][:2]], [28, 12])
        self.assertEqual([r['pv_clipping'] for r in result['dispatch'][:2]], [8, 8])
        self.assertEqual(bau['boq']['quantities'][23], 16)
        self.assertEqual([result['boq']['quantities'][i] for i in (21, 22, 23)], [20, 20, 12])
        self.assertEqual(result['boq']['totals'][23], 360)
        p['components']['pv']['fixed'] = 16
        self.assertEqual(solve(p)['boq']['quantities'][23], 0)

    def test_irradiance_degrades_before_clipping_in_year_replay(self):
        p = sample(life=2, pv_mode='Irradiance', pv_pr=.8, pv_degradation_pct=10,
                   pv_inverter_kw=15, grid_charge_enabled=False)
        p['years'].append(dict(p['years'][0], year=2))
        for row in p['profiles']:
            row['irradiance_W_m2'] = 1000
        run = model.run(p, log=lambda _: None, dispatch_limit=1)
        first, second = run['results'][0]['result']['annual']
        self.assertEqual(first['pv_clipping'], 8760)
        self.assertEqual(second['pv_clipping'], 0)
        self.assertAlmostEqual(second['pv'], 14.4 * 8760)
        replay = model.dispatch_year(run, 'Base', 2)['dispatch']
        self.assertAlmostEqual(replay[0]['pv'], 14.4)
        self.assertEqual(replay[0]['pv_clipping'], 0)

    def test_autonomy_uses_the_same_ac_limit(self):
        p = autonomy_project(tank=0, minimum=5)
        for row in p['profiles']:
            row['pv_capacity_factor'] = 1
        self.assertTrue(solve(p)['autonomy']['lower_bound'])
        p['settings']['pv_inverter_kw'] = 5
        trial = solve(p)['autonomy']
        self.assertAlmostEqual(trial['hours'], 4)  # 20 kWh / (10 kW demand - 5 kW solar).
        self.assertFalse(trial['passed'])

    def test_optimizer_varies_dc_capacity_and_prices_one_fixed_inverter(self):
        p = sample(study='Optimize', search_method='Complete search', pv_size_step=10,
                   grid_charge_enabled=False, use_bau=True)
        p['configuration']['components'].update(battery=False, diesel=False)
        p['bau_components']['grid']['fixed'] = 15
        p['components']['pv'].update(min=10, max=30, optimize=True)
        p['boq_rates'].update({'21': 50, '23': 25})
        for i, row in enumerate(p['profiles']):
            row.update(pv_capacity_factor=.5 if i % 2 else 1, load_kW=15)
        self.assertEqual(solve(p)['sizes']['pv'], 30)
        p['settings']['pv_inverter_kw'] = 10
        entry = model.run(p, log=lambda _: None)['results'][0]
        candidates = entry['search']['candidate_rows_v1']
        self.assertEqual({r[1]: r[6] for r in candidates}, {10: 750, 20: 1250, 30: 1750})
        best = entry['result']
        self.assertEqual(best['sizes']['pv'], 20)
        self.assertEqual(best['boq']['quantities'][23], 10)
        self.assertEqual([r['pv'] for r in best['dispatch'][:2]], [10, 10])
        self.assertEqual([r['pv_clipping'] for r in best['dispatch'][:2]], [10, 0])

    def test_native_excel_keeps_the_ac_limit_when_dc_size_changes(self):
        from test_diesel_phases import ExcelValues, reports, project_io, openpyxl
        import demand
        p = sample(pv_inverter_kw=12, grid_charge_enabled=False)
        p['profiles'] = p['profiles'][:2]
        p['profiles'][0]['pv_capacity_factor'] = .8
        p['profiles'][1]['pv_capacity_factor'] = .5
        grouped, _ = model.validate(p)
        design = model.sizes(p)
        _, dispatch = model.operate(p, design, grouped, {1:[1, 1]}, True)
        book = openpyxl.Workbook()
        book.active.title = 'Energy'
        for name, fields in project_io.schema()['groups'].items():
            sheet = book.create_sheet(name)
            for i, field in enumerate(fields, 7):
                sheet.cell(i, 2, p['settings'].get(field[0], field[1]))
        for name, keys, rows in [('Profiles', project_io.PROFILE_FIELDS, p['profiles']), ('Years', model.YEAR_KEYS, p['years'])]:
            sheet = book.create_sheet(name)
            for i, row in enumerate(rows, 7):
                for j, k in enumerate(keys, 1):
                    sheet.cell(i, j, row.get(k))
        demand.write_study(book, p, reports.header)
        restored = {'settings': {}, 'years': [{}]}
        demand.read_study(book, restored)
        self.assertEqual(restored['settings']['pv_inverter_kw'], 12)
        book['Energy']['A1'] = 20
        refs = {k:str(v) for k,v in design.items()}
        refs['pv'] = 'A1'
        reports.dispatch_formulas(book['Energy'], 7, dispatch, p, refs, reports.refs())
        calc = ExcelValues(book)
        for i, row in enumerate(dispatch, 7):
            for col, key in [('L','pv'), ('CU','pv_clipping'), ('O','charge'), ('AF','soc_end')]:
                self.assertAlmostEqual(calc.value('Energy', col+str(i)), row[key])
        book['Energy']['A1'] = 30
        updated = ExcelValues(book)
        self.assertEqual(updated.value('Energy', 'L7'), 12)
        self.assertEqual(updated.value('Energy', 'CU7'), 12)

    def test_priced_workbook_uses_ac_only_for_inverter_and_preserves_manual_lines(self):
        import investment, annual_reports, openpyxl
        from test_diesel_phases import ExcelValues
        p = sample(pv_inverter_kw=12)
        p['boq_rates']['23'] = 25
        entry = model.run(p,log=lambda _:None)['results'][0]
        book = openpyxl.Workbook()
        book.active.title = 'BoQ'
        annual_reports.detailed_sheet(book.active, entry)
        calc = ExcelValues(book)
        self.assertEqual(calc.value('BoQ','E23'), 12)
        self.assertEqual(calc.value('BoQ','G23'), 300)
        self.assertEqual(calc.value('BoQ','E21'), 20)
        line = dict(enabled=True, label='PV item', component='pv', rate=25, basis='unit')
        items = [dict(component='pv', quantity=20, cost=100)]
        costs = investment._additional_costs([{**line,'boq_row':23},line],items,12)
        self.assertEqual([x['cost'] for x in costs], [300,500])
