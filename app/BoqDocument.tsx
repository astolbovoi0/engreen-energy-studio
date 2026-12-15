'use client';

import {Fragment,useId,useRef,useState} from 'react';
import {FileSpreadsheet,PencilLine} from 'lucide-react';
import {boqSections,calculateBoq,type BoqDraft,type BoqItem} from './boq-document';
import {currencyCodeHint} from './currency-inputs';
import './boq-document.css';

type Props={
  draft:BoqDraft;
  change:(draft:BoqDraft)=>void;
  onDownload:()=>void;
  returnLabel:string;
  onReturn:()=>void;
  busy:boolean;
  sourceLabel:string;
  onFillSizes?:()=>void;
  mode?:'extras'|'full';
  onLink?:(mode:'extras'|'full')=>void;
};
type Amount=number|null;
const currencies=['EUR','USD','ZAR','GBP','XOF','XAF','KES','TZS','UGX','NGN','GHS','MZN','RWF','MAD','CHF'];
const stages=['Details','Power plant','Distribution','Operations','Logistics & taxes','Review'];
const questions:Record<string,string>={
  'A.1':'What will design and licensing cost?',
  'A.2':'What equipment will you install?',
  'A.3':'What site works and safety equipment will you need?',
  'A.4':'What equipment and facilities will support productive use?',
  'B.1':'What planning work will the network need?',
  'B.2':'What quantities will the distribution network require?',
  'B.3':'What wiring, connections and meters will you need?',
  'C.1':'Which spares and services should you include?',
  'C.2':'What will documentation and commissioning cost?',
  D:'Which shipping costs, taxes and mark-ups apply?',
};
const basis:Record<number,string>={
  68:'Uses the LV pole count from B.2.2.',
  69:'Uses the combined cable length from B.2.3 to B.2.5.',
  85:'Uses the module quantity and unit price from A.2.1.',
  99:'Applies to design, generation, site facilities, distribution and operations (A.1–A.3, B and C).',
  100:'Applies to generation, safety, monitoring, meters, connections, lighting and spares (A.2, A.3.4–5, B.3.2–5, C.1.1 and C.1.3).',
  101:'Uses the same items as import duties, plus fencing, the site building and the distribution network (A.3.2–3 and B.2).',
  102:'Uses the logistics base plus shipping, import duties and VAT. The logistics charge itself is excluded.',
};
const money=new Intl.NumberFormat('en-GB',{minimumFractionDigits:2,maximumFractionDigits:2});
const quantity=new Intl.NumberFormat('en-GB',{maximumFractionDigits:8});
const codeOK=(value:string)=>/^[A-Z]{3}$/.test(value);
const last=boqSections.length;
const stageOf=(index:number)=>index<0?0:index===last?5:'ABCD'.indexOf(boqSections[index].id[0])+1;

// Keep an incomplete decimal while typing, including a comma on European keyboards.
function Decimal({label,value,onValue,disabled,invalid}:{
  label:string;value:Amount;onValue:(value:Amount)=>void;disabled:boolean;invalid?:boolean;
}){
  const [editing,setEditing]=useState<string|null>(null);
  return <input type="text" inputMode="decimal" autoComplete="off" required
    aria-label={label} aria-invalid={invalid??(value==null||value<0)} disabled={disabled}
    value={editing??value??''} onFocus={e=>e.target.select()} onBlur={()=>setEditing(null)}
    onChange={e=>{
      const text=e.target.value.trim(),normalized=text.replace(',','.');
      setEditing(text);
      const n=Number(normalized);
      onValue(/^(?:\d+\.?\d*|\.\d+)$/.test(normalized)&&Number.isFinite(n)?n:null);
    }}/>;
}

