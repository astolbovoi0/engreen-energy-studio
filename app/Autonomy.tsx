'use client';
import {componentSelected} from './system-options';
import {fieldId} from './workflow';
type D=Record<string,any>;
const fmt=(x:number)=>new Intl.NumberFormat('en-GB',{maximumFractionDigits:3}).format(x);
const clock=(start:number)=>[Math.floor(start/60),start%60].map(x=>String(x).padStart(2,'0')).join(':');
const modes:Record<string,string>={Typical:'Typical day',Specific:'Specific date',Worst:'Worst day for autonomy'};

export function AutonomySetup({project:p,busy,change}:{project:D;busy:boolean;change:(p:D)=>void}){
  if(p.settings.system!=='Off-grid')return null;
  const s=p.settings;
  const a:D={enabled:false,minimum:24,duration:168,year:1,scope:'Total',day:'Typical',start:0,soc:100,tank:null,fill:100,...p.autonomy};
  if(p.years.length===1)a.year=1;
  const save=(k:string,v:any)=>change({...p,autonomy:{...a,[k]:v}});
  const profile=p.years[a.year-1]?.profile;
  const dt=Number(s.step)||1;
  const dates=a.enabled&&a.day==='Specific'?Array.from(new Set<string>(p.profiles.filter((r:D)=>r.profile===profile).map((r:D)=>String(r.timestamp).slice(0,10)))).sort():[];
  const battery=componentSelected(p,'battery'),diesel=componentSelected(p,'diesel'),pv=componentSelected(p,'pv');
  const id=(k:string)=>fieldId('autonomy.'+k);
  function number(k:string,label:string,unit:string,min:number,max:number){
    return <div className="field"><div className="field-heading"><label htmlFor={id(k)}>{label}</label><small>{unit}</small></div>
      <input id={id(k)} type="number" step="any" disabled={busy} min={min} max={max} value={a[k]??''}
        onChange={e=>save(k,e.target.value===''?null:Number(e.target.value))}/></div>;
  }
  return <section className="card">
    <h2>System autonomy</h2>
    <label className="toggle"><input type="checkbox" checked={a.enabled===true} disabled={busy}
      onChange={e=>save('enabled',e.target.checked)}/>Require a minimum number of consecutive hours off-grid</label>
    {a.enabled&&<>
      <p>Each design must cover the selected load continuously. The test stops at the first unmet demand or the test duration. It runs separately from annual operating costs and Level of Service.</p>
      <div className="formgrid">
        {number('minimum','Minimum autonomy','h',.01,8760)}
        {number('duration','Test duration','h',a.minimum||.01,8760)}
        <div className="field"><label htmlFor={id('scope')}>Load to serve</label>
          <select id={id('scope')} disabled={busy} value={a.scope} onChange={e=>save('scope',e.target.value)}>
            <option value="Total">Total load</option><option value="Priority" disabled={s.priority_mode==='None'}>Critical loads only</option>
          </select></div>
        {p.years.length>1&&<div className="field"><label htmlFor={id('year')}>Reference year</label>
          <select id={id('year')} value={a.year} disabled={busy} onChange={e=>save('year',Number(e.target.value))}>
            {p.years.map((y:D,i:number)=><option key={i} value={i+1}>Year {i+1} · {y.profile}</option>)}
          </select></div>}
        <div className="field"><label htmlFor={id('day')}>Reference day</label>
          <select id={id('day')} disabled={busy} value={a.day} onChange={e=>save('day',e.target.value)}>
            {Object.entries(modes).map(([v,label])=><option key={v} value={v}>{label}</option>)}
          </select></div>
        {a.day==='Specific'&&<div className="field"><label htmlFor={id('date')}>Date in {profile}</label>
          <select id={id('date')} value={a.date||''} disabled={busy} onChange={e=>save('date',e.target.value)}>
            <option value="">Select a date</option>{dates.map(v=><option key={v}>{v}</option>)}
          </select></div>}
        <div className="field"><label htmlFor={id('start')}>Start time · local</label>
          <select id={id('start')} disabled={busy} value={a.start} onChange={e=>save('start',Number(e.target.value))}>
            {Array.from({length:Math.round(24/dt)},(_,i)=><option key={i} value={i*dt*60}>{clock(i*dt*60)}</option>)}
          </select></div>
        {battery&&number('soc','Initial SOC for this test','%',Math.round((1-(s.dod??1))*1e10)/1e8,100)}
        {diesel&&number('tank','Usable diesel tank capacity','L',0,1e12)}
        {diesel&&number('fill','Initial tank fill','%',0,100)}
      </div>
      {diesel&&<p>{a.tank!=null&&a.fill!=null&&<b>{fmt(a.tank*a.fill/100)} L available. </b>}The generator starts off. No refuelling is allowed. Set the fill to 0% to test operation without diesel.</p>}
      <p>{a.day==='Typical'?(pv?'The typical day is the actual day closest to median daily PV yield. If solar production is zero, the test uses median daily demand. ':'The typical day is the day closest to median daily demand. '):a.day==='Worst'?'Every complete day is tested from the same starting conditions. The shortest duration determines the result. This may extend calculation time. ':''}
        The same 24-hour load and solar profiles repeat after midnight. Stored energy and fuel carry over. Only complete days are eligible.</p>
    </>}
  </section>;
}

export function AutonomyResult({data:d,stale}:{data:D;stale:boolean}){
  return <section className="card">
    <h2>System autonomy · {stale?'Previous run':d.passed?'Target met':'Target missed'}</h2>
    <p><strong>{d.lower_bound?'At least ':''}{fmt(d.hours)} consecutive hours</strong> · {fmt(d.minimum)} h required · {d.scope==='Priority'?'Critical loads only':'Total load'}</p>
    <p>{modes[d.day]}{d.day==='Typical'?' · median '+d.typical_basis+' day':''} · {d.date} at {clock(d.start)} · Year {d.year} · {d.profile}</p>
    <p>{d.soc!=null&&<>SOC {fmt(d.soc)}% → {fmt(d.end_soc_pct)}%. </>}Diesel {fmt(d.fuel_used_l)} L used of {fmt(d.fuel)} L. No refuelling. The same day repeats with no inventory reset.</p>
    <p>{d.reason}.{!d.passed&&<> Shortfall of {fmt(d.shortfall_h)} h.</>}</p>
  </section>;
}
