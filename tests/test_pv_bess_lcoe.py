"""Independent checks of the PV + BESS production boundary and annual exports."""
import io
import json
import unittest
import openpyxl
from test_investment import ROOT, preliminary
from test_cash_flow_report import mini_grid, retained_assets, simulate, standalone, value
from test_summary_exports import Values, workbook
import model
import reports


class SolarCostTests(unittest.TestCase):
    def test_only_direct_costs_and_generation_after_curtailment(self):
        p=preliminary()
        p['settings'].update(initial_soc=0,startup_hours=0)
        p['components']['pv'].update(fixed=50,om=2,residual=10)
        p['components']['battery'].update(om=3,replacement_pct=50,replacement_year=1)
        p['components']['power'].update(om=4,residual=20)
        p['profiles'][0]['pv_capacity_factor']=1.
        p['years'][0].update(discount=10,om_factor=1.2,replacement_factor=1.5)
        run=simulate(p)
        result=run['result']
        annual=result['annual'][0]
        for key in ('charge','discharge','diesel','curtail'):
            self.assertGreater(annual[key],0,key)
        # Four-hour sample: 10 kWh used now, 10 stored, 30 curtailed.
        energy=(10+10)*8760/4
        om=5000*.02+400*.03+300*.04
        residual=5000*.10+300*.20
        expected=(5700*1.10 + om*1.2 + 400*.5*1.5 - residual)/energy
        self.assertAlmostEqual(result['financial']['lcoe_gross'],expected)
        self.assertAlmostEqual(result['financial']['lcoe_net'],expected)
        for book in [standalone(run),workbook(run,'combined')]:
            self.assertAlmostEqual(value(Values(book),'Project · LCOE · PV + BESS',0,'CF Detail'),expected)
        p['settings'].update(capex_diesel=9000,capex_other=9000,community_contribution=0)
        p['components']['pv']['grant']=80
        p['years'][0]['diesel_price']=30
        other=simulate(p)['result']['financial']
        self.assertAlmostEqual(other['lcoe_gross'],expected)
        self.assertNotEqual(result['financial']['npc'],other['npc'])

    def test_no_pv_is_undefined_even_when_demand_is_fully_served(self):
        p=preliminary()
        p['settings']['startup_hours']=0
        result=simulate(p)['result']
        self.assertGreater(result['annual'][0]['served'],0)
        self.assertEqual(result['annual'][0]['unserved'],0)
        self.assertIsNone(result['financial']['lcoe_gross'])

    def test_native_workbook_credits_future_costs_of_retained_pv_only(self):
        p=retained_assets()
        p['settings']['existing_pv_blackout_bau']=True
        data=model.run(p,log=lambda _:None)
        run=data['results'][0]
        book=openpyxl.load_workbook(io.BytesIO(reports.export_workbook(ROOT/'public/Engreen_Master.xlsx',data)))
        self.assertEqual(book['Methodology']['A23'].value,'LCOE · PV + BESS')
        calc=Values(book)
        links=json.loads(book['Methodology']['B40'].value)[0]
        for key,label in [('result','Project'),('bau','BAU')]:
            expected=run[key]['financial']['lcoe_gross']
            self.assertGreater(expected,0)
            self.assertAlmostEqual(value(calc,label+' · LCOE · PV + BESS',0,'CF Detail'),expected)
            npv_cell=links['absolute_npv' if key=='result' else 'bau_absolute_npv']
            first_row=int(npv_cell.split('!H')[1])-6
            self.assertAlmostEqual(calc.value('Business Plan',f'H{first_row+24}'),expected)
            self.assertIsNone(book['Business Plan'][f'H{first_row+25}'].value)

    def test_year_five_split_links_energy_and_finance_without_blending_the_prices(self):
        p=mini_grid(20)
        p['settings'].update(pv_loss_allocation='Year 5 shares',estimate_energy=True,
                             pv_degradation_pct=2,post_growth_pct=1,startup_hours=0,prices='Profile')
        for i,row in enumerate(p['profiles']):
            row['grid_price']=.1+i*i*.002
        p['configuration']['components']['diesel']=True
        p['components']['diesel']['fixed']=15
        run=simulate(p)
        annual=run['result']['annual']
        first,last=annual[4],annual[-1]
        self.assertGreater(first['diesel'],0)
        self.assertNotAlmostEqual(first['base_grid_cost']/first['grid'],last['base_grid_cost']/last['grid'])
        self.assertNotAlmostEqual(annual[9]['grid'],first['grid']+(last['grid']-first['grid'])/3)
        for book in [standalone(run),workbook(run,'combined')]:
            calc=Values(book)
            self.assertAlmostEqual(value(calc,'Economic NPV vs BAU'),run['result']['npv'],places=6)
            for n in (6,10,19,20):
                a=annual[n-1]
                for label,key in [('PV generation','pv'),('Grid purchases','grid'),('Diesel generation','diesel')]:
                    self.assertAlmostEqual(value(calc,label,n,'CF Detail'),a[key])
                    if 'Energy' in book:
                        self.assertAlmostEqual(value(calc,label,n,'Energy'),a[key])
                self.assertAlmostEqual(value(calc,'Grid purchases · annual amount',n,'CF Detail'),a['grid_cost'])


    def test_no_grid_or_diesel_in_year_five_uses_last_year_supply_and_price(self):
        p=mini_grid(20)
        p['settings'].update(pv_loss_allocation='Year 5 shares',estimate_energy=True,
                             pv_degradation_pct=2,post_growth_pct=1,startup_hours=0,prices='Profile')
        for i,row in enumerate(p['profiles']):
            row.update(grid_price=.1+i*i*.002,pv_capacity_factor=1)
        p['configuration']['components']['diesel']=True
        p['components']['diesel']['fixed']=15
        p['components']['pv']['fixed']=15
        run=simulate(p)
        first,mid,last=[run['result']['annual'][i] for i in (4,9,-1)]
        self.assertEqual(first['grid']+first['diesel'],0)
        self.assertGreater(last['grid']*last['diesel'],0)
        calc=Values(workbook(run,'combined'))
        self.assertAlmostEqual(value(calc,'Grid purchases',10,'Energy'),last['grid']/3)
        self.assertAlmostEqual(value(calc,'Diesel generation',10,'Energy'),last['diesel']/3)
        self.assertAlmostEqual(value(calc,'Grid purchases · annual amount',10,'CF Detail'),mid['grid_cost'])
        self.assertAlmostEqual(value(calc,'Economic NPV vs BAU'),run['result']['npv'],places=6)


if __name__=='__main__':
    unittest.main()
