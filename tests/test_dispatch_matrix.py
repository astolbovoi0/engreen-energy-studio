"""Cross-check physical and financial outputs with closed-form energy balances."""

import itertools
import unittest

from test_diesel_phases import fixture, run


STEPS = (1, .5, .25)
MODES = (('Grid connected', 'Backup'), ('Grid connected', 'Dispatchable'), ('Off-grid', 'Backup'))


def hourly_profile(step, data, **settings):
    """Expand (load kW, critical kW, AC capacity factor, grid available) to a regular sample."""
    project = fixture(hours=int(len(data)/step), step=step, grid_mode='Profile',
                      compare_dispatch=False, **settings)
    for index, row in enumerate(project['profiles']):
        load, critical, solar, online = data[int(index*step)]
        row.update(load_kW=load, priority_load_kW=critical,
                   pv_capacity_factor=solar, grid_available=online)
    return project


class DispatchMatrix(unittest.TestCase):
    def test_mixed_supply_and_storage_balances(self):
        # Include a zero-load hour, two outages, surplus solar and a power shortfall.
        profile = [(7, 4, 0, 1), (0, 0, 1, 1), (9, 1, .2, 0), (13, 6, .4, 0),
                   (16, 6, 0, 0), (2, 1, .4, 1), (10, 2, .6, 0), (5, 4, .1, 1)]
        for step, (system, mode), trigger, startup, order, support, recharge in itertools.product(
                STEPS, MODES, ('At outage start', 'When needed'),
                ('All load', 'Priority load only'), ('Battery, then Diesel', 'Diesel, then Battery'),
                ('All load', 'Priority load only', 'Disabled'), (False, True)):
            with self.subTest(step=step, system=system, mode=mode, trigger=trigger, startup=startup,
                              order=order, support=support, recharge=recharge):
                p = hourly_profile(step, profile, system=system, diesel_mode=mode,
                    diesel_start_trigger=trigger, startup_hours=1/3, startup_load_scope=startup,
                    outage_dispatch_order=order, battery_running_scope=support,
                    diesel_charge_battery=recharge, diesel_charge_target='Full battery',
                    initial_soc=75, reserve=3, dod=.8, rte=.81, c_rate=.25,
                    distribution_loss=.1, load_margin=2, use_battery_grid=True,
                    export_limit=2, sell_price=.12, buy_price=.20)
                p['configuration'].update(distribution_losses=True, grid_export=True)
                p['components']['grid']['fixed'] = 4
                p['components']['diesel']['fixed'] = 8
                result = run(p)
                rows = result['dispatch']
                self.assertEqual(len(rows), len(profile)/step)
                soc = 15.
                for i, row in enumerate(rows):
                    load, critical, solar, available = profile[int(i*step)]
                    online = available and system != 'Off-grid'
                    self.assertEqual(row['grid_available'], int(online))
                    self.assertAlmostEqual(row['load'], load*1.02)
                    self.assertAlmostEqual(row['priority'], critical*1.02)
                    self.assertAlmostEqual(row['served']+row['unserved'], load*1.02)
                    self.assertAlmostEqual(row['served']*1.1, row['pv_to_load']+row['discharge']+
                                           row['grid']+row['diesel_to_load'])
                    self.assertAlmostEqual(10*solar, row['pv_to_load']+row['pv_charge']+
                                           row['export']+row['curtail'])
                    self.assertAlmostEqual(row['diesel'], row['diesel_to_load']+row['diesel_to_battery'])
                    self.assertAlmostEqual(row['charge'], row['pv_charge']+row['diesel_to_battery'])
                    self.assertAlmostEqual(row['soc_start'], soc)
                    soc += (.9*row['charge']-row['discharge']/.9)*step
                    self.assertAlmostEqual(row['soc_end'], soc)
                    self.assertGreaterEqual(soc, 4-1e-8)
                    self.assertLessEqual(soc, 20+1e-8)
                    self.assertAlmostEqual(row['diesel_startup_h']+row['diesel_running_h']+
                                           row['diesel_islanded_h'], 0 if online else step)
                    # In a split interval charge and discharge can occur in successive phases.
                    self.assertLessEqual(row['charge']+row['discharge'], 5+1e-8)
                    diesel_hours = step if online and mode == 'Dispatchable' else row['diesel_running_h']
                    self.assertLessEqual(row['diesel']*step, 8*diesel_hours+1e-8)
                    self.assertLessEqual(row['grid'], 4 if online else 0)
                    self.assertLessEqual(row['export'], 2 if online else 0)
                    if not recharge or online:
                        self.assertEqual(row['diesel_to_battery'], 0)
                    self.assertLessEqual(row['priority_unserved'], min(row['priority'], row['unserved'])+1e-8)
                    self.assertGreaterEqual(min(row[k] for k in ('grid', 'diesel', 'export', 'curtail',
                        'charge', 'discharge', 'priority_unserved', 'unserved', 'served')), -1e-8)
                annual = result['annual'][0]
                for field in ('grid', 'diesel', 'charge', 'discharge', 'export', 'priority_unserved', 'unserved'):
                    self.assertAlmostEqual(annual[field], sum(r[field] for r in rows)*step*8760/len(profile), places=6)
                self.assertAlmostEqual(annual['grid_cost'], annual['grid']*.20)
                self.assertAlmostEqual(annual['export_revenue'], annual['export']*.12)
                self.assertAlmostEqual(result['financial']['years'][0]['fuel_litres'], annual['diesel']/4)

    def test_two_outages_restart_timer_and_cancel_unfinished_startup(self):
        # Residual load 6 kW, of which 2 kW is critical. Diesel can supply 4 kW.
        for step, delay in itertools.product(STEPS, (0, 5/60, 1/3, 1, 1.25, 2.5)):
            with self.subTest(step=step, delay=delay):
                p = hourly_profile(step, [(8, 4, .2, g) for g in (1, 0, 0, 1, 0, 1)],
                                   system='Grid connected', startup_hours=delay)
                p['configuration']['components']['battery'] = False
                p['components']['diesel']['fixed'] = 4
                rows = run(p)['dispatch']
                starting = min(2, delay) + min(1, delay)
                running = 3-starting
                self.assertEqual(sum(r['diesel_start_command'] for r in rows), 2)
                self.assertAlmostEqual(sum(r['diesel_startup_h'] for r in rows), starting)
                self.assertAlmostEqual(sum(r['grid'] for r in rows)*step, 18)
                self.assertAlmostEqual(sum(r['diesel'] for r in rows)*step, 4*running)
                self.assertAlmostEqual(sum(r['unserved'] for r in rows)*step, 6*starting+2*running)
                self.assertAlmostEqual(sum(r['priority_unserved'] for r in rows)*step, 2*starting)
                self.assertEqual(rows[-1]['diesel_delay_remaining_h'], 0)

    def test_islanded_pv_storage_only_respects_pcs_and_roundtrip_efficiency(self):
        for step in STEPS:
            with self.subTest(step=step):
                p = hourly_profile(step, [(6, 2, 1, 1), (10, 5, 0, 1)], system='Off-grid',
                                   initial_soc=20, dod=.8, rte=.81)
                p['configuration']['components']['diesel'] = False
                p['components']['pv']['fixed'] = 18
                rows = run(p)['dispatch']
                # First hour: 12 kW excess and a 10 kW charger. Second hour: 8.1 kWh available.
                for key, expected in [('grid', 0), ('export', 0), ('diesel', 0), ('curtail', 2),
                                      ('charge', 10), ('discharge', 8.1), ('unserved', 1.9)]:
                    self.assertAlmostEqual(sum(r[key] for r in rows)*step, expected)
                self.assertAlmostEqual(rows[-1]['soc_end'], 4)

    def test_second_blackout_requires_actual_restoration_of_reserve(self):
        for step, recharge in itertools.product(STEPS, (False, True)):
            with self.subTest(step=step, recharge=recharge):
                p = hourly_profile(step, [(12, 7, 0, g) for g in (0, 0, 1, 0, 0)],
                    system='Grid connected', startup_hours=.25, diesel_start_trigger='When needed',
                    initial_soc_mode='Minimum plus reserve', reserve=4, reserve_design_enforced=True,
                    startup_load_scope='Priority load only', diesel_charge_battery=recharge,
                    diesel_charge_target='Blackout reserve', dod=.8, rte=.81)
                result = run(p)
                rows = result['dispatch']
                used = 7*.25/.9
                self.assertAlmostEqual(rows[0]['soc_start'], 8)
                self.assertAlmostEqual(rows[int(3/step)]['soc_start'], 8 if recharge else 8-used)
                self.assertAlmostEqual(sum(r['diesel_to_battery'] for r in rows)*step,
                                       2*used/.9 if recharge else 0)
                self.assertAlmostEqual(result['reserve_status']['maximum_outage_start_shortfall_kWh'],
                                       0 if recharge else used)
                self.assertEqual(result['feasible'], recharge)

    def test_estimated_supply_excludes_diesel_startup_from_available_hours(self):
        # By year 5 PV meets all daytime load, so the remaining supply mix is
        # 100% diesel. Later PV losses cannot be met during generator startup.
        for system, mode in MODES:
            with self.subTest(system=system, mode=mode):
                p = hourly_profile(1, [(50, 4, 1, 1), (10, 4, 0, 0)],
                    system=system, diesel_mode=mode, dispatch_order='grid,diesel,battery',
                    growth_enabled=True, estimate_energy=True, life=20, startup_hours=.5,
                    pv_loss_allocation='Year 5 shares', pv_degradation_pct=3,
                    annual_state_mode='Repeat initial state')
                p['years'] = [dict(p['years'][0], year=n) for n in range(1, 21)]
                p['components']['grid']['fixed'] = 50
                p['components']['diesel']['fixed'] = 10
                p['components']['pv']['fixed'] = 58
                p['configuration']['components']['battery'] = False
                years = run(p)['annual']
                # A two-hour sample repeated 4380 times, with half an hour of
                # startup per event and one additional grid hour when dispatchable.
                max_hours = 4380*(1.5 if system == 'Off-grid' or mode == 'Dispatchable' else .5)
                for year in years[5:-1]:
                    self.assertTrue(year['estimated'])
                    self.assertLessEqual(year['diesel'], 10*max_hours+1e-7)
                    self.assertAlmostEqual(year['diesel']+year['grid']+year['pv']-year['curtail'],
                                           year['served'])
                    self.assertAlmostEqual(year['grid_cost'], year['grid']*.2)
                    if system == 'Off-grid':
                        self.assertAlmostEqual(year['grid'], 0)
                if system == 'Grid connected':
                    self.assertTrue(years[-2]['allocation_limited'])
                    self.assertAlmostEqual(years[-2]['diesel'], 10*max_hours)


if __name__ == '__main__':
    unittest.main()
