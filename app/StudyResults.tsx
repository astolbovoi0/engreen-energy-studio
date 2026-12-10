'use client';
import {useState} from 'react';
type D=Record<string,any>;
const fmt=(v:number)=>v==null?'—':v.toLocaleString('en-GB',{maximumFractionDigits:2});
const delta=(v:number)=>(v>0?'+':'')+fmt(v);
export function ServiceSummary({result:r}:{result:D}){
  const s=r.service;
  if(!s)return null;
  const average=s.aggregation==='Average';
  return <section className="card"><h2>{s.scope} load · {s.period.toLowerCase()} service</h2>
    <p><strong>{s.shortfall_h>0?'Service target missed':'Service target met'}</strong> · {average?'Overall average':'Each period'} · Target {fmt(s.minimum)} {s.unit==='Hours'?'hours per period':'% of hours with demand'}.</p>
    {average&&<p>Overall service <b>{s.coverage_pct==null?'No demand':fmt(s.coverage_pct)+'%'}</b> · {fmt(s.served_h)} fully served hours out of {fmt(s.demand_h)} hours with demand. {s.failed>0&&s.shortfall_h<=0?'Individual periods below target are warnings. The overall requirement is met.':''}</p>}
    <p>{s.periods-s.failed} of {s.periods} observed periods met the target. {s.estimated_years>0?s.estimated_years+' years use estimated annual hours and have no period breakdown.':''}</p>
    {s.failed>0&&<details><summary>See {s.failed} periods with a shortfall</summary><div className="tablewrap"><table><thead><tr>{['Year','Period','Demand h','Fully served h','Required h','Shortfall h','Coverage %'].map(x=><th key={x}>{x}</th>)}</tr></thead>
    <tbody>{s.violations.map((v:D,i:number)=><tr key={i}><th>{v.year}</th><td>{v.period}{v.partial?' · partial':''}</td>{['demand_h','served_h','required_h','shortfall_h','coverage_pct'].map(k=><td key={k}>{fmt(v[k])}</td>)}</tr>)}</tbody></table></div></details>}
  </section>
}
export function DemandResults({entry}:{entry:D}){
  const [n,pick]=useState(0),r=entry.result,idx=Math.min(n,r.annual.length-1),a=r.annual[idx],groups=r.financial.years[idx].categories;
  if(!groups?.length)return null;
  const countsOnly=groups[0].share==null||entry.inputs?.demand_plan?.basis==='Users';
  const connected=groups.reduce((n:number,c:D)=>n+Number(c.users||0),0);
  return <section className="card"><h2>Demand categories</h2><label>Operating year <select value={idx} onChange={e=>pick(Number(e.target.value))}>{r.annual.map((row:D,i:number)=><option key={i} value={i}>Year {row.year}{row.estimated?' · estimated energy':''}</option>)}</select></label>
    <p><b>{fmt(connected)} connected users</b> in year {idx+1}.</p>
    {countsOnly?<p>Customer counts describe the connections. The Grand Total supplies the entire load. Category consumption is unavailable without energy allocations.</p>:<p>The interval profile supplies total demand. Each category receives the same annual share of delivered energy as its share of demand. This is an estimate when outages affect user groups differently.</p>}
    <div className="tablewrap"><table><thead><tr>{['Category','Connected',countsOnly?'New connections':'Net additions billed if applicable',...(countsOnly?[]:['Demand share %','Demand kWh','Served kWh'])].map(x=><th key={x}>{x}</th>)}</tr></thead>
    <tbody>{groups.map((c:D)=><tr key={c.name}><th>{c.name}</th><td>{fmt(c.users)}</td><td>{fmt(c.new_users)}</td>{!countsOnly&&<><td>{fmt(c.share)}</td><td>{fmt(a.load*c.share/100)}</td><td>{fmt(c.served)}</td></>}</tr>)}</tbody></table></div>
  </section>
}
export function warningCount(entry:D){
  const r=entry.result;
  const source=(entry.inputs?.sources||[]).filter((x:D)=>x.kind==='Annual demand forecast').at(-1);
  return (r.dispatch_warnings?.length||0)+(r.service?.failed||r.service?.shortfall_h>0?1:0)+(r.discounted_pbp_reversal_year?1:0)+(source?.warnings?.length||0);
}
export function StudyWarnings({entry,currency,busy,onKeep,onApply,sources}:{entry:D,currency:string,busy:boolean,onKeep:(id:string)=>void,onApply:(w:D)=>void,sources:D[]}){
  const [starts,pickStart]=useState<Record<string,number>>({});
  const scheduled=entry.inputs.settings.dispatch_change_year;
  const r=entry.result,checks=r.dispatch_warnings||[],disabled=entry.inputs.settings.compare_dispatch===false;
  const forecast=(sources||[]).filter(x=>x.kind==='Annual demand forecast').at(-1);
  return <><ServiceSummary result={r}/><section className="card"><h2>Warnings</h2>
    {r.discounted_pbp_reversal_year&&<p role="alert">Discounted cash flow turns negative again in year {r.discounted_pbp_reversal_year} after payback. Review replacement costs and the remaining years.</p>}
    {forecast?.warnings?.length>0&&<><h3>Original forecast at import</h3>{forecast?.warnings.map((w:string)=><p key={w}>{w}</p>)}<p>These notes describe the imported file. Check any later edits in Annual assumptions.</p></>}
    <h3>Dispatch review</h3>
    {!checks.length&&<p>{disabled?'The comparison is off. Enable it in Operating rules and rerun to check alternatives.':r.dispatch_warnings==null?'Rerun this saved study to check alternatives.':!r.within_budget?'The selected design exceeds its budget. Review the sizes before comparing strategies.':'No feasible alternative tested improved an annual result. The check compares available changes to supply order, if any.'}</p>}
    {checks.map((w:D,i:number)=>{
      const id=w.key+'|'+w.proposed,kept=entry.warning_decisions?.[id],first=w.years.find((y:D)=>y.year===w.first_year);
      const key=entry.name+'|'+id,life=Number(entry.inputs.settings.life),start=scheduled?1:Math.min(life,starts[key]||1);
      const full=start>5&&entry.inputs.settings.estimate_energy;
      return <article key={id} className="inputgroup"><h3>{w.key==='dispatch_order'?'With grid available':'During outages'} · first improvement in year {w.first_year}</h3>
        <p>Current order <b>{w.current}</b>. Alternative <b>{w.proposed}</b>. It improves {w.better_years.length} of {w.years.length} years. Over the entire horizon, the NPV change is <b>{delta(w.delta_npv)} {currency}</b>.</p>
        <p>In year {first.year}, the alternative changes revenue by {delta(first.delta_revenue)} {currency}, operating expenses by {delta(first.delta_opex)} {currency} and the cost of unmet demand by {delta(first.delta_unserved_cost)} {currency}. Diesel generation changes by {delta(first.delta_diesel_kwh)} kWh, grid purchases by {delta(first.delta_grid_kwh)} kWh and battery discharge by {delta(first.delta_discharge_kwh)} kWh.</p>
        {w.delta_npv<=0&&<p role="alert">Some years improve, but the tested change would not raise NPV across the project.</p>}
        <details><summary>Annual changes from switching order · {currency}</summary><div className="tablewrap"><table><thead><tr>{['Year','Economic flow','Sales & other income','Grid cost','Diesel cost','O&M','Cost of unmet demand','Served kWh','Served hours'].map(v=><th key={v}>{v}</th>)}</tr></thead><tbody>{w.years.map((y:D)=><tr key={y.year}><th>{y.year}{r.annual?.[y.year-1]?.estimated?' · estimate':''}</th>{['cash','revenue','grid_cost','diesel_cost','om','unserved_cost','served_kwh','service_h'].map(k=><td key={k}>{delta(y['delta_'+k])}</td>)}</tr>)}</tbody></table></div></details>
        {scheduled?<p>The comparison changes the initial order only. The scheduled order from year {scheduled} stays in place.</p>:<>
          <label className="dispatch-year">Apply the alternative from
            <select value={start} disabled={busy} onChange={e=>pickStart({...starts,[key]:Number(e.target.value)})}>{Array.from({length:life},(_,j)=><option key={j} value={j+1}>Year {j+1}{!j?' · entire study':''}</option>)}</select>
          </label>
          {start>1&&<p>The figures above compare a switch in year 1. Recalculate to see the effect of switching in year {start}.</p>}
          {full&&<p role="alert">A change after year 5 requires a full simulation of the project and BAU. The recalculated case will turn off interpolation.</p>}
        </>}
        <p>Recalculation saves the current study and creates a fixed-size case. The baseline strategy and outage assumptions stay unchanged.</p>
        <div className="actions"><button disabled={busy||kept} onClick={()=>onKeep(id)}>{kept?'Current order retained':'Keep current order'}</button><button disabled={busy} onClick={()=>onApply({...w,start_year:start})}>{full?'Simulate every year with this order':'Recalculate with this order'}</button></div>
      </article>
    })}
  </section></>
}
