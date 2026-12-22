import {profileTimestamp} from './profile-time.ts';

type D=Record<string,any>;
type Slot={timestamp:string,time:number};

function calendars(project:D,field:string){
  if(!['pv_capacity_factor','pv_power_kW','irradiance_W_m2'].includes(field)){
    throw new Error('Choose a solar value type.');
  }
  const groups=new Map<string,Slot[]>();
  const step=project.settings?.step;
  if(![.25,.5,1].includes(step))throw new Error('Set the load time step before importing solar data.');
  for(const row of project.profiles||[]){
    const profile=String(row.profile??'Base'),time=profileTimestamp(row.timestamp);
    if(!profile.trim()||!Number.isFinite(time))throw new Error('Check the profile names and timestamps in the load calendar.');
    if(!groups.has(profile))groups.set(profile,[]);
    groups.get(profile)!.push({timestamp:row.timestamp,time});
  }
  if(!groups.size)throw new Error('Import a load calendar first.');
  for(const slots of groups.values()){
    slots.sort((a,b)=>a.time-b.time);
    if(slots.some((s,i)=>i>0&&s.time-slots[i-1].time!==step*3600000)){
      throw new Error('Check the load calendar for gaps, duplicate timestamps or a different time step.');
    }
  }
  return groups;
}

/** Positional input is unambiguous only for a single shared load calendar. */
export function pastedSolarRows(project:D,text:string,field:string):D[]{
  const groups=calendars(project,field);
  const [profile,slots]=groups.entries().next().value!;
  for(const other of groups.values()){
    if(other.length!==slots.length||other.some((s,i)=>s.time!==slots[i].time)){
      throw new Error('The load calendars differ. Use a file with profile names and timestamps.');
    }
  }
  const lines=text.split(/\r\n|\n|\r/);
  if(lines.at(-1)==='')lines.pop(); // Excel may end the clipboard selection with one newline.
  if(lines.length!==slots.length){
    throw new Error('Paste '+slots.length.toLocaleString('en-GB')+' values, one per interval without a header. Received '+lines.length.toLocaleString('en-GB')+'.');
  }
  return lines.map((line,i)=>{
    const token=line.trim(),value=Number(token.replace(',','.'));
    if(line.includes('\t')||!/^(?:\d+(?:[.,]\d+)?|[.,]\d+)(?:[eE][+-]?\d+)?$/.test(token)||!Number.isFinite(value)){
      throw new Error('Row '+(i+1)+' needs one non-negative number. Enter 0 for no production.');
    }
    if(field==='pv_capacity_factor'&&value>1)throw new Error('Row '+(i+1)+' exceeds 1. Choose PV power in kW for absolute values.');
    return {profile,timestamp:slots[i].timestamp,[field]:value};
  });
}

export function solarTemplate(project:D,field:string):string{
  const lines=['profile,timestamp,'+field];
  for(const [profile,slots] of calendars(project,field)){
    if(/^[\s]*[=+@-]|[\x00-\x1f]/.test(profile)){
      throw new Error('Rename the load profile before exporting a spreadsheet. Avoid leading =, +, - or @ signs and control characters.');
    }
    const name=/[",;]/.test(profile)?'"'+profile.replaceAll('"','""')+'"':profile;
    for(const slot of slots)lines.push(name+','+slot.timestamp+',');
  }
  return lines.join('\r\n')+'\r\n';
}

/** The JRC can return a maintenance page even with HTTP 200. Older proxies
 * wrap its JSON parsing error in a 502, which must not reach the user. */
export async function readPVGIS(response:Response):Promise<D>{
  const unavailable='PVGIS did not return hourly production. Try again later, choose “Import or paste” or choose “Reuse a project”. Your inputs are unchanged.';
  let payload:D;
  try{payload=await response.json();}
  catch{throw new Error(unavailable);}
  if(!response.ok){
    const error=payload?.error;
    if(response.status===400&&typeof error==='string'&&error.length<=200&&/^(Invalid PVGIS parameter|Select a PVGIS database)[\w :,.-]*$/.test(error)){
      throw new Error(error);
    }
    throw new Error(unavailable);
  }
  const hours=payload?.data?.outputs?.hourly;
  if(!Array.isArray(hours)||!hours.length||typeof payload?.source!=='string'||!payload.source.trim()){
    throw new Error(unavailable);
  }
  return payload;
}
