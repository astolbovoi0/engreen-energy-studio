'use client';
import {componentSelected} from './system-options';
import {sizingReferenceYear} from './simulation-pathways';
import {autonomyActive,autonomyYearAvailable,fieldId} from './workflow';
type D=Record<string,any>;
const fmt=(x:number)=>new Intl.NumberFormat('en-GB',{maximumFractionDigits:3}).format(x);
const clock=(start:number)=>[Math.floor(start/60),start%60].map(x=>String(x).padStart(2,'0')).join(':');
const modes:Record<string,string>={Average:'Average day · 24 hourly starts',Typical:'Typical day · one start',Specific:'Specific date · one start',Worst:'Worst day for autonomy · one start per day'};

export function AutonomySetup({project:p,busy,change}:{project:D;busy:boolean;change:(p:D)=>void}){
  const s=p.settings,offGrid=s.system==='Off-grid';
  const saved=offGrid||p.autonomy?.day==='Average'?p.autonomy:undefined;
  const sizingYear=sizingReferenceYear(p);
  const a:D={minimum:0,year:sizingYear,scope:'Total',day:'Average',include_diesel:true,tank:null,fill:100,
    ...saved,enabled:autonomyActive(p)};
  if(p.years.length===1)a.year=1;
  const average=a.day==='Average';
  const save=(k:string,v:any)=>{
    const next={...a,[k]:v};
    if(k==='day'&&v==='Average'&&next.minimum>24)next.minimum=24;
    if(k==='day'&&v!=='Average'){
      if(next.minimum===0)next.minimum=24;
      next.start??=0;
      next.soc??=100;
      next.duration??=168;
      if(next.duration<next.minimum)next.duration=next.minimum;
    }
    change({...p,autonomy:next});
  };
  const profile=p.years[a.year-1]?.profile;
  const dt=Number(s.step)||1;
  const dates=a.enabled&&a.day==='Specific'?Array.from(new Set<string>(p.profiles.filter((r:D)=>r.profile===profile).map((r:D)=>String(r.timestamp).slice(0,10)))).sort():[];
  const battery=componentSelected(p,'battery'),diesel=componentSelected(p,'diesel'),pv=componentSelected(p,'pv');
  const useDiesel=diesel&&a.include_diesel!==false;
  const id=(k:string)=>fieldId('autonomy.'+k);
  function number(k:string,label:string,unit:string,min:number,max:number){
    return <div className="field"><div className="field-heading"><label htmlFor={id(k)}>{label}</label><small>{unit}</small></div>
      <input id={id(k)} type="number" step="any" disabled={busy} min={min} max={max} value={a[k]??''}
        onChange={e=>save(k,e.target.value===''?null:Number(e.target.value))}/></div>;
  }
  return <section className="card">
    <h2>System autonomy</h2>
    <label className="toggle"><input type="checkbox" checked={a.enabled} disabled={busy}
      onChange={e=>save('enabled',e.target.checked)}/>Test how long the system can serve the load without the grid</label>
    {a.enabled&&<>
      {average&&<p>Test one blackout starting each hour on a day built from the reference year’s average {pv?'PV output and ':''}load profile{pv?'s':''}.
        {battery&&' Each start uses the same mean battery SOC for that year and can draw on the blackout reserve.'}
        {' '}Each test stops at the first unmet demand or after 24 hours, even if it crosses midnight.</p>}
      <div className="formgrid">
        {offGrid&&<div className="field"><label htmlFor={id('day')}>Reference day</label>
          <select id={id('day')} disabled={busy} value={a.day} onChange={e=>save('day',e.target.value)}>
            {Object.entries(modes).map(([v,label])=><option key={v} value={v}>{label}</option>)}
          </select></div>}
        {p.years.length>1&&<div className="field"><label htmlFor={id('year')}>Reference year</label>
          <select id={id('year')} value={profile&&(!average||autonomyYearAvailable(p,a.year))?a.year:''} disabled={busy} onChange={e=>save('year',Number(e.target.value))}>
            <option value="" disabled>Choose a simulated year</option>
            {p.years.map((y:D,i:number)=>!average||autonomyYearAvailable(p,i+1)?
              <option key={i} value={i+1}>Year {i+1} · {y.profile}{i+1===sizingYear?' (sizing year)':''}</option>:null)}
          </select></div>}
        <div className="field"><label htmlFor={id('scope')}>Load to serve</label>
          <select id={id('scope')} disabled={busy} value={a.scope} onChange={e=>save('scope',e.target.value)}>
            <option value="Total">Total load</option><option value="Priority" disabled={s.priority_mode==='None'}>Critical loads only</option>
          </select></div>
        {number('minimum','Minimum autonomy','h',average?0:.01,average?24:8760)}
        {!average&&<>
          {number('duration','Test duration','h',a.minimum||.01,8760)}
          {a.day==='Specific'&&<div className="field"><label htmlFor={id('date')}>Date in {profile}</label>
            <select id={id('date')} value={a.date||''} disabled={busy} onChange={e=>save('date',e.target.value)}>
              <option value="">Select a date</option>{dates.map(v=><option key={v}>{v}</option>)}
            </select></div>}
          <div className="field"><label htmlFor={id('start')}>Start time · local</label>
            <select id={id('start')} disabled={busy} value={a.start} onChange={e=>save('start',Number(e.target.value))}>
              {Array.from({length:Math.round(24/dt)},(_,i)=><option key={i} value={i*dt*60}>{clock(i*dt*60)}</option>)}
            </select></div>
          {battery&&number('soc','Initial SOC for this test','%',Math.round((1-(s.dod??1))*1e10)/1e8,100)}
        </>}
      </div>
      {average?<p>All 24 starts must meet the minimum. Set it to 0 h to report autonomy without constraining the design.</p>:
        <p>{a.day==='Typical'?(pv?'The typical day is the actual day closest to median daily PV yield. If solar production is zero, the test uses median daily demand. ':'The typical day is the day closest to median daily demand. '):a.day==='Worst'?'Every complete day is tested from the same starting conditions. The shortest duration determines the result. ':''}
          The same day repeats after midnight. Stored energy and fuel carry over until the first unmet demand or the test duration.</p>}
      {diesel&&<label className="toggle"><input type="checkbox" checked={useDiesel} disabled={busy}
        onChange={e=>save('include_diesel',e.target.checked)}/>Include the diesel generator in the autonomy test</label>}
      {useDiesel&&<>
        <div className="formgrid">
          {number('tank','Usable diesel tank capacity','L',0,1e12)}
          {number('fill','Initial tank fill','%',0,100)}
        </div>
        <p>{a.tank!=null&&a.fill!=null&&<b>{fmt(a.tank*a.fill/100)} L available per test. </b>}The generator starts off. No refuelling is allowed.</p>
      </>}
      <p>These tests are separate from annual dispatch, costs and Level of Service.</p>
    </>}
  </section>;
}

