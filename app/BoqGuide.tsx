'use client';

import {useEffect,useRef,useState} from 'react';
import {fieldId} from './workflow';
import {featureEnabled} from './system-options';
import {keepReference} from './existing-assets';
import {boqGuide,type Bound} from './boq-guide';
import './boq-guide.css';

type D=Record<string,any>;
type Props={
  project:D; items:D[]; change:(project:D)=>void; busy:boolean;
  onOpen:(page:string)=>void; focusPath:string; onPreliminary:()=>void;
};
const money=new Intl.NumberFormat('en-US',{minimumFractionDigits:2,maximumFractionDigits:2});
const units=new Intl.NumberFormat('en-US',{maximumFractionDigits:6});
const amount=(n:number|null)=>n===null?'Pending':money.format(n);
const titles:Record<number,string>={
  21:'PV modules',22:'PV mounting structures',23:'PV inverters',24:'Battery management system',
  25:'Battery cells and accessories',26:'Equipped 40 ft containers',27:'Plant wiring and earthing',
  28:'Diesel generator',30:'Battery power converter (PCS)',34:'Fencing and lighting',35:'Office and sanitation',
  36:'Fire protection, first aid and safety',37:'Remote monitoring and CCTV',55:'Step-up transformers',
  56:'Step-down transformers',64:'Customer wiring and earthing',65:'Prepaid smart meters',
  67:'Pole boxes and connection cables',82:'Field commissioning, documentation and training',
};

