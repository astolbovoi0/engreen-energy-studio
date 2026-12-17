import defaults from '../public/search_options.json' with {type:'json'};
type D=Record<string,any>;
export const searchDefaults:D=defaults;
export const SEARCH_REVISION='2026-11-30-discrete-budget-search';
export const COMPLETE_LIMIT=100000;
export const searchKeys=['pv','battery','power','diesel','grid'];
export function independentSearchKeys(p:D):string[] {
 return searchKeys.filter(k=>p.settings.study==='Optimize'&&p.components[k].optimize&&(k==='grid'?p.settings.system!=='Off-grid':!p.configuration||p.configuration.components[k==='power'?'battery':k]===true)&&k!=='power');
}
export function gridSummary(p:D):{count:number|null;axes:D[]} {
 const axes=independentSearchKeys(p).map(key=>{const c=p.components[key],step=p.settings[key+'_size_step']??defaults[key+'_size_step' as keyof typeof defaults];return {key,min:c.min,max:c.max,step,values:c.min==null||c.max==null||!(step>0)||c.max<c.min?null:Math.max(1,Math.floor((c.max-c.min)/step+1e-10)+1)};});
 return {axes,count:!axes.length||axes.some(a=>a.values===null)?null:axes.reduce((v,a)=>v*a.values!,1)};
}
export function pairedRuns(result?:D):{source:string;within:D;without:D}[] {
 return (result?.results||[]).filter((r:D)=>r.budget_variant==='within').flatMap((within:D)=>{
  const without=result!.results.find((r:D)=>r.budget_variant==='without'&&r.source_scenario===within.source_scenario);
  return without?[{source:within.source_scenario,within,without}]:[];
 });
}
export function checks(entry:D):string {
 const r=entry.result,v=r.constraint_violations||{};
 const messages=[entry.search?.error,v.autonomy_shortfall_h>0?'Minimum autonomy unmet':null,entry.search?.objective_status==='NO_FEASIBLE_UNIQUE_IRR'?'No feasible design with a unique IRR':null,r.within_budget===false?'Over budget':null,
 (r.reserve_shortfall_kWh>1e-6||v.reserve_capacity_shortfall_kWh>1e-6||v.initial_soc_capacity_shortfall_kWh>1e-6)?'Insufficient reserve capacity':null,
 v.battery_power_shortfall_kW>1e-6?'Insufficient critical-load power':null,v.selected_reserve_shortfall_kWh>1e-6?'Insufficient startup reserve':null,
 v.reserve_at_blackout_start_shortfall_kWh>1e-6?'Reserve unavailable at blackout onset':null,
 !r.feasible&&(r.continuity_violation??r.violation)>1e-6?'Service targets unmet':null].filter(Boolean);
 return messages.join(' · ')||(r.feasible===false?'Design constraints unmet':'Targets met');
}

export const precisionLevels=['Quick','Standard','Detailed'] as const;
export type Precision=typeof precisionLevels[number];

/** The comparison without a budget can explore the entire technical grid.
 * A grid that already fits the cap has no room for more distinct candidates. */
export function geneticLimit(project:D, count=gridSummary(project).count) {
 const s=project.settings, cap=s.ga_max_evaluations, population=s.population;
 if(s.study!=='Optimize'||s.search_method!=='Genetic algorithm'||!Number.isInteger(cap)||cap<4||
    !Number.isInteger(population)||population<4||cap>population||count!==null&&count<=cap)return null;
 const recommended=Math.min(count??Infinity,2*population);
 const minPopulation=Math.max(4,s.tournament??0,s.objective==='Multi-objective'?0:(s.elite??0)+1);
 const remedy=cap>minPopulation?` or reduce the population below ${cap}`:'';
 return {recommended,blocked:count!==null,
  message:`The initial population has ${population} designs and the cap is ${cap}. Raise the cap to ${recommended}${remedy} to allow new designs or cover the full grid.`};
}
