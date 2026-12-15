'use client';
import {useState} from 'react';
import {allKpis,annualYears,applicableKpis,essentials,kpiCatalog,kpiValues,selectedKpis} from './financial-kpis';
import './financial-kpis.css';

type D=Record<string,any>;
const groups=[
  ['Investment','Year 0'],
  ['Returns','Project lifetime'],
  ['Annual operations','Each operating year'],
];
const annualKeys=new Set(kpiCatalog.filter(item=>item.group==='Annual operations').map(item=>item.key));

export function FinancialKpis({project,change,disabled,returnTo,open}:{project:D;change:(keys:string[])=>void;disabled:boolean;returnTo?:string;open:(name:string)=>void}){
  const chosen=selectedKpis(project),available=applicableKpis(project,allKpis);
  const selected=available.filter(k=>chosen.includes(k.key));
  const options=available.map(k=>k.key);
  const toggle=(key:string)=>change(allKpis.filter(k=>k===key?!chosen.includes(k):chosen.includes(k)));
  const presets:[string,string[]][]=[['Essentials',essentials],['Cash returns',['net_capex','financial_npv','financial_irr','payback','savings']],['Select all',allKpis],['Clear selection',[]]];
  return <section className="card kpi-selector" aria-label="Financial output preferences">
    <div className="kpi-top">
      <div><h2>Which financial indicators should the report show?</h2>
      <p>Choose your headline figures for Results overview, Business Plan, the executive PDF and financial Excel reports. You can change them after a run without calculating again.</p></div>
      <span className="kpi-count" role="status">{selected.length} of {options.length} selected</span>
    </div>
    <div className="kpi-presets" role="group" aria-label="Financial KPI presets">
      {presets.filter(([label])=>label!=='Cash returns'||options.includes('financial_irr')).map(([label,keys])=>
        <button key={label} type="button" disabled={disabled} onClick={()=>change([...keys])}
          aria-pressed={options.every(k=>keys.includes(k)===chosen.includes(k))}>{label}</button>)}
    </div>
    {groups.map(([group,term])=>{
      const items=available.filter(i=>i.group===group);
      return items.length>0&&<fieldset key={group} className="kpi-section" disabled={disabled}>
        <legend>{group} <small>{term}</small></legend>
        <div className="kpi-options">{items.map(i=><label key={i.key} className="kpi-option">
          <input type="checkbox" checked={chosen.includes(i.key)} onChange={()=>toggle(i.key)}/>
          <span><strong>{i.label}</strong>{i.needs==='bau'&&<small>vs BAU</small>}<span>{i.description}</span></span>
        </label>)}</div>
      </fieldset>;
    })}
    {!options.includes('npv')&&<p className="kpi-help">To compare returns with business as usual (BAU), enable the reference system in Project setup.</p>}
    <div className="kpi-note">
      <p>{!selected.length&&<strong>No headline KPIs selected. </strong>}Your selection applies to all scenarios where the indicator is available. The optimization objective, comparison tables and underlying cash flows stay unchanged.</p>
      {returnTo&&<button type="button" disabled={disabled} onClick={()=>open(returnTo)}>Back to {returnTo==='Dashboard'?'results overview':returnTo==='Review'?'review':returnTo}</button>}
    </div>
  </section>;
}

export function KpiReview({project,onEdit,disabled}:{project:D;onEdit:()=>void;disabled:boolean}){
  const shown=applicableKpis(project,selectedKpis(project));
  return <div className="kpi-note">
    <div><h3>Financial KPIs · {shown.length}</h3>
      <p>{shown.length?shown.map(item=>item.label).join(' · '):'No headline KPIs selected. The detailed statements remain available.'}</p>
    </div>
    <button type="button" disabled={disabled} onClick={onEdit}>Choose financial KPIs</button>
  </div>;
}

export function KpiCards({entry,currency,kpis,onEdit,stale,disabled}:{entry:D;currency:string;kpis:string[];onEdit:()=>void;stale:boolean;disabled:boolean}){
  const [picked,pick]=useState<number|null>(null);
  const years=annualYears(entry);
  const year=picked!==null&&years.includes(picked)?picked:years[0];
  const cards=kpiValues(entry,currency,kpis,year);
  return <section className="card kpi-panel" aria-label="Selected financial indicators">
    <div className="kpi-top">
      <div><h2>Financial KPIs</h2><p>{entry.name} · {currency}{stale?' · Previous calculation':''}</p></div>
      <div className="kpi-controls">
        {years.length>1&&cards.some(item=>annualKeys.has(item.key))&&<label>Annual figures
          <select aria-label="KPI operating year" value={year} onChange={e=>pick(Number(e.currentTarget.value))}>
            {years.map(n=><option key={n} value={n}>Year {n}</option>)}
          </select>
        </label>}
        <button type="button" disabled={disabled} onClick={onEdit}>Edit KPIs</button>
      </div>
    </div>
    {cards.length>0?<dl className="kpi-values">{cards.map(item=><div key={item.key}>
      <dt>{item.label}</dt><dd>{item.value}</dd><dd>{item.detail}</dd>
    </div>)}</dl>:<p>No headline indicators are available for this selection. Use Edit KPIs to choose others.</p>}
  </section>;
}
