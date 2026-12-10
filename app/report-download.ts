type D=Record<string,any>;
export type ReportKind='combined'|'energy'|'finance'|'boq';
export const filenames={combined:'Engreen_Annual_Results',energy:'Engreen_Energy',finance:'Engreen_Cash_Flow',boq:'Engreen_BoQ'};
export function compactRun(project:D,entry:D){
 const profile=entry.inputs.years[0].profile;
 const first=project.profiles.find((r:D)=>r.profile===profile);
 return {name:entry.name,inputs:{...entry.inputs,profile_patterns:[],profiles:first?[first]:[]},result:{...entry.result,dispatch:[]},bau:entry.bau?{...entry.bau,dispatch:[]}:null};
}
export function workbookBytes(out:D){
 if(!out.xlsx)throw new Error('The Excel report was empty. Please recalculate the study.');
 return Uint8Array.from(atob(out.xlsx),c=>c.charCodeAt(0));
}
// XLSX is already compressed. Stream the ZIP without expanding workbooks or
// holding all the interval rows in memory at once.
export async function dispatchArchive(annual:D[],summary:Uint8Array,fetchYear:(year:number,index:number,total:number)=>Promise<Uint8Array>){
 const {Zip,ZipPassThrough}=await import('fflate');
 const chunks:BlobPart[]=[];
 let finished=false;
 const archive=new Zip((error,chunk,final)=>{
  if(error)throw error;
  chunks.push(new Uint8Array(chunk));
  if(final)finished=true;
 });
 function add(filename:string,contents:Uint8Array){
  const part=new ZipPassThrough(filename);
  archive.add(part);
  part.push(contents,true);
 }
 add(filenames.combined+'.xlsx',summary);
 const actual=annual.filter(y=>!y.estimated);
 for(const [i,item] of actual.entries()){
  const data=await fetchYear(item.year,i+1,actual.length);
  add('Dispatch_year_'+String(item.year).padStart(2,'0')+'.xlsx',data);
 }
 archive.end();
 if(!finished)throw new Error('The dispatch archive could not be completed.');
 return new Blob(chunks,{type:'application/zip'});
}
