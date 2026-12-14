import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {freshProject,prepareInputs} from '../app/workflow.ts';
import {projectSignature,createFreshnessReader,selectedFromResult,bindRunResult,resultFreshness,makeSnapshot,restoreSnapshot,promoteSelectedScenario,linkedChanges,retainLinkedChange,recordLinkedRefresh,trackLinkedInputs} from '../app/project-state.ts';

const seed=JSON.parse(fs.readFileSync(new URL('../public/defaults.json',import.meta.url),'utf8'));
function project(){
  const p=freshProject(seed);
  p.settings={...p.settings,name:'State checks',step:1,life:1,period_mode:'Annualize sample',rte:.9,c_rate:.5,initial_soc:50,latitude:45,longitude:9,utc_offset:1};
  p.configuration.components.pv=true;p.configuration.components.battery=true;
  p.components.pv.fixed=10;p.components.battery.fixed=20;p.components.power.fixed=10;p.components.grid.fixed=100;
  p.years=p.years.slice(0,1);p.years[0].discount=5;
  p.profiles=[{profile:'Base',timestamp:'2027-01-01 00:00',load_kW:10,pv_capacity_factor:.2}];
  p.scenarios=[{enabled:true,name:'Base',budget_mode:'None',outage_hours:0,changes:[]}];
  return p;
}
function result(p,sizes={pv:10,battery:20,power:10,diesel:0,grid:100}){
  return {version:2,project:prepareInputs(p),results:[{name:'Base',case:p.scenarios[0],result:{sizes},inputs:{settings:structuredClone(p.settings),components:structuredClone(p.components),years:structuredClone(p.years)}}]};
}
function solar(p){
  p.sources=[{kind:'PVGIS',retrieved_at:'2026-11-24T12:00:00Z',source:'https://example.test/pvgis',parameters:Object.fromEntries(['latitude','longitude','tilt','azimuth','loss','weather_year','database','utc_offset','leap_day'].map(k=>[k,p.settings[k]]))}];
  return recordLinkedRefresh(p,'pvgis',p);
}
function fx(p){
  p.settings={...p.settings,base_currency:'USD',display_currency:'EUR',fx_rate:.9,fx_date:'2026-11-24',fx_source:'ECB source'};
  p.sources=[{kind:'ECB',base:'USD',target:'EUR',rate:.9,date:'2026-11-24',source:'ECB source'}];
  return recordLinkedRefresh(p,'fx',p);
}

test('meaningful input signatures ignore UI/provenance but include new calculation fields',()=>{
  const p=project(),n=structuredClone(p);n.settings.inputs_reviewed=true;n.settings.name='Renamed';n.sources=[{kind:'note'}];n.annual_custom_fields=['discount'];n.analysis_workspace={enabled:true,reference_project:p};n.linked_data={some:'metadata'};
  assert.equal(projectSignature(p),projectSignature(n));
  n.reference_model={workingCapital:12};assert.notEqual(projectSignature(p),projectSignature(n));
  n.reference_model={workingCapital:13};const signature=projectSignature(n);n.reference_model.workingCapital=14;assert.notEqual(signature,projectSignature(n));
  const ordered=Object.fromEntries(Object.entries(p).reverse());assert.equal(projectSignature(p),projectSignature(ordered));
});

// Frozen v1 algorithm from before the sub-hourly performance change. Saved runs
// contain this exact string, so matching behavior must survive the optimization.
function legacyV1Signature(project){
  const metadata=new Set(['sources','accepted_defaults','annual_custom_fields','profile_patterns','analysis_workspace','linked_data','history','ui','saved_at','created_at','updated_at','state_binding','model_revision','update_history','calendar_history']);
  const canonical=value=>{
    if(value===undefined)return 'null';
    if(typeof value==='number'&&!Number.isFinite(value))return JSON.stringify({invalid_number:String(value)});
    if(Array.isArray(value))return '['+value.map(canonical).join(',')+']';
    if(value&&typeof value==='object')return '{'+Object.keys(value).filter(key=>value[key]!==undefined).sort().map(key=>JSON.stringify(key)+':'+canonical(value[key])).join(',')+'}';
    return JSON.stringify(value);
  };
  const inputs={...project};for(const key of metadata)delete inputs[key];
  const normalized=prepareInputs(structuredClone(inputs));
  for(const key of metadata)delete normalized[key];
  delete normalized.settings.inputs_reviewed;delete normalized.settings.name;
  normalized.profiles=normalized.profiles.map(row=>{const next={...row};delete next._row;return next;});
  return 'engreen-inputs-v1:'+canonical(normalized);
}

