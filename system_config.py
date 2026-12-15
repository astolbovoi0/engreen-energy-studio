"""Explicit system membership. Excluded inputs never affect a calculation.
The JSON rules are also used by the website. Legacy files without configuration
retain their original semantics; no component is inferred by this engine.
"""
import json,math
import investment
from pathlib import Path
RULES=json.loads(Path(__file__).with_name('system_options.json').read_text(encoding='utf-8'))

def selected(p,key,scope='components'):
    if key=='grid':return p['settings']['system']!='Off-grid' and (scope!='bau_components' or p['settings']['use_bau'])
    if scope=='bau_components' and not p['settings']['use_bau']:return False
    c=p.get('configuration')
    return c is None or c.get(scope,{}).get('battery' if key=='power' else key) is True

def has_project_reserve_components(p):
    """The conservative reserve design belongs to the candidate, not its BAU."""
    return selected(p,'battery') and selected(p,'diesel')

def enabled(p,key):
    if key=='distribution_losses' and 'distribution_losses' not in p.get('configuration',{}):
        # Existing files used the distribution network flag for losses too.
        key='distribution'
    if key=='grid':return p['settings']['system']!='Off-grid'
    if key in ['pv','battery','diesel']:return selected(p,key) or selected(p,key,'bau_components')
    if key=='grid_export' and p['settings']['system']=='Off-grid':return False
    return p.get('configuration') is None or p['configuration'].get(key) is True

def derived_power_target(target):
    return target in ('settings.power_mode','settings.power_size_step') or target in (
        'components.power.fixed','components.power.min','components.power.max','components.power.optimize')

def target_enabled(p,target):
    if derived_power_target(target):return False
    a=target.split('.')
    if a[0]=='settings':
        if a[1]=='pv_degradation_pct':return enabled(p,'pv')
        if a[1] in ['service_period','service_unit','service_min','service_scope']:return p['settings'].get('service_enabled') is True
        if a[1] in ['reserve_design_enforced','reserve_extra_power_kW','reserve_coverage_pct']:return has_project_reserve_components(p)
        if a[1] in ['bau_power_mode','bau_c_rate']:return p['settings']['use_bau'] and selected(p,'battery','bau_components')
        if a[1]=='initial_soc_mode':return enabled(p,'battery')
        if a[1]=='annual_state_mode':return enabled(p,'battery') or enabled(p,'diesel')
    if a[0]=='settings' and a[1] in investment.OPTIONS['detail_neutral'] and investment.preliminary(p):return False
    if a[0]=='settings' and a[1].startswith('capex_'):return investment.preliminary(p)
    if a==['components','grid','grant']:return enabled(p,'distribution') or investment.preliminary(p) and p['settings']['system']!='Off-grid'
    if a[0] in ['components','bau_components']:return selected(p,a[1],a[0])
    if a[0]=='settings':return all(a[1] not in fields or enabled(p,gate) for gate,fields in RULES['settings'].items())
    if a[0]=='years':
        if a[2]=='revenue_multiplier':return enabled(p,'demand_categories') and p['settings']['revenue_mode']=='Retail and export'
        if p.get('demand_plan') and a[2] in RULES['years']['demand_categories']:return False
        if p['settings'].get('growth_enabled') and a[1].isdigit() and int(a[1])>5 and a[2] in ['profile','households','businesses','anchors','hh_share','business_share','anchor_share']:return False
        return all(a[2] not in fields or enabled(p,gate) for gate,fields in RULES['years'].items())
    if a[0]=='boq_rates':return all(enabled(p,g) for g in RULES['rates'].get(a[1],[]))
    return target!='bau_initial_capex' or p['settings']['use_bau']

def rate_enabled(p,row):
    return all(enabled(p,g) for g in RULES['rates'].get(str(row),[]))

def _quantity_number(value):
    if value is None or isinstance(value,bool) or isinstance(value,str) and not value.strip():return None
    try:n=float(value)
    except (TypeError,ValueError):return None
    return n if math.isfinite(n) and n>=0 else None

def _product(values):
    if 0 in values:return 0
    if None in values:return None
    return math.prod(values)

def _sizing_variants(p):
    yield p
    for case in p.get('scenarios',[]):
        if not case.get('enabled') or not case.get('changes'):continue
        q={**p,'settings':dict(p['settings']),**{scope:{k:dict(v) for k,v in p[scope].items()} for scope in ['components','bau_components']}}
        for change in case['changes']:
            if derived_power_target(change.get('target','')):continue
            a=str(change.get('target','')).split('.')
            if len(a)==2 and a[0]=='settings':q['settings'][a[1]]=change.get('value')
            elif len(a)==3 and a[0] in ['components','bau_components'] and a[1] in q[a[0]]:q[a[0]][a[1]][a[2]]=change.get('value')
        yield q

