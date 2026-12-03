'use client';
import {useState} from 'react';
import {fieldId} from './workflow';
type D=Record<string,any>;
export default function ConstantLoad({project,change,busy,onMessage}:{project:D,change:(p:D)=>void,busy:boolean,onMessage:(text:string)=>void}){
  const saved=project.sources?.findLast((item:D)=>item.kind==='Constant load');
  const savedRows=saved?project.profiles.filter((row:D)=>row.profile===saved.profile):[];
  const applied=savedRows.length>0&&savedRows.every((row:D)=>row.load_kW===saved.load_kW);
  const [enabled,Enabled]=useState(applied),[selected,Selected]=useState(saved?.profile||''),[power,Power]=useState(saved?String(saved.load_kW):''),[error,ErrorText]=useState('');
  const names=[...new Set<string>(project.profiles.map((row:D)=>String(row.profile)))];
  const profile=names.includes(selected)?selected:names.length===1?names[0]:'';
  const rows=project.profiles.filter((row:D)=>row.profile===profile);
  function apply(){
    const value=Number(power),step=Number(project.settings.step);
    if(!power.trim()||!Number.isFinite(value)||value<0){ErrorText('Enter a non-negative constant load in kW.');return;}
    if(!profile||![.25,.5,1].includes(step)){ErrorText('Create or import the load calendar and select its time step first.');return;}
    const next={...project,profiles:project.profiles.map((row:D)=>row.profile===profile?{...row,load_kW:value,load_kWh:value*step}:row),
      profile_patterns:(project.profile_patterns||[]).filter((item:D)=>item.profile!==profile),
      sources:[...(project.sources||[]).filter((item:D)=>!(item.kind==='Profile repetition'&&item.profile===profile)),{kind:'Constant load',profile,load_kW:value,rows:rows.length}]};
    change(next);ErrorText('');onMessage(`Applied ${value} kW to ${rows.length.toLocaleString('en-GB')} intervals of ${profile}.`);
  }
  return <section className="card" aria-label="Constant load"><label className="toggle"><input type="checkbox" checked={enabled} disabled={busy} onChange={event=>Enabled(event.target.checked)}/>Use a constant load</label>
    {enabled&&<><p>Enter average power once and apply it to every interval of the selected load calendar.</p>
      {!names.length?<p>Create or import the calendar below before applying a constant load.</p>:<div className="formgrid"><label className="field"><span>Load profile</span><select aria-label="Constant load profile" value={profile} onChange={event=>Selected(event.target.value)}><option value="" disabled>Choose a profile</option>{names.map(name=><option key={name}>{name}</option>)}</select></label><label className="field"><span>Constant load (kW)</span><input id={fieldId('constant-load')} aria-label="Constant load (kW)" type="number" min="0" step="any" value={power} disabled={busy} onChange={event=>Power(event.target.value)}/></label></div>}
      {error&&<p className="warning" role="alert">{error}</p>}
      <button disabled={busy||!rows.length} onClick={apply}>Apply to {rows.length.toLocaleString('en-GB')} intervals</button>
    </>}
  </section>;
}
