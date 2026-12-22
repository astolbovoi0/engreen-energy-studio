'use client';
import {useState} from 'react';
import {chargingInputs,editCharging,fullBauSolarProject,activeSources,badStart,clearSchedule,estimateBlockers,mergeOrder,outageOrders,parseOrder,reorder,schedule} from './dispatch-policy';
import {componentSelected} from './system-options';
import {fieldId} from './workflow';
import {canEstimateYears,estimatesActive} from './simulation-pathways';
import './dispatch-setup.css';
type D=Record<string,any>;
type Props={project:D,busy:boolean,change:(next:D)=>void};
const names:D={battery:'Battery',grid:'Grid',diesel:'Diesel'};
function Order({project:p,grid,later,update,busy}:{project:D,grid:boolean,later:boolean,update:(k:string,v:string)=>void,busy:boolean}){
 const [drag,setDrag]=useState('');
 const s=p.settings,base=grid?'dispatch_order':'outage_dispatch_order',key=(later?'later_':'')+base;
 const val=s[key]||s[base];
 const all=grid?parseOrder(val):val===outageOrders[1]?['diesel','battery']:['battery','diesel'];
 const allowed=activeSources(p,grid),shown=all.filter(x=>allowed.includes(x));
 if(!shown.length||grid&&s.system==='Off-grid'||!grid&&!componentSelected(p,'diesel'))return null;
 const move=(from:string,to:string)=>{
  if(busy||!from||from===to)return;
  const next=reorder(shown,from,to);
  update(key,grid?mergeOrder(all,next):outageOrders[Number(next[0]==='diesel')]);
 };
 const label=grid?'Grid available':s.system==='Off-grid'?'Generator running':'Blackout · generator running';
 return <div id={fieldId('settings.'+key)} tabIndex={-1} className="dispatch-lane"><strong>{label}</strong>
  <ol aria-label={label+(later?' after the change':' initially')}>
   {shown.map((source,i)=><li key={source} draggable={!busy&&shown.length>1} className={drag===source?'moving':''}
    onDragStart={e=>{e.dataTransfer.effectAllowed='move';e.dataTransfer.setData('text/plain',source);setDrag(source)}}
    onDragEnd={()=>setDrag('')} onDragOver={e=>{if(drag)e.preventDefault()}} onDrop={e=>{e.preventDefault();move(drag,source);setDrag('')}}>
    <span>{i+1}</span><b>{names[source]}</b>
    {shown.length>1&&(['Up','Down'] as const).map((direction,j)=>{
     const to=shown[i+(j?1:-1)];
     return <button type="button" key={direction} aria-label={'Move '+names[source]+' '+direction.toLowerCase()+' · '+label+(later?' after the change':' initially')} disabled={busy||!to} onClick={()=>move(source,to)}>{direction}</button>
    })}
   </li>)}
  </ol>
 </div>
}
export function ChargingSetup(props:Props){
 const {project:p,busy,change}=props;
 const project=componentSelected(p,'battery'),bau=componentSelected(p,'battery','bau_components');
 if(!project&&!bau)return null;
 const offer=project&&bau&&componentSelected(p,'pv')&&!componentSelected(p,'pv','bau_components')&&componentSelected(p,'grid');
 return <section className="card dispatch-setup">
  <h2>BESS charging strategy</h2>
  <p>Serve loads first. Set the charging priority and target for each source. Import limits, battery power and available energy still apply.</p>
  {offer&&<div className="actions">
   <button type="button" disabled={busy} onClick={()=>change(fullBauSolarProject(p))}>Apply BAU 100% / Project solar{componentSelected(p,'diesel')?' + diesel reserve':''}</button>
   <p>BAU uses the grid{componentSelected(p,'diesel','bau_components')?' and running generator':''} up to 100% at any hour. Project uses surplus PV up to 100%{componentSelected(p,'diesel')?' and running diesel up to the blackout reserve':''}. Project grid charging stays off.</p>
  </div>}
  <div className="dispatch-columns">
   {bau&&<ChargeLane {...props} bau/>}
   {project&&<ChargeLane {...props} bau={false}/>}
  </div>
 </section>
}
function ChargeLane({project:p,busy,change,bau}:Props&{bau:boolean}){
 const s=chargingInputs(p.settings,bau);
 const label=bau?'BAU':'Project';
 const id=(key:string)=>fieldId('settings.'+(bau?'bau_':'')+key);
 const names:Record<string,string>={pv:'Solar PV',grid:'Grid',diesel:'Diesel generator'};
 const order=String(s.charge_order||'pv,grid,diesel').split(',');
 const shown=order.filter(k=>componentSelected(p,k,bau?'bau_components':'components'));
 const set=(patch:D)=>change(editCharging(p,bau,patch));
 const hours:number[]=s.grid_charge_hours??[];
 const flags:D={pv:'pv_charge_enabled',grid:'grid_charge_enabled',diesel:'diesel_charge_battery'};
 const target=s.grid_charge_target??'Blackout reserve';
 if(!shown.length)return null;
 return <div role="group" aria-label={label+' BESS charging'}>
  <div className="dispatch-lane"><strong>{label} · Charging priority</strong>
   <ol aria-label={label+' charging priority'}>{shown.map((k,i)=>{
    const flag=flags[k],on=s[flag]??(k==='pv');
    return <li key={k}><span>{i+1}</span>
     <label className="toggle"><input id={id(flag)} type="checkbox" aria-label={label+' · '+names[k]} checked={on} disabled={busy} onChange={ev=>set({[flag]:ev.target.checked})}/>{names[k]}</label>
     <b>{!on?'Off':k==='pv'?'Surplus · 100%':k==='grid'?(target==='Custom SOC'?(s.grid_charge_soc??40)+'%':target):s.diesel_charge_target??'Blackout reserve'}</b>
     {shown.length>1&&['Up','Down'].map((direction,j)=>{
      const to=shown[i+(j?1:-1)];
      return <button type="button" key={direction} aria-label={label+' · Move '+names[k]+' '+direction.toLowerCase()+' for charging'} disabled={busy||!to} onClick={()=>set({charge_order:mergeOrder(order,reorder(shown,k,to))})}>{direction}</button>
     })}
    </li>
   })}</ol>
  </div>
  {shown.includes('grid')&&s.grid_charge_enabled&&<>
   <h3>Grid charging</h3>
   <div className="formgrid">
    <label>Target<select aria-label={label+' grid charging target'} disabled={busy} value={target} onChange={ev=>set({grid_charge_target:ev.target.value})}>
     {['Blackout reserve','Custom SOC','Full battery'].map(v=><option key={v}>{v}</option>)}</select></label>
    {target==='Custom SOC'&&<label>Target SOC (%)<input type="number" min={0} max={100} step="any" disabled={busy} id={id('grid_charge_soc')} value={s.grid_charge_soc===undefined?40:s.grid_charge_soc??''} onChange={ev=>set({grid_charge_soc:ev.target.value===''?null:Number(ev.target.value)})}/></label>}
    <label>Maximum charging power (kW)<input type="number" min={0} step="any" disabled={busy} id={id('grid_charge_limit')} placeholder="Use available power" value={s.grid_charge_limit??''} onChange={ev=>set({grid_charge_limit:ev.target.value===''?null:Number(ev.target.value)})}/></label>
   </div>
   <p>Grid purchases include charging at the interval tariff. The site import limit and PCS rating always apply. During charging hours the battery holds the target unless needed to cover demand above the grid limit. Blackouts follow the outage rules.</p>
   {shown.includes('pv')&&s.pv_charge_enabled!==false&&shown.indexOf('grid')<shown.indexOf('pv')&&<p role="status">Grid comes before solar. Unused solar is curtailed while importing power.</p>}
   <label className="toggle"><input type="checkbox" checked={!!s.grid_charge_tou} disabled={busy} onChange={ev=>set({grid_charge_tou:ev.target.checked})}/>Time of use · restrict grid charging to selected hours</label>
   {s.grid_charge_tou&&<div id={id('grid_charge_hours')} tabIndex={-1}>
    <p>Select the start of each hour in the load profile, repeated daily. For example, 22 covers 22:00–23:00.</p>
    <div style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(52px,1fr))',gap:6}}>{Array.from({length:24},(_,h)=><button type="button" disabled={busy} key={h} className={hours.includes(h)?'primary':''} aria-pressed={hours.includes(h)} onClick={()=>set({grid_charge_hours:hours.includes(h)?hours.filter(x=>x!==h):[...hours,h].sort((a,b)=>a-b)})}>{String(h).padStart(2,'0')}</button>)}</div>
   </div>}
  </>}
  {shown.includes('diesel')&&s.diesel_charge_battery&&<>
   <label>Diesel charging target<select aria-label={label+' diesel charging target'} disabled={busy} id={id('diesel_charge_target')} value={s.diesel_charge_target??'Blackout reserve'} onChange={ev=>set({diesel_charge_target:ev.target.value})}><option>Blackout reserve</option><option>Full battery</option></select></label>
   {s.system!=='Off-grid'&&s.diesel_mode==='Dispatchable'&&<label className="toggle"><input type="checkbox" disabled={busy} checked={s.diesel_charge_online??!!s.grid_charge_enabled} onChange={ev=>set({diesel_charge_online:ev.target.checked})}/>Also charge when diesel serves load with the grid available</label>}
   <p>The generator must already be running. Charging alone never starts it.</p>
  </>}
 </div>
}

