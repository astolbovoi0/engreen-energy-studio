"""The numbered Master is an input contract, not another execution engine."""
import copy
import io
import json
import sys
import unittest
from datetime import datetime,timedelta
from pathlib import Path
import openpyxl

ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT/'public'))
import model,reference_master


def master(step=1,legacy=False):
    w=openpyxl.Workbook();w.remove(w.active)
    sheets=dict(reference_master.SHEETS)
    if legacy:sheets.update(ga='03_GA_Settings',rules='04_Rule_Based_Settings',index='05_Scenario_Index',methodology='06_Methodology')
    for name in [*sheets.values(),'08_Scenarios']:w.create_sheet(name)
    s=dict(scenario_name='Reference test',run_genetic_algorithm=True,run_bau=True,
        objective_mode='maximize_irr',pareto_exploration_mode='complete_grid',
        time_step_h=step,simulation_days=step,campus_inputs_confirmed=True,
        project_lifetime_years=20,critical_load_share_pct="='01_Project_Data_Input'!E4*100",
        pv_profile_mode='capacity_factor',pv_pr=.85,grid_export_limit_kW=100,
        existing_pv_kWp=5,existing_pv_blackout_bau=False,existing_pv_blackout_project=True,
        budget_mode='separate',pv_budget_eur=100000,bess_max_capex_eur=100000,total_budget_eur=0,
        pv_capex_eur_per_unit=1200,battery_energy_capex_eur_per_unit=400,battery_power_capex_eur_per_unit=0,
        pv_grant_pct=0,bess_grant_pct=0,pv_fixed_om_eur_per_unit_year=24,
        battery_energy_fixed_om_eur_per_unit_year=10.5,
        battery_energy_replacement_eur_per_unit=150,battery_power_replacement_eur_per_unit=48,
        diesel_price_eur_per_liter=1.94,diesel_kWh_per_liter=3.3,
        load_shed_penalty_eur_per_kWh=5,include_load_shed_penalty_in_npv=True,annualize_reliability_penalty=False,
        grid_emission_factor_kgCO2_per_kWh=.45,diesel_emission_factor_kgCO2_per_kWh=.8,
        battery_charge_eff=.95,battery_discharge_eff=.95,battery_fixed_c_rate=.5,
        initial_battery_soc_mode='minimum_plus_reserve',rule_min_soc_grid_available_pct=10,
        rule_min_soc_blackout_pct=10,rule_blackout_reserve_kWh=10,rule_blackout_reserve_mode='normal_only',
        rule_use_battery_when_grid_available=True,rule_dispatch_order_grid_available='battery,grid,diesel',
        rule_dispatch_order_blackout='diesel',rule_diesel_mode='backup_only',blackout_mode='random',
        blackout_period='weekly',blackout_hours_per_period=1,blackout_seed=42,
        max_priority_unserved_pct=0,max_unserved_energy_kWh='DISABLED',min_served_load_pct='DISABLED',
        priority_load_policy='shed_non_priority_first',diesel_start_delay_min=5,
        rule_diesel_charge_battery_to_reserve=True,rule_battery_discharge_after_diesel_start=False,
        reserve_extra_power_kW=0,blackout_startup_load_scope='critical_only',
        reserve_requirement_mode='critical_peak_startup',reserve_sizing_pv_credit=False,
        reserve_below_requirement_policy='infeasible',reserve_minimum_capacity_enforced=True,
        diesel_reserve_charge_priority='load_first',blackout_running_load_scope='total_load',diesel_fuel_model='energy_only',
        ga_population_size=20,ga_generations=4,ga_elite_count=2,ga_mutation_rate=.45,
        ga_tournament_size=3,ga_seed=42,ga_save_history=True)
    positions={}
    for row,(key,value) in enumerate(s.items(),7):
        w['00_Run'].cell(row,1,key);w['00_Run'].cell(row,2,value);positions[key]=row
    c=w['02_Components']
    headers=['component','active','sizing_mode','fixed_size','min_size','max_size','step_size','unit',
        'capex_eur_per_unit','variable_cost_eur_per_kWh','notes','fixed_om_pct_of_capex_per_year',
        'replacement_year','replacement_cost_pct_of_capex','budget_enabled','max_capex_eur']
    for column,key in enumerate(headers,1):c.cell(6,column,key)
    rows=[['PV',True,'optimize',25,0,50,5,'kWp',1200,0,'New capacity',0,'NONE',0,'No',None],
        ['Battery_energy',True,'optimize',100,0,200,25,'kWh',400,0,'Includes PCS',0,10,0,'No',None],
        ['Battery_power',True,'optimize',50,0,100,5,'kW',0,0,'Future PCS replacement',0,10,0,'No',None],
        ['Diesel_power',True,'fixed',60,0,60,10,'kW',0,.42,'Existing',3,None,None,'No',None],
        ['Grid_import_limit',True,'fixed',100,0,100,10,'kW',0,0,'Existing',3,None,None,'No',None]]
    for row,values in enumerate(rows,7):
        for column,value in enumerate(values,1):c.cell(row,column,value)
    for row,key in [(7,'pv_capex_eur_per_unit'),(8,'battery_energy_capex_eur_per_unit'),(9,'battery_power_capex_eur_per_unit')]:
        c.cell(row,9,f"='00_Run'!B{positions[key]}")
    c['A14']='BAU Components'
    for column,key in enumerate(['bau_component','fixed_size','unit','capex_eur_per_unit','variable_cost_eur_per_kWh','fixed_om_pct_of_capex_per_year'],1):c.cell(17,column,key)
    for row,(key,size) in enumerate(zip(reference_master.COMPONENTS,[5,0,0,60,100]),18):
        for column,value in enumerate(['BAU_'+key,size,'kW',0,0,0],1):c.cell(row,column,value)
    e=w[sheets['economics']]
    for column,key in enumerate(['year','discount_rate_pct','revenue_multiplier','grid_price_multiplier','diesel_price_eur_per_liter','diesel_kWh_per_liter','variable_opex_multiplier','fixed_om_multiplier','capex_replacement_multiplier'],1):e.cell(6,column,key)
    for year in range(1,21):
        for column,value in enumerate([year,5,1,1,1.94,3.3,1,1,1],1):e.cell(year+6,column,value)
    profile=w['01_Project_Data_Input'];profile['E4']=.8
    for column,key in enumerate(['timestamp','load_kWh','priority_load_kWh','PV_capacity_factor','grid_price_eur_per_kWh','revenue_price_eur_per_kWh','Export_price_eur_per_kWh','grid_available'],1):profile.cell(6,column,key)
    for i in range(24):
        row=i+7
        for column,value in enumerate([datetime(2027,1,1)+timedelta(hours=i*step),30*step,f'=B{row}*$E$4',.4 if 7<=i<=17 else 0,.23,0,0,1],1):profile.cell(row,column,value)
    case=w['08_Scenarios']
    for column,key in enumerate(['enabled','scenario_name','blackout_hours_per_week','budget_mode','pv_budget_eur','bess_budget_eur','total_budget_eur','load_shed_penalty_eur_per_kWh','blackout_reserve_kWh'],1):case.cell(6,column,key)
    case['A7']=True
    for column,key in enumerate(['scenario_name','blackout_hours_per_period','budget_mode','pv_budget_eur','bess_max_capex_eur','total_budget_eur','load_shed_penalty_eur_per_kWh','rule_blackout_reserve_kWh'],2):case.cell(7,column,f"='00_Run'!B{positions[key]}")
    return w,positions


