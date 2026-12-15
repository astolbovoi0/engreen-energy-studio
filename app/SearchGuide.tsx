'use client';
import {sizingReferenceYear, estimatesActive} from './simulation-pathways';
import {gridSummary, geneticLimit, precisionLevels} from './sizing-search';
import {durationRange,runEstimate} from './run-estimate';
import InfoPopover from './InfoPopover';
import './search-guide.css';

type D=Record<string,any>;
const fmt=(n:number)=>n.toLocaleString('en-GB');
export const gaPresets=[
 {name:'Quick exploration',population:12,generations:6,elite:2,tournament:3,mutation:.25,ga_max_evaluations:60,ga_stall_generations:3},
 {name:'Balanced search',population:24,generations:15,elite:2,tournament:3,mutation:.3,ga_max_evaluations:250,ga_stall_generations:5},
 {name:'Thorough search',population:50,generations:40,elite:2,tournament:3,mutation:.4,ga_max_evaluations:1000,ga_stall_generations:8}
];

export function RunEstimate({project}:{project:D}){
 const s=project.settings, optimize=s.study==='Optimize',eta=runEstimate(project);
 const invalid=optimize&&geneticLimit(project)?.blocked;
 return <section className="card runtime-estimate" aria-label="Estimated calculation time">
  <div className="heading-with-info"><h3>Estimated calculation time</h3>
   <InfoPopover title="How the estimate works">
    <p>We count dispatch intervals for enabled scenarios, each baseline, both budget solutions when requested and the final runs. The estimate assumes the search fills its allocation and includes the planned lifetime checks. Budget screening, repeated designs and early stopping can reduce the work.</p>
    <p>{eta?.calibrated?`The last completed study of this type on this browser averaged ${eta.pace!.toPrecision(2)} seconds per 8,760 intervals. The range uses 70% to 150% of that rate.`:'Before a local timing is available, this planning range assumes 0.1 to 1 second per 8,760 dispatch intervals. It is an illustration, not a device benchmark.'}</p>
    <p>First-time engine loading, extra dispatch comparisons and Pareto processing can add time. Device speed and background tabs also affect runtime.</p>
   </InfoPopover>
  </div>
  {optimize&&<p>{s.optimization_precision??'Quick'} precision · {s.search_method??'Fast search'}</p>}
  {invalid?<p role="status">Adjust the genetic search cap or population before running.</p>:!eta?<p>Choose an enabled scenario and supply your load profile{optimize?' and component size ranges':''} for a time estimate.</p>:<>
   <p><strong>{durationRange(eta.minSeconds,eta.maxSeconds)}</strong> {eta.calibrated?'Based on your last run in this browser':'Illustrative estimate before your first timed run'}</p>
   <p>{fmt(eta.solutions)} {eta.solutions===1?'solution':'solutions'}{eta.baseline>0&&` · ${fmt(eta.baseline)} BAU ${eta.baseline===1?'run':'runs'}`}{eta.screening>0&&` · ${fmt(eta.screening)} planned screening checks`}{eta.horizon>0&&` · ${fmt(eta.horizon)} planned lifetime checks`}.</p>
   {eta.maxSeconds>=1800&&<p className="warning">This calculation could take a while. {optimize?'Consider wider size steps or a smaller sample for an initial check. ':''}Keep this tab open while it runs.</p>}
  </>}
 </section>;
}

