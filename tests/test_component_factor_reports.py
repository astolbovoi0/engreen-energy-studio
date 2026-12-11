"""Round-trip and native Excel parity for component lifecycle multipliers."""
from pathlib import Path
import copy
import io
import json
import sys
import unittest
import openpyxl

ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT/'public'))
import model
import project_io
import reports
from test_diesel_phases import ExcelValues
from test_investment import preliminary
from test_existing_assets import fixture as retained_project


def workbook(p):
    result=model.run(p,log=lambda _:None)
    data=reports.export_workbook(ROOT/'public/Engreen_Master.xlsx',result)
    book=openpyxl.load_workbook(io.BytesIO(data))
    return book,result['results']


def study():
    p=preliminary()
    for r in p['profiles']:r['pv_capacity_factor']=.25
    for c in p['components'].values():
        c.update(om=2,replacement_year=1,replacement_pct=30,residual=5)
    p['years'][0].update(om_factor=3,replacement_factor=1.25,om_factor_pv=0,om_factor_battery=1.1,
                         om_factor_power=.5,replacement_factor_pv=.25,replacement_factor_power=0)
    return p


class ComponentFactorReports(unittest.TestCase):
    def check_plan(self,book,entries):
        mappings=json.loads(book['Methodology']['B40'].value)
        calc=ExcelValues(book)
        for m,entry in zip(mappings,entries):
            offset=int(m['absolute_npv'].split('!H')[1])-6
            for side,start in [('result',offset),('bau',offset-95)]:
                if not entry.get(side) or (side=='bau' and entry.get('bau_ref')):continue
                finance=entry[side]['financial']
                def value(column,index):
                    return calc.value('Business Plan',column+str(start+index))
                for j,y in enumerate(finance['years'],5):
                    col=openpyxl.utils.get_column_letter(j)
                    self.assertAlmostEqual(value(col,73),y['om'])
                    self.assertAlmostEqual(value(col,61),y['replacement'])
                    self.assertAlmostEqual(value(col,62),y['residual'])
                self.assertAlmostEqual(value('H',6),finance['npv'])
                if finance['lcoe_net'] is not None:
                    self.assertAlmostEqual(value('H',24),finance['lcoe_net'])

    def test_annual_links_inherit_and_explicit_zero_survives_workbook_reimport(self):
        p=study()
        p['settings']['life']=2
        p['years'].append({**p['years'][0],'year':2,'om_factor':1.4})
        del p['years'][1]['om_factor_pv']
        book,entries=workbook(p)
        self.check_plan(book,entries)
        years=book['Years']
        self.assertEqual(years['AA7'].value,0)
        self.assertEqual(years['AA8'].value,'=U8')
        self.assertEqual(years['AH7'].value,0)
        stream=io.BytesIO()
        book.save(stream)
        restored=project_io.read_workbook(io.BytesIO(stream.getvalue()))
        for original,y in zip(p['years'],restored['years']):
            for k in model.COMPONENT_FACTOR_KEYS:self.assertEqual(y.get(k),original.get(k))
        self.assertNotIn('om_factor_pv',restored['years'][1])
        model.validate(restored)
        old=ExcelValues(book).value('Business Plan','E73')
        years['AA7']=2
        self.assertAlmostEqual(ExcelValues(book).value('Business Plan','E73')-old,40)
        years['AB7']=-1
        with self.assertRaisesRegex(ValueError,'AB7'):project_io.read_years(years)

    def test_itemized_costs_assign_repairs_and_pv_monitoring(self):
        p=study()
        p['settings'].update(om_mode='ADV itemized',watchmen=2,watchman_salary=17,
                             monitoring_fixed=37,repairs_pct=4)
        self.check_plan(*workbook(p))

    def test_retained_and_independent_bau_costs_use_their_own_basis(self):
        p=retained_project()
        p['years'][0].update(om_factor_pv=1.5,replacement_factor_pv=0,om_factor=2)
        self.check_plan(*workbook(p))

    def test_itemized_bau_repairs_prorate_when_opening_amount_is_lower_than_asset_basis(self):
        p=retained_project()
        p['settings'].update(bau_cost_mode='Estimate from project costs',om_mode='ADV itemized',
                             monitoring_fixed=35,repairs_pct=4)
        p['bau_initial_capex']=500
        p['years'][0].update(om_factor_pv=.75,replacement_factor_pv=2,om_factor=3)
        self.check_plan(*workbook(p))

    def test_scenario_formulas_use_each_resolved_year_without_cross_links(self):
        p=study()
        p['scenarios'].append({**copy.deepcopy(p['scenarios'][0]),'name':'Other prices',
            'changes':[{'target':'years.*.om_factor_pv','value':.6},
                       {'target':'years.1.replacement_factor_power','value':3}]})
        book,entries=workbook(p)
        self.assertEqual(len(entries),2)
        self.assertNotEqual(entries[0]['result']['financial']['npv'],entries[1]['result']['financial']['npv'])
        self.check_plan(book,entries)

    def test_legacy_years_require_no_extension(self):
        book,entries=workbook(preliminary())
        self.assertIsNone(book['Years']['AA5'].value)
        self.assertIn('Years!U7',book['Business Plan']['E73'].value)
        self.assertIn('Years!V7',book['Business Plan']['E61'].value)
        self.check_plan(book,entries)
