import {sizingReferenceYear} from './simulation-pathways.ts';
import {inactiveProjectPowerTarget} from './bau-configuration.ts';
import {existingDefaults,EXISTING_REVISION,RETENTION_REVISION} from './existing-assets.ts';
import {searchDefaults,SEARCH_REVISION} from './sizing-search.ts';
import dieselDefaults from '../public/diesel_options.json' with {type:'json'};
import serviceDefaults from '../public/service_options.json' with {type:'json'};
import {investmentDefaults} from './investment.ts';
type D=Record<string,any>;
export const DIESEL_REVISION='2026-11-30-diesel-phases';
export const SERVICE_REVISION='2026-11-30-service-funding';
export const INVESTMENT_REVISION='2026-11-30-investment-method';
export const PREVIOUS_MODEL_REVISION='2026-12-10-representative-solar';
export const MODEL_REVISION='2026-12-11-bess-c-rate';
export const BESS_POWER_REVISION='2026-12-11-bess-power-policy';
const labels:D={diesel_start_trigger:'Diesel start command',startup_load_scope:'Loads supplied during startup',battery_running_scope:'Battery coverage after startup',outage_dispatch_order:'Outage dispatch order',diesel_charge_battery:'Diesel recharge of BESS',diesel_charge_target:'Diesel recharge target'};

/** Archive independent sizing before requiring an explicit project C-rate. */
function finishPowerUpgrade(p:D):D {
 const s=p.settings;
 const legacy=p.bess_power_legacy||(s.power_mode==='Independent'?{
  power_mode:s.power_mode,c_rate:s.c_rate,power:structuredClone(p.components.power),bau_power_mode:s.bau_power_mode??'Follow project'
 }:null);
 const ignored=(p.scenarios||[]).flatMap((scenario:D)=>
  (scenario.changes||[]).filter((change:D)=>inactiveProjectPowerTarget(change.target)).map((change:D)=>({scenario:scenario.name,...change})));
 if(legacy){
  s.c_rate=null;
  if(legacy.power_mode==='Independent'&&(legacy.bau_power_mode??'Follow project')==='Follow project')s.bau_power_mode='Independent';
 }
 s.power_mode='C-rate';
 p.components.power.optimize=false;
 delete p.bess_power_legacy;
 if((legacy||ignored.length)&&!(p.update_history||[]).some((entry:D)=>entry.id===BESS_POWER_REVISION)){
  const entry={id:BESS_POWER_REVISION,date:new Date().toISOString(),pending:true,page:'Components',reviewLabel:'Review battery C-rate',title:'BESS power follows capacity',
   message:legacy?'This project used an independent battery power input. Enter the C-rate to use for future calculations. The old power inputs and ignored C-rate are retained in this update record. Existing BAU power is preserved. Previous results require recalculation.':'Battery power now follows capacity × C-rate. Earlier scenario changes to independent battery power are retained in the saved scenario data and excluded from calculations. Review the capacity and C-rate before recalculating.',
   changes:[{label:'Project battery power',before:legacy?'Independent power': 'Independent power scenario inputs',after:'Capacity × C-rate',page:'Components'},...(legacy?[{label:'Project C-rate',before:legacy.c_rate??'Not supplied',after:'Enter the chosen C-rate',page:'Components'}]:[])],
   original_inputs:legacy,excluded_scenario_changes:ignored};
  p.update_history=[...(p.update_history||[]),entry];
 }
 return p;
}