test('optimized signatures remain byte-for-byte compatible with saved v1 signatures',()=>{
  const basic=project(),legacy=project(),scenarios=project(),future=project();
  delete legacy.configuration;legacy.settings.use_bau=true;legacy.settings.power_mode='Independent';
  scenarios.settings.study='Optimize';scenarios.components.pv.optimize=true;scenarios.components.pv.max=500;
  scenarios.scenarios=[...scenarios.scenarios,{enabled:true,name:'Another case',budget_mode:'Shared',total_budget:2000,outage_hours:3,changes:[{target:'settings.reserve',value:15},{target:'years.1.discount',value:9}]},{enabled:false,name:'Disabled',changes:[{target:'settings.buy_price',value:.2}]}];
  future.reference_model={workingCapital:15,optional:undefined,uncertain:NaN,bounds:[Infinity,null,undefined]};
  future.profiles[0]={...future.profiles[0],_row:700,optional:undefined,priority_load_kW:0,custom_value:{units:'future'}};
  future.sources=[{kind:'Provenance is excluded'}];future.calendar_history=[{rows:future.profiles}];
  future.currency_inputs={groups:{pv:'EUR'},rates:{EUR:{rate:1.2,date:'2027-01-01'}}};
  for(const fixture of [basic,legacy,scenarios,future])assert.equal(projectSignature(fixture),legacyV1Signature(fixture));
  const original=project();original.settings.step=.25;
  original.profiles=Array.from({length:35040},(_,i)=>({profile:'Base',timestamp:new Date(Date.UTC(2027,0,1)+i*900000).toISOString().slice(0,19).replace('T',' '),load_kW:10,pv_capacity_factor:i%96>25&&i%96<70?.6:0,_row:i+7}));
  assert.equal(projectSignature(original),legacyV1Signature(original),'The complete 35,040-row calendar keeps the old serialization contract');
});

test('immutable freshness reader reuses a 35,040-row calendar across settings edits and invalidates a changed row',()=>{
  const p=project();p.settings.step=.25;let rowReads=0;
  p.profiles=Array.from({length:35040},(_,i)=>({profile:'Base',timestamp:new Date(Date.UTC(2027,0,1)+i*900000).toISOString().slice(0,19).replace('T',' '),get load_kW(){rowReads++;return 10;},pv_capacity_factor:0}));
  const bound=bindRunResult(result(p),p),read=createFreshnessReader();rowReads=0;
  assert.equal(read(p,bound).fresh,true);assert.equal(rowReads,35040);
  const readAfterWarmup=rowReads;
  for(let i=0;i<5;i++)assert.equal(read(p,bound).fresh,true);
  const renamed={...p,settings:{...p.settings,name:'Another view label'}};
  assert.equal(read(renamed,bound).fresh,true);
  const changedSetting={...p,settings:{...p.settings,step:.5}};
  assert.equal(read(changedSetting,bound).reason,'inputs-changed');
  assert.equal(rowReads,readAfterWarmup,'Unchanged profiles are not inspected again on settings or view edits');
  const profiles=[...p.profiles];profiles[100]={...profiles[100],load_kW:11};
  const readsBeforeChange=rowReads;
  assert.equal(read({...p,profiles},bound).reason,'inputs-changed');
  assert(rowReads>readsBeforeChange,'A new profiles array must be inspected');
  assert.equal(p.profiles[100].load_kW,10,'The old immutable revision remains unchanged');
  const selected=selectedFromResult(bound);selected.Base.pv=99;
  assert.equal(read(p,bound,selected).reason,'sizes-changed','Cached inputs still verify selected capacities');
});

test('public freshness verification remains uncached for imported objects mutated in place',()=>{
  const p=project(),bound=bindRunResult(result(p),p);
  assert.equal(resultFreshness(p,bound).fresh,true);
  p.profiles[0].load_kW=15;
  assert.equal(resultFreshness(p,bound).reason,'inputs-changed');
  p.profiles[0].load_kW=10;assert.equal(resultFreshness(p,bound).fresh,true);
  bound.project.profiles[0].pv_capacity_factor=.9;
  assert.equal(resultFreshness(p,bound).reason,'unverified','A mutated stored run is never accepted from an identity cache');
});

test('an async run remains stale when input changes while it is calculating',async()=>{
  const requested=project(),current=structuredClone(requested);let finish;
  const worker=new Promise(resolve=>finish=resolve);
  const pending=worker.then(out=>bindRunResult(out,requested));
  current.components.pv.fixed=99;
  finish(result(requested));const completed=await pending;
  assert.equal(resultFreshness(requested,completed).fresh,true);
  assert.equal(resultFreshness(current,completed).reason,'inputs-changed');
  assert.equal(completed.project.components.pv.fixed,10);
});

