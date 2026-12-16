'use client';
import {useId,useRef,useState} from 'react';
import {FileSpreadsheet,Plus,Trash2} from 'lucide-react';
import {blankCostLine,capexPreview,scopes,units} from './capex-lines';
import {selectCostSource} from './investment';
import {workbookCosts} from './boq-costs';
import {currencyIssues,inputCurrency} from './currency-inputs';
import {budgetSummary,finiteNumber,type BudgetSummary} from './financial-comparison';
import {optimizedAddition} from './existing-assets';
import {fieldId} from './workflow';
import {type Bound} from './boq-guide';
import InfoPopover from './InfoPopover';
import './capex-editor.css';

type D=Record<string,any>;
type Props={project:D;change:(project:D)=>void;busy:boolean;invalidPaths:Set<string>;onOpenBoq?:()=>void};
const number=(v:string)=>v.trim()===''?null:Number(v);
const moneyFormat=new Intl.NumberFormat('en-GB',{minimumFractionDigits:2,maximumFractionDigits:2});
const qtyFormat=new Intl.NumberFormat('en-GB',{maximumFractionDigits:6});
const money=(v:number|null)=>v==null?'—':moneyFormat.format(v);
const qty=(v:number|null,unit='')=>v==null?'—':(qtyFormat.format(v)+' '+unit).trim();
const baseNames:Record<string,string>={other:'Other initial costs',grid:'Grid and distribution',diesel:'Diesel generator',power:'Battery power / PCS'};

function previewBudget(p:D,estimate:ReturnType<typeof capexPreview>){
  const scenario=p.scenarios?.[0]||{};
  const code=inputCurrency(p,'scenarios.0.total_budget');
  const fx=code===estimate.currency?1:currencyIssues(p).some(issue=>issue.path.startsWith('currency_inputs.rates.'+code+'.'))?null:p.currency_inputs?.rates?.[code]?.rate;
  const converted=(value:unknown)=>{
    const n=finiteNumber(value);
    return n===null||n<0||!fx||!estimate.currency?null:n*fx;
  };
  const limits={budget_mode:scenario.budget_mode,total_budget:converted(scenario.total_budget),
    pv_budget:converted(scenario.pv_budget),bess_budget:converted(scenario.bess_budget)};
  return budgetSummary({case:limits,inputs:p,result:{boq:{gross:estimate.gross,
    budget_gross:estimate.budgetGross,budget_assets:estimate.linkIssues.length?{}:estimate.budgetAssets}}});
}
function BudgetTotals({budget,currency}:{budget:BudgetSummary;currency:string}){
  if(budget.mode==='None')return <p>No spending limit is set. All active items count towards gross CAPEX.</p>;
  return <>
    {budget.referenceOnly&&<p>This design was optimized without a limit. The amounts below compare it with the original budget.</p>}
    <div className="cx-budget" aria-live="polite">
      {budget.limits.map(({label,investment,limit,remaining})=><div key={label}>
        <span>{label} · counted {currency}</span><b>{money(investment)}</b>
        <span className={remaining!==null&&remaining<0?'cx-alert':''}>{limit===null?'Limit pending':remaining===null?'Limit '+money(limit):
          (remaining<0?'Over by ':'Remaining ')+money(Math.abs(remaining))+' of '+money(limit)}</span>
      </div>)}
      <div><span>Outside budget · {currency}</span><b>{money(budget.outsideInvestment)}</b><span>Included in gross CAPEX</span></div>
    </div>
  </>;
}
const inScope=(component:string,mode:string)=>mode==='Shared'||mode==='Separate'&&['pv','battery','power'].includes(component);

