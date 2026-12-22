"""Engreen v2: explicit inputs -> chronological rules -> BoQ -> cash flows -> GA.
Standard library only. Shared unchanged by Excel and browser. No AI inference.
"""
import copy, math, random, json
from collections import Counter
from pathlib import Path
SERVICE_DEFAULTS=json.loads(Path(__file__).with_name("service_options.json").read_text(encoding="utf-8"))
DIESEL_DEFAULTS=json.loads(Path(__file__).with_name("diesel_options.json").read_text(encoding="utf-8"))
import system_config,investment,sizing_search,existing_assets,pareto,irr,currency_inputs
import service_levels
import autonomy
import run_audit
import lcoe
from progress import Progress,sizes_text
from datetime import datetime, timedelta

KEYS=['pv','battery','power','diesel','grid']
# These optional overrides must not shift the positional fields in older files.
COMPONENT_FACTOR_KEYS=[field+'_'+key for field in ('om_factor','replacement_factor') for key in KEYS]
YEAR_KEYS=['year','profile','households','businesses','anchors','hh_share','business_share','anchor_share','discount','grid_factor','export_factor','diesel_price','diesel_yield','hh_tariff','business_tariff','anchor_tariff','hh_fee','business_fee','anchor_fee','capacity_revenue','om_factor','replacement_factor','unserved_factor']
SUBTOTALS={17:[15,16],29:list(range(21,29))+[30],38:list(range(33,38)),46:[43,44],60:list(range(50,60)),70:list(range(64,70)),78:[75,76,77],83:[81,82],91:list(range(86,91))}
BOQ_COST_ROWS={str(n) for group in SUBTOTALS.values() for n in group}
BOQ_ASSET_ROWS={'pv':(21,22,23,75),'battery':(24,25),'power':(30,),'diesel':(28,),'grid':(*SUBTOTALS[46],*SUBTOTALS[60],*SUBTOTALS[70])}
OPERATING_DEFAULTS={'initial_soc_mode':'Fixed percentage','annual_state_mode':'Continuous','reserve_design_enforced':False,'reserve_extra_power_kW':0,'reserve_coverage_pct':100}

def numeric(v,label,lo=0,hi=float('inf')):
    if isinstance(v,bool) or v is None or v=='':raise ValueError(f'{label}: a number is required; blank is not zero.')
    try:x=float(v)
    except (ValueError,TypeError):raise ValueError(f'{label}: invalid number.')
    if not math.isfinite(x) or not lo<=x<=hi:raise ValueError(f'{label}: expected {lo} to {hi}.')
    return x

def truth(v):
    if v in (True,1,'TRUE','True','Yes'):return True
    if v in (False,0,'FALSE','False','No'):return False
    raise ValueError(f'Expected TRUE or FALSE, got {v!r}.')

def excel_round(v):return math.floor(v+0.5)

def boq(p,z,baseline=False):
    """Exact ADV item and tax bases; approved container/meter fixes + optional PCS."""
    if not baseline:z=existing_assets.resolve(p,z)['new']
    if investment.preliminary(p):return investment.calculate(p,z,baseline)
    s=p['settings'];r={int(k):float(v) for k,v in p['boq_rates'].items()}
    q={i:1.0 for i in r};q.update({21:z['pv'],22:z['pv'],23:z['pv'],25:z['battery'],26:s['container_units'],28:z['diesel']/s['diesel_pf'],30:z['power'],34:s['fence_length'],50:s['mv_poles'],51:s['poles'],52:s['mv_line'],53:s['main_line'],54:s['branch_line'],55:s['stepup'],56:s['stepdown'],57:s['mv_poles'],58:s['poles'],59:s['mv_line']+s['main_line']+s['branch_line'],64:s['connections'],65:s['connections'],67:s['connections'],68:s['main_line']/s['streetlight_spacing'],69:s['shs'],75:z['pv']*s['pv_spares']/100,76:excel_round(s['connections']*s['meter_spares']/100),86:1+excel_round(z['pv']/s['shipping_capacity'])})
    if not baseline and z['pv']>0 and s.get('pv_inverter_kw') is not None:
        q[23]=s['pv_inverter_kw']
    if 'configuration' in p:q[24]=int(z['battery']>0)
    r[75]=r[21];r[76]=r[65]
    total={i:q[i]*r[i] for i in r}
    for i,parts in SUBTOTALS.items():
        if i!=91:total[i]=sum(total[x] for x in parts)
    bases={87:sum(total[x] for x in [83,78,70,60,46,38,29,17]),88:sum(total[x] for x in [78,65,66,67,68,37,36,29]),89:sum(total[x] for x in [78,65,66,67,68,60,37,36,35,34,29])}
    for i,k in [(87,'logistics'),(88,'duties'),(89,'vat')]:q[i]=s[k]/100;r[i]=bases[i];total[i]=q[i]*r[i]
    bases[90]=sum(total[x] for x in [89,88,86,83,78,70,60,46,38,29,17]);q[90]=s['epc']/100;r[90]=bases[90];total[90]=q[90]*r[90]
    total[91]=sum(total[x] for x in SUBTOTALS[91]);total[93]=sum(total[x] for x in SUBTOTALS)
    assets={'pv':sum(total[x] for x in [21,22,23,75]),'battery':total[24]+total[25],'power':total[30],'diesel':total[28],'grid':sum(total[x] for x in [46,60,70])}
    grants=sum(assets[k]*p['components'][k]['grant']/100 for k in KEYS)+(total[93]-sum(assets.values()))*s['grant_other']/100
    equity=total[93]-grants-s['community_contribution']
    result={'quantities':q,'rates':r,'totals':total,'assets':assets,'gross':total[93],'grants':grants,'equity':equity,'converted_total':total[93]*s['fx_rate']}
    if not baseline:
        # Select already priced lines. Skipping a budget item must not alter
        # any tax base, grant, asset cost or cash flow.
        flags=p.get('boq_budget',{})
        if flags:
            eligible={n:total[n] for rows in SUBTOTALS.values() for n in rows if flags.get(str(n),True)}
            result.update(budget_gross=math.fsum(eligible.values()),
                          budget_assets={k:math.fsum(eligible.get(n,0.) for n in rows) for k,rows in BOQ_ASSET_ROWS.items()})
        else:
            result.update(budget_gross=total[93],budget_assets=assets.copy())
    return result

import demand as customer_plan

def profile_rows(p, replay=False):
    """Check the original profiles or a year replay with preserved source rows."""
    s=p['settings']
    grouped={}
    for idx,row in enumerate(p['profiles'],1):
        row['_row']=row.get('_row',idx+6) if replay else idx+6
        pid=str(row.get('profile','Base'));t=row.get('timestamp')
        try:t=t if isinstance(t,datetime) else datetime.fromisoformat(str(t))
        except ValueError:raise ValueError(f'Profile row {idx}: timestamp must be YYYY-MM-DD HH:MM.')
        if t.tzinfo:raise ValueError('Use local standard time without timezone offsets or DST.')
        kw=row.get('load_kW');energy=row.get('load_kWh')
        kw=None if kw in (None,'') else numeric(kw,f'Profile row {idx} load kW')
        energy=None if energy in (None,'') else numeric(energy,f'Profile row {idx} load kWh')
        if kw is None and energy is None:raise ValueError(f'Profile row {idx}: load is missing.')
        if kw is not None and energy is not None and not math.isclose(kw*s['step'],energy,rel_tol=1e-7,abs_tol=1e-7):raise ValueError(f'Profile row {idx}: kW and kWh disagree.')
        row['load_kW']=kw if kw is not None else energy/s['step'];row['timestamp']=t.isoformat(sep=' ');row['profile']=pid
        if s['pv_mode']=='AC factor':row['factor']=numeric(row.get('pv_capacity_factor'),f'Profile row {idx} PV factor')
        elif s['pv_mode']=='Irradiance':row['factor']=numeric(row.get('irradiance_W_m2'),f'Profile row {idx} irradiance')*s['pv_pr']/1000
        elif s['pv_mode']=='No PV':row['factor']=0.0
        else:raise ValueError('Choose PV input mode.')
        row['priority']=0 if s['priority_mode']=='None' else row['load_kW'] if s['priority_mode']=='All' else numeric(row.get('priority_load_kW'),f'Profile row {idx} priority')
        if row['priority']>row['load_kW']+1e-8:raise ValueError(f'Profile row {idx}: priority exceeds total load.')
        if s['grid_mode']=='Profile' and s['system']!='Off-grid':
            if row.get('grid_available') not in (0,1):raise ValueError(f'Profile row {idx}: grid_available must be 0/1.')
        for field,k in [('grid_price','buy_price'),('export_price','sell_price')]:row[field]=0.0 if s['system']=='Off-grid' or field=='export_price' and not system_config.enabled(p,'grid_export') else numeric(s[k] if s['prices']=='Constant' else row.get(field),f'Profile row {idx} {field}')
        rows=grouped.setdefault(pid,[])
        if rows and t-datetime.fromisoformat(rows[-1]['timestamp'])!=timedelta(hours=s['step']):raise ValueError(f'Profile {pid}: duplicate timestamp or interval gap at {t}.')
        rows.append(row)
    if not grouped:raise ValueError('Import a load profile first.')
    for pid,rows in grouped.items():
        if sum(r['load_kW'] for r in rows)<=0:raise ValueError(f'Profile {pid}: demand must be positive.')
        if len(rows)*s['step']>8784:raise ValueError(f'Profile {pid}: split multiple years into separate profile IDs.')
        if s['period_mode']=='Full year':
            first=datetime.fromisoformat(rows[0]['timestamp']);last=datetime.fromisoformat(rows[-1]['timestamp'])+timedelta(hours=s['step'])
            try:end=first.replace(year=first.year+1)
            except ValueError:raise ValueError('A full-year profile cannot start on 29 February.')
            if last!=end:raise ValueError(f'Profile {pid} is not a full year. Explicitly select Annualize sample if appropriate.')
        elif s['period_mode']!='Annualize sample':raise ValueError('Confirm profile treatment.')
    return grouped

CHARGE_FIELDS=('pv_charge_enabled','charge_order','grid_charge_enabled','grid_charge_limit',
               'grid_charge_target','grid_charge_soc','grid_charge_tou','grid_charge_hours',
               'diesel_charge_battery','diesel_charge_target','diesel_charge_online')


def charging_settings(settings,baseline=False):
    """Select the charging rules without changing load dispatch or initial SOC."""
    if not baseline:return settings
    # In earlier saves, BAU had solar surplus and shared diesel controls only.
    side={key:settings['bau_'+key] for key in CHARGE_FIELDS if 'bau_'+key in settings}
    side.setdefault('diesel_charge_battery',settings.get('diesel_charge_battery',False))
    side.setdefault('diesel_charge_target',settings.get('diesel_charge_target','Blackout reserve'))
    side['system']=settings['system']
    return side


