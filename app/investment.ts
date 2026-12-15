import {newCostQuantity} from './existing-assets.ts';
import {capacityPowerMode,capacityCRate} from './bau-configuration.ts';
import options from '../public/investment_options.json' with {type:'json'};
type D=Record<string,any>;
export const investmentFields=options.fields;
export const investmentDefaults={investment_mode:options.default_mode,...Object.fromEntries(options.fields.map(f=>[f.key,f.default]))};
export const preliminary=(p:D)=>p.settings.investment_mode===options.preliminary_mode;
export const linkedBoq=(p:D)=>preliminary(p)&&(p.boq_link==='extras'||p.boq_link==='full');
export const investmentLabel=(p:D)=>!preliminary(p)?'Full BoQ · detailed project rates':
 p.boq_link==='full'?'Full BoQ · workbook unit prices':p.boq_link==='extras'?'Component prices + BoQ extras':'Preliminary component costs';
export type CostSource='standalone'|'extras'|'full'|'detailed';
export function selectCostSource(project:D,source:CostSource):D {
  const next:D={...project,settings:{...project.settings,inputs_reviewed:false,
    investment_mode:source==='detailed'?options.default_mode:options.preliminary_mode}};
  if(source==='extras'||source==='full')next.boq_link=source;
  else delete next.boq_link;
  // Generated rows in saved runs can always be rebuilt from the workbook.
  if(Array.isArray(next.capex_lines))next.capex_lines=next.capex_lines.filter((line:D)=>!line.boq_generated);
  return next;
}
export const distributionCostIncluded=(p:D)=>p.settings.system!=='Off-grid'||!p.configuration||p.configuration.distribution===true;
export function preliminaryRequired(p:D,key:string,resolved=false):boolean {
 if(!resolved){
  const variants=[p];
  for(const scenario of p.scenarios||[]){
   if(!scenario.enabled||!scenario.changes?.length)continue;
   const q={...p,settings:{...p.settings},components:structuredClone(p.components),bau_components:structuredClone(p.bau_components)};
   for(const change of scenario.changes){const parts=String(change.target).split('.');if(parts[0]==='settings'&&parts.length===2)q.settings[parts[1]]=change.value;else if(['components','bau_components'].includes(parts[0])&&parts.length===3)(q as D)[parts[0]][parts[1]][parts[2]]=change.value;}
   variants.push(q);
  }
  return variants.some(q=>preliminaryRequired(q,key,true));
 }
 if(!preliminary(p))return false;
 const field=options.fields.find(f=>f.key===key);if(!field)return false;
 if(field.component==='other')return true;
 if(field.component==='grid')return distributionCostIncluded(p);
 return ['components',...(p.settings.use_bau&&p.settings.bau_cost_mode!=='Independent amounts'?['bau_components']:[])].some(scope=>{
  const component=field.component,c=p[scope][component];
  if(p.configuration&&!p.configuration[scope]?.[component==='power'?'battery':component])return false;
  const derived=component==='power'&&capacityPowerMode(p,scope)==='C-rate';
  const source=derived?p[scope].battery:c;
  const name=scope==='components'&&p.settings.study==='Optimize'&&source.optimize?'max':'fixed';
  const raw=source[name]==null?null:Number(source[name])*(derived?Number(capacityCRate(p,scope)):1);
  return (scope==='components'?newCostQuantity(p,component,raw):raw)!==0;
 });
}
export function prepareInvestment(p:D):D {
 p.settings={...investmentDefaults,...p.settings};
 // Keep the retained detailed inputs in project/run files. The Python engine
 // neutralizes only each scenario's calculation copy before validating it.
 return p;
}
export const detailedOnlySetting=(key:string)=>key in options.detail_neutral;
export function inactiveInvestmentTarget(p:D,target:string):boolean {
 if(linkedBoq(p)&&p.boq_link==='full'&&target.startsWith('settings.capex_'))return true;
 const parts=target.split('.');return preliminary(p)?parts[0]==='boq_rates'||parts[0]==='settings'&&detailedOnlySetting(parts[1]):parts[0]==='settings'&&parts[1]?.startsWith('capex_');
}

/** A standalone procurement BoQ is opt-in and never affects sizing CAPEX.
 * Legacy projects with an existing saved draft remain discoverable until
 * the user explicitly deselects the option.
 */
export const boqWorkbookEnabled=(p:D):boolean=>
 linkedBoq(p)||p.boq_requested===true||(p.boq_requested===undefined&&!!p.boq_document);
