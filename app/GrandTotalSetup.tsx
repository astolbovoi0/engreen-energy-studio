'use client';
import {useMemo,useState} from 'react';
import {fieldId} from './workflow';
import {growthChangeWouldReplaceData,profileMetrics} from './demand-plan';
import {applyGrandTotal,interpolationIssue,planGrandTotal} from './grand-total';
import {applyEntries,previewEntries,annualValues,splitAnnualTable,type Unit,type AnnualInputs} from './grand-total-entry';
import './grand-total.css';

type D=Record<string,any>;
type Props={project:D,change:(next:D)=>void,busy:boolean};
type Setup=Props&{engine:(type:string,payload:D,file?:ArrayBuffer)=>Promise<any>,onUsers:()=>void};
type Year={year:number,name:string,energy:number,peak:number};
type Mode='Excel workbook'|'Paste values'|'Project profiles';
const modes:Mode[]=['Excel workbook','Paste values','Project profiles'];
const fmt=(v:number)=>Number.isFinite(v)?v.toLocaleString('en-GB',{maximumFractionDigits:2}):'—';
const message=(e:unknown)=>String((e as Error)?.message||e).split('ValueError: ').at(-1)?.trim()||'Check the supplied profiles.';
const all=[1,2,3,4,5],empty=()=>all.map(()=>'');
const flags=(link?:D):boolean[]=>Array.isArray(link?.supplied)?link.supplied:[true,false,false,false,true];
const sources=(link?:D)=>all.map((y,i)=>flags(link)[i]&&typeof link?.names?.[i]==='string'?link.names[i]:'');
const middle=(names:string[])=>names.slice(1,4).map(name=>name||null);

function Summary({years,supplied}:{years:Year[],supplied:boolean[]}){
  const high=Math.max(...years.map(y=>y.energy),1);
  return <div className="gt-summary">
    <div className="tablewrap"><table><thead><tr><th>Year</th><th>Source</th><th>Annual kWh</th><th>Peak kW</th></tr></thead>
      <tbody>{years.map((y,i)=>{
        const left=supplied.slice(0,i).lastIndexOf(true)+1,right=supplied.indexOf(true,i+1)+1;
        return <tr key={y.year}><th scope="row">{y.year}{i===4?' · Growth reference':''}</th>
          <td>{supplied[i]?<span className="gt-origin">Supplied</span>:<span className="gt-derived">Interpolated · Y{left} and Y{right}</span>}</td>
          <td><span className="gt-value"><span aria-hidden="true" style={{width:100*y.energy/high+'%'}}/>{fmt(y.energy)}</span></td>
          <td>{fmt(y.peak)}</td></tr>;
      })}</tbody>
    </table></div>
  </div>;
}

export function GrowthAfterFive({project:p,change,busy}:Props){
  const v=p.settings.post_growth_pct,life=p.years.length;
  if(!p.settings.growth_enabled||life<=5)return null;
  const pct=v===undefined?0:v,final=(1+Number(pct)/100)**(life-5);
  const valid=pct!=null&&Number.isFinite(final)&&pct>=0;
  return <section className="gt-growth">
    <div><h3>Demand after year 5</h3>
      <p>{!valid?'Enter zero or a positive percentage.':Number(pct)===0?'Year 5 demand repeats through year '+life+'.':
        'Demand grows from year 6. Year '+life+' uses '+fmt(final*100)+'% of year 5 demand.'}</p>
      <p>{p.settings.estimate_energy&&life>6?<>Growth compounds on the year 5 profile, including critical loads, to determine year {life}. Demand in between follows a straight line.</>:'The rate compounds annually on the year 5 profile, including critical loads.'} Sizing stays in year 5. User counts and tariffs stay separate.</p></div>
    <label className="field"><span>Annual demand growth (%)</span>
      <input type="number" step="any" min="0" id={fieldId('settings.post_growth_pct')} aria-invalid={!valid} value={pct??''} disabled={busy}
        onChange={e=>change({...p,settings:{...p.settings,post_growth_pct:e.target.value===''?null:Number(e.target.value),inputs_reviewed:false}})}/></label>
  </section>;
}

