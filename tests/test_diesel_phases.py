"""Chronological diesel/BESS controls, and independently evaluated Excel parity."""
import ast,copy,io,math,re,sys,unittest
from pathlib import Path
from datetime import datetime,timedelta
ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT/'public'))
import openpyxl,model,reports,project_io
from test_relevant_inputs import project

def fixture(hours=4,**settings):
    p=project();p['settings'].update(system='Off-grid',startup_hours=5/60,power_mode='C-rate',c_rate=.5,rte=1,dod=1,initial_soc=100,reserve=0,priority_mode='Profile');p['settings'].update(settings)
    p['configuration']['components'].update(diesel=True,battery=True,pv=True)
    for k,v in dict(pv=10,battery=20,power=10,diesel=20).items():p['components'][k].update(fixed=v,optimize=False)
    p['years'][0].update(diesel_price=2,diesel_yield=4)
    p['boq_rates']={k:0 for k in p['boq_rates']}
    p['profiles']=[dict(profile='Base',timestamp=(datetime(2027,1,1)+timedelta(hours=i*p['settings']['step'])).isoformat(sep=' '),load_kW=10,priority_load_kW=4,pv_capacity_factor=0,grid_available=0) for i in range(hours)]
    return p

def run(p):return model.run(p,log=lambda _:None)['results'][0]['result']

class ExcelValues:
    """Small independent evaluator for the native formulas emitted by dispatch.

    IF is evaluated lazily as Excel does; cycles and unsupported expressions fail.
    """
    def __init__(self,book):self.book=book;self.memo={};self.active=set()
    def value(self,sheet,address):
        key=(sheet,address.replace('$',''))
        if key in self.memo:return self.memo[key]
        if key in self.active:raise AssertionError('Circular Excel reference '+str(key))
        c=self.book[sheet][key[1]];v=c.value
        if c.data_type!='f':return 0 if v is None else v
        self.active.add(key)
        # Normalize native Excel SUM ranges for this independent Python parser.
        def expand_sum(m):
            from openpyxl.utils.cell import range_boundaries,get_column_letter
            a,b,c,d=range_boundaries(m[2]+':'+m[3]);prefix=m[1] or ''
            return 'SUM('+','.join(prefix+get_column_letter(col)+str(row) for row in range(b,d+1) for col in range(a,c+1))+')'
        v=re.sub(r"SUM\(((?:'[^']+'|[A-Za-z][A-Za-z ]*)!)?(\$?[A-Z]{1,3}\$?\d+):(\$?[A-Z]{1,3}\$?\d+)\)",expand_sum,v)
        formula=re.sub(r"(?:(?:'([^']+)'|([A-Za-z][A-Za-z ]*))!)?(\$?[A-Z]{1,3}\$?\d+)",lambda m:'CELL('+repr(m[1] or m[2] or sheet)+','+repr(m[3])+')',v[1:])
        formula=formula.replace('<>','!=');formula=re.sub(r'(?<![<>!=])=(?!=)','==',formula)
        result=self.node(ast.parse(formula,mode='eval').body)
        self.memo[key]=result;self.active.remove(key);return result
    def node(self,n):
        if isinstance(n,ast.Constant):return n.value
        if isinstance(n,ast.Name) and n.id in ['TRUE','FALSE']:return n.id=='TRUE'
        if isinstance(n,ast.UnaryOp):return -self.node(n.operand) if isinstance(n.op,ast.USub) else self.node(n.operand)
        if isinstance(n,ast.BinOp):
            a,b=self.node(n.left),self.node(n.right)
            return {ast.Add:lambda:a+b,ast.Sub:lambda:a-b,ast.Mult:lambda:a*b,ast.Div:lambda:a/b}[type(n.op)]()
        if isinstance(n,ast.Compare):
            a,b=self.node(n.left),self.node(n.comparators[0])
            return {ast.Eq:lambda:a==b,ast.NotEq:lambda:a!=b,ast.Lt:lambda:a<b,ast.LtE:lambda:a<=b,ast.Gt:lambda:a>b,ast.GtE:lambda:a>=b}[type(n.ops[0])]()
        if isinstance(n,ast.Call):
            name=n.func.id
            if name=='IF':return self.node(n.args[1] if self.node(n.args[0]) else n.args[2])
            args=[self.node(a) for a in n.args]
            return dict(CELL=self.value,MIN=min,MAX=max,SQRT=math.sqrt,SUM=lambda *a:sum(a),NOT=lambda a:not a,AND=lambda *a:all(a),OR=lambda *a:any(a))[name](*args)
        raise AssertionError(ast.dump(n))

