'use client';
import {useState} from 'react';
import {executiveReport, printName} from './executive-summary';
import './executive-summary.css';

type Props = {entry:Record<string, any>; currency:string; stale:boolean; kpis?:string[]};
const fmt = (n:number|null,digits=0) => n===null ? '—' : n.toLocaleString('en-GB',{maximumFractionDigits:digits});
const signed = (n:number|null,digits=0) => n===null ? '—' : (n>0?'+':'')+fmt(n,digits);
const rate = (n:number|null) => n===null?'—':fmt(n,2)+'%';
const sourceColours:Record<string,string> = {pv:'#e7952e',battery:'#008478',grid:'#2e537d',diesel:'#76619d'};

function FinancialHighlights({report:x}:{report:ReturnType<typeof executiveReport>}) {
  const {highlights,hasBau} = x;
  if (highlights!==undefined) {
    if (!highlights.length) return null;
    return <dl className="exec-kpis exec-financial" aria-label="Selected financial indicators">
      {highlights.map(({key,label,value,detail})=><div key={key} data-kpi={key}>
        <dt>{label}</dt><dd>{value}</dd>{detail&&<small>{detail}</small>}
      </div>)}
    </dl>;
  }
  // Existing projects keep their original report until the first selection.
  return <>
    <dl className="exec-kpis">
      <div><dt>Gross CAPEX</dt><dd>{fmt(x.capex)}</dd><small>{x.currency} before funding</small></div>
      {hasBau&&<>
        <div><dt>NPV vs BAU</dt><dd>{signed(x.npv)}</dd><small>{x.currency} over the study</small></div>
        <div><dt>Economic IRR</dt><dd>{rate(x.irr.economic.value)}</dd><small>vs BAU</small></div>
        <div><dt>Discounted payback</dt><dd>{x.payback}</dd><small>Cash flows vs BAU</small></div>
      </>}
      {!hasBau&&<div><dt>Net investment</dt><dd>{fmt(x.net)}</dd><small>{x.currency} after funding</small></div>}
      {x.showLcoe&&<div><dt>PV + BESS LCOE</dt><dd>{fmt(x.lcoe,4)}</dd><small>{x.currency}/kWh of useful PV</small></div>}
    </dl>
    {hasBau ? <p className="exec-sub">
      BAU means business as usual. Economic NPV and IRR include the assigned value of unserved energy.
      {x.valuation!==null&&x.valuation!==0&&<> Its NPV contribution is <b>{signed(x.valuation,2)} {x.currency}</b>.</>}
      {x.irr.economic.value===null&&<> {x.irr.economic.explanation}</>}
      {x.irr.financial.value!==null&&<> Cash-only IRR is <b>{rate(x.irr.financial.value)}</b>.</>}
    </p> : <p className="exec-sub">Project figures only. Simulate business as usual (BAU) to compare savings, returns and payback.</p>}
  </>;
}

