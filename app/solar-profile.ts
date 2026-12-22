import {profileTimestamp} from './profile-time.ts';

type D=Record<string,any>;
export type SolarProfileOptions={
  field:'pv_capacity_factor'|'pv_power_kW'|'irradiance_W_m2';
  name:string;
  referenceKWp?:number;
  pr?:number;
  matchYearless?:boolean;
  sourceStep?:number;
};

function number(value:unknown,label:string){
  if(typeof value==='string'&&/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(value.trim()))value=Number(value);
  if(typeof value!=='number'||!Number.isFinite(value)||value<0)
    throw new Error(label+' must be a non-negative number. Enter 0 for intervals without production.');
  return value;
}

function stepHours(step:unknown){
  if(typeof step!=='number'||![.25,.5,1].includes(step))
    throw new Error('Choose a 15, 30 or 60 minute interval for the profile.');
  return step;
}

// Keep separate indices for profiles sharing a calendar. Local times are parsed
// without a timezone conversion, even when the browser observes daylight saving.
function indexRows(rows:D[],label:string,step:number,yearless:boolean){
  if(!Array.isArray(rows)||!rows.length)throw new Error('Supply the '+label+' profile first.');
  const groups=new Map<string,Map<number,number>>();
  const dates=new Map<string,number[]>();
  for(const [i,row] of rows.entries()){
    const time=profileTimestamp(row?.timestamp);
    if(!Number.isFinite(time))throw new Error('Invalid '+label+' timestamp in row '+(i+1)+'.');
    const name=String(row.profile??'').trim()||'Base';
    if(!groups.has(name)){groups.set(name,new Map());dates.set(name,[]);}
    // A leap year keeps 29 February distinct from 1 March. Both calendars
    // must contain the same slots, including leap day, to match successfully.
    const key=yearless?new Date(time).setUTCFullYear(2000):time;
    const slots=groups.get(name)!;
    if(slots.has(key))throw new Error('Duplicate '+label+' interval in '+name+' at '+row.timestamp+'.');
    slots.set(key,i);
    dates.get(name)!.push(time);
  }
  for(const [name,stamps] of dates){
    stamps.sort((a,b)=>a-b);
    if(stamps.some((t,i)=>i>0&&t-stamps[i-1]!==step*3600000))
      throw new Error('Check for missing intervals or a different time step in '+label+' profile '+name+'.');
  }
  return groups;
}

function solarValues(rows:D[],options:SolarProfileOptions){
  const {field,referenceKWp,pr}=options;
  if(!['pv_capacity_factor','pv_power_kW','irradiance_W_m2'].includes(field))
    throw new Error('Choose AC factor, PV power or irradiance.');
  const kwp=field==='pv_power_kW'?number(referenceKWp,'Reference capacity (kWp)'):1;
  if(!kwp)throw new Error('Reference capacity must be greater than zero kWp.');
  if(field==='irradiance_W_m2'&&(typeof pr!=='number'||!Number.isFinite(pr)||pr<=0||pr>1))
    throw new Error('The performance ratio must be greater than 0 and no higher than 1.');
  return rows.map(row=>{
    const value=number(row[field],'Solar input at '+row.timestamp)/kwp;
    if(field!=='irradiance_W_m2'&&value>1)
      throw new Error('PV AC factor must be between 0 and 1 at '+row.timestamp+'. Check the units and reference capacity.');
    return value;
  });
}

/** Read the solar inputs only. Never restore a saved run or replace the active project. */
export function readSolarProject(data:D):D{
  const p=data?.project??data;
  if(p?.version!==2||!p.settings||!Array.isArray(p.profiles))
    throw new Error('Choose an Engreen v2 project, saved project or run JSON.');
  const mode=p.settings.pv_mode;
  if(mode!=='AC factor'&&mode!=='Irradiance')throw new Error('The selected project has no active solar series.');
  indexRows(p.profiles,'solar',stepHours(p.settings.step),false);
  solarValues(p.profiles,{field:mode==='AC factor'?'pv_capacity_factor':'irradiance_W_m2',name:p.settings.name,pr:p.settings.pv_pr});
  return p;
}

/** Validate every profile before applying any value. Only solar inputs change. */
export function applySolarProfile(project:D,rows:D[],options:SolarProfileOptions):D{
  const step=stepHours(project.settings.step),yearless=options.matchYearless===true;
  if(options.sourceStep!=null&&options.sourceStep!==step)
    throw new Error('The solar time step must match the load calendar. No resampling is performed.');
  const target=indexRows(project.profiles,'load',step,yearless);
  const source=indexRows(rows,'solar',step,yearless);
  const values=solarValues(rows,options);
  const sole=source.size===1?source.values().next().value:undefined;
  if(!sole&&source.size!==target.size)throw new Error('Supply one solar profile or one matching profile for each load profile.');
  const irradiance=options.field==='irradiance_W_m2';
  const destination=irradiance?'irradiance_W_m2':'pv_capacity_factor';
  const profiles:D[]=new Array(project.profiles.length);
  for(const [name,slots] of target){
    const incoming=sole??source.get(name);
    if(!incoming)throw new Error('No matching solar profile for '+name+'. Check the profile names.');
    if(incoming.size!==slots.size)
      throw new Error(name+' needs '+slots.size+' solar intervals. Found '+incoming.size+'. Check the dates and leap day.');
    for(const [key,i] of slots){
      const j=incoming.get(key),row=project.profiles[i];
      if(j===undefined)throw new Error('No matching solar input for '+name+' at '+row.timestamp+'. Check the calendar and local time.');
      const updated={...row};
      delete updated.pv_capacity_factor;
      delete updated.irradiance_W_m2;
      delete updated.pv_power_kW;
      updated[destination]=values[j];
      profiles[i]=updated;
    }
  }
  // Both the active binding and the old source label trigger linked-data checks.
  // Archive the source in place, retaining its original parameters for review.
  const linked={...project.linked_data};
  delete linked.pvgis;
  const sources=(project.sources||[]).map((s:D)=>s.kind==='PVGIS'?{...s,kind:'Previous PVGIS'}:s);
  const settings={...project.settings,pv_mode:irradiance?'Irradiance':'AC factor',inputs_reviewed:false};
  if(irradiance)settings.pv_pr=options.pr;
  sources.push({kind:'Solar profile import',name:options.name,field:options.field,step,
    profiles:[...source.keys()],targets:[...target.keys()],rows:rows.length,matchYearless:yearless,
    ...(options.field==='pv_power_kW'?{referenceKWp:options.referenceKWp}:{}),
    ...(irradiance?{pr:options.pr}:{}),imported_at:new Date().toISOString()});
  return {...project,settings,profiles,sources,...(project.linked_data?{linked_data:linked}:{})};
}
