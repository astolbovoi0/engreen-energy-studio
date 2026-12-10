'use client';
import {useId,useState} from 'react';
import {energyFlowSummary} from './energy-flow';
import {finiteNumber} from './financial-comparison';
import './energy-flow.css';
type D=Record<string,any>;
const fmt=(value:number|null,digits=1)=>value===null?'Not available':value.toLocaleString('en-GB',{maximumFractionDigits:digits});
const energy=(value:number|null)=>value===null?'Not available':`${fmt(value)} kWh`;

export default function EnergyFlowOverview({entry,onEnergy,stale=false}:{entry:D;onEnergy?:()=>void;stale?:boolean}){
  const [selectedYear,setSelectedYear]=useState<number|null>(null),yearId=useId();
  const flow=energyFlowSummary(entry,selectedYear);
  const years=Array.from(new Set<number>((entry.result?.annual||[]).map((row:D)=>finiteNumber(row.year)).filter((year:number|null)=>year!==null)));
  if(!flow)return <section className="card energy-flow"><h3>How demand is supplied</h3><p>This saved result has no annual energy totals. Recalculate to populate this view.</p>{onEnergy&&<button type="button" onClick={onEnergy}>Energy details</button>}</section>;
  const estimates=new Set<number>(entry.result.annual.filter((row:D)=>row.estimated).map((row:D)=>Number(row.year)));
  const estimated=flow.year!==null&&estimates.has(flow.year);
  const sourcesAvailable=flow.sources.every(source=>source.value!==null)&&flow.busBalanced!==false;
  return <section className="card energy-flow" aria-labelledby="energy-flow-heading">
    <div className="energy-flow-heading"><div><h3 id="energy-flow-heading">How demand is supplied</h3><p>{flow.year===null?'Saved annual results':`Year ${flow.year}`}{flow.profile?` · ${flow.profile}`:''} · kWh{stale?' · Previous inputs':''}</p></div><div className="energy-flow-controls">{years.length>1&&<label htmlFor={yearId}>Economic year<select id={yearId} value={flow.year??''} onChange={event=>setSelectedYear(Number(event.target.value))}>{years.map(year=><option key={year} value={year}>Year {year}{estimates.has(year)?' · estimated':''}</option>)}</select></label>}{onEnergy&&<button type="button" onClick={onEnergy}>Explore energy details</button>}</div></div>
    {estimated&&<p className="energy-flow-period" role="status">Estimated energy for year {flow.year}. Annual totals are interpolated between years 5 and {years.at(-1)}. This year has no interval dispatch.</p>}
    {!estimated&&flow.factor!==null&&flow.factor!==1&&<p className="energy-flow-period">Annualized totals from {flow.sampleHours===null?'the simulated sample':`${fmt(flow.sampleHours,2)} simulated hours`} · factor {fmt(flow.factor,6)}.</p>}
    {flow.inconsistent&&<p className="warning" role="status">Some saved energy totals do not reconcile. Review the energy details before using this breakdown.</p>}
    <div className="energy-flow-panels">
      <div className="energy-flow-panel"><h4>Demand delivered to users</h4><div className="energy-flow-total"><strong>{energy(flow.demand)}</strong><span>Total demand</span></div>
        {flow.servedPercent!==null?<div className="energy-flow-bar" role="img" aria-label={`${fmt(flow.servedPercent,2)} percent served; ${fmt(flow.unservedPercent,2)} percent unserved`}><span className="energy-flow-served" style={{width:`${flow.servedPercent}%`}}/><span className="energy-flow-unserved" style={{width:`${flow.unservedPercent}%`}}/></div>:<p className="energy-flow-missing">{flow.demand===0&&flow.demandBalanced?'No demand in this year.':'Complete demand totals are needed to display coverage.'}</p>}
        <dl className="energy-flow-legend"><div><dt><i className="energy-flow-served"/>Served</dt><dd>{energy(flow.served)}{flow.servedPercent!==null&&<span>{fmt(flow.servedPercent,2)}%</span>}</dd></div><div><dt><i className="energy-flow-unserved"/>Unserved</dt><dd>{energy(flow.unserved)}{flow.unservedPercent!==null&&<span>{fmt(flow.unservedPercent,2)}%</span>}</dd></div></dl>
      </div>
      <div className="energy-flow-panel"><h4>Supply to the load at the bus</h4><div className="energy-flow-total"><strong>{energy(flow.busSupply)}</strong><span>Before distribution losses</span></div>
        {sourcesAvailable&&flow.busSupply!==null&&flow.busSupply>0?<div className="energy-flow-bar" role="img" aria-label={flow.sources.map(source=>`${source.label}: ${energy(source.value)}`).join('; ')}>{flow.sources.map(source=><span className={`energy-flow-${source.key}`} key={source.key} style={{width:`${100*source.value!/flow.busSupply!}%`}}/>)}</div>:<p className="energy-flow-missing">{flow.busSupply===0&&sourcesAvailable?'No supply to the load in this year.':'The complete source breakdown is unavailable.'}</p>}
        <dl className="energy-flow-legend">{flow.sources.map(source=><div key={source.key}><dt><i className={`energy-flow-${source.key}`}/>{source.label}</dt><dd>{energy(source.value)}</dd></div>)}</dl>
        <p className="energy-flow-note">Distribution losses: <b>{energy(flow.distributionLosses)}</b>. Delivered to users: <b>{energy(flow.served)}</b>.</p>
      </div>
    </div>
    <div className="energy-flow-secondary"><div><h4>Battery activity</h4><p>Charging and discharge are separate transfers through storage.</p><dl><div><dt>PV charging</dt><dd>{energy(flow.pvCharge)}</dd></div><div><dt>Diesel charging</dt><dd>{energy(flow.dieselCharge)}</dd></div><div><dt>Total charging</dt><dd>{energy(flow.charge)}</dd></div><div><dt>Battery discharge to the bus</dt><dd>{energy(flow.discharge)}</dd></div></dl></div><div><h4>Other energy flows</h4><dl><div><dt>PV production</dt><dd>{energy(flow.pv)}</dd></div><div><dt>Exported energy</dt><dd>{energy(flow.exported)}</dd></div><div><dt>Unused PV</dt><dd>{energy(flow.curtailed)}</dd></div><div><dt>Battery conversion losses</dt><dd>{energy(flow.batteryLosses)}</dd></div></dl></div></div>
    <details className="energy-flow-method"><summary>How to read this energy balance</summary><p>PV directly to load equals PV production minus PV charging, exports and unused PV. Diesel directly to load excludes battery charging. Battery discharge appears once in the supply breakdown; its original charging source is shown separately.</p><p>Supply at the bus equals delivered energy plus distribution losses. Battery conversion losses equal charging minus discharge minus the change in stored energy. The saved annualization factor is applied to the change in physical SOC, because the other annual energy totals already include that factor.</p>{!estimated&&flow.factor!==null&&<p>Annualization factor: <b>{fmt(flow.factor,6)}</b>{flow.sampleHours!==null?` · Simulated sample: ${fmt(flow.sampleHours,2)} hours`:''}. The displayed energies are the saved annual totals.</p>}</details>
  </section>;
}
