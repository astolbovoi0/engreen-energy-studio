'use client';
import {useState} from 'react';
import {Plus,Trash2} from 'lucide-react';
import {blankCostLine,capexPreview,scopes,units} from './capex-lines';
import {optimizedAddition} from './existing-assets';
import {fieldId} from './workflow';
import {type Bound} from './boq-guide';
import InfoPopover from './InfoPopover';
import './capex-editor.css';

type D=Record<string,any>;
type Props={project:D;change:(project:D)=>void;busy:boolean;invalidPaths:Set<string>};
const number=(v:string)=>v.trim()===''?null:Number(v);
const moneyFormat=new Intl.NumberFormat('en-GB',{minimumFractionDigits:2,maximumFractionDigits:2});
const qtyFormat=new Intl.NumberFormat('en-GB',{maximumFractionDigits:6});
const money=(v:number|null)=>v==null?'—':moneyFormat.format(v);
const qty=(v:number|null,unit='')=>v==null?'—':(qtyFormat.format(v)+' '+unit).trim();
const baseNames:Record<string,string>={other:'Other initial costs',grid:'Grid and distribution',diesel:'Diesel generator',power:'Battery power / PCS'};

export default function CapexEditor({project:p,change,busy,invalidPaths}:Props){
  const [bound,setBound]=useState<Bound>('max');
  const [focusId,setFocusId]=useState('');
  const estimate=capexPreview(p,bound);
  const {base,currency,baseTotal,additions,gross}=estimate;
  const rows:D[]=Array.isArray(p.capex_lines)?p.capex_lines:[];
  const missing=base.filter(b=>p.settings[b.key]==null||p.settings[b.key]==='');
  const fillEmpty=()=>change({...p,settings:{...p.settings,...Object.fromEntries(missing.map(b=>[b.key,0]))}});
  const add=()=>{
    const row=blankCostLine();
    setFocusId(row.id);
    change({...p,capex_lines:[...rows,row]});
  };
  const update=(i:number,patch:D)=>change({...p,capex_lines:rows.map((row,n)=>n===i?{...row,...patch}:row)});
  const props=(path:string,label:string)=>({id:fieldId(path),'aria-label':label,'aria-invalid':invalidPaths.has(path),disabled:busy});
  const previewRange=p.settings.study==='Optimize';
  const previewSize=bound==='max'?'Maximum size':'Minimum size';
  return <section className="card capex-editor">
    <div className="cx-head">
      <div className="heading-with-info"><h2>CAPEX breakdown</h2>
        <InfoPopover title="Gross CAPEX">
          <p>Gross CAPEX adds your active cost items to the base costs below. Grants and community contributions are deducted later.</p>
          <p>Choose Project for costs that apply to the whole investment. A component item only applies when new capacity is installed or the network is included. Its cost follows the same grant, budget and percentage assumptions as that component.</p>
          <p>A fixed item uses the quantity you enter. Per-unit prices follow the new capacity at each size. Percentages use the selected subtotal before all percentages, in any row order.</p>
        </InfoPopover>
      </div>
      {previewRange&&<label className="cx-preview">Preview at
        <select aria-label="CAPEX preview sizes" value={bound} onChange={e=>setBound(e.target.value as Bound)}>
          <option value="min">Minimum sizes</option><option value="max">Maximum sizes</option>
        </select>
      </label>}
    </div>
    <div className="cx-sum" aria-live="polite">
      <div><span>Base costs</span><b>{money(baseTotal)}</b></div>
      <span aria-hidden="true">+</span>
      <div><span>Added items</span><b>{money(additions)}</b></div>
      <span aria-hidden="true">=</span>
      <div><span>Gross CAPEX {currency&&'· '+currency}</span><b>{money(gross)}</b></div>
    </div>
    {previewRange&&<p>Switching the preview leaves your sizing limits unchanged. The optimizer recalculates CAPEX for every design using your unit prices.</p>}
    {gross===null&&<p className="cx-alert">Complete missing prices, quantities, sizes or exchange rates to see the total. A dash means the amount is unknown.</p>}
    <div className="cx-head">
      <h3>Cost items {currency&&'· '+currency}</h3>
      <button className="primary" type="button" disabled={busy} onClick={add}><Plus size={16} aria-hidden="true"/>Add cost item</button>
    </div>
    {!rows.length&&<div className="cx-empty">Add a row for each cost you want to include. Give it a name and enter an amount.</div>}
    {rows.length>0&&<div className="cx-list">
      <div className="cx-row cx-header" aria-hidden="true"><span>Use</span><span>Item</span><span>Applies to</span><span>Basis</span><span>Qty / base</span><span>Rate</span><span>Amount</span><span/></div>
      {rows.map((row,i)=>{
        const f=(key:string,label:string)=>props('capex_lines.'+i+'.'+key,label+' · item '+(i+1));
        const item=estimate.lines[i],unit=units[row.component];
        const percent=row.basis==='percent';
        const remove=()=>change({...p,capex_lines:rows.filter((_,n)=>i!==n)});
        return <div className={'cx-row'+(row.enabled?'':' cx-off')} key={row.id}>
          <label className="cx-use"><span>Use</span><input {...f('enabled','Include')} type="checkbox" checked={!!row.enabled} onChange={e=>update(i,{enabled:e.target.checked})}/></label>
          <label className="cx-name"><span>Item</span><input {...f('label','Item name')} type="text" autoFocus={row.id===focusId} placeholder="Cost name" value={row.label??''} onChange={e=>update(i,{label:e.target.value})}/></label>
          <label><span>Applies to</span><select {...f('component','Applies to')} value={row.component} onChange={e=>{
            const component=e.target.value;
            update(i,{component,...(row.basis==='unit'&&!units[component]?{basis:'fixed',quantity:1,rate:null}:{})});
          }}>{Object.entries(scopes).map(([key,label])=><option value={key} key={key}>{label}</option>)}</select></label>
          <label><span>Basis</span><select {...f('basis','Calculation basis')} value={row.basis} onChange={e=>update(i,{basis:e.target.value})}>
            <option value="fixed">Fixed</option>
            {unit&&<option value="unit">Per {unit}</option>}
            <option value="percent">Percent</option>
          </select></label>
          {row.basis==='fixed'?<label><span>Quantity</span><input {...f('quantity','Quantity')} type="number" min="0" step="any" value={row.quantity??''} onChange={e=>update(i,{quantity:number(e.target.value)})}/></label>:
          <div className="cx-read"><span>{percent?'Base':'Quantity'}</span>{percent?money(item.quantity):qty(item.quantity,unit)}</div>}
          <label className="cx-rate"><span>Rate</span><div><input {...f('rate',percent?'Percent':'Rate in '+currency)} type="number" min="0" step="any" value={row.rate??''} placeholder="—" onChange={e=>update(i,{rate:number(e.target.value)})}/>{percent&&<b>%</b>}</div></label>
          <div className="cx-read"><span>Amount</span><strong>{!row.enabled?'Excluded':money(item.cost)}</strong>{row.enabled&&!item.applicable&&<small>No new size</small>}</div>
          <button type="button" disabled={busy} onClick={remove} className="cx-remove" aria-label={'Remove item '+(i+1)+' '+(row.label||'')} title="Remove cost item"><Trash2 size={16} aria-hidden="true"/></button>
        </div>;
      })}
    </div>}
    {rows.length>0&&<p>Fixed costs use quantity × rate. Choose a component to price per unit of new capacity. Project costs apply to the whole investment.</p>}
    {rows.some(row=>row.basis==='percent')&&<p>Percentages use the subtotal for the project or selected component, excluding all percentage rows.</p>}
    <div className="cx-head">
      <div className="heading-with-info"><h3>Base costs</h3>
        <InfoPopover title="How to price new capacity">
          <p>Use a quote for a similar size to estimate your unit price. Divide the quoted cost by the capacity it covers.</p>
          <p>For example, a quote of EUR 150,000 for 300 kWp of new solar PV gives a base price of 500 EUR/kWp. At that rate, 200 kWp would cost EUR 100,000.</p>
          <p>The reference quantity excludes equipment you keep.{previewRange&&' The preview uses the selected limit for components being optimized. Fixed sizes stay the same.'}</p>
        </InfoPopover>
      </div>
      {missing.length>0&&<button type="button" disabled={busy} onClick={fillEmpty}>Set blank base prices to 0</button>}
    </div>
    <p id="cx-price-guide">Use the <strong>reference quantity</strong> to choose a base price per unit of new capacity. For lump sums, enter the full amount. Enter 0 for costs already covered by your items.</p>
    <div className="cx-list">
      <div className="cx-base cx-header" aria-hidden="true"><span>Component</span><span>Reference quantity</span><span>Base price</span><span>Estimated cost {currency}</span></div>
      {base.map(({component,key,quantity,code,cost})=>{
        const unit=units[component],name=baseNames[component]||scopes[component];
        const variable=unit&&optimizedAddition(p,component==='power'?'battery':component);
        return <div className="cx-base" key={key}>
          <b>{name}</b>
          <div className="cx-read" id={'cx-reference-'+key}>
            <span>Reference quantity</span>{!unit&&quantity===1?'Lump sum':qty(quantity,unit)}
            {previewRange&&unit&&<small>{variable?previewSize:'Fixed size'}</small>}
          </div>
          <label><span>Base price</span><div><input {...props('settings.'+key,name+' base price')} aria-describedby={'cx-reference-'+key+' cx-unit-'+key+' cx-price-guide'} type="number" step="any" min="0" value={p.settings[key]??''} placeholder="—" onChange={e=>change({...p,settings:{...p.settings,[key]:number(e.target.value)}})}/><small id={'cx-unit-'+key}>{code}{unit?'/'+unit:''}</small></div></label>
          <div className="cx-read"><span>Estimated cost {currency}</span><strong>{money(cost)}</strong></div>
        </div>;
      })}
    </div>
  </section>;
}

