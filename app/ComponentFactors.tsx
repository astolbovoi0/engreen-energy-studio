'use client';

import {useId,useState} from 'react';
import {CalendarDays,ChevronDown} from 'lucide-react';
import {factorKey,factorKinds,factorLabels,factorRows,factorVaries,updateFactor,type FactorKind} from './component-factors';
import {fieldId} from './workflow';
import './component-factors.css';

type D=Record<string,any>;
type Props={project:D;change:(project:D)=>void;busy:boolean};
type RowProps=Props&{id:string;label:string};
const valid=(x:unknown)=>typeof x==='number'&&Number.isFinite(x)&&x>=0;
const amount=(n:unknown)=>valid(n)?String(n):'';
function FactorInput({id,label,value,placeholder,disabled,required,onChange}:{
  id:string;label:string;value:unknown;placeholder:string;disabled:boolean;required:boolean;
  onChange:(v:number|string|null)=>void;
}){
  const [typing,setTyping]=useState<string|null>(null);
  const bad=value===undefined?required:!valid(value);
  return <div className={'lf-input'+(bad?' lf-invalid':'')+(value!==undefined&&!required?' lf-explicit':'')}>
    <input type="text" inputMode="decimal" autoComplete="off" id={id} aria-label={label}
      placeholder={placeholder} required={required} disabled={disabled} aria-invalid={bad}
      value={typing??String(value??'')} onFocus={e=>e.target.select()} onBlur={()=>setTyping(null)}
      onChange={e=>{
        const raw=e.target.value.trim(),normalized=raw.replace(',','.');
        setTyping(raw);
        const n=Number(normalized);
        onChange(raw===''?null:/^(?:\d+\.?\d*|\.\d+)$/.test(normalized)&&Number.isFinite(n)?n:raw);
      }}/>
    <span aria-hidden="true">×</span>
  </div>;
}

function FactorRow({id,label,project:p,change,busy}:RowProps){
  const [open,setOpen]=useState(false);
  const panelId=useId(),years:D[]=p.years;
  const keys=factorKinds.map(k=>factorKey(k,id));
  const different=(key:string)=>factorVaries(years,key)||p.annual_custom_fields?.includes(key)&&years.length>1;
  const errors=years.some(y=>keys.some(key=>(!id||Object.hasOwn(y,key))&&!valid(y[key])));
  const custom=keys.some(different);
  const expanded=open||!!(errors&&custom);
  const hasOverrides=!!id&&years.some(y=>keys.some(key=>Object.hasOwn(y,key)));
  const apply=(kind:FactorKind,value:number|string|null,index?:number)=>change(updateFactor(p,kind,id,value,index));
  const cell=(kind:FactorKind,index?:number)=>{
    const key=factorKey(kind,id),year=years[index??0];
    const name=label+' '+factorLabels[kind]+(index===undefined?' — all years':' — year '+year.year);
    if(index===undefined&&different(key)){
      return <button type="button" className="lf-varies" aria-controls={panelId}
        aria-label={'Edit yearly values for '+name} onClick={()=>setOpen(true)}>
        <CalendarDays size={15}/>{factorVaries(years,key)?'Varies by year':'Set by year'}
      </button>;
    }
    const placeholder=!id?'Required':index===undefined&&factorVaries(years,kind)?'By year':amount(year[kind]);
    return <FactorInput id={fieldId('years.'+(index??'all')+'.'+key)} label={name}
      placeholder={placeholder} value={year[key]} disabled={busy} required={!id}
      onChange={value=>apply(kind,value,index)}/>;
  };
  return <div className={'lf-entry'+(id?'':' lf-default')}>
    <div className="lf-row">
      <div className="lf-name"><strong>{label}</strong>
        {hasOverrides&&<button className="lf-reset" type="button" disabled={busy}
          aria-label={'Use defaults for '+label} onClick={()=>{
            if(custom&&!window.confirm('Clear both schedules for '+label+' and use the defaults in every year?'))return;
            change(updateFactor(updateFactor(p,'om_factor',id,null),'replacement_factor',id,null));
          }}>Use defaults</button>}
      </div>
      {factorKinds.map(k=><div key={k} className="lf-cell"><small>{factorLabels[k]}</small>{cell(k)}</div>)}
      {years.length>1&&<button type="button" className="lf-toggle" aria-expanded={expanded}
        aria-controls={panelId} aria-label={'Set values by year for '+label}
        onClick={()=>setOpen(!expanded)}>By year <ChevronDown size={15}/></button>}
    </div>
    {errors&&<p role="alert" className="lf-error">Enter a non-negative multiplier. {id?'Clear the value to use the default.':'Both defaults are required.'}</p>}
    {years.length>1&&expanded&&<div id={panelId} className="lf-schedule">
      <p>Each year uses the original base cost. {id?'A blank cell follows the default for that year.':''}</p>
      <div className="lf-year-grid lf-year-labels">
        <span>Year</span>{factorKinds.map(kind=><span key={kind}>{factorLabels[kind]}</span>)}
      </div>
      <div className="lf-scroll">
        {years.map((y,i)=><div className="lf-year-grid" key={y.year}>
          <span>{y.year}</span>{factorKinds.map(k=><div key={k}>{cell(k,i)}</div>)}
        </div>)}
      </div>
      <div className="lf-tools">
        {factorKinds.map(kind=>different(factorKey(kind,id))&&<button type="button" key={kind} disabled={busy}
          onClick={()=>{
            if(window.confirm('Replace the '+factorLabels[kind]+' schedule for '+label+' with its year 1 setting?'))
              apply(kind,years[0][factorKey(kind,id)]??null);
          }}>Use year 1 {kind==='om_factor'?'O&M':'replacement'} for all years</button>)}
        <button type="button" disabled={errors} onClick={()=>setOpen(false)}>Done</button>
      </div>
    </div>}
  </div>;
}

export default function ComponentFactors(props:Props){
  const {project:p}=props;
  const rows=factorRows(p);
  return <section className="annualitem lifecycle-factors" id={fieldId('component-factors')} tabIndex={-1} aria-label="O&M and replacement factors">
    <h3>Optional yearly O&amp;M and replacement adjustments</h3>
    <p><b>These are not the base costs.</b> First enter the maintenance and replacement amounts under <b>Operation &amp; lifecycle costs</b>. The factors here multiply those original amounts over the economic life. If nothing changes over time, keep a factor of <b>1</b>. For each component, enter a multiplier or leave it blank to use the default shown in grey.
      A component value replaces the default. Use <b>1</b> for the base cost, <b>1.03</b> for a 3% increase or <b>0</b> for no cost.</p>
    <div className="lf-head lf-row" aria-hidden="true">
      <span>Component</span><span>O&amp;M factor</span><span>Replacement factor</span>
    </div>
    <FactorRow id="" label="Default" {...props}/>
    {rows.map(row=><FactorRow {...props} key={row.id} {...row}/>)}
    {!rows.length&&<p>Select equipment in Project setup to set its individual factors.</p>}
    <p className="lf-note">Values apply to all years unless you choose <b>By year</b>. Replacement costs apply only in scheduled replacement years.
      {p.settings.use_bau?' The same factors apply to the project and its baseline, each using its own costs.':''}</p>
    {p.settings.om_mode==='ADV itemized'&&<p className="lf-note">PV monitoring uses the solar factor. Repairs follow each component’s share of costs. Shared staffing, billing and unallocated repairs use the default.</p>}
  </section>;
}
