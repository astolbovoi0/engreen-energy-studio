'use client';
import {useMemo,useState} from 'react';
import {fieldId} from './workflow';
import {growthChangeWouldReplaceData,profileMetrics} from './demand-plan';
import {applyGrandTotal,interpolationIssue,planGrandTotal} from './grand-total';
import {withConfiguration} from './system-options';
import {applyEntries,previewEntries,readTotal,forecastCounts,type CountChoice,type Unit,type Endpoints} from './grand-total-entry';
import './grand-total.css';

type D=Record<string,any>;
type Props={project:D,change:(next:D)=>void,busy:boolean};
type Setup=Props&{engine:(type:string,payload:D,file?:ArrayBuffer)=>Promise<any>,onUsers:()=>void};
type Year={year:number,name:string,energy:number,peak:number};
type Mode='Excel workbook'|'Paste values'|'Saved profiles';
const modes:Mode[]=['Excel workbook','Paste values','Saved profiles'];
const fmt=(v:number)=>Number.isFinite(v)?v.toLocaleString('en-GB',{maximumFractionDigits:2}):'—';
const message=(e:unknown)=>String((e as Error)?.message||e).split('ValueError: ').at(-1)?.trim()||'Check the supplied profiles.';

function Summary({years,reference,period=false}:{years:Year[],reference?:(number|null)[],period?:boolean}){
  const compared=Array.isArray(reference)&&reference.some(n=>Number(n)>0);
  const ref=(i:number)=>i===0?reference?.[0]:i===4?reference?.[1]:null;
  const different=years.some((y,i)=>ref(i)!=null&&Math.abs(Number(ref(i))-y.energy)>.01);
  const high=Math.max(...years.map(y=>y.energy),1);
  return <div className="gt-summary">
    <div className="tablewrap"><table><thead><tr><th>Year</th><th>Profile mix</th><th>{period?'Period':'Annual'} kWh</th><th>Peak kW</th>{compared&&<th>Workbook kWh/year</th>}</tr></thead>
      <tbody>{years.map((y,i)=><tr key={y.year}><th>{y.year}{i===4?' · Sizing':''}</th>
        <td>{i===0||i===4?'Year '+y.year+' input':(100-i*25)+'% Y1 + '+i*25+'% Y5'}</td>
        <td><span className="gt-value"><span aria-hidden="true" style={{width:100*y.energy/high+'%'}}/>{fmt(y.energy)}</span></td>
        <td>{fmt(y.peak)}</td>{compared&&<td>{ref(i)!=null?fmt(Number(ref(i))):'—'}</td>}</tr>)}</tbody>
    </table></div>
    {different&&<p className="gt-warning" role="status"><b>The yearly totals differ.</b> A repeated day includes every load every day. The workbook may use fewer operating days for some customers. Dispatch uses the hourly values as supplied, with no scaling. Supply annual profiles to model actual days of operation.</p>}
  </div>;
}

function unlink({project,change}:Props){
  const next={...project};
  delete next.grand_total;
  change(next);
}

export function GrandTotalSummary(props:Props&{onEdit:()=>void}){
  const {project:p,busy,onEdit}=props;
  const issue=useMemo(()=>interpolationIssue(p),[p.profiles,p.years,p.settings.step,p.settings.growth_enabled,p.grand_total]);
  const metrics=useMemo(()=>profileMetrics(p),[p.profiles,p.settings.step,p.settings.period_mode]);
  const years=p.years.slice(0,5).map((row:D,i:number)=>({year:i+1,name:row.profile,...metrics.get(row.profile)}));
  return <section className="gt-panel" id={fieldId('growth_plan')} tabIndex={-1}>
    <h3>Grand Total · five-year demand</h3>
    {issue?<p role="alert" className="gt-warning">{issue}</p>:<>
      <p>Year 1 uses <b>{p.grand_total.first}</b>. Year 5 uses <b>{p.grand_total.last}</b> for sizing{p.years.length>5?' and repeats through year '+p.years.length:''}.</p>
      <Summary years={years} reference={p.grand_total.reference}/>
    </>}
    <div className="actions"><button disabled={busy} onClick={onEdit}>Edit Grand Total profiles</button>
      <button disabled={busy} onClick={()=>unlink(props)}>Keep profiles and edit years separately</button></div>
  </section>;
}