export function CapexBreakdown({boq,currency}:{boq:D;currency:string}){
  if(!boq?.items?.length||!boq.capex_lines?.length)return null;
  const rows=[...boq.items.filter((b:D)=>b.quantity>0&&b.cost!==0).map((b:D)=>({...b,base:true})),...boq.capex_lines];
  return <section className="card"><h2>CAPEX breakdown</h2>
    <div className="tablewrap"><table><thead><tr><th>Item</th><th>Applies to</th><th>Qty / base</th><th>Rate</th><th>Amount · {currency}</th></tr></thead><tbody>
      {rows.map((row,i)=><tr key={i}>
        <td style={{whiteSpace:'normal',overflowWrap:'anywhere',minWidth:120}}>{row.base?(baseNames[row.component]||scopes[row.component])+' · base':row.label}</td>
        <td>{scopes[row.component]}</td>
        <td>{row.basis==='percent'?money(row.quantity):qty(row.quantity,row.base||row.basis==='unit'?units[row.component]:'')}</td>
        <td>{qty(row.rate,row.basis==='percent'?'%':'')}</td><td>{money(row.cost)}</td>
      </tr>)}
      <tr className="total"><td colSpan={4}>Gross CAPEX</td><td>{money(boq.gross)}</td></tr>
    </tbody></table></div>
  </section>;
}
