import {capacityPowerMode,capacityCRate} from './bau-configuration.ts';
import defaults from '../public/existing_options.json' with {type:'json'};
type D=Record<string,any>;
export const existingDefaults:D=defaults;
export const EXISTING_REVISION='2026-11-30-existing-pv-ga';
export const RETENTION_REVISION='2026-11-30-reference-equipment-sizing';
export function keepReference(p:D):boolean {
 return p.settings.use_bau&&(p.settings.retain_bau_sizes??p.settings.retain_bau_pv)===true;
}
export function referenceSizes(p:D):D {
 const z=Object.fromEntries(['pv','battery','power','diesel','grid'].map(key=>[key,(key==='grid'?p.settings.system!=='Off-grid':!p.configuration||p.configuration.bau_components[key==='power'?'battery':key])?Number(p.bau_components[key].fixed||0):0]));
 if(capacityPowerMode(p,'bau_components')==='C-rate')z.power=z.battery*Number(capacityCRate(p,'bau_components')||0);
 return z;
}
export function optimizedAddition(p:D,key:string):boolean {
 return p.settings.study==='Optimize'&&p.components[key].optimize===true&&!(key==='power'&&p.settings.power_mode==='C-rate');
}
export function sizingBreakdown(p:D,values?:D):{total:D;added:D;retained:D} {
 const keys=['pv','battery','power','diesel','grid'],z=values??Object.fromEntries(keys.map(key=>[key,Number(p.components[key].fixed||0)])),ref=keepReference(p)?referenceSizes(p):Object.fromEntries(keys.map(key=>[key,0])),total:D={},added:D={},retained:D={};
 for(const key of keys){
  if(key==='power'&&p.settings.power_mode==='C-rate')continue;
  const included=key==='grid'?p.settings.system!=='Off-grid':!p.configuration||p.configuration.components[key==='power'?'battery':key];
  total[key]=!included?0:keepReference(p)&&optimizedAddition(p,key)?ref[key]+Number(z[key]||0):Number(z[key]||0);
  retained[key]=Math.min(ref[key],total[key]);added[key]=Math.max(0,total[key]-retained[key]);
 }
 if(p.settings.power_mode==='C-rate'){
  total.power=total.battery*Number(p.settings.c_rate||0);
  retained.power=Math.min(ref.power,total.power);added.power=Math.max(0,total.power-retained.power);
 }
 return {total,added,retained};
}
export function newCostQuantity(p:D,key:string,amount:number|null):number|null {
 const derived=key==='power'&&p.settings.power_mode==='C-rate',additional=optimizedAddition(p,derived?'battery':key);
 if(!keepReference(p)||amount===null||additional&&!derived)return amount;
 const modeKey=key==='power'&&capacityPowerMode(p,'bau_components')==='C-rate'?'battery':key;
 if(p.configuration?.bau_components[key==='power'?'battery':key]!==false&&p.bau_components[modeKey].fixed==null)return null;
 const ref=referenceSizes(p);
 return Math.max(0,amount+(derived&&additional?ref.battery*Number(p.settings.c_rate||0):0)-ref[key]);
}
export function retainedPV(p:D):number {
 return sizingBreakdown(p).retained.pv;
}