function unlink({project,change}:Props){
  const next={...project};
  delete next.grand_total;
  change(next);
}
function useIssue(p:D){
  return useMemo(()=>interpolationIssue(p),[p.profiles,p.years,p.settings.step,p.settings.period_mode,p.settings.growth_enabled,p.grand_total]);
}
export function GrandTotalSummary(props:Props&{onEdit:()=>void}){
  const {project:p,busy,onEdit}=props;
  const issue=useIssue(p);
  const metrics=useMemo(()=>profileMetrics(p),[p.profiles,p.settings.step,p.settings.period_mode,p.settings.priority_mode]);
  const years=p.years.slice(0,5).map((row:D,i:number)=>({year:i+1,name:row.profile,...metrics.get(row.profile)}));
  return <section className="gt-panel" id={fieldId('growth_plan')} tabIndex={-1}>
    <h3>Grand Total · annual demand</h3>
    {issue?<p role="alert" className="gt-warning">{issue}</p>:<>
      <p>The plant is installed from the start. The year 5 profile anchors subsequent growth. {p.settings.estimate_energy&&p.years.length>6?<>Dispatch is simulated for years 1–5 and {p.years.length}. Annual energy totals in between are interpolated.</>:'Dispatch follows each year’s demand.'}</p>
      {p.grand_total.repeat_days&&<p className="gt-warning">This saved schedule was built by repeating daily inputs. The previous values are retained. Import annual profiles to replace it.</p>}
      <Summary years={years} supplied={flags(p.grand_total)}/>
    </>}
    <div className="actions"><button disabled={busy} onClick={onEdit}>Edit annual profiles</button>
      <button disabled={busy} onClick={()=>unlink(props)}>Keep profiles and edit years separately</button></div>
  </section>;
}

