import {componentSelected, featureEnabled, gateEnabled, resolveScenarioInputs, yearEnabled} from './system-options.ts';
import {inputCurrency} from './currency-inputs.ts';
import {investmentLabel} from './investment.ts';
import {operatingValue} from './operating-assumptions.ts';

type D=Record<string,any>;
export type InputView='Basic'|'Advanced';
// Basic is a view preference only. Blank values remain directly accessible.
const technical=new Set(['annual_state_mode','load_margin','seed','population','generations','elite','mutation','tournament','ga_max_evaluations','ga_stall_generations',
  'outage_seed','diesel_pf','diesel_start_trigger','startup_load_scope','battery_running_scope','diesel_charge_target','initial_soc_mode','weather_year','database',
  'monitoring_threshold','monitoring_fixed','monitoring_per_kw','repairs_pct','billing_pct','grid_emissions','diesel_emissions','shipping_capacity']);
const missing=(x:any)=>x==null||x==='';
export function isTechnicalInput(key:string,view:InputView) {
  return view==='Basic'&&technical.has(key);
}
export function isFoldedInput(settings:D,key:string,view:InputView) {
  return isTechnicalInput(key,view)&&!missing(operatingValue(settings,key));
}

export type ReviewRow = [label:string,value:string,page:string];
const number=(n:any,unit='')=>missing(n)||!Number.isFinite(Number(n))?'Not set':Number(n).toLocaleString('en-GB',{maximumFractionDigits:6})+unit;
function annual(years:D[],key:string,suffix:string){
  const values=years.map(y=>y[key]);
  if(!values.length||values.every(missing))return 'Not set';
  const defined=values.filter(x=>!missing(x)).map(Number);
  const a=Math.min(...defined),b=Math.max(...defined);
  const range=a===b?number(a,suffix):number(a)+' – '+number(b,suffix)+' · varies by year';
  return range+(defined.length<values.length?' · incomplete':'');
}

export function reviewRows(base:D,c:D):ReviewRow[]{
  const p=resolveScenarioInputs(base,c),s=p.settings,y=p.years||[],opt=s.study==='Optimize';
  const rows:ReviewRow[]=[];
  const add=(name:string,value:string,page:string)=>rows.push([name,value,page]);
  const has=(k:string)=>componentSelected(p,k);
  add('Cost basis',investmentLabel(p),'Project');
  add('Calculation / reporting',[s.base_currency||'Not set',s.display_currency||s.base_currency||'Not set'].join(' / '),'Energy prices');
  add('Discount rate',annual(y,'discount','%'),'Annual adjustments');
  add('Reference system',s.use_bau?'Compare with BAU':'No BAU comparison',s.use_bau?'BAU':'Project');
  if(opt){
    add('Search', [s.optimization_precision??'Quick',s.search_method].join(' · '),'GA');
    if(s.search_method==='Genetic algorithm')add('Genetic algorithm',number(s.population)+' individuals · '+number(s.generations)+' generations · limit '+number(s.ga_max_evaluations)+' runs','GA');
  }
  const currency=inputCurrency(p,'scenarios.*.total_budget');
  const budget=(n:any)=>number(n,' '+currency);
  add('Budget before funding',c.budget_mode==='Shared'?budget(c.total_budget):c.budget_mode==='Separate'?
    [has('pv')?'PV '+budget(c.pv_budget):'',has('battery')?'BESS + PCS '+budget(c.bess_budget):''].filter(Boolean).join(' · ')||'No applicable limit':'No limit','Project');
  if(opt&&c.budget_mode!=='None')add('Budget searches',c.run_without_budget===true?'Within budget and without budget':'Within budget only','Project');
  for(const [key,label,unit] of [['pv','PV',' kWp'],['battery','Battery',' kWh'],['diesel','Diesel',' kW'],['grid','Grid import',' kW']]){
    if(!has(key))continue;
    const d=p.components[key];
    add(label+(opt&&d.optimize?' search range':' capacity'),opt&&d.optimize?
      number(d.min)+' – '+number(d.max,unit)+' · step '+number(s[key+'_size_step'],unit):number(d.fixed,unit),'Components');
  }
  if(gateEnabled(p,'pv'))add('PV degradation',number(s.pv_degradation_pct,'% / year'),'Supply');
  if(has('battery')){
    add('Battery power and efficiency',number(s.c_rate,' C')+' · '+number(missing(s.rte)?null:100*s.rte,'% round trip'),'Supply');
    add('Annual battery state',operatingValue(s,'annual_state_mode'),'Project');
  }
  if(gateEnabled(p,'diesel')){
    add('Generator start delay',number(missing(s.startup_hours)?null:60*s.startup_hours,' min'),'Supply');
    if(yearEnabled(p,'diesel_price'))add('Diesel price',annual(y,'diesel_price',' '+inputCurrency(p,'years.*.diesel_price')+'/L'),'Annual adjustments');
  }
  if(has('grid')){
    add('Grid purchase price',s.prices==='Constant'?number(s.buy_price,' '+inputCurrency(p,'settings.buy_price')+'/kWh'):'Interval prices','Energy prices');
    if(s.grid_mode==='Random')add('Grid outages',number(c.outage_hours,' h')+' · '+s.outage_period+' · seed '+number(s.outage_seed),'Grid & outages');
  }
  if(featureEnabled(p,'distribution_losses'))add('Distribution losses',number(missing(s.distribution_loss)?null:100*s.distribution_loss,'%'),'Supply');
  add('Unserved energy limit',s.limit_unserved?number(s.max_unserved_pct,'%'):'Off','Supply');
  if(s.priority_mode&&s.priority_mode!=='None')add('Critical unmet demand limit',s.limit_priority_unserved?number(s.priority_unserved_pct,'%'):'Off','Supply');
  if(s.service_enabled)add('Service target',[s.service_scope,number(s.service_min,s.service_unit==='Percent'?'%':' h'),s.service_period,s.service_aggregation].join(' · '),'Supply');
  if(featureEnabled(p,'emissions')){
    if(has('grid'))add('Grid emissions',number(s.grid_emissions,' kg CO₂/kWh'),'Supply');
    if(gateEnabled(p,'diesel'))add('Diesel emissions',number(s.diesel_emissions,' kg CO₂/L'),'Supply');
  }
  return rows;
}
