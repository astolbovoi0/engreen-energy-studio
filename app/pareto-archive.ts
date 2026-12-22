import {compactRun,workbookBytes} from './report-download.ts';
import {statementForExport} from './statement-export.ts';
import {selectedKpis} from './financial-kpis.ts';

type D=Record<string,any>;
type Engine=(action:string,payload:D)=>Promise<any>;
type Design={code:string;result:D};
const keys=['pv','battery','power','diesel','grid'];
const sameSizes=(a:D,b:D)=>keys.every(k=>a[k]===b[k]);

export function frontDesigns(entry:D){
  const points:D[]=entry.search?.pareto?.points||[];
  // Keep the original indices, even if diagnostic rows are present in an old run.
  return points.map((point,index)=>({point,code:'N1_P'+String(index+1).padStart(3,'0')}))
    .filter(({point})=>point.feasible!==false);
}

export function globalPayload(project:D,entry:D){
  const {profiles,currency_inputs}=project;
  return {project:{profiles,currency_inputs},entry:{...entry,result:{...entry.result,dispatch:[]},
    bau:entry.bau?{...entry.bau,dispatch:[]}:null}};
}

export function combinedRun(project:D,inputs:D,entry:D,code?:string){
  const run=compactRun(inputs,entry);
  const design_code=code??frontDesigns(entry).find(item=>sameSizes(item.point.sizes,entry.result.sizes))?.code;
  return {...run,case:entry.case,budget_reference:entry.budget_reference,budget_variant:entry.budget_variant,
    design_code,financial_kpis:selectedKpis(project),finance_statement:statementForExport(project,run)};
}

// Replay only the current profile, keeping its original row numbers for currency inputs.
export function dispatchPayload(project:D,entry:D,year:number,windowInfo:D={year}){
  const profile=entry.result.annual[year-1].profile;
  const rows:D[]=[];
  project.profiles.forEach((row:D,i:number)=>{if(String(row.profile??'Base')===profile)rows.push({...row,_row:i+7});});
  return {scenario:entry.name,year,result:{dispatch_window:windowInfo,
    project:{settings:project.settings,currency_inputs:project.currency_inputs,profiles:rows},
    results:[{name:entry.name,case:entry.case,inputs:{...entry.inputs,profile_patterns:[]},
      result:{sizes:entry.result.sizes,annual:entry.result.annual}}]}};
}

// Use the very same full-horizon results as Global results. Never overwrite the
// run on screen or substitute its starting state for a different Pareto design.
export async function* paretoFiles(project:D,inputs:D,entry:D,engine:Engine,progress:(label:string)=>void){
  const front=frontDesigns(entry);
  if(!front.length)throw new Error('No feasible Pareto designs in this scenario.');
  progress('Building the comparison workbook for '+front.length+' Pareto designs…');
  const batch:{designs:Design[];workbook:Uint8Array}=await engine('global_report',{...globalPayload(inputs,entry),pareto_archive:true});
  if(batch.designs?.length!==front.length)throw new Error('The saved Pareto front could not be reproduced. Recalculate before exporting.');
  yield {name:'Global_results.xlsx',bytes:batch.workbook};
  for(const [index,{code,result}] of batch.designs.entries()){
    if(code!==front[index].code||!sameSizes(result.sizes,front[index].point.sizes)||
        result.annual?.length!==entry.result.annual.length||result.financial?.years?.length!==result.annual.length)
      throw new Error('The design or time horizon differs from the saved study. Please recalculate.');
    const candidate={name:entry.name,inputs:entry.inputs,case:entry.case,bau:entry.bau,
      budget_reference:entry.budget_reference,budget_variant:entry.budget_variant,result};
    const label='Design '+(index+1)+' of '+front.length+' · '+code+' · ';
    progress(label+'Annual energy and financial results');
    const run=combinedRun(project,inputs,candidate,code);
    const annual=await engine('annual_report',{kind:'combined',run});
    yield {name:code+'/'+code+'_Results.xlsx',bytes:workbookBytes(annual)};
    for(const [i,row] of result.annual.entries()){
      if(row.year!==i+1||!!row.estimated!==!!entry.result.annual[i].estimated)
        throw new Error('The dispatch calendar differs from the saved study. Please recalculate.');
      if(row.estimated)continue;
      progress(label+'Dispatch year '+row.year+' of '+result.annual.length);
      const payload=dispatchPayload(inputs,candidate,row.year);
      const bytes:Uint8Array=await engine('dispatch_export',{...payload,archive_binary:true});
      const year=String(row.year).padStart(2,'0');
      yield {name:code+'/Dispatch/'+code+'_Dispatch_year_'+year+'.xlsx',bytes};
    }
  }
}

export async function paretoArchive(files:AsyncIterable<{name:string;bytes:Uint8Array}>){
  const {Zip,ZipPassThrough}=await import('fflate');
  // XLSX is already compressed. Let the browser spool finished workbooks as
  // immutable blobs instead of retaining a JS byte array for every year.
  const chunks:Blob[]=[];
  let finished=false,size=0,count=0;
  const zip=new Zip((error,chunk,final)=>{
    if(error)throw error;
    size+=chunk.byteLength;
    if(size>=0xffffffff)throw new Error('The archive exceeds 4 GB. Download individual designs instead.');
    chunks.push(new Blob([chunk as Uint8Array<ArrayBuffer>]));
    if(final)finished=true;
  });
  for await(const {name,bytes} of files){
    if(!bytes?.byteLength)throw new Error('Missing workbook '+name);
    if(++count>=65535)throw new Error('Too many files for one archive. Download individual designs instead.');
    const file=new ZipPassThrough(name);
    zip.add(file);
    file.push(bytes,true);
  }
  zip.end();
  if(!finished||!count)throw new Error('The Pareto archive could not be completed.');
  return new Blob(chunks,{type:'application/zip'});
}
