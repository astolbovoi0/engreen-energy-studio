"""Grid purchases, BESS charging, source priority and outage isolation."""
import unittest
from test_relevant_inputs import project
import model


def sample(**options):
    p=project()
    p['configuration']['components'].update(battery=True,pv=True,diesel=True)
    s=p['settings']
    s.update(system='Grid connected',grid_charge_enabled=True,grid_charge_target='Custom SOC',
             grid_charge_soc=40,initial_soc_mode='Fixed percentage',initial_soc=0,
             reserve=0,rte=1,dod=1,c_rate=.5,distribution_loss=0,load_margin=0,
             use_battery_grid=True,dispatch_order='battery,grid,diesel',
             pv_mode='AC factor',grid_mode='Profile',diesel_mode='Backup',startup_hours=0)
    s.update(options)
    p['years'][0].update(diesel_price=2,diesel_yield=4,grid_factor=1)
    for k,v in dict(pv=20,battery=20,diesel=20,grid=15).items():
        p['components'][k].update(fixed=v,optimize=False)
    p['boq_rates']={k:0 for k in p['boq_rates']}
    for r in p['profiles']:r.update(pv_capacity_factor=0,grid_available=1)
    return p


def solve(p):
    return model.run(p,log=lambda _:None)['results'][0]['result']


class GridCharging(unittest.TestCase):
    def test_bill_and_import_limit(self):
        result=solve(sample())
        rows=result['dispatch']
        self.assertEqual([x['grid_to_battery'] for x in rows[:3]],[5,3,0])
        self.assertEqual(rows[0]['grid_to_load'],10)
        self.assertEqual(rows[-1]['soc_end'],8)
        self.assertAlmostEqual(result['annual'][0]['grid_cost'],248*.2*365)
        self.assertTrue(all(x['grid']<=15 and not x['charge']*x['discharge'] for x in rows))

    def test_windows_losses_and_limit(self):
        p=sample(grid_charge_tou=True,grid_charge_hours=[0,23],grid_charge_limit=2,rte=.81)
        d=solve(p)['dispatch']
        self.assertAlmostEqual(d[0]['soc_end'],1.8)
        self.assertAlmostEqual(d[1]['discharge'],1.62)
        self.assertEqual([i for i,x in enumerate(d) if x['grid_to_battery']],[0,23])

    def test_solar_and_priority(self):
        p=sample()
        p['profiles'][0]['pv_capacity_factor']=1
        self.assertEqual(solve(p)['dispatch'][0]['grid'],0)
        p['settings']['charge_order']='grid,pv,diesel'
        row=solve(p)['dispatch'][0]
        self.assertEqual((row['grid'],row['pv_charge'],row['charge'],row['export']),(8,2,10,0))

    def test_blackout_and_reserve(self):
        p=sample(grid_charge_target='Blackout reserve',reserve=3)
        p['profiles'][1]['grid_available']=0
        d=solve(p)['dispatch']
        self.assertEqual(d[0]['soc_end'],3)
        self.assertEqual(d[1]['grid_to_battery'],0)
        self.assertEqual(d[1]['grid'],0)

    def test_disabled_and_invalid(self):
        p=sample(grid_charge_enabled=False)
        self.assertEqual(solve(p)['dispatch'][0]['charge'],0)
        for override in [dict(grid_charge_limit=-1),dict(grid_charge_soc=101),
                         dict(grid_charge_tou=True),dict(charge_order='grid,grid,pv')]:
            with self.assertRaises(ValueError):solve(sample(**override))

    def test_native_formulas(self):
        from test_diesel_phases import ExcelValues, reports, project_io, openpyxl
        for priority in ('grid,pv,diesel','pv,grid,diesel','diesel,grid,pv'):
            p=sample(charge_order=priority,grid_charge_limit=3,rte=.81,
                     grid_charge_tou=True,grid_charge_hours=[0,1,3],
                     diesel_charge_battery=True,diesel_charge_target='Full battery')
            p['profiles']=p['profiles'][:5]
            p['profiles'][1]['pv_capacity_factor']=1
            p['profiles'][2]['grid_available']=0
            grouped,_=model.validate(p)
            design=model.sizes(p)
            _,dispatch=model.operate(p,design,grouped,{1:[1,1,0,1,1]},True)
            w=openpyxl.Workbook()
            w.active.title='Energy'
            for name,fields in project_io.schema()['groups'].items():
                sheet=w.create_sheet(name)
                for i,field in enumerate(fields,7):sheet.cell(i,2,p['settings'].get(field[0],field[1]))
            for name,keys,rows in [('Profiles',project_io.PROFILE_FIELDS,p['profiles']),('Years',model.YEAR_KEYS,p['years'])]:
                sheet=w.create_sheet(name)
                for i,row in enumerate(rows,7):
                    for j,k in enumerate(keys,1):sheet.cell(i,j,row.get(k))
            reports.dispatch_formulas(w['Energy'],7,dispatch,p,{k:str(v) for k,v in design.items()},reports.refs())
            calc=ExcelValues(w)
            for i,row in enumerate(dispatch,7):
                for col,key in [('O','charge'),('AA','grid'),('AB','discharge'),('AC','diesel'),('AF','soc_end'),('CT','grid_to_battery')]:
                    self.assertAlmostEqual(calc.value('Energy',col+str(i)),row[key],places=8)
                for col in ['AH','AI','AJ']:self.assertAlmostEqual(calc.value('Energy',col+str(i)),0,places=8)

    def test_export_split_and_replay(self):
        import io, openpyxl, flex_report, dispatch_report
        run=model.run(sample(),log=lambda _:None)
        entry=run['results'][0]
        book=openpyxl.load_workbook(io.BytesIO(flex_report.export(run['project'],entry,log=lambda _:None)))
        sheet=next(w for w in book if w.title.startswith('DISPATCH__'))
        self.assertEqual(tuple(sheet[c].value for c in ('I2','AN2','AO2')),(10,5,15))
        yearly=openpyxl.load_workbook(io.BytesIO(dispatch_report.export_dispatch(run)['xlsx']))
        self.assertTrue(any('Rete alla BESS' in str(c.value) for ws in yearly for c in ws[7]))
        p=sample(grid_charge_target='Full battery',grid_charge_limit=2)
        p['settings'].update(study='Optimize',use_bau=True)
        p['bau_components']['grid']['fixed']=15
        p['components']['battery'].update(optimize=True,min=10,max=20)
        limited=model.run(p,log=lambda _:None,dispatch_limit=1)
        replay=model.dispatch_year(limited,limited['results'][0]['name'],1)
        self.assertEqual(replay['dispatch'][0]['grid_to_battery'],2)