def charging_policy(s):
    if truth(s.get('diesel_charge_battery',False)) and s.get('diesel_charge_target','Blackout reserve') not in ('Blackout reserve','Full battery'):
        raise ValueError('Choose a diesel charging target (diesel_charge_target).')
    for field in ('pv_charge_enabled','diesel_charge_online'):
        if field in s:truth(s[field])
    order=str(s.get('charge_order','pv,grid,diesel')).split(',')
    if sorted(order)!=['diesel','grid','pv']:
        raise ValueError('Charging priority must include PV, grid and diesel once each.')
    if s['system']=='Off-grid' or not truth(s.get('grid_charge_enabled',False)):
        return order,0,None,None
    limit=s.get('grid_charge_limit')
    limit=math.inf if limit is None else numeric(limit,'Grid charging kW',1e-9)
    target=s.get('grid_charge_target','Blackout reserve')
    if target=='Custom SOC':
        fraction=numeric(s.get('grid_charge_soc',40),'Grid charging SOC',0,100)/100
    elif target in ('Full battery','Blackout reserve'):
        fraction=1 if target=='Full battery' else None
    else:raise ValueError('Choose a grid charging target.')
    hours=None
    if truth(s.get('grid_charge_tou',False)):
        hours=s.get('grid_charge_hours',[])
        if not isinstance(hours,list) or not hours or any(type(h)!=int or not 0<=h<24 for h in hours):
            raise ValueError('Choose at least one grid charging hour from 00 to 23.')
        hours=set(hours)
    return order,limit,fraction,hours


def validate(p):
    if 'retain_bau_sizes' not in p['settings']:p['settings']['retain_bau_sizes']=p['settings'].get('retain_bau_pv',False) is True
    for k,v in {**DIESEL_DEFAULTS,**SERVICE_DEFAULTS,**existing_assets.DEFAULTS}.items():p['settings'].setdefault(k,v)
    system_config.apply(p)
    s=p['settings']
    if not system_config.selected(p,'pv') or s.get('pv_inverter_kw') in (None,''):
        s.pop('pv_inverter_kw',None)
    else:
        s['pv_inverter_kw']=numeric(s['pv_inverter_kw'],'PV inverter power (kW AC)',1e-9)
    if system_config.selected(p,'battery'):charging_policy(s)
    if s.get('power_mode','C-rate')!='C-rate':
        raise ValueError('Project BESS power must follow capacity × C-rate. Review the project C-rate before running an older independent-power design.')
    s['power_mode']='C-rate'
    bau_battery=system_config.selected(p,'battery','bau_components')
    if bau_battery:
        try:charging_policy(charging_settings(s,True))
        except ValueError as error:raise ValueError('BAU: '+str(error)) from error
    shared_bau_rate=bau_battery and s.get('bau_power_mode','Follow project')=='Follow project'
    # Do not multiply a deselected BAU battery by an old or empty custom rate.
    if not bau_battery:s['bau_power_mode']='Follow project'
    s['c_rate']=numeric(s.get('c_rate'),'Battery C-rate',1e-9) if system_config.selected(p,'battery') or shared_bau_rate else 1.
    # These retained input cells are inactive. New kW are derived from kWh.
    p['components']['power'].update(fixed=0,min=0,max=0,optimize=False)
    investment.prepare(p)
    if not investment.preliminary(p):
        flags=p.get('boq_budget',{})
        if not isinstance(flags,dict) or any(row not in BOQ_COST_ROWS or not isinstance(flag,bool) for row,flag in flags.items()):
            raise ValueError('BoQ budget choices must be true or false for individual cost rows.')
    currency_inputs.normalize(p)
    sizing_search.validate(p,KEYS)
    s=p['settings']
    if s['bau_cost_mode'] not in ['Independent amounts','Estimate from project costs']:raise ValueError('Choose the existing-asset lifecycle cost method.')
    for key in ['retain_bau_sizes','existing_pv_blackout_project','existing_pv_blackout_bau']:s[key]=truth(s[key])
    if s['use_bau'] and existing_assets.independent(p):
        for key in KEYS:
            if system_config.selected(p,key,'bau_components'):
                for prefix in ['om','replacement','residual']:numeric(s['bau_'+prefix+'_'+key],'BAU '+key+' '+prefix)
    life=int(numeric(s['life'],'Economic life',1,100))
    if 'pv_degradation_pct' in s and not system_config.enabled(p,'pv'):s['pv_degradation_pct']=0.
    if 'diesel_min_start_pct' in s and not system_config.enabled(p,'diesel'):s['diesel_min_start_pct']=0.
    service_levels.validate(s,numeric,truth)
    choices={'study':['Simulate','Optimize'],'power_mode':['C-rate'],'diesel_mode':['Backup','Dispatchable'],'priority_mode':['None','All','Profile'],'prices':['Profile','Constant'],'grid_mode':['Always available','Profile','Random'],'outage_period':['daily','weekly','monthly'],'revenue_mode':['Export only','Retail and export'],'om_mode':['Component percentages','ADV itemized']}
    choices.update(diesel_start_trigger=['At outage start','When needed'],startup_load_scope=['All load','Priority load only'],battery_running_scope=['All load','Priority load only','Disabled'],outage_dispatch_order=['Battery, then Diesel','Diesel, then Battery'],diesel_charge_target=['Blackout reserve','Full battery'],initial_soc_mode=['Fixed percentage','Minimum plus reserve'],annual_state_mode=['Continuous','Repeat initial state'])
    random_outages=s['system']!='Off-grid' and s['grid_mode']=='Random'
    if not random_outages:choices.pop('outage_period')
    if s['system']=='Off-grid':
        choices.pop('grid_mode')
        choices.pop('prices')
    if not truth(s['diesel_charge_battery']):choices.pop('diesel_charge_target')
    for key,allowed in choices.items():
        if s.get(key,OPERATING_DEFAULTS.get(key)) not in allowed:raise ValueError(f'{key}: choose one of {allowed}.')
    for key in ['container_units','fence_length','mv_poles','mv_line','stepup','stepdown','shs','pv_spares','meter_spares','logistics','duties','vat','epc']:
        numeric(s[key],key)
    if s['system']!='Off-grid' and s['prices']=='Constant':
        numeric(s['buy_price'],'buy_price')
        if system_config.enabled(p,'grid_export'):numeric(s['sell_price'],'sell_price')
    if s['om_mode']=='ADV itemized':
        for key in ['watchmen','watchman_salary','technicians','technician_salary','linemen','lineman_salary','monitoring_fixed','monitoring_threshold','monitoring_per_kw','repairs_pct','billing_pct']:
            numeric(s[key],key)
    sampled_search=s['study']=='Optimize' and s['search_method']!='Complete search'
    for key in (['outage_seed'] if random_outages else [])+(['seed'] if sampled_search else []):
        n=numeric(s[key],key)
        if n!=int(n):raise ValueError(key+' must be an integer.')
    if life!=s['life']:raise ValueError('Economic life must be an integer.')
    if s['system'] not in ['Grid connected','Off-grid']:raise ValueError('Choose system type.')
    if s['objective'] not in ['Max NPV','Max IRR','Max load served','Multi-objective']:raise ValueError('Choose an objective.')
    if s['step'] not in [0.25,0.5,1]:raise ValueError('Time step must be 0.25, 0.5 or 1 hour.')
    if s['pv_mode']=='Irradiance':numeric(s['pv_pr'],'pv_pr',1e-9,1)
    for k in ['rte','diesel_pf']:numeric(s[k],k,1e-9,1)
    numeric(s['dod'],'Battery DoD',0,1);numeric(s['distribution_loss'],'Distribution loss',0,1)
    if s.get('initial_soc_mode','Fixed percentage')=='Fixed percentage':
        numeric(s['initial_soc'],'Initial SOC',0,100)
        if s['initial_soc'] < 100*(1-s['dod'])-1e-9:raise ValueError('Initial SOC is below the technical minimum SOC.')
    enforce_reserve=truth(s.get('reserve_design_enforced',False))
    if 'reserve_design_enforced' in s:s['reserve_design_enforced']=enforce_reserve
    if not enforce_reserve and s['reserve']==0:
        for key in ('reserve_extra_power_kW','reserve_coverage_pct'):
            if key in s:s[key]=OPERATING_DEFAULTS[key]
    numeric(s.get('reserve_extra_power_kW',0),'Extra reserve power',0)
    numeric(s.get('reserve_coverage_pct',100),'Critical-load time coverage (%)',0,100)
    if s.get('bau_power_mode','Follow project') not in ['Follow project','Independent','C-rate']:raise ValueError('Choose the BAU battery power mode.')
    if bau_battery and existing_assets.power_mode(p,'bau_components')=='C-rate':numeric(existing_assets.c_rate(p,'bau_components'),'BAU battery C-rate',1e-9)
    if enforce_reserve and s['priority_mode']=='None':raise ValueError('Define priority loads before enforcing the critical-load reserve design.')
    for k in ['reserve','startup_hours','load_margin','unserved_cost','export_limit','connections','poles','main_line','branch_line','grid_emissions','diesel_emissions','community_contribution']:numeric(s[k],k)
    numeric(s['grant_other'],'Grant on remaining project costs',0,100)
    for flag,key in [('limit_unserved','max_unserved_pct'),('limit_priority_unserved','priority_unserved_pct')]:
        s[flag]=truth(s[flag])
        if s[flag] and (key!='priority_unserved_pct' or s['priority_mode']!='None'):numeric(s[key],key,0,100)
    for k in ['base_currency','display_currency']:
        if not isinstance(s[k],str) or len(s[k])!=3 or not s[k].isascii() or not s[k].isupper() or not s[k].isalpha():raise ValueError(k+': specify a three-letter currency code in '+('Project setup' if k=='base_currency' else 'Prices & funding')+'.')
    for k in ['streetlight_spacing','shipping_capacity','c_rate','fx_rate']:numeric(s[k],k,1e-9)
    if s['base_currency']==s['display_currency'] and s['fx_rate']!=1:raise ValueError('Same report and cost currency requires exchange rate 1.')
    if s['base_currency']!=s['display_currency'] and (not s['fx_date'] or not s['fx_source']):raise ValueError('Record exchange-rate date and source.')
    if sorted(s['dispatch_order'].replace(' ','').split(','))!=['battery','diesel','grid']:raise ValueError('Dispatch order must contain battery,grid,diesel exactly once.')
    for k in ['inputs_reviewed','use_bau','use_battery_grid','diesel_charge_battery']:s[k]=truth(s[k])
    if s['study']=='Optimize' and pareto.requires_bau(s) and not s['use_bau']:
        objective='Max IRR' if s['objective']=='Max IRR' or pareto.enabled(s) and 'Max IRR' in s.get('pareto_objectives',[]) else 'Max NPV'
        raise ValueError(objective+' optimization requires a BAU reference. Enable BAU comparison and configure the reference system before optimizing incremental returns. Fixed-size simulations can run without BAU.')
    if system_config.enabled(p,'diesel') and s['priority_mode']=='None' and (s['startup_load_scope']=='Priority load only' or system_config.enabled(p,'battery') and s['battery_running_scope']=='Priority load only'):raise ValueError('Define priority loads before choosing priority-only coverage.')
    if len(p['years'])!=life:raise ValueError('Years must contain exactly one row per economic year.')
    if not s.get('growth_enabled') and s.get('estimate_energy',False):
        # Old projects retain the preference in their saved input; a repeated
        # or custom annual-profile study physically simulates every year.
        s['estimate_energy']=False
    if s.get('growth_enabled'):
        repeated=['profile']
        if not customer_plan.active(p):repeated+=['households','businesses','anchors','hh_share','business_share','anchor_share']
        for year in p['years'][5:]:
            for key in repeated:year[key]=p['years'][4][key]
    grouped=profile_rows(p)
    customer_plan.prepare(p)
    if s.get('growth_enabled') and life>5 and 'post_growth_pct' in s:
        s['post_growth_pct']=numeric(s['post_growth_pct'],'Annual demand growth after year 5 (%)')
        if s['post_growth_pct']:
            try:
                factor=customer_plan.demand_factor(s,life)
                rows=grouped.get(str(p['years'][4]['profile']),())
                demand=sum(r['load_kW'] for r in rows)*s['step']*(1+s['load_margin']/100)*(1+s['distribution_loss'])
                if s['period_mode']=='Annualize sample' and rows:demand*=8760/(len(rows)*s['step'])
                if not math.isfinite(demand*factor*life):raise OverflowError
            except OverflowError:
                raise ValueError('Annual demand growth after year 5 is too large for this study horizon.') from None
    for i,y in enumerate(p['years'],1):
        if y['year']!=i:raise ValueError(f'Years: expected year {i}.')
        y['profile']=str(y['profile'])
        if y['profile'] not in grouped:raise ValueError(f'Year {i}: profile {y["profile"]!r} not found.')
        for k in YEAR_KEYS:
            if k not in ['year','profile']:y[k]=numeric(y[k],f'Year {i}: {k}',-99.9 if k=='discount' else 0)
        for k in COMPONENT_FACTOR_KEYS:
            if k in y:y[k]=numeric(y[k],f'Year {i}: {k}')
        if system_config.enabled(p,'demand_categories') and not customer_plan.active(p) and abs(y['hh_share']+y['business_share']+y['anchor_share']-100)>1e-6:raise ValueError(f'Year {i}: category shares must add to 100%.')
        for k,share in [('households','hh_share'),('businesses','business_share'),('anchors','anchor_share')]:
            if y[k]==0 and y[share]>0:raise ValueError(f'Year {i}: positive energy share with zero {k}.')
        if y['diesel_yield']<=0:raise ValueError(f'Year {i}: diesel yield must be positive.')
    if s.get('service_enabled') and s.get('service_scope')=='Priority' and not any(
            row['priority']>service_levels.EPSILON for name in {y['profile'] for y in p['years']} for row in grouped[name]):
        raise ValueError('Minimum priority service hours require nonzero priority demand.')
    for scope in ['components','bau_components']:
        for k in KEYS:
            c=p[scope][k]
            for f in ['fixed','min','max','om','grant','replacement_year','replacement_pct','residual']:c[f]=numeric(c[f],scope+' '+k+' '+f)
            if c['min']>c['max']:raise ValueError(k+': minimum exceeds maximum.')
            if c['grant']>100 or c['residual']>100:raise ValueError(k+': grant and residual must be <=100%.')
            if c['replacement_year']!=int(c['replacement_year']):raise ValueError(k+': replacement year must be an integer; 0 disables replacement.')
            c['optimize']=truth(c['optimize'])
    if s['system']!='Off-grid' and s['reserve']>0 and not enforce_reserve:
        for scope in ['components']+(['bau_components'] if s['use_bau'] else []):
            if not system_config.selected(p,'battery',scope):continue
            if scope=='bau_components' and s.get('initial_soc_mode')=='Minimum plus reserve':continue
            c=p[scope]['battery'];optimizing=scope=='components' and s['study']=='Optimize' and c['optimize']
            capacity=c['max' if optimizing else 'fixed']
            if scope=='components' and existing_assets.enabled(p) and optimizing:capacity+=existing_assets.reference(p)['battery']
            usable=capacity*s['dod']
            if s['reserve']>usable+1e-7:raise ValueError(f'Blackout reserve {s["reserve"]:g} kWh exceeds {usable:g} kWh usable battery energy in {"the optimization maximum" if optimizing else "BAU" if scope=="bau_components" else "the fixed design"}. Reserve is stored above the technical minimum SOC; increase battery capacity or reduce the reserve.')
    for k,v in p['boq_rates'].items():
        if k in ['75','76']:continue  # Linked prices are derived from their main items.
        if not system_config.rate_required(p,k) and (v is None or v==''):p['boq_rates'][k]=0
        else:p['boq_rates'][k]=numeric(v,'BoQ unit rate row '+str(k))
    for k,source in [('75','21'),('76','65')]:p['boq_rates'][k]=p['boq_rates'][source]
    if s['pv_mode']=='No PV' and any(p['components']['pv'][k]>0 for k in ['fixed','min','max']):raise ValueError('No PV requires zero PV sizes.')
    cases=[c for c in p['scenarios'] if truth(c['enabled'])]
    if not cases:raise ValueError('Enable a scenario.')
    if len(set(c['name'] for c in cases))!=len(cases):raise ValueError('Scenario names must be unique.')
    for c in cases:
        for k in ['pv_budget','bess_budget','total_budget']:numeric(c[k],c['name']+' '+k)
        if random_outages:numeric(c['outage_hours'],c['name']+' outage_hours')
        if c['budget_mode'] not in ['None','Separate','Shared']:raise ValueError('Choose scenario budget mode.')
        if not c.get('changes'):
            for pid in {y['profile'] for y in p['years']}:validate_outage_quota(grouped[pid],s,c,pid)
    if s.get('estimate_energy') and life>6:
        if any(y['profile']!=p['years'][4]['profile'] for y in p['years'][5:]):
            raise ValueError('Use the year 5 profile for all later years or simulate every year to keep different profiles.')
        if s.get('service_enabled') and s.get('service_aggregation')!='Average':
            raise ValueError('Simulate every year to verify minimum service hours in every period.')
        if (s.get('dispatch_change_year') or 0)>5:
            raise ValueError('Simulate every year for a dispatch change after year 5.')
        # Off-grid operation has a single initial outage, or the same restart
        # every year. A new grid outage requires actual state at each onset.
        if enforce_reserve and system_config.has_project_reserve_components(p) and s['system']!='Off-grid':
            mature=grouped[p['years'][4]['profile']]
            if ((s['grid_mode']=='Profile' and any(not r['grid_available'] for r in mature)) or
                (s['grid_mode']=='Random' and any(float(c['outage_hours'])>0 for c in cases))):
                raise ValueError('Simulate every year to verify the battery reserve at each blackout start.')
    if sampled_search:
        for k in ['population','generations','tournament']+([] if pareto.enabled(s) else ['elite']):
            n=numeric(s[k],k,1)
            if n!=int(n):raise ValueError(k+' must be an integer.')
        if s['population']<4 or not pareto.enabled(s) and s['elite']>=s['population'] or s['tournament']>s['population']:raise ValueError('GA requires population >=4 and tournament <= population; single-objective search also requires elite < population.')
        numeric(s['mutation'],'Mutation',0,1)
        sizing_search.validate_ga_limit(p,KEYS)
    p.pop('_autonomy_plan',None)
    if autonomy.enabled(p):
        p['_autonomy_plan']=autonomy.prepare(p,grouped)
    return grouped,cases

