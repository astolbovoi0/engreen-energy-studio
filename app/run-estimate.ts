import {gridSummary} from './sizing-search.ts';
import {estimatesActive, sizingReferenceYear} from './simulation-pathways.ts';
import {resolveScenarioInputs} from './system-options.ts';

type D=Record<string,any>;
const referenceRows=8760;
const storageKey=(p:D)=>'engreen:seconds-per-8760:v1:'+p.settings.study;
const countByProfile=(p:D)=>{
 const counts=new Map<string,number>();
 for(const row of p.profiles||[]){
  const name=String(row.profile??'Base');
  counts.set(name,1+(counts.get(name)??0));
 }
 return counts;
};
function rowCounts(p:D, counts:Map<string,number>){
 const years=p.years||[], estimate=estimatesActive(p);
 const byYear=years.map((year:D)=>counts.get(String(year.profile??'Base'))||0);
 const screening=byYear[sizingReferenceYear(p)-1];
 const full=byYear.reduce((sum:number,n:number,i:number)=>sum+(estimate&&i>=5&&i<years.length-1?0:n),0);
 return byYear.length&&byYear.every(Boolean)&&screening&&full?{screening,full}:null;
}

/** Forecast work using the configured limits. Budget pruning, overlap and early
 * stopping are deliberately not assumed. BAU is shared between paired solutions. */
export function plannedWork(project:D){
 const counts=countByProfile(project);
 let rows=0,solutions=0,screening=0,horizon=0,baseline=0;
 for(const scenario of project.scenarios||[]){
  if(!scenario.enabled)continue;
  const p=scenario.changes?.length?resolveScenarioInputs(project,scenario):project;
  const s=p.settings, optimize=s.study==='Optimize',copies=optimize&&scenario.budget_mode!=='None'&&scenario.run_without_budget===true?2:1;
  const load=rowCounts(p,counts);
  if(!load)return null;
  solutions+=copies;
  baseline+=s.use_bau?1:0;
  rows+=load.full*(copies+(s.use_bau?1:0));
  if(!optimize)continue;
  const grid=gridSummary(p);
  if(!grid.count)return null;
  const n=Math.min(grid.count,s.search_method==='Complete search'?Infinity:
    s.search_method==='Genetic algorithm'?Math.min(s.ga_max_evaluations,s.population*(s.generations+1)):s.fast_evaluations??100);
  if(!Number.isFinite(n)||n<=0)return null;
  const firstYearOnly=p.years.length>1&&s.optimization_precision!=='Detailed';
  const screen=firstYearOnly?n:0;
  const multi=s.objective==='Multi-objective';
  // Three passes over both adjacent steps on each axis, around each objective
  // extreme and the displayed solution in a multi-objective study.
  const centres=multi?1+(s.pareto_objectives?.length||3):1;
  const neighbours=3*2*grid.axes.filter(a=>a.values>1).length*centres;
  // Include the lowest gross investment as an independent control.
  const shortlist=Math.min((multi?24:8)+1,n);
  const verify=!firstYearOnly?n:s.optimization_precision==='Standard'?Math.min(grid.count,shortlist+neighbours):0;
  screening+=copies*screen;
  horizon+=copies*verify;
  rows+=copies*(load.screening*screen+load.full*verify);
 }
 return solutions&&Number.isFinite(rows)?{rows,solutions,screening,horizon,baseline}:null;
}

/** Calibrate only on completed runs. Only one aggregate number per study type
 * is stored here. Private browsing and storage restrictions cannot block a run. */
export function recordRunTiming(project:D,computed:D,elapsedMs:number){
 if(!Number.isFinite(elapsedMs)||elapsedMs<1000||!computed?.results?.length)return;
 try{
  const counts=countByProfile(project);
  let rows=0;
  for(const entry of computed.results){
   if(entry.manual_override||!entry.inputs)return;
   const load=rowCounts(entry.inputs,counts);
   if(!load)return;
   const info=entry.search||{};
   const screening=info.screening_designs??0,horizon=info.full_horizon_designs??0;
   const reuse=Math.max(0,Number(info.reused_evaluations)||0);
   rows+=Math.max(0,screening-reuse)*load.screening+
    (1+Number(!!entry.bau&&!entry.bau_ref)+Math.max(0,horizon-(info.full_horizon_reused??(screening?0:reuse))))*load.full;
  }
  const pace=elapsedMs*referenceRows/(1000*rows);
  if(rows>=referenceRows&&pace>=.001&&pace<=60)localStorage.setItem(storageKey(project),String(pace));
 }catch{/* Timing is optional. */}
}
export function runEstimate(project:D){
 const work=plannedWork(project);
 if(!work)return null;
 let measured=0;
 try{measured=Number(localStorage.getItem(storageKey(project)));}catch{/* No local history available. */}
 const calibrated=measured>=.001&&measured<=60;
 const lower=calibrated?measured*.7:.1,upper=calibrated?measured*1.5:1;
 const factor=work.rows/referenceRows;
 return {...work,calibrated,pace:calibrated?measured:null,minSeconds:factor*lower,maxSeconds:factor*upper};
}
export function durationRange(minSeconds:number,maxSeconds:number){
 const unit=maxSeconds>=7200?3600:maxSeconds>=120?60:1;
 const digits=maxSeconds/unit<10&&unit>1?1:0;
 const round=(n:number)=>Math.max(10**-digits,Number((n/unit).toFixed(digits)));
 const a=round(minSeconds),b=round(maxSeconds);
 return maxSeconds<1?'< 1 s':(a===b?'≈ '+b:a+'–'+b)+' '+(unit===3600?'h':unit===60?'min':'s');
}
