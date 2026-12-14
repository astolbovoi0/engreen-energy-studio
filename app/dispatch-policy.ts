import {componentSelected,hasProjectReserveComponents} from './system-options.ts';
import {canEstimateYears} from './simulation-pathways.ts';
type D=Record<string,any>;
export const gridOrder=['battery','grid','diesel'];
export const outageOrders=['Battery, then Diesel','Diesel, then Battery'];
export function parseOrder(order:unknown):string[]{
 const parts=String(order??'').replaceAll(' ','').split(',');
 return parts.slice().sort().join(',')==='battery,diesel,grid'?parts:gridOrder;
}
export function activeSources(p:D,grid:boolean){
 const s=p.settings;
 return grid?gridOrder.filter(k=>componentSelected(p,k)&&(k!=='diesel'||s.diesel_mode==='Dispatchable')&&(k!=='battery'||s.use_battery_grid)):
 ['battery','diesel'].filter(k=>componentSelected(p,k)&&(k!=='battery'||s.battery_running_scope!=='Disabled'));
}
export function reorder(order:string[],from:string,to:string){
 const a=order.indexOf(from),b=order.indexOf(to);
 if(a<0||b<0||a===b)return order;
 const next=order.slice();
 next.splice(a,1);
 next.splice(b,0,from);
 return next;
}
// Keep the saved positions of sources that are temporarily unavailable.
export function mergeOrder(full:string[],visible:string[]){
 let i=0;
 return full.map(x=>visible.includes(x)?visible[i++]:x).join(',');
}
export function clearSchedule(s:D){
 const next={...s};
 for(const k of ['dispatch_change_year','later_dispatch_order','later_outage_dispatch_order'])delete next[k];
 return next;
}
export function schedule(s:D,year:number){
 return {...s,dispatch_change_year:year,later_dispatch_order:s.later_dispatch_order||s.dispatch_order,later_outage_dispatch_order:s.later_outage_dispatch_order||s.outage_dispatch_order||outageOrders[0]};
}
export function applyAlternative(settings:D,key:string,order:string,start:number){
 const s={...settings};
 if(s.use_bau){
  s.bau_dispatch_order??=s.dispatch_order;
  s.bau_outage_dispatch_order??=s.outage_dispatch_order;
 }
 if(start===1)return {...s,[key]:order};
 if(s.dispatch_change_year)throw new Error('Edit the scheduled change in Operating rules before setting another change.');
 if(start>5)s.estimate_energy=false;
 return {...schedule(s,start),['later_'+key]:order};
}
export function badStart(s:D){
 return s.dispatch_change_year!=null&&(!Number.isInteger(s.dispatch_change_year)||s.dispatch_change_year<2||s.dispatch_change_year>Number(s.life));
}
export function estimateBlockers(p:D){
 const s=p.settings,issues:string[]=[],years=p.years||[],name=years[4]?.profile;
 if(!canEstimateYears(p))return issues;
 if(s.service_enabled&&s.service_aggregation!=='Average')issues.push('The minimum service target needs a check in every period.');
 if(s.dispatch_change_year>5)issues.push('The scheduled change after year 5 would be smoothed over by interpolation.');
 if(!s.growth_enabled&&years.slice(5).some((y:D)=>y.profile!==name))issues.push('You assigned different profiles after year 5. Annual simulation keeps those profiles.');
 if(s.reserve_design_enforced&&hasProjectReserveComponents(p)&&s.system!=='Off-grid'){
  const outages=s.grid_mode==='Profile'?(p.profiles||[]).some((r:D)=>(r.profile??'Base')===name&&r.grid_available!=null&&r.grid_available!==''&&Number(r.grid_available)===0):
   s.grid_mode==='Random'&&(p.scenarios||[]).some((c:D)=>c.enabled!==false&&Number(c.outage_hours)>0);
  if(outages)issues.push('The reserve guarantee needs the actual battery state at each blackout.');
 }
 return issues;
}
export function needsDetailedYears(run:D){
 return Boolean(run.dispatch_window||run.results?.some((e:D)=>e.result?.annual?.some((a:D)=>a.estimated)));
}