def validate_outage_quota(rows,s,case,profile=None):
    """Check quotas before a run, including incomplete days/weeks/months."""
    if s['system']=='Off-grid' or s['grid_mode']!='Random':return {},0
    groups={}
    for i,r in enumerate(rows):
        t=datetime.fromisoformat(r['timestamp']);key=t.date() if s['outage_period']=='daily' else t.isocalendar()[:2] if s['outage_period']=='weekly' else (t.year,t.month)
        groups.setdefault(key,[]).append(i)
    n=case['outage_hours']/s['step']
    if not math.isclose(n,round(n),rel_tol=0,abs_tol=1e-8):raise ValueError(f'{case["name"]}: blackout hours must be a multiple of the time step.')
    n=round(n)
    for period,ids in groups.items():
        if n>len(ids):raise ValueError(f'{case["name"]}: blackout quota {case["outage_hours"]:g} h exceeds {len(ids)*s["step"]:g} available hours in {s["outage_period"]} period {period} of profile {profile or rows[0].get("profile","Base")}. Partial periods cannot contain a full-period quota.')
    return groups,n

def availability(rows,s,case,year):
    if s['system']=='Off-grid':return [0]*len(rows)
    if s['grid_mode']=='Always available':return [1]*len(rows)
    if s['grid_mode']=='Profile':return [int(r['grid_available']) for r in rows]
    rng=random.Random(int(s['outage_seed'])+year);groups,n=validate_outage_quota(rows,s,case);a=[1]*len(rows)
    for ids in groups.values():
        if not n:continue
        # Random partition of exactly n outage intervals; zeros separating events.
        ev=rng.randint(1,min(n,len(ids)-n+1));cuts=[0]+sorted(rng.sample(range(1,n),ev-1))+[n];lengths=[cuts[i+1]-cuts[i] for i in range(ev)]
        spare=len(ids)-n-(ev-1);bars=[-1]+sorted(rng.sample(range(spare+ev),ev))+[spare+ev]
        gaps=[bars[i+1]-bars[i]-1 for i in range(ev+1)];pos=gaps[0]
        for i,l in enumerate(lengths):
            for j in range(pos,pos+l):a[ids[j]]=0
            pos+=l+1+gaps[i+1]
    return a

def sizes(p,scope='components'):
    z={k:p[scope][k]['fixed'] for k in KEYS}
    if existing_assets.power_mode(p,scope)=='C-rate':z['power']=z['battery']*existing_assets.c_rate(p,scope)
    if p['settings']['system']=='Off-grid':z['grid']=0
    return z

