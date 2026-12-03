import {profileTimestamp} from './profile-time.ts';
type D=Record<string,any>;
export function rebaseLoadCalendar(project:D,profile:string,start:string):D {
 const first=profileTimestamp(start),step=Number(project.settings.step)*3600000;
 if(!Number.isFinite(first)||![.25,.5,1].includes(project.settings.step))throw new Error('Enter a valid local start date and time and select the time step.');
 const old=project.profiles.filter((r:D)=>r.profile===profile);
 if(!old.length)throw new Error('Choose a profile containing load data.');
 let index=0;
 const profiles=project.profiles.map((r:D)=>r.profile!==profile?r:{...r,timestamp:new Date(first+index++*step).toISOString().slice(0,19).replace('T',' '),pv_capacity_factor:null,irradiance_W_m2:null});
 return {...project,profiles,settings:{...project.settings,inputs_reviewed:false},calendar_history:[...(project.calendar_history||[]),{profile,rows:old.map((r:D)=>({timestamp:r.timestamp,pv_capacity_factor:r.pv_capacity_factor,irradiance_W_m2:r.irradiance_W_m2})),changed_at:new Date().toISOString()}],sources:[...(project.sources||[]),{kind:'Load calendar correction',profile,previous_start:old[0].timestamp,new_start:start,rows:old.length,solar_cleared:true,method:'Chronological relabelling at the selected step; demand values and row order unchanged. PVGIS must be retrieved again. Review any imported blackout and price calendars.',changed_at:new Date().toISOString()}]};
}
