import {needsDetailedYears} from './dispatch-policy';
import {preliminary} from './investment';
import type {ReportKind} from './report-download';
type D=Record<string,any>;
export default function ReportMenu({result,entry,busy,boqEnabled=false,onGlobal,onPareto,onAnnual,onDetails,onArchive,onBoq}:{result:D,entry:D,busy:boolean,boqEnabled?:boolean,onGlobal:()=>void,onPareto:()=>void,onAnnual:(kind:ReportKind)=>void,onDetails:()=>void,onArchive:()=>void,onBoq:()=>void}){
 const years=entry.result.annual||[],est=years.filter((y:D)=>y.estimated);
 const front=entry.search?.pareto?.points||[];
 const eligible=front.filter((point:D)=>point.feasible!==false).length;
 const count=front.length+Number(!front.some((point:D)=>['pv','battery','power','diesel','grid'].every(k=>point.sizes[k]===entry.result.sizes[k])));
 const quick=preliminary(entry.inputs||result.project);
 return <>
  {est.length>0&&<p role="status" className="estimated-note"><b>Estimated energy · {est.length===1?'year '+est[0].year:'years '+est[0].year+'–'+est.at(-1).year}</b> · {entry.inputs.settings.pv_loss_allocation==='Year 5 shares'?<>PV output follows a straight line between years 5 and {years.length}. Grid and diesel use their year 5 shares. {est.some((y:D)=>y.allocation_basis===years.length)?'With no grid or diesel supply in year 5, the final year supplies the split.':''} {est.some((y:D)=>y.allocation_limited)?'The split was adjusted to respect physical energy limits.':''}</>:'Linear interpolation between the simulated years.'} Only years 1–5 and {years.length} have interval dispatch. The financial model uses each year’s prices.</p>}
  <details className="excel-menu" open>
   <summary>Excel downloads · {entry.name}</summary>
   <div className="actions">
    <button type="button" disabled={busy} className="primary" onClick={onGlobal}>Global results · FlexZA (.xlsx)</button>
    {eligible>0&&<button type="button" disabled={busy} onClick={onPareto}>Download all Pareto designs (.zip)</button>}
    <button disabled={busy} onClick={()=>onAnnual('combined')}>Combined annual report</button>
    <button disabled={busy} onClick={()=>onAnnual('energy')}>Energy only</button>
    <button disabled={busy} onClick={()=>onAnnual('finance')}>Financial only</button>
    <button disabled={busy} onClick={()=>onAnnual('boq')}>{quick?'CAPEX only':'BoQ only'}</button>
    {boqEnabled&&<button disabled={busy} onClick={onBoq}>BoQ workbook in two currencies</button>}
   </div>
   {eligible>0&&<p><b>All Pareto designs</b> includes the comparison workbook and {eligible} {eligible===1?'folder':'folders'} for this scenario. Each folder contains a dashboard, annual energy, investment and cash flows, plus a separate dispatch workbook for each simulated year. Preparing {eligible*(years.length-est.length)} dispatch files can take several minutes.</p>}
   <p><b>Global results</b> includes the dashboard, comparison charts, available candidates and a year 1 dispatch with {years.length} {years.length===1?'year':'years'} of cash flows for each of the {count} {count===1?'design':'designs'} in this scenario. {count>1&&'Replaying alternatives can take several minutes.'}</p>
   <p><b>Combined annual report</b> links energy, investment and cash flows for the selected design across all {years.length} project years.{boqEnabled&&((entry.inputs||result.project).boq_link?' Linked BoQ rates feed the study. Editing the downloaded Excel file leaves the saved study unchanged.':' The optional separate BoQ can itemise the selected design without changing the optimization CAPEX.')}</p>
   {result.dispatch_window&&<><button disabled={busy} onClick={onArchive}>Selected design and all simulated dispatch years (.zip)</button>
   <p>One dispatch workbook per simulated year for this scenario. This can take several minutes. For just one year, open Energy.</p></>}
   {!needsDetailedYears(result)&&<button disabled={busy} onClick={onDetails}>Detailed Excel with interval formulas · all scenarios</button>}
  </details>
 </>
}