def battery_state(settings,z,baseline=False):
    """Initial inventory and reserve target; never refill the BESS at an outage."""
    s={**OPERATING_DEFAULTS,**settings};floor=z['battery']*(1-s['dod'])
    project_only=s['initial_soc_mode']=='Minimum plus reserve' or s['reserve_design_enforced']
    selected_reserve=0. if baseline and project_only else s['reserve']
    target=floor+selected_reserve if s['initial_soc_mode']=='Minimum plus reserve' else z['battery']*s['initial_soc']/100
    initial=min(z['battery'],target)
    return dict(initial_soc_mode=s['initial_soc_mode'],initial_soc_target_kWh=target,
        initial_soc_kWh=initial,initial_soc_pct=100*initial/z['battery'] if z['battery'] else None,
        initial_soc_capacity_shortfall_kWh=max(0,target-z['battery']),
        selected_stored_reserve_kWh=selected_reserve,reserve_target_soc_kWh=floor+selected_reserve)


def reserve_requirements(p,grouped):
    """Excel PERCENTILE.INC over selected equal-duration critical-load intervals.

    Include zeros, use the mature profile in growth mode or count each
    selected profile once otherwise, and never credit PV. The
    percentile is a design threshold, not a promise of service or peak fraction.
    """
    s=p['settings'];profiles={year['profile'] for year in p['years']}
    if s.get('growth_enabled'):profiles={p['years'][min(5,len(p['years']))-1]['profile']}
    loads=sorted(row['priority'] for profile in profiles for row in grouped[profile])
    coverage=s.get('reserve_coverage_pct',100);rank=(len(loads)-1)*coverage/100;index=math.floor(rank)
    factor=(1+s['load_margin']/100)*(1+s['distribution_loss'])
    design=(loads[index]+(loads[min(index+1,len(loads)-1)]-loads[index])*(rank-index))*factor
    peak=loads[-1]*factor;threshold=design+s.get('reserve_extra_power_kW',0)
    covered=sum(load*factor<=threshold+1e-9 for load in loads)
    power=threshold if s['startup_hours']>0 else 0.
    return dict(critical_peak_kW=peak,critical_design_kW=design,reserve_coverage_pct=coverage,
        observed_time_coverage_pct=100*covered/len(loads),covered_hours=covered*s['step'],profile_hours=len(loads)*s['step'],required_battery_power_kW=power,
        minimum_stored_reserve_kWh=power*s['startup_hours']/math.sqrt(s['rte']))


def simulated_years(settings,years):
    """Intermediate-year estimation belongs only to the explicit five-year growth pathway."""
    if len(years)>6 and truth(settings.get('growth_enabled',False)) and truth(settings.get('estimate_energy',False)):
        return years[:5]+years[-1:]
    return years


def sizing_reference_index(p):
    """One repeated annual input: size on Y1. Growth or distinct annual inputs: representative Y5."""
    years=p['years']
    if not p['settings'].get('growth_enabled',False) and len({y['profile'] for y in years})<=1:
        return 0
    return min(5,len(years))-1


def interpolate_annual(year,first,last,settings=None):
    """Interpolate physical totals and unscaled interval-weighted prices.

    No financial cash flow, annual multiplier, service ratio or replay state
    is interpolated. Both anchors use the same profile and time step.
    """
    weight=(year['year']-first['year'])/(last['year']-first['year'])
    row=dict(year=year['year'],profile=year['profile'],estimated=True)
    for key,value in first.items():
        if key in ('year','profile','estimated','dispatch_start','grid_cost','export_revenue','service_pct','service'):
            continue
        row[key]=value+(last[key]-value)*weight
    row['grid_cost']=row['base_grid_cost']*year['grid_factor']
    row['export_revenue']=row['base_export_revenue']*year['export_factor']
    row['service_pct']=100*row['service_hours']/row['demand_hours'] if row['demand_hours'] else None
    if 'service' in first:
        row['service']=service_levels.estimated_service(settings or first['service'],row,first,last)
    return row


