import InfoPopover from './InfoPopover';
import {annualDemandPath,sizingReferenceYear,estimatesActive} from './simulation-pathways';
import './study-basis.css';
type D=Record<string,any>;

export function SizingBasis({project,entry}:{project:D,entry?:D}){
 const info=entry?.search,s=project.settings;
 if(entry&&!info?.sizing_year||!entry&&s.study!=='Optimize')return null;
 const year=info?.sizing_year||sizingReferenceYear(project);
 if(!year||s.life<=1)return null;
 const mode=(entry?info?.optimization_precision:s.optimization_precision)??'Quick';
 const quick=mode==='Quick',standard=mode==='Standard';
 const title=quick?`Size on year ${year} · simulate ${s.life} years`:
  standard?`Screen on year ${year} · verify over ${s.life} years`:`Compare candidates over ${s.life} years`;
 return <section className="card sizing-basis">
  <div className="heading-with-info"><h3>{mode} · {title}</h3>
   <InfoPopover title="How capacity selection works">
    {(quick||standard)&&<p>Screening uses year {year} for the project and baseline. The model projects its operating flows, prices and discount rate over the project life, with a single initial investment, scheduled replacements and residual values.</p>}
    <p>{quick?'The final cash flows include annual assumptions and one-time connection fees, so reported returns can differ from screening scores.':
      standard?'The model compares leading designs and adjacent sizes over the project schedule. A sampled shortlist can miss better designs.':
      'Each candidate uses the project schedule. The search method and its limits determine how many different designs are tested.'}</p>
   </InfoPopover>
  </div>
  {info&&<p>{(quick||standard)&&info.sizing_profile?'Screening profile · '+info.sizing_profile+'. ':''}
   {quick?'Capacity selection uses year '+year+' only. ':<>
    {standard&&<>{info.screening_designs?.toLocaleString('en-GB')} designs screened · </>}
    {info.full_horizon_designs?.toLocaleString('en-GB')} lifetime checks{standard&&<> · {info.neighbour_designs} additional nearby designs</>}.
    {info.complete?' All admissible grid designs checked over the project life.':' Only designs checked over the project life enter the final ranking.'}
   </>}
  </p>}
  {standard&&info?.verification_changed_sizes&&!entry?.manual_override&&<p className="model-assumption"><strong>Lifetime checks changed the suggested sizes.</strong> The results show the selection after verification.</p>}
  {entry?.manual_override&&<p>The search details describe the original optimization. The results use the capacities you selected.</p>}
  <p>{annualDemandPath(project)==='repeated'?'The same annual load profile is reused. ':''}The selected equipment is installed from the start. {estimatesActive(project)?'Energy is estimated in the intermediate years. Cash flows still cover every year.':'Each economic year is simulated with its own annual assumptions and any PV degradation.'}</p>
  {!entry?.manual_override&&info?.sizing_feasible===false&&<p role="alert">No design meeting all {quick?'sizing-year':'project-life'} constraints was found in this search. These capacities are shown for diagnosis.</p>}
  {!entry?.manual_override&&info?.sizing_feasible&&entry?.result?.feasible===false&&<p role="alert">The selected design fails a final project check. See Energy and Warnings before using these sizes.</p>}
 </section>
}
