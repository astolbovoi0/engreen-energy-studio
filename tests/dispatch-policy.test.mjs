import test from 'node:test';
import assert from 'node:assert/strict';
import {unzipSync} from 'fflate';
import {activeSources,applyAlternative,badStart,clearSchedule,estimateBlockers,mergeOrder,needsDetailedYears,parseOrder,reorder,schedule} from '../app/dispatch-policy.ts';
import {compactRun,dispatchArchive,workbookBytes} from '../app/report-download.ts';
import {freshProject} from '../app/workflow.ts';
import seed from '../public/defaults.json' with {type:'json'};

const base=()=>({settings:{life:20,growth_enabled:true,system:'Grid connected',estimate_energy:true,grid_mode:'Always available',use_bau:true,dispatch_order:'battery,diesel,grid',outage_dispatch_order:'Battery, then Diesel',diesel_mode:'Backup',use_battery_grid:true},years:Array.from({length:20},(_,i)=>({year:i+1,profile:'A'})),scenarios:[{enabled:true,outage_hours:1}]});

test('New projects simulate every year without implicitly enabling intermediate estimates',()=>{
 const p=freshProject(seed);
 assert.equal(p.settings.estimate_energy,false);
 assert.equal(seed.settings.estimate_energy,undefined);
 assert.deepEqual(estimateBlockers(p),[]);
});
test('Each operating state has its own order and disabled sources keep their positions',()=>{
 const p=base(),all=parseOrder(p.settings.dispatch_order);
 const active=all.filter(k=>activeSources(p,true).includes(k));
 assert.deepEqual(active,['battery','grid']);
 assert.equal(mergeOrder(all,reorder(active,'grid','battery')),'grid,diesel,battery');
 assert.deepEqual(activeSources(p,false),['battery','diesel']);
 p.settings.battery_running_scope='Disabled';
 assert.deepEqual(activeSources(p,false),['diesel']);
 p.settings.diesel_mode='Dispatchable';
 assert.deepEqual(activeSources(p,true),['battery','grid','diesel']);
});
test('Warning changes preserve BAU, respect previous switches and require full dispatch after Y5',()=>{
 const s=base().settings;
 const changed=applyAlternative(s,'dispatch_order','grid,battery,diesel',8);
 assert.equal(changed.bau_dispatch_order,s.dispatch_order);
 assert.equal(changed.dispatch_order,s.dispatch_order);
 assert.equal(changed.estimate_energy,false);
 assert.equal(changed.later_dispatch_order,'grid,battery,diesel');
 assert.equal(changed.later_outage_dispatch_order,s.outage_dispatch_order);
 assert.equal(applyAlternative(changed,'dispatch_order','grid,diesel,battery',1).later_dispatch_order,changed.later_dispatch_order);
 assert.throws(()=>applyAlternative(changed,'dispatch_order','grid,diesel,battery',7),/scheduled/);
 assert.equal(applyAlternative(s,'dispatch_order','grid,diesel,battery',3).estimate_energy,true);
 assert.equal(s.dispatch_change_year,undefined);
 assert.deepEqual(clearSchedule(schedule(s,3)),s);
 assert.equal(badStart({...changed,life:7}),true);
});
test('Interpolation checks years, changes, service and active reserve guarantees',()=>{
 const p=base(),s=p.settings;
 assert.deepEqual(estimateBlockers(p),[]);
 // Distinct yearly profiles cannot be interpolated outside the growth pathway.
 s.growth_enabled=false;
 p.years[6].profile='B';
 assert.deepEqual(estimateBlockers(p),[]);
 p.years[6].profile='A';
 s.growth_enabled=true;
 s.dispatch_change_year=6;
 assert.match(estimateBlockers(p)[0],/scheduled/);
 s.dispatch_change_year=5;
 s.service_enabled=true;
 assert.match(estimateBlockers(p)[0],/service/);
 Object.assign(s,{service_enabled:false,reserve_design_enforced:true,grid_mode:'Random'});
 assert.match(estimateBlockers(p)[0],/blackout/);
 s.grid_mode='Profile';
 p.profiles=[{profile:'B',grid_available:0}];
 assert.deepEqual(estimateBlockers(p),[]);
 p.profiles.push({profile:'A',grid_available:0});
 assert.match(estimateBlockers(p)[0],/blackout/);
 s.system='Off-grid';
 assert.deepEqual(estimateBlockers(p),[]);
});
test('Annual report omits hourly data without dropping BAU or financial years',()=>{
 const p=base(),annual=p.years.map(y=>({...y,estimated:y.year>5&&y.year<20}));
 p.profiles=[{profile:'A'},{profile:'A'}];
 const entry={name:'Base',inputs:{years:p.years},result:{annual,dispatch:[{}]},bau:{annual,dispatch:[{}]}};
 assert.equal(needsDetailedYears({results:[entry]}),true);
 assert.equal(needsDetailedYears({results:[],dispatch_window:{year:1}}),true);
 assert.equal(needsDetailedYears({results:[]}),false);
 const run=compactRun(p,entry);
 assert.equal(run.result.annual.length,20);
 assert.equal(run.bau.annual.length,20);
 assert.equal(run.bau.dispatch.length+run.result.dispatch.length,0);
 assert.equal(entry.result.dispatch.length,1);
 assert.equal(run.inputs.profiles.length,1);
});
test('Dispatch archive streams simulated years in order, without fabricating estimated rows',async()=>{
 const annual=base().years.map(y=>({...y,estimated:y.year>5&&y.year<20})),seen=[];
 const summary=workbookBytes({xlsx:'UEs='});
 const blob=await dispatchArchive(annual,summary,async(year,index,count)=>{
  seen.push(year);
  assert.equal(index,seen.length);assert.equal(count,6);
  return new Uint8Array([year]);
 });
 const files=unzipSync(new Uint8Array(await blob.arrayBuffer()));
 assert.deepEqual(seen,[1,2,3,4,5,20]);
 assert.equal(Object.keys(files).length,7);
 assert.deepEqual(files['Engreen_Annual_Results.xlsx'],summary);
 assert.equal(files['Dispatch_year_20.xlsx'][0],20);
 assert.equal(files['Dispatch_year_06.xlsx'],undefined);
});
