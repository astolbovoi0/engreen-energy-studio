import {loadPyodide} from 'https://cdn.jsdelivr.net/pyodide/v314.0.7/full/pyodide.mjs';
let runtime,activeRequest;
function engineLine(text){
 const prefix='__ENGREEN_PROGRESS__';
 if(text.startsWith(prefix)){try{postMessage({type:'progress',id:activeRequest,progress:JSON.parse(text.slice(prefix.length))});return;}catch{}}
 postMessage({type:'log',id:activeRequest,text});
}
async function ready(){
 if(!runtime)runtime=(async()=>{
  postMessage({type:'progress',id:activeRequest,progress:{kind:'engine_start',phase:'Loading calculation tools',message:'Loading the shared calculation engine for this browser…'}});
  const p=await loadPyodide({stdout:engineLine,stderr:engineLine});
  const files=['engine-libs.zip','Engreen_Master.xlsx','model.py','autonomy.py','run_audit.py','solar_projection.py','lcoe.py','demand.py','cash_flow_report.py','annual_reports.py','flex_report.py','flex_econ.py','flex_dispatch.py','flex_summary.py','service_levels.py','currency_inputs.py','currency_options.json','system_config.py','system_options.json','diesel_options.json','service_options.json','investment_options.json','investment.py','search_options.json','sizing_search.py','pareto.py','irr.py','reference_master.py','existing_assets.py','existing_options.json','progress.py','project_io.py','reports.py','dispatch_report.py','bridge.py','schema.json'];
  await Promise.all(files.map(async name=>{
   const r=await fetch('./'+name,{cache:'no-store'});if(!r.ok)throw new Error('Required model file is unavailable: '+name);p.FS.writeFile(name,new Uint8Array(await r.arrayBuffer()));
  }));
  await p.runPythonAsync('import zipfile\nzipfile.ZipFile("engine-libs.zip").extractall(".")\nimport bridge');return p;
 })().catch(e=>{runtime=null;throw e;});return runtime;
}
// Imports and calculations share one Python runtime and one temporary input file.
// Process requests in order so simultaneous UI actions cannot mix their inputs.
let queue=Promise.resolve();
self.onmessage=({data})=>{queue=queue.then(async()=>{try{activeRequest=data.id;postMessage({type:'progress',id:data.id,progress:{kind:'task_start',phase:'Preparing operation',message:data.type==='dispatch_export'?'Preparing the complete dispatch as a readable Excel workbook…':data.type==='export'?'Building the Excel workbook and its formulas…':data.type==='validate'?'Checking the project inputs and enabled scenarios…':data.type==='run'?'Preparing the simulation and optimization engine…':'Preparing the requested operation…'}});const p=await ready();postMessage({type:'progress',id:data.id,progress:{kind:'task_running',phase:data.type==='dispatch_export'?'Building dispatch Excel':data.type==='export'?'Building Excel report':data.type==='validate'?'Checking inputs':'Preparing calculation',message:data.type==='dispatch_export'?'Writing every saved interval with numeric columns, units and print settings…':data.type==='export'?'Building the workbook, linked formulas and comparison sheets…':data.type==='validate'?'Validating the selected system, profiles, costs and scenarios…':'Reading the supplied project and preparing the calculation…'}});if(data.file)p.FS.writeFile('input.bin',new Uint8Array(data.file));p.globals.set('request_json',JSON.stringify(data.payload||{}));p.globals.set('action',data.type);const out=await p.runPythonAsync('bridge.handle(action, request_json)');
 if(data.type==='global_report'||(data.type==='dispatch_export'&&data.payload?.archive_binary)){
  const path=data.type==='global_report'?'global-results.xlsx':'dispatch-year.xlsx';
  try{
   const bytes=p.FS.readFile(path);
   const result=data.payload?.pareto_archive?{...JSON.parse(out),workbook:bytes}:bytes;
   postMessage({type:'done',id:data.id,result},[bytes.buffer]);
  }finally{p.FS.unlink(path);}
 }else postMessage({type:'done',id:data.id,result:JSON.parse(out)});}catch(e){postMessage({type:'error',id:data.id,error:String(e.message||e)});}});};
