"""Alternative investment bases for the same financial and energy calculation."""
import json,math
from pathlib import Path
OPTIONS=json.loads(Path(__file__).with_name('investment_options.json').read_text(encoding='utf-8'))
FIELDS=OPTIONS['fields']
DEFAULTS={'investment_mode':OPTIONS['default_mode'],**{f['key']:f['default'] for f in FIELDS}}
WORKBOOK_EQUIPMENT={21,22,23,24,25,28}
WORKBOOK_CHARGES={99,100,101,102}

def preliminary(p):return p['settings'].get('investment_mode',OPTIONS['default_mode'])==OPTIONS['preliminary_mode']

def budget_amount(boq,scope='total'):
    """Spend subject to the given ceiling, before grants. Older runs counted everything."""
    if scope=='total':return boq.get('budget_gross',boq['gross'])
    assets=boq.get('budget_assets',boq['assets'])
    if scope=='pv':return assets['pv']
    if scope=='battery':return assets['battery']+assets['power']
    raise ValueError('Unknown investment budget.')

def inactive_target(p,target):
    parts=target.split('.')
    if len(parts)<2:return False
    if p.get('boq_link')=='full' and parts[0]=='settings' and parts[1].startswith('capex_'):return True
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
    workbook_rows=set()
    for index,line in enumerate(lines,1):
        name=f'CAPEX line {index}'
        if not isinstance(line,dict) or not isinstance(line.get('enabled'),bool):
            raise ValueError(name+': choose whether the line is enabled.')
        if not line['enabled']:continue
        if not isinstance(line.get('include_in_budget',True),bool):
            raise ValueError(name+': choose whether the line counts towards the budget.')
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
        if 'boq_row' in line:
            row=line['boq_row']
            if type(row) is not int or row<1 or row in workbook_rows:
                raise ValueError(name+': duplicate or invalid BoQ row.')
            workbook_rows.add(row)
            if (row in WORKBOOK_CHARGES)!=(basis=='percent') or (basis=='percent' and 'boq_basis' not in line):
                raise ValueError(name+': check the BoQ charge calculation method.')
        if 'boq_basis' in line:
            parts=line['boq_basis']
            if basis!='percent' or 'boq_row' not in line or not isinstance(parts,list):
                raise ValueError(name+': invalid BoQ charge basis.')
            # Missing/disabled items contribute zero. Only earlier workbook
            # charges may be referenced, so circular dependencies cannot occur.
            if any(not (part in components or type(part) is int and 0<part<line['boq_row']) for part in parts) or len(set(parts))!=len(parts):
                raise ValueError(name+': duplicate or invalid BoQ charge reference.')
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
        # A linked Full BoQ supplies equipment prices through the generated
        # lines, even when an older scenario still contains preliminary rates.
        if p.get('boq_link')=='full':
            for field in FIELDS:p['settings'][field['key']]=0
        p['settings'].update(OPTIONS['detail_neutral'])
        p['boq_rates']={key:0 for key in p['boq_rates']}
        for field in FIELDS:
            if required(p,field):amount(p['settings'][field['key']],field['label'])
    return p

def applicable_lines(p,baseline=False):
    """Only linked equipment prices may value existing assets for lifecycle costs."""
    lines=p.get('capex_lines',[])
    if not baseline:return lines
    if p.get('boq_link',p.get('boq_snapshot'))!='full':return []
    return [line for line in lines if line['enabled'] and line.get('boq_row') in WORKBOOK_EQUIPMENT]

def check_selected_prices(p,new_sizes):
    """A manual change can buy capacity outside the original sizing range."""
    if not preliminary(p) or p.get('boq_link')!='full':return
    priced={line['component'] for line in applicable_lines(p,baseline=True)
            if line['basis']=='unit' and float(line['rate'])>0}
    for key,label in (('pv','PV'),('battery','battery'),('diesel','generator')):
        if new_sizes[key]>0 and key not in priced:
            raise ValueError(f'Selected design requires a {label} unit price in the linked BoQ. Enable the item in CAPEX breakdown.')

def _additional_costs(lines,items,pv_inverter_kw=None):
    """Prices use new installed quantities. Manual percentages share the
    pre-percentage subtotal. Linked fees use their own workbook formulas.
    """
    quantities={item['component']:item['quantity'] for item in items}
    subtotal={item['component']:item['cost'] for item in items}
    sources=subtotal.copy()
    computed=[]
    charges=[]
    for line in lines:
        if not line['enabled']:continue
        key=line['component']
        rate=amount(line['rate'],'CAPEX '+line['label'])
        qty=quantities[key]
        if line['basis']=='fixed' and qty>0:
            qty=amount(line['quantity'],'CAPEX quantity')
        elif qty>0 and key=='pv' and line.get('boq_row')==23 and line['basis']=='unit' and pv_inverter_kw:
            # Only the inverter line is priced per kW AC. Modules and mounting stay per kWp.
            qty=amount(pv_inverter_kw,'PV inverter rating')
        row={**line,'quantity':qty,'rate':rate}
        if line['basis']!='percent':
            row['cost']=qty*rate
            subtotal[key]+=row['cost']
            if 'boq_row' in row:sources[row['boq_row']]=row['cost']
        elif 'boq_basis' in row:charges.append(row)
        computed.append(row)
    total=sum(subtotal.values())
    # Reprice in workbook order (e.g. EPC may include duties and VAT), while
    # preserving the user's display order in the result.
    for row in sorted(charges,key=lambda item:item['boq_row']):
        row['quantity']=sum(sources.get(part,0.) for part in row['boq_basis'])
        row['cost']=row['quantity']*(row['rate']/100)
        sources[row['boq_row']]=row['cost']
    for row in computed:
        if row['basis']=='percent' and 'boq_basis' not in row:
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
    lines=applicable_lines(p,baseline)
    inverter=None if baseline else s.get('pv_inverter_kw')
    computed=_additional_costs(lines,items,inverter) if lines else []
    budget_assets=assets.copy()
    budget_other=other
    for row in computed:
        if row['component']=='other':other+=row['cost']
        else:assets[row['component']]+=row['cost']
        if row.get('include_in_budget',True):
            if row['component']=='other':budget_other+=row['cost']
            else:budget_assets[row['component']]+=row['cost']
    gross=sum(assets.values())+other
    if not math.isfinite(gross):raise ValueError('Total CAPEX is too large.')
    grants=sum(assets[k]*p['components'][k]['grant']/100 for k in assets)+other*s['grant_other']/100
    result=dict(method=OPTIONS['preliminary_mode'],items=items,base_gross=base_gross,capex_lines=computed,assets=assets,gross=gross,grants=grants,equity=gross-grants-s['community_contribution'],converted_total=gross*s['fx_rate'],quantities={},rates={},totals={93:gross})
    if not baseline:
        result.update(budget_gross=sum(budget_assets.values())+budget_other,budget_assets=budget_assets)
    return result