export default function BoqDocument({draft:d,change,onDownload,busy,sourceLabel,onFillSizes,returnLabel,onReturn,mode,onLink}:Props){
  const listId=useId();
  const top=useRef<HTMLElement>(null);
  const [page,setPage]=useState(-1);
  const [editing,setEditing]=useState<number|null>(null);
  const [reviewed,setReviewed]=useState(false);
  const selectedIds=d.enabledSections??boqSections.map(section=>section.id);
  const selectedIndices=boqSections.flatMap((section,index)=>selectedIds.includes(section.id)?[index]:[]);
  const selectedSections=selectedIndices.map(index=>boqSections[index]);
  const firstInStage=(stage:number)=>stage===0?-1:stage===5?last:selectedIndices.find(index=>stageOf(index)===stage)??-1;
  const stage=stageOf(page),section=selectedIndices.includes(page)?boqSections[page]:undefined;
  const nextPage=page===-1?selectedIndices[0]??last:selectedIndices.find(index=>index>page)??last;
  const previousPage=page===last?selectedIndices.at(-1)??-1:[...selectedIndices].reverse().find(index=>index<page)??-1;

  const {rows,errors}=calculateBoq(d);
  const pairOK=codeOK(d.base)&&codeOK(d.second)&&d.base!==d.second;
  const canConvert=pairOK&&d.fx!=null&&d.fx>0;
  const base=codeOK(d.base)?d.base:'Reference',second=codeOK(d.second)?d.second:'Second';
  const update=(patch:Partial<BoqDraft>)=>change({...d,...patch});
  const updateLine=(row:number,patch:Partial<BoqDraft['lines'][number]>)=>
    update({lines:{...d.lines,[row]:{...d.lines[row],...patch}}});
  const go=(index:number)=>{
    setReviewed(true);
    setEditing(null);
    setPage(index);
    top.current?.focus({preventScroll:true});
    top.current?.scrollIntoView({block:'start'});
  };
  const formatted=(n:number)=>Number.isFinite(n)?money.format(n):'—';
  const amounts=(row:number)=><>
    <td data-field={base}>{formatted(rows[row].total)}</td>
    <td data-field={second}>{canConvert?formatted(rows[row].converted):'—'}</td>
  </>;
  const currency=(key:'base'|'second',label:string)=><label>{label}
    <input maxLength={3} list={listId} value={d[key]} aria-label={label} required disabled={busy}
      autoComplete="off" autoCapitalize="characters" spellCheck={false} placeholder="3-letter code" aria-describedby={listId+'-hint'}
      aria-invalid={reviewed&&!codeOK(d[key])||key==='second'&&!!d.second&&d.base===d.second}
      onChange={event=>{
        const code=event.target.value.toUpperCase().replace(/[^A-Z]/g,'');
        if(code!==d[key])update({[key]:code,fx:null});
      }}/>
  </label>;
  const fill=onFillSizes&&<div className="bd-sizes">
    <div><b>{sourceLabel}</b>
      <p>Copy available new equipment quantities for PV (kW), batteries (kWh) and the generator (kVA). PV capacity also sets the initial quantities for mounting structures and inverters. You can edit each quantity afterwards.</p>
    </div>
    <button type="button" disabled={busy} onClick={onFillSizes}>Copy equipment sizes</button>
  </div>;
  const renderLine=({row,code,label,description}:BoqItem)=>{
    const line=d.lines[row],computed=rows[row],charge=row>=99;
    const linked=[68,69,85].includes(row);
    const open=editing===row||!line.description.trim()||!line.unit.trim();
    const name=line.description===description?label:line.description||label;
    const unit=line.unit==='ls'?'lump sum':line.unit==='n'?'units':line.unit;
    return <Fragment key={row}>
      <tr>
        <th scope="row">
          <button type="button" className="bd-edit" aria-expanded={open} aria-label={'Edit '+code+' '+name+(charge?' description':' description and unit')}
            disabled={busy} onClick={()=>setEditing(open?null:row)}>
            <span><small>{code}</small> {name}</span><PencilLine aria-hidden="true" size={15}/>
          </button>
          {basis[row]&&<small>{basis[row]}</small>}
          {mode==='full'&&[21,22,23,25,28,85].includes(row)?<small>Study quantity follows new capacity. The quantity here is for Excel.</small>:
            mode==='extras'&&([21,22,23,24,25,28].includes(row)||row>=53&&row<=79)?<small>Covered by component prices in the study.</small>:
            !charge&&computed.qty===0&&computed.rate>0&&<small className="bd-flag">Quantity is 0, so this item adds no cost.</small>}
        </th>
        <td data-field={charge?'Percentage':'Quantity'}>
          <div className="bd-quantity">
            {linked?quantity.format(computed.qty):
              <Decimal label={code+(charge?' percentage':' quantity')} value={line.qty} disabled={busy} onValue={qty=>updateLine(row,{qty})}/>}
            <span>{unit}</span>
          </div>
        </td>
        <td data-field={(charge?'Base ':'Unit price ')+base}>
          {charge?formatted(computed.rate):row===85?quantity.format(computed.rate):
            <Decimal label={code+' unit price in '+base} value={line.rate} disabled={busy} onValue={rate=>updateLine(row,{rate})}/>}
        </td>
        {amounts(row)}
      </tr>
      {open&&<tr className="bd-editrow"><td colSpan={5}>
        <div className="bd-spec">
          <label>Excel description for {code}
            <textarea value={line.description} maxLength={600} required rows={2} disabled={busy} aria-invalid={!line.description.trim()}
              onChange={e=>updateLine(row,{description:e.target.value})}/>
          </label>
          {!charge&&<label>Unit<input value={line.unit} maxLength={10} required disabled={busy} aria-invalid={!line.unit.trim()}
            onChange={e=>updateLine(row,{unit:e.target.value})}/></label>}
          <button type="button" disabled={busy||!line.description.trim()||!line.unit.trim()} onClick={()=>setEditing(null)}>Done</button>
        </div>
      </td></tr>}
    </Fragment>;
  };
  return <section className="card boq-document" aria-label="BoQ Excel workbook" tabIndex={-1} ref={top}>
    <nav className="bd-stages" aria-label="BoQ steps">
      {stages.map((name,i)=>(i===0||i===5||selectedIndices.some(index=>stageOf(index)===i))&&<button type="button" key={name} aria-current={i===stage?'step':undefined}
        onClick={()=>go(firstInStage(i))}>{name}</button>)}
    </nav>
    <label className="bd-switch">BoQ step
      <select value={stage} onChange={e=>go(firstInStage(Number(e.target.value)))}>
        {stages.map((name,i)=>(i===0||i===5||selectedIndices.some(index=>stageOf(index)===i))&&<option key={name} value={i}>{name}</option>)}
      </select>
    </label>
    {page===-1&&<>
      <h2>Which project is this for?</h2>
      {mode?<p><b>{mode==='full'?'Full BoQ':'Import additional costs'}</b> · {mode==='full'?'For each design we multiply equipment unit prices by the new capacity.':'The study keeps component prices and links extra costs only.'} Changes update the CAPEX breakdown automatically. Only the Excel download requires a location and two currencies.</p>:
        <p>This standalone purchasing list stays separate from the study. You can link its prices at Review.</p>}
      <div className="bd-project">
        <label>Project title<input value={d.title} maxLength={200} required disabled={busy} aria-invalid={reviewed&&!d.title.trim()}
          onChange={e=>update({title:e.target.value})}/></label>
        <label>Location<input value={d.location} maxLength={200} required disabled={busy} aria-invalid={reviewed&&!d.location.trim()}
          onChange={e=>update({location:e.target.value})}/></label>
      </div>
      <h3>Which currencies should appear side by side?</h3>
      <p id={listId+'-hint'}>{currencyCodeHint}</p>
      <datalist id={listId}>{currencies.map(code=><option key={code} value={code}/>)}</datalist>
      <div className="bd-fx">
        {currency('base','Reference currency')}
        {currency('second','Second currency')}
        <label>Exchange rate
          <span className="bd-rate">1 {base} =
            <Decimal value={d.fx} onValue={fx=>update({fx})} label="BoQ exchange rate" disabled={busy||!pairOK}
              invalid={pairOK&&(reviewed||d.fx!=null)&&!canConvert}/>
            {second}
          </span>
        </label>
      </div>
      <p>Enter all unit prices in the reference currency. Changing this code changes the currency label only. Review your prices before exporting.</p>
      {d.second&&d.base===d.second&&<p role="alert" className="bd-flag">Choose a different second currency.</p>}
      {reviewed&&(!d.title.trim()||!d.location.trim()||!canConvert)&&<p className="bd-flag">Complete the project title, location, two currency codes and a positive exchange rate before downloading.</p>}
      {fill}
      <fieldset className="bd-section-choice"><legend>Which BoQ sections do you want to include?</legend>
        <p>Only selected sections appear in the following questions. Unselected sections remain at zero in the Excel template and are excluded from the total. Your saved prices are preserved if you change the selection later.</p>
        <div className="formgrid">
        {boqSections.map(item=><label key={item.id} className="toggle"><input type="checkbox" disabled={busy}
          checked={selectedIds.includes(item.id)} aria-label={'Include '+item.id+' '+item.title}
          onChange={event=>update({enabledSections:event.target.checked
            ?[...new Set([...selectedIds,item.id])]
            :selectedIds.filter(id=>id!==item.id)})}/>{item.id} {item.title}</label>)}
        </div>
      </fieldset>
    </>}
    {section&&<>
      {stage!==4&&<div className="bd-groups">
        {boqSections.map((s,i)=>selectedIds.includes(s.id)&&stage===stageOf(i)&&<button type="button" key={s.id} aria-pressed={i===page}
          onClick={()=>go(i)}>{s.id} {s.title}</button>)}
      </div>}
      <h2>{questions[section.id]}</h2>
      <p><b>If you don’t have a cost, enter 0.</b> The item will still appear in Excel. Select an item to edit its description or unit.</p>
      {section.id==='A.2'&&mode==='full'&&<p className="model-assumption">Use prices per kWp for modules, structures and inverters, per kWh for batteries and per kVA for the generator. Enter each price once. A fixed battery management cost applies only when new batteries are installed.</p>}
      {section.id==='A.2'&&fill}
      {section.id==='C.1'&&<label className="bd-spares">Spare PV modules (% of A.2.1)
        <Decimal value={d.spares} label="Spare PV modules percentage" disabled={busy} onValue={spares=>update({spares})}/>
      </label>}
      {!canConvert&&<div className="bd-missing"><button type="button" onClick={()=>go(-1)}>Set currencies and exchange rate</button> to see both totals.</div>}
      <div className="bd-sheet">
        <table aria-label={section.title}>
          <thead><tr>
            <th scope="col">Item</th><th scope="col">{stage===4?'Qty or %':'Quantity'}</th>
            <th scope="col">{stage===4?'Price or base':'Unit price'}<small>{base}</small></th>
            <th scope="col">Total<small>{base}</small></th><th scope="col">Total<small>{second}</small></th>
          </tr></thead>
          <tbody>{section.items.map(renderLine)}</tbody>
          <tfoot><tr><th colSpan={3}>Subtotal for {section.title}</th>{amounts(section.subtotal)}</tr></tfoot>
        </table>
      </div>
    </>}
    {page===last&&<>
      <h2>{d.title||'Review the bill of quantities'}</h2>
      <div className="bd-meta">
        <span>{d.location||'Location required'}</span>
        {canConvert&&<b>1 {base} = {d.fx} {second}</b>}
        <button type="button" onClick={()=>go(-1)}>Edit details</button>
      </div>
      {errors.length>0&&<div className="warning" role="alert">
        <b>Complete these fields to download the workbook. Totals are provisional.</b>
        <ul>{errors.map((error,i)=><li key={i}>{error}</li>)}</ul>
      </div>}
      <div className="bd-sheet bd-review">
        <table aria-label="BoQ totals by section">
          <thead><tr><th scope="col">Section</th><th scope="col">{base}</th><th scope="col">{second}</th></tr></thead>
          <tbody>{boqSections.map((s,i)=>selectedIds.includes(s.id)&&<Fragment key={s.id}>
            {s.id==='D'&&<tr className="bd-sub"><th scope="row">Subtotal before logistics and taxes</th>{amounts(95)}</tr>}
            <tr><th scope="row"><button type="button" onClick={()=>go(i)}>{s.id} {s.title}</button></th>{amounts(s.subtotal)}</tr>
          </Fragment>)}</tbody>
          <tfoot><tr><th scope="row">Total</th>{amounts(105)}</tr></tfoot>
        </table>
      </div>
      <p>These totals use the quantities entered for purchasing. The study recalculates linked costs for each design. Changes made in the downloaded Excel file stay in that file.</p>
      {onLink&&<div className="model-assumption">
        <strong>{mode?'Linked to CAPEX':'Use these prices in your study?'}</strong>
        <p>{mode?'Your edits are already linked. Check Use and Include in budget in the CAPEX breakdown.':
          'Return to keep this workbook separate, import extras alongside your component prices, or use workbook unit prices for the full investment. Check manual additions for overlap.'}</p>
        <div className="actions">
          {mode?<button type="button" disabled={busy} onClick={()=>onLink(mode)}>Review CAPEX breakdown</button>:<>
            <button type="button" disabled={busy||!selectedIndices.length} onClick={()=>onLink('extras')}>Import additional costs</button>
            <button type="button" disabled={busy||!selectedIndices.length} onClick={()=>onLink('full')}>Use full BoQ</button>
          </>}
        </div>
      </div>}
    </>}
    <div className="bd-actions">
      {page>=0&&<button type="button" onClick={()=>go(previousPage)}>Previous BoQ step</button>}
      {page===last&&<button type="button" onClick={onReturn}>Return to {returnLabel}</button>}
      {page<last?<button type="button" className="primary" disabled={!selectedIndices.length||busy} onClick={()=>go(nextPage)}>
        {nextPage===last?'Review BoQ':'Continue to '+boqSections[nextPage].title}
      </button>:<button type="button" className="primary" disabled={busy||errors.length>0} onClick={onDownload}>
        <FileSpreadsheet size={18} aria-hidden="true"/>Download BoQ Excel
      </button>}
    </div>
  </section>;
}
