import options from '../public/currency_options.json' with {type:'json'};
type D=Record<string,any>;
export const currencyGroups=options.groups;
export const currencyCodeHint='Use a three-letter currency code (ISO 4217), such as EUR, USD or ZAR.';
const code=(value:unknown)=>String(value??'').trim().toUpperCase();
export function currencyGroup(path:string):string|undefined {
  const [scope,...parts]=path.split('.'),key=parts.at(-1);
  return currencyGroups.find((group:D)=>scope==='boq_rates'?group.boq?.includes(Number(key)):parts.length===0?group.root?.includes(scope):group[scope]?.includes(key))?.key;
}
export function inputCurrency(project:D,path:string):string {
  const group=currencyGroup(path);
  return code(group&&project.currency_inputs?.groups?.[group]||project.settings?.base_currency);
}
export function reportingCurrency(project:D):string {
  const settings=project.settings||project;
  return code(settings.display_currency||settings.base_currency);
}
export function currencyIssues(project:D):D[] {
  const issues:D[]=[],base=code(project.settings?.base_currency),groups=project.currency_inputs?.groups||{};
  const add=(path:string,label:string,message:string)=>issues.push({page:'Energy prices',path,label,message});
  for(const [key,value] of Object.entries(groups)){
    if(!currencyGroups.some(group=>group.key===key)){add('currency_inputs.groups.'+key,'Input currency','Unknown monetary input group.');continue;}
    if(!/^[A-Z]{3}$/.test(code(value)))add('currency_inputs.groups.'+key,'Input currency','Choose a three-letter currency code.');
  }
  const foreign=[...new Set(Object.values(groups).map(code).filter(currency=>currency&&currency!==base))];
  for(const currency of foreign){
    const rate=project.currency_inputs?.rates?.[currency],path='currency_inputs.rates.'+currency;
    if(!rate||typeof rate.rate!=='number'||!Number.isFinite(rate.rate)||rate.rate<=0)add(path+'.rate',currency+' exchange rate',`Enter how many ${base||'calculation currency units'} equal 1 ${currency}.`);
    if(rate?.base!==base)add(path+'.rate',currency+' exchange-rate pair',`Confirm a rate from ${currency} to ${base||'the calculation currency'}; the calculation currency may have changed.`);
    if(!/^\d{4}-\d{2}-\d{2}$/.test(rate?.date||''))add(path+'.date',currency+' rate date','Record the date of the fixed exchange-rate assumption.');
    if(!String(rate?.source||'').trim())add(path+'.source',currency+' rate source','Record the source or identify this as a manual planning assumption.');
  }
  return issues;
}