type WorkbookSource='extras'|'full';
function WorkbookPicker({project:p,busy,choose,open,close}:{
  project:D;busy:boolean;choose:(mode:WorkbookSource)=>void;open:()=>void;close:()=>void;
}){
  const draft=p.boq_document;
  const options=([
    ['extras','Import additional costs','Keep base prices and link extras such as design, site works and taxes.'],
    ['full','Use full BoQ','Replace base prices with BoQ unit rates for each size. Include the PCS in the battery rate or price it separately.'],
  ] as const).map(([mode,label,help])=>({
    mode,label,help,items:workbookCosts(selectCostSource(p,mode)).rows.length,
  }));
  const priced=options.some(o=>o.items>0);
  return <div className="cx-picker investment-method" role="group" aria-label="BoQ cost source">
    <strong>{draft?.title?.trim()||'Project BoQ'}{draft?.base&&' · '+draft.base}</strong>
    {!priced?<p role="status">{draft?'No priced items are available. Select a section and enter prices in the workbook.':
      'Create a BoQ in this project, then link its costs here or from Review. No Excel download is required.'}</p>:
      <p>Workbook edits update linked costs automatically. Check manual items for overlapping charges.</p>}
    <div className="studychoices">
      {options.map(({mode,label,help,items})=><button type="button" key={mode} aria-pressed={p.boq_link===mode}
        disabled={busy||!items||p.boq_link===mode} onClick={()=>choose(mode)}>
        <b>{label}</b><span>{help}</span>
        {priced&&<small>{p.boq_link===mode?'Already linked':items?items+(items===1?' item':' items'):'No matching items'}</small>}
      </button>)}
    </div>
    <div className="cx-actions">
      <button type="button" className={priced?'':'primary'} disabled={busy} aria-haspopup="dialog" onClick={open}>
        {draft?'Open BoQ workbook':'Create BoQ workbook'}
      </button>
      <button type="button" onClick={close}>Cancel</button>
    </div>
  </div>;
}