def operate(p,z,grouped,calendars,detail=False,progress=None,*,dispatch_year=None,start_state=None,soc_means=None):
    """Constant input powers; chronological startup/service phases inside each row.

    Output powers are averages over the original input interval. A row may show
    charge and discharge because they occur in successive phases, never together.
    A demand-triggered start is assessed at an input boundary for the whole row.
    """
    resolved=existing_assets.resolve(p,z,p.get('_baseline',False));z=resolved['total']
    s={**DIESEL_DEFAULTS,**OPERATING_DEFAULTS,**service_levels.DEFAULTS,**p['settings']};dt=s['step'];eff=math.sqrt(s['rte'])
    if p.get('_baseline'):
        for key in ['dispatch_order','outage_dispatch_order']:
            if s.get('bau_'+key):s[key]=s['bau_'+key]
    custom_demand=customer_plan.active(p)
    priority_hours=s['service_enabled'] and s['service_scope']=='Priority'
    initial=battery_state(s,z,p.get('_baseline',False));soc=initial['initial_soc_kWh'];floor=z['battery']*(1-s['dod']);loss=s['distribution_loss']
    reserve=min(z['battery'],initial['reserve_target_soc_kWh'])
    # Retained modules keep their own inverter. Clip only new PV, before dispatch.
    inverter=None if p.get('_baseline') else s.get('pv_inverter_kw')
    policy=charging_settings(s,p.get('_baseline',False))
    sources,grid_limit,fraction,windows=charging_policy(policy) if z['battery'] else ([],0,None,None)
    pv_enabled=truth(policy.get('pv_charge_enabled',True))
    grid_target=reserve if fraction is None else z['battery']*fraction
    diesel_enabled=truth(policy.get('diesel_charge_battery',False))
    diesel_online=truth(policy.get('diesel_charge_online',bool(grid_limit)))
    diesel_target=z['battery'] if policy.get('diesel_charge_target')=='Full battery' else reserve
    change_year=None if p.get('_baseline') else s.get('dispatch_change_year')
    ready=False;timer=0.;outage=0;dispatch=[];annual=[];repeated_years={}
    minimum_start_kW=z['diesel']*s.get('diesel_min_start_pct',0)/100
    if start_state is not None:
        soc=start_state['starting_soc']
        ready,timer,outage=start_state['dispatch_start']
    flow_keys=['pv_to_load','pv_charge','diesel_to_battery','discharge','grid','diesel_to_load','export','curtail','unserved','priority_unserved']
    if grid_limit:flow_keys.append('grid_to_battery')
    # Continuous mode carries the last simulated state (year 5) directly
    # into the final year. Skipped years never produce artificial intervals.
    physical_years=simulated_years(s,p['years'])
    for y in physical_years:
        if progress:progress(y['year'],len(p['years']))
        later=change_year and y['year']>=change_year
        order=(s.get('later_dispatch_order') if later else None) or s['dispatch_order']
        order=order.replace(' ','').split(',')
        outage_order=(s.get('later_outage_dispatch_order') if later else None) or s['outage_dispatch_order']
        running_order=['battery','diesel'] if outage_order=='Battery, then Diesel' else ['diesel','battery']
        rows=grouped[y['profile']];a=calendars[y['year']]
        repeating=s['annual_state_mode']=='Repeat initial state'
        if repeating:soc=initial['initial_soc_kWh'];ready=False;timer=0.;outage=0
        # Windowing only changes which physical intervals are recorded.
        capture=detail and (dispatch_year is None or dispatch_year==y['year'])
        dispatch_start=[ready,timer,outage] if dispatch_year is not None else None
        year_start=soc;outage_start_shortfall=0.;base_grid_cost=base_export_revenue=0.
        # Reuse only independently restarted physical years with the exact same
        # profile and realized calendar. Annual prices are applied separately.
        # Detailed exports still run their full dispatch and year-specific labels.
        pv_factor=(1-s['pv_degradation_pct']/100)**(y['year']-1)
        # Growth changes only the physical demand and priority, never the source profile.
        demand_factor=customer_plan.demand_factor(s,y['year'])
        load_factor=demand_factor*(1+s['load_margin']/100)
        repeat_key=(y['profile'],tuple(a),pv_factor if z['pv'] else 1,demand_factor,later) if repeating and not detail else None
        if repeat_key is not None and repeat_key in repeated_years:
            previous=repeated_years[repeat_key]
            if soc_means is not None:
                soc_means[y['year']]=soc_means[previous['year']]
            annual.append({**previous,'year':y['year'],'pv_factor':pv_factor,
                'grid_cost':previous['base_grid_cost']*y['grid_factor'],
                'export_revenue':previous['base_export_revenue']*y['export_factor']})
            if s['service_enabled'] and previous['service']['worst']:
                annual[-1]['service']={**previous['service'],'worst':{**previous['service']['worst'],'year':y['year']}}
            soc=previous['ending_soc']
            continue
        clock=service_levels.ServiceClock(s,y['year'],rows) if s['service_enabled'] else None
        service_hours=demand_hours=soc_total=0.
        tot={k:0. for k in ['load','served','unserved','priority','priority_unserved','pv','grid','diesel','diesel_to_load','diesel_to_battery','pv_charge','export','curtail','charge','discharge','grid_cost','export_revenue','blackout_h','distribution_losses','diesel_startup_h','diesel_running_h','diesel_start_events','startup_priority_unserved','startup_nonpriority_unserved']}
        if inverter is not None:tot['pv_clipping']=0.
        if grid_limit:tot['grid_to_battery']=0.
        for idx,(r,ok) in enumerate(zip(rows,a)):
            charging_now=ok and grid_limit and (windows is None or int(r['timestamp'][11:13]) in windows)
            if not ok and outage==0:outage_start_shortfall=max(outage_start_shortfall,max(0,initial['reserve_target_soc_kWh']-soc))
            start=soc;outage=0 if ok else outage+1
            endload=r['load_kW']*load_factor;load=endload*(1+loss)
            priority=r['priority']*load_factor;critical=priority*(1+loss)
            baseline=p.get('_baseline',False);existing=resolved['retained']['pv']
            live=ok or s['existing_pv_blackout_bau' if baseline else 'existing_pv_blackout_project']
            if inverter is None:
                pv=(resolved['new']['pv']+(existing if live else 0.))*r['factor']*pv_factor
            else:
                available=resolved['new']['pv']*r['factor']*pv_factor
                clipped=max(0.,available-inverter)
                pv=min(available,inverter)+(existing*r['factor']*pv_factor if live else 0.)
                tot['pv_clipping']+=clipped*dt
            command=False;startup_h=running_h=islanded_h=0.
            if ok:
                timer=0.;phases=[(dt,'grid')]
            else:
                if z['diesel']>0 and not ready and timer<=1e-12:
                    deficit=max(0,load-pv)
                    can_cover=deficit<=z['power']+1e-12 and deficit*dt<=max(0,soc-reserve)*eff+1e-12
                    if deficit+1e-12>=minimum_start_kW and (s['diesel_start_trigger']=='At outage start' or not can_cover):
                        command=True;timer=s['startup_hours']
                engaged=z['diesel']>0 and (ready or timer>1e-12 or command)
                startup_h=min(dt,timer) if engaged else 0.
                running_h=max(0,dt-startup_h) if engaged else 0.
                islanded_h=dt if not engaged else 0.
                phases=[(startup_h,'startup'),(running_h,'running'),(islanded_h,'islanded')]
            energy={k:0. for k in flow_keys};startup_critical=startup_noncritical=startup_battery=0.
            for hours,phase in phases:
                if hours<=1e-12:continue
                allowed=critical if phase=='startup' and s['startup_load_scope']=='Priority load only' else load
                f={k:0. for k in flow_keys};f['pv_to_load']=min(allowed,pv);remaining=allowed-f['pv_to_load']
                surplus=max(0,pv-f['pv_to_load'])
                # The design reserve may be released only during generator startup.
                # Once diesel is running, prevent battery-first dispatch from
                # spending the next blackout's protected energy. Surplus SOC
                # above the target may still serve load before diesel.
                protected=reserve if (phase=='grid' or
                    phase=='islanded' and z['diesel']>0 or
                    phase=='running' and s['reserve_design_enforced']) else floor
                for source in order if ok else running_order if phase=='running' else ['battery']:
                    if source=='battery':
                        if phase=='grid' and not s['use_battery_grid'] or phase=='running' and s['battery_running_scope']=='Disabled' or remaining<=0:continue
                        demand=remaining
                        if phase=='running' and s['battery_running_scope']=='Priority load only':demand=min(demand,max(0,critical-f['pv_to_load']-f['diesel_to_load']))
                        if charging_now:
                            # Hold the target while the grid can serve demand. Permit
                            # peak support above the import limit without shedding load.
                            gap=max(0,demand-(z['grid']-f['grid']))
                            demand=max(gap,min(demand,max(0,soc-grid_target)*eff/hours))
                        f['discharge']=min(demand,z['power'],max(0,(soc-protected)*eff/hours))
                        soc-=f['discharge']*hours/eff;remaining-=f['discharge']
                    elif source=='grid' and ok:
                        f['grid']=min(remaining,z['grid']);remaining-=f['grid']
                    elif source=='diesel' and (phase=='running' or ok and s['diesel_mode']=='Dispatchable' and (ready or remaining+1e-12>=minimum_start_kW)):
                        f['diesel_to_load']=min(remaining,z['diesel']);remaining-=f['diesel_to_load']
                if remaining<=1e-9 and f['discharge']<=1e-12 and soc<z['battery']:
                    room=z['power']
                    for source in sources:
                        if room<=1e-12:break
                        if source=='pv' and pv_enabled:
                            key,available,target='pv_charge',surplus,z['battery']
                        elif source=='grid' and charging_now:
                            key,available,target='grid_to_battery',min(grid_limit,z['grid']-f['grid']),grid_target
                        elif source=='diesel' and diesel_enabled and (
                            phase=='running' or diesel_online and ok and f['diesel_to_load']>1e-12):
                            key,available,target='diesel_to_battery',z['diesel']-f['diesel_to_load'],diesel_target
                        else:continue
                        amount=max(0,min(available,room,(target-soc)/hours/eff))
                        f[key]=amount
                        room-=amount
                        soc+=amount*hours*eff
                    if grid_limit:f['grid']+=f['grid_to_battery']
                leftover=max(0,surplus-f['pv_charge'])
                f['export']=min(leftover,s['export_limit']) if ok and not f['grid'] else 0.
                f['curtail']=leftover-f['export']
                f['unserved']=max(0,load-allowed+remaining)/(1+loss)
                f['priority_unserved']=max(0,f['unserved']-(endload-priority))
                if (priority if priority_hours else endload)>service_levels.EPSILON:
                    complete=f['priority_unserved' if priority_hours else 'unserved']<=service_levels.EPSILON
                    demand_hours+=hours
                    if complete:service_hours+=hours
                    if clock:clock.add(idx*dt+(startup_h if phase=='running' else 0),hours,complete)
                if phase=='startup':
                    startup_critical+=f['priority_unserved']*hours
                    startup_noncritical+=(f['unserved']-f['priority_unserved'])*hours
                    startup_battery+=f['discharge']*hours
                for k in flow_keys:energy[k]+=f[k]*hours
            # One equally weighted observation per physical interval, including
            # storage held in reserve. Never add a virtual day to this dispatch.
            if soc_means is not None:soc_total+=soc
            if ok:ready=s['diesel_mode']=='Dispatchable' and energy['diesel_to_load']>1e-12
            else:
                timer=max(0,timer-startup_h);ready=engaged and timer<=1e-12
            f={k:v/dt for k,v in energy.items()}
            charge=f['pv_charge']+f['diesel_to_battery']+f.get('grid_to_battery',0.);diesel=f['diesel_to_load']+f['diesel_to_battery'];served=endload-f['unserved']
            buy=r['grid_price']*y['grid_factor'];sell=r['export_price']*y['export_factor']
            vals=dict(load=endload,served=served,unserved=f['unserved'],priority=priority,priority_unserved=f['priority_unserved'],pv=pv,grid=f['grid'],diesel=diesel,diesel_to_load=f['diesel_to_load'],diesel_to_battery=f['diesel_to_battery'],pv_charge=f['pv_charge'],export=f['export'],curtail=f['curtail'],charge=charge,discharge=f['discharge'],distribution_losses=served*loss)
            if grid_limit:vals['grid_to_battery']=f['grid_to_battery']
            for k,v in vals.items():tot[k]+=v*dt
            tot['grid_cost']+=energy['grid']*buy;tot['export_revenue']+=energy['export']*sell;tot['blackout_h']+=dt*(1-ok)
            base_grid_cost+=energy['grid']*r['grid_price'];base_export_revenue+=energy['export']*r['export_price']
            tot['diesel_startup_h']+=startup_h;tot['diesel_running_h']+=running_h;tot['diesel_start_events']+=int(command)
            tot['startup_priority_unserved']+=startup_critical;tot['startup_nonpriority_unserved']+=startup_noncritical
            if capture:dispatch.append(dict(year=y['year'],profile=y['profile'],source_row=r.get('_row',idx+7),timestamp=r['timestamp'],raw_load=r['load_kW'],load=endload,bus_load=load,pv=pv,pv_to_load=f['pv_to_load'],charge=charge,discharge=f['discharge'],grid=f['grid'],diesel=diesel,export=f['export'],curtail=f['curtail'],unserved=f['unserved'],served=served,priority=priority,priority_unserved=f['priority_unserved'],soc_start=start,soc_end=soc,grid_available=ok,outage_step=outage,diesel_ready=int(ready),diesel_start_command=int(command),diesel_startup_h=startup_h,diesel_running_h=running_h,diesel_islanded_h=islanded_h,diesel_delay_remaining_h=timer,diesel_to_load=f['diesel_to_load'],diesel_to_battery=f['diesel_to_battery'],pv_charge=f['pv_charge'],startup_priority_unserved_kWh=startup_critical,startup_nonpriority_unserved_kWh=startup_noncritical,startup_battery_discharge_kWh=startup_battery,grid_price=buy,export_price=sell,**({} if custom_demand else dict(hh=endload*y['hh_share']/100,business=endload*y['business_share']/100,anchor=endload*y['anchor_share']/100))))
            if capture and inverter is not None:dispatch[-1]['pv_clipping']=clipped
            if capture and grid_limit:
                dispatch[-1].update(grid_to_battery=f['grid_to_battery'],grid_to_load=max(0,f['grid']-f['grid_to_battery']))
        if soc_means is not None:soc_means[y['year']]=soc_total/len(rows)
        factor=8760/(len(rows)*dt) if s['period_mode']=='Annualize sample' else 1.
        annual.append(dict(year=y['year'],profile=y['profile'],factor=factor,sample_hours=len(rows)*dt,starting_soc=year_start,ending_soc=soc,max_outage_start_reserve_shortfall_kWh=outage_start_shortfall,**{k:v*factor for k,v in tot.items()}))
        annual[-1].update(base_grid_cost=base_grid_cost*factor,base_export_revenue=base_export_revenue*factor,
            pv_factor=pv_factor,demand_hours=demand_hours,service_hours=service_hours,
            service_pct=100*service_hours/demand_hours if demand_hours else None)
        if s.get('growth_enabled') and s.get('post_growth_pct'):annual[-1]['demand_factor']=demand_factor
        if clock:annual[-1]['service']=clock.finish(detail)
        if dispatch_start is not None:annual[-1]['dispatch_start']=dispatch_start
        if repeat_key is not None:repeated_years[repeat_key]=annual[-1]
    if len(physical_years)<len(p['years']):
        for row in annual:row['estimated']=False
        first,last=annual[-2:]
        if s.get('pv_loss_allocation')=='Year 5 shares':
            from solar_projection import project_annual
            annual[5:5]=[project_annual(s,y,first,last,z) for y in p['years'][5:-1]]
        else:
            annual[5:5]=[interpolate_annual(y,first,last,s) for y in p['years'][5:-1]]
    return annual,dispatch


def finance(p,z,annual,b,baseline=False):
    """Price actual annual dispatch and estimates against their original schedule."""
    if len(annual)!=len(p['years']) or any(a['year']!=y['year'] for y,a in zip(p['years'],annual)):
        raise ValueError('Annual energy records must match the project years before calculating cash flows.')
    return _financial_schedule(p,z,annual,b,baseline)


def _representative_finance(projection,z,anchor,b,baseline=False):
    """Extend one sizing dispatch for finance only, never as a service history."""
    return _financial_schedule(projection,z,[anchor]*len(projection['years']),b,baseline)


def _itemized_om(s,year,assets,gross,pv,retail):
    """Only monitoring and asset-related repairs have a component basis."""
    payroll=s['watchmen']*s['watchman_salary']+s['technicians']*s['technician_salary']+s['linemen']*s['lineman_salary']
    monitoring=s['monitoring_fixed'] if pv<s['monitoring_threshold'] else pv*s['monitoring_per_kw']
    billing=retail*s['billing_pct']/100
    common=year['om_factor']
    if not any('om_factor_'+k in year for k in KEYS):
        return (payroll+monitoring+gross*s['repairs_pct']/100+billing)*common
    # BAU opening cost may be below the component valuations. Prorate
    # its repair basis instead of subtracting a negative shared amount.
    assigned=sum(assets.values())
    share=gross/assigned if gross<assigned else 1.
    weighted=lcoe.factored(year,'om_factor',list(assets.items()))
    repairs=(weighted*share+max(0,gross-assigned)*common)*s['repairs_pct']/100
    return (payroll+billing)*common+monitoring*year.get('om_factor_pv',common)+repairs