export default function SearchGuide({project,change,busy=false}:{project:D;change:(p:D)=>void;busy?:boolean}){
 const s=project.settings,genetic=s.search_method==='Genetic algorithm',grid=gridSummary(project);
 const precision=s.optimization_precision??'Quick',multi=s.objective==='Multi-objective';
 const year=sizingReferenceYear(project),limit=geneticLimit(project,grid.count);
 const update=(patch:D)=>{if(!busy)change({...project,settings:{...s,...patch,inputs_reviewed:false}});};
 const modeText={
  Quick:`Rank designs using year ${year}. Run the selected design over the project life.`,
  Standard:`Screen on year ${year}. Check leading designs and nearby sizes over the project life.`,
  Detailed:'Use the project schedule for every candidate the search evaluates.'
 };
 return <>
 <section className="card search-precision" id="input-settings-optimization_precision" tabIndex={-1}>
  <h2>Optimization precision</h2>
  {s.life===1?<p>The project lasts one year. Every search compares candidates on that complete year.</p>:<>
   <p>Choose which years determine the ranking. The cost method and project lifetime stay the same.</p>
   <div className="studychoices" role="group" aria-label="Optimization precision">
    {precisionLevels.map(mode=><button type="button" disabled={busy} key={mode} aria-pressed={precision===mode} onClick={()=>update({optimization_precision:mode})}>
     <b>{mode}</b><span>{modeText[mode]}</span>
    </button>)}
   </div>
   {s.optimization_precision===undefined&&<p>This project retains its original Quick ranking. Choose Standard or Detailed to compare lifetime performance during optimization.</p>}
   {precision==='Quick'&&<p>Each candidate simulates dispatch for year {year} only. The model repeats that year's operating flows and prices over {s.life} years for ranking. The final result can differ from this projection.</p>}
   {precision==='Standard'&&<p>The first pass simulates dispatch for year {year} only. The model then checks {multi?'up to 24 designs, including objective extremes':'up to eight leading designs'}, adds the lowest initial investment from screening and explores adjacent sizes for up to three rounds. Only designs checked on the {s.life}-year schedule enter the final ranking.</p>}
   {precision==='Detailed'&&<p>Each candidate uses all {s.life} economic years. For an exhaustive comparison on the chosen size grid, use Complete search.</p>}
   {estimatesActive(project)&&<p className="model-assumption">Your schedule estimates energy for {s.life===7?'year 6':'years 6–'+(s.life-1)}. Every lifetime check uses that same assumption. Select annual simulation in Operating rules to dispatch every year.</p>}
  </>}
 </section>
 <section className="card search-presets"><div className="heading-with-info"><h2>Search depth</h2><InfoPopover title="Choosing a genetic search">
  <p>A genetic algorithm evolves a population through selection, crossover and mutation. A larger population explores more designs in each generation. Higher mutation probabilities explore more variations.</p>
  <p>Each preset selects the genetic algorithm and changes population, generations, mutation, selection and stopping limits. It preserves the precision level, capacity ranges, costs, budget and seed.</p>
  <p>Standard adds lifetime checks after screening. Detailed increases the work per candidate. Only Complete search with Detailed precision evaluates every admissible grid combination over a multi-year schedule.</p>
 </InfoPopover></div>
 <p>These presets change how many designs the genetic algorithm explores. Choose one to apply it.</p>
 <div className="studychoices" role="group" aria-label="Genetic search presets">{gaPresets.map(({name,...settings})=><button type="button" disabled={busy} key={name}
  aria-pressed={genetic&&Object.entries(settings).every(([key,v])=>s[key]===v)}
  onClick={()=>update({...settings,search_method:'Genetic algorithm'})}>
  <b>{name}</b><span>{settings.population} designs × {settings.generations} generations</span>
  <small>Cap {fmt(settings.ga_max_evaluations)} per solution · mutation {settings.mutation*100}%</small>
 </button>)}</div>
 {multi&&genetic&&<p className="notice"><b>Multi-objective search uses NSGA-II.</b> Parents and offspring are selected by Pareto rank and crowding distance. The resulting trade-offs cover the designs evaluated.</p>}
 {s.search_method==='Complete search'&&<p>Complete search checks every allowed combination on the size grid.{s.life>1&&precision==='Standard'?' Only the shortlisted designs and their neighbours receive lifetime checks.':''}</p>}
 {genetic&&<p>The initial search stops after {fmt(Number(s.ga_max_evaluations))} simulations per solution, {s.generations} generations{s.ga_stall_generations>0?`, or ${s.ga_stall_generations} generations without improvement`:''}, whichever comes first.{precision==='Standard'&&s.life>1?' Lifetime verification runs separately.':''}</p>}
 {limit&&<div className="warning" role="status"><strong>The search may stop before the first generation.</strong> {limit.message}
  <div className="actions"><button type="button" disabled={busy} onClick={()=>update({ga_max_evaluations:limit.recommended})}>Set cap to {fmt(limit.recommended)} designs</button></div>
 </div>}
 {grid.axes.some(a=>a.values>10000)&&<p className="warning">The physical size ranges are very wide. Enter realistic technical maxima and commercially useful size steps. A monetary budget belongs in the budget fields.</p>}
 </section>
 <RunEstimate project={project}/>
 </>;
}