export default function CapexEditor({project:p,change,busy,invalidPaths,onOpenBoq}:Props){
  const [bound,setBound]=useState<Bound>('max');
  const [focusId,setFocusId]=useState('');
  const [picking,setPicking]=useState(false);
  const pickerId=useId();
  const retrieve=useRef<HTMLButtonElement>(null);
  function closePicker(){
    setPicking(false);
    retrieve.current?.focus();
  }
  const estimate=capexPreview(p,bound);
  const {base,currency,baseTotal,additions,gross}=estimate;
  const rows:D[]=estimate.rows.filter((row:D)=>!row.boq_generated);
  const linked:D[]=estimate.rows.filter((row:D)=>row.boq_generated);
  const full=p.boq_link==='full';
  const usingWorkbook=full||p.boq_link==='extras';
  const hiddenSnapshot=usingWorkbook&&p.boq_snapshot&&p.capex_lines?.some((row:D)=>row.boq_row!=null&&!row.boq_generated);
  const budget=previewBudget(p,estimate);
  const modes=new Set([budget.mode,...(p.scenarios||[]).slice(1).filter((c:D)=>[true,1,'True','TRUE','Yes'].includes(c.enabled)).map((c:D)=>c.budget_mode)]);
  const constrained=modes.has('Shared')||modes.has('Separate');
  const editLinked=(row:D,patch:D)=>change({...p,boq_choices:{...p.boq_choices,[row.boq_row]:{...p.boq_choices?.[row.boq_row],...patch}}});
  const include=(row:D,index:number)=>{
    if(!constrained)return null;
    if(!modes.has('Shared')&&!inScope(row.component,'Separate'))return <span className="cx-limit-note">Outside limits</span>;
    const label=row.boq_generated?'BoQ '+row.label:'item '+(index+1);
    return <label className="cx-use"><span>Include in budget</span>
      <input type="checkbox" aria-label={'Include in budget · '+label} disabled={busy||!row.enabled}
        checked={!!row.enabled&&row.include_in_budget!==false}
        onChange={event=>{
          const patch={include_in_budget:event.target.checked};
          if(row.boq_generated)editLinked(row,patch);else update(index,patch);
        }}/>
    </label>;
  };
  const missing=base.filter(b=>p.settings[b.key]==null||p.settings[b.key]==='');
  const fillEmpty=()=>change({...p,settings:{...p.settings,...Object.fromEntries(missing.map(b=>[b.key,0]))}});
  // Keep the original Excel snapshot when switching to linked workbook prices.
  // Hidden rows must survive adding, editing or removing a manual item.
  const saved:D[]=(p.capex_lines||[]).filter((r:D)=>!r.boq_generated);
  const add=()=>{
    const row=blankCostLine();
    setFocusId(row.id);
    change({...p,capex_lines:[...saved,row]});
  };
  const update=(i:number,patch:D)=>change({...p,capex_lines:saved.map(row=>row===rows[i]?{...row,...patch}:row)});
  const props=(path:string,label:string)=>({id:fieldId(path),'aria-label':label,'aria-invalid':invalidPaths.has(path),disabled:busy});
  const previewRange=p.settings.study==='Optimize';
  const previewSize=bound==='max'?'Maximum size':'Minimum size';
  return <section className={'card capex-editor'+(constrained?' cx-constrained':'')}>
    <div className="cx-head">
      <div className="heading-with-info"><h2>CAPEX breakdown</h2>
        <InfoPopover title="Gross CAPEX">
          <p>Gross CAPEX includes all active investment costs before grants and community contributions.</p>
          <p>Choose Project for costs that apply to the whole investment. A component item applies when you install new capacity or include the network. The same grant rules apply to that item and its component.</p>
          <p>Fixed items use the quantity you enter. Unit prices follow new capacity at each size. Manual percentages use the selected subtotal before all percentage charges. Linked fees follow the BoQ rules.</p>
        </InfoPopover>
      </div>
      {previewRange&&<label className="cx-preview">Preview at
        <select aria-label="CAPEX preview sizes" value={bound} onChange={e=>setBound(e.target.value as Bound)}>
          <option value="min">Minimum sizes</option><option value="max">Maximum sizes</option>
        </select>
      </label>}
    </div>
    <div className={'cx-sum'+(full?' cx-full':'')} aria-live="polite">
      {!full&&<><div><span>Base costs</span><b>{money(baseTotal)}</b></div>
        <span aria-hidden="true">+</span>
        <div><span>Added items</span><b>{money(additions)}</b></div>
        <span aria-hidden="true">=</span></>}
      {full&&<span>Full BoQ and manual items</span>}
      <div><span>Gross CAPEX {currency&&'· '+currency}</span><b>{money(gross)}</b></div>
    </div>
    {budget.mode==='None'&&constrained?<p>The base case has no limit. These choices apply to scenarios with a budget.</p>:<BudgetTotals budget={budget} currency={currency}/>}
    {constrained&&<p>Clear <b>Include in budget</b> to keep a cost in the financial results while leaving it outside the spending limit. Clear <b>Use</b> to remove it from both.
      {modes.has('Separate')&&' Separate limits count only PV and BESS + PCS items.'}
      {modes.has('Shared')&&' A total budget counts all selected amounts before funding.'}</p>}
    {previewRange&&<p>Switching the preview leaves your sizing limits unchanged. The optimizer recalculates CAPEX for every design using your unit prices.</p>}
    {gross===null&&<p className="cx-alert">Complete missing prices, quantities, sizes or exchange rates to see the total. A dash means the amount is unknown.</p>}
    {hiddenSnapshot&&<p>The linked workbook replaces the imported Excel rows in this calculation. Return to standalone mode to use the saved Excel rows again.</p>}
    {p.boq_snapshot&&!usingWorkbook&&<p>These editable prices come from your imported Excel file. Linking a BoQ workbook replaces those items in the calculation and keeps your manual additions.</p>}
    <div className="cx-head">
      <h3>Cost items {currency&&'· '+currency}</h3>
      <div className="cx-actions">
        {onOpenBoq&&<button type="button" disabled={busy} ref={retrieve} aria-expanded={picking}
          aria-controls={pickerId} onClick={()=>setPicking(!picking)}>
          <FileSpreadsheet size={16} aria-hidden="true"/>Retrieve from BoQ
        </button>}
        <button className="primary" type="button" disabled={busy} onClick={()=>{setPicking(false);add()}}><Plus size={16} aria-hidden="true"/>Add cost item</button>
      </div>
    </div>
    <div id={pickerId} hidden={!picking} onKeyDown={e=>{if(e.key==='Escape')closePicker()}}>
      {picking&&onOpenBoq&&<WorkbookPicker project={p} busy={busy} close={closePicker} open={onOpenBoq}
        choose={mode=>{change(selectCostSource(p,mode));closePicker()}}/>}
    </div>
    {usingWorkbook&&<>
      <div className="cx-head">
        <h3>{full?'Linked BoQ items':'Additional costs from the BoQ'} {currency&&'· '+currency}</h3>
        {onOpenBoq&&<button type="button" disabled={busy} onClick={onOpenBoq}>Edit BoQ workbook</button>}
      </div>
      <p>{full?'The optimizer multiplies equipment rates by each design’s new capacities. Fixed quantities come from the workbook.':'The model keeps your base component prices and adds the linked extras below.'} Edit quantities or prices in the workbook. Review any overlapping manual costs before running.</p>
      {linked.some(row=>row.boq_basis)&&<details><summary>How are the linked percentages applied?</summary>
        <p>Each charge follows its eligible BoQ items for the current design. The EPC fee includes shipping, duties and VAT, and excludes logistics. Manual additions are outside these formulas. A budget exclusion leaves the charge basis unchanged.</p>
        {!full&&<p>Installed PV, battery, PCS and generator prices replace the equipment rows. The network quote enters logistics, VAT and EPC. Check whether your quotes already include these charges.</p>}
      </details>}
      {estimate.linkIssues.length>0&&<div className="warning" role="alert"><ul>{estimate.linkIssues.map((issue:string,i:number)=><li key={i}>{issue}</li>)}</ul></div>}
      {!linked.length&&!estimate.linkIssues.length&&<p role="status">No matching costs. Check the selected sections and prices in the BoQ workbook.</p>}
      {linked.length>0&&<div className="cx-list">
        <div className="cx-linked cx-header" aria-hidden="true"><span>Use</span>{constrained&&<span>Include in budget</span>}<span>BoQ item</span><span>Applies to</span><span>Qty / base</span><span>Rate</span><span>Amount</span></div>
        {linked.map((row,index)=>{
          const item=estimate.lines[rows.length+index],percent=row.basis==='percent';
          const unit=row.basis==='unit'?units[row.component]:'';
          return <div key={row.id} className={'cx-linked'+(row.enabled?'':' cx-off')}>
            <label className="cx-use"><span>Use</span><input type="checkbox" aria-label={'Use BoQ '+row.label} disabled={busy} checked={!!row.enabled} onChange={e=>editLinked(row,{enabled:e.target.checked})}/></label>
            {include(row,index)}
            <b className="cx-source">{row.label}</b>
            <div className="cx-scope">{scopes[row.component]}</div>
            <div className="cx-read"><span>{percent?'Base':'Quantity'}</span>{percent?money(item.quantity):qty(item.quantity,unit)}</div>
            <div className="cx-read"><span>Rate</span>{qty(row.rate,percent?'%':unit?'/ '+unit:'')}</div>
            <div className="cx-read"><span>Amount</span><strong>{row.enabled?money(item.cost):'Excluded'}</strong></div>
          </div>;
        })}
      </div>}
    </>}
    {usingWorkbook&&<div className="cx-head"><h3>Manual cost items {currency&&'· '+currency}</h3></div>}
    {!rows.length&&<div className="cx-empty">Add a row for each cost you want to include. Give it a name and enter an amount.</div>}
    {rows.length>0&&<div className="cx-list">
      <div className="cx-row cx-header" aria-hidden="true"><span>Use</span>{constrained&&<span>Include in budget</span>}<span>Item</span><span>Applies to</span><span>Basis</span><span>Qty / base</span><span>Rate</span><span>Amount</span><span/></div>
      {rows.map((row,i)=>{
        const f=(key:string,label:string)=>props('capex_lines.'+i+'.'+key,label+' · item '+(i+1));
        const item=estimate.lines[i],unit=units[row.component];
        const percent=row.basis==='percent';
        const remove=()=>change({...p,capex_lines:saved.filter(r=>r!==row)});
        return <div className={'cx-row'+(row.enabled?'':' cx-off')} key={row.id}>
          <label className="cx-use"><span>Use</span><input {...f('enabled','Include')} type="checkbox" checked={!!row.enabled} onChange={e=>update(i,{enabled:e.target.checked})}/></label>
          {include(row,i)}
          <label className="cx-name"><span>Item</span><input {...f('label','Item name')} type="text" autoFocus={row.id===focusId} placeholder="Cost name" value={row.label??''} onChange={e=>update(i,{label:e.target.value})}/></label>
          <label className="cx-scope"><span>Applies to</span><select {...f('component','Applies to')} value={row.component} onChange={e=>{
            const component=e.target.value;
            update(i,{component,...(row.basis==='unit'&&!units[component]?{basis:'fixed',quantity:1,rate:null}:{})});
          }}>{Object.entries(scopes).map(([key,label])=><option value={key} key={key}>{label}</option>)}</select></label>
          <label className="cx-basis"><span>Basis</span><select {...f('basis','Calculation basis')} disabled={busy||!!row.boq_basis} value={row.basis} onChange={e=>update(i,{basis:e.target.value})}>
            <option value="fixed">Fixed</option>
            {unit&&<option value="unit">Per {unit}</option>}
            {(!row.boq_row||row.boq_basis)&&<option value="percent">{row.boq_basis?'BoQ %':'Percent'}</option>}
          </select></label>
          {row.basis==='fixed'?<label className="cx-qty"><span>Quantity</span><input {...f('quantity','Quantity')} type="number" min="0" step="any" value={row.quantity??''} onChange={e=>update(i,{quantity:number(e.target.value)})}/></label>:
          <div className="cx-read cx-qty"><span>{percent?'Base':'Quantity'}</span>{percent?money(item.quantity):qty(item.quantity,unit)}</div>}
          <label className="cx-rate"><span>Rate</span><div><input {...f('rate',percent?'Percent':'Rate in '+currency)} type="number" min="0" step="any" value={row.rate??''} placeholder="—" onChange={e=>update(i,{rate:number(e.target.value)})}/>{percent&&<b>%</b>}</div></label>
          <div className="cx-read cx-amount"><span>Amount</span><strong>{!row.enabled?'Excluded':money(item.cost)}</strong>{row.enabled&&!item.applicable&&<small>No new size</small>}</div>
          <button type="button" disabled={busy} onClick={remove} className="cx-remove" aria-label={'Remove item '+(i+1)+' '+(row.label||'')} title="Remove cost item"><Trash2 size={16} aria-hidden="true"/></button>
        </div>;
      })}
    </div>}
    {rows.length>0&&<p>Fixed costs use quantity × rate. Choose a component to price per unit of new capacity. Project costs apply to the whole investment.</p>}
    {rows.some(row=>row.basis==='percent'&&!row.boq_basis)&&<p>Manual percentages use the subtotal for the project or selected component, excluding all percentage rows.</p>}
    {!full&&<><div className="cx-head">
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
    </div></>}
  </section>;
}