const financialKeys=['npv','npc','lcoe_gross','lcoe_net','discounted_cost','gross_capex','net_capex'];
const annualMoney=['grid_cost','export_revenue','base_grid_cost','base_export_revenue'];
const deltaMoney=['delta_npv','delta_grid_cost','delta_diesel_cost','delta_cash','delta_opex','delta_om','delta_revenue','delta_unserved_cost'];
const cashMoney=['retail','connection_fees','export_revenue','capacity_revenue','revenue','grid_cost','diesel_cost','om','opex','unserved_cost','replacement','residual','cash','discounted_cash','discounted_cost'];
function scaled(value:any,factor:number):any{return typeof value==='number'&&Number.isFinite(value)?value*factor:value;}
function fields(object:D|undefined,keys:string[],factor:number):any{return object?{...object,...Object.fromEntries(keys.filter(key=>Object.hasOwn(object,key)).map(key=>[key,scaled(object[key],factor)]))}:object;}
function moneyObject(object:D|undefined,factor:number):any{return object?Object.fromEntries(Object.entries(object).map(([key,value])=>[key,scaled(value,factor)])):object;}
function resultValues(result:D|undefined,factor:number):any {
  if(!result)return result;
  const financial=fields(result.financial,financialKeys,factor);
  if(financial)financial.years=result.financial?.years?.map((row:D)=>({...fields(row,cashMoney,factor),...(row.categories?{categories:row.categories.map((c:D)=>fields(c,['tariff','effective_tariff','fee','retail','connection_fees'],factor))}:{})}));
  const boq=fields(result.boq,['gross','base_gross','budget_gross','grants','equity'],factor);
  if(boq)for(const key of ['assets','budget_assets','rates','totals']){
    if(Object.hasOwn(result.boq,key))boq[key]=moneyObject(result.boq[key],factor);
  }
  if(boq&&Array.isArray(result.boq.items))boq.items=result.boq.items.map((row:D)=>fields(row,['rate','cost'],factor));
  if(boq&&Array.isArray(result.boq.capex_lines))boq.capex_lines=result.boq.capex_lines.map((row:D)=>fields(row,[row.basis==='percent'?'quantity':'rate','cost'],factor));
  return {...result,...fields(result,['npv'],factor),financial,boq,annual:result.annual?.map((row:D)=>fields(row,annualMoney,factor)),
    ...(result.dispatch_warnings?{dispatch_warnings:result.dispatch_warnings.map((w:D)=>({...fields(w,deltaMoney,factor),years:w.years.map((y:D)=>fields(y,deltaMoney,factor))}))}:{}),
    pareto_metrics:fields(result.pareto_metrics,['npv_vs_bau','lcoe_net'],factor),
    ...Object.fromEntries(['incremental_cash_flows','financial_incremental_cash_flows'].filter(key=>Array.isArray(result[key])).map(key=>[key,result[key].map((value:any)=>scaled(value,factor))]))};
}
const reportCache=new WeakMap<object,Map<string,D>>();
/** A lightweight display view: chronological energy/dispatch arrays are shared, never cloned. */
export function reportingEntry(entry:D,settings:D=entry.inputs?.settings||{}):D {
  if(entry._reporting_currency)return entry;
  const base=code(settings.base_currency),target=reportingCurrency(settings),factor=base===target?1:Number(settings.fx_rate);
  if(!target||target===base||!Number.isFinite(factor)||factor<=0)return entry;
  const key=`${base}|${target}|${factor}`,cached=reportCache.get(entry)?.get(key);if(cached)return cached;
  const inputSettings={...entry.inputs?.settings,base_currency:target,display_currency:target,fx_rate:1};
  for(const group of currencyGroups)for(const name of (group as D).settings||[])if(Object.hasOwn(inputSettings,name))inputSettings[name]=scaled(inputSettings[name],factor);
  const pareto=entry.search?.pareto;
  const metricKeys=['npv_vs_bau','lcoe_net'];
  const yearKeys=currencyGroups.flatMap(group=>(group as D).years||[]);
  const out={...entry,_reporting_currency:target,_calculation_currency:base,_reporting_factor:factor,_source_entry:entry,inputs:{...entry.inputs,settings:inputSettings,
      ...(Array.isArray(entry.inputs?.capex_lines)?{capex_lines:entry.inputs.capex_lines.map((row:D)=>row.basis==='percent'?row:fields(row,['rate'],factor))}:{}),years:entry.inputs?.years?.map((row:D)=>fields(row,yearKeys,factor)),boq_rates:moneyObject(entry.inputs?.boq_rates,factor),bau_initial_capex:scaled(entry.inputs?.bau_initial_capex,factor)},result:resultValues(entry.result,factor),bau:resultValues(entry.bau,factor),
    case:fields(entry.case,['pv_budget','bess_budget','total_budget'],factor),budget_reference:fields(entry.budget_reference,['pv_budget','bess_budget','total_budget'],factor),
    search:pareto?{...entry.search,pareto:{...pareto,points:pareto.points?.map((point:D)=>({...fields(point,['gross_capex','net_capex'],factor),values:fields(point.values,metricKeys,factor),metrics:fields(point.metrics,metricKeys,factor)}))}}:entry.search};
  let cache=reportCache.get(entry);if(!cache){cache=new Map();reportCache.set(entry,cache);}cache.set(key,out);return out;
}
const resultCache=new WeakMap<object,D>();
/** Dispatch is shared for performance; convert only the visible/exported price
 * cells. Energy, power, timestamps and storage state stay exactly as simulated. */
export function reportingDispatchValue(entry:D,key:string,value:any):any {
  return entry._reporting_currency&&['grid_price','export_price'].includes(key)?scaled(value,Number(entry._reporting_factor??1)):value;
}
export function reportingDispatchRows(entry:D):D[] {
  const rows=entry.result?.dispatch||[];
  return entry._reporting_currency?rows.map((row:D)=>({...row,...Object.fromEntries(['grid_price','export_price'].filter(key=>Object.hasOwn(row,key)).map(key=>[key,reportingDispatchValue(entry,key,row[key])]))})):rows;
}
export function reportingResult(result:D|undefined):D|undefined {
  if(!result||result._reporting_currency)return result;
  const cached=resultCache.get(result);if(cached)return cached;
  const settings=result.project?.settings||{},target=reportingCurrency(settings),currency=target===settings.base_currency||typeof settings.fx_rate==='number'&&Number.isFinite(settings.fx_rate)&&settings.fx_rate>0?target:settings.base_currency;
  const out={...result,_reporting_currency:currency,project:{...result.project,settings:{...settings,base_currency:currency}},results:result.results?.map((entry:D)=>reportingEntry(entry,{...settings,...entry.inputs?.settings}))};
  resultCache.set(result,out);return out;
}
