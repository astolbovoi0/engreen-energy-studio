import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {upgradeProject,MODEL_REVISION} from '../app/project-updates.ts';
import {SEARCH_REVISION} from '../app/sizing-search.ts';
import {rebaseLoadCalendar} from '../app/load-calendar.ts';
import {retainedPV,EXISTING_REVISION,sizingBreakdown,newCostQuantity} from '../app/existing-assets.ts';
import {freshProject} from '../app/workflow.ts';
import {promoteSelectedScenario} from '../app/project-state.ts';
const seed=JSON.parse(fs.readFileSync(new URL('../public/defaults.json',import.meta.url),'utf8'));
test('retained reference plus optimized additions and fixed totals use different rules',()=>{
 const p=structuredClone(seed);p.settings.use_bau=true;p.settings.retain_bau_sizes=true;p.settings.study='Optimize';p.settings.power_mode='C-rate';p.settings.c_rate=.5;
 p.bau_components.pv.fixed=65;p.bau_components.battery.fixed=100;p.bau_components.diesel.fixed=560;
 p.components.pv.optimize=true;p.components.battery.optimize=true;p.components.diesel.optimize=false;
 const a=sizingBreakdown(p,{pv:325,battery:50,power:25,diesel:560,grid:1000});
 assert.equal(a.total.pv,390);assert.equal(a.total.battery,150);assert.equal(a.total.power,75);assert.equal(a.total.diesel,560);assert.equal(a.added.diesel,0);assert.equal(newCostQuantity(p,'diesel',560),0);
 p.settings.study='Simulate';const b=sizingBreakdown(p,{pv:100,battery:150,power:75,diesel:560,grid:1000});assert.equal(b.total.pv,100);assert.equal(b.added.pv,35);assert.equal(b.total.diesel,560);assert.equal(b.added.diesel,0);
});
test('adopting an optimized addition as fixed sizes preserves the complete installed system',()=>{
 const p=structuredClone(seed);Object.assign(p.settings,{use_bau:true,retain_bau_sizes:true,study:'Optimize'});p.bau_components.pv.fixed=65;p.bau_components.diesel.fixed=560;
 const sizes={pv:325,battery:0,power:0,diesel:560,grid:1000},total_sizes={...sizes,pv:390};
 const run={name:'Base',case:p.scenarios[0],inputs:p,result:{sizes,total_sizes}};
 const q=promoteSelectedScenario({project:p,results:[run]},'Base');assert.equal(q.settings.study,'Simulate');assert.equal(q.components.pv.fixed,390);assert.equal(q.components.diesel.fixed,560);const resolved=sizingBreakdown(q);assert.equal(resolved.total.pv,390);assert.equal(resolved.added.pv,325);assert.equal(resolved.added.diesel,0);
});
test('retention is off for new projects and older inputs even when BAU contains 65 kWp',()=>{
 const p=freshProject(seed);assert.equal(p.settings.retain_bau_sizes,false);
 p.settings.use_bau=true;p.configuration.bau_components.pv=true;p.bau_components.pv.fixed=65;p.model_revision=SEARCH_REVISION;delete p.settings.retain_bau_sizes;
 const q=upgradeProject(p).project;assert.equal(q.settings.retain_bau_sizes,false);assert.equal(retainedPV(q),0);assert.equal(q.bau_components.pv.fixed,65);
});
test('v15 migration retains the South Africa choice and preserves an explicit disabled choice',()=>{
 for(const enabled of [true,false]){
  const p=structuredClone(seed);p.model_revision=EXISTING_REVISION;p.settings.use_bau=true;p.settings.retain_bau_sizes=enabled;p.bau_components.pv.fixed=65;p.components.pv.fixed=70;
  const q=upgradeProject(p).project;assert.equal(q.settings.retain_bau_sizes,enabled);assert.equal(retainedPV(q),enabled?65:0);assert.equal(q.update_history.length,1);assert.equal(q.update_history[0].page,'Components');assert.equal(q.settings.inputs_reviewed,false);
 }
});
test('current-version migration preserves all choices and warns once about existing PV and calendar',()=>{
 const p=structuredClone(seed);p.model_revision=SEARCH_REVISION;p.settings.use_bau=true;p.settings.retain_bau_sizes=true;p.bau_components.pv.fixed=65;p.components.pv.fixed=70;p.profiles=[{profile:'Base',timestamp:'2027-01-01 00:00:00',load_kW:100,pv_capacity_factor:.5}];
 const original=structuredClone(p),q=upgradeProject(p).project;assert.deepEqual(p,original);assert.equal(q.model_revision,MODEL_REVISION);assert.equal(q.update_history.length,1);assert.equal(q.update_history[0].pending,true);assert.equal(q.settings.search_method,p.settings.search_method);assert.equal(retainedPV(q),65);assert.deepEqual(q.profiles,p.profiles);assert.equal(upgradeProject(q).upgraded,false);
});
test('explicit calendar correction retains load order and snapshots old solar without changing other profiles',()=>{
 const p=structuredClone(seed);p.profiles=[{profile:'Base',timestamp:'2027-01-01 00:00:00',load_kW:94,pv_capacity_factor:.5},{profile:'Base',timestamp:'2027-01-01 01:00:00',load_kW:93,pv_capacity_factor:.6},{profile:'Other',timestamp:'2027-01-01 00:00:00',load_kW:3,pv_capacity_factor:.2}];
 const old=structuredClone(p),q=rebaseLoadCalendar(p,'Base','2024-10-01T00:00');assert.deepEqual(p,old);assert.equal(q.profiles[0].timestamp,'2024-10-01 00:00:00');assert.equal(q.profiles[1].timestamp,'2024-10-01 01:00:00');assert.deepEqual(q.profiles.map(r=>r.load_kW),[94,93,3]);assert.equal(q.profiles[0].pv_capacity_factor,null);assert.deepEqual(q.profiles[2],p.profiles[2]);assert.equal(q.calendar_history[0].rows[0].pv_capacity_factor,.5);assert.equal(q.settings.inputs_reviewed,false);
});