export default function GrandTotalSetup(props:Setup){
  const {project:p,change,busy,engine,onUsers}=props,link=p.grand_total;
  const [editing,setEditing]=useState(false);
  const [mode,setMode]=useState<Mode>(link?'Saved profiles':'Excel workbook');
  const [first,setFirst]=useState(''),[last,setLast]=useState('');
  const [a,setA]=useState<string>(typeof link?.first==='string'?link.first:''),[b,setB]=useState<string>(typeof link?.last==='string'?link.last:'');
  const [unit,setUnit]=useState<Unit>('kW'),[decimal,setDecimal]=useState<'.'|','>('.');
  const [calendar,setCalendar]=useState(String(p.settings.operation_year||link?.calendar||new Date().getFullYear()));
  const [book,setBook]=useState<D>(),[reading,setReading]=useState(false),[error,setError]=useState('');
  const [forecast,setForecast]=useState<D>(),[choice,setChoice]=useState<CountChoice>('Keep');
  const [countsError,setCountsError]=useState('');
  const counts=mode==='Excel workbook'&&forecast?forecastCounts(forecast,choice):undefined;
  const [repeat,setRepeat]=useState(false);
  const disabled=busy||reading;
  const stored=mode==='Saved profiles',excel=mode==='Excel workbook';
  const issue=useMemo(()=>interpolationIssue(p),[p.profiles,p.years,p.settings.step,p.settings.growth_enabled,link]);
  const names=useMemo(()=>Array.from(new Set<string>(p.profiles.map((r:D)=>String(r.profile||'')).filter(Boolean)))
    .filter(name=>!Array.isArray(link?.names)||!link.names.slice(1,4).includes(name)),[p.profiles,link]);
  const preview=useMemo(()=>{
    if(!editing)return;
    try{
      if(stored){
        if(!a||!b)return;
        const plan=planGrandTotal(p,a,b);
        const hours=plan.step*plan.intervals;
        if(p.settings.period_mode==='Full year'&&hours<8760)throw new Error('Extend each short profile below or choose Annualize sample in Project setup. You can also paste two daily rows here to repeat them.');
        const annual=p.settings.period_mode==='Annualize sample';
        return {plan:{...plan,years:plan.years.map(y=>({...y,energy:annual?y.energy*8760/hours:y.energy})),
          daily:false,days:0,warnings:annual?[...plan.warnings.filter(w=>!w.startsWith('Energy covers only')),'This preview scales the sample to 8,760 hours. Service constraints apply to the supplied intervals only.']:plan.warnings},data:undefined};
      }
      if(excel?!book:(!first||!last))return;
      const data:Endpoints=excel?{first:book!.first,last:book!.last,unit:'Wh',year:Number(calendar),reference:book!.reference,variant:book!.variant,rows:book!.rows}:
        {first:readTotal(first,decimal,1),last:readTotal(last,decimal,5),unit,year:Number(calendar)};
      return {plan:previewEntries(p,data),data};
    }catch(e){return {problem:message(e)};}
  },[editing,p,stored,a,b,excel,book,first,last,decimal,unit,calendar]);
  const plan=preview?.plan;
  function reset(){setRepeat(false);setError('');}
  async function open(file:File){
    setReading(true);setBook(undefined);setForecast(undefined);setChoice('Keep');setCountsError('');reset();
    try{
      const result=await engine('grand_total_preview',{},await file.arrayBuffer());
      setBook({...result,file});
      if(result.operation_year&&!p.settings.operation_year)setCalendar(String(result.operation_year));
    }catch(e){setError(message(e));}finally{setReading(false);}
  }
  async function readForecast(){
    if(!book?.file||disabled)return;
    setReading(true);setCountsError('');
    try{
      const values=await engine('demand_preview',{},await book.file.arrayBuffer());
      forecastCounts(values,'Workbook');
      setForecast(values);
    }catch(e){setCountsError(message(e));}finally{setReading(false);}
  }
  function apply(){
    if(!plan||disabled||plan.daily&&!repeat)return;
    const warnings=[];
    if(counts&&(p.demand_plan||p.configuration?.demand_categories))warnings.push('Replace the consumer table, including its allocations and prices, with counts only?');
    if(growthChangeWouldReplaceData(p))warnings.push('Values after year 5 will repeat year 5 for demand, connected users and energy allocation. Tariffs stay separate.');
    if(link)warnings.push('Replace the calculated demand in years 2–4 with the new interpolation? Existing source profiles are kept.');
    else if(p.profiles.length)warnings.push('Use this new schedule for every year? Your original profiles are kept.');
    if(warnings.length&&!window.confirm(warnings.join('\n')))return;
    try{
      const next=preview.data?applyEntries(p,preview.data,repeat):applyGrandTotal(p,a,b);
      if(!preview.data&&link&&link.first===a&&link.last===b)next.grand_total={...link,...next.grand_total};
      if(counts){
        next.demand_plan=counts.plan;
        next.configuration={...withConfiguration(p).configuration,demand_categories:true};
        next.sources=[...(p.sources||[]),{kind:'Connected users',sheet:'Output for BusPlan',method:choice,calendar:forecast?.calendar,warnings:forecast?.warnings}];
      }
      setForecast(undefined);setChoice('Keep');setCountsError('');
      setA(next.grand_total.first);setB(next.grand_total.last);setMode('Saved profiles');
      setEditing(false);setFirst('');setLast('');setBook(undefined);reset();change(next);
    }catch(e){setError(message(e));}
  }
  if(p.years.length<5&&!link)return null;
  return <section className="card gt-panel" id={fieldId('grand_total')} tabIndex={-1}>
    <div className="gt-title"><div><span className="eyebrow">DEMAND GROWTH</span><h2>Grand Total · years 1 and 5</h2></div>
      {link&&!issue&&<span className="gt-active">5 profiles linked</span>}</div>
    <p>Use the total load of all customers. Each interval moves in four equal steps from year 1 to year 5. Year 5 sets the design load{p.years.length>5?' and repeats through year '+p.years.length:''}.</p>
    {issue&&<p className="gt-warning" role="alert">{issue}</p>}
    {!editing&&<>
      {link&&!issue&&<p><b>{link.first}</b> to <b>{link.last}</b>{link.repeat_days?' · Daily inputs repeated for '+link.repeat_days+' days':''}. Customer counts can be added separately.</p>}
      <div className="actions">
        {link&&!issue&&<button className="primary" disabled={disabled} onClick={onUsers}>Review years and consumer mix</button>}
        <button disabled={disabled} onClick={()=>{setEditing(true);reset()}}>{link?'Review or update interpolation':'Set up two Grand Totals'}</button>
        {link&&<button disabled={disabled} onClick={()=>unlink(props)}>Keep profiles and edit years separately</button>}
      </div></>}
    {editing&&<>
      <div className="gt-choices" role="group" aria-label="Source of Grand Totals">{modes.map(x=><button key={x} type="button" aria-pressed={x===mode} disabled={disabled} onClick={()=>{setMode(x);reset()}}>{x}</button>)}</div>
      {excel?<><p>Choose a workbook with <b>Load profile RECAP</b> to preview the two selected hourly Grand Totals, calendar year and reference totals.</p>
        <label className="field"><span>Grand Total workbook</span><input type="file" disabled={disabled} accept=".xlsx,.xlsm" onChange={e=>{const f=e.target.files?.[0];e.target.value='';if(f)void open(f)}}/></label>
        {reading&&<p role="status">{book?'Reading active users…':'Reading the two daily profiles…'}</p>}
        {book&&<p role="status">{book.variant} profiles selected in Supply!AG1 · G{book.rows[0]}:AD{book.rows[0]} and G{book.rows[1]}:AD{book.rows[1]} · Wh per hour converted to kW.</p>}</>:
      stored?<>{names.length<2?<p>Import at least two named profiles below, or paste your values here. The two calendars must have matching dates, times and interval lengths.</p>:
        <div className="gt-grid">{[1,5].map(i=><label key={i} className="field"><span>Year {i} profile</span><select disabled={disabled} value={i===1?a:b} onChange={e=>{(i===1?setA:setB)(e.target.value);reset()}}>
          <option value="">Choose a profile</option>{names.map(name=><option key={name} value={name}>{name}</option>)}</select></label>)}</div>}</>:
      <><p>Copy one row or column per year from Excel, without labels. Start at midnight. Enter one day or a full year from 1 January, with 15, 30 or 60 minute intervals.</p>
        <div className="gt-grid">
          <label className="field"><span>Unit of both rows</span><select disabled={disabled} value={unit} onChange={e=>{setUnit(e.target.value as Unit);reset()}}>
            <option value="kW">kW · average power</option><option value="Wh">Wh per interval</option><option value="kWh">kWh per interval</option></select></label>
          <label className="field"><span>Decimal separator</span><select disabled={disabled} value={decimal} onChange={e=>{setDecimal(e.target.value as '.'|',');reset()}}>
            <option value=".">Point · 1,234.56</option><option value=",">Comma · 1.234,56</option></select></label>
          {[1,5].map(i=><label className="field" key={i}><span>Year {i} · Grand Total</span><textarea rows={3} value={i===1?first:last} disabled={disabled} onChange={e=>{(i===1?setFirst:setLast)(e.target.value);reset()}} placeholder="Paste values from Excel"/></label>)}
        </div></>}
      {!stored&&(!excel||book)&&<label className="field gt-calendar"><span>Shared reference calendar year</span><input type="number" min={1900} max={9900} value={calendar} onChange={e=>{setCalendar(e.target.value);reset()}} disabled={disabled}/></label>}
      {preview?.problem&&<p className="gt-warning" role="alert">{preview.problem}</p>}
      {plan&&<>
        <h3>Preview · {fmt(plan.intervals)} intervals per input · {plan.step*60} minutes</h3>
        {plan.daily&&<p>Projected annual energy assumes the same day for all {plan.days} days of {calendar}, including weekends.</p>}
        <Summary years={plan.years} reference={preview.data?.reference||(stored&&link?.first===a&&link.last===b?link.reference:undefined)}/>
        {plan.warnings.map(w=><p className="gt-warning" key={w}>{w}</p>)}
        {excel&&book&&p.settings.revenue_mode!=='Retail and export'&&<div className="gt-users">
          <h3>Consumer mix · optional</h3>
          {!forecast?<><p>Have an Output for BusPlan sheet? Preview the connected users in this workbook, or enter them later. Counts do not change the load.</p>
            <button type="button" disabled={disabled} onClick={readForecast}>Read users from this workbook</button>
            {countsError&&<p className="gt-warning" role="alert">{countsError} You can still apply the Grand Totals and add users manually.</p>}</>:
          <><label className="field"><span>Connected users by customer type</span>
            <select disabled={disabled} value={choice} onChange={e=>setChoice(e.target.value as CountChoice)}>
              <option value="Keep">Keep current settings or add users later</option>
              <option value="Interpolate">Interpolate users from years 1 and 5</option>
              <option value="Workbook">Use all five counts from the workbook</option>
            </select></label>
            <p>Workbook totals · {forecast.counts.map(fmt).join(' → ')} users</p>
            {counts&&<><div className="tablewrap"><table><thead><tr><th>Customer type</th>{[1,2,3,4,5].map(i=><th key={i}>Year {i}</th>)}</tr></thead>
              <tbody>{counts.plan.categories.map(row=><tr key={row.name}><th>{row.name}</th>{row.users.map((v,i)=><td key={i}>{v}</td>)}</tr>)}</tbody>
              <tfoot><tr><th>Active users</th>{counts.totals.map((n,i)=><td key={i}>{n}</td>)}</tr></tfoot></table></div>
              <p>{choice==='Interpolate'?'Each customer type rounds to the nearest whole user. ':''}Only counts are imported. Review opening connections before adding sales or fees.</p>
              {forecast.warnings.filter((w:string)=>!w.startsWith('Years 2–4 match')).map((w:string)=><p key={w} className="gt-warning">Workbook · {w}</p>)}</>}
          </>}
        </div>}
        {plan.daily&&<label className="toggle gt-accept"><input type="checkbox" checked={repeat} disabled={disabled} onChange={e=>setRepeat(e.target.checked)}/>Repeat each daily profile across all {plan.days} days and use the full calendar for dispatch.</label>}
        {preview.data&&<p>The study will use full years at {plan.step*60} minutes starting on 1 January {calendar}.{p.settings.operation_year&&p.settings.operation_year!==Number(calendar)?' Financial reporting still starts in '+p.settings.operation_year+'.':''}</p>}
      </>}
      {error&&<p className="gt-warning" role="alert">{error}</p>}
      <div className="actions"><button className="primary" disabled={!plan||disabled||plan.daily&&!repeat} onClick={apply}>{link?'Update five profiles':'Apply five profiles'}</button>
        <button disabled={disabled} onClick={()=>{setEditing(false);setChoice('Keep');reset()}}>Cancel</button></div>
    </>}
  </section>;
}
