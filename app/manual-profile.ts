import {profileTimestamp} from './profile-time.ts';

type D=Record<string,any>;
export type ManualProfilePeriod='day'|'week'|'year'|'custom';
export type ManualProfileOptions={name:string;start:string;step:number|null;period:ManualProfilePeriod;intervals:number|null};
const timestamp=(value:number)=>new Date(value).toISOString().slice(0,19).replace('T',' ');

/** Plan a timestamp-only profile. The preview does not allocate or alter rows. */
export function manualProfilePlan(project:D,options:ManualProfileOptions){
  const name=options.name.trim(),start=profileTimestamp(options.start),step=options.step;
  let intervals=0,error='';
  if(!name)error='Give the new profile a name.';
  else if((project.profiles||[]).some((row:D)=>row.profile===name))error='That name is already in use. Choose another name to keep the existing profile.';
  else if(!Number.isFinite(start))error='Choose a valid start date and time.';
  else if(step===null||![.25,.5,1].includes(step))error='Choose an interval duration: 15, 30 or 60 minutes.';
  else if((project.profiles||[]).length&&step!==project.settings?.step)error='Use the same interval duration as the existing profiles. Import a replacement profile to change the project resolution.';
  else if(options.period==='year'){
    const first=new Date(start),end=new Date(start);end.setUTCFullYear(end.getUTCFullYear()+1);
    if(first.getUTCMonth()!==end.getUTCMonth()||first.getUTCDate()!==end.getUTCDate())error='For a full year, choose a start date other than 29 February, or enter a custom number of intervals.';
    else intervals=(end.getTime()-start)/(step*3600000);
  }else if(options.period==='day')intervals=24/step;
  else if(options.period==='week')intervals=168/step;
  else if(options.period==='custom')intervals=options.intervals??0;
  else error='Choose how much time the profile should cover.';
  if(!error&&(!Number.isInteger(intervals)||intervals<1||intervals*Number(step)>8784))error=`Enter a whole number of intervals covering no more than 366 days (${(8784/Number(step)).toLocaleString('en-GB')} intervals at ${Number(step)*60} minutes).`;
  const hours=error?null:intervals*Number(step);
  return {name,error,intervals: error?0:intervals,hours,start:Number.isFinite(start)?timestamp(start):null,end:hours===null?null:timestamp(start+hours*3600000),step};
}

/** Add empty demand cells explicitly, without copying or replacing existing values. */
export function createManualProfile(project:D,options:ManualProfileOptions){
  const plan=manualProfilePlan(project,options);
  if(plan.error)throw new Error(plan.error);
  const start=profileTimestamp(plan.start);
  const rows=Array.from({length:plan.intervals},(_,index)=>({profile:plan.name,timestamp:timestamp(start+index*Number(plan.step)*3600000)}));
  return {...project,settings:{...project.settings,step:plan.step,inputs_reviewed:false},profiles:[...(project.profiles||[]),...rows]};
}