def _financial_schedule(p,z,annual,b,baseline):
    s=p['settings'];comp=p['bau_components'] if baseline else p['components'];assets=b['assets'];gross=b['gross'];equity=b['equity'];df=1.;rows=[];costpv=gross;netcostpv=equity;energy_pv=0.;npv=-equity
    resolved=existing_assets.resolve(p,z,baseline);physical=resolved['total'];ref=existing_assets.reference(p)
    old_basis=b if baseline else existing_assets.zero_basis(p) if existing_assets.independent(p) else boq(p,sizes(p,'bau_components'),True) if any(resolved['retained'].values()) else existing_assets.zero_basis(p)
    maintenance=[(k,assets[k]*comp[k]['om']/100) for k in KEYS]
    for y,a in zip(p['years'],annual):
        df/=1+y['discount']/100
        categories=customer_plan.sales(p,y,a['served'])
        retail=sum(row['retail'] for row in categories)
        fees=sum(row['connection_fees'] for row in categories)
        fuel=a['diesel']/y['diesel_yield'];dieselcost=fuel*y['diesel_price'];uns=a['unserved']*s['unserved_cost']*y['unserved_factor']
        if s['om_mode']=='Component percentages':om=lcoe.factored(y,'om_factor',maintenance)
        else:om=_itemized_om(s,y,assets,gross,physical['pv'],retail)
        renewal=[(k,assets[k]*comp[k]['replacement_pct']/100) for k in KEYS if comp[k]['replacement_year']==y['year']]
        replacement=lcoe.factored(y,'replacement_factor',renewal)
        residual=sum(assets[k]*comp[k]['residual']/100 for k in KEYS) if y['year']==s['life'] else 0.
        if baseline and existing_assets.independent(p):om=replacement=residual=0.
        old_keys=[k for k in KEYS if system_config.selected(p,k,'bau_components')] if baseline and existing_assets.independent(p) else [k for k in KEYS if resolved['retained'][k]>0] if not baseline else []
        for key in old_keys:
            old_om,old_replacement,old_residual=existing_assets.lifecycle(p,key,y['year'],old_basis)
            fraction=1. if baseline else resolved['retained'][key]/ref[key] if ref[key]>0 else 0.
            om+=old_om*y.get('om_factor_'+key,y['om_factor'])*fraction
            replacement+=old_replacement*y.get('replacement_factor_'+key,y['replacement_factor'])*fraction
            residual+=old_residual*fraction
        revenue=retail+fees+a['export_revenue']+y['capacity_revenue'];opex=a['grid_cost']+dieselcost+om;cash=revenue-opex-uns-replacement+residual
        costpv+=(opex+replacement-residual)*df;netcostpv+=(opex+replacement-residual)*df;energy_pv+=a['served']*df;npv+=cash*df
        rows.append(dict(year=y['year'],discount=y['discount'],factor=df,categories=categories,revenue_multiplier=y.get("revenue_multiplier",1),retail=retail,connection_fees=fees,export_revenue=a['export_revenue'],capacity_revenue=y['capacity_revenue'],revenue=revenue,grid_cost=a['grid_cost'],diesel_cost=dieselcost,fuel_litres=fuel,om=om,opex=opex,unserved_cost=uns,replacement=replacement,residual=residual,cash=cash,discounted_cash=cash*df,discounted_energy=a['served']*df,discounted_cost=(opex+replacement-residual)*df,emissions=a['grid']*s['grid_emissions']+fuel*s['diesel_emissions']))
    solar=lcoe.calculate(p,z,annual,b,rows,baseline,old_basis)
    return dict(years=rows,npv=npv,npc=netcostpv,lcoe_basis='PV+BESS',lcoe_gross=solar,lcoe_net=solar,discounted_cost=costpv,discounted_energy=energy_pv,gross_capex=gross,net_capex=equity)

def evaluate(p,z,grouped,calendars,bau=None,detail=False,progress=None,*,dispatch_year=None,sizing_projection=None):
    resolved=existing_assets.resolve(p,z)
    b=boq(p,z)
    if b['equity'] < -1e-7:raise ValueError('Grants and community contribution exceed initial investment.')
    window={} if dispatch_year is None else {'dispatch_year':dispatch_year}
    plan=(p.get('_autonomy_plan') or autonomy.prepare(p,grouped)) if autonomy.enabled(p) else None
    means={}
    if plan and plan['day']=='Average' and resolved['total']['battery']:
        if p.get('_autonomy_years'):
            # A representative-year search may have omitted the requested year
            # or its carry-in state. Recreate only the necessary physical years.
            operate({**p,'years':p['_autonomy_years']},z,grouped,calendars,soc_means=means)
        else:
            window['soc_means']=means
    a,d=operate(p,z,grouped,calendars,detail,progress,**window)
    f=(_representative_finance(sizing_projection,z,a[0],b)
       if sizing_projection is not None else finance(p,z,a,b))
    total=sum(y['load'] for y in a);uns=sum(y['unserved'] for y in a);priority=sum(y['priority'] for y in a);pu=sum(y['priority_unserved'] for y in a)
    score=f['npv']-(bau['financial']['npv'] if bau else 0)
    reserve_shortfall=max(0,p['settings']['reserve']-resolved['total']['battery']*p['settings']['dod']) if p['settings']['system']!='Off-grid' and system_config.selected(p,'battery') else 0
    total_violation=max(0,uns-total*p['settings']['max_unserved_pct']/100) if p['settings'].get('limit_unserved',False) else 0.
    priority_violation=max(0,pu-priority*p['settings']['priority_unserved_pct']/100) if p['settings'].get('limit_priority_unserved',False) and p['settings']['priority_mode']!='None' else 0.
    design=None
    if p['settings'].get('growth_enabled'):
        # The service maxima must be met on the sizing profile itself. Early
        # low-demand years cannot mask unmet energy at full uptake.
        design=a[min(5,len(a))-1]
        if p['settings'].get('limit_unserved',False):
            total_violation=max(total_violation,design['unserved']-design['load']*p['settings']['max_unserved_pct']/100)
        if p['settings'].get('limit_priority_unserved',False) and p['settings']['priority_mode']!='None':
            priority_violation=max(priority_violation,design['priority_unserved']-design['priority']*p['settings']['priority_unserved_pct']/100)
    continuity_violation=total_violation+priority_violation
    violation=continuity_violation+reserve_shortfall
    result=dict(sizes=z,total_sizes=resolved['total'],new_sizes=resolved['new'],retained_sizes=resolved['retained'],existing_pv_kWp=resolved['retained']['pv'],total_pv_kWp=resolved['total']['pv'],boq=b,annual=a,dispatch=d,financial=f,npv=score,npv_basis='Versus BAU' if bau else 'Absolute',load=total,unserved=uns,served_pct=100*(1-uns/total),violation=violation,continuity_violation=continuity_violation,total_service_violation=total_violation,priority_service_violation=priority_violation,reserve_shortfall_kWh=reserve_shortfall,feasible=violation<=1e-6)
    if design or p['settings']['study']=='Optimize':
        design=a[min(sizing_reference_index(p),len(a)-1)]
        result['sizing_year']={key:design[key] for key in ('year','profile','load','unserved','served')}
    result.update(irr.incremental_returns(f,bau['financial'] if bau else None))
    s=p['settings'];enforced=s.get('reserve_design_enforced',False)
    if enforced or s.get('initial_soc_mode')=='Minimum plus reserve':
        state=battery_state(s,resolved['total']);requirements=reserve_requirements(p,grouped)
        onset=max((year['max_outage_start_reserve_shortfall_kWh'] for year in a),default=0.)
        capacity_shortfall=max(0,s['reserve']-resolved['total']['battery']*s['dod']) if enforced else reserve_shortfall
        violations=dict(total_service_kWh=total_violation,priority_service_kWh=priority_violation,reserve_capacity_shortfall_kWh=capacity_shortfall,
            initial_soc_capacity_shortfall_kWh=state['initial_soc_capacity_shortfall_kWh'])
        if enforced:violations.update(selected_reserve_shortfall_kWh=max(0,requirements['minimum_stored_reserve_kWh']-s['reserve']),
            battery_power_shortfall_kW=max(0,requirements['required_battery_power_kW']-resolved['total']['power']),reserve_at_blackout_start_shortfall_kWh=onset)
        violations={key:value for key,value in violations.items() if value>1e-6}
        result['constraint_violations']=violations;result['violation']=sum(violations.values());result['feasible']=not violations
        result['reserve_status']={**requirements,**state,'design_enforced':enforced,
            'maximum_outage_start_shortfall_kWh':onset,'final_soc_kWh':a[-1]['ending_soc'] if a else state['initial_soc_kWh']}
    if s.get('service_enabled'):
        result['service']=service_levels.summarize_annual(a)
        missing=result['service']['shortfall_h']
        if missing>0:
            result.setdefault('constraint_violations',{})['service_hours_shortfall_h']=missing
            result['violation']+=missing
            result['feasible']=False
    if plan:
        test=autonomy.evaluate(p,resolved,grouped,plan=plan,mean_soc_kwh=means.get(plan['year']))
        result['autonomy']=test
        if not test['passed']:
            result.setdefault('constraint_violations',{})['autonomy_shortfall_h']=test['shortfall_h']
            result['violation']+=test['shortfall_h']
            result['feasible']=False
    if pareto.enabled(p['settings']):result['pareto_metrics']=pareto.metrics(result,bau)
    return result

def budget_ok(b,case):
    if case['budget_mode']=='None':return True
    if case['budget_mode']=='Shared':return investment.budget_amount(b)<=case['total_budget']+1e-7
    return investment.budget_amount(b,'pv')<=case['pv_budget']+1e-7 and investment.budget_amount(b,'battery')<=case['bess_budget']+1e-7

def sizing_context(p,grouped,calendars,bau):
    """Separate the design-year dispatch from both finance and final simulation.

    The repeated-load pathway uses the first year. A five-year growth or
    custom annual-profile pathway retains the representative fifth (or last)
    year. Both the project and reference start from configured initial states:
    candidate sizing never borrows inventory from preceding years.
    """
    life=len(p['years'])
    year=p['years'][sizing_reference_index(p)]
    n=year['year']
    sizing={**p,'profiles':grouped[year['profile']],'years':[year]}
    if life==1 or p['settings'].get('optimization_precision')=='Detailed':
        return sizing,None,bau

    plan=p.get('_autonomy_plan')
    if plan and plan['day']=='Average':
        ref=plan['year']
        continuous=p['settings'].get('annual_state_mode','Continuous')=='Continuous'
        if ref!=n or continuous and ref>1:
            sizing['_autonomy_years']=[y for y in simulated_years(p['settings'],p['years'])
                                      if y['year']==ref or continuous and y['year']<ref]

    # Keep financing life, CAPEX, scheduled renewals and terminal value. Hold
    # prices, yields, discount rate and customer mix at the representative year.
    # A stable customer base earns no nonrecurring connection fees.
    projection={**sizing,'years':[dict(year,year=i,hh_fee=0.,business_fee=0.,anchor_fee=0.)
                                  for i in range(1,life+1)]}
    if customer_plan.active(p):
        plan=p['demand_plan']
        categories=[]
        for category in plan['categories']:
            frozen=dict(category,opening_users=customer_plan.value(category,'users',n-1),fee=[0.])
            for key in ('users','energy','tariff'):
                frozen[key]=[customer_plan.value(category,key,n-1)]
            categories.append(frozen)
        projection['demand_plan']={**plan,'categories':categories}

    if bau:
        z=bau['sizes']
        if p['settings'].get('annual_state_mode')=='Repeat initial state' or not (z['battery'] or z['diesel']):
            anchor=bau['annual'][n-1]
        else:
            # Re-run just this reference year once per scenario. Using the
            # continuous trajectory here would leak earlier loads into sizing.
            annual,_=operate({**sizing,'_baseline':True},z,grouped,calendars)
            anchor=annual[0]
        bau=dict(sizes=z,boq=bau['boq'],annual=[anchor],
                 financial=_representative_finance(projection,z,anchor,bau['boq'],True))
    return sizing,projection,bau


