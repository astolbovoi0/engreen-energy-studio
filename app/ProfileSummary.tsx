'use client';
import {useMemo} from 'react';
import {loadSummary} from './profile-inputs';
type D=Record<string,any>;
export default function ProfileSummary({project,edit,restore,busy}:{project:D,edit:()=>void,restore:(id:string)=>void,busy:boolean}){
  const rows=useMemo(()=>loadSummary(project),[project.profiles,project.settings.step,project.profile_patterns]);
  if(!rows.length||!rows.every(row=>row.ok))return null;
  return <section className="card" aria-label="Annual load summary"><h2>Your annual load calendar</h2>
    {rows.map(row=><div key={row.profile}><h3>{row.profile}</h3><p>{row.rows.toLocaleString('en-GB')} intervals · {row.hours?.toLocaleString('en-GB')} hours · {project.settings.step*60} minutes per interval.</p>
      {row.missingLoad>0?<p className="warning" role="alert">Load data is missing in {row.missingLoad.toLocaleString('en-GB')} intervals. Import your load file or paste its table above. The year is already set; dates alone do not contain consumption values.</p>:row.invalidLoad>0?<p className="warning" role="alert">Check the load values in {row.invalidLoad.toLocaleString('en-GB')} intervals.</p>:<p className="success">Annual load values supplied. Repeating this profile is unnecessary.</p>}
      {project.profile_patterns?.some((x:D)=>x.profile===row.profile)&&<button disabled={busy} onClick={()=>restore(row.profile)}>Restore original pattern for {row.profile}</button>}
    </div>)}
    <button disabled={busy} onClick={edit}>Edit or add load data</button>
  </section>;
}