def _component_quantity(p,key,scope):
    if not selected(p,key,scope):return 0
    if key=='power':
        import existing_assets
        if existing_assets.power_mode(p,scope)=='C-rate':return _product([_component_quantity(p,'battery',scope),_quantity_number(existing_assets.c_rate(p,scope))])
    c=p[scope][key];fields=['min','max'] if scope=='components' and p['settings']['study']=='Optimize' and c['optimize'] else ['fixed']
    values=[_quantity_number(c[f]) for f in fields]
    return None if None in values else max(values)

def _rate_quantity(p,row,scope,new_quantities=None):
    if not rate_enabled(p,row):return 0
    basis=RULES.get('quantity_basis',{}).get(str(row))
    if not basis or basis.get('legacy_fixed') and 'configuration' not in p:return 1
    explicit_new=scope=='components' and new_quantities is not None and 'component' in basis
    amount=_quantity_number(new_quantities[basis['component']]) if explicit_new else _component_quantity(p,basis['component'],scope) if 'component' in basis else 1
    if scope=='components' and 'component' in basis and not explicit_new:
        import existing_assets
        amount=existing_assets.cost_capacity(p,basis['component'],amount)
    if 'settings' in basis:
        values=[_quantity_number(p['settings'][k]) for k in basis['settings']]
        amount=None if None in values else sum(values)
    if 'factors' in basis:amount=_product([amount]+[_quantity_number(p['settings'][k]) for k in basis['factors']])
    if amount is not None and basis.get('scale'):amount/=basis['scale']
    if amount is not None and basis.get('round'):amount=math.floor(amount+.5)
    return amount

def rate_required(p,row,*,new_quantities=None):
    """A rate is optional only when every active design has known zero quantity.
    Unknown sizes stay required; optimization uses its bounds and BAU uses fixed sizes.
    """
    if investment.preliminary(p):return False
    return any(_rate_quantity(q,row,scope,new_quantities)!=0 for q in _sizing_variants(p) for scope in ['components']+(['bau_components'] if q['settings']['use_bau'] and q['settings'].get('bau_cost_mode')!='Independent amounts' else []))

def apply(p):
    if not enabled(p,'demand_categories'):p.pop('demand_plan',None)
    if not enabled(p,'demand_categories') or p['settings'].get('revenue_mode')!='Retail and export':
        for y in p['years']:
            if 'revenue_multiplier' in y:y['revenue_multiplier']=1
    if 'configuration' not in p:return p
    c=p['configuration']
    if 'distribution_losses' in c and not isinstance(c['distribution_losses'],bool):
        raise ValueError('Choose whether to include distribution losses.')
    for scope in ['components','bau_components']:
        for k in ['pv','battery','diesel']:
            if not isinstance(c.get(scope,{}).get(k),bool):raise ValueError('Define whether '+k+' is included in '+scope+'.')
    for f in RULES['features']:
        if not isinstance(c.get(f['key']),bool):raise ValueError('Choose whether to include '+f['label']+'.')
    for scope in ['components','bau_components']:
        for k in ['pv','battery','power','diesel','grid']:
            if not selected(p,k,scope):
                p[scope][k].update({f:0 for f in ['fixed','min','max','om','grant','replacement_year','replacement_pct','residual'] if not (scope=='components' and k=='grid' and f=='grant' and enabled(p,'distribution'))})
                p[scope][k]['optimize']=False
    for gate,fields in RULES['settings'].items():
        if not enabled(p,gate):p['settings'].update(fields)
    # Optional controls must not survive exclusion of the equipment they govern.
    # Touch only supplied keys so a legacy project's payload remains stable.
    battery,diesel=enabled(p,'battery'),enabled(p,'diesel')
    neutral={}
    if not has_project_reserve_components(p):neutral.update(reserve_design_enforced=False,reserve_extra_power_kW=0,reserve_coverage_pct=100)
    if not battery:neutral['initial_soc_mode']='Fixed percentage'
    if not battery and not diesel:neutral['annual_state_mode']='Continuous'
    p['settings'].update({key:value for key,value in neutral.items() if key in p['settings']})
    for gate,fields in RULES['years'].items():
        if not enabled(p,gate):
            for y in p['years']:y.update(fields)
    for k in p['boq_rates']:
        if not all(enabled(p,g) for g in RULES['rates'].get(k,[])):p['boq_rates'][k]=0
    return p
