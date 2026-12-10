"""Alternative investment bases for the same financial and energy calculation."""
import json,math
from pathlib import Path
OPTIONS=json.loads(Path(__file__).with_name('investment_options.json').read_text(encoding='utf-8'))
FIELDS=OPTIONS['fields']
DEFAULTS={'investment_mode':OPTIONS['default_mode'],**{f['key']:f['default'] for f in FIELDS}}

def preliminary(p):return p['settings'].get('investment_mode',OPTIONS['default_mode'])==OPTIONS['preliminary_mode']

def inactive_target(p,target):
    parts=target.split('.')
    if len(parts)<2:return False
    return (parts[0]=='boq_rates' or parts[0]=='settings' and parts[1] in OPTIONS['detail_neutral']) if preliminary(p) else parts[0]=='settings' and parts[1].startswith('capex_')

def included(p,key,scope='components'):
    if scope=='bau_components' and not p['settings']['use_bau']:return False
    if key=='grid':return p['settings']['system']!='Off-grid' or p.get('configuration') is None or p['configuration'].get('distribution') is True
    return p.get('configuration') is None or p['configuration'].get(scope,{}).get('battery' if key=='power' else key) is True

def required(p,field,resolved=False):
    if not resolved:
        variants=[p]
        for case in p.get('scenarios',[]):
            if not case.get('enabled') or not case.get('changes'):continue
            q={**p,'settings':dict(p['settings']),**{scope:{k:dict(v) for k,v in p[scope].items()} for scope in ['components','bau_components']}}
            for change in case['changes']:
                parts=str(change.get('target','')).split('.')
                if parts[0]=='settings' and len(parts)==2:q['settings'][parts[1]]=change.get('value')
                elif parts[0] in ['components','bau_components'] and len(parts)==3:q[parts[0]][parts[1]][parts[2]]=change.get('value')
            variants.append(q)
        return any(required(q,field,True) for q in variants)
    key=field['component']
    if not preliminary(p):return False
    if key=='other':return True
    for scope in ['components','bau_components']:
        if scope=='bau_components' and p['settings'].get('bau_cost_mode')=='Independent amounts':continue
        if not included(p,key,scope):continue
        if key=='grid':return True
        component=p[scope][key]
        name='max' if scope=='components' and p['settings']['study']=='Optimize' and component['optimize'] else 'fixed'
        values=[component.get(name)]
        import existing_assets
        if key=='power' and existing_assets.power_mode(p,scope)=='C-rate':
            battery=p[scope]['battery'];name='max' if scope=='components' and p['settings']['study']=='Optimize' and battery['optimize'] else 'fixed'
            values=[battery.get(name),existing_assets.c_rate(p,scope)]
        if any(v==0 for v in values):continue
        if scope=='components':
            import existing_assets
            quantity=values[0] if len(values)==1 else math.prod(values) if None not in values else None
            if existing_assets.cost_capacity(p,key,quantity)==0:continue
        return True
    return False

def amount(value,label):
    if value is None or value=='' or isinstance(value,bool):raise ValueError(label+': enter an explicit preliminary cost; 0 is allowed.')
    try:value=float(value)
    except (TypeError,ValueError):raise ValueError(label+': enter a numeric preliminary cost.')
    if not math.isfinite(value) or value<0:raise ValueError(label+': enter a non-negative preliminary cost.')
    return value