test('pending selections and modified run inputs cannot be reported current',()=>{
  const p=project(),raw=result(p),bound=bindRunResult(raw,p),selection=selectedFromResult(bound);
  assert.equal(raw.state_binding,undefined,'binding must not mutate the run');
  selection.Base.pv=11;assert.equal(resultFreshness(p,bound,selection).reason,'sizes-changed');
  bound.project.settings.step=.5;assert.equal(resultFreshness(p,bound).reason,'unverified');
});

test('snapshots keep stale status and selected values; old results require a new calculation',()=>{
  const p=project(),bound=bindRunResult(result(p),p),changed=structuredClone(p);changed.components.pv.fixed=20;
  const selection=selectedFromResult(bound);selection.Base.pv=22;
  const saved=makeSnapshot(changed,bound,selection);saved.ui={tab:'Energy'};
  const restored=restoreSnapshot(saved);assert.equal(restored.dirty,true);assert.equal(restored.fresh,false);assert.equal(restored.selected.Base.pv,22);assert.equal(restored.ui.tab,'Energy');
  assert.equal(restoreSnapshot({project:p,result:result(p)}).reason,'unverified');
  assert.equal(restoreSnapshot(makeSnapshot(p,bound)).fresh,true);
  assert.equal(restoreSnapshot(bound).fresh,true,'run JSON keeps its verified results');
  restored.project.components.pv.fixed=30;assert.equal(saved.project.components.pv.fixed,20,'load must not mutate stored data');
});

test('promote a selected scenario applies its values once and preserves derived BESS power',()=>{
  const p=project();p.analysis_workspace={enabled:true,reference_project:structuredClone(p)};
  const scenario={enabled:true,name:'Reserve 80',budget_mode:'Shared',total_budget:50000,outage_hours:1,changes:[{target:'settings.reserve',value:80},{target:'years.*.discount',value:6},{target:'years.1.discount',value:7}]};
  const run={version:2,project:p,results:[{name:scenario.name,case:scenario,result:{sizes:{pv:100,battery:160,power:95,diesel:0,grid:100}}}]};
  assert.throws(()=>promoteSelectedScenario(run,scenario.name,'Accepted project'),/C-rate/);
  run.results[0].result.sizes.power=80;
  const promoted=promoteSelectedScenario(run,scenario.name,'Accepted project');
  assert.equal(promoted.settings.reserve,80);assert.equal(promoted.years[0].discount,7);assert.equal(promoted.settings.study,'Simulate');
  assert.equal(promoted.settings.power_mode,'C-rate');assert.equal(promoted.components.power.fixed,80);assert.equal(promoted.components.pv.fixed,100);assert.equal(promoted.components.pv.optimize,false);
  assert.deepEqual(promoted.scenarios[0].changes,[]);assert.equal(promoted.scenarios.length,1);assert.equal(promoted.scenarios[0].total_budget,50000);assert.equal(promoted.analysis_workspace,undefined);
  assert.equal(promoted.settings.name,'Accepted project');assert.equal(p.components.pv.fixed,10);assert.equal(p.scenarios[0].name,'Base');
  const restored=restoreSnapshot(makeSnapshot(promoted));assert.equal(restored.project.components.pv.fixed,100);
});

test('resolved scenario inputs are retained when a selected result becomes the base',()=>{
  const p=project(),r=result(p,{pv:17,battery:24,power:12,diesel:0,grid:100});
  r.results[0].inputs.settings.reserve=8;r.results[0].inputs.years[0].discount=9;
  const promoted=promoteSelectedScenario(r,'Base');
  assert.equal(promoted.settings.reserve,8);assert.equal(promoted.years[0].discount,9);assert.equal(promoted.components.pv.fixed,17);assert.equal(promoted.settings.power_mode,'C-rate');
});

test('PVGIS changed settings require a choice; retaining is explicit and a later change asks again',()=>{
  const p=solar(project());assert.deepEqual(linkedChanges(p),[]);
  const changed=structuredClone(p);changed.settings.latitude=46;
  const issue=linkedChanges(changed)[0];assert.equal(issue.kind,'pvgis');assert.equal(issue.status,'pending');assert.equal(issue.before.latitude,45);assert.equal(issue.after.latitude,46);
  const retained=retainLinkedChange(changed,issue);assert.equal(linkedChanges(retained)[0].status,'retained');assert.equal(retained.profiles[0].pv_capacity_factor,.2);assert.equal(retained.sources[0].parameters.latitude,45);assert.match(retained.sources.at(-1).assumption,/retains the existing production/);
  retained.settings.latitude=47;assert.equal(linkedChanges(retained)[0].status,'pending');assert.throws(()=>retainLinkedChange(retained,issue),/changed again/);
  const refreshed=recordLinkedRefresh(retained,'pvgis',retained);assert.deepEqual(linkedChanges(refreshed),[]);
});

