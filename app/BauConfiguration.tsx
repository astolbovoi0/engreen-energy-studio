'use client';
import {useState, type ReactNode} from 'react';
import {componentSelected,withConfiguration} from './system-options';
import {capacityPowerMode,capacityCRate,editBauSize,bauSizesComplete} from './bau-configuration';
import {fieldId} from './workflow';
type D=Record<string,any>;
const equipment=[['pv','Solar PV','kWp'],['battery','BESS energy','kWh'],['power','Battery power / PCS','kW'],['diesel','Diesel generator','kW'],['grid','Grid import limit','kW']];
const valid=(value:any)=>value!==null&&value!==undefined&&value!==''&&typeof value!=='boolean'&&Number.isFinite(Number(value))&&Number(value)>=0;
export default function BauConfiguration({project,change,onProject,busy=false,children}:{project:D;change:(p:D)=>void;onProject:()=>void;busy?:boolean;children?:ReactNode}){
 const s=project.settings,mode=capacityPowerMode(project,'bau_components'),rate=capacityCRate(project,'bau_components');
 const set=(key:string,value:any)=>change({...project,settings:{...s,[key]:value}});
 const complete=bauSizesComplete(project);
 const [editing,Edit]=useState(!complete);
 const showForm=editing||!complete;
 const summary=equipment.filter(([key])=>componentSelected(project,key,'bau_components')).map(([key,label,unit])=>{
  const derived=key==='power'&&mode==='C-rate';
  const size=derived?Number(project.bau_components.battery.fixed)*Number(rate):project.bau_components[key].fixed;
  return {key,label,unit,size:Number(size)};
 });
 return <><section className="card" aria-labelledby={fieldId('bau-configuration-title')}>
  <h2 id={fieldId('bau-configuration-title')} tabIndex={-1}>{complete&&!editing?'BAU already configured':'Edit BAU configuration'}</h2>
  {!showForm ? <div className="bau-review">
    <p><b>Your saved reference system is ready.</b> This is the same BAU already entered, not a second configuration. You can continue to optimization without re-entering any values.</p>
    <div className="formgrid">{summary.map(item=><div className="card" key={item.key}><span>{item.label}: </span><strong>{item.size.toLocaleString('en-GB')} {item.unit}</strong></div>)}</div>
    <button type="button" disabled={busy} onClick={()=>Edit(true)}>Edit BAU details</button>
  </div> : <>
  <p>The BAU is simulated with these fixed reference capacities. It is never optimized. Project capacities and search ranges are edited separately in Component sizes. If you choose Keep BAU sizes in the studied project, these reference capacities also enter the existing-equipment calculation.</p>
  <div className="actions">{equipment.filter(([key])=>['pv','battery','diesel'].includes(key)).map(([key,label])=><label className="toggle" key={key}><input aria-label={'BAU: '+label} type="checkbox" disabled={busy} checked={componentSelected(project,key,'bau_components')} onChange={event=>{const n=structuredClone(withConfiguration(project));n.configuration.bau_components[key]=event.target.checked;change(n);}}/>{label}</label>)}</div>
  {componentSelected(project,'battery','bau_components')&&<div className="formgrid"><label className="field"><span>BAU battery power mode</span><select id={fieldId('settings.bau_power_mode')} aria-label="BAU battery power mode" disabled={busy} value={s.bau_power_mode??'Follow project'} onChange={event=>set('bau_power_mode',event.target.value)}><option>Follow project</option><option>Independent</option><option>C-rate</option></select><em>Follow project uses the project C-rate. Independent records the installed BAU PCS power in kW. All BAU capacities are fixed reference inputs.</em></label>{s.bau_power_mode==='C-rate'&&<label className="field"><span>BAU battery C-rate · 1/h</span><input id={fieldId('settings.bau_c_rate')} aria-label="BAU battery C-rate" type="number" min="0" step="any" disabled={busy} value={s.bau_c_rate===undefined?.5:s.bau_c_rate??''} onChange={event=>set('bau_c_rate',event.target.value===''?null:Number(event.target.value))}/></label>}</div>}
  <div className="tablewrap"><table><thead><tr><th>Reference component</th><th>BAU fixed size</th><th>Unit</th></tr></thead><tbody>{equipment.filter(([key])=>componentSelected(project,key,'bau_components')).map(([key,label,unit])=>{const derived=key==='power'&&mode==='C-rate',value=project.bau_components[key].fixed;return <tr key={key}><th><label htmlFor={fieldId(`bau_components.${key}.fixed`)}>{label}</label></th><td>{derived?<span>{valid(project.bau_components.battery.fixed)&&valid(rate)&&Number(rate)>0?Number(project.bau_components.battery.fixed)*Number(rate):'Set BAU energy and C-rate'} · derived from BAU energy × {s.bau_power_mode==='C-rate'?'BAU':'project'} C-rate</span>:<><input id={fieldId(`bau_components.${key}.fixed`)} aria-label={'BAU '+label+' fixed size'} aria-required="true" aria-invalid={!valid(value)} type="number" min="0" step="any" disabled={busy} value={value??''} onChange={event=>change(editBauSize(project,key,event.target.value===''?null:Number(event.target.value)))}/>{!valid(value)&&<small role="alert">Enter zero or a positive size. Blank is not zero.</small>}</>}</td><td>{unit}</td></tr>;})}</tbody></table></div>
  <p>Grid availability, demand and operating assumptions remain shared for comparison. An off-grid study has no BAU grid imports. Excluding equipment keeps its entered values for later use.</p>
  <div className="actions">{complete&&<button type="button" disabled={busy} onClick={()=>Edit(false)}>Show BAU summary</button>}<button type="button" disabled={busy} onClick={onProject}>Return to project component sizes</button></div>
  </>}
 </section>{showForm&&children}</>;
}
