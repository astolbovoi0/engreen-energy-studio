'use client';
import {useEffect,useState} from 'react';
import InfoPopover from './InfoPopover';
type D=Record<string,any>;
const fmt=(v:any,n=0)=>Number.isFinite(Number(v))?new Intl.NumberFormat('en-GB',{maximumFractionDigits:n}).format(Number(v)):'—';
const units:D={pv:'kWp',battery:'kWh',power:'kW',diesel:'kW',grid:'kW'},names:D={pv:'PV',battery:'BESS',power:'PCS',diesel:'Diesel',grid:'Grid'};
export default function CalculationProgress({busy,progress,logs,onCancel}:{busy:boolean;progress?:D;logs:string[];onCancel:()=>void}) {
 const [elapsed,Elapsed]=useState(0);
 useEffect(()=>{Elapsed(0);if(!busy)return;const started=Date.now(),timer=setInterval(()=>Elapsed(Math.floor((Date.now()-started)/1000)),1000);return()=>clearInterval(timer);},[busy]);
 if(!busy)return logs.length>0?<details className="calculation-history"><summary>View calculation details</summary><pre>{logs.join('\n')}</pre></details>:null;
 const p=progress||{},best=p.best,complete=p.method==='Complete search',versusBau=p.npv_basis==='Versus BAU',multi=p.objective==='Multi-objective';
 const activity=!multi&&!versusBau&&p.kind==='candidate_result'?`Design ${fmt(p.evaluations)} evaluated; unserved energy and service checks updated.`:p.message||logs.at(-1)||'Preparing data…';
 const verification=p.phase==='Full-horizon verification';
 const total=verification?0:complete?p.combinations:p.evaluation_limit,done=complete?p.scanned:p.evaluations;
 const known=Number.isFinite(total)&&total>0&&Number.isFinite(done);
 return <section className="runlog calculation-progress" aria-label="Calculation progress">
  <div className="calculation-heading"><div><b>Engreen is calculating</b><span>{Math.floor(elapsed/60)}m {elapsed%60}s elapsed</span></div><button type="button" onClick={onCancel}>Cancel calculation</button></div>
  <div className="calculation-context">{p.phase&&<span>Phase: <b>{p.phase}</b></span>}{p.scenario&&<span>Scenario {p.scenario_index??1}/{p.scenarios_total??1}: <b>{p.scenario}</b></span>}{p.solution_index&&<span>Solution {p.solution_index}/{p.solutions_total}: <b>{p.variant_label||'Project'}</b></span>}</div>
  <p className="calculation-activity" role="status" aria-live="polite">{activity}</p>
  {p.search_stage&&<p className="calculation-stage">Search stage: {p.search_stage}</p>}
  {total>0&&<div className="calculation-count"><span>{complete?`${fmt(done??0)} of ${fmt(total)} grid combinations checked`:`${fmt(done??0)} designs evaluated · up to ${fmt(total)} per solution`}</span><InfoPopover title="Live calculation progress"><p>These are live events from the calculation engine. Complete search counts every grid combination checked, including combinations rejected before simulation. Genetic algorithm and Fast search show evaluated designs against their maximum. Each solution has its own counter; the without-budget search restarts that counter. A GA can also stop after generations without improvement.</p><p>The current design is still being tested. The best-so-far result can change. Multi-objective search retains non-dominated trade-offs; the current representative is only a starting point for inspection, not a uniquely optimal design. If it fails a service or reserve target, that is shown explicitly. A year counter refers to the current simulation, not the whole optimization.</p><p>Elapsed time is actual time since this operation started. The pre-run estimate is indicative and does not change this counter. Cancel stops the calculation and retains your project inputs.</p></InfoPopover>{known&&<progress aria-label="Current search progress" max={total} value={Math.min(done,total)}/>}</div>}
  {!verification&&p.generation_total>0&&<p>Genetic generation <b>{p.generation}/{p.generation_total}</b> · {p.stalled_generations??0} without improvement</p>}
  {p.year_total>0&&<p className="calculation-year">Simulating economic year <b>{p.year}/{p.year_total}</b></p>}
  {p.candidate_sizes&&<div className="calculation-design"><b>Testing design {p.candidate_number}</b><div>{Object.keys(units).map(key=><span key={key}>{names[key]} <strong>{fmt(p.candidate_sizes[key],3)}</strong> {units[key]}</span>)}</div>{p.candidate_cost!=null&&<span>Gross investment: {fmt(p.candidate_cost,2)} {p.currency}</span>}</div>}
  {best&&<div className="calculation-best"><b>{multi?'Current representative · no unique best design':'Best found so far'}</b>{multi&&<span>{p.pareto_count??0} non-dominated trade-offs found so far</span>}{versusBau&&<span>NPV versus BAU: <strong>{fmt(best.npv,2)} {p.currency}</strong></span>}{versusBau&&(multi||p.objective==='Max IRR')&&<span>Economic IRR versus BAU: <strong>{best.irr_status==='OK_UNIQUE'&&typeof best.irr==='number'?fmt(best.irr*100,3)+'%':'Not uniquely defined'}</strong></span>}<span>Unserved energy: {fmt(best.unserved,2)} kWh · current evaluation</span><span className={best.feasible?'progress-feasible':'progress-unmet'}>{best.feasible?'Configured service and reserve checks met':'Service or reserve target not met'}</span></div>}
  <details className="calculation-events"><summary>Detailed calculation log</summary>{p.npv_basis==='Absolute'&&<p>The current solution has no BAU comparison. Its NPV in the log is the project cash-flow value.{best&&<> Project cash-flow NPV (no BAU comparison): <b>{fmt(best.npv,2)} {p.currency}</b>.</>}</p>}<pre>{logs.join('\n')||'Preparing data…'}</pre></details>
 </section>;
}