test('PVGIS calendar changes are tracked, while load-only changes do not demand another solar fetch',()=>{
  const p=solar(project());p.profiles[0].load_kW=50;assert.deepEqual(linkedChanges(p),[]);
  p.profiles[0].timestamp='2027-01-01 01:00';assert.equal(linkedChanges(p)[0].changes[0].key,'calendar');
  const retained=retainLinkedChange(p,linkedChanges(p)[0]);retained.profiles[0].pv_capacity_factor=.3;assert.equal(linkedChanges(retained)[0].status,'pending');
});

test('an async source refresh records its original request, not later edited settings',()=>{
  const requested=project(),returned=solar(structuredClone(requested));returned.settings.latitude=50;
  const tagged=recordLinkedRefresh(returned,'pvgis',requested);
  assert.equal(linkedChanges(tagged)[0].status,'pending');assert.equal(linkedChanges(tagged)[0].before.latitude,45);
});

test('retained FX rate is manual for the new pair without relabelling the original ECB record',()=>{
  const p=fx(project()),changed=structuredClone(p);changed.settings.display_currency='GBP';
  const pending=trackLinkedInputs(p,changed),issue=linkedChanges(pending)[0];assert.equal(issue.kind,'fx');
  const retained=retainLinkedChange(pending,issue);
  assert.equal(retained.settings.fx_rate,.9);assert.match(retained.settings.fx_source,/Manual assumption for USD to GBP/);assert.equal(retained.sources[0].target,'EUR');assert.equal(retained.sources.at(-1).original_source.target,'EUR');
  assert.equal(linkedChanges(retained)[0].status,'retained');
  const throughChangeHook=trackLinkedInputs(pending,retained);assert.equal(linkedChanges(throughChangeHook)[0].status,'retained');
  const again=structuredClone(retained);again.settings.display_currency='CHF';assert.equal(linkedChanges(trackLinkedInputs(retained,again))[0].status,'pending');
});

test('a manual FX rate without an ECB history is bound before currencies change',()=>{
  const p=project();p.settings={...p.settings,base_currency:'USD',display_currency:'EUR',fx_rate:.91,fx_date:'2026-11-23',fx_source:'Supplier quote'};p.sources=[];
  const changed=structuredClone(p);changed.settings.display_currency='GBP';
  const next=trackLinkedInputs(p,changed);assert.equal(linkedChanges(next)[0].before.target,'EUR');assert.equal(linkedChanges(next)[0].after.target,'GBP');
  const manual=structuredClone(p);manual.settings.fx_rate=.92;
  const adjusted=trackLinkedInputs(p,manual);assert.match(adjusted.settings.fx_source,/Manual rate for USD to EUR/);assert.deepEqual(linkedChanges(adjusted),[]);
});

test('legacy PVGIS metadata is checked without claiming an unknown old calendar',()=>{
  const p=solar(project());delete p.linked_data;p.settings.tilt=35;
  const issue=linkedChanges(p)[0];assert.equal(issue.changes[0].key,'tilt');assert.equal(issue.before.calendar,undefined);
});

test('leaving same-currency mode retains the visible factor, not an obsolete earlier quote',()=>{
  const p=fx(project()),same=structuredClone(p);same.settings.display_currency='USD';same.settings.fx_rate=1;same.settings.fx_date='';same.settings.fx_source='Same currency';
  const sameBound=trackLinkedInputs(p,same);assert.deepEqual(linkedChanges(sameBound),[]);
  const changed=structuredClone(sameBound);changed.settings.display_currency='GBP';
  const next=trackLinkedInputs(sameBound,changed),issue=linkedChanges(next)[0];
  const kept=retainLinkedChange(next,issue);assert.equal(kept.settings.fx_rate,1);assert.match(kept.settings.fx_date,/^\d{4}-\d{2}-\d{2}$/);assert.match(kept.settings.fx_source,/Manual assumption/);assert.equal(kept.sources[0].rate,.9);
});

