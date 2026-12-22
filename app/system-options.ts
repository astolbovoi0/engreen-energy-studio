import {profileTimestamp} from './profile-time.ts';
import {capacityPowerMode,capacityCRate,inactiveProjectPowerTarget} from './bau-configuration.ts';
import {existingDefaults,newCostQuantity} from './existing-assets.ts';
import {searchDefaults} from './sizing-search.ts';
import {investmentDefaults,preliminary,detailedOnlySetting,distributionCostIncluded} from './investment.ts';
import rules from '../public/system_options.json' with {type:'json'};
import serviceDefaults from '../public/service_options.json' with {type:'json'};
import dieselDefaults from '../public/diesel_options.json' with {type:'json'};
import {distributionLossesEnabled,operatingDefaults} from './operating-assumptions.ts';
type D=Record<string,any>;
export const featureOptions=rules.features;
export function componentSelected(p:D,k:string,scope='components'):boolean {
 if(k==='grid')return p.settings.system!=='Off-grid'&&(scope!=='bau_components'||p.settings.use_bau);
 if(scope==='bau_components'&&!p.settings.use_bau)return false;
 return !p.configuration||p.configuration[scope]?.[k==='power'?'battery':k]===true;
}
/** Reserve design constrains the candidate system, including selected zero sizes. */
export function hasProjectReserveComponents(p:D):boolean {
 return componentSelected(p,'battery')&&componentSelected(p,'diesel');
}
export function featureEnabled(p:D,key:string):boolean {
 if(key==='distribution_losses')return distributionLossesEnabled(p);
 if(key==='grid_export'&&p.settings.system==='Off-grid')return false;
 return !p.configuration||p.configuration[key]===true;
}
export function gateEnabled(p:D,key:string):boolean {
 if(key==='grid')return p.settings.system!=='Off-grid';
 if(['pv','battery','diesel'].includes(key))return componentSelected(p,key)||componentSelected(p,key,'bau_components');
 return featureEnabled(p,key);
}
export function settingEnabled(p:D,k:string){if(inactiveProjectPowerTarget('settings.'+k))return false;return Object.entries(rules.settings).every(([gate,fields])=>!(k in fields)||gateEnabled(p,gate));}
export function yearEnabled(p:D,k:string){
 if(k==='revenue_multiplier')return featureEnabled(p,'demand_categories')&&p.settings.revenue_mode==='Retail and export';
 if(p.demand_plan&&Object.hasOwn(rules.years.demand_categories,k))return false;
 return Object.entries(rules.years).every(([gate,fields])=>!(k in fields)||gateEnabled(p,gate))&&!(/_(tariff|fee)$/.test(k)&&p.settings.revenue_mode!=='Retail and export');
}
export function rateEnabled(p:D,row:number|string){return ((rules.rates as D)[row]||[]).every((key:string)=>gateEnabled(p,key));}
/** Resolve scalar case inputs before deciding which dependent values are used. */
const studyKeys=new Set(['service_aggregation','diesel_min_start_pct','pv_loss_allocation','service_enabled','service_period','service_unit','service_min','service_scope','pv_degradation_pct','compare_dispatch','growth_enabled','estimate_energy','dispatch_change_year','later_dispatch_order','later_outage_dispatch_order']);
export function resolveScenarioInputs(project:D,scenario:D):D {
 const p:D={...project,settings:{...project.settings},components:structuredClone(project.components),bau_components:structuredClone(project.bau_components),boq_rates:{...project.boq_rates},years:project.years.map((row:D)=>({...row})),scenarios:[{...scenario,changes:[]}]};
 for(const change of [...(scenario.changes||[])].sort((a:D,b:D)=>Number(!String(a.target).startsWith('years.*.'))-Number(!String(b.target).startsWith('years.*.')))){
  if(inactiveProjectPowerTarget(change.target))continue;
  const parts=String(change.target).split('.');
  if(parts[0]==='years'&&parts.length===3){for(const y of p.years)if(parts[1]==='*'||String(y.year)===parts[1])y[parts[2]]=change.value;}
  else if(parts.length===1&&parts[0]==='bau_initial_capex')p.bau_initial_capex=change.value;
  else if(['settings','components','bau_components','boq_rates'].includes(parts[0])){let object:D|undefined=p;for(const key of parts.slice(0,-1))object=object?.[key];if(object&&(Object.hasOwn(object,parts.at(-1)!)||change.target==='settings.pareto_objectives'||parts[0]==='settings'&&(Object.hasOwn(operatingDefaults,parts.at(-1)!)||studyKeys.has(parts.at(-1)!))))object[parts.at(-1)!]=change.value;}
 }
 if(p.settings.growth_enabled)for(const y of p.years.slice(5)){
  y.profile=p.years[4].profile;
  if(!p.demand_plan)for(const key of ['households','businesses','anchors','hh_share','business_share','anchor_share'])y[key]=p.years[4][key];
 }
 // A load-only case uses explicit annual assignments. The shared reference
 // still validates its original Grand Total interpolation independently.
 if(scenario.load_only_profiles?.some?.((id:string)=>p.years.some((y:D)=>y.profile===id)))delete p.grand_total;
 return p;
}
const quantityNumber=(value:any):number|null=>value===null||value===undefined||typeof value==='string'&&!value.trim()||typeof value==='boolean'||!Number.isFinite(Number(value))||Number(value)<0?null:Number(value);
const product=(values:(number|null)[])=>values.includes(0)?0:values.some(v=>v===null)?null:values.reduce<number>((a,v)=>a*v!,1);
function sizingVariants(p:D):D[] {
 const variants=[p];
 for(const c of p.scenarios||[]){
  if(!c.enabled||!(c.changes||[]).length)continue;
  const q:D={...p,settings:{...p.settings},components:Object.fromEntries(Object.entries(p.components).map(([k,v])=>[k,{...(v as D)}])),bau_components:Object.fromEntries(Object.entries(p.bau_components).map(([k,v])=>[k,{...(v as D)}]))};
  for(const change of c.changes){if(inactiveProjectPowerTarget(change.target))continue;const a=String(change.target).split('.');if(a[0]==='settings'&&a.length===2)q.settings[a[1]]=change.value;else if(['components','bau_components'].includes(a[0])&&a.length===3&&q[a[0]][a[1]])q[a[0]][a[1]][a[2]]=change.value;}
  variants.push(q);
 }
 return variants;
}
function componentQuantity(p:D,key:string,scope='components'):number|null {
 if(!componentSelected(p,key,scope))return 0;
 if(key==='power'&&capacityPowerMode(p,scope)==='C-rate')return product([componentQuantity(p,'battery',scope),quantityNumber(capacityCRate(p,scope))]);
 const c=p[scope][key],fields=scope==='components'&&p.settings.study==='Optimize'&&c.optimize?['min','max']:['fixed'];
 const values=fields.map(f=>quantityNumber(c[f]));return values.some(v=>v===null)?null:Math.max(...values as number[]);
}
export function componentPotential(p:D,key:string,scope?:string):boolean {
 return sizingVariants(p).some(q=>(scope?[scope]:['components',...(q.settings.use_bau?['bau_components']:[])]).some(s=>componentQuantity(q,key,s)!==0));
}
/** Null means a quantity still needs an input; zero alone makes a rate optional. */
function rateQuantity(p:D,row:number|string,scope='components'):number|null {
 if(!rateEnabled(p,row))return 0;
 const basis=((rules as D).quantity_basis||{})[row];
 if(!basis||basis.legacy_fixed&&!p.configuration)return 1;
 let amount:number|null=basis.component?componentQuantity(p,basis.component,scope):1;
 if(scope==='components'&&basis.component)amount=newCostQuantity(p,basis.component,amount);
 if(basis.settings){const values=basis.settings.map((k:string)=>quantityNumber(p.settings[k]));amount=values.some((v:any)=>v===null)?null:values.reduce((a:number,v:number)=>a+v,0);}
 if(basis.factors)amount=product([amount,...basis.factors.map((k:string)=>quantityNumber(p.settings[k]))]);
 if(amount!==null&&basis.scale)amount/=basis.scale;
 if(amount!==null&&basis.round)amount=Math.floor(amount+.5);
 return amount;
}
export function rateRequired(p:D,row:number|string):boolean {
 if(preliminary(p))return false;
 return sizingVariants(p).some(q=>['components',...(q.settings.use_bau&&q.settings.bau_cost_mode!=='Independent amounts'?['bau_components']:[])].some(scope=>rateQuantity(q,row,scope)!==0));
}
export function newConfiguration(){return {version:1,components:{pv:false,battery:false,diesel:false},bau_components:{pv:false,battery:false,diesel:false},...Object.fromEntries(featureOptions.map(x=>[x.key,false]))};}
export function withConfiguration(project:D){
 const missing=Object.keys({...dieselDefaults,...serviceDefaults,...investmentDefaults,...searchDefaults,...existingDefaults}).some(k=>project.settings[k]===undefined);
 if(project.configuration&&!missing)return project;
 const p=structuredClone(project),c=newConfiguration();
 p.settings={...dieselDefaults,...serviceDefaults,...investmentDefaults,...searchDefaults,...p.settings};
 if(p.configuration)return p;
 for(const scope of ['components','bau_components'] as const)for(const k of ['pv','battery','diesel']){
  const row=p[scope][k];(c[scope] as D)[k]=['fixed','min','max'].some(f=>row[f]===null||row[f]===undefined||row[f]===''||Number(row[f])>0);
 }
 // Legacy models retain all existing optional calculations; never discard imported assumptions.
 for(const x of featureOptions)(c as D)[x.key]=true;
 p.configuration=c;return p;
}
export function applyConfiguration(p:D):D {
 if(!p.configuration)return p;
 const n=structuredClone(p);
 for(const scope of ['components','bau_components'])for(const k of ['pv','battery','power','diesel','grid'])if(!componentSelected(n,k,scope)){
  for(const f of ['fixed','min','max','om','grant','replacement_year','replacement_pct','residual'])if(!(scope==='components'&&k==='grid'&&f==='grant'&&featureEnabled(n,'distribution')))n[scope][k][f]=0;
  n[scope][k].optimize=false;
 }
 for(const [gate,fields] of Object.entries(rules.settings))if(!gateEnabled(n,gate))Object.assign(n.settings,fields);
 const battery=gateEnabled(n,'battery'),diesel=gateEnabled(n,'diesel');
 const resetOptional=(key:string,value:any)=>{if(Object.hasOwn(n.settings,key))n.settings[key]=value;};
 if(!hasProjectReserveComponents(n)){resetOptional('reserve_design_enforced',false);resetOptional('reserve_extra_power_kW',0);resetOptional('reserve_coverage_pct',100);}
 if(!diesel)resetOptional('diesel_min_start_pct',0);
 if(!battery)resetOptional('initial_soc_mode','Fixed percentage');
 if(!battery&&!diesel)resetOptional('annual_state_mode','Continuous');
 if(!gateEnabled(n,'pv'))resetOptional('pv_degradation_pct',0);
 if(!featureEnabled(n,'demand_categories'))delete n.demand_plan;
 if(!yearEnabled(n,'revenue_multiplier'))for(const y of n.years)if(Object.hasOwn(y,'revenue_multiplier'))y.revenue_multiplier=1;
 for(const [gate,fields] of Object.entries(rules.years))if(!gateEnabled(n,gate))for(const y of n.years)Object.assign(y,fields);
 for(const k of Object.keys(n.boq_rates))if(!rateEnabled(n,k))n.boq_rates[k]=0;
 return n;
}
export function targetEnabled(p:D,target:string){
 if(inactiveProjectPowerTarget(target))return false;
 const a=target.split('.');
 if(a[0]==='settings'){
  if(a[1]==='pv_degradation_pct')return gateEnabled(p,'pv');
  if(['service_period','service_unit','service_min','service_scope'].includes(a[1]))return p.settings.service_enabled===true;
  if(['reserve_design_enforced','reserve_extra_power_kW','reserve_coverage_pct'].includes(a[1]))return hasProjectReserveComponents(p);
  if(['bau_power_mode','bau_c_rate'].includes(a[1]))return p.settings.use_bau&&componentSelected(p,'battery','bau_components');
  if(a[1]==='initial_soc_mode')return gateEnabled(p,'battery');
  if(a[1]==='annual_state_mode')return gateEnabled(p,'battery')||gateEnabled(p,'diesel');
 }
 if(a[0]==='settings'&&preliminary(p)&&detailedOnlySetting(a[1]))return false;
 if(a[0]==='settings'&&a[1].startsWith('capex_'))return preliminary(p);
 if(target==='components.grid.grant')return featureEnabled(p,'distribution')||preliminary(p)&&distributionCostIncluded(p);
 if(['components','bau_components'].includes(a[0]))return componentSelected(p,a[1],a[0]);
 if(a[0]==='settings')return settingEnabled(p,a[1]);
 if(a[0]==='years'){
  if(p.settings.growth_enabled&&Number(a[1])>5&&['profile','households','businesses','anchors','hh_share','business_share','anchor_share'].includes(a[2]))return false;
  return yearEnabled(p,a[2]);
 }
 if(a[0]==='boq_rates')return rateEnabled(p,a[1]);
 return target!=='bau_initial_capex'||p.settings.use_bau;
}
export function activeDispatch(p:D){return String(p.settings.dispatch_order).replaceAll(' ','').split(',').filter(k=>componentSelected(p,k));}
export function dispatchChoices(p:D):string[][] {
 const permute=(a:string[]):string[][]=>a.length?a.flatMap((k,i)=>permute(a.filter((_,j)=>j!==i)).map(t=>[k,...t])):[[]];
 return permute(['battery','grid','diesel'].filter(k=>componentSelected(p,k)));
}
export function profileFields(p:D){return ['profile','timestamp','load_kW','load_kWh',...(gateEnabled(p,'pv')?[p.settings.pv_mode==='Irradiance'?'irradiance_W_m2':'pv_capacity_factor']:[]),...(p.settings.system!=='Off-grid'&&p.settings.grid_mode==='Profile'?['grid_available']:[]),...(p.settings.system!=='Off-grid'&&p.settings.prices==='Profile'?['grid_price',...(featureEnabled(p,'grid_export')?['export_price']:[])]:[]),...(p.settings.priority_mode==='Profile'?['priority_load_kW']:[])];}

