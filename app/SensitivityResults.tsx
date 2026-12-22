'use client';
import {useState} from 'react';
import {reportingResult} from './currency-inputs';
import {checks} from './sizing-search';
import {changedInputs,otherScenarios,sensitivityComparison,solutionLabel,type ComparisonMetric} from './sensitivity-results';

type D=Record<string,any>;
const number=(n:number,digits=2)=>n.toLocaleString('en-GB',{maximumFractionDigits:digits});
const visible=(n:number,digits=2)=>Math.abs(n)>=.5*10**(-digits);
const signed=(n:number,digits=2)=>visible(n,digits)?(n>0?'+':'−')+number(Math.abs(n),digits):'0';
const join=(labels:string[])=>labels.length<2?labels.join(''):labels.slice(0,-1).join(', ')+' and '+labels.at(-1);

function describe(row:ComparisonMetric){
  const n=row.delta!;
  const subject=row.label+(row.key==='grid'?' are ':' is ');
  if(!visible(n,row.digits))return subject+'unchanged.';
  const unit=row.unit==='%'?'percentage points':row.unit;
  return subject+number(Math.abs(n),row.digits)+' '+unit+(n>0?' higher.':' lower.');
}

function change(row:ComparisonMetric){
  if(row.delta===null)return '—';
  const unit=row.unit==='%'?'pp':row.unit;
  return signed(row.delta,row.digits)+' '+unit;
}

export default function SensitivityResults({result,stale,kpis,variables}:{
  result?:D;stale:boolean;kpis:string[];variables:D[]
}){
  const [reference,setReference]=useState('');
  const [scenario,setScenario]=useState('');
  const [expanded,setExpanded]=useState(false);
  const study=reportingResult(result);
  const entries:D[]=study?.results||[];
  if(entries.length<2)return null;
  const a=entries.find(e=>e.name===reference)||entries[0];
  const options=otherScenarios(entries,a);
  const b=options.find(e=>e.name===scenario)||options[0];
  if(!b)return null;
  if(stale)return <section className="card"><h2>Sensitivity results</h2><p>Recalculate to compare the latest inputs.</p></section>;
  const currency=study!.project.settings.base_currency;
  const comparison=sensitivityComparison(a,b,currency,kpis);
  const select=(label:string,list:D[],selected:D,choose:(name:string)=>void)=>
    <label className="field"><span>{label}</span>
      <select value={selected.name} onChange={event=>choose(event.target.value)}>
        {list.map(e=><option key={e.name} value={e.name}>{solutionLabel(e)}</option>)}
      </select>
    </label>;
  const selectors=<div className="sr-select">
    {select('Reference scenario',entries,a,value=>{setReference(value);setScenario('');})}
    <button type="button" onClick={()=>{setReference(b.name);setScenario(a.name);}} aria-label="Swap compared scenarios">Swap</button>
    {select('Comparison scenario',options,b,setScenario)}
  </div>;
  if(!comparison)return <section className="card"><h2>Sensitivity results</h2>{selectors}
    <p>Choose two scenarios with the same model years and reporting currency.</p></section>;
  const {rows,drivers,changed,years,estimated}=comparison;
  const inputs=changedInputs(a,b,variables);
  const metric=(key:string)=>rows.find(r=>r.key===key&&r.delta!==null);
  const benefit=metric('npv')||metric('financial_npv');
  const investment=metric('capex')||metric('net_capex');
  const technical=['served','grid','diesel','used','unserved','demand','generation'].map(metric)
    .filter((r):r is ComparisonMetric=>!!r&&visible(r.delta!,r.digits)).slice(0,2);
  if(!technical.length&&metric('served'))technical.push(metric('served')!);
  const focus=rows.filter(r=>[benefit,investment,...technical,metric('served'),metric('used')].includes(r));
  const shown=expanded||!focus.length?rows:focus;
  const problems=[a,b].filter(e=>checks(e)!=='Targets met');
  return <section className="card sensitivity-results">
    <h2>Sensitivity results</h2>
    {selectors}
    <div aria-live="polite">
      <div className="sr-finding">
        <h3>{b.name} compared with {a.name} · {years} {years===1?'year':'years'}</h3>
        <p>{[benefit,investment,...technical].filter((r):r is ComparisonMetric=>!!r).map(describe).join(' ')}</p>
        {!!drivers?.length&&<p><b>Largest contributions to the NPV change</b> · {drivers.slice(0,2).map(d=>d.label+' '+signed(d.delta)+' '+currency).join(' · ')}</p>}
      </div>
      {inputs.length>0&&<p><b>Changed inputs</b> · {inputs.join(' · ')}</p>}
      {changed.length>0?<p className="warning">Installed capacities differ for {join(changed)}. The comparison includes the effect of sizing changes.</p>:
        a.result.sizes&&b.result.sizes&&<p>Both designs have the same installed capacities.</p>}
      {problems.map(e=><p className="warning" key={e.name}><b>{e.name}</b> · {checks(e)}</p>)}
      {!benefit&&kpis.some(k=>k==='npv'||k==='financial_npv')&&<p>NPV changes require both scenarios to include a complete BAU comparison.</p>}
    </div>
    <div className="tablewrap"><table aria-label="Sensitivity results by scenario">
      <thead><tr><th>Metric</th><th>{solutionLabel(a)}</th><th>{solutionLabel(b)}</th><th>Change</th></tr></thead>
      <tbody>{shown.map(r=><tr key={r.key}>
        <th scope="row">{r.label}<small>{r.unit}</small></th>
        <td>{r.left===null?'—':number(r.left,r.digits)}</td><td>{r.right===null?'—':number(r.right,r.digits)}</td>
        <td><b>{change(r)}</b></td></tr>)}</tbody>
    </table></div>
    <p className="sr-note">Energy totals cover {years} {years===1?'year':'years'}.{estimated&&' Includes estimated years.'} Changes use the comparison minus the reference. Percentage changes are in percentage points (pp).
      {metric('used')&&' PV used or exported is generation less curtailment, divided by generation.'}</p>
    {!!focus.length&&rows.length>focus.length&&<button type="button" aria-expanded={expanded} onClick={()=>setExpanded(!expanded)}>{expanded?'Show key figures':'Show all figures'}</button>}
    {!!drivers?.length&&<details className="sr-breakdown"><summary>What explains the NPV change?</summary>
      <p>Each amount is discounted over the project life and measured against each scenario’s own BAU. The value of unserved energy is an economic benefit or cost, separate from cash savings.</p>
      <dl>{drivers.map(d=><div key={d.label}><dt>{d.label}</dt><dd>{signed(d.delta)} {currency}</dd></div>)}
        <div><dt>Economic NPV change</dt><dd>{change(benefit!)}</dd></div>
      </dl>
    </details>}
  </section>;
}
