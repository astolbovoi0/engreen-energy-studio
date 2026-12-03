import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {MODEL_REVISION,DIESEL_REVISION,upgradeProject,acknowledgeUpdate} from '../app/project-updates.ts';
import {makeSnapshot,restoreSnapshot,bindRunResult,resultFreshness} from '../app/project-state.ts';
const seed=JSON.parse(fs.readFileSync(new URL('../public/defaults.json',import.meta.url),'utf8'));
test('upgrade retains all supplied inputs, distinguishes effective delay and lists new controls',()=>{
 const p=structuredClone(seed);delete p.model_revision;
 for(const key of ['diesel_start_trigger','startup_load_scope','battery_running_scope','outage_dispatch_order','diesel_charge_battery','diesel_charge_target'])delete p.settings[key];
 Object.assign(p.settings,{step:1,startup_hours:5/60,name:'My South Africa study'});p.profiles=[{profile:'Base',timestamp:'2027-01-01 00:00',load_kW:42}];
 const before=structuredClone(p),{project,upgraded}=upgradeProject(p);
 assert.equal(upgraded,true);assert.deepEqual(p,before);
 for(const [key,value] of Object.entries(before.settings))if(key!=='inputs_reviewed')assert.deepEqual(project.settings[key],value,key);
 for(const key of ['components','bau_components','profiles','years','scenarios','boq_rates'])assert.deepEqual(project[key],before[key],key);
 const update=project.update_history.find(x=>x.id===DIESEL_REVISION);assert.equal(update.pending,true);assert.match(update.changes[0].before,/60 effective/);assert.match(update.changes[0].after,/5 effective/);
 assert.equal(project.settings.diesel_charge_battery,false);assert.equal(update.changes.length,7);
 const again=upgradeProject(project);assert.equal(again.upgraded,false);assert.equal(again.project,project);
});
test('stored acknowledgement persists, and supplied new policies are never reset',()=>{
 const p=structuredClone(seed);delete p.model_revision;Object.assign(p.settings,{diesel_charge_battery:true,battery_running_scope:'Disabled'});
 const q=upgradeProject(p).project;assert.equal(q.settings.diesel_charge_battery,true);assert.equal(q.settings.battery_running_scope,'Disabled');
 const ack=acknowledgeUpdate(q,MODEL_REVISION);assert.equal(q.update_history[0].pending,true);assert.equal(ack.update_history.find(x=>x.id===MODEL_REVISION).pending,false);
 const restored=restoreSnapshot(makeSnapshot(ack,undefined,undefined,{tab:'Supply',inputPage:4,yearGroup:'Prices and revenues'}));
 assert.equal(restored.upgraded,false);assert.equal(restored.project.update_history.find(x=>x.id===MODEL_REVISION).pending,false);assert.equal(restored.ui.tab,'Supply');assert.equal(restored.ui.inputPage,4);
});
test('previous calculation version remains available but requires recalculation',()=>{
 const p=structuredClone(seed),r=bindRunResult({project:p,results:[]},p);
 assert.equal(resultFreshness(p,r).fresh,true);delete r.state_binding.model_revision;
 assert.equal(resultFreshness(p,r).reason,'model-updated');
 const restored=restoreSnapshot(makeSnapshot(p,r,{}, {tab:'Energy'}));assert.ok(restored.result);assert.equal(restored.fresh,false);assert.equal(restored.ui.tab,'Energy');
});