def _sizing_score(result):
    # Do not cache one lifetime of projected cash flows for every design.
    if 'pareto_metrics' in result:
        return pareto.compact_result(result)
    return {**sizing_search.progress_summary(result),'violation':result['violation'],
            'boq':{k:result['boq'][k] for k in ('gross','equity','assets','budget_gross','budget_assets') if k in result['boq']},
            'financial':{'npc':result['financial']['npc']}}


def optimize(p,case,grouped,calendars,bau,log=print,seeds=None,diagnostics=None,cache=None,progress=None,*,context=None):
    # Cache only compact scores, sharing them across the two budget variants
    # of this scenario. The two bases must never share objective values.
    cache={} if cache is None else cache
    sizing,projection,reference=context or sizing_context(p,grouped,calendars,bau)
    if (p.get('_autonomy_plan') or {}).get('minimum')==0:
        # Report-only trials cannot change ranking or feasibility. Compute them
        # for final designs (including exported Pareto points), not discarded scores.
        p={**p,'autonomy':None}
        sizing={**sizing,'autonomy':None}
    year=sizing['years'][0]
    n=year['year']
    precision=p['settings'].get('optimization_precision','Quick')
    full=precision=='Detailed' or len(p['years'])==1
    verify=precision=='Standard' and not full
    screened=[]
    # Keep one compact row per evaluated design and phase for the global workbook.
    candidates={}
    reused=0

    def key(z,horizon):
        return (horizon,)+tuple(z[k] for k in KEYS)
    def score(z,horizon):
        k=key(z,horizon)
        if k not in cache:
            if horizon:
                r=evaluate(p,z,grouped,calendars,bau)
            else:
                if progress:progress.emit('year',f'Sizing with the demand and operating conditions of year {n}.',year=n,year_total=len(p['years']))
                r=evaluate(sizing,z,grouped,calendars,reference,sizing_projection=projection)
            cache[k]=_sizing_score(r)
        if k not in candidates:
            record=cache[k]; metrics=record.get('pareto_metrics') or {}
            candidates[k]=[int(horizon),*k[1:],record['boq']['gross'],record['boq']['equity'],
                           record['feasible'],record['violation'],record['npv'],record.get('irr'),
                           metrics.get('lcoe_net'),record['unserved'],metrics.get('emissions_kg'),
                           metrics.get('served_pct'),record.get('irr_status')]
        return cache[k]
    def calculation(z):
        nonlocal reused
        if key(z,full) in cache:
            reused+=1
            if progress:progress.emit('cached_design','Reusing the exact simulation of this design from the paired search.',year=0,year_total=0)
        r=score(z,full)
        if verify:screened.append(r)
        return r

    z,history,info=sizing_search.search(sizing,case,KEYS,sizes(sizing),lambda z:boq(sizing,z),
        budget_ok,calculation,log,seeds,progress,known=lambda z:key(z,full) in cache,screening=verify)
    selected=score(z,full)
    count=info.get('evaluated_designs',info['evaluations'])
    info.update(optimization_precision=precision,screening_complete=not full and info['complete'],
        screening_designs=0 if full else count,full_horizon_designs=count if full else 0,
        full_horizon_reused=reused if full else 0,neighbour_designs=0,
        history_basis='Full horizon' if full else 'Representative year')
    if verify:
        info.update(screening_sizes=selected['sizes'],screening_npv=selected['npv'],
                    screening_feasible=selected['feasible'])
        selected=sizing_search.verify_horizon(p,case,KEYS,sizes(p),lambda z:boq(p,z),budget_ok,
            info,screened,lambda z:score(z,True),lambda z:key(z,True) in cache,seeds,progress)
        z=selected['sizes']
        info['verification_changed_sizes']=z!=info['screening_sizes']
    method='Full horizon' if full or verify else 'Representative year'
    info.update(sizing_method=method,sizing_year=n,sizing_profile=year['profile'],
                sizing_feasible=selected['feasible'],sizing_npv=selected['npv'],sizing_irr=selected.get('irr'),
                sizing_currency=p['settings']['base_currency'])
    if 'pareto' in info:
        info['pareto'].update(sizing_year=n,sizing_profile=year['profile'],
                            sizing_method=method,optimization_precision=precision)
    info['candidate_rows_v1']=list(candidates.values())
    if diagnostics is not None:diagnostics.update(info)
    return z,history


def scenario_project(base,case):
    """Resolve explicit scalar overrides; annual-specific values override all-years values."""
    p=copy.deepcopy(base);changes=case.get('changes',[]);seen=set()
    blocked={'investment_mode','life','step','name','study','inputs_reviewed','base_currency','display_currency','fx_rate','fx_date','fx_source','latitude','longitude','tilt','azimuth','loss','weather_year','database','utc_offset','leap_day'}
    for ch in sorted(changes,key=lambda x:0 if str(x.get('target','')).startswith('years.*.') else 1):
        target=ch.get('target','');value=ch.get('value');parts=target.split('.')
        if investment.inactive_target(p,target) or system_config.derived_power_target(target):continue
        if target in seen:raise ValueError(f'{case["name"]}: duplicate change {target}.')
        seen.add(target)
        if target=='settings.pareto_objectives':p['settings']['pareto_objectives']=copy.deepcopy(value)
        elif target=='settings.pv_inverter_kw':p['settings']['pv_inverter_kw']=value
        elif target in ('settings.dispatch_change_year','settings.later_dispatch_order','settings.later_outage_dispatch_order'):
            p['settings'][parts[1]]=value
        elif len(parts)==2 and parts[0]=='settings' and (parts[1] in OPERATING_DEFAULTS or parts[1] in service_levels.DEFAULTS):
            default=OPERATING_DEFAULTS.get(parts[1],service_levels.DEFAULTS.get(parts[1]))
            p['settings'][parts[1]]=truth(value) if isinstance(default,bool) else numeric(value,target) if isinstance(default,(int,float)) else str(value)
        elif len(parts)==2 and parts[0]=='settings' and parts[1] in p['settings'] and parts[1] not in blocked:
            old=p['settings'][parts[1]];p['settings'][parts[1]]=truth(value) if isinstance(old,bool) else numeric(value,target,-1e6) if isinstance(old,(int,float)) else str(value)
        elif len(parts)==3 and parts[0] in ['components','bau_components'] and parts[1] in KEYS and parts[2] in ['fixed','min','max','optimize','om','grant','replacement_year','replacement_pct','residual']:
            p[parts[0]][parts[1]][parts[2]]=truth(value) if parts[2]=='optimize' else numeric(value,target)
        elif len(parts)==2 and parts[0]=='boq_rates' and parts[1] in p['boq_rates'] and parts[1] not in ['75','76']:
            p['boq_rates'][parts[1]]=numeric(value,target)
        elif len(parts)==3 and parts[0]=='years' and parts[2] in YEAR_KEYS+COMPONENT_FACTOR_KEYS+['revenue_multiplier'] and parts[2]!='year':
            match=[y for y in p['years'] if parts[1]=='*' or str(y['year'])==parts[1]]
            if not match:raise ValueError(f'{target}: year is outside the economic horizon.')
            for y in match:y[parts[2]]=str(value) if parts[2]=='profile' else numeric(value,target,-99.9 if parts[2]=='discount' else 0)
        elif target=='bau_initial_capex':p['bau_initial_capex']=numeric(value,target)
        else:raise ValueError(f'{case["name"]}: unsupported scenario variable {target}.')
    if 'configuration' in p or p.get('demand_plan') or p['settings'].get('growth_enabled'):
        for target in seen:
            if not system_config.target_enabled(p,target):raise ValueError(f'{case["name"]}: {target} belongs to an excluded component or feature in this scenario. Include it in Project setup first, or remove this scenario change.')
    p['scenarios']=[{**case,'changes':[]}]
    return p

def dispatch_comparisons(p,z,grouped,calendars,bau,result,progress):
    """Evaluate alternatives only for the final design; the BAU stays fixed."""
    s=p['settings']
    if not s.get('compare_dispatch',True) or not result['within_budget']:
        return []
    warnings=[]
    for key,order in service_levels.candidate_rules(s,result['total_sizes'],calendars):
        progress.emit('stage','Checking an alternative supply order with the same installed sizes and outage calendar.',
                      phase='Comparing dispatch strategies')
        candidate={**p,'settings':{**s,key:order}}
        # This is a final design check, outside the sizing evaluation budget.
        # Use the exact same detailed economics but retain no interval arrays.
        alternative=evaluate(candidate,z,grouped,calendars,bau,True,dispatch_year=0)
        warning=service_levels.comparison(result,alternative,key,s[key],order)
        if warning:warnings.append(warning)
    return sorted(warnings,key=lambda item:-item['delta_npv'])


def compare_without_budget(settings,case):
    """The extra search is independent of the BAU calculation."""
    return (settings['study']=='Optimize' and case['budget_mode'] in ('Shared','Separate')
            and case.get('run_without_budget') is True)


def dispatch_count(base,cases):
    """Count intervals without copying the profile table for each scenario."""
    counts=Counter(str(r.get('profile','Base')) for r in base['profiles'])
    scenario_data={**base,'profiles':[],'profile_patterns':[]}
    total=0
    for case in cases:
        p=scenario_project(scenario_data,case)
        s=p['settings']
        profiles=[str(y['profile']) for y in p['years']]
        if truth(s.get('growth_enabled',False)) and len(profiles)>5:
            profiles[5:]=[profiles[4]]*(len(profiles)-5)
        # Paired budget variants share one BAU.
        copies=1+int(truth(s['use_bau']))+int(compare_without_budget(s,case))
        total+=copies*sum(counts[name] for name in simulated_years(s,profiles))
    return total


