import {activeFinanceInputs,advancedFinance} from './finance-mode.ts';
import {financeIssues} from './project-finance.ts';
import {factorNames} from './component-factors.ts';
import {capexIssues} from './capex-lines.ts';
import {manualItems,prepareWorkbookCosts,workbookCosts} from './boq-costs.ts';
import {chargingInputs,chargingKeys,estimateBlockers,badStart} from './dispatch-policy.ts';
import {capacityPowerMode,capacityCRate,inactiveProjectPowerTarget,usesProjectCRate} from './bau-configuration.ts';
import {currencyIssues} from './currency-inputs.ts';
import {existingDefaults,retainedPV,keepReference,referenceSizes} from './existing-assets.ts';
import {searchDefaults,independentSearchKeys,gridSummary,COMPLETE_LIMIT,geneticLimit,precisionLevels} from './sizing-search.ts';
// Navigation checks only. The shared Python engine remains the final validator.
import {preliminary,preliminaryRequired,prepareInvestment,detailedOnlySetting,inactiveInvestmentTarget} from './investment.ts';
import {MODEL_REVISION} from './project-updates.ts';
import {canEstimateYears,estimatesActive} from './simulation-pathways.ts';
import {profileTimestamp} from './profile-time.ts';
import {operatingDefaults,operatingValue} from './operating-assumptions.ts';
import {interpolationIssue} from './grand-total.ts';
import {annualDemandIssues,legacyCategoryFields} from './demand-plan.ts';
import {solarInputStatus} from './solar-inputs.ts';
import {componentSelected,componentPotential,featureEnabled,gateEnabled,hasProjectReserveComponents,settingEnabled,yearEnabled,rateRequired,newConfiguration,applyConfiguration,targetEnabled,activeDispatch,resolveScenarioInputs} from './system-options.ts';
type D = Record<string, any>;
export type Issue = {page:string; path:string; label:string; message:string; row?:number; yearGroup?:string; scenarioIndex?:number; sourcePath?:string};
export const approvedDefaults: D = {
  'settings.step': {value:1, label:'1 hour',name:'Time step'},
  'settings.rte': {value:0.9, label:'90%',name:'BESS round-trip efficiency'},
  'settings.initial_soc': {value:50, label:'50%',name:'Initial SOC'},
  'settings.c_rate': {value:0.5, label:'0.5 C',name:'Battery C-rate'},
};
export const blank = (v:any) => v === null || v === undefined || (typeof v === 'string' && !v.trim());
const valid = (v:any, min=0, max=Infinity) => !blank(v) && typeof v !== 'boolean' && Number.isFinite(Number(v)) && Number(v)>=min && Number(v)<=max;
const keys = ['pv','battery','power','diesel','grid'];
const names:D = {pv:'Solar PV',battery:'Battery energy',power:'Battery power / PCS',diesel:'Diesel generator',grid:'Grid import'};
const bauNpvMessage='Max NPV and Max IRR require a BAU reference. Enable BAU comparison and configure the reference system before optimizing incremental returns. Fixed-size simulations can run without BAU.';
const paretoObjectives=['Max NPV','Max IRR','Min LCOE','Max load served','Min CO2'];
const needsBauReference=(settings:D)=>settings.study==='Optimize'&&(['Max NPV','Max IRR'].includes(settings.objective)||settings.objective==='Multi-objective'&&Array.isArray(settings.pareto_objectives)&&settings.pareto_objectives.some((goal:string)=>['Max NPV','Max IRR'].includes(goal)))&&settings.use_bau!==true;
export const fieldId = (path:string) => 'input-'+path.replace(/[^a-zA-Z0-9_-]/g,'-');
// Grid projects saved before the 24-start test could contain inactive off-grid inputs.
export function autonomyActive(p:D):boolean {
  return p.autonomy?.enabled===true&&(p.settings.system==='Off-grid'||p.autonomy.day==='Average');
}
export function autonomyYearAvailable(p:D,year:number):boolean {
  return Number.isInteger(year)&&year>=1&&year<=p.years.length&&
    (!estimatesActive(p)||year<=5||year===p.years.length);
}
export function potential(p:D,k:string):boolean {
  return componentPotential(p,k);
}
export function pages(p:D,includeScenarios=true):string[] {
  return ['Project','Load profiles','Components',...(potential(p,'pv')?['PVGIS']:[]),'Supply',...(p.settings.system==='Off-grid'?[]:['Grid & outages']),'Years','Energy prices',...(preliminary(p)?['Investment costs']:[]),...(!preliminary(p)&&(featureEnabled(p,'extra_costs')||featureEnabled(p,'distribution'))?['BoQ inputs']:[]),...(Object.keys(p.boq_rates).some(row=>!['75','76'].includes(row)&&rateRequired(p,row))?['BoQ rates']:[]),'Operating costs',...(p.settings.use_bau?['BAU']:[]),'Annual adjustments',...(p.settings.study==='Optimize'?['GA']:[]),...(includeScenarios?['Scenarios']:[]),'Financial KPIs','Review'];
}
export function stage(page:string):string {
  if(['Project','Components','BAU'].includes(page))return 'Project & sizes';
  if(['Load profiles','Years'].includes(page))return 'Demand & years';
  if(['PVGIS','Supply','Grid & outages'].includes(page))return 'Energy & operation';
  if(['Energy prices','Investment costs','BoQ inputs','BoQ rates','Operating costs','Annual adjustments'].includes(page))return 'Costs & funding';
  if(['Scenarios','GA'].includes(page))return 'Scenarios & search';
  return 'Review & run';
}
export function freshProject(seed:D):D {
  const p=structuredClone(seed);p.settings={...searchDefaults,...existingDefaults,...p.settings,optimization_precision:'Standard',search_method:'Genetic algorithm',population:12,generations:6,mutation:.25,elite:2,tournament:3,ga_max_evaluations:60,ga_stall_generations:3,bau_cost_mode:'Independent amounts'};
  for(const k of ['step','rte','initial_soc','c_rate','buy_price','sell_price','unserved_cost','latitude','longitude','utc_offset','export_limit','watchman_salary','technician_salary','lineman_salary','monitoring_fixed','monitoring_per_kw'])p.settings[k]=null;
  p.model_revision=MODEL_REVISION;p.settings.investment_mode='Preliminary component costs';p.boq_requested=false;
  p.settings.power_mode='C-rate';p.components.power.optimize=false;
  Object.assign(p.settings,{
    reserve_design_enforced:false,reserve:0,limit_unserved:false,max_unserved_pct:null,limit_priority_unserved:false,priority_unserved_pct:null,
    service_enabled:false,service_aggregation:'Average',service_unit:'Percent',service_min:90,
    service_period:'Weekly',service_scope:'Total',diesel_min_start_pct:0,pv_loss_allocation:'Year 5 shares'
  });
  // The repeated annual-profile pathway always simulates every economic year.
  p.settings.estimate_energy=false;
  p.settings.reserve_coverage_pct=100;
  p.settings.startup_hours=5/60;
  p.settings.base_currency='';p.settings.display_currency='';
  p.settings.name='';p.settings.inputs_reviewed=false;
  p.settings.grid_mode='Always available';p.settings.prices='Constant';
  for(const scope of ['components','bau_components'])for(const k of keys)for(const f of ['fixed','min','max'])p[scope][k][f]=null;
  p.bau_initial_capex=null;
  for(const y of p.years)for(const k of ['diesel_price','diesel_yield','hh_tariff','business_tariff','anchor_tariff','hh_fee','business_fee','anchor_fee','capacity_revenue','discount'])y[k]=null;
  for(const k of Object.keys(p.boq_rates))p.boq_rates[k]=[75,76].includes(Number(k))?0:null;
  p.scenarios=p.scenarios.map((c:D)=>({...c,budget_mode:'None',run_without_budget:false,pv_budget:null,bess_budget:null,total_budget:null,changes:[]}));
  p.accepted_defaults=[];
  p.configuration={...newConfiguration(),distribution_losses:false};
  p.settings.distribution_loss=0;
  for(const k of ['container_units','fence_length','connections','poles','main_line','branch_line','mv_poles','mv_line','stepup','stepdown','shs'])p.settings[k]=null;
  return p;
}
export function useApprovedDefault(p:D,path:string):D {
  if(!approvedDefaults[path])throw new Error('This input has no approved default.');
  const n=structuredClone(p);n.settings[path.split('.')[1]]=approvedDefaults[path].value;
  n.settings.inputs_reviewed=false;
  n.accepted_defaults=[...(n.accepted_defaults||[]).filter((x:D)=>x.path!==path),{path,value:approvedDefaults[path].value,accepted_at:new Date().toISOString()}];
  return n;
}
export function relevantSetting(p:D,k:string):boolean {
  const s=p.settings,batt=potential(p,'battery');
  if(!settingEnabled(p,k))return false;
  if(k.endsWith('_size_step'))return independentSearchKeys(p).includes(k.replace('_size_step',''));
  if(['search_method','budget_policy'].includes(k))return s.study==='Optimize';
  if(['fast_evaluations','ga_max_evaluations','ga_stall_generations','population','generations','elite','tournament','mutation','seed'].includes(k))return s.study==='Optimize'&&s.search_method!=='Complete search'&&(k!=='elite'||s.objective!=='Multi-objective')&&(k!=='fast_evaluations'||s.search_method==='Fast search')&&(!k.startsWith('ga_')||s.search_method==='Genetic algorithm');
  if(preliminary(p)&&detailedOnlySetting(k))return false;
  if(k.startsWith('capex_'))return p.boq_link!=='full'&&preliminaryRequired(p,k);
  if(k==='max_unserved_pct')return s.limit_unserved!==false;
  if(k==='limit_priority_unserved')return s.priority_mode!=='None';
  if(k==='priority_unserved_pct')return s.priority_mode!=='None'&&s.limit_priority_unserved!==false;
  if(k==='dispatch_order')return s.system!=='Off-grid'&&activeDispatch(p).length>1;
  if(k==='use_battery_grid')return s.system!=='Off-grid'&&batt;
  if(k==='diesel_charge_target')return potential(p,'diesel')&&batt&&s.diesel_charge_battery===true;
  if(k==='startup_load_scope')return potential(p,'diesel');
  if(['battery_running_scope','outage_dispatch_order','diesel_charge_battery'].includes(k))return potential(p,'diesel')&&batt&&(k!=='outage_dispatch_order'||s.battery_running_scope!=='Disabled');
  if(['diesel_mode','startup_hours','diesel_pf','diesel_emissions','diesel_start_trigger'].includes(k))return potential(p,'diesel');
  if(k==='grid_emissions')return s.system!=='Off-grid';
  if(k==='pv_spares')return potential(p,'pv');
  if(k==='c_rate')return batt&&usesProjectCRate(p);
  if(k==='reserve')return componentSelected(p,'battery')||componentSelected(p,'battery','bau_components');
  if(k==='initial_soc_mode')return batt;
  if(k==='initial_soc')return batt&&operatingValue(s,'initial_soc_mode')==='Fixed percentage';
  if(k==='annual_state_mode')return s.life>1&&(potential(p,'battery')||potential(p,'diesel'));
  if(k==='reserve_coverage_pct')return hasProjectReserveComponents(p)&&s.reserve_design_enforced===true;
  if(k==='reserve_design_enforced')return hasProjectReserveComponents(p);
  if(k==='reserve_extra_power_kW')return hasProjectReserveComponents(p)&&operatingValue(s,'reserve_design_enforced')===true;
  if(['rte','dod','reserve','use_battery_grid','power_mode'].includes(k))return batt;
  if(k==='pv_pr')return potential(p,'pv')&&s.pv_mode==='Irradiance';
  if(k==='pv_mode')return potential(p,'pv');
  if(['buy_price','sell_price'].includes(k))return s.system!=='Off-grid'&&s.prices==='Constant';
  if(k==='prices')return s.system!=='Off-grid';
  if(['outage_seed','outage_period'].includes(k))return s.grid_mode==='Random';
  if(['fx_rate','fx_date','fx_source'].includes(k))return s.base_currency!==s.display_currency;
  if(['watchmen','watchman_salary','technicians','technician_salary','linemen','lineman_salary','monitoring_fixed','monitoring_threshold','monitoring_per_kw','repairs_pct','billing_pct'].includes(k))return s.om_mode==='ADV itemized';
  return true;
}
function outagePeriodCapacity(p:D):{hours:number;profile:string;period:string}|null {
  if(!valid(p.settings.step,Number.EPSILON))return null;
  const selected=new Set(p.years.map((y:D)=>String(y.profile))),groups=new Map<string,{count:number;profile:string;period:string}>();
  for(const row of p.profiles){
    if(!selected.has(String(row.profile)))continue;
    const t=new Date(profileTimestamp(row.timestamp));if(!Number.isFinite(t.getTime()))return null;
    if(p.settings.outage_period==='weekly')t.setUTCDate(t.getUTCDate()-((t.getUTCDay()+6)%7));
    const period=t.toISOString().slice(0,p.settings.outage_period==='monthly'?7:10),key=String(row.profile)+'|'+period;
    const g=groups.get(key)||{count:0,profile:String(row.profile),period};g.count++;groups.set(key,g);
  }
  const shortest=[...groups.values()].sort((a,b)=>a.count-b.count)[0];return shortest?{hours:shortest.count*p.settings.step,profile:shortest.profile,period:shortest.period}:null;
}
export function issuesFor(p:D,page:string,spec:D,sections:D):Issue[] {
  p=activeFinanceInputs(p);
  const out:Issue[]=[],s=p.settings;
  const add=(path:string,label:string,message:string,extra:Partial<Issue>={})=>{if(!out.some(x=>x.path===path))out.push({page,path,label,message,...extra});};
  const num=(path:string,label:string,v:any,min=0,max=Infinity)=>{if(!valid(v,min,max))add(path,label,blank(v)?'Enter a value. Blank is not zero.':min===Number.EPSILON?'Enter a positive number'+(max<Infinity?' no greater than '+max:'')+'.':`Enter a number from ${min}${max<Infinity?' to '+max:' or above'}.`);};
  if(sections[page]&&page!=='PVGIS')for(const [,fields] of sections[page])for(const k of fields){
    if(!relevantSetting(p,k)||k==='inputs_reviewed')continue;
    const r=(Object.values(spec.groups) as any[][]).flat().find(x=>x[0]===k);if(!r)continue;
    const [,,label,type,,opts]=r,v=operatingValue(s,k),path='settings.'+k;
    if(k==='distribution_loss'){
      if(!valid(v,0,1))add(path,'Distribution losses','Enter a percentage from 0 to 100 or turn off distribution losses.');
      continue;
    }
    if(opts&&!opts.includes(v))add(path,label,'Choose an option.');
    else if(type==='bool'&&typeof v!=='boolean')add(path,label,'Choose Yes or No.');
    else if(['text','ISO code','date','choice'].includes(type)){if(blank(v)&&!['fx_date'].includes(k))add(path,label,'Enter a value.');}
    else if(type!=='bool'&&!opts)num(path,label,v,['step','c_rate','rte','pv_pr','diesel_pf','streetlight_spacing','shipping_capacity','fx_rate'].includes(k)?Number.EPSILON:0,['dod','rte','pv_pr','diesel_pf','mutation'].includes(k)?1:type==='%'?100:Infinity);
  }
  if(page==='Investment costs'&&preliminary(p)){
    for(const item of capexIssues(Array.isArray(p.capex_lines)?manualItems(p):p.capex_lines))add(item.path,item.label,item.message);
    const linked=workbookCosts(p);
    linked.issues.forEach((msg,i)=>add('boq_document.'+i,'BoQ workbook',msg));
  }
  if(page==='Project'){
    // An enabled case can explicitly supply its own reference before it is validated.
    if(needsBauReference(s)&&p.scenarios.some((c:D)=>c.enabled&&needsBauReference(resolveScenarioInputs(p,c).settings)))add('settings.use_bau','BAU reference',bauNpvMessage);
    if(s.study==='Optimize'&&s.objective==='Multi-objective'){
      const goals=s.pareto_objectives;
      if(!Array.isArray(goals)||goals.length<2||goals.length>3||new Set(goals).size!==goals.length||goals.some((goal:any)=>!paretoObjectives.includes(goal)))add('settings.pareto_objectives','Pareto objectives','Choose 2 or 3 distinct objectives: Max NPV, Max IRR, Min LCOE, Max load served or Min CO2.');
      if(Array.isArray(goals)&&goals.includes('Min CO2')){
        if(!featureEnabled(p,'emissions'))add('configuration.emissions','Emissions assessment','Enable Emissions assessment and enter emission factors for the included energy sources before optimizing Min CO2.');
        if(s.system!=='Off-grid')num('settings.grid_emissions','Grid emission factor',s.grid_emissions);
        if(componentSelected(p,'diesel')||componentSelected(p,'diesel','bau_components'))num('settings.diesel_emissions','Diesel emission factor',s.diesel_emissions);
      }
    }
    if(!['Detailed BoQ','Preliminary component costs'].includes(s.investment_mode||'Detailed BoQ'))add('settings.investment_mode','Investment method','Choose preliminary component costs or detailed BoQ.');
    if(!/^[A-Z]{3}$/.test(s.base_currency||''))add('settings.base_currency','Cost currency','Choose the three-letter currency code before entering budgets, prices or costs.');
    if(s.system==='Off-grid'&&retainedPV(p)<=0&&!['pv','diesel'].some(k=>componentSelected(p,k)))add('configuration.components','Energy sources','Select Solar PV or a diesel generator for an off-grid system. A battery stores energy; it does not generate it.');
    if(![.25,.5,1].includes(s.step))add('settings.step','Time step (hours)','Choose 0.25, 0.5 or 1 hour.');
    if(!Number.isInteger(s.life)||s.life<1||s.life>100)add('settings.life','Economic life','Enter a whole number from 1 to 100.');
    else if(p.years.length!==s.life||p.years.some((year:D,index:number)=>year.year!==index+1))add('settings.life','Economic life and annual rows',`Expected ${s.life} annual rows numbered from 1 to ${s.life}. Re-enter the economic life to align the annual rows, or import a matching project.`);
  }
  if(page==='Components'||page==='BAU'){
    const scope=page==='BAU'?'bau_components':'components';
    if(page==='Components'&&componentSelected(p,'pv')&&!blank(s.pv_inverter_kw)){
      if(!valid(s.pv_inverter_kw,1e-9))add('settings.pv_inverter_kw','Fixed PV inverter power','Enter a positive AC power in kW or leave the field blank.');
    }
    if(page==='Components'&&s.power_mode!=='C-rate')add('settings.c_rate','Battery C-rate','Reopen the legacy project to review its C-rate. Project power must follow battery capacity.');
    if(page==='BAU'){if(s.bau_power_mode!==undefined&&!['Follow project','Independent','C-rate'].includes(s.bau_power_mode))add('settings.bau_power_mode','BAU battery power mode','Choose a power mode.');num('bau_initial_capex','BAU initial investment',p.bau_initial_capex);if(componentSelected(p,'battery','bau_components')&&capacityPowerMode(p,'bau_components')==='C-rate')num(s.bau_power_mode==='C-rate'?'settings.bau_c_rate':'settings.c_rate','BAU battery C-rate',capacityCRate(p,'bau_components'),Number.EPSILON);}
    for(const k of keys){
      if(!componentSelected(p,k,scope))continue;
      const c=p[scope][k];if(k==='grid'&&s.system==='Off-grid'||k==='power'&&capacityPowerMode(p,scope)==='C-rate')continue;
      const opt=page==='Components'&&s.study==='Optimize'&&c.optimize;
      for(const f of opt?['min','max']:['fixed'])num(scope+'.'+k+'.'+f,names[k]+' · '+f,c[f]);
      if(opt)num('settings.'+k+'_size_step',names[k]+' size step',s[k+'_size_step']??searchDefaults[k+'_size_step'],Number.EPSILON);
      if(opt&&valid(c.min)&&valid(c.max)&&c.min>c.max)add(scope+'.'+k+'.max',names[k]+' maximum','Maximum must be at least the minimum.');
    }
    if(page==='Components'&&usesProjectCRate(p)&&potential(p,'battery'))num('settings.c_rate','Battery C-rate',s.c_rate,Number.EPSILON);
    if(page==='Components'&&s.study==='Optimize'&&!keys.some(k=>componentSelected(p,k)&&p.components[k].optimize&&!(k==='power'&&capacityPowerMode(p,scope)==='C-rate')&&!(k==='grid'&&s.system==='Off-grid')))add('components.'+keys.find(k=>componentSelected(p,k))+'.optimize','Components to optimize','Select at least one included component to optimize, or choose Use my sizes.');
  }
  if(page==='GA'&&s.study==='Optimize'){
    if(s.optimization_precision!==undefined&&!precisionLevels.includes(s.optimization_precision))add('settings.optimization_precision','Optimization precision','Choose Quick, Standard or Detailed.');
    const limit=geneticLimit(p);
    if(limit?.blocked)add('settings.ga_max_evaluations','Maximum simulated designs',limit.message);
    if(!['Genetic algorithm','Fast search','Complete search'].includes(s.search_method||'Fast search'))add('settings.search_method','Search method','Choose Genetic algorithm, Fast search or Complete search.');
    if(!['Best objective','Use available budget'].includes(s.budget_policy||'Best objective'))add('settings.budget_policy','Budget use','Choose how the budget should be used.');
    if(s.objective==='Multi-objective'){
      if(!['Genetic algorithm','Complete search'].includes(s.search_method))add('settings.search_method','Pareto search method','Choose Genetic algorithm (NSGA-II) or Complete search. Fast search is not available for multi-objective optimization.');
      if(s.budget_policy==='Use available budget'&&p.scenarios.some((c:D)=>c.enabled&&c.budget_mode!=='None'))add('settings.budget_policy','Pareto budget constraint','Choose Best objective. Multi-objective search uses the budget as a hard spending limit; it does not rank designs by how much they spend.');
    }
    if((s.search_method||'Fast search')==='Fast search'&&(!Number.isInteger(s.fast_evaluations??100)||Number(s.fast_evaluations??100)<4))add('settings.fast_evaluations','Maximum simulated designs','Enter a whole number of at least 4.');
    if(s.search_method==='Genetic algorithm')for(const [key,minimum] of [['ga_max_evaluations',4],['ga_stall_generations',0]] as const)if(!Number.isInteger(s[key])||s[key]<minimum)add('settings.'+key,key,'Enter a whole number of at least '+minimum+'.');
    const grid=gridSummary(p);if(s.search_method==='Complete search'&&grid.count!==null&&grid.count>COMPLETE_LIMIT&&p.scenarios.some((c:D)=>c.enabled&&(c.budget_mode==='None'||c.run_without_budget===true)))add('settings.search_method','Complete search size',`The technical grid has ${grid.count.toLocaleString('en-GB')} combinations. A search without a spending limit uses the full grid. Increase the size steps, reduce technical maxima or select ${s.objective==='Multi-objective'?'Genetic algorithm':'Fast search'} (complete-search limit ${COMPLETE_LIMIT.toLocaleString('en-GB')}).`);
  }
  if(page==='Operating costs'&&s.use_bau&&s.bau_cost_mode==='Independent amounts')for(const k of keys)if(componentSelected(p,k,'bau_components'))for(const prefix of ['om','replacement','residual'])num('settings.bau_'+prefix+'_'+k,'Existing '+names[k]+' '+prefix,s['bau_'+prefix+'_'+k]);
  if(page==='Operating costs')for(const scope of ['components',...(s.use_bau?['bau_components']:[])])for(const k of keys){
    if(!componentSelected(p,k,scope))continue;
    const c=p[scope][k],label=(scope==='bau_components'?'Baseline · ':'')+names[k];
    for(const f of ['om','replacement_year','replacement_pct','residual'])num(scope+'.'+k+'.'+f,label+' · '+f,c[f],0,['grant','residual'].includes(f)?100:Infinity);
    if(valid(c.replacement_year)&&!Number.isInteger(c.replacement_year))add(scope+'.'+k+'.replacement_year',label+' replacement year','Use a whole economic year; 0 means no replacement.');
  }
  if(page==='Load profiles'){
    const stale=interpolationIssue(p);
    if(stale)add('grand_total','Grand Total',stale);
    if(!p.profiles.length)add('profiles','Load profile','Enter, paste or import a load profile. Demand has no default.');
    const groups:D=Object.create(null);
    p.profiles.forEach((r:D,i:number)=>{
      const base='profiles.'+i,extra={row:i};const t=profileTimestamp(r.timestamp);
      if(blank(r.profile))add(base+'.profile','Profile name',`Row ${i+1}: enter a profile name.`,extra);
      if(!Number.isFinite(t))add(base+'.timestamp','Timestamp',`Row ${i+1}: enter an existing calendar date in YYYY-MM-DD HH:MM format, local interval start.`,extra);
      if(blank(r.load_kW)&&blank(r.load_kWh))add(base+'.load_kW','Load',`Row ${i+1}: supply average kW or interval kWh.`,extra);
      for(const k of ['load_kW','load_kWh'])if(!blank(r[k])&&!valid(r[k]))add(base+'.'+k,'Load',`Row ${i+1}: load must be a non-negative number.`,extra);
      if(valid(r.load_kW)&&valid(r.load_kWh)&&Math.abs(r.load_kW*s.step-r.load_kWh)>1e-7*Math.max(1,r.load_kWh))add(base+'.load_kWh','Load consistency',`Row ${i+1}: kWh must equal kW × ${s.step} hours.`,extra);
      const g=groups[r.profile]||(groups[r.profile]=[]);
      if(g.length&&t-g.at(-1).t!==s.step*3600000)add(base+'.timestamp','Profile intervals',`Row ${i+1}: duplicate timestamp or gap. No intervals are compressed.`,extra);
      g.push({t,i,load:Number(r.load_kW??r.load_kWh)});
    });
    for(const [name,g] of Object.entries(groups) as [string,any[]][]){
      if(!g.some(x=>x.load>0))add('profiles.'+g[0].i+'.load_kW',name+' demand','At least one load value must be positive.',{row:g[0].i});
      if(s.period_mode==='Full year'&&Number.isFinite(g[0].t)){const end=new Date(g[0].t);end.setUTCFullYear(end.getUTCFullYear()+1);if(g.at(-1).t+s.step*3600000!==end.getTime())add('repeat-profile','Extend this short profile',`${name} does not cover a full year. Use Repeat profile below, upload a full year, or choose Annualize sample in Project setup.`);}
    }
  }
  const profileColumn=(key:string,label:string,min=0,max=Infinity)=>{
    const i=p.profiles.findIndex((r:D)=>!valid(r[key],min,max));
    if(i>=0)add('profiles.'+i+'.'+key,label,`Row ${i+1}: supply ${label.toLowerCase()} for every interval.`,{row:i,page});
  };
  if(page==='Years'||page==='Annual adjustments'){
    if(page==='Annual adjustments'&&advancedFinance(p)&&p.financial_analysis?.options){
      const errors=financeIssues(p.financial_analysis.options,p.years.length);
      if(errors.length)add('financial_analysis','Advanced finance',errors.join(' '));
    }
    const ids=new Set(p.profiles.map((r:D)=>r.profile));
    if(s.operation_year!==undefined&&(!Number.isInteger(s.operation_year)||!valid(s.operation_year,1900,9900))){
      add('settings.operation_year','First operating year','Use a whole year from 1900 to 9900, or leave this blank to use the date of the load profile.',{yearGroup:'Financial assumptions'});
    }
    const categories=featureEnabled(p,'demand_categories');
    const categoryIssue=(message:string)=>add('demand_plan','Demand categories',message,{yearGroup:'Demand and users'});
    if(categories&&p.demand_plan){
      const problems=annualDemandIssues(p);
      if(problems.length)categoryIssue(problems[0]);
    }
    if(s.growth_enabled&&p.years.length>5&&s.post_growth_pct!==undefined&&(!valid(s.post_growth_pct)||!Number.isFinite((1+Number(s.post_growth_pct)/100)**(p.years.length-5)))){
      add('settings.post_growth_pct','Annual demand growth after year 5','Enter a non-negative percentage with a finite final-year value.',{yearGroup:'Demand and users'});
    }
    if(s.growth_enabled&&p.years.slice(5).some((y:D)=>y.profile!==p.years[4].profile)){
      add('growth_plan','Mature load profile','Reassign year 5 to repeat its profile through the remaining years, or switch off demand growth for an independent schedule.',{yearGroup:'Demand and users'});
    }
    p.years.forEach((y:D,i:number)=>{
      for(const k of Object.keys(y).filter(k=>k!=='year')){
        if(!yearEnabled(p,k))continue;
        const factorLabel=factorNames.get(k);
        if(factorLabel||k==='om_factor'||k==='replacement_factor'){
          if(typeof y[k]!=='number'||!valid(y[k]))add('years.'+i+'.'+k,factorLabel||(k==='om_factor'?'Default O&M factor':'Default replacement factor'),
            'Year '+(i+1)+': enter a non-negative multiplier.'+(factorLabel?' Clear the value to use the default.':''),{yearGroup:'Financial assumptions'});
          continue;
        }
        if(k==='revenue_multiplier'){
          if(y[k]!==undefined&&(typeof y[k]!=='number'||!valid(y[k])))add('years.'+i+'.'+k,'Revenue multiplier','Year '+(i+1)+': use 1 for an unchanged tariff or a non-negative multiplier.',{yearGroup:'Prices and revenues'});
          continue;
        }
        if(k==='profile'){
          if(s.growth_enabled&&i>=5)continue;
          if(!ids.has(y[k]))add(s.growth_enabled?'growth_plan':'years.'+i+'.'+k,'Annual load profile',`Choose a supplied load profile for year ${i+1}.`,{yearGroup:'Demand and users'});
          continue;
        }
        if(k.startsWith('diesel_')&&!potential(p,'diesel'))continue;
        if(/_(tariff|fee)$/.test(k)&&s.revenue_mode!=='Retail and export')continue;
        if(legacyCategoryFields.includes(k)){
          if(!p.demand_plan&&!valid(y[k]))categoryIssue('Review '+k.replaceAll('_',' ')+' for year '+(i+1)+'. Enter a value or use 0 for none.');
          continue;
        }
        const group=['discount','unserved_factor'].includes(k)?'Financial assumptions':'Prices and revenues';
        if(!valid(y[k],k==='discount'?-99.9:0))add('years.'+i+'.'+k,k.replaceAll('_',' '),`Year ${i+1}: enter a valid value. Zero must be explicit.`,{yearGroup:group});
      }
      if(categories&&!p.demand_plan){
        if(Math.abs(Number(y.hh_share)+Number(y.business_share)+Number(y.anchor_share)-100)>1e-6)categoryIssue('Energy shares must total 100% in year '+(i+1)+'.');
        for(const [k,share] of [['households','hh_share'],['businesses','business_share'],['anchors','anchor_share']])if(Number(y[k])===0&&Number(y[share])>0)categoryIssue('A positive energy share requires at least one user in year '+(i+1)+'.');
      }
      if(potential(p,'diesel')&&Number(y.diesel_yield)<=0)add('years.'+i+'.diesel_yield','Diesel yield','Electrical kWh per litre must be positive.',{yearGroup:'Prices and revenues'});
    });
  }
  if(page==='PVGIS'){
    if(potential(p,'pv')&&!solarInputStatus(p).complete)add('pvgis-production','Solar production','Supply a complete valid solar series for the load calendar. Choose Import or paste, Reuse a project or PVGIS. Irradiance inputs also require a valid performance ratio.');
  }
  if(page==='Supply'){
    for(const bau of [false,true]){
      if(!componentSelected(p,'battery',bau?'bau_components':'components'))continue;
      const side=chargingInputs(s,bau),key='settings.'+(bau?'bau_':''),name=bau?'BAU':'Project';
      if(s.system==='Off-grid'||!side.grid_charge_enabled)continue;
      if(side.grid_charge_target==='Custom SOC')num(key+'grid_charge_soc',name+' grid charging SOC (%)',side.grid_charge_soc===undefined?40:side.grid_charge_soc,0,100);
      if(side.grid_charge_limit!=null)num(key+'grid_charge_limit',name+' maximum grid charging power (kW)',side.grid_charge_limit,1e-9);
      if(side.grid_charge_tou&&!side.grid_charge_hours?.length)add(key+'grid_charge_hours',name+' grid charging hours','Select at least one hour.');
    }
    if(autonomyActive(p)){
      const a=p.years.length===1?{...p.autonomy,year:1}:p.autonomy;
      const average=a.day==='Average';
      num('autonomy.minimum','Minimum system autonomy (h)',a.minimum,average?0:.01,average?24:8760);
      num('autonomy.year','Autonomy reference year',a.year,1,p.years.length);
      if(!Number.isInteger(a.year))add('autonomy.year','Reference year','Choose a whole project year.');
      if(average){
        if(!autonomyYearAvailable(p,a.year))add('autonomy.year','Reference year','Choose a simulated year with a full dispatch.');
      }else{
        num('autonomy.duration','Test duration (h)',a.duration,a.minimum||.01,8760);
        if(!Number.isInteger(a.start)||a.start<0||a.start>=1440||a.start%(s.step*60)!==0)add('autonomy.start','Start time','Select a time aligned to the project interval.');
        if(a.day==='Specific'&&!p.profiles.some((r:D)=>r.profile===p.years[a.year-1]?.profile&&r.timestamp?.slice(0,10)===a.date))add('autonomy.date','Reference day','Choose a date in the selected load profile.');
        if(componentSelected(p,'battery'))num('autonomy.soc','Test initial SOC (%)',a.soc,Math.round((1-(s.dod??1))*1e10)/1e8,100);
      }
      if(a.scope==='Priority'&&s.priority_mode==='None')add('autonomy.scope','Load to serve','Define critical loads or choose Total load.');
      if(componentSelected(p,'diesel')&&a.include_diesel!==false){
        num('autonomy.tank','Usable tank capacity (L)',a.tank);
        num('autonomy.fill','Initial tank fill (%)',a.fill,0,100);
      }
    }
    if(badStart(s))add('settings.dispatch_change_year','Dispatch change year','Choose a year from 2 through the final project year or remove the scheduled change.');
    if(estimatesActive(p))for(const message of estimateBlockers(p))add('settings.estimate_energy','Annual simulation required',message+' Switch to annual simulation in Operating rules.');
    if(gateEnabled(p,'pv')&&s.pv_degradation_pct!==undefined)num('settings.pv_degradation_pct','Annual PV degradation (%)',s.pv_degradation_pct,0,100);
    if(gateEnabled(p,'diesel')&&s.diesel_min_start_pct!==undefined)num('settings.diesel_min_start_pct','Minimum load for diesel start (%)',s.diesel_min_start_pct,0,100);
    if(s.service_enabled){
      const hours:Record<string,number>={Daily:24,Weekly:168,Monthly:744,Annual:8784};
      const period=s.service_period===undefined?'Weekly':s.service_period;
      const unit=s.service_unit===undefined?'Hours':s.service_unit;
      const scope=s.service_scope===undefined?'Total':s.service_scope;
      if(!Object.hasOwn(hours,period))add('settings.service_period','Minimum service period','Choose daily, weekly, monthly or annual checks.');
      if(!['Hours','Percent'].includes(unit))add('settings.service_unit','Minimum service unit','Choose hours or a percentage of demand hours.');
      if(!['Total','Priority'].includes(scope))add('settings.service_scope','Demand to serve','Choose total or priority demand.');
      if(scope==='Priority'&&s.priority_mode==='None')add('settings.service_scope','Demand to serve','Choose total demand or define priority loads before setting a priority service target.');
      if(scope==='Priority'&&s.priority_mode==='Profile'){
        const selected=new Set(p.years.map((year:D)=>String(year.profile)));
        if(!p.profiles.some((row:D)=>selected.has(String(row.profile))&&Number(row.priority_load_kW)>1e-8))add('settings.service_scope','Demand to serve','Select total demand or supply nonzero priority demand in a profile assigned to an operating year.');
      }
      if(unit==='Percent')num('settings.service_min','Minimum share of demand hours (%)',s.service_min,0,100);
      if(unit==='Hours'&&Object.hasOwn(hours,period))num('settings.service_min','Minimum hours per period',s.service_min,0,hours[period]);
    }
    if(hasProjectReserveComponents(p)&&(s.reserve_design_enforced===true||s.reserve!==0)){
      num('settings.reserve_coverage_pct','Critical-load time coverage',operatingValue(s,'reserve_coverage_pct'),0,100);
      num('settings.reserve_extra_power_kW','Extra conservative power',operatingValue(s,'reserve_extra_power_kW'));
    }
    if(potential(p,'battery')&&operatingValue(s,'initial_soc_mode')==='Fixed percentage'&&valid(s.initial_soc)&&s.initial_soc<100*(1-s.dod)-1e-9)add('settings.initial_soc','Initial SOC','Initial SOC is below the technical minimum.');
    if(s.system!=='Off-grid'&&valid(s.reserve)&&valid(s.dod,0,1))for(const scope of ['components',...(s.use_bau?['bau_components']:[])]){
      if(scope==='bau_components'&&(operatingValue(s,'initial_soc_mode')==='Minimum plus reserve'||hasProjectReserveComponents(p)&&operatingValue(s,'reserve_design_enforced')===true))continue;
      if(!componentSelected(p,'battery',scope))continue;
      const battery=p[scope].battery,optimized=scope==='components'&&s.study==='Optimize'&&battery.optimize,capacity=(optimized?battery.max:battery.fixed)+(scope==='components'&&optimized&&keepReference(p)?referenceSizes(p).battery:0);
      if(valid(capacity)&&s.reserve>Number(capacity)*s.dod+1e-8)add('settings.reserve','Blackout reserve',`${scope==='bau_components'?'Baseline':'Project'} ${optimized?'maximum battery size':'battery size'} provides ${Number(capacity)*s.dod} kWh of usable storage. Reduce the reserve or increase the ${optimized?'maximum ':''}battery capacity.`);
    }
    if(potential(p,'diesel')&&s.priority_mode==='None'&&(s.startup_load_scope==='Priority load only'||potential(p,'battery')&&s.battery_running_scope==='Priority load only'))add('settings.priority_mode','Priority loads','Define priority demand before selecting priority-only diesel or battery coverage.');
    if(hasProjectReserveComponents(p)&&operatingValue(s,'reserve_design_enforced')===true&&s.priority_mode==='None')add('settings.priority_mode','Critical-load reserve','Supply the critical-load profile before enforcing conservative startup reserve.');
    if(s.dispatch_order.replaceAll(' ','').split(',').sort().join(',')!=='battery,diesel,grid')add('settings.dispatch_order','Dispatch order','Include battery, grid and diesel exactly once. PV always serves the load first.');
    if(s.priority_mode==='Profile'){
      profileColumn('priority_load_kW','Priority load');
      const i=p.profiles.findIndex((r:D)=>Number(r.priority_load_kW)>Number(r.load_kW??r.load_kWh/s.step));
      if(i>=0)add('profiles.'+i+'.priority_load_kW','Priority load','Priority load cannot exceed total load.',{row:i,page:'Load profiles'});
    }
  }
  if(page==='Grid & outages'&&s.grid_mode==='Profile'){
    profileColumn('grid_available','Grid availability',0,1);
    const i=p.profiles.findIndex((r:D)=>!blank(r.grid_available)&&![0,1].includes(r.grid_available));
    if(i>=0)add('profiles.'+i+'.grid_available','Grid availability','Use only 0 (blackout) or 1 (available).',{row:i,page:'Grid & outages'});
  }
  if(page==='Grid & outages'&&s.grid_mode==='Random'&&!Number.isInteger(s.outage_seed))add('settings.outage_seed','Outage seed','Use a whole non-negative number.');
  if(page==='Energy prices'){
    out.push(...currencyIssues(p) as Issue[]);
    for(const k of keys)if(componentSelected(p,k)||k==='grid'&&featureEnabled(p,'distribution'))num('components.'+k+'.grant',names[k]+' grant',p.components[k].grant,0,100);
    if(s.system!=='Off-grid'&&s.prices==='Profile'){profileColumn('grid_price','Import price');if(featureEnabled(p,'grid_export'))profileColumn('export_price','Export price');}
    for(const k of ['display_currency'])if(!/^[A-Z]{3}$/.test(s[k]))add('settings.'+k,'Currency','Use a three-letter currency code.');
    if(s.base_currency!==s.display_currency&&blank(s.fx_date))add('settings.fx_date','Exchange rate date','Record the date of the supplied rate, or retrieve it from ECB.');
  }
  if(page==='BoQ rates')for(const x of spec.boq_items)if(![75,76].includes(x.row)&&rateRequired(p,x.row))num('boq_rates.'+x.row,x.label,p.boq_rates[x.row]);
  if(page==='Scenarios'){
    const enabled=p.scenarios.filter((c:D)=>c.enabled),seen=new Set();
    if(!enabled.length)add('scenarios','Scenarios','Enable at least one scenario.');
    p.scenarios.forEach((c:D,i:number)=>{
      if(!c.enabled)return;const path='scenarios.'+i+'.';
      const context={...p,settings:{...s}};
      for(const change of c.changes||[]){const parts=String(change.target).split('.');if(parts[0]==='settings'&&parts.length===2)context.settings[parts[1]]=change.value;}
      if(blank(c.name)||seen.has(c.name))add(path+'name','Scenario name','Enter a unique name.');seen.add(c.name);
      if(!['None','Separate','Shared'].includes(c.budget_mode))add(path+'budget_mode','Budget limit','Choose No limit, separate budgets or a shared budget. No amount is assumed.');
      for(const k of c.budget_mode==='Shared'?['total_budget']:c.budget_mode==='Separate'?[...(componentSelected(context,'pv')?['pv_budget']:[]),...(componentSelected(context,'battery')?['bess_budget']:[])]:[])num(path+k,k.replaceAll('_',' '),c[k]);
      if(context.settings.system!=='Off-grid'&&context.settings.grid_mode==='Random'){
        num(path+'outage_hours','Blackout hours',c.outage_hours);
        if(valid(c.outage_hours)&&Math.abs(c.outage_hours/s.step-Math.round(c.outage_hours/s.step))>1e-8)add(path+'outage_hours','Blackout hours','Hours must be a multiple of the time step.');
        const period=outagePeriodCapacity(context);
        if(!(c.changes||[]).length&&period&&valid(c.outage_hours)&&c.outage_hours>period.hours+1e-8)add(path+'outage_hours','Blackout hours',`The quota exceeds the ${period.hours} hours present in ${period.profile}, period ${period.period}. Partial periods also need enough intervals for the chosen quota.`);
      }
      for(const [j,ch] of (c.changes||[]).entries()){
        if(inactiveProjectPowerTarget(ch.target)||inactiveInvestmentTarget(context,ch.target))continue;
        const [section,year,key]=String(ch.target).split('.');
        if(p.demand_plan&&section==='years'&&legacyCategoryFields.includes(key))add(path+'changes.'+j+'.value','Demand category change','Remove this old three-category override. The project now uses the customer types and values in Demand categories.');
        else if(context.settings.growth_enabled&&section==='years'&&Number(year)>5&&!targetEnabled(context,ch.target)&&['profile',...legacyCategoryFields.slice(0,6)].includes(key))add(path+'changes.'+j+'.value','Mature demand','Change year 5 instead. The mature profile, users and energy allocation repeat in all later years.');
        else if(section==='years'&&key==='revenue_multiplier'&&!targetEnabled(context,ch.target))add(path+'changes.'+j+'.value','Revenue multiplier','Enable demand categories and retail sales, or remove this change to the retail tariff multiplier.');
        else if(!targetEnabled(context,ch.target))add(path+'changes.'+j+'.value','Excluded scenario input','This change belongs to an excluded component or feature. Enable it in Shared inputs & profiles → Project setup, or remove the change.');
        else if(blank(ch.value))add(path+'changes.'+j+'.value','Scenario change','Enter an explicit value for this change.');
      }
    });
  }
  if(page==='GA'&&relevantSetting(p,'population')){
    for(const key of ['population','generations','tournament',...(s.objective==='Multi-objective'?[]:['elite'])])if(!Number.isInteger(s[key])||s[key]<1)add('settings.'+key,key==='population'?'GA population':key,'Use a whole number of at least 1.');
    if(!Number.isInteger(s.seed)||s.seed<0)add('settings.seed','GA seed','Use a whole non-negative number.');
    if(s.population<4||s.objective!=='Multi-objective'&&s.elite>=s.population||s.tournament>s.population)add('settings.population','GA population',s.objective==='Multi-objective'?'Population must be at least 4 and at least the tournament size.':'Population must be at least 4, larger than elites and at least the tournament size.');
  }
  const seenAnnual=new Set<string>();
  if(page==='Years'||page==='Annual adjustments')return out.filter(item=>{
    const isDemand=item.yearGroup==='Demand and users'||item.path==='settings.operation_year';
    if(page==='Years'?!isDemand:isDemand)return false;
    if(!item.path.startsWith('years.'))return true;
    const k=item.path.split('.')[2],common=p.years.every((y:D)=>y[k]===p.years[0][k])&&!(p.annual_custom_fields||[]).includes(k);
    if(!common)return true;
    const id=k+'|'+item.label;if(seenAnnual.has(id))return false;seenAnnual.add(id);
    if(k==='capacity_revenue')item.label='Additional annual revenue';
    item.message=item.message.replace(/^Year \d+: /,`All ${p.years.length} years: `);return true;
  });
  return out;
}
export function allIssues(p:D,spec:D,sections:D):Issue[]{
  p=activeFinanceInputs(p);
  const base=pages(p).filter(x=>x!=='Review').flatMap(page=>issuesFor(p,page,spec,sections));
  // A scenario may activate a previously unused input (e.g. constant prices).
  p.scenarios.forEach((c:D,i:number)=>{
    if(!c.enabled||!(c.changes||[]).length)return;
    const resolved=resolveScenarioInputs(p,c);
    for(const item of pages(resolved).filter(x=>x!=='Review').flatMap(page=>issuesFor(resolved,page,spec,sections))){
      const mappedPath=item.path.startsWith('scenarios.0.')?item.path.replace('scenarios.0.',`scenarios.${i}.`):item.path;
      if(base.some(x=>x.path===mappedPath&&x.scenarioIndex===undefined))continue;
      const parts=item.path.split('.'),target=parts[0]==='years'?`years.${resolved.years[Number(parts[1])]?.year}.${parts[2]}`:item.path;
      const j=c.changes.findIndex((ch:D)=>ch.target===target||parts[0]==='years'&&ch.target===`years.*.${parts[2]}`);
      base.push({...item,label:c.name+' · '+item.label,scenarioIndex:i,sourcePath:item.path,...(j>=0?{page:'Scenarios',path:`scenarios.${i}.changes.${j}.value`}:item.path.startsWith('scenarios.0.')?{page:'Scenarios',path:item.path.replace('scenarios.0.',`scenarios.${i}.`)}:{})});
    }
  });
  return base;
}
// Only neutral placeholders for mathematically unused fields. Never repair active inputs.
export function prepareInputs(p:D):D {
  p=activeFinanceInputs(p);
  const prepareCase=(project:D):D=>{
  const n=applyConfiguration(structuredClone(project)),s=n.settings;
  if(!componentSelected(n,'pv')||blank(s.pv_inverter_kw))delete s.pv_inverter_kw;
  else if(valid(s.pv_inverter_kw,1e-9))s.pv_inverter_kw=Number(s.pv_inverter_kw);
  prepareWorkbookCosts(n);
  for(const key of chargingKeys){
    if(!componentSelected(n,'battery','bau_components')||s.system==='Off-grid'&&key.startsWith('grid_charge_'))delete s['bau_'+key];
  }
  if(!componentSelected(n,'battery')||s.system==='Off-grid'){
    for(const key of Object.keys(s))if(key.startsWith('grid_charge_'))delete s[key];
  }
  if(!componentSelected(n,'battery')){delete s.charge_order;delete s.pv_charge_enabled;}
  if(!autonomyActive(n))delete n.autonomy;
  else {
    if(n.years.length===1)n.autonomy.year=1;
    if(n.autonomy.day!=='Specific')delete n.autonomy.date;
    if(n.autonomy.day==='Average'){
      delete n.autonomy.start;
      delete n.autonomy.duration;
      delete n.autonomy.soc;
    }else if(!componentSelected(n,'battery'))delete n.autonomy.soc;
    if(!componentSelected(n,'diesel')||n.autonomy.include_diesel===false){
      delete n.autonomy.tank;
      delete n.autonomy.fill;
      if(n.autonomy.day==='Average')n.autonomy.include_diesel=false;
    }
  }
  delete n.boq_requested;delete n.financial_kpis;delete n.financial_analysis;
  for(const [key,value] of Object.entries({...searchDefaults,...existingDefaults}))if(s[key]===undefined)s[key]=value;
  // Only the calculation copy is normalized: saved user inputs remain untouched.
  if(!canEstimateYears(n))s.estimate_energy=false;
  const neutral=(obj:D,k:string,v:number)=>{if(blank(obj[k]))obj[k]=v;};
  for(const scope of ['components','bau_components'])for(const k of keys){
    const c=n[scope][k],inactive=scope==='bau_components'&&!s.use_bau||k==='grid'&&s.system==='Off-grid'||k==='power'&&capacityPowerMode(n,scope)==='C-rate';
    if(inactive){for(const f of ['fixed','min','max'])c[f]=0;c.optimize=false;}
    else if(scope==='components'&&s.study==='Optimize'&&c.optimize)neutral(c,'fixed',0);
    else {c.min=0;c.max=0;}
  }
  if(!s.use_bau)neutral(n,'bau_initial_capex',0);
  if(!potential(project,'pv'))s.pv_mode='No PV';
  // An inactive field may still be blank or invalid after switching modes.
  // Only the calculation copy needs numeric placeholders for these fields.
  if(s.pv_mode!=='Irradiance'&&!valid(s.pv_pr,1e-9,1))s.pv_pr=1;
  if(s.bau_power_mode==='C-rate'&&!componentSelected(n,'battery','bau_components')&&!valid(s.bau_c_rate,1e-9))s.bau_c_rate=1;
  if(!potential(project,'battery')){neutral(s,'rte',1);neutral(s,'initial_soc',100);}
  if(!potential(project,'battery')||!usesProjectCRate(n))neutral(s,'c_rate',1);
  if(s.system==='Off-grid'){
    // The engine forces grid availability to zero regardless of the saved calendar.
    if(!['Always available','Profile','Random'].includes(s.grid_mode))s.grid_mode='Always available';
    neutral(s,'export_limit',0);neutral(s,'buy_price',0);neutral(s,'sell_price',0);
  }
  if(s.system==='Off-grid'||s.grid_mode!=='Random')for(const c of n.scenarios)if(!valid(c.outage_hours))c.outage_hours=0;
  if(s.prices==='Profile'){neutral(s,'buy_price',0);neutral(s,'sell_price',0);}
  if(s.om_mode!=='ADV itemized')for(const k of ['watchmen','watchman_salary','technicians','technician_salary','linemen','lineman_salary','monitoring_fixed','monitoring_threshold','monitoring_per_kw','repairs_pct','billing_pct'])neutral(s,k,0);
  if(!s.reserve_design_enforced&&s.reserve===0){
    for(const k of ['reserve_coverage_pct','reserve_extra_power_kW'])if(Object.hasOwn(s,k))s[k]=operatingDefaults[k];
  }
  if(!featureEnabled(n,'demand_categories'))delete n.demand_plan;
  const retail=yearEnabled(n,'revenue_multiplier');
  for(const y of n.years){
    // Do not add fields to older export-only projects. A disabled sales input has no effect.
    if(retail&&y.revenue_multiplier===undefined||!retail&&Object.hasOwn(y,'revenue_multiplier'))y.revenue_multiplier=1;
    if(n.demand_plan)for(const k of legacyCategoryFields)y[k]=0;
    if(!potential(project,'diesel')){neutral(y,'diesel_price',0);neutral(y,'diesel_yield',1);}
    if(s.revenue_mode!=='Retail and export')for(const k of ['hh_tariff','business_tariff','anchor_tariff','hh_fee','business_fee','anchor_fee'])neutral(y,k,0);
  }
  for(const c of n.scenarios){for(const k of ['pv_budget','bess_budget','total_budget'])if(c.budget_mode==='None'||c.budget_mode==='Shared'&&k!=='total_budget'||c.budget_mode==='Separate'&&k==='total_budget')neutral(c,k,0);}
  for(const c of n.scenarios){if(!componentSelected(n,'pv'))c.pv_budget=0;if(!componentSelected(n,'battery'))c.bess_budget=0;}
  return prepareInvestment(n);
  };
  // Prepare the reference and each resolved case independently. A value unused
  // by the reference can still be essential to a case (for example BAU sizes).
  const reference={...p,scenarios:p.scenarios.map((c:D)=>({...c,changes:[]}))};
  const n=prepareCase(reference);
  n.scenarios=p.scenarios.map((c:D)=>{
    if(![true,1,'TRUE','True','Yes'].includes(c.enabled))return structuredClone(c);
    const resolved=resolveScenarioInputs(p,c),prepared=prepareCase(resolved),effective=resolveScenarioInputs(n,c);
    const changes:D[]=structuredClone(c.changes||[]).filter((ch:D)=>!inactiveProjectPowerTarget(ch.target)&&!inactiveInvestmentTarget(p,ch.target));
    const delta=(target:string,value:any,existing:any)=>{
      if(Object.is(value,existing)||!targetEnabled(prepared,target))return;
      // Structured clones create fresh arrays for identical charging hours.
      if(Array.isArray(value)&&Array.isArray(existing)&&value.length===existing.length&&value.every((v,i)=>v===existing[i]))return;
      const at=changes.findIndex(change=>change.target===target);
      if(at>=0)changes[at]={...changes[at],value};
      else changes.push({target,value,prepared_input:true});
    };
    for(const key of Object.keys(prepared.settings))delta('settings.'+key,prepared.settings[key],effective.settings[key]);
    for(const scope of ['components','bau_components'])for(const key of keys)for(const field of ['fixed','min','max','optimize','om','grant','replacement_year','replacement_pct','residual'])delta(`${scope}.${key}.${field}`,prepared[scope][key][field],effective[scope][key][field]);
    for(const key of Object.keys(prepared.boq_rates))if(!['75','76'].includes(key))delta('boq_rates.'+key,prepared.boq_rates[key],effective.boq_rates[key]);
    for(let i=0;i<prepared.years.length;i++)for(const key of Object.keys(prepared.years[i]))if(key!=='year')delta(`years.${prepared.years[i].year}.${key}`,prepared.years[i][key],effective.years[i][key]);
    delta('bau_initial_capex',prepared.bau_initial_capex,effective.bau_initial_capex);
    // Only the explicit opt-in changes the calculation signature of a saved project.
    if(prepared.settings.study!=='Optimize'||c.budget_mode==='None'||c.run_without_budget!==true)delete prepared.scenarios[0].run_without_budget;
    else prepared.scenarios[0].run_without_budget=true;
    return {...prepared.scenarios[0],entered_changes:structuredClone(c.entered_changes??c.changes??[]),changes};
  });
  n.sources=[...(n.sources||[]).filter((x:D)=>x.kind!=='Input choices'),{kind:'Input choices',accepted_defaults:n.accepted_defaults||[],policy:'Each enabled case is resolved before inactive blanks receive neutral placeholders. Required values remain explicit; no active price, budget, size, location or load is inferred.'}];
  return n;
}
