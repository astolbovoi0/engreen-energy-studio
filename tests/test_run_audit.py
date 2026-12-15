"""Known balances, deliberate output corruption and discrete investment checks."""
import copy
import unittest

from test_sizing_search import project, run
from test_diesel_phases import fixture
from test_energy_estimates import schedule
import model
import run_audit


def recheck(entry):
    return run_audit.check(entry['inputs'], entry['result'], entry['bau'],
                           entry['budget_reference'] or entry['case'], model.boq)


class RunAuditTests(unittest.TestCase):
    def test_partial_dispatch_and_estimates_preserve_real_period_storage_balance(self):
        p = schedule(fixture(hours=8, step=.25, rte=.81, diesel_charge_battery=True,
                             diesel_charge_target='Full battery'), growth_enabled=True,
                     estimate_energy=True, annual_state_mode='Continuous', use_bau=True)
        p['configuration']['distribution_losses'] = True
        p['settings']['distribution_loss'] = .12
        p['years'][7]['discount'] = 13
        entry = model.run(p, log=lambda _: None, dispatch_limit=1)['results'][0]
        r = entry['result']
        self.assertEqual(len(r['dispatch']), 8)
        self.assertGreater(r['annual'][0]['factor'], 1)
        self.assertGreater(r['annual'][0]['distribution_losses'], 0)
        self.assertEqual(r['audit']['status'], 'ok')
        self.assertEqual(r['audit']['steps'], [])
        for side in ['project', 'bau']:
            self.assertEqual(r['audit']['sides'][side]['estimated'], 14)
            self.assertEqual(r['audit']['sides'][side]['years'], 20)
        r['annual'][7]['ending_soc'] += 10  # estimates have no physical endpoint
        self.assertEqual(recheck(entry)['status'], 'ok')
        r['annual'][-1]['ending_soc'] += 1
        audit = recheck(entry)
        self.assertEqual(audit['status'], 'warning')
        self.assertEqual(audit['sides']['project']['metrics']['storage']['year'], 20)

    def test_errors_cannot_cancel_between_years_or_sides(self):
        entry = run(schedule(project(), life=3))['results'][0]
        self.assertEqual(entry['result']['audit']['status'], 'ok')
        entry['result']['annual'][0]['grid'] += 8
        entry['result']['annual'][1]['grid'] -= 8
        entry['bau']['financial']['years'][2]['cash'] += 12
        entry['result']['npv'] -= 44
        audit = recheck(entry)
        self.assertEqual(audit['status'], 'warning')
        metrics = audit['sides']['project']['metrics']
        self.assertAlmostEqual(metrics['bus']['error'], 8)
        self.assertAlmostEqual(metrics['score']['error'], 44)
        self.assertEqual(audit['sides']['bau']['metrics']['cash']['year'], 3)
        self.assertTrue(audit['sides']['bau']['metrics']['cash']['failed'])

    def test_incomplete_nonfinite_or_missing_data_cannot_pass(self):
        entry = run(project())['results'][0]
        for mutate in [lambda e: e.update(bau=None),
                       lambda e: e['result']['annual'][0].update(grid=float('nan')),
                       lambda e: e['bau']['financial']['years'].clear(),
                       lambda e: e['result']['annual'][0].pop('load')]:
            changed = copy.deepcopy(entry)
            mutate(changed)
            self.assertEqual(recheck(changed)['status'], 'incomplete')

    def test_separate_pricing_counts_inverter_and_respects_grid_and_grants(self):
        p = project()
        p['components']['pv']['grant'] = 80
        within, free = run(p, {'Base': dict(pv=2,battery=2,diesel=0,grid=100)})['results']
        audit = within['result']['audit']
        self.assertEqual(audit['status'], 'ok')
        pv, battery = audit['steps']
        self.assertEqual((pv['remaining'], pv['delta_limit'], pv['shortfall']), (50,200,150))
        self.assertEqual((battery['delta_limit'], battery['shortfall'], battery['power_change']), (70,70,1))
        self.assertEqual(free['result']['audit']['budget_mode'], 'Separate')
        self.assertEqual(free['result']['audit']['steps'][0]['status'], 'maximum')

    def test_next_cost_uses_new_sizes_and_full_detailed_boq_in_shared_budget(self):
        p = project()
        p['settings'].update(retain_bau_sizes=True, investment_mode='Detailed BoQ',
                             vat=10, duties=0, logistics=0, epc=0, pv_spares=0)
        p['configuration'].update(extra_costs=True)
        p['configuration']['bau_components']['pv'] = True
        p['bau_components']['pv']['fixed'] = 65
        p['boq_rates']['21'] = 100
        p['scenarios'][0].update(budget_mode='Shared', total_budget=400)
        entry = run(p, {'Base':dict(pv=2,battery=0,diesel=0,grid=100)})['results'][0]
        r = entry['result']
        self.assertEqual(r['total_sizes']['pv'], 67)
        step = r['audit']['steps'][0]
        self.assertEqual((step['current'],step['target']), (2,4))
        self.assertAlmostEqual(step['delta_gross'], 220)
        self.assertAlmostEqual(step['delta_limit'], 220)
        self.assertAlmostEqual(step['shortfall'], 40)
        self.assertEqual(step['status'], 'over')

    def test_no_budget_and_manual_step_between_grid_points(self):
        p = project()
        p['scenarios'][0]['budget_mode'] = 'None'
        step = run(p, {'Base':dict(pv=1.5,battery=0,diesel=0,grid=100)})['results'][0]['result']['audit']['steps'][0]
        self.assertEqual(step['status'], 'unbounded')
        self.assertEqual(step['target'], 2)
        self.assertEqual(step['delta_gross'], 50)
        self.assertNotIn('remaining', step)
