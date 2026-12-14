import {needsDetailedYears} from './dispatch-policy';
import {preliminary} from './investment';
import type {ReportKind} from './report-download';
type D=Record<string,any>;
export default function ReportMenu({result,entry,busy,boqEnabled=false,onAnnual,onDetails,onArchive,onBoq}:{result:D,entry:D,busy:boolean,boqEnabled?:boolean,onAnnual:(kind:ReportKind)=>void,onDetails:()=>void,onArchive:()=>void,onBoq:()=>void}){
 const years=entry.result.annual||[],est=years.filter((y:D)=>y.estimated);
 const quick=preliminary(entry.inputs||result.project);
 return <>
  {est.length>0&&<p role="status" className="estimated-note"><b>Estimated energy · {est.length===1?'year '+est[0].year:'years '+est[0].year+'–'+est.at(-1).year}</b> · {entry.inputs.settings.pv_loss_allocation==='Year 5 shares'?<>PV output follows a straight line between years 5 and {years.length}. Grid and diesel use their year 5 shares. {est.some((y:D)=>y.allocation_basis===years.length)?'With no grid or diesel supply in year 5, the final year supplies the split.':''} {est.some((y:D)=>y.allocation_limited)?'The split was adjusted to respect physical energy limits.':''}</>:'Linear interpolation between the simulated years.'} Only years 1–5 and {years.length} have interval dispatch. The financial model uses each year’s prices.</p>}
  <details className="excel-menu" open>
   <summary>Excel downloads · {entry.name}</summary>
   <div className="actions">
    <button disabled={busy} className="primary" onClick={()=>onAnnual('combined')}>Excel · Energy + Cash Flow + Validation</button>
    <button disabled={busy} onClick={()=>onAnnual('energy')}>Energy only</button>
    <button disabled={busy} onClick={()=>onAnnual('finance')}>Cash Flow + Excel validation</button>
    <button disabled={busy} onClick={()=>onAnnual('boq')}>{quick?'CAPEX only':'BoQ only'}</button>
    {boqEnabled&&<button disabled={busy} onClick={onBoq}>BoQ workbook in two currencies</button>}
   </div>
   <p>Cash flows show year 0 through year {years.length}, with separate CAPEX, electricity revenue, grid, diesel, O&amp;M, ENS, replacement and BAU lines. <b>CF Validation</b> rebuilds annual cash flows, NPV and PV+BESS LCOE using Excel formulas, comparing them to the model. All numeric values are black, including negatives.{boqEnabled?' The optional separate BoQ can itemise the selected design without changing the optimization CAPEX.':''}</p>
   {result.dispatch_window&&<><button disabled={busy} onClick={onArchive}>Annual report and all simulated dispatch years (.zip)</button>
   <p>One dispatch workbook per simulated year for this scenario. This can take several minutes. For just one year, open Energy.</p></>}
   {!needsDetailedYears(result)&&<button disabled={busy} onClick={onDetails}>Detailed Excel with interval formulas · all scenarios</button>}
  </details>
 </>
}