def dispatch_year(run, scenario, year):
    """Replay one chosen project's year with its original sizes and starting state.

    Requires only the resolved scenario inputs, its sizes and annual records,
    plus the raw source profile with original row numbers and currency metadata.
    No optimization, earlier simulated years, or saved dispatch arrays are used.
    """
    matches=[r for r in run['results'] if r.get('name')==scenario]
    if len(matches)!=1:raise ValueError('Select an available dispatch scenario.')
    entry=matches[0];result=entry['result']
    if type(year) is not int or not 1<=year<=len(result.get('annual',[])):
        raise ValueError('Choose a model year in the simulated horizon.')
    saved=result['annual'][year-1]
    if saved.get('estimated'):
        raise ValueError('This year has annual estimates only. Simulate every year for its interval dispatch.')
    if saved.get('year')!=year or 'dispatch_start' not in saved:
        raise ValueError('This run has no saved start state for that year. Run the study again.')
    inputs=entry['inputs'];y=inputs['years'][year-1]
    if y['profile']!=saved['profile'] or y['year']!=year:
        raise ValueError('The selected profile differs from the simulated year. Recalculate first.')
    project=run['project']
    rows=[{'_row':i,**row} for i,row in enumerate(project.get('profiles',[]),7)
          if str(row.get('profile','Base'))==y['profile']]
    # Entry settings are normalized already. Convert raw interval prices once.
    currency_inputs.normalize({'settings':{'base_currency':inputs['settings']['base_currency']},
                               'currency_inputs':project.get('currency_inputs'),'profiles':rows})
    p={**inputs,'years':[y],'profiles':rows}
    grouped=profile_rows(p,replay=True)
    calendar=availability(rows,p['settings'],entry['case'],year)
    annual,dispatch=operate(p,result['sizes'],grouped,{year:calendar},True,start_state=saved)
    for key,value in annual[0].items():
        if isinstance(value,(int,float)) and not math.isclose(value,saved[key],rel_tol=1e-12,abs_tol=1e-8):
            raise ValueError('The recalculated dispatch does not match the saved year. Recalculate the study first.')
    return dict(scenario=scenario,year=year,dispatch=dispatch)


def run(p,overrides=None,log=print,*,dispatch_limit=None):
    base=copy.deepcopy(p)
    if 'retain_bau_sizes' not in base['settings']:base['settings']['retain_bau_sizes']=base['settings'].get('retain_bau_pv',False) is True
    for k,v in {**DIESEL_DEFAULTS,**SERVICE_DEFAULTS,**investment.DEFAULTS,**sizing_search.DEFAULTS,**existing_assets.DEFAULTS}.items():base['settings'].setdefault(k,v)
    if not truth(base['settings']['inputs_reviewed']):raise ValueError('Confirm Inputs reviewed before running.')
    cases=[c for c in base['scenarios'] if truth(c['enabled'])]
    if not cases or len({c['name'] for c in cases})!=len(cases):raise ValueError('Enable at least one scenario and use unique scenario names.')
    window=None
    if dispatch_limit is not None:
        if type(dispatch_limit) is not int or dispatch_limit<1:raise ValueError('The dispatch row limit must be a positive integer.')
        count=dispatch_count(base,cases)
        if count>dispatch_limit:
            window=dict(total_rows=count,scenario=cases[0]['name'],year=1)
    progress=Progress(log);solutions_total=sum(1+int(compare_without_budget(base['settings'],c)) for c in cases);solution_index=0
    progress.emit('run_start','Preparing the project and enabled scenarios.',phase='Preparing project',scenarios_total=len(cases),solutions_total=solutions_total,currency=base['settings']['base_currency'])
    results=[];names={c['name'] for c in cases}
    for case_index,case in enumerate(cases,1):
        progress.emit('scenario','Checking inputs for scenario '+case['name']+'.',phase='Checking inputs',scenario=case['name'],scenario_index=case_index,npv_basis='Versus BAU' if base['settings']['use_bau'] else 'Absolute')
        p=scenario_project(base,case);supplied_rates=dict(p['boq_rates']);grouped,_=validate(p);s=p['settings']
        # Budgets must be compared in the same currency as normalized CAPEX.
        # Keep the original scenario-change record for the Excel audit.
        case={**case,**{key:p['scenarios'][0][key] for key in ['pv_budget','bess_budget','total_budget']}}
        progress.emit('stage','Building the blackout calendar shared by both solutions.',phase='Preparing outage calendar',npv_basis='Versus BAU' if s['use_bau'] else 'Absolute',objective=s['objective'],algorithm=None,pareto_count=0,reused_evaluations=0,evaluated_designs=0)
        cal={y['year']:availability(grouped[y['profile']],s,case,y['year']) for y in simulated_years(s,p['years'])};bau=None
        if s['use_bau']:
            progress.emit('stage','Simulating the baseline (BAU) before comparing investment options.',phase='Baseline simulation',variant_label='Baseline (BAU)')
            bz=sizes(p,'bau_components')
            a,d=operate({**p,'_baseline':True},bz,grouped,cal,True,
                        lambda year,total:progress.emit('year',f'Baseline: simulating economic year {year}/{total}.',year=year,year_total=total),
                        **({'dispatch_year':0} if window else {}))
            b=existing_assets.zero_basis(p) if existing_assets.independent(p) else boq(p,bz,True);b['gross']=numeric(p.get('bau_initial_capex',0),'BAU initial CAPEX');b['equity']=b['gross'];b['grants']=0
            bau=dict(sizes=bz,annual=a,dispatch=d,financial=finance(p,bz,a,b,True),boq=b)
        limited=s['study']=='Optimize' and case['budget_mode']!='None'
        paired=compare_without_budget(s,case)
        variants=[('within' if limited else 'none',case)]
        if paired:
            stem=case['name']+' · Without budget';name=stem;i=2
            while name in names:name=stem+' ('+str(i)+')';i+=1
            names.add(name);variants.append(('without',{**case,'name':name,'budget_mode':'None','run_without_budget':False}))
        seeds=[];cache={};context=None
        for variant,calculation_case in variants:
            name=calculation_case['name'];history=[];info={};manual=bool(overrides and name in overrides)
            solution_index+=1;variant_label='Within budget' if variant=='within' else 'Without budget' if variant=='without' else 'Project'
            progress.emit('solution',variant_label+': preparing '+name+'.',phase='Preparing solution',variant_label=variant_label,solution_index=solution_index,solution_name=name)
            if manual:
                z={k:numeric(overrides[name][k],'Selected '+k) for k in KEYS if k!='power'}
                z['power']=z['battery']*s['c_rate']
                if any(z[k]>0 and not system_config.selected(p,k) for k in KEYS):raise ValueError('A selected size belongs to an excluded component. Include it in Project setup and run again.')
                priced=existing_assets.resolve(p,z)['new']
                investment.check_selected_prices(p,priced)
                selected_project={**p,'settings':{**s,'study':'Simulate','retain_bau_sizes':False,'use_bau':False},'components':{k:{**p['components'][k],'fixed':priced[k],'optimize':False} for k in KEYS}}
                for k,value in supplied_rates.items():
                    if k not in ['75','76'] and system_config.rate_required(selected_project,k,new_quantities=priced):numeric(value,'Selected design requires BoQ unit rate row '+str(k))
                info={'method':'Manual selected sizes','complete':False,'status':'Manually selected; optimization not rerun'}
            elif s['study']=='Optimize':
                if context is None:context=sizing_context(p,grouped,cal,bau)
                try:z,history=optimize(p,calculation_case,grouped,cal,bau,log,seeds,info,cache,progress,context=context)
                except sizing_search.BudgetInfeasible as error:
                    progress.emit('stage',str(error),phase='No design within budget')
                    z=sizes(p)
                    for k in sizing_search.active_keys(p,KEYS):z[k]=p['components'][k]['min']
                    z['power']=z['battery']*s['c_rate']
                    info={'method':s['search_method'],'complete':True,'status':'No design within budget','error':str(error),'evaluations':0}
                    info.update(optimization_precision=s.get('optimization_precision','Quick'),
                                full_horizon_designs=0,screening_designs=0,neighbour_designs=0)
                    if pareto.enabled(s):
                        info['pareto']=pareto.payload(p,[],True,'No design within budget.',0)
                        info['pareto']['optimization_precision']=info['optimization_precision']
            else:z=sizes(p)
            if s['system']=='Off-grid':z['grid']=0
            method='dispatch in years 1–5 and the final year, interpolated annual energy' if len(cal)<len(p['years']) else 'the full chronological dispatch'
            progress.emit('stage','Calculating '+method+' and financial results for '+variant_label.lower()+': '+sizes_text(z)+'.',phase='Final dispatch and financial results')
            result=evaluate(p,z,grouped,cal,bau,True,
                            lambda year,total:progress.emit('year',f'{variant_label}: final dispatch for economic year {year}/{total}.',year=year,year_total=total),
                            **({'dispatch_year':1 if not results else 0} if window else {}))
            result['within_budget']=budget_ok(result['boq'],calculation_case)
            result['within_reference_budget']=budget_ok(result['boq'],case)
            result['audit']=run_audit.check(p,result,bau,case,boq)
            result['dispatch_warnings']=dispatch_comparisons(p,z,grouped,cal,bau,result,progress)
            benefit='NPV versus BAU '+f'{result["npv"]:,.2f} '+s['base_currency']+'; ' if bau else ''
            if s['objective']=='Max IRR' or pareto.enabled(s) and 'Max IRR' in s.get('pareto_objectives',[]):benefit=('IRR versus BAU '+f'{100*result["irr"]:.4f}%; ' if irr.eligible(result) else 'IRR undefined ('+result['irr_status']+'); ')+benefit
            progress.emit('solution_complete',variant_label+' solution finished: '+benefit+('configured service and reserve checks met.' if result['feasible'] else 'one or more design constraints not met.'),phase='Solution finished',objective=s['objective'],best=sizing_search.progress_summary(result))
            if variant=='within':seeds=[point['sizes'] for point in info['pareto']['points']] if pareto.enabled(s) and info.get('pareto',{}).get('points') else [z]
            # Store the large shared BAU dispatch once for both budget variants.
            saved_bau={k:v for k,v in bau.items() if k!='dispatch'} if bau and variant=='without' else bau
            results.append(dict(name=name,source_scenario=case['name'],budget_variant=variant,budget_reference=copy.deepcopy(case) if limited else None,case=copy.deepcopy(calculation_case),inputs={k:v for k,v in p.items() if k not in ['profiles','scenarios','_autonomy_plan']},result=result,bau=saved_bau,**({'bau_ref':case['name']} if bau and variant=='without' else {}),history=history,search=info,manual_override=manual))
    progress.emit('run_complete','Both calculation and checks are finished. Preparing the results for display.',phase='Preparing result tables')
    output=dict(version=2,project=base,results=results)
    if window:output['dispatch_window']=window
    return output