/** Fork only the demand columns. The source case and shared rows stay untouched. */
export function loadOnlyScenario(project:D,index:number,label:string,parsed:D,selected=''){
 const source=project.scenarios[index];
 if(!source)throw new Error('Choose a starting scenario.');
 const base=resolveScenarioInputs(project,source);
 const step=base.settings.step;
 if(![.25,.5,1].includes(step)||parsed.summary?.inferred_step!=null&&parsed.summary.inferred_step!==step)
   throw new Error('The interval duration must match the starting scenario.');
 const years:D[]=base.years.filter((y:D)=>!base.settings.growth_enabled||y.year<=5);
 const ids=[...new Set(years.map(y=>String(y.profile)))].filter(id=>!selected||selected===id);
 if(!ids.length)throw new Error('Choose a profile used by the starting scenario.');
 const incoming:D[]=parsed.profiles||[];
 if(!incoming.length||new Set(incoming.map(r=>r.profile)).size!==1)throw new Error('Import one load curve at a time.');
 const loads=new Map<number,number>();
 let total=0;
 for(const row of incoming){
   const t=profileTimestamp(row.timestamp);
   if(!Number.isFinite(t)||loads.has(t))throw new Error('Invalid or duplicate interval at '+row.timestamp);
   const kw=row.load_kW,energy=row.load_kWh;
   if([kw,energy].some(x=>x!=null&&(!Number.isFinite(x)||x<0))||kw==null&&energy==null)
     throw new Error('Supply non-negative demand at '+row.timestamp);
   if(kw!=null&&energy!=null&&Math.abs(kw*step-energy)>1e-7*Math.max(1,energy))
     throw new Error('Power and interval energy disagree at '+row.timestamp);
   const power=kw??energy/step;
   loads.set(t,power);total+=power*step;
 }
 if(!(total>0))throw new Error('At least one interval must have positive demand.');
 const unique=(stem:string,used:Set<string>)=>{
   let name=stem;
   for(let i=2;used.has(name);i++)name=stem+' ('+i+')';
   used.add(name);return name;
 };
 const name=unique(label.trim()||'Load sensitivity',new Set(project.scenarios.map((s:D)=>s.name)));
 const used=new Set<string>(project.profiles.map((r:D)=>String(r.profile)));
 // All enabled scenarios validate the shared profile table, even when
 // the starting case does not itself use a separate priority curve.
 const needsPriority=base.settings.priority_mode==='Profile'||project.settings.priority_mode==='Profile'||
   project.scenarios.some((c:D)=>[true,1,'TRUE','True','Yes'].includes(c.enabled)&&
     c.changes?.some((ch:D)=>ch.target==='settings.priority_mode'&&ch.value==='Profile'));
 const copies:D[]=[],aliases=new Map<string,string>();
 for(const id of ids){
   const rows:D[]=project.profiles.filter((r:D)=>String(r.profile)===id);
   if(rows.length!==loads.size)throw new Error(id+' needs '+rows.length+' intervals. The file contains '+loads.size+'.');
   const alias=unique(name+' · '+id,used);
   aliases.set(id,alias);
   for(const row of rows){
     const kw=loads.get(profileTimestamp(row.timestamp));
     if(kw===undefined)throw new Error('No matching load for '+id+' at '+row.timestamp+'. Check the date and time.');
     if(needsPriority&&Number(row.priority_load_kW)>kw)
       throw new Error('The new demand is below the existing priority load at '+row.timestamp+'.');
     copies.push({...row,profile:alias,load_kW:kw,load_kWh:null});
   }
 }
 const all=years.every(y=>aliases.has(String(y.profile)));
 const targets=new Map<string,string>();
 if(all&&aliases.size===1)targets.set('years.*.profile',aliases.get(ids[0])!);
 else for(const y of years){
   const value=aliases.get(String(y.profile));
   if(value)targets.set('years.'+y.year+'.profile',value);
 }
 const changes=(source.changes||[]).filter((ch:D)=>!targets.has(ch.target)&&
   !(all&&/^years\.(\*|\d+)\.profile$/.test(ch.target)));
 const scenario={...structuredClone(source),name,enabled:true,load_only_profiles:[...aliases.values()],
   changes:[...changes,...Array.from(targets,([target,value])=>({target,value}))]};
 const next={...project,settings:{...project.settings,inputs_reviewed:false},profiles:[...project.profiles,...copies],
   scenarios:[...project.scenarios,scenario],sources:[...(project.sources||[]),{kind:'Load sensitivity',name,
   from:source.name,profiles:[...aliases.values()],intervals:loads.size}]};
 return {next,name,total,intervals:loads.size,years:base.years.filter((y:D)=>aliases.has(String(y.profile))).length};
}