def _validate_lines(lines):
    if not isinstance(lines,list):raise ValueError('CAPEX lines must be a list.')
    components=[field['component'] for field in FIELDS]
    seen=set()
    for index,line in enumerate(lines,1):
        name=f'CAPEX line {index}'
        if not isinstance(line,dict) or not isinstance(line.get('enabled'),bool):
            raise ValueError(name+': choose whether the line is enabled.')
        if not line['enabled']:continue
        key=line.get('id')
        if not isinstance(key,str) or not key.strip() or key in seen:
            raise ValueError(name+': each enabled line needs a unique ID.')
        seen.add(key)
        if not isinstance(line.get('label'),str) or not line['label'].strip():
            raise ValueError(name+': enter a description.')
        component=line.get('component')
        if component not in components:raise ValueError(name+': choose a component.')
        basis=line.get('basis')
        if basis not in ('fixed','unit','percent'):
            raise ValueError(name+': choose a fixed, per-unit or percentage cost.')
        if basis=='unit' and component in ('grid','other'):
            raise ValueError(name+': per-unit costs require PV, battery, PCS or diesel.')
        if basis=='fixed':amount(line.get('quantity'),name+' quantity')
        amount(line.get('rate'),name+' rate')

def prepare(p):
    """Only the calculation copy is neutralized. Editor data stays untouched."""
    for key,value in DEFAULTS.items():p['settings'].setdefault(key,value)
    if p['settings']['investment_mode'] not in [OPTIONS['default_mode'],OPTIONS['preliminary_mode']]:raise ValueError('Choose preliminary component costs or Detailed BoQ in Project setup.')
    if preliminary(p):
        _validate_lines(p.get('capex_lines',[]))
        p['settings'].update(OPTIONS['detail_neutral'])
        p['boq_rates']={key:0 for key in p['boq_rates']}
        for field in FIELDS:
            if required(p,field):amount(p['settings'][field['key']],field['label'])
    return p

def _additional_costs(lines,items):
    """Prices use new installed quantities. All percentages share the same
    pre-percentage bases regardless of their position in the input table.
    """
    quantities={item['component']:item['quantity'] for item in items}
    subtotal={item['component']:item['cost'] for item in items}
    computed=[]
    for line in lines:
        if not line['enabled']:continue
        key=line['component']
        rate=amount(line['rate'],'CAPEX '+line['label'])
        qty=quantities[key]
        if line['basis']=='fixed' and qty>0:
            qty=amount(line['quantity'],'CAPEX quantity')
        row={**line,'quantity':qty,'rate':rate}
        if line['basis']!='percent':
            row['cost']=qty*rate
            subtotal[key]+=row['cost']
        computed.append(row)
    total=sum(subtotal.values())
    for row in computed:
        if row['basis']=='percent':
            key=row['component']
            row['quantity']=total if key=='other' else subtotal[key]
            row['cost']=row['quantity']*(row['rate']/100)
        if not math.isfinite(row['cost']):
            raise ValueError('CAPEX '+row['label']+': calculated cost is too large.')
    return computed

def calculate(p,sizes,baseline=False):
    s=p['settings'];assets={k:0. for k in sizes};items=[]
    for field in FIELDS:
        key=field['component'];qty=1. if key=='other' or key=='grid' and included(p,'grid') else 0. if key=='grid' else sizes[key]
        rate=amount(s.get(field['key']),field['label']) if qty>0 else 0.
        cost=qty*rate
        if key!='other':assets[key]=cost
        items.append(dict(component=key,label=field['label'],quantity=qty,rate=rate,cost=cost,unit=field['unit']))
    other=items[-1]['cost'];base_gross=sum(assets.values())+other
    # Retained equipment uses the original BAU cost basis for lifecycle costs.
    lines=p.get('capex_lines') if not baseline else None
    computed=_additional_costs(lines,items) if lines else []
    for row in computed:
        if row['component']=='other':other+=row['cost']
        else:assets[row['component']]+=row['cost']
    gross=sum(assets.values())+other
    if not math.isfinite(gross):raise ValueError('Total CAPEX is too large.')
    grants=sum(assets[k]*p['components'][k]['grant']/100 for k in assets)+other*s['grant_other']/100
    return dict(method=OPTIONS['preliminary_mode'],items=items,base_gross=base_gross,capex_lines=computed,assets=assets,gross=gross,grants=grants,equity=gross-grants-s['community_contribution'],converted_total=gross*s['fx_rate'],quantities={},rates={},totals={93:gross})