export default function ExecutiveSummary({entry,currency,stale,kpis}:Props) {
  const [selected,select] = useState<number|null>(null);
  const x = executiveReport(entry,currency,selected,kpis);
  const {flow,year,hasBau,highlights} = x;
  const period = year===null ? 'Annual figures' : 'Year '+year+(x.estimated?' · estimated':'');
  function print() {
    if (stale) return;
    const original = document.title;
    document.title = printName(x.project,x.scenario,year);
    try {window.print();} finally {document.title=original;}
  }
  return <section className="exec-report" aria-label="Executive summary">
    <div className="exec-tools">
      {x.years.length>1&&<label>Operating year
        <select value={year??''} onChange={event=>select(Number(event.target.value))} disabled={stale}>
          {x.years.map(y=><option key={y} value={y}>Year {y}</option>)}
        </select>
      </label>}
      <span>Choose “Save as PDF” in the print dialog to export this A4 brief.</span>
      <button type="button" className="primary" onClick={print} disabled={stale}>Print / Save PDF</button>
    </div>
    <article className={'exec-sheet'+((highlights?.length??0)>8?' exec-dense':'')}>
      <div className="exec-mast">
        <span className="exec-brand"><img src="./engreen-reference.png" alt="Engreen"/></span>
        <span>Energy Studio <b>Executive summary</b></span>
      </div>
      <div className="exec-title">
        <h2>{x.project}</h2>
        <span>{x.scenario}{x.life?' · '+x.life+' economic year'+(x.life===1?'':'s'):''} · {x.currency}</span>
      </div>
      {stale&&<p role="alert" className="exec-alert">Previous results. Complete the calculation with the current inputs before sharing this summary.</p>}
      {x.messages.length>0&&<p role="status" className="exec-alert">{x.messages.join(' ')}</p>}
      <FinancialHighlights report={x}/>
      <div className="exec-basis">
        <h3>Why these sizes</h3>
        <p>{x.basis}{x.budget.referenceOnly?' This scenario removes the investment limit.':x.budget.mode!=='None'?' The budget applies to selected costs before funding.':''}
          {x.budget.outsideInvestment!==null&&x.budget.outsideInvestment>0&&x.budget.countedInvestment!==null&&
            <> {fmt(x.budget.countedInvestment,2)} {x.currency} {x.budget.referenceOnly?'would count against the original budget':'counts against the budget'}. A further {fmt(x.budget.outsideInvestment,2)} {x.currency} remains in project costs.</>}
          {x.estimatedCount>0&&<> The study uses estimated energy for {x.estimatedCount} intermediate {x.estimatedCount===1?'year':'years'}.</>}</p>
      </div>
      <div className="exec-comparison">
        <section>
          <h3>Installed capacity</h3>
          {x.equipment.length>0?<table aria-label="Installed capacity">
            <thead><tr><th>Equipment</th>{hasBau&&<th>BAU</th>}<th>New</th><th>Project</th></tr></thead>
            <tbody>{x.equipment.map(row=><tr key={row.key}>
              <th scope="row">{row.label} <small>{row.unit}</small></th>
              {hasBau&&<td>{fmt(row.bau,2)}</td>}<td>{fmt(row.added,2)}</td><td>{fmt(row.project,2)}</td>
            </tr>)}</tbody>
          </table>:<p>There is no installed capacity to display.</p>}
          <p>Project totals include retained equipment and new installations.</p>
        </section>
        <section>
          <h3>Operating impact <span>{period}</span></h3>
          <table aria-label={'Operating impact · '+period}>
            <thead><tr><th>Indicator</th>{hasBau&&<th>BAU</th>}<th>Project</th>{hasBau&&<th>Savings</th>}</tr></thead>
            <tbody>{x.impact.map(row=><tr key={row.label}>
              <th scope="row">{row.label} <small>{row.unit}</small></th>
              {hasBau&&<td>{fmt(row.bau,row.digits)}</td>}<td>{fmt(row.project,row.digits)}</td>
              {hasBau&&<td>{signed(row.saving,row.digits)}</td>}
            </tr>)}</tbody>
          </table>
          {(hasBau||highlights===undefined)&&<p>
            {hasBau&&'Savings equal BAU (business as usual) minus project. '}
            {highlights===undefined&&'Operating costs include grid purchases, diesel fuel and maintenance.'}
          </p>}
          {x.factors.length>0&&<p>{x.factors.map(f=>f.label+' '+fmt(f.value,6)+' '+f.unit).join(' · ')}.{x.factorZero&&' A zero factor excludes that source.'}{x.factorMissing&&' Enter valid emission factors to compare CO₂.'}</p>}
        </section>
      </div>
      <section className="exec-energy">
        <h3>Energy supplied to the load <span>{period}</span></h3>
        {flow&&<>
          <div className="exec-balance">
            <div><b>{fmt(flow.demand)} kWh</b><span>End-user demand</span></div>
            <div><b>{fmt(flow.served)} kWh</b><span>Delivered to users</span></div>
            <div><b>{rate(flow.servedPercent)}</b><span>Demand met</span></div>
            {flow.distributionLosses!==null&&flow.distributionLosses>0&&<div><b>{fmt(flow.distributionLosses)} kWh</b><span>Distribution losses</span></div>}
          </div>
          {x.mix.length>0&&<>
            <div className="exec-flow" role="img" aria-label={x.mix.map(item=>item.label+' '+rate(item.percent)).join(', ')}>
              {x.mix.map(item=><i key={item.key} style={{width:item.percent+'%',background:sourceColours[item.key]}}/>)}
            </div>
            <div className="exec-legend">
              {x.mix.map(item=><div key={item.key}>
                <span><i style={{background:sourceColours[item.key]}}/>{item.label}</span>
                <b>{fmt(item.value)} kWh · {fmt(item.percent,1)}%</b>
              </div>)}
            </div>
            <p>Shares refer to supply before distribution losses. Battery discharge appears once, separately from direct generation.</p>
          </>}
          {flow.factor!==null&&flow.factor!==1&&<p>Annualized from {fmt(flow.sampleHours,2)} sample hours using a factor of {fmt(flow.factor,6)}.</p>}
        </>}
        {!x.mix.length&&<p>{flow?.busSupply===0?'No energy reached the load in this year.':'A reconciled supply breakdown is unavailable. Check the energy details.'}</p>}
      </section>
      <div className="exec-end"><span>Engreen Energy Studio</span><span>Figures rounded · A dash indicates an unavailable value.</span></div>
    </article>
  </section>;
}