class DieselPhasesTests(unittest.TestCase):
    def test_five_plus_fifty_five_and_no_repeated_delay(self):
        p=fixture();p['components']['battery']['fixed']=0;r=run(p);a,b=r['dispatch'][:2]
        self.assertAlmostEqual(a['diesel'],10*55/60);self.assertAlmostEqual(a['unserved'],10*5/60)
        self.assertAlmostEqual(a['diesel_startup_h'],5/60);self.assertEqual(b['diesel'],10);self.assertEqual(b['diesel_startup_h'],0)
    def test_delay_zero_exact_and_long(self):
        for delay,expected in [(0,[10,10,10]),(1,[0,10,10]),(1.25,[0,7.5,10])]:
            p=fixture();p['settings']['startup_hours']=delay;p['components']['battery']['fixed']=0
            self.assertEqual([d['diesel'] for d in run(p)['dispatch'][:3]],expected)
    def test_priority_only_startup_sheds_noncritical(self):
        r=run(fixture(startup_load_scope='Priority load only',battery_running_scope='Disabled'))
        d=r['dispatch'][0];self.assertAlmostEqual(d['discharge'],4*5/60);self.assertEqual(d['priority_unserved'],0)
        self.assertAlmostEqual(d['startup_nonpriority_unserved_kWh'],6*5/60);self.assertAlmostEqual(d['unserved'],.5)
    def test_running_battery_priority_and_disabled(self):
        for scope,expected in [('All load',10),('Priority load only',4),('Disabled',0)]:
            p=fixture(battery_running_scope=scope);p['settings']['startup_hours']=0
            self.assertEqual(run(p)['dispatch'][0]['discharge'],expected)
    def test_diesel_first_credits_critical_before_battery(self):
        p=fixture(battery_running_scope='Priority load only',outage_dispatch_order='Diesel, then Battery');p['settings']['startup_hours']=0;p['components']['diesel']['fixed']=3
        d=run(p)['dispatch'][0];self.assertEqual(d['discharge'],1);self.assertEqual(d['unserved'],6)
    def test_recharge_after_startup_and_fuel_includes_charge(self):
        p=fixture(outage_dispatch_order='Diesel, then Battery',diesel_charge_battery=True,diesel_charge_target='Full battery')
        d=run(p)['dispatch'][0];self.assertAlmostEqual(d['soc_end'],20);self.assertAlmostEqual(d['diesel_to_battery'],10*5/60)
        self.assertAlmostEqual(d['discharge'],10*5/60);self.assertAlmostEqual(d['charge'],10*5/60)
        self.assertAlmostEqual(d['diesel'],d['diesel_to_load']+d['diesel_to_battery'])
        self.assertGreater(run(p)['financial']['years'][0]['fuel_litres'],0)
    def test_recharge_reserve_and_efficiency(self):
        p=fixture(diesel_charge_battery=True);p['settings'].update(initial_soc=20,reserve=8,rte=.81,startup_hours=0,outage_dispatch_order='Diesel, then Battery')
        d=run(p)['dispatch'][0];self.assertAlmostEqual(d['soc_end'],8);self.assertAlmostEqual(d['diesel_to_battery'],4/.9)
    def test_no_recharge_while_discharging_or_unserved(self):
        p=fixture(diesel_charge_battery=True,diesel_charge_target='Full battery');p['components']['diesel']['fixed']=3
        for d in run(p)['dispatch']:self.assertEqual(d['diesel_to_battery'],0)
    def test_demand_trigger_protects_reserve_and_starts_at_boundary(self):
        p=fixture(diesel_start_trigger='When needed');p['settings']['reserve']=5
        a,b=run(p)['dispatch'][:2];self.assertEqual(a['diesel_start_command'],0);self.assertEqual(a['soc_end'],10)
        self.assertEqual(b['diesel_start_command'],1);self.assertAlmostEqual(b['diesel_startup_h'],5/60)
    def test_enforced_reserve_recovers_between_outages_even_with_battery_first(self):
        # Regression for a real failure: battery-first running emptied the
        # startup reserve and left the next outage without critical energy.
        p=fixture(hours=5,system='Grid connected',grid_mode='Profile',
                  initial_soc_mode='Minimum plus reserve',reserve_design_enforced=True,
                  reserve=1,dod=.9,rte=1,startup_hours=5/60,
                  outage_dispatch_order='Battery, then Diesel',
                  battery_running_scope='All load',diesel_charge_battery=True,
                  diesel_charge_target='Blackout reserve')
        p['components']['grid']['fixed']=20
        for row,ok in zip(p['profiles'],[0,1,1,0,1]):
            row['grid_available']=ok
        result=run(p);rows=result['dispatch'];target=20*(1-.9)+1
        self.assertAlmostEqual(rows[0]['soc_start'],target)
        self.assertGreater(rows[0]['startup_battery_discharge_kWh'],0)
        self.assertAlmostEqual(rows[0]['soc_end'],target)
        self.assertGreater(rows[0]['diesel_to_battery'],0)
        self.assertAlmostEqual(rows[3]['soc_start'],target)
        self.assertAlmostEqual(rows[3]['soc_end'],target)
        self.assertAlmostEqual(result['annual'][0]['priority_unserved'],0)
        self.assertAlmostEqual(result['reserve_status']['maximum_outage_start_shortfall_kWh'],0)
        self.assertTrue(result['feasible'])
        legacy=copy.deepcopy(p);legacy['settings']['reserve_design_enforced']=False
        old=run(legacy)
        self.assertLess(old['dispatch'][0]['soc_end'],target)
        self.assertGreater(old['dispatch'][3]['priority_unserved'],0)
        # Excel's independent formulas must reproduce both the restored
        # battery inventory and the diesel-to-BESS charging flow.
        workbook=openpyxl.load_workbook(io.BytesIO(reports.export_workbook(
            ROOT/'public/Engreen_Master.xlsx',model.run(p,log=lambda _:None))))
        first=__import__('json').loads(workbook['Methodology']['B40'].value)[0]['dispatch_ranges']['1'][0]
        calc=ExcelValues(workbook)
        for row,dispatch in enumerate(rows,first):
            for col,key in [('AF','soc_end'),('AG','priority_unserved'),('BA','diesel_to_battery')]:
                self.assertAlmostEqual(calc.value('Energy',col+str(row)),dispatch[key],places=8,
                                       msg=f'{key} in dispatch row {row}')

    def test_grid_return_cancels_timer_repeated_outage_restarts(self):
        p=fixture(system='Grid connected',grid_mode='Profile');p['settings']['startup_hours']=1.5
        for d,ok in zip(p['profiles'],[0,1,0,0]):d['grid_available']=ok
        a,b,c,d=run(p)['dispatch'];self.assertEqual(b['diesel_delay_remaining_h'],0);self.assertEqual(c['diesel_start_command'],1);self.assertEqual(d['diesel_startup_h'],.5)
    def test_quarter_hour_and_multiyear_carry(self):
        p=fixture(step=.25);p['settings']['startup_hours']=1/3;p['settings']['life']=2;p['years'].append({**p['years'][0],'year':2})
        r=run(p);self.assertEqual(r['dispatch'][4]['diesel_start_command'],0);self.assertEqual(r['dispatch'][4]['soc_start'],r['dispatch'][3]['soc_end'])
    def test_physical_balances_with_pv_and_losses(self):
        p=fixture(outage_dispatch_order='Diesel, then Battery',diesel_charge_battery=True,diesel_charge_target='Full battery');p['settings'].update(rte=.81,distribution_loss=.1);p['configuration']['distribution']=True
        for i,row in enumerate(p['profiles']):row['pv_capacity_factor']=[0,2,.3,0][i]
        for d in run(p)['dispatch']:
            self.assertAlmostEqual(d['bus_load'],d['pv_to_load']+d['discharge']+d['grid']+d['diesel_to_load']+d['unserved']*1.1)
            self.assertAlmostEqual(d['pv'],d['pv_to_load']+d['pv_charge']+d['export']+d['curtail'])
            self.assertAlmostEqual(d['soc_end'],d['soc_start']+d['charge']*.9-d['discharge']/.9)
            self.assertGreaterEqual(d['soc_end'],-1e-8);self.assertLessEqual(d['soc_end'],20+1e-8)
    def test_legacy_settings_and_priority_validation(self):
        p=fixture()
        for k in model.DIESEL_DEFAULTS:del p['settings'][k]
        run(p)
        p=fixture(startup_load_scope='Priority load only');p['settings']['priority_mode']='None'
        with self.assertRaisesRegex(ValueError,'Define priority'):run(p)
    def test_excel_grid_orders_priority_startup_and_bau(self):
        import itertools
        for order in itertools.permutations(['battery','grid','diesel']):
          for scope in ['All load','Priority load only']:
            p=fixture(hours=6,system='Grid connected',grid_mode='Profile',diesel_mode='Dispatchable',startup_load_scope=scope,outage_dispatch_order='Battery, then Diesel',diesel_charge_battery=True)
            p['settings'].update(dispatch_order=','.join(order),initial_soc=30,rte=.81,reserve=4)
            p['components']['grid']['fixed']=2
            for row,ok,pv in zip(p['profiles'],[0,1,0,0,1,0],[0,0,.5,2,0,0]):row.update(grid_available=ok,pv_capacity_factor=pv)
            grouped,_=model.validate(p);z=model.sizes(p);calendars={1:[r['grid_available'] for r in p['profiles']]}
            for design in [z,{**z,'battery':0,'power':0,'diesel':3}]:
                annual,dispatch=model.operate(p,design,grouped,calendars,True)
                w=openpyxl.Workbook();w.active.title='Energy'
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
                    for col,key in [('O','charge'),('AB','discharge'),('AC','diesel'),('AD','unserved'),('AF','soc_end'),('AG','priority_unserved'),('AU','diesel_startup_h'),('BA','diesel_to_battery')]:self.assertAlmostEqual(calc.value('Energy',col+str(i)),row[key],places=8,msg=str((order,scope,design,i,key)))
                    for col in ['AH','AI','AJ']:self.assertAlmostEqual(calc.value('Energy',col+str(i)),0,places=8)
    def test_excel_formulas_recalculate_like_engine_including_capacity_edits(self):
        for trigger in ['At outage start','When needed']:
          for scope in ['All load','Priority load only','Disabled']:
           for delay in [0,5/60,1.25]:
            p=fixture(diesel_start_trigger=trigger,battery_running_scope=scope,outage_dispatch_order='Diesel, then Battery',diesel_charge_battery=True,diesel_charge_target='Full battery')
            p['settings'].update(startup_hours=delay,rte=.81,initial_soc=40,reserve=3)
            p['profiles'][2]['pv_capacity_factor']=1.5
            result=model.run(p,log=lambda _:None);book=openpyxl.load_workbook(io.BytesIO(reports.export_workbook(ROOT/'public/Engreen_Master.xlsx',result)))
            mapping=dict(pv_to_load='N',charge='O',export='P',curtail='Q',grid='AA',discharge='AB',diesel='AC',unserved='AD',served='AE',soc_end='AF',priority_unserved='AG',diesel_start_command='AS',diesel_startup_h='AU',diesel_running_h='AV',diesel_islanded_h='AW',diesel_ready='AX',diesel_delay_remaining_h='AY',diesel_to_load='AZ',diesel_to_battery='BA',pv_charge='BB',startup_priority_unserved_kWh='BC',startup_nonpriority_unserved_kWh='BD',startup_battery_discharge_kWh='BE')
            maps=__import__('json').loads(book['Methodology']['B40'].value)[0];first=maps['dispatch_ranges']['1'][0]
            def compare(expected):
                calc=ExcelValues(book)
                for i,row in enumerate(expected['dispatch'],first):
                    for k,col in mapping.items():self.assertAlmostEqual(calc.value('Energy',col+str(i)),row[k],places=8,msg=str((trigger,scope,delay,i,k)))
                    for col in ['AH','AI','AJ']:self.assertAlmostEqual(calc.value('Energy',col+str(i)),0,places=8)
            compare(result['results'][0]['result'])
            # Change energy, its C-rate and generator capacity. PCS stays a formula.
            rate_sheet,rate_address=reports.refs()['c_rate'].split('!')
            book[rate_sheet.strip("'")][rate_address]=2/7;p['settings']['c_rate']=2/7
            for k,v in [('battery',7),('diesel',6)]:
                offset={'pv':0,'battery':1,'power':2,'diesel':3,'grid':4}[k];book['Energy'].cell(maps['size_row']+offset,3,v);p['components'][k]['fixed']=v
            compare(run(p))
            restored=project_io.read_workbook(io.BytesIO(reports.export_workbook(ROOT/'public/Engreen_Master.xlsx',result)))
            self.assertEqual(restored['settings']['diesel_start_trigger'],trigger);self.assertEqual(restored['settings']['battery_running_scope'],scope)

if __name__=='__main__':unittest.main()
