'use client';
import InfoPopover,{HelpNote} from './InfoPopover';
import {useState} from 'react';
import './profile-repeat.css';
import {fieldId} from './workflow';
import {repeatableProfiles} from './profile-inputs';
type D=Record<string,any>;
export default function ProfileRepeat({project,busy,apply,restore}:{project:D,busy:boolean,apply:(a:D)=>void,restore:(id:string)=>void}){
 const [selected,Selected]=useState(''),[mode,Mode]=useState('Full year'),[days,Days]=useState(''),[start,Start]=useState<string|null>(null),[annualize,Annualize]=useState(false);
 const columns='Load only';
 const names=repeatableProfiles(project);
 const profile=names.includes(selected)?selected:names.length===1?names[0]:'';
 const saved=project.profile_patterns?.find((x:D)=>x.profile===profile);
 const rows=saved?.rows||project.profiles.filter((r:D)=>r.profile===profile);
 const stamp=start===null?String(rows[0]?.timestamp||'').replace(' ','T').slice(0,16):start;
 const first=new Date(stamp+'Z'),end=new Date(first);end.setUTCFullYear(end.getUTCFullYear()+1);
 const validDate=Number.isFinite(first.getTime());
 const outputDays=mode==='Full year'&&validDate?(end.getTime()-first.getTime())/86400000:Number(days)||null;
 const outputRows=outputDays&&project.settings.step?outputDays*24/project.settings.step:null;
 const sourceDays=rows.length*project.settings.step/24;
 const audit=project.sources?.findLast((x:D)=>x.kind==='Profile repetition'&&x.profile===profile);
 if(!names.length)return null;
 return <section className="card repeatcard" id={fieldId('repeat-profile')} tabIndex={-1}>
  <span className="eyebrow">A DAY CAN BECOME A YEAR</span><h2>Repeat a day or short profile</h2>
  <HelpNote title="Repeating a short profile" label="How repetition works">Upload one complete day, or several consecutive days, and repeat the pattern over the period you choose. Power values stay the same; intervals are repeated in chronological order.</HelpNote>
  <div className="formgrid">
   <label className="field"><span>Profile to repeat <b className="required">*</b></span><select aria-label="Profile to repeat" value={profile} disabled={busy} onChange={e=>{Selected(e.target.value);Start(null);}}><option value="" disabled>Select a supplied profile</option>{names.map(n=><option key={n}>{n}</option>)}</select><em>{saved?'The saved original pattern will be used again.':rows.length?`${rows.length} rows · ${sourceDays} days at the selected time step.`:'Upload, paste or enter the source rows first.'}</em></label>
   <div className="field"><span>Repeat to cover <b className="required">*</b><InfoPopover title="Repeat to cover">A full year contains 365 or 366 days, depending on the start date.</InfoPopover></span><select aria-label="Repeat to cover" value={mode} disabled={busy} onChange={e=>{Mode(e.target.value);Annualize(false);}}><option value="Full year">One full year</option><option value="Custom days">Custom number of days</option></select></div>
   <div className="field"><span>Output start date and time <b className="required">*</b><InfoPopover title="Output start date and time">Local interval start. Taken from your supplied timestamps when available; otherwise enter it explicitly.</InfoPopover></span><input aria-label="Repeat start date and time" type="datetime-local" value={stamp} disabled={busy} onChange={e=>Start(e.target.value)}/></div>
   {mode==='Custom days'&&<div className="field"><span>Days to generate <b className="required">*</b><InfoPopover title="Days to generate">Total output days, not number of copies. Range: 1–366.</InfoPopover></span><input aria-label="Days to generate" type="number" min="1" max="366" step="1" value={days} disabled={busy} onChange={e=>Days(e.target.value)}/></div>}
  </div>
  {outputRows&&rows.length>0?<div className="repeatpreview"><b>{rows.length.toLocaleString('en-GB')} source rows</b><span>repeated over</span><b>{outputDays} days</b><span>to create</span><b>{outputRows.toLocaleString('en-GB')} intervals</b></div>:<p>Select a source, start date and duration to see the resulting number of intervals.</p>}
  {mode==='Custom days'&&<label className="toggle"><input type="checkbox" checked={annualize} disabled={busy} onChange={e=>Annualize(e.target.checked)}/>Use this generated period as an annual sample: annual energy and variable costs = simulated totals × 8760 / simulated hours. A full-year output uses factor 1.</label>}
  <HelpNote title="What profile repetition changes">The generated rows replace this profile; its original pattern is retained. The final partial cycle is truncated to the requested duration. Battery SOC is carried across days. Random blackout events are generated on the expanded calendar at run time.</HelpNote>
  <div className="actions"><button className="primary" disabled={busy||!profile} onClick={()=>apply({profile,mode,start:stamp,days:days===''?null:Number(days),columns,annualize})}>Repeat profile</button>{saved&&<button disabled={busy} onClick={()=>restore(profile)}>Restore original pattern</button>}</div>
  {audit&&<div className="notice" role="status"><b>Profile expanded: {audit.source_rows} rows became {audit.output_rows.toLocaleString('en-GB')} intervals.</b><p>{audit.start} to {audit.end_exclusive} (end excluded). {audit.columns==='Load only'?'Load and priority load repeated.':'All supplied columns repeated.'} {audit.annualization_factor===1?'Full-year energy is used directly.':`Annual totals use factor ${Number(audit.annualization_factor).toFixed(3)}.`}</p></div>}
 </section>;
}
