'use client';
import {useMemo,useState} from 'react';
import {createManualProfile,manualProfilePlan,type ManualProfilePeriod} from './manual-profile';
import './manual-profile.css';
type D=Record<string,any>;
type Props={project:D;busy:boolean;onChange:(project:D)=>void;onCreated:(firstRow:number)=>void;onNotice?:(message:string)=>void};
const count=(value:number)=>value.toLocaleString('en-GB');

export default function ManualProfileEntry({project,busy,onChange,onCreated,onNotice}:Props){
  const hasProfiles=Boolean(project.profiles?.length);
  const [name,Name]=useState(hasProfiles?'':'Base'),[start,Start]=useState(''),[period,Period]=useState<ManualProfilePeriod>('year'),[intervals,Intervals]=useState(''),[selectedStep,Step]=useState<number|null>(null),[error,ErrorText]=useState('');
  const projectStep=[.25,.5,1].includes(project.settings?.step)?Number(project.settings.step):null;
  const step=hasProfiles?projectStep:selectedStep??projectStep;
  const options=useMemo(()=>({name,start,step,period,intervals:intervals===''?null:Number(intervals)}),[name,start,step,period,intervals]);
  const plan=useMemo(()=>manualProfilePlan(project,options),[project.profiles,project.settings?.step,options]);
  function apply(){
    try{
      const next=createManualProfile(project,options),firstRow=project.profiles?.length||0;
      onChange(next);onCreated(firstRow);ErrorText('');Name('');
      onNotice?.(`Added ${count(plan.intervals)} empty demand rows for ${plan.name}. Enter kW or kWh in the load editor. Existing profiles were kept.`);
    }catch(cause){ErrorText(String((cause as Error).message||cause));}
  }
  return <details className="card manual-profile" aria-label="Create a load profile manually">
    <summary>Create a profile manually (optional)</summary>
    <p><b>Already have your profile in Excel or CSV?</b> Import it above. The file supplies its dates and demand values, so you can skip this option.</p>
    <p>Use this option only to enter consumption yourself. Choose the calendar below to add a new empty table; then fill its demand values in the load editor. This does not calculate or assume any consumption.</p>
    <div className="formgrid">
      <label className="field"><span>New profile name</span><input aria-label="New manual profile name" type="text" value={name} disabled={busy} placeholder={hasProfiles?'Choose a new name':'Base'} onChange={event=>{Name(event.target.value);ErrorText('');}}/></label>
      <label className="field"><span>First interval starts</span><input aria-label="Manual profile start" type="datetime-local" value={start} disabled={busy} onChange={event=>{Start(event.target.value);ErrorText('');}}/></label>
      <label className="field"><span>Interval duration</span><select aria-label="Manual profile interval duration" value={step??''} disabled={busy||hasProfiles} onChange={event=>{Step(event.target.value===''?null:Number(event.target.value));ErrorText('');}}><option value="" disabled>Choose 15, 30 or 60 minutes</option><option value={.25}>15 minutes</option><option value={.5}>30 minutes</option><option value={1}>60 minutes</option></select>{hasProfiles&&<em>Uses the interval duration of your existing profiles.</em>}</label>
      <label className="field"><span>Time covered</span><select aria-label="Manual profile duration" value={period} disabled={busy} onChange={event=>{Period(event.target.value as ManualProfilePeriod);ErrorText('');}}><option value="year">One full year</option><option value="week">One week</option><option value="day">One day</option><option value="custom">Custom number of intervals</option></select></label>
      {period==='custom'&&<label className="field"><span>Number of intervals</span><input aria-label="Manual profile interval count" type="number" min={1} max={step?8784/step:undefined} step={1} value={intervals} disabled={busy} onChange={event=>{Intervals(event.target.value);ErrorText('');}}/></label>}
    </div>
    {!plan.error&&<div className="manual-profile-preview" role="status"><b>{count(plan.intervals)} intervals · {count(plan.hours!)} hours · {Number(step)*60} minutes each</b><p>From {plan.start} until {plan.end} (end excluded), in local standard time.</p><p>Only dates will be filled. Demand cells stay empty until you enter them. {hasProfiles?'Your existing profiles and values will be kept.':'No existing profile will be replaced.'}</p></div>}
    {plan.error&&name&&start&&<p className="manual-profile-hint">{plan.error}</p>}
    {error&&<p className="warning" role="alert">{error}</p>}
    <button type="button" disabled={busy||Boolean(plan.error)} onClick={apply}>Add empty table for manual entry</button>
  </details>;
}