test('initial currency selection does not invent an earlier exchange-rate dependency',()=>{
  const fresh=freshProject(seed),base=structuredClone(fresh);base.settings.base_currency='USD';
  const baseOnly=trackLinkedInputs(fresh,base);
  assert.deepEqual(linkedChanges(baseOnly),[]);
  assert.equal(baseOnly.linked_data?.fx,undefined);
  const rateWhileIncomplete=structuredClone(baseOnly);rateWhileIncomplete.settings.fx_rate=.9;
  const incomplete=trackLinkedInputs(baseOnly,rateWhileIncomplete);
  assert.deepEqual(linkedChanges(incomplete),[]);
  assert.equal(incomplete.linked_data?.fx,undefined);
  const report=structuredClone(baseOnly);report.settings.display_currency='EUR';
  const configured=trackLinkedInputs(baseOnly,report);
  assert.deepEqual(linkedChanges(configured),[]);
  assert.equal(configured.linked_data?.fx,undefined);
});

test('FX change warnings require a valid earlier rate and ignore incomplete legacy bindings',()=>{
  for(const rate of [null,undefined,0,-1,NaN,Infinity]){
    const previous=project();previous.settings={...previous.settings,base_currency:'USD',display_currency:'EUR',fx_rate:rate};
    const changed=structuredClone(previous);changed.settings.display_currency='GBP';
    assert.deepEqual(linkedChanges(trackLinkedInputs(previous,changed)),[]);
  }
  const legacy=project();legacy.settings={...legacy.settings,base_currency:'USD',display_currency:'EUR',fx_rate:1};
  legacy.linked_data={fx:{request:{base:'',target:''},data:{rate:1},source:{kind:'Manual FX input'}}};
  assert.deepEqual(linkedChanges(legacy),[]);
});

test('a temporary incomplete currency selection preserves a real earlier quote for later review',()=>{
  const previous=fx(project()),cleared=structuredClone(previous);cleared.settings.display_currency='';
  const incomplete=trackLinkedInputs(previous,cleared);
  assert.deepEqual(linkedChanges(incomplete),[]);
  const completed=structuredClone(incomplete);completed.settings.display_currency='GBP';
  const issue=linkedChanges(trackLinkedInputs(incomplete,completed))[0];
  assert.equal(issue.kind,'fx');assert.equal(issue.before.target,'EUR');assert.equal(issue.after.target,'GBP');
});

test('the optional Excel BoQ travels with a saved project without changing the run or CAPEX',()=>{
  const p=project(),run=bindRunResult(result(p),p);
  const quote={title:'Project',base:'USD',second:'ZAR',fx:18,lines:{21:{qty:60,rate:0}}};
  const next={...p,boq_document:quote};
  const saved=restoreSnapshot(JSON.parse(JSON.stringify(makeSnapshot(next,run))));
  assert.deepEqual(saved.project.boq_document,quote);
  assert.equal(saved.fresh,true);
  assert.deepEqual(prepareInputs(next),prepareInputs(p));
  saved.project.boq_document.lines[21].rate=88;
  assert.equal(resultFreshness(saved.project,run).fresh,true);
  saved.project.components.pv.fixed=900;
  assert.equal(resultFreshness(saved.project,run).fresh,false);
});

test('saved results using old year-five sizing or interpolation are stale on the repeated-profile pathway',()=>{
 const p=project();
 p.settings.life=20;p.settings.study='Optimize';p.years=Array.from({length:20},(_,i)=>({...p.years[0],year:i+1}));
 const old=result(p);
 old.results[0].search={sizing_year:5};
 old.results[0].result.annual=[{year:1,estimated:false},{year:5,estimated:false}];
 let bound=bindRunResult(old,p);
 assert.equal(resultFreshness(p,bound).reason,'model-updated');
 old.results[0].search={sizing_year:1};
 old.results[0].result.annual=[{year:1,estimated:false},{year:6,estimated:true}];
 bound=bindRunResult(old,p);
 assert.equal(resultFreshness(p,bound).reason,'model-updated');
 old.results[0].result.annual=[{year:1,estimated:false},{year:6,estimated:false}];
 bound=bindRunResult(old,p);
 assert.equal(resultFreshness(p,bound).fresh,true);
});

test('older dispatch results are stale after the protected-reserve rule changes',()=>{
 const p=project(),current=bindRunResult(result(p),p);
 assert.equal(resultFreshness(p,current).fresh,true);
 const old=structuredClone(current);
 old.state_binding.model_revision='2026-12-11-bess-c-rate';
 assert.equal(resultFreshness(p,old).reason,'model-updated');
 assert.equal(resultFreshness(p,current).fresh,true);
 assert.equal(old.project.settings.reserve,current.project.settings.reserve);
});