export function OperatingAlerts({project:p,change,busy,onOpen}:{onOpen?:()=>void}&Props){
 const s=p.settings,blocked=estimatesActive(p)?estimateBlockers(p):[],invalid=badStart(s);
 if(!blocked.length&&!invalid)return null;
 return <section role="alert" className="card dispatch-alert"><h3>Review operating rules</h3>
  {invalid&&<p>Year {s.dispatch_change_year} is outside this study. Pick a new start year or remove the change.</p>}
  {blocked.map(reason=><p key={reason}>{reason}</p>)}
  {!!blocked.length&&<p>Simulating every year keeps your inputs and checks. This takes longer. To keep the estimate, review the conflicting inputs before running.</p>}
  <div className="actions">
   {!!blocked.length&&<button disabled={busy} onClick={()=>change({...p,settings:{...s,estimate_energy:false}})}>Keep inputs and simulate every year</button>}
   {invalid&&<button disabled={busy} onClick={()=>change({...p,settings:clearSchedule(s)})}>Remove scheduled change</button>}
   {onOpen&&<button disabled={busy} onClick={onOpen}>Review operating rules</button>}
  </div>
 </section>
}
export default function DispatchSetup({project:p,busy,change}:Props){
 const s=p.settings,life=Number(s.life),later=s.dispatch_change_year!=null;
 const set=(settings:D)=>change({...p,settings});
 const update=(key:string,value:string)=>set({...s,[key]:value});
 const grid=s.system!=='Off-grid',battery=componentSelected(p,'battery'),diesel=componentSelected(p,'diesel');
 const editable=(grid&&activeSources(p,true).length>1)||activeSources(p,false).length>1;
 const lanes=(after:boolean)=><div className="dispatch-columns">{[true,false].map(g=><Order key={String(g)} project={p} grid={g} busy={busy} later={after} update={update}/>)}</div>;
 const estimateAvailable=canEstimateYears(p),active=estimatesActive(p);
 const blocks=estimateAvailable?estimateBlockers(p):[];
 return <>
  {estimateAvailable&&<section className="card dispatch-setup">
   <h2>Energy calculation for later years</h2>
   <p>The model calculates cash flows for all {life} years. To shorten the simulation, you can estimate the energy balance between year 5 and the final year.</p>
   <label className="toggle"><input id={fieldId('settings.estimate_energy')} type="checkbox" disabled={busy||(!s.estimate_energy&&!!blocks.length)} checked={active} onChange={e=>set({...s,estimate_energy:e.target.checked,pv_loss_allocation:'Year 5 shares'})}/>Estimate {life===7?'year 6':'years 6–'+(life-1)} from years 5 and {life}</label>
   {s.estimate_energy?<><p>Simulate years 1–5 and {life} with the selected PV degradation. {s.pv_loss_allocation==='Year 5 shares'?'Interpolate PV output. The change in energy needed from the grid and diesel is split in proportion to their year 5 contributions. Storage, exports and curtailment are accounted for separately.':'Interpolate each flow from the simulated years.'} Prices, operating costs and cash flows are calculated for each year. Interval data exist only for simulated years.</p>
     {s.annual_state_mode!=='Repeat initial state'&&(battery||diesel)&&<p>The final year starts from the battery and generator state at the end of year 5.</p>}
     {s.growth_enabled&&Number(s.post_growth_pct)>0&&<p>Year {life} includes compounded demand growth. Between the two simulated years, the energy totals follow a straight line.</p>}
    </>:<p>The model currently simulates every interval of each year.</p>}
   {s.estimate_energy&&s.pv_loss_allocation!=='Year 5 shares'&&<button disabled={busy} onClick={()=>set({...s,pv_loss_allocation:'Year 5 shares'})}>Use year 5 grid and diesel shares</button>}
   {!s.estimate_energy&&blocks.map(reason=><p key={reason}>{reason}</p>)}
  </section>}
  {(battery||diesel||later)&&<section className="card dispatch-setup">
   <h2>Dispatch priority</h2>
   <p>{componentSelected(p,'pv')?'PV serves the load first. ':''}{editable?'Drag a source or use Up and Down to set which source supplies the remaining demand first.':'One source is available in each operating state. Its position is fixed.'} {diesel?'The generator cannot supply power during startup.':''}</p>
   {grid&&battery&&!s.use_battery_grid&&<p>Battery discharge with the grid available is off. Enable it in Battery storage to prioritise the battery.</p>}
   {grid&&diesel&&s.diesel_mode!=='Dispatchable'&&<p>Backup diesel runs only during outages. Select Dispatchable to include it when the grid is available.</p>}
   {battery&&diesel&&s.battery_running_scope==='Disabled'&&<p>Battery discharge is disabled while the generator is running.</p>}
   {s.use_bau&&editable&&<>
    <label className="toggle"><input type="checkbox" disabled={busy} checked={!!(s.bau_dispatch_order||s.bau_outage_dispatch_order)} onChange={e=>{
      const next={...s};
      if(e.target.checked){next.bau_dispatch_order=s.dispatch_order;next.bau_outage_dispatch_order=s.outage_dispatch_order||outageOrders[0];}
      else {delete next.bau_dispatch_order;delete next.bau_outage_dispatch_order;}
      set(next);
    }}/>Keep the current BAU priority when I change the project order</label>
    <p>{s.bau_dispatch_order||s.bau_outage_dispatch_order?'The baseline order is fixed. Clear this option to use the initial project order for the BAU.':'The BAU follows the initial project order for its available sources. A scheduled change affects the project only.'}</p>
   </>}
   {later&&<h3>Initial order</h3>}{lanes(false)}
   {((editable&&life>=2)||later)&&<label className="toggle"><input type="checkbox" disabled={busy} checked={later} onChange={e=>set(e.target.checked?schedule(s,Math.min(5,life)):clearSchedule(s))}/>Change dispatch from a specific year</label>}
   {later&&<>
    <label className="dispatch-year">First year with the new order <select id={fieldId('settings.dispatch_change_year')} disabled={busy} value={s.dispatch_change_year} onChange={e=>set(schedule(s,Number(e.target.value)))}>
     {badStart(s)&&<option disabled value={s.dispatch_change_year}>Choose year</option>}
     {Array.from({length:Math.max(0,Math.min(100,life)-1)},(_,i)=><option key={i} value={i+2}>Year {i+2}</option>)}
    </select></label>
    {lanes(true)}
    <p>The new order applies through the last year. The BAU is unaffected by this switch. {s.later_dispatch_order===s.dispatch_order&&s.later_outage_dispatch_order===s.outage_dispatch_order?'The two orders are still identical.':''}</p>
   </>}
  </section>}
  <OperatingAlerts project={p} change={change} busy={busy}/>
 </>
}
