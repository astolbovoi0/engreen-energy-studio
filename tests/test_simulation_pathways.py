"""Only explicit five-year growth can estimate intermediate dispatch years."""
import unittest
import model
from test_cash_flow_report import mini_grid

class SimulationPathways(unittest.TestCase):
    def setUp(self):
        self.years=[{'year':i,'profile':'Base'} for i in range(1,21)]
        self.settings={'life':20,'growth_enabled':False,'estimate_energy':True}

    def test_saved_legacy_estimation_preference_does_not_skip_repeated_physical_years(self):
        p=mini_grid(20)
        p['settings'].update(growth_enabled=False,estimate_energy=True)
        result=model.run(p,log=lambda _:None)['results'][0]
        self.assertEqual(len(result['result']['annual']),20)
        self.assertEqual([y['year'] for y in result['result']['annual']],list(range(1,21)))
        self.assertFalse(any(y.get('estimated',False) for y in result['result']['annual']))
        self.assertFalse(result['inputs']['settings']['estimate_energy'])
        self.assertTrue(p['settings']['estimate_energy'])

    def test_one_assigned_profile_reuses_full_calendar_for_all_economic_years(self):
        self.assertEqual([y['year'] for y in model.simulated_years(self.settings,self.years)],list(range(1,21)))
        self.assertEqual(model.sizing_reference_index({'settings':self.settings,'years':self.years}),0)

    def test_growth_enables_optional_estimation_and_sizes_at_year_five(self):
        self.settings['growth_enabled']=True
        self.assertEqual([y['year'] for y in model.simulated_years(self.settings,self.years)],[1,2,3,4,5,20])
        self.assertEqual(model.sizing_reference_index({'settings':self.settings,'years':self.years}),4)
        self.settings['estimate_energy']=False
        self.assertEqual(len(model.simulated_years(self.settings,self.years)),20)

    def test_distinct_annual_assignments_never_get_interpolated_silently(self):
        self.years[9]['profile']='Different'
        self.assertEqual(len(model.simulated_years(self.settings,self.years)),20)
        self.assertEqual(model.sizing_reference_index({'settings':self.settings,'years':self.years}),4)

if __name__=='__main__':unittest.main()