export default function GrandTotalSetup(props:Setup){
  const {project:p,change,busy,engine,onUsers}=props,link=p.grand_total;
  const [editing,setEditing]=useState(false);
  const [mode,setMode]=useState<Mode>(link?'Project profiles':'Excel workbook');
  const [texts,setTexts]=useState<string[]>(empty),[chosen,setChosen]=useState<string[]>(()=>sources(link));
  const [unit,setUnit]=useState<Unit>('kW'),[decimal,setDecimal]=useState<'.'|','>('.');
  const [calendar,setCalendar]=useState(String(link?.calendar||p.settings.operation_year||new Date().getFullYear()));
  const [templateStep,setTemplateStep]=useState(Number(p.settings.step)||1);
  const [book,setBook]=useState<D>(),[working,setWorking]=useState(''),[error,setError]=useState('');
  const disabled=busy||Boolean(working);
  const stored=mode==='Project profiles',excel=mode==='Excel workbook';
  const issue=useIssue(p);
  const names=useMemo(()=>Array.from(new Set<string>(p.profiles.map((r:D)=>String(r.profile||'')).filter(Boolean)))
    .filter(name=>!Array.isArray(link?.names)||!link.names.some((n:string,i:number)=>n===name&&!flags(link)[i])),[p.profiles,link]);
  const preview=useMemo(()=>{
    if(!editing)return;
    try{
      if(stored){
        if(!chosen[0]||!chosen[4])return;
        return {plan:planGrandTotal(p,chosen[0],chosen[4],middle(chosen)),data:undefined};
      }
      if(excel?!book:(!texts[0].trim()||!texts[4].trim()))return;
      const data:AnnualInputs={values:excel?book!.values:annualValues(texts,decimal),unit,year:Number(excel&&book?.year?book.year:calendar)};
      return {plan:previewEntries(p,data),data};
    }catch(e){return {problem:message(e)};}
  },[editing,p,stored,chosen,excel,book,texts,decimal,unit,calendar]);
  const plan=preview?.plan;
  const filled=plan?.supplied.filter(Boolean).length||0;
  function update(i:number,value:string){
    const next=(stored?chosen:texts).slice();
    next[i]=value;
    (stored?setChosen:setTexts)(next);setError('');
  }
  async function open(file:File){
    setWorking('Checking annual profiles…');setBook(undefined);setError('');
    try{
      const result=await engine('grand_total_preview',{},await file.arrayBuffer());
      setBook({...result,filename:file.name});
      if(result.year)setCalendar(String(result.year));
    }catch(e){setError(message(e));}finally{setWorking('');}
  }
  async function template(){
    setWorking('Creating the annual template…');setError('');
    try{
      const data=await engine('grand_total_template',{year:Number(calendar),step:templateStep});
      const url=URL.createObjectURL(new Blob([Uint8Array.from(atob(data.xlsx),c=>c.charCodeAt(0))],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}));
      const a=document.createElement('a');a.href=url;a.download='Engreen_Annual_Profiles_'+calendar+'_'+(templateStep*60)+'min.xlsx';a.click();setTimeout(()=>URL.revokeObjectURL(url),30000);
    }catch(e){setError(message(e));}finally{setWorking('');}
  }
  function apply(){
    if(!plan||disabled||error)return;
    const warnings=[];
    if(growthChangeWouldReplaceData(p))warnings.push('Use year 5 as the basis for later demand, user counts and energy allocation? Tariffs stay separate.');
    if(link||p.profiles.length){
      const lost=link?all.filter((y,i)=>flags(link)[i]&&!plan.supplied[i]):[];
      if(lost.length)warnings.push('Previously supplied years '+lost.join(', ')+' will now be interpolated. Original profiles remain available.');
      warnings.push('Use this annual schedule? The supplied profiles will be kept. Only years marked as interpolated will be calculated.');
    }
    if(warnings.length&&!window.confirm(warnings.join('\n')))return;
    try{
      const next=preview.data?applyEntries(p,preview.data):applyGrandTotal(p,chosen[0],chosen[4],middle(chosen));
      if(!preview.data&&link&&sources(link).every((v,i)=>v===chosen[i]))next.grand_total={...link,...next.grand_total};
      setChosen(sources(next.grand_total));setMode('Project profiles');
      setEditing(false);setTexts(empty());setBook(undefined);setError('');change(next);
    }catch(e){setError(message(e));}
  }
  if(p.years.length<5&&!link)return null;
  const suppliedNow=link?flags(link).filter(Boolean).length:0;
  return <section className="card gt-panel" id={fieldId('grand_total')} tabIndex={-1}>
    <div className="gt-title"><div><span className="eyebrow">DEMAND GROWTH</span><h2>Annual Grand Total profiles</h2></div>
      {link&&!issue&&<span className="gt-active">{suppliedNow} supplied · {5-suppliedNow} interpolated</span>}</div>
    <p><b>Use this only when demand changes over the first five years.</b> Here you enter an entire annual load curve for year 1 and year 5 (e.g. 8,760 hourly values per year). Years 2, 3 and 4 are optional: if absent, their hourly load values are interpolated between the supplied years. Year 5 is the reference for later demand. If you have just one annual load profile for the entire project, select <b>One annual profile, repeated</b> in Project setup instead.</p>
    {issue&&<p className="gt-warning" role="alert">{issue}</p>}
    {!editing&&<>
      {link?.repeat_days&&<p className="gt-warning">This project still uses previously repeated daily profiles. Update the schedule with your prepared annual data when available.</p>}
      <div className="actions">
        {link&&!issue&&<button className="primary" disabled={disabled} onClick={onUsers}>Review years and consumer mix</button>}
        <button disabled={disabled} onClick={()=>{setEditing(true);setError('');setChosen(sources(link));}}>{link?'Update annual profiles':'Add annual profiles'}</button>
        {link&&<button disabled={disabled} onClick={()=>unlink(props)}>Keep profiles and edit years separately</button>}
      </div></>}
    {editing&&<>
      <div className="gt-choices" role="group" aria-label="Annual profile input">{modes.map(x=><button key={x} type="button" aria-pressed={x===mode} disabled={disabled} onClick={()=>{setMode(x);setError('')}}>{x}</button>)}</div>
      {excel&&<>
        <p>Use one column per year in the <b>Grand Total</b> sheet. Include the year headings and, optionally, a Timestamp column. Leave a whole column blank to interpolate it.</p>
        <details className="gt-template"><summary>Download the annual Excel template</summary>
          <p>Use one reference calendar for all five columns. Each row starts at the local interval time. Paste values only, including zeros.</p>
          <div className="gt-grid"><label className="field"><span>Template year</span><input type="number" min={1900} max={9900} value={calendar} onChange={e=>{setCalendar(e.target.value);setError('')}} disabled={disabled}/></label>
            <label className="field"><span>Interval length</span><select value={templateStep} disabled={disabled} onChange={e=>{setTemplateStep(Number(e.target.value));setError('')}}>
              {[1,.5,.25].map(step=><option key={step} value={step}>{step*60} minutes</option>)}</select></label>
          </div>
          <button type="button" onClick={template} disabled={disabled}>Download annual template</button></details>
        <label className="field"><span>Annual profiles workbook</span><input type="file" disabled={disabled} accept=".xlsx,.xlsm" onChange={e=>{const f=e.target.files?.[0];e.target.value='';if(f)void open(f)}}/></label>
        {book&&<p role="status">{book.filename} · {book.days} days{book.year?' · '+book.year:''} · {book.step*60} minutes</p>}
      </>}
      {!stored&&(!excel||book)&&<div className="gt-grid gt-settings">
        <label className="field"><span>Unit of all supplied values</span><select disabled={disabled} value={unit} onChange={e=>{setUnit(e.target.value as Unit);setError('')}}>
          <option value="kW">kW · average power</option><option value="kWh">kWh per interval</option><option value="Wh">Wh per interval</option></select></label>
        {(!excel||!book?.year)&&<label className="field"><span>Shared reference calendar year</span><input type="number" min={1900} max={9900} value={calendar} onChange={e=>{setCalendar(e.target.value);setError('')}} disabled={disabled}/></label>}
        {!excel&&<label className="field"><span>Decimal separator</span><select disabled={disabled} value={decimal} onChange={e=>{setDecimal(e.target.value as '.'|',');setError('')}}>
          <option value=".">Point · 1,234.56</option><option value=",">Comma · 1.234,56</option></select></label>}
      </div>}
      {!excel&&<>
        {stored?<p>Select annual profiles already in this project. {names.length<2?'Import the profiles below first, or choose Excel workbook or Paste values.':'All dates and intervals must align.'}</p>:
          <p>Paste one column per year, starting on 1 January at midnight. To paste a table into Year 1, copy the Year headings with the values, without timestamps. Use 8,760 hourly values for a standard year or the equivalent at 15 or 30 minutes.</p>}
        <div className="gt-sources">{all.map((y,i)=>{
          const required=i===0||i===4,value=stored?chosen[i]:texts[i];
          return <div key={i} className="gt-input">
            <label htmlFor={'annual-source-'+y}>Year {y}<small>{required?'Required':'Optional'}</small></label>
            {stored?<select id={'annual-source-'+y} value={value} disabled={disabled} onChange={e=>update(i,e.target.value)}>
              <option value="">{required?'Choose a profile':'Interpolate'}</option>{names.map(name=><option key={name} value={name}>{name}</option>)}</select>:
              <textarea id={'annual-source-'+y} aria-label={'Year '+y+' annual values'} rows={1} value={value} disabled={disabled} spellCheck={false} placeholder={required?'Paste annual values':'Leave empty to interpolate'} onChange={e=>update(i,e.target.value)}
                onPaste={e=>{
                  const t=e.clipboardData.getData('text/plain');
                  if(!/[\t;]/.test(t)||!t.trim().includes('\n'))return;
                  e.preventDefault();
                  if(i!==0){setError('Paste a table into Year 1, or copy a single column here.');return;}
                  try{
                    const columns=splitAnnualTable(t);
                    if(texts.some(t=>t.trim())&&!window.confirm('Replace the current pasted inputs with this table?'))return;
                    setTexts(columns);setError('');
                  }catch(problem){setError(message(problem));}
                }}/>}
            {value?<button disabled={disabled} type="button" aria-label={'Clear year '+y} onClick={()=>update(i,'')}>Clear</button>:
              <span>{required?'Awaiting input':'Interpolate'}</span>}
          </div>;
        })}</div></>}
      {working&&<p role="status">{working}</p>}
      {(error||preview?.problem)&&<p className="gt-warning" role="alert">{error||preview?.problem}</p>}
      {plan&&!error&&<>
        <h3>Preview · {fmt(plan.intervals)} intervals per year · {plan.step*60} minutes</h3>
        <Summary years={plan.years} supplied={plan.supplied}/>
        <p role="status">{filled===5?'All five profiles are supplied. No interpolation is needed.':filled+' supplied · '+(5-filled)+' interpolated.'} All supplied values are used at their original intervals.</p>
        {plan.warnings.map(w=><p className="gt-warning" key={w}>{w}</p>)}
        {preview.data&&<p>Full calendar from 1 January {preview.data.year}.{p.settings.operation_year&&p.settings.operation_year!==preview.data.year?' Financial reporting starts in '+p.settings.operation_year+'.':''}</p>}
      </>}
      <div className="actions"><button className="primary" disabled={!plan||disabled||!!error} onClick={apply}>Apply annual profiles</button>
        <button disabled={disabled} onClick={()=>{setEditing(false);setTexts(empty());setBook(undefined);setError('')}}>Cancel</button></div>
    </>}
  </section>;
}
