import test from 'node:test';
import assert from 'node:assert/strict';
import {unzipSync,strToU8,strFromU8} from 'fflate';
import {paretoArchive,paretoFiles,frontDesigns,combinedRun} from '../app/pareto-archive.ts';

function fixture(){
  const profile='Day 1';
  const project={settings:{name:'Example'},financial_kpis:['capex','ebitda'],
    profiles:[{profile:'Other'},{profile,load_kW:1},{profile,load_kW:2}],currency_inputs:{groups:[]}};
  const sizes=pv=>({pv,battery:2*pv,power:pv,grid:10,diesel:0});
  function design(pv){
    return {sizes:sizes(pv),financial:{years:[1,2,3]},dispatch:[],
      annual:[1,2,3].map(year=>({year,profile,starting_soc:pv+year,estimated:year===2}))};
  }
  const entry={name:'Base/unsafe',case:{name:'Base'},budget_variant:'within',budget_reference:{total_budget:99},
    inputs:{settings:{},years:[{profile}]},result:{...design(77),dispatch:[{year:3}]},bau:{dispatch:[{}]},
    search:{pareto:{points:[{sizes:sizes(3),feasible:true},{sizes:sizes(4),feasible:false},{sizes:sizes(6)}]}}};
  const calls=[];
  async function engine(action,payload){
    calls.push(action);
    if(action==='global_report'){
      assert.ok(payload.pareto_archive);
      assert.deepEqual(payload.entry.result.dispatch,[]);
      assert.deepEqual(payload.entry.bau.dispatch,[]);
      return {workbook:strToU8('global'),designs:[{code:'N1_P001',result:design(3)},{code:'N1_P003',result:design(6)}]};
    }
    if(action==='annual_report'){
      const {run,kind}=payload;
      assert.equal(kind,'combined');
      assert.deepEqual(run.financial_kpis,project.financial_kpis);
      assert.equal(run.finance_statement,undefined);
      assert.equal(run.budget_reference.total_budget,99);
      assert.deepEqual(run.result.dispatch,[]);
      assert.equal(run.result.annual.length,3);
      return {xlsx:btoa(run.design_code+' '+run.result.sizes.pv)};
    }
    assert.equal(action,'dispatch_export');
    assert.equal(payload.archive_binary,true);
    assert.ok(payload.result.dispatch_window);
    assert.deepEqual(payload.result.project.profiles.map(r=>r._row),[8,9]);
    const r=payload.result.results[0].result;
    return strToU8(r.sizes.pv+' '+payload.year+' '+r.annual[payload.year-1].starting_soc);
  }
  return {project,entry,calls,engine,design};
}

test('ZIP matches the original Pareto codes, preserves manual selection and skips estimated dispatch',async()=>{
  const {project,entry,calls,engine,design}=fixture();
  const before=structuredClone(entry),progress=[];
  const blob=await paretoArchive(paretoFiles(project,project,entry,engine,label=>progress.push(label)));
  const files=unzipSync(new Uint8Array(await blob.arrayBuffer()));
  assert.equal(blob.type,'application/zip');
  assert.equal(Object.keys(files).length,7);
  assert.equal(strFromU8(files['Global_results.xlsx']),'global');
  for(const [code,pv] of [['N1_P001',3],['N1_P003',6]]){
    assert.equal(strFromU8(files[code+'/'+code+'_Results.xlsx']),code+' '+pv);
    for(const n of [1,3]){
      const path=code+'/Dispatch/'+code+'_Dispatch_year_0'+n+'.xlsx';
      assert.equal(strFromU8(files[path]),pv+' '+n+' '+(pv+n));
    }
  }
  assert.equal(progress.length,7);
  assert.equal(calls.length,7);
  assert.deepEqual(entry,before);
  assert.equal(combinedRun(project,project,entry).design_code,undefined);
  assert.equal(combinedRun(project,project,{...entry,result:design(6)}).design_code,'N1_P003');
});

test('missing front, stale design, empty file or interrupted replay cannot yield a partial ZIP',async()=>{
  const {project,entry,engine}=fixture();
  const run=(e,fn)=>paretoArchive(paretoFiles(project,project,e,fn,()=>{}));
  assert.deepEqual(frontDesigns({}),[]);
  await assert.rejects(run({...entry,search:{}},engine),/No feasible/);
  await assert.rejects(run(entry,async(a,p)=>{
    const data=await engine(a,p);
    if(data.designs)data.designs[0].result.sizes.pv=99;
    return data;
  }),/differs/);
  await assert.rejects(run(entry,async(a,p)=>a==='dispatch_export'?new Uint8Array():engine(a,p)),/Missing workbook/);
  await assert.rejects(run(entry,async(a,p)=>{
    if(a==='dispatch_export')throw new Error('Export cancelled');
    return engine(a,p);
  }),/cancelled/);
});
