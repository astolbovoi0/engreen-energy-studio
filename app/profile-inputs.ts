import {profileCoverage} from './profile-coverage.ts';
import {profileTimestamp} from './profile-time.ts';
import {inputCurrency} from './currency-inputs.ts';
import type {Issue} from './workflow.ts';

type D=Record<string,any>;
export const loadColumns=['profile','timestamp','load_kW','load_kWh','priority_load_kW'];
export const scopedColumns={load:loadColumns,grid:['profile','timestamp','grid_available'],prices:['profile','timestamp','grid_price','export_price']};
export type ProfileScope=keyof typeof scopedColumns;
const supplied=(v:any)=>v!==null&&v!==undefined&&String(v).trim()!=='';
const valid=(v:any)=>supplied(v)&&typeof v!=='boolean'&&Number.isFinite(Number(v))&&Number(v)>=0;

export function loadSummary(project:D){
  const counts=new Map<string,{missingLoad:number,invalidLoad:number}>();
  for(const row of project.profiles){
    const name=String(row.profile||'Unnamed');
    let count=counts.get(name);if(!count){count={missingLoad:0,invalidLoad:0};counts.set(name,count);}
    const hasPower=supplied(row.load_kW),hasEnergy=supplied(row.load_kWh);
    if(!hasPower&&!hasEnergy)count.missingLoad++;
    else if(hasPower&&!valid(row.load_kW)||hasEnergy&&!valid(row.load_kWh)||valid(row.load_kW)&&valid(row.load_kWh)&&Math.abs(Number(row.load_kW)*project.settings.step-Number(row.load_kWh))>1e-7*Math.max(1,Number(row.load_kWh)))count.invalidLoad++;
  }
  return profileCoverage(project).map(coverage=>{
    return {...coverage,...counts.get(coverage.profile)!};
  });
}
export function repeatableProfiles(project:D){
  return profileCoverage(project).filter(row=>!row.ok&&(row.hours===null||row.hours<8760)).map(row=>row.profile);
}
/** Group presentation only; row-level validation remains available to the editor. */
export function summarizeProfileIssues(issues:Issue[],project:D):Issue[]{
  const groups=new Map<string,number>(),missingIssues=new Set<Issue>();
  for(const issue of issues){
    if(!/^profiles\.\d+\.load_kW$/.test(issue.path)||!issue.message.includes('supply average kW or interval kWh'))continue;
    const name=String(project.profiles[Number(issue.path.split('.')[1])]?.profile||'Unnamed');
    groups.set(name,(groups.get(name)||0)+1);missingIssues.add(issue);
  }
  const handled=new Set<string>();
  return issues.flatMap(issue=>{
    const match=issue.path.match(/^profiles\.(\d+)\.load_kW$/);
    if(!match)return [issue];
    const name=String(project.profiles[Number(match[1])]?.profile||'Unnamed'),group=groups.get(name);
    if(!group||group<2)return [issue];
    if(issue.message==='At least one load value must be positive.')return [];
    if(!missingIssues.has(issue))return [issue];
    if(handled.has(name))return [];handled.add(name);
    return [{...issue,path:'profiles',row:undefined,page:'Load profiles',label:name+' · load data',message:`${group.toLocaleString('en-GB')} intervals have no load value. Import average power (kW) or interval energy (kWh). Setting a year creates dates, not consumption values.`}];
  });
}

/** Match by profile and actual timestamp, never by row position. */
export function columnImportPlan(project:D,parsed:D,fields:string[],step:number|null){
  const existing:D[]=project.profiles||[],incoming:D[]=parsed.profiles||[];
  const key=(r:D)=>String(r.profile)+'\0'+profileTimestamp(r.timestamp);
  const present=new Map(existing.map(r=>[key(r),r])),seen=new Set<string>();
  const names=[...new Set<string>(incoming.map(r=>String(r.profile)))];
  const currencies=Object.entries(parsed.source?.price_currencies||{});
  let error='';
  if(!incoming.length)error='There are no data rows to import.';
  else if(!fields.length)error='Map at least one value column for this section.';
  else if(step!==project.settings.step)error='Use the same time step as the load calendar. No resampling is performed.';
  else if(parsed.summary?.inferred_step!=null&&Math.abs(parsed.summary.inferred_step-Number(step))>1e-8)error='The source time step does not match the load calendar.';
  else if(currencies.some(([field,currency])=>currency!==inputCurrency(project,'profiles.'+field)))error='The source price currency must match its purchase or revenue input currency. Set the currency in Currencies and exchange rates; import preserves the supplied amounts.';
  else if(present.size!==existing.length)error='Correct duplicate timestamps in the load calendar before importing values.';
  for(const row of incoming){
    if(error)break;
    const id=key(row);
    if(!Number.isFinite(profileTimestamp(row.timestamp)))error='Every imported row needs a valid timestamp matching the load calendar.';
    else if(seen.has(id))error='The source contains duplicate timestamps for a profile.';
    else if(!present.has(id))error='The source profile names and timestamps must match the existing load calendar.';
    seen.add(id);
  }
  const targetRows=existing.filter(r=>names.includes(String(r.profile)));
  if(!error&&targetRows.some(r=>!seen.has(key(r))))error=`Supply all ${targetRows.length.toLocaleString('en-GB')} intervals of the selected load profiles.`;
  return {incomingNames:names,matchingNames:names,retained:existing,removedNames:[],replacedNames:[],missingYearProfiles:[],stepChanged:false,removedRows:0,retainedRows:existing.length,resultingRows:existing.length,resultingProfiles:new Set(existing.map(r=>r.profile)).size,error};
}
export function mergeProfileColumns(project:D,parsed:D,fields:string[],step:number,scope:string){
  const plan=columnImportPlan(project,parsed,fields,step);if(plan.error)throw new Error(plan.error);
  const key=(r:D)=>String(r.profile)+'\0'+profileTimestamp(r.timestamp);
  const incoming=new Map<string,D>(parsed.profiles.map((r:D)=>[key(r),r]));
  const profiles=project.profiles.map((row:D)=>{
    const update=incoming.get(key(row));if(!update)return row;
    return {...row,...Object.fromEntries(fields.map(field=>[field,update[field]??null]))};
  });
  return {...project,settings:{...project.settings,inputs_reviewed:false},profiles,sources:[...(project.sources||[]),{kind:'Profile column import',scope,fields,...parsed.source,rows:parsed.profiles.length,imported_at:new Date().toISOString()}]};
}
