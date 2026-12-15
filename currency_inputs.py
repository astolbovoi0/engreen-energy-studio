"""Explicit, fixed currency assumptions at the calculation boundary.

Entered amounts are preserved in run.project. Resolved calculation inputs contain
only calculation-currency amounts and an audit record, with no active foreign
currency assignments. Reusing those resolved inputs cannot convert them twice.
"""
import copy,json,math,re
from pathlib import Path
GROUPS=json.loads(Path(__file__).with_name('currency_options.json').read_text(encoding='utf-8'))['groups']
BY_KEY={group['key']:group for group in GROUPS}

def group_for(path):
    parts=str(path).split('.');scope=parts[0];key=parts[-1]
    for group in GROUPS:
        if scope=='boq_rates' and key.isdigit() and int(key) in group.get('boq',[]):return group['key']
        if len(parts)==1 and scope in group.get('root',[]):return group['key']
        if len(parts)>1 and key in group.get(scope,[]):return group['key']
    return None

def input_currency(p,path):
    return p.get('currency_inputs',{}).get('groups',{}).get(group_for(path)) or p['settings']['base_currency']

def _rates(p):
    base=p['settings']['base_currency'];config=p.get('currency_inputs') or {};assigned=config.get('groups') or {};rates={base:1.}
    for key,currency in assigned.items():
        if key not in BY_KEY:raise ValueError('Unknown monetary input group: '+str(key))
        if not isinstance(currency,str) or not re.fullmatch('[A-Z]{3}',currency):raise ValueError('Choose a three-letter input currency for '+BY_KEY[key]['label']+'.')
        if currency==base:continue
        assumption=(config.get('rates') or {}).get(currency) or {};value=assumption.get('rate')
        if isinstance(value,bool) or not isinstance(value,(int,float)) or not math.isfinite(value) or value<=0:raise ValueError(f'Currency conversion: enter how many {base} equal 1 {currency}.')
        if assumption.get('base')!=base:raise ValueError(f'Currency conversion: confirm a rate from {currency} to {base}; the saved rate is for a different calculation currency.')
        if not isinstance(assumption.get('date'),str) or not re.fullmatch(r'\d{4}-\d{2}-\d{2}',assumption['date']):raise ValueError(f'Currency conversion: record the {currency} to {base} rate date.')
        if not str(assumption.get('source') or '').strip():raise ValueError(f'Currency conversion: record the {currency} to {base} rate source or manual planning assumption.')
        rates[currency]=float(value)
    return rates

def _number(value,factor):
    if value is None or value=='' or isinstance(value,bool):return value
    try:number=float(value)
    except (ValueError,TypeError):return value
    return number*factor if math.isfinite(number) else value

def normalize(p):
    """Normalize in place once, after scenario overrides and inactive inputs."""
    config=p.get('currency_inputs') or {}
    if not config.get('groups'):return p
    rates=_rates(p);base=p['settings']['base_currency'];records=[]
    def convert(obj,key,path):
        if key not in obj:return
        source=input_currency(p,path);factor=rates[source]
        old=obj[key];new=_number(old,factor);obj[key]=new
        if source!=base:records.append(dict(path=path,entered=old,currency=source,rate=factor,converted=new,calculation_currency=base))
    for group in GROUPS:
        for key in group.get('settings',[]):convert(p['settings'],key,'settings.'+key)
        for key in group.get('root',[]):convert(p,key,key)
        for row in group.get('boq',[]):convert(p.get('boq_rates',{}),str(row),'boq_rates.'+str(row))
        for year in p.get('years',[]):
            for key in group.get('years',[]):convert(year,key,'years.'+str(year['year'])+'.'+key)
        for case in p.get('scenarios',[]):
            for key in group.get('scenarios',[]):convert(case,key,'scenarios.'+str(case.get('name',''))+'.'+key)
        for key in group.get('profiles',[]):
            source=input_currency(p,'profiles.'+key);factor=rates[source]
            if source==base:continue
            series=[('profiles.*.'+key,p.get('profiles',[]))]+[(f'profile_patterns.{index}.rows.*.{key}',pattern.get('rows',[])) for index,pattern in enumerate(p.get('profile_patterns',[]))]
            for path,rows in series:
                count=0
                for row in rows:
                    if key in row and row[key] not in (None,''):row[key]=_number(row[key],factor);count+=1
                records.append(dict(path=path,entered=f'{count} supplied intervals',currency=source,rate=factor,converted='Each supplied price multiplied by this rate',calculation_currency=base))
    for i,cat in enumerate((p.get('demand_plan') or {}).get('categories',[])):
        for key in ['tariff','fee']:
            source=input_currency(p,'years.1.hh_'+key)
            if source==base:continue
            for j,v in enumerate(cat.get(key,[])):
                if v is None:continue
                converted=_number(v,rates[source]);cat[key][j]=converted
                records.append(dict(path=f'demand_plan.categories.{i}.{key}.{j}',entered=v,currency=source,rate=rates[source],converted=converted,calculation_currency=base))
    # Exporting a reference project also preserves its scenario changes. Those
    # editable values need the same unit as the normalized reference inputs.
    for case in p.get('scenarios',[]):
        for change in case.get('changes',[]):
            path=str(change.get('target',''));source=input_currency(p,path)
            if group_for(path) and source!=base:change['value']=_number(change.get('value'),rates[source])
    p['_currency_conversion']=dict(calculation_currency=base,input_assumptions=copy.deepcopy(config),records=records,policy='Fixed rates for the whole study; one conversion before calculation. Percentages, energy, capacities and IRR are not converted.')
    p['currency_inputs']={'groups':{},'rates':{}}
    return p

