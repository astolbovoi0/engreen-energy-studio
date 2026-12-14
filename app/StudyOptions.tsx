'use client';
import InfoPopover from './InfoPopover';
import {useState} from 'react';
import {fieldId} from './workflow';
import {estimatesActive} from './simulation-pathways';
import {forecastCounts} from './grand-total-entry';
import {setGrowthMode,normalizedDemandPlan} from './demand-plan';
import {gateEnabled,withConfiguration} from './system-options';
type D=Record<string,any>;
type Props={project:D,change:(project:D)=>void,busy:boolean};
const fmt=(v:number)=>v.toLocaleString('en-GB',{maximumFractionDigits:2});
export function ForecastImport({project:p,change,busy,engine}:Props&{engine:(action:string,payload:D,file?:ArrayBuffer)=>Promise<any>}){
  const [data,setData]=useState<D>(),[error,setError]=useState(''),[reading,setReading]=useState(false),[ok,setOK]=useState(false);
  const retail=p.settings.revenue_mode==='Retail and export';
  const [selection,setSelection]=useState<'All'|'Workbook'|'Interpolate'>(p.demand_plan?.basis==='Users'&&!retail?'Workbook':'All');
  const counts=data&&!retail&&selection!=='All'&&data.plan?.categories?.length?forecastCounts(data,selection):undefined;
  async function load(file:File){
    setError('');setData(undefined);setReading(true);setOK(false);
    try{setData(await engine('demand_preview',{},await file.arrayBuffer()));}
    catch(e){setError(String(e));}finally{setReading(false);}
  }
  function apply(){
    if(!data||busy||!ok)return;
    const next=setGrowthMode({...p,demand_plan:counts?.plan||data.plan},true);
    next.configuration={...withConfiguration(p).configuration,demand_categories:true};
    next.settings={...next.settings,...(counts?{}:{operation_year:data.calendar[0]}),inputs_reviewed:false};
    next.demand_plan=normalizedDemandPlan(next);
    next.sources=[...(p.sources||[]),{kind:'Annual demand forecast',mode:counts?selection:'All',sheet:'Output for BusPlan',calendar:data.calendar,warnings:data.warnings}];
    change(next);setData(undefined);setOK(false);
  }
  return <details className="forecast-import"><summary>Import connected users and annual kWh from Excel</summary>
    <p>Choose a workbook with an <b>Output for BusPlan</b> sheet. Read the five-year forecast locally. For other layouts, paste rows into the category table.</p>
    <input aria-label="Forecast workbook" type="file" accept=".xlsx,.xlsm" disabled={busy||reading} onChange={e=>{const f=e.target.files?.[0];e.target.value='';if(f)void load(f)}}/>
    {reading&&<p role="status">Reading the forecast…</p>}{error&&<p role="alert">{error}</p>}
    {data&&<><h3>Check connected users and annual energy</h3><div className="tablewrap"><table><thead><tr><th>Type</th>{data.calendar.map((year:number)=><th key={year}>{year}</th>)}</tr></thead>
    <tbody>{[...data.plan.categories,{name:'Total',users:data.counts,energy:data.energy}].map((c:D,i:number)=><tr key={i}><th>{c.name}</th>{c.users.map((n:number,j:number)=><td key={j}><b>{fmt(n)} users</b><br/>{fmt(c.energy[j])} kWh</td>)}</tr>)}</tbody></table></div>
    {data.warnings.map((w:string)=><p key={w} role="alert"><b>Check</b> · {w}</p>)}
    {!retail&&<label className="field"><span>Import into the consumer mix</span><select value={selection} onChange={e=>{setSelection(e.target.value as typeof selection);setOK(false)}} disabled={busy}>
      <option value="Workbook">Active connections as supplied</option>
      <option value="Interpolate">Interpolate connections between years 1 and 5</option>
      <option value="All">Active connections and energy allocation</option>
    </select></label>}
    {counts&&<p>Active users to import · {counts.totals.map(fmt).join(' / ')}. Existing annual demand profiles and reporting dates stay unchanged.</p>}
    {!counts&&<><p>H72:L97 gives active connections. H44:L69 allocates delivered energy by annual share. Keep your existing interval profiles for dispatch. This import does not generate an hourly calendar.</p>
    <p>The first operating year becomes {data.calendar[0]}. Year {Math.min(5,p.years.length)} supplies the sizing profile. Later demand follows the growth rate you set. {p.years.length<5?'Your shorter study uses only the first '+p.years.length+' columns.':''}</p>
    </>}
    <label className="toggle"><input type="checkbox" checked={ok} onChange={e=>setOK(e.target.checked)}/>{counts?'Replace the category table and its prices with connection counts only.':'Replace the category table and its prices. I will check existing connections and fees, then enter sales tariffs separately.'}</label>
    <div className="actions"><button disabled={busy||!ok} onClick={apply} className="primary">Use forecast</button><button onClick={()=>setData(undefined)}>Cancel</button></div></>}
  </details>
}
export function ServiceOptions({project:p,change,busy}:Props){
  const s=p.settings;
  const update=(patch:D)=>change({...p,settings:{...s,...patch,inputs_reviewed:false}});
  const checkbox=(key:string,name:string,defaultValue=false)=><label className="toggle"><input type="checkbox" disabled={busy} checked={s[key]??defaultValue} onChange={e=>update({[key]:e.target.checked})}/>{name}</label>;
  const scope=s.service_scope||'Total',period=s.service_period||'Weekly',unit=s.service_unit||'Hours';
  const limit=unit==='Percent'?100:({Daily:24,Weekly:168,Monthly:744,Annual:8784} as D)[period];
  const choice=(key:string,label:string,selected:string,values:string[])=><div className="field"><label htmlFor={fieldId('settings.'+key)}>{label}</label><select id={fieldId('settings.'+key)} value={selected} disabled={busy} onChange={e=>update({[key]:e.target.value,...(key==='service_unit'||(key==='service_period'&&unit==='Hours')?{service_min:null}:{})})}>{values.map(v=><option key={v}>{v}</option>)}</select></div>;
  const amount=(key:string,label:string,max:number,initial?:number)=><div className="field"><label htmlFor={fieldId('settings.'+key)}>{label}</label><input type="number" disabled={busy} id={fieldId('settings.'+key)} min="0" max={max} step="any" value={s[key]===undefined?initial??'':s[key]??''} onChange={e=>update({[key]:e.target.value===''?null:Number(e.target.value)})}/></div>;
  return <section className="card"><h2>Service and operating life</h2>
    <div className="heading-with-info"><label className="toggle"><input type="checkbox" disabled={busy} checked={!!s.service_enabled} onChange={e=>update({service_enabled:e.target.checked,service_aggregation:s.service_aggregation||'Average',service_period:s.service_period||'Weekly',service_unit:s.service_unit||'Percent',service_min:s.service_min??(s.service_unit==='Hours'?null:90)})}/>Set a minimum service level</label>
      <InfoPopover title="How service coverage is checked"><p>Average coverage = 100 × fully served demand hours ÷ hours with demand. A partial supply earns no time credit for the affected minutes. Times with zero demand are excluded.</p><p>With a 90% target, a week at 89% is flagged. The study still passes if overall coverage is 95%. A result exactly at the target passes. Longer periods with demand have more weight. Choose Each period to require every week to pass.</p><p>For a fixed hours target the model compares total served hours with the sum of the required hours. Partial periods are prorated. Separate energy-not-served limits still apply if selected.</p></InfoPopover>
    </div>
    {s.service_enabled&&<><div className="formgrid">
      {choice('service_aggregation','Apply the target to',s.service_aggregation||'Each period',['Average','Each period'])}
      {choice('service_period','Reporting period',period,['Daily','Weekly','Monthly','Annual'])}
      {choice('service_unit','Target in',unit,['Hours','Percent'])}
      {amount('service_min',unit==='Hours'?'Minimum hours per period':'Minimum % of demand hours',limit)}
      {(s.priority_mode!=='None'||scope==='Priority')&&choice('service_scope','Demand to serve',scope,['Total','Priority'])}
      </div>
      <p>{s.service_aggregation==='Average'?'The overall target determines compliance. Individual shortfalls appear under Warnings.':'Each period must pass independently.'} {s.study==='Optimize'?'Sizing checks the reference year. The final simulation checks the study as a whole.':''}</p>
      {estimatesActive(p)&&s.service_aggregation==='Average'&&<p>Estimated years use interpolated service hours. Period warnings cover simulated years only. Simulate all years to verify actual hours.</p>}
      {s.limit_unserved&&Number(s.max_unserved_pct)===0&&<div className="warning" role="alert">A separate zero limit on total unserved energy requires all demand to be met, even with a lower service target. <button disabled={busy} onClick={()=>update({limit_unserved:false})}>Remove total energy limit</button></div>}
    </>}
    {gateEnabled(p,'diesel')&&<>
      <div className="heading-with-info"><h3>Diesel start threshold</h3><InfoPopover title="Minimum load for diesel start"><p>Minimum request in kW = installed generator kW × threshold ÷ 100. At 30%, a 100 kW generator can start at 30 kW. This is a start condition only. It does not stop a generator already running.</p><p>During outages the threshold uses the remaining demand after PV. With grid available it uses demand at the generator’s position in the dispatch order. Other sources can still cover demand. Any remaining shortfall is recorded as unserved energy.</p></InfoPopover></div>
      <div className="formgrid">{amount('diesel_min_start_pct','Minimum load to start (% of rated kW)',100,0)}</div>
      <p>{Number(s.diesel_min_start_pct)>0?(s.study!=='Optimize'||!p.components.diesel.optimize)&&p.components.diesel.fixed!=null&&!s.retain_bau_sizes?'Minimum start request at your fixed size · '+fmt(Number(p.components.diesel.fixed)*Number(s.diesel_min_start_pct)/100)+' kW.':'The threshold scales with the installed generator capacity.':'0% leaves the existing start policy unchanged.'}</p>
    </>}
    {gateEnabled(p,'pv')&&<><h3>PV production over time</h3>{amount('pv_degradation_pct','Annual PV degradation (%)',100,0)}<p>Year 1 uses the supplied production. {estimatesActive(p)?<>Annual degradation compounds through year {s.life}. The annual PV loss between years 5 and {s.life} is interpolated linearly.</>:'The remaining output declines by this percentage each year across the full project lifetime, including after demand stabilises.'}</p></>}
    {gateEnabled(p,'diesel')||gateEnabled(p,'battery')?<><h3>Dispatch review</h3>{checkbox('compare_dispatch','Compare feasible dispatch orders after the run',true)}<p>Review differences at the same sizes and with the same outages under Warnings. Your strategy stays in place until you choose to recalculate.</p></>:null}
  </section>
}
export function OperatingYear({project:p,change,busy}:Props){
  const inferred=String(p.profiles?.find((x:D)=>x.profile===p.years[0]?.profile)?.timestamp||'').slice(0,4);
  return <div className="field"><label htmlFor={fieldId('settings.operation_year')}>First operating year for reports</label><input id={fieldId('settings.operation_year')} type="number" min={1900} max={9900} placeholder={inferred||'Use profile date'} value={p.settings.operation_year??''} disabled={busy} onChange={e=>{const settings={...p.settings};if(e.target.value)settings.operation_year=Number(e.target.value);else delete settings.operation_year;change({...p,settings})}}/><small>Year 0 is the preceding investment year. This label leaves the dispatch calendar unchanged.</small></div>
}