export default function BoqGuide({project:p,items,change,busy,onOpen,focusPath,onPreliminary}:Props){
  const [bound,setBound]=useState<Bound>('max');
  const [selected,setSelected]=useState(0);
  const [all,setAll]=useState(false);
  const heading=useRef<HTMLDivElement>(null);
  const preview=boqGuide(p,items,bound);
  const {groups,base,gross,variable,validCurrency,openPrices,budget}=preview;
  const target=groups.findIndex(g=>g.lines.some(l=>'boq_rates.'+l.row===focusPath));
  const step=target>=0?target:Math.min(selected,groups.length);
  // The parent focuses a validation issue on render and immediately clears focusPath.
  useEffect(()=>{if(target>=0)setSelected(target);},[target]);
  const review=step===groups.length;
  const hasExtras=featureEnabled(p,'extra_costs'), network=featureEnabled(p,'distribution');
  const go=(index:number)=>{
    setAll(false);
    setSelected(index);
    heading.current?.focus({preventScroll:true});
    heading.current?.scrollIntoView({block:'start'});
  };
  const update=(scope:'settings'|'boq_rates',key:number|string,value:string)=>{
    change({...p,[scope]:{...p[scope],[key]:value===''?null:Number(value)}});
  };
  const pending=groups.findIndex(g=>g.openPrices||g.openCharges||g.openQuantities||g.missingFx);
  const currency=validCurrency?base:'';
  const cost=(value:number|null)=>validCurrency?amount(value):'—';
  const subtotalLabel=variable?'CAPEX preview':'Gross CAPEX';
  const inclusion=(row:number,label:string)=>{
    if(!budget)return null;
    const scope=budget.editable.get(row);
    return <td data-label="Include in budget" className="boq-inclusion">{scope?
      <label><input type="checkbox" aria-label={'Include in budget · '+label}
        checked={p.boq_budget?.[row]!==false} disabled={busy} onChange={event=>{
          const flags={...p.boq_budget};
          if(event.target.checked)delete flags[row];
          else flags[row]=false;
          const next:D={...p,boq_budget:flags};
          if(!Object.keys(flags).length)delete next.boq_budget;
          change(next);
        }}/>
        {budget.mode!=='Shared'&&<small>{scope}</small>}
      </label>:<small>Outside limits</small>}
    </td>;
  };
  return <section className="card boq-guide" aria-label="Detailed bill of quantities">
    <div className="boq-head">
      <div>
        <h2>Build CAPEX from the bill of quantities</h2>
        <p>Enter each price once. Use 0 when another quote covers the item. A blank price stays pending.</p>
      </div>
      <div className="boq-status" aria-live="polite">
        <span>{gross===null?'Priced so far':subtotalLabel} {currency}</span>
        <strong>{cost(gross??preview.priced)}</strong>
        <span>{openPrices?openPrices+' unit '+(openPrices===1?'price':'prices')+' missing':'All unit prices entered'}</span>
      </div>
    </div>
    {variable&&<div className="boq-bound">
      <label>Preview sizes <select value={bound} onChange={e=>setBound(e.target.value as Bound)}>
        <option value="max">Upper bounds</option><option value="min">Lower bounds</option>
      </select></label>
      <span>Only variable sizes use these limits. The optimizer recalculates CAPEX for each candidate.</span>
    </div>}
    {budget&&<div className="boq-budget">
      {budget.activeMode&&<div className="boq-limits" aria-live="polite">
        {budget.limits.map(({label,counted,maximum,remaining})=><div key={label}>
          <span>{label} budget · {currency}</span>
          <strong>{cost(counted)} of {cost(maximum)}</strong>
          {remaining!==null&&<span className={remaining<0?'boq-over':undefined}>{remaining<0?'Over by ':'Remaining '}{cost(Math.abs(remaining))}</span>}
        </div>)}
        <div><span>Outside budget · {currency}</span><strong>{cost(budget.outside)}</strong><span>Included in gross CAPEX</span></div>
      </div>}
      {budget.hasScenarioLimits&&<p>{budget.activeMode?'The amounts above refer to the base case.':'The base case has no limit.'} Your item selections apply to all scenarios with a budget.</p>}
      <p>Clear <b>Include in budget</b> to leave a cost out of the spending limit. It still counts towards gross CAPEX, taxes and financial results.
        {budget.mode==='Separate'&&' Separate limits cover PV including spare modules, and BESS including the PCS. All other costs fall outside these limits.'}</p>
    </div>}
    {(preview.openQuantities>0||preview.missingFx||preview.openCharges>0)&&<div className="warning" role="status">
      {preview.openQuantities>0&&'Some quantities need a size or infrastructure input. '}
      {preview.missingFx&&'Complete the exchange rates in Prices & funding. '}
      {preview.openCharges>0&&'Complete the percentages in Shipping, taxes & fees. '}
      Pending costs are excluded from the partial sum.
    </div>}
    <div className="boq-nav" ref={heading} tabIndex={-1}>
      <label>Step <select value={all?'all':step} onChange={e=>e.target.value==='all'?setAll(true):go(Number(e.target.value))}>
        {groups.map((g,i)=><option key={g.id} value={i}>{i+1}. {g.name}{g.openPrices?' ('+g.openPrices+' missing)':''}</option>)}
        <option value={groups.length}>{groups.length+1}. Review CAPEX</option>
        <option value="all">All prices and totals</option>
      </select></label>
      {!all&&!review&&<span>{step+1} of {groups.length+1}</span>}
      {!all&&!review&&<button onClick={()=>go(groups.length)}>Review CAPEX</button>}
      <button onClick={()=>setAll(!all)}>{all?'Step by step':'Show all prices'}</button>
    </div>
    {groups.map((group,index)=>{
      if(!all&&step!==index)return null;
      const {id,name,lines,charges,total,running}=group;
      return <div className="boq-block" key={id}>
        {all&&<h3>{index+1}. {name}</h3>}
        {id===29&&keepReference(p)&&<p>Quantities cover additions to retained equipment only.</p>}
        {lines.some(l=>l.quantity===0)&&<p>Zero quantities add no cost here. Another size, the BAU or a scenario may still need the price.</p>}
        <div className="tablewrap"><table aria-label={name+' prices'}>
          <thead><tr><th>Item</th><th>Quantity</th><th>Unit price</th><th>Cost {currency}</th>{budget&&<th className="boq-inclusion">Include in budget</th>}</tr></thead>
          <tbody>{lines.map(line=><tr key={line.row}>
            <td><small>{line.code}</small> {titles[line.row]||line.label}
              {titles[line.row]&&<details><summary>Specification</summary>{line.label} {line.reference}</details>}
            </td>
            <td data-label="Quantity">{line.quantity===null?'Pending':units.format(line.quantity)}<small>{line.unit}</small></td>
            <td data-label="Unit price">{line.linked?<>{line.price===null?'Pending':units.format(line.price)}<small>From {line.linked}</small></>:
              <input type="number" min="0" step="any" inputMode="decimal" aria-label={line.code+' unit price'}
                id={fieldId('boq_rates.'+line.row)} aria-required="true" disabled={!validCurrency||busy}
                value={p.boq_rates[line.row]??''} onChange={e=>update('boq_rates',line.row,e.target.value)}/>}
              <small>{line.currency}</small>
            </td>
            <td data-label={'Cost '+currency}>{cost(line.amount)}</td>
            {inclusion(line.row,line.code+' '+(titles[line.row]||line.label))}
          </tr>)}</tbody>
        </table></div>
        {charges.length>0&&<div className="tablewrap"><table aria-label="Charges on eligible items">
          <thead><tr><th>Charge</th><th>Eligible cost {currency}</th><th>Rate %</th><th>Cost {currency}</th>{budget&&<th className="boq-inclusion">Include in budget</th>}</tr></thead>
          <tbody>{charges.map(c=><tr key={c.row}>
            <td>{c.label}<small>{c.help}</small></td>
            <td data-label={'Eligible '+currency}>{cost(c.basis)}</td>
            <td data-label="Rate %"><input type="number" min="0" step="any" inputMode="decimal" disabled={busy} aria-label={c.label+' percent'} value={p.settings[c.key]??''} onChange={e=>update('settings',c.key,e.target.value)}/></td>
            <td data-label={'Cost '+currency}>{cost(c.amount)}</td>
            {inclusion(c.row,c.label)}
          </tr>)}</tbody>
        </table></div>}
        <div className="boq-subtotals">
          <span>Section subtotal <strong>{cost(total)} {currency}</strong></span>
          <span>Running total <strong>{cost(running)} {currency}</strong></span>
        </div>
      </div>;
    })}
    {(review||all)&&<div className="boq-block">
      <h3>Base case · {subtotalLabel}</h3>
      <p>Each section is counted once, before grants and community contributions. Scenario changes are applied at run time.</p>
      <div className="tablewrap"><table aria-label="CAPEX by section">
        <thead><tr><th>Section</th><th>Subtotal {currency}</th><th>Running total {currency}</th></tr></thead>
        <tbody>{groups.map((g,i)=><tr key={g.id}>
          <td><button onClick={()=>go(i)}>{g.name}</button>{!!g.openPrices&&<small>{g.openPrices} missing</small>}</td>
          <td data-label={'Subtotal '+currency}>{cost(g.total)}</td><td data-label={'Running '+currency}>{cost(g.running)}</td>
        </tr>)}</tbody>
        <tfoot><tr><th colSpan={2}>{subtotalLabel} {currency}</th><th>{cost(gross)}</th></tr></tfoot>
      </table></div>
    </div>}
    <div className="boq-actions">
      {!all&&step>0&&<button onClick={()=>go(step-1)}>← Previous section</button>}
      {!all&&!review&&<button className="primary" onClick={()=>go(step+1)}>
        {step+1===groups.length?'Review CAPEX':'Next · '+groups[step+1].name} →
      </button>}
      {(review||all)&&pending>=0&&<button onClick={()=>go(pending)}>Go to first incomplete section</button>}
    </div>
    <details className="boq-tools">
      <summary>Edit quantities, currencies or costing method</summary>
      <p>Component sizes determine equipment quantities. Operating rules set the diesel power factor. Enter connections, poles and line lengths under Infrastructure &amp; taxes. Enable Additional project costs or Distribution network and connections in Project setup to include those items.</p>
      <div className="actions">
        <button disabled={busy} onClick={()=>onOpen('Components')}>Component sizes</button>
        <button disabled={busy} onClick={()=>onOpen('Supply')}>Operating rules</button>
        {(hasExtras||network)&&<button disabled={busy} onClick={()=>onOpen('BoQ inputs')}>Infrastructure &amp; taxes</button>}
        <button disabled={busy} onClick={()=>onOpen('Energy prices')}>Prices &amp; funding</button>
        <button disabled={busy} onClick={()=>onOpen('Project')}>Project setup</button>
        <button disabled={busy} onClick={onPreliminary}>Use preliminary component costs</button>
      </div>
    </details>
  </section>;
}
