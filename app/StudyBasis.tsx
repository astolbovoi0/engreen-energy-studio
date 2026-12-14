import InfoPopover from './InfoPopover';
import {annualDemandPath,sizingReferenceYear,estimatesActive} from './simulation-pathways';
import './study-basis.css';
type D=Record<string,any>;

export function SizingBasis({project,entry}:{project:D,entry?:D}){
 const info=entry?.search,s=project.settings;
 if(entry&&!info?.sizing_year||!entry&&s.study!=='Optimize')return null;
 const year=info?.sizing_year||sizingReferenceYear(project);
 if(!year||s.life<=1)return null;
 return <section className="card sizing-basis">
  <div className="heading-with-info"><h3>Size on year {year} · simulate {s.life} years</h3>
   <InfoPopover title="How capacity selection works">
    <p>Each candidate runs only the dispatch of year {year}. The reference system uses the same load and calendar. During the search the model repeats that year's operating flows, prices and discount rate for the project life, with a single initial investment and scheduled replacements and residual values.</p>
    <p>One-time connection fees are handled in the final study. Search scores rank designs. The final cash flows reflect each year’s actual assumptions, so the ranking scores can differ from the reported returns.</p>
   </InfoPopover>
  </div>
  <p>{info?.sizing_profile?'Sizing profile · '+info.sizing_profile+'. ':''}{annualDemandPath(project)==='repeated'?'The same annual load profile is reused. ':''}Capacity selection uses year {year} only. The selected equipment is installed from the start. {estimatesActive(project)?'Energy is estimated in the intermediate years; cash flows still cover every year.':'Each economic year is simulated with the selected capacities, annual assumptions and any PV degradation.'}</p>
  {info?.sizing_feasible===false&&<p role="alert">No design meeting all sizing-year constraints was found in this search. These capacities are shown for diagnosis.</p>}
  {info?.sizing_feasible&&entry?.result?.feasible===false&&<p role="alert">This design meets the sizing-year targets but fails a check over the full project. See Energy and Warnings before using these sizes.</p>}
 </section>
}
