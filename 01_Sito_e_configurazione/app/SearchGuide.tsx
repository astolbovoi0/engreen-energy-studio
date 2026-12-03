'use client';
import {gridSummary} from './sizing-search';
import InfoPopover from './InfoPopover';
type D=Record<string,any>;
export const gaPresets=[
 {name:'Quick exploration',population:12,generations:6,elite:2,tournament:3,mutation:.25,ga_max_evaluations:60,ga_stall_generations:3},
 {name:'Balanced search',population:24,generations:15,elite:2,tournament:3,mutation:.3,ga_max_evaluations:250,ga_stall_generations:5},
 {name:'Thorough search',population:50,generations:40,elite:2,tournament:3,mutation:.4,ga_max_evaluations:1000,ga_stall_generations:8}
];
export default function SearchGuide({project,change}:{project:D;change:(p:D)=>void}){
 const s=project.settings,genetic=s.search_method==='Genetic algorithm',grid=gridSummary(project),solutions=project.scenarios.filter((c:D)=>c.enabled).reduce((n:number,c:D)=>n+(c.budget_mode==='None'?1:2),0);
 const ceiling=genetic?Math.min(s.ga_max_evaluations,s.population*(s.generations+1),grid.count??Infinity):s.search_method==='Fast search'?s.fast_evaluations:grid.count;
 const work=Number.isFinite(ceiling)?ceiling*solutions:null;
 return <section className="card"><div className="heading-with-info"><h2>Choose how much to explore</h2><InfoPopover title="Choosing a genetic search"><p>Start with Quick exploration to check inputs and approximate sizes. Use Balanced or Thorough after the assumptions are consistent. Applying a preset changes only the search method and the values printed on its button; your capacities, prices, budgets, service targets, calendar and random seed remain unchanged.</p><p>A GA evolves a population through tournament selection, crossover and per-component mutation. Elites preserve the best candidates. Repeated designs reuse their simulated results. A higher mutation probability explores more variations; it does not reduce the work limit or guarantee a better result.</p><p>Population controls designs per generation. Generations controls opportunities to evolve them. The simulation cap is a hard limit for each solution. Stopping without improvement can end sooner. Each candidate still simulates every economic year and interval, so 60 evaluations on 20 hourly years represent up to 10.5 million interval calculations per solution.</p><p>The result is the best sampled design, not a proof of a global optimum. Compare several seeds or increase depth for a consequential final choice. Complete search checks every allowed discrete combination and can take much longer.</p></InfoPopover></div>
 {s.objective==='Multi-objective'&&<p className="notice"><b>Multi-objective search uses NSGA-II.</b> Parents and offspring are selected by Pareto rank and crowding distance. A fixed elite count is not used. The result is a set of trade-offs among the evaluated feasible designs; Complete search is required to establish the exact frontier on the selected size grid.</p>}
 <p>Start with <b>Quick exploration</b>. Increase the search depth when you are satisfied with the inputs and want to check whether the design improves.</p>
 <div className="actions">{gaPresets.map(preset=><button key={preset.name} onClick={()=>{const {name,...settings}=preset;change({...project,settings:{...s,...settings,search_method:'Genetic algorithm'}});}}>{preset.name}<small style={{display:'block'}}>{preset.population} designs × {preset.generations} generations · cap {preset.ga_max_evaluations} per solution · mutation {preset.mutation*100}%</small></button>)}</div>
 <p><b>{solutions} optimization {solutions===1?'solution':'solutions'}</b>{work!==null?` · up to ${work.toLocaleString('en-GB')} candidate simulations in total`:''}. Each candidate covers {s.life} economic years. Baseline and final result simulations are additional. Saved inputs are retained if you cancel.</p>
 {genetic&&<p>Stop after {s.ga_max_evaluations} simulated designs per solution, {s.generations} generations{s.ga_stall_generations>0?`, or ${s.ga_stall_generations} generations without improvement`:''}, whichever comes first. Cached designs do not consume additional simulations.</p>}
 {grid.axes.some(a=>a.values>10000)&&<p className="warning">The physical size ranges are very wide. Enter realistic technical maxima and commercially useful size steps. A monetary budget belongs in the budget fields; it should not be used as a capacity maximum.</p>}
 </section>;
}