const duration=(hours:number,capped:boolean)=>capped?'>24 h':fmt(hours)+' h';

export function AutonomyResult({data:d,stale}:{data:D;stale:boolean}){
  const status=stale?'Previous run':d.minimum===0?'Report only':d.passed?'Target met':'Target missed';
  const load=d.scope==='Priority'?'Critical loads only':'Total load';
  if(d.day==='Average'){
    const trials:D[]=d.trials;
    const capped=trials.filter(t=>t.lower_bound).length;
    return <section className="card autonomy-results">
      <h2>System autonomy · {status}</h2>
      <div className="autonomy-summary">
        <div>Minimum<strong>{duration(d.min_h,d.lower_bound)}</strong></div>
        <div>Mean{capped>0&&!d.lower_bound?' (lower bound)':''}<strong>{duration(d.mean_h,d.lower_bound)}</strong></div>
        <div>Starts reaching 24 h<strong>{capped} / {trials.length}</strong></div>
      </div>
      {!d.lower_bound&&<p>Shortest autonomy for a blackout starting at {clock(d.start)}.{!d.passed&&<> Shortfall of {fmt(d.shortfall_h)} h.</>}</p>}
      {d.minimum>0&&<p>Required at every start · {fmt(d.minimum)} h</p>}
      <p>Year {d.year} · {d.profile} · {load} · Average of {fmt(d.days_considered)} {d.days_considered===1?'day':'days'}
        {d.soc!=null&&<> · Mean starting SOC {fmt(d.soc)}%</>} · {d.include_diesel?'Diesel available per test · '+fmt(d.fuel)+' L':'Without diesel'}</p>
      {capped>0&&<p>“&gt;24 h” means the load was served throughout the test. Each such start counts as 24 h in the mean.</p>}
      <details>
        <summary>View all {trials.length} blackout starts</summary>
        <div className="tablewrap"><table aria-label="Autonomy by blackout start">
          <thead><tr><th>Local start</th><th>Autonomy</th>{d.soc!=null&&<th>Final SOC</th>}{d.include_diesel&&<th>Fuel used</th>}<th>Reason for stopping</th></tr></thead>
          <tbody>{trials.map(t=><tr key={t.start}>
            <th scope="row">{clock(t.start)}</th><td>{duration(t.hours,t.lower_bound)}</td>
            {d.soc!=null&&<td>{fmt(t.end_soc_pct)}%</td>}{d.include_diesel&&<td>{fmt(t.fuel_used_l)} L</td>}
            <td>{t.reason}</td>
          </tr>)}</tbody>
        </table></div>
      </details>
    </section>;
  }
  return <section className="card">
    <h2>System autonomy · {status}</h2>
    <p><strong>{d.lower_bound?'At least ':''}{fmt(d.hours)} consecutive hours</strong> · {fmt(d.minimum)} h required · {load}</p>
    <p>{modes[d.day]}{d.day==='Typical'?' · median '+d.typical_basis+' day':''} · {d.date} at {clock(d.start)} · Year {d.year} · {d.profile}</p>
    <p>{d.soc!=null&&<>SOC {fmt(d.soc)}% → {fmt(d.end_soc_pct)}%. </>}{d.include_diesel===false?'Without diesel. ':<>Diesel {fmt(d.fuel_used_l)} L used of {fmt(d.fuel)} L. No refuelling. </>}The same day repeats with no inventory reset.</p>
    <p>{d.reason}.{!d.passed&&<> Shortfall of {fmt(d.shortfall_h)} h.</>}</p>
  </section>;
}