/** Preserve every supplied value. New controls receive the previous control policy. */
export function upgradeProject(original:D):{project:D;upgraded:boolean} {
 const scenarioPowerReview=(original.scenarios||[]).some((c:D)=>(c.changes||[]).some((ch:D)=>inactiveProjectPowerTarget(ch.target)))&&!(original.update_history||[]).some((entry:D)=>entry.id===BESS_POWER_REVISION);
 if(original.model_revision===MODEL_REVISION&&original.settings.power_mode==='C-rate'&&!original.bess_power_legacy&&!scenarioPowerReview)return {project:original,upgraded:false};
 const p=structuredClone(original),s=p.settings;
 if([MODEL_REVISION,PREVIOUS_MODEL_REVISION].includes(original.model_revision)){
  p.model_revision=MODEL_REVISION;s.inputs_reviewed=false;
  return {project:finishPowerUpgrade(p),upgraded:true};
 }
 if(s.retain_bau_sizes===undefined)s.retain_bau_sizes=s.retain_bau_pv===true;
 s.diesel_min_start_pct??=0;
 s.service_aggregation??=s.service_enabled?'Each period':'Average';
 s.pv_loss_allocation??='Year 5 shares';
 const history=[...(p.update_history||[])];
 if(original.model_revision===RETENTION_REVISION){
  history.push({id:MODEL_REVISION,date:new Date().toISOString(),pending:true,page:'Supply',reviewLabel:'Review operating rules',title:'Check your study before recalculating',message:'Your original constraints are retained. Review any enabled reserve and unserved-energy limits. New projects start with both switched off.',changes:[
    {label:'Sizing',before:'Full project history',after:'Year '+sizingReferenceYear(p),page:'Project'},
    {label:'LCOE',before:'Cost of energy served',after:'PV and battery production cost only',page:'Supply'},
    {label:'Service target',before:s.service_enabled?'Enabled':'Off',after:s.service_enabled?'Choose average or keep the existing rule':'Off',page:'Supply'}
  ]});
  p.settings={...s,inputs_reviewed:false};
  p.model_revision=MODEL_REVISION;p.update_history=history;
  return {project:finishPowerUpgrade(p),upgraded:true};
 }
 if([EXISTING_REVISION,'2026-11-30-explicit-pv-retention'].includes(original.model_revision)){
  const enabled=s.retain_bau_sizes===true;
  history.push({id:RETENTION_REVISION,date:new Date().toISOString(),pending:true,page:'Components',reviewLabel:'Review reference equipment and sizing modes',title:'Keep reference sizes with explicit sizing modes',message:'Keep BAU sizes in the studied project is a project-specific choice in Component sizes. Your saved retention selection and all supplied capacities are preserved. When enabled, optimized sizes represent NEW additions to the reference; fixed sizes represent FINAL installed totals and are never added twice. A fixed diesel of 560 kW with 560 kW in BAU therefore stays 560 kW, with zero new generator capacity. Initial component costs, grants and budgets use only new capacity. Retained equipment keeps its existing-asset maintenance and future replacement assumptions. Previous results require recalculation.',changes:[{label:'Keep BAU sizes in the studied project',before:enabled?'Earlier saved retention selection enabled':'Disabled or not supplied',after:enabled?'Saved enabled choice retained for reference equipment':'Off; baseline sizes are not carried into the project',page:'Components'},{label:'Optimized components',before:'Project size variables',after:'Additional sizes above the retained reference',page:'Components'},{label:'Fixed and simulated components',before:'Project size variables',after:'Final installed totals; only positive increases are new investment',page:'Components'}]});
  p.settings={...existingDefaults,...s,inputs_reviewed:false};p.model_revision=MODEL_REVISION;p.update_history=history;
  return {project:finishPowerUpgrade(p),upgraded:true};
 }
 if(![DIESEL_REVISION,SERVICE_REVISION,INVESTMENT_REVISION,SEARCH_REVISION].includes(original.model_revision)&&!history.some((x:D)=>x.id===DIESEL_REVISION)){
 const missing=Object.keys(dieselDefaults).filter(k=>s[k]===undefined);
 const controls=missing.map(k=>({label:labels[k],before:'New setting',after:(dieselDefaults as D)[k],page:'Supply'}));
 const minutes=Number(s.startup_hours)*60,step=Number(s.step)*60;
 const oldDelay=Number.isFinite(minutes)&&Number.isFinite(step)&&step>0?Math.ceil(minutes/step-1e-10)*step:null;
 const changes=[{label:'Diesel startup timing',before:oldDelay===null?'Rounded to the input time step':`${oldDelay} effective minutes (rounded)`,after:Number.isFinite(minutes)?`${minutes.toLocaleString('en-GB',{maximumFractionDigits:3})} effective minutes (exact)`:'Exact elapsed time',page:'Supply'},...controls];
 history.push({id:DIESEL_REVISION,date:new Date().toISOString(),pending:true,page:'Supply',reviewLabel:'Review operating rules',title:'Review the updated diesel and BESS rules',message:'Your entered values have been retained. Startup now uses the exact delay, which can change dispatch, battery SOC, fuel and financial results. Newly added controls preserve the previous source order and full-load coverage, with diesel charging off. Any existing choices are retained. Review Operating rules before calculating. Previous results require recalculation.',changes});
 }
 if(![SERVICE_REVISION,INVESTMENT_REVISION,SEARCH_REVISION].includes(original.model_revision)&&!history.some((x:D)=>x.id===SERVICE_REVISION)){
 const limitText=(flag:string,key:string)=>s[flag]===false?'No maximum':`${s[key]??'Not set'}% maximum`;
 const currency=s.base_currency||'Not set';
 history.push({id:SERVICE_REVISION,date:new Date().toISOString(),pending:true,page:'Energy prices',reviewLabel:'Review currency and funding',title:'Service limits, currency and component grants',message:'Existing thresholds, currencies and grant percentages are retained. Each service maximum now has its own checkbox; existing maxima stay enabled. Choose the cost currency in Project setup before entering monetary values. Component grants have moved from lifecycle costs to Prices & funding. Prior results are retained and require recalculation.',changes:[
  {label:'Total unserved energy',before:limitText('limit_unserved','max_unserved_pct'),after:limitText('limit_unserved','max_unserved_pct')+' · independently switchable',page:'Supply'},
  {label:'Priority unserved energy',before:limitText('limit_priority_unserved','priority_unserved_pct'),after:limitText('limit_priority_unserved','priority_unserved_pct')+' · independently switchable',page:'Supply'},
  {label:'Cost currency',before:currency,after:currency+' · now in Project setup',page:'Project'},
  {label:'Component grant percentages',before:'Lifecycle cost table',after:'Same stored percentages · Prices & funding',page:'Energy prices'}]});
 if(s.system==='Off-grid'&&p.configuration?.distribution&&Number(p.components.grid.grant)>0)history.at(-1).changes.push({label:'Off-grid distribution grant',before:'Excluded with no grid connection',after:`${p.components.grid.grant}% now applies to included distribution BoQ costs`,page:'Energy prices'});
 }
 if(![INVESTMENT_REVISION,SEARCH_REVISION].includes(original.model_revision)&&!history.some((x:D)=>x.id===INVESTMENT_REVISION))history.push({id:INVESTMENT_REVISION,date:new Date().toISOString(),pending:true,page:'Project',reviewLabel:'Choose cost detail',title:'Detailed BoQ is now optional',message:'NPV, LCOE and the financial analysis remain available with either cost method. Existing projects keep Detailed BoQ and their entered item prices. You can uncheck Prepare a detailed BoQ in Project setup and enter complete installed costs by component instead. Both sets of cost inputs are retained; they are never automatically converted. Review the selected investment estimate and recalculate.',changes:[{label:'Investment estimate',before:s.investment_mode||'Detailed BoQ',after:(s.investment_mode||'Detailed BoQ')+' retained · preliminary component costs now available',page:'Project'},{label:'Financial KPI',before:'NPV, LCOE and cash flows',after:'Available with both methods',page:'Business Plan'}]});
 if(original.model_revision!==SEARCH_REVISION&&!history.some((x:D)=>x.id===SEARCH_REVISION))history.push({id:SEARCH_REVISION,date:new Date().toISOString(),pending:true,page:'Components',reviewLabel:'Review size steps and search',title:'Size steps and budget comparison',message:'All entered capacities, limits, budgets, prices, grants and efficiency values are retained. Optimized sizes now follow minimum + n × step. Newly added steps default to 1 in each component unit and must be reviewed. Fast search uses a visible simulation limit; Complete search checks every grid combination within its stated limit. Budgeted optimization now also calculates a second solution without the spending limit, using the same data and technical constraints. Previous results need recalculation.',changes:[
 {label:'Size steps',before:'Continuous random sizes',after:['pv','battery','power','diesel','grid'].map(k=>k+': '+(s[k+'_size_step']??searchDefaults[k+'_size_step'])).join(' · '),page:'Components'},
 {label:'Search method',before:'Genetic search across the full technical ranges',after:s.search_method||searchDefaults.search_method,page:'GA'},
 {label:'Budget comparison',before:'Budget-constrained result only',after:'Both within-budget and without-budget solutions',page:'GA'},
 {label:'Budget use',before:'Best objective within spending limits',after:s.budget_policy||searchDefaults.budget_policy,page:'GA'}]});
 history.push({id:MODEL_REVISION,date:new Date().toISOString(),pending:true,page:'Components',reviewLabel:'Review existing assets and calendar',title:'Existing solar PV and genetic search',message:'Your entered capacities, prices, grants, search settings and load values are retained. Keep BAU sizes in the studied project is an explicit choice in Component sizes, off by default. When enabled, optimized sizes are NEW additions to the reference equipment and fixed sizes are FINAL installed totals. Existing equipment is never purchased or added twice. Existing PV outage availability has separate project and BAU controls. Earlier lifecycle percentage estimates are retained; choose Independent amounts to use your actual annual maintenance and future replacement costs. Verify the original load calendar before retrieving PVGIS: relabelling October loads as January changes their seasonal pairing with solar. A new genuine Genetic algorithm offers quick presets, a simulation cap and stopping without improvement. Existing search choices are retained. Previous results require recalculation.',changes:[{label:'Reference sizes retained',before:'BAU capacity simulated only in the baseline',after:(s.retain_bau_sizes===true?'Reference equipment retained by the saved choice':'Not retained; enable explicitly in Component sizes if needed')+'; new PV alone consumes the investment budget',page:'Components'},{label:'Existing PV in blackouts',before:'Same availability assumed for both systems',after:'Review separate project and baseline availability',page:'BAU'},{label:'Existing asset costs',before:'Percentage estimates based on new equipment prices',after:s.bau_cost_mode||existingDefaults.bau_cost_mode,page:'Operating costs'},{label:'Load calendar',before:'Entered timestamps retained',after:'Check original month and day; no automatic shifting of load or solar data',page:'Load profiles'},{label:'Genetic search',before:s.search_method||searchDefaults.search_method,after:'Existing choice retained; Quick exploration preset available',page:'GA'}]});
 s.inputs_reviewed=false;
 p.settings={...dieselDefaults,...serviceDefaults,...investmentDefaults,...searchDefaults,...existingDefaults,...s};p.model_revision=MODEL_REVISION;p.update_history=history;
 return {project:finishPowerUpgrade(p),upgraded:true};
}

export function acknowledgeUpdate(project:D,id:string):D {
 return {...project,update_history:(project.update_history||[]).map((x:D)=>x.id===id?{...x,pending:false,reviewed_at:new Date().toISOString()}:x)};
}
