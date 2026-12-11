"""Financial factors can vary by component without changing the energy model."""
import copy
import unittest
from test_bau_objective import reference_project
from test_existing_assets import fixture as retained_pv
from test_investment import preliminary
from test_sizing_year_only import study
import model


def entry(project):
    return model.run(project, log=lambda _: None)['results'][0]


class ComponentFactorTests(unittest.TestCase):
    def test_pv_battery_converter_and_diesel_with_zero_and_inheritance(self):
        p = preliminary()
        p['profiles'][0]['pv_capacity_factor'] = 1
        for c in p['components'].values():
            c.update(om=2, replacement_year=1, replacement_pct=50, residual=10)
        y = p['years'][0]
        y.update(om_factor=3, replacement_factor=2)
        before = entry(p)['result']
        y.update(om_factor_pv=1.2, om_factor_power=0, om_factor_diesel=4,
                 replacement_factor_battery=0, replacement_factor_power=.5,
                 replacement_factor_diesel=.75)
        after = entry(p)['result']
        self.assertEqual(before['boq'], after['boq'])
        self.assertEqual(before['dispatch'], after['dispatch'])
        self.assertEqual(before['annual'], after['annual'])
        flow = after['financial']['years'][0]
        solar_om = .02*(1000*1.2 + 400*3 + 300*0)
        solar_renewal = .5*(1000*2 + 400*0 + 300*.5)
        self.assertAlmostEqual(flow['om'], solar_om + .02*800*4)
        self.assertAlmostEqual(flow['replacement'], solar_renewal + .5*800*.75)
        self.assertEqual(flow['residual'], 250)
        self.assertAlmostEqual(after['financial']['lcoe_gross'],
                               (1700*1.05 + solar_om + solar_renewal - 170)/21900)
        old_flow = before['financial']['years'][0]
        self.assertAlmostEqual(after['npv'] - before['npv'],
                               (old_flow['om'] + old_flow['replacement'] - flow['om'] - flow['replacement'])/1.05)

    def test_overrides_in_scenarios_by_year_do_not_change_reference(self):
        p = reference_project()
        case = dict(p['scenarios'][0], name='Service contract', changes=[
            dict(target='years.2.om_factor_pv', value=0),
            dict(target='years.*.om_factor_pv', value=2.5),
            dict(target='years.2.replacement_factor_pv', value=1.5),
        ])
        p['scenarios'].append(case)
        original = copy.deepcopy(p)
        base, variant = model.run(p, log=lambda _: None)['results']
        self.assertEqual(p, original)
        self.assertEqual(base['result']['financial']['years'][1]['om'], 21)
        flows = variant['result']['financial']['years']
        self.assertEqual([y['om'] for y in flows], [50, 0, 50])
        self.assertEqual([y['replacement'] for y in flows], [0, 450, 0])
        self.assertEqual(flows[-1]['residual'], 150)

    def test_grid_factors_apply_to_bau_and_project_without_entering_solar_lcoe(self):
        p = reference_project()
        p['settings']['capex_grid'] = 500
        p['components']['grid'].update(om=5, replacement_year=1, replacement_pct=100)
        p['bau_components']['grid'].update(om=3, replacement_year=1, replacement_pct=50)
        p['years'][0]['om_factor'] = 2
        original = entry(p)['result']['financial']
        p['years'][0].update(om_factor_grid=0, replacement_factor_grid=4)
        e = entry(p)
        self.assertEqual(e['result']['financial']['lcoe_gross'], original['lcoe_gross'])
        for side, om, replacement in [('result', 40, 2000), ('bau', 0, 1000)]:
            flow = e[side]['financial']['years'][0]
            self.assertEqual(flow['om'], om)
            self.assertEqual(flow['replacement'], replacement)

    def test_independent_bau_and_partial_retention(self):
        p = retained_pv()
        p['settings']['existing_pv_blackout_bau'] = True
        p['components']['pv']['fixed'] = 13  # 13 of the 65 kW retained
        p['years'][0].update(om_factor=3, om_factor_pv=.5, replacement_factor=1.5, replacement_factor_pv=2)
        e = entry(p)
        for side, fraction, new_basis in [('bau', 1, 0), ('result', .2, 700)]:
            finance = e[side]['financial']
            flow = finance['years'][0]
            self.assertAlmostEqual(flow['om'], 2340*.5*fraction)
            self.assertAlmostEqual(flow['replacement'], 6000*2*fraction)
            self.assertAlmostEqual(flow['residual'], 500*fraction)
            a = e[side]['annual'][0]
            self.assertAlmostEqual(finance['lcoe_gross'],
                                   (new_basis*1.05 + (1170 + 12000 - 500)*fraction)/(a['pv']-a['curtail']))

    def test_itemized_om_separates_monitoring_and_repairs_from_shared_expenses(self):
        p = preliminary()
        p['profiles'][0]['pv_capacity_factor'] = 1
        p['settings'].update(om_mode='ADV itemized', watchmen=3, watchman_salary=100,
                             monitoring_fixed=25, repairs_pct=2)
        p['years'][0].update(om_factor=3, om_factor_pv=2, om_factor_battery=0, om_factor_power=1.5)
        finance = entry(p)['result']['financial']
        solar = 25*2 + .02*(1000*2 + 400*0 + 300*1.5)
        self.assertAlmostEqual(finance['years'][0]['om'], solar + 3*(300 + .02*(800+50)))
        self.assertAlmostEqual(finance['lcoe_gross'], (1700*1.05 + solar)/21900)

    def test_itemized_bau_repairs_prorate_a_smaller_opening_cost(self):
        p = reference_project(bau_capex=100)
        p['settings'].update(om_mode='ADV itemized', capex_grid=500, repairs_pct=10, monitoring_fixed=0)
        p['years'][0].update(om_factor=3, om_factor_grid=.5)
        self.assertAlmostEqual(entry(p)['bau']['financial']['years'][0]['om'], 100*.10*.5)

    def test_design_year_factors_enter_the_sizing_objective(self):
        p = study()
        first = entry(p)
        self.assertEqual(first['result']['sizes']['pv'], 6)
        p['years'][0]['om_factor_pv'] = 5000
        other = entry(p)
        self.assertEqual(first['search']['sizing_npv'], other['search']['sizing_npv'])
        self.assertNotEqual(first['result']['npv'], other['result']['npv'])
        p['years'][4]['om_factor_pv'] = 5000
        self.assertEqual(entry(p)['result']['sizes']['pv'], 0)

    def test_invalid_explicit_factors_never_fall_back_to_the_common_value(self):
        for field in ['om_factor_battery', 'replacement_factor_power']:
            for invalid in [-1, None, '', False, float('nan'), float('inf')]:
                p = preliminary()
                p['years'][0][field] = invalid
                with self.subTest(field=field, invalid=invalid), self.assertRaisesRegex(ValueError, field):
                    entry(p)


if __name__ == '__main__':
    unittest.main()