export function CapexBreakdown({boq,currency,entry}:{boq:D;currency:string;entry?:D}){
  if(!boq?.items?.length||!boq.capex_lines?.length)return null;
  const rows=[...boq.items.filter((b:D)=>b.quantity>0&&b.cost!==0).map((b:D)=>({...b,base:true})),...boq.capex_lines];
  const budget=budgetSummary(entry),showBudget=budget.mode!=='None';
  return <section className="card capex-breakdown"><h2>CAPEX breakdown</h2>
    {entry&&<BudgetTotals budget={budget} currency={currency}/>}
    <div className="tablewrap"><table><thead><tr><th>Item</th><th>Applies to</th><th>Qty / base</th><th>Rate</th>{showBudget&&<th>In budget</th>}<th>Amount · {currency}</th></tr></thead><tbody>
      {rows.map((row,i)=><tr key={i}>
        <td style={{whiteSpace:'normal',overflowWrap:'anywhere',minWidth:120}}>{row.base?(baseNames[row.component]||scopes[row.component])+' · base':row.label}</td>
        <td>{scopes[row.component]}</td>
        <td>{row.basis==='percent'?money(row.quantity):qty(row.quantity,row.base||row.basis==='unit'?units[row.component]:'')}</td>
        <td>{qty(row.rate,row.basis==='percent'?'%':'')}</td>
        {showBudget&&<td>{inScope(row.component,budget.mode)&&row.include_in_budget!==false?'Yes':'No'}</td>}
        <td>{money(row.cost)}</td>
      </tr>)}
      <tr className="total"><td colSpan={showBudget?5:4}>Gross CAPEX</td><td>{money(boq.gross)}</td></tr>
    </tbody></table></div>
  </section>;
}