def _scale_fields(obj,keys,factor):
    if not isinstance(obj,dict):return
    for key in keys:
        if key in obj:obj[key]=_number(obj[key],factor)

def _report_capex_lines(owner,factor,computed=False):
    # Additional rates are entered directly in calculation currency.
    for row in owner.get('capex_lines') or []:
        if not isinstance(row,dict):continue
        if computed:_scale_fields(row,['cost'],factor)
        if row.get('basis')=='percent':
            # Only the calculated quantity is a monetary percentage base.
            if computed:_scale_fields(row,['quantity'],factor)
        else:_scale_fields(row,['rate'],factor)

FINANCIAL=['npv','npc','lcoe_gross','lcoe_net','discounted_cost','gross_capex','net_capex']
CASH=['retail','connection_fees','export_revenue','capacity_revenue','revenue','grid_cost','diesel_cost','om','opex','unserved_cost','replacement','residual','cash','discounted_cash','discounted_cost']

def _report_values(result,factor):
    if not result:return
    _scale_fields(result,['npv'],factor)
    finance=result.get('financial',{});_scale_fields(finance,FINANCIAL,factor)
    for row in finance.get('years',[]):
        _scale_fields(row,CASH,factor)
        for category in row.get('categories',[]):_scale_fields(category,['fee','tariff','effective_tariff','retail','connection_fees'],factor)
    if result.get('dispatch_warnings'):
        import service_levels
        service_levels.convert_warnings(result,factor)
    boq=result.get('boq',{});_scale_fields(boq,['base_gross','gross','budget_gross','grants','equity'],factor)
    _report_capex_lines(boq,factor,computed=True)
    for key in ['assets','budget_assets','rates','totals']:_scale_fields(boq.get(key),list(boq.get(key,{}) or {}),factor)
    for row in boq.get('items',[]):_scale_fields(row,['rate','cost'],factor)
    _scale_fields(result.get('pareto_metrics'),['npv_vs_bau','lcoe_net'],factor)
    for row in result.get('annual',[]):_scale_fields(row,['grid_cost','export_revenue','base_grid_cost','base_export_revenue'],factor)
    for row in result.get('dispatch',[]):_scale_fields(row,['grid_price','export_price'],factor)
    for key in ['incremental_cash_flows','financial_incremental_cash_flows']:
        if isinstance(result.get(key),list):result[key]=[_number(value,factor) for value in result[key]]

def _report_project(p,factor,target):
    _report_capex_lines(p,factor)
    for cat in (p.get('demand_plan') or {}).get('categories',[]):
        for key in ['tariff','fee']:
            if cat.get(key):cat[key]=[_number(v,factor) if v is not None else None for v in cat[key]]
    for group in GROUPS:
        _scale_fields(p.get('settings'),group.get('settings',[]),factor)
        _scale_fields(p,group.get('root',[]),factor)
        _scale_fields(p.get('boq_rates'),[str(row) for row in group.get('boq',[])],factor)
        for row in p.get('years',[]):_scale_fields(row,group.get('years',[]),factor)
        for row in p.get('profiles',[]):_scale_fields(row,group.get('profiles',[]),factor)
        for pattern in p.get('profile_patterns',[]):
            for row in pattern.get('rows',[]):_scale_fields(row,group.get('profiles',[]),factor)
        for row in p.get('scenarios',[]):_scale_fields(row,group.get('scenarios',[]),factor)
    for case in p.get('scenarios',[]):
        for change in case.get('changes',[]):
            if group_for(change.get('target','')):change['value']=_number(change.get('value'),factor)
    p['settings'].update(base_currency=target,display_currency=target,fx_rate=1,fx_date='',fx_source='Same currency')
    p['currency_inputs']={'groups':{},'rates':{}}

def report_result(result):
    """An independent Excel report in the chosen output currency.

    All editable financial inputs are in that currency too, so Excel formulas
    and reimport remain coherent. Original source assumptions are auditable.
    """
    original=result['project'];settings=original['settings']
    if not (original.get('currency_inputs') or {}).get('groups') and settings.get('display_currency',settings['base_currency'])==settings['base_currency']:return result
    out=copy.deepcopy(result);base=out['project'];normalize(base)
    settings=base['settings'];source=settings['base_currency'];target=settings.get('display_currency') or source
    factor=1. if source==target else settings['fx_rate']
    if isinstance(factor,bool) or not isinstance(factor,(int,float)) or not math.isfinite(factor) or factor<=0:raise ValueError('A valid reporting exchange rate is required.')
    audit=dict(calculation_currency=source,reporting_currency=target,reporting_rate=factor,reporting_date=settings.get('fx_date'),reporting_source=settings.get('fx_source'),input_conversion=copy.deepcopy(base.get('_currency_conversion')))
    _report_project(base,factor,target)
    # Paired budget variants share nested inputs and BAU values. Deepcopy
    # preserves those aliases, so detach the second variant before scaling either.
    for run in out['results']:
        if run.get('budget_variant')=='without':
            for key in ['inputs','bau']:
                if run.get(key):run[key]=copy.deepcopy(run[key])
    for run in out['results']:
        if run.get('inputs'):_report_project(run['inputs'],factor,target)
        for key in ['case','budget_reference']:_scale_fields(run.get(key),['pv_budget','bess_budget','total_budget'],factor)
        for key in ['result','bau']:_report_values(run.get(key),factor)
        for point in (run.get('search',{}).get('pareto') or {}).get('points',[]):
            _scale_fields(point,['gross_capex','net_capex'],factor)
            for key in ['values','metrics']:_scale_fields(point.get(key),['npv_vs_bau','lcoe_net'],factor)
    out['_reporting_currency_audit']=audit
    return out