class ReferenceMasterTests(unittest.TestCase):
    def test_exact_inputs_objective_and_effective_size_grid(self):
        w,_=master();p=reference_master.parse_reference_master(w)
        self.assertEqual(p['settings']['objective'],'Max IRR')
        self.assertEqual(p['settings']['search_method'],'Genetic algorithm')
        self.assertEqual(p['settings']['ga_stall_generations'],0)
        self.assertEqual((p['components']['battery']['min'],p['components']['battery']['max'],p['settings']['battery_size_step']),(0,200,50))
        self.assertEqual(p['reference_import']['original_design_count'],55)
        self.assertEqual(p['settings']['initial_soc_mode'],'Minimum plus reserve')
        self.assertEqual(p['settings']['annual_state_mode'],'Repeat initial state')
        self.assertTrue(p['settings']['reserve_design_enforced'])
        self.assertEqual(p['settings']['startup_hours'],5/60)
        self.assertEqual(p['components']['pv']['fixed'],30)
        self.assertEqual(p['bau_components']['pv']['fixed'],5)
        self.assertAlmostEqual(p['components']['battery']['replacement_pct'],43.5)
        self.assertAlmostEqual(p['components']['battery']['om'],2.625)
        self.assertEqual(p['model_revision'],json.loads((ROOT/'public/defaults.json').read_text())['model_revision'])
        model.validate(copy.deepcopy(p))

    def test_realized_calendar_is_saved_and_reused_for_all_years(self):
        w,_=master();p=reference_master.parse_reference_master(w)
        self.assertEqual(p['settings']['grid_mode'],'Profile')
        expected=[r['grid_available'] for r in p['profiles']]
        self.assertEqual(sum(1-v for v in expected),1)
        grouped,cases=model.validate(p)
        for year in [1,2,20]:self.assertEqual(model.availability(grouped['Reference'],p['settings'],cases[0],year),expected)
        self.assertEqual(p['reference_import']['blackout_calendar']['blackout_hours'],1)
        self.assertEqual(p['reference_import']['blackout_calendar']['seed'],42)
        self.assertFalse(any(source['kind']=='PVGIS' for source in p['sources']))

    def test_live_critical_formula_and_subhour_units(self):
        w,_=master(.5);w['01_Project_Data_Input']['E4']=.6
        p=reference_master.parse_reference_master(w)
        self.assertEqual(p['profiles'][0]['load_kW'],30)
        self.assertEqual(p['profiles'][0]['priority_load_kW'],18)
        self.assertEqual(p['profiles'][7]['pv_capacity_factor'],.4)
        self.assertEqual(p['profiles'][1]['timestamp'],'2027-01-01 00:30:00')

    def test_unsupported_efficiencies_and_floors_are_errors(self):
        for key,value,pattern in [('battery_charge_eff',.9,'unequal charge'),('rule_min_soc_grid_available_pct',20,'different minimum SOC')]:
            w,positions=master();w['00_Run'].cell(positions[key],2,value)
            with self.assertRaisesRegex(ValueError,pattern):reference_master.parse_reference_master(w)

    def test_unknown_critical_formula_is_not_evaluated_or_silently_zeroed(self):
        w,_=master();w['01_Project_Data_Input']['C7']='=SUM(B7)*0.8'
        with self.assertRaisesRegex(ValueError,'formula critica non supportata'):reference_master.parse_reference_master(w)

    def test_sheet_layout_is_local_to_each_import(self):
        for legacy in [True,False,True]:
            w,_=master(legacy=legacy)
            self.assertEqual(reference_master.parse_reference_master(w)['settings']['objective'],'Max IRR')

    def test_read_only_file_and_input_formulas_unchanged(self):
        w,_=master();before=w['01_Project_Data_Input']['C7'].value
        stream=io.BytesIO();w.save(stream);raw=stream.getvalue()
        loaded=openpyxl.load_workbook(io.BytesIO(raw),read_only=True,data_only=False)
        p=reference_master.parse_reference_master(loaded);loaded.close()
        self.assertEqual(len(p['profiles']),24)
        self.assertEqual(w['01_Project_Data_Input']['C7'].value,before)
        self.assertEqual(stream.getvalue(),raw)

    def test_complete_grid_option_only_changes_combined_objective(self):
        w,positions=master();w['00_Run'].cell(positions['objective_mode'],2,'maximize_npv_irr')
        p=reference_master.parse_reference_master(w)
        self.assertEqual(p['settings']['objective'],'Multi-objective')
        self.assertEqual(p['settings']['pareto_objectives'],['Max NPV','Max IRR'])
        self.assertEqual(p['settings']['search_method'],'Complete search')

    def test_unrepresentable_pcs_replacement_timing_is_rejected(self):
        w,_=master();w['02_Components']['M9']=11
        with self.assertRaisesRegex(ValueError,'different replacement years'):reference_master.parse_reference_master(w)

    def test_explicit_none_disables_pcs_replacement_without_losing_bess_replacement(self):
        w,_=master();w['02_Components']['M9']='NONE'
        p=reference_master.parse_reference_master(w)
        self.assertEqual(p['components']['battery']['replacement_year'],10)
        self.assertAlmostEqual(p['components']['battery']['replacement_pct'],37.5)

    def test_legacy_site_workbooks_are_not_detected_as_numbered_master(self):
        w=openpyxl.Workbook();w.active.title='Project';w.create_sheet('Components');w.create_sheet('Profiles')
        self.assertFalse(reference_master.detect_reference_master(w))


if __name__=='__main__':unittest.main()
