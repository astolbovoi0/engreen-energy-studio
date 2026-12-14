import test from 'node:test';
import assert from 'node:assert/strict';
import seed from '../public/defaults.json' with {type:'json'};
import spec from '../public/schema.json' with {type:'json'};
import {freshProject,issuesFor,prepareInputs} from '../app/workflow.ts';
import {upgradeProject,MODEL_REVISION,PREVIOUS_MODEL_REVISION,BESS_POWER_REVISION} from '../app/project-updates.ts';
import {capacityPowerMode,inactiveProjectPowerTarget,bauSizesComplete} from '../app/bau-configuration.ts';
import {sizingBreakdown} from '../app/existing-assets.ts';
import {independentSearchKeys} from '../app/sizing-search.ts';
import {resolveScenarioInputs,targetEnabled} from '../app/system-options.ts';

function project(){
 const p=freshProject(seed);
 p.configuration.components.battery=true;
 p.components.battery.fixed=200;
 p.settings.c_rate=.5;
 return p;
}
test('new projects require a chosen rate and always derive PCS power',()=>{
 const p=freshProject(seed);
 assert.equal(p.settings.power_mode,'C-rate');
 assert.equal(p.components.power.optimize,false);
 assert.equal(p.settings.c_rate,null);
 p.configuration.components.battery=true;
 assert.ok(issuesFor(p,'Components',spec,{}).some(x=>x.path==='settings.c_rate'));
 p.components.battery.fixed=200;p.settings.c_rate=.5;
 p.components.power.fixed=9000;
 assert.equal(sizingBreakdown(p).total.power,100);
});
test('legacy independent design archives its ignored rate and preserves actual BAU power',()=>{
 const p=project();p.model_revision=PREVIOUS_MODEL_REVISION;
 Object.assign(p.settings,{power_mode:'Independent',use_bau:true,retain_bau_sizes:true,bau_power_mode:'Follow project',c_rate:.5});
 p.configuration.bau_components.battery=true;
 Object.assign(p.components.power,{fixed:120,min:20,max:300,optimize:true});
 Object.assign(p.bau_components.battery,{fixed:40});p.bau_components.power.fixed=7;
 const saved=structuredClone(p),{project:q,upgraded}=upgradeProject(p);
 assert.equal(upgraded,true);assert.deepEqual(p,saved);
 assert.equal(q.settings.power_mode,'C-rate');assert.equal(q.settings.c_rate,null);
 assert.equal(q.components.power.fixed,120);assert.equal(q.components.power.optimize,false);
 assert.equal(q.settings.bau_power_mode,'Independent');assert.equal(capacityPowerMode(q,'bau_components'),'Independent');
 assert.equal(q.bau_components.power.fixed,7);
 const note=q.update_history.find(n=>n.id===BESS_POWER_REVISION);
 assert.equal(note.original_inputs.c_rate,.5);assert.deepEqual(note.original_inputs.power,saved.components.power);
 q.settings.c_rate=.5;
 assert.equal(sizingBreakdown(q).total.power,100);assert.equal(sizingBreakdown(q).added.power,93);
 assert.equal(upgradeProject(q).upgraded,false);
});
test('already normalized workbook imports still show the independent-power explanation',()=>{
 const p=project();p.model_revision=MODEL_REVISION;p.settings.c_rate=null;p.settings.bau_power_mode='Independent';
 p.bess_power_legacy={power_mode:'Independent',c_rate:.25,power:{fixed:12},bau_power_mode:'Follow project'};
 const q=upgradeProject(p).project;
 assert.equal(q.bess_power_legacy,undefined);assert.equal(q.settings.c_rate,null);
 assert.equal(q.update_history.find(n=>n.id===BESS_POWER_REVISION).original_inputs.power.fixed,12);
});
test('existing C-rate projects preserve the rate without a new confirmation',()=>{
 const p=project();p.model_revision=PREVIOUS_MODEL_REVISION;p.settings.c_rate=.35;
 const q=upgradeProject(p).project;
 assert.equal(q.model_revision,MODEL_REVISION);assert.equal(q.settings.c_rate,.35);
 assert.equal(q.update_history?.some(n=>n.id===BESS_POWER_REVISION)||false,false);
 assert.equal(upgradeProject(q).upgraded,false);
});
test('obsolete project power targets remain archived while C-rate and PCS costs stay editable',()=>{
 const p=project();p.settings.study='Optimize';p.components.battery.optimize=true;p.components.battery.min=100;p.components.battery.max=300;
 p.components.power.optimize=true;p.components.power.min=-2;p.components.power.max=null;
 assert.deepEqual(independentSearchKeys(p),['battery']);
 const forbidden=['settings.power_mode','settings.power_size_step','components.power.fixed','components.power.min','components.power.max','components.power.optimize'];
 for(const target of forbidden){assert.equal(inactiveProjectPowerTarget(target),true);assert.equal(targetEnabled(p,target),false)}
 assert.equal(targetEnabled(p,'settings.c_rate'),true);assert.equal(targetEnabled(p,'settings.capex_power'),true);
 p.scenarios=[{...p.scenarios[0],enabled:true,changes:[{target:'settings.power_mode',value:'Independent'},{target:'components.power.fixed',value:9000},{target:'settings.c_rate',value:.25}]}];
 const resolved=resolveScenarioInputs(p,p.scenarios[0]);
 assert.equal(resolved.settings.power_mode,'C-rate');assert.equal(resolved.settings.c_rate,.25);
 const prepared=prepareInputs(p);
 assert.equal(prepared.components.power.optimize,false);
 assert.ok(prepared.scenarios[0].changes.every(c=>!forbidden.includes(c.target)));
 assert.deepEqual(prepared.scenarios[0].entered_changes,p.scenarios[0].changes);
});

test('BAU-only independent or own-rate batteries do not require a project C-rate',()=>{
 const p=freshProject(seed);p.settings.use_bau=true;
 p.configuration.bau_components.battery=true;p.bau_components.battery.fixed=20;
 p.bau_components.power.fixed=7;p.settings.bau_power_mode='Independent';
 assert.ok(!issuesFor(p,'Components',spec,{}).some(x=>x.path==='settings.c_rate'));
 assert.equal(prepareInputs(p).settings.c_rate,1);
 p.settings.bau_power_mode='C-rate';p.settings.bau_c_rate=.35;
 assert.ok(!issuesFor(p,'Components',spec,{}).some(x=>x.path==='settings.c_rate'));
 p.settings.bau_power_mode='Follow project';
 assert.ok(issuesFor(p,'Components',spec,{}).some(x=>x.path==='settings.c_rate'));
});

test('completed BAU is recognized from saved reference inputs without a duplicate setup step',()=>{
 const p=freshProject(seed);p.bau_initial_capex=0;
 p.settings.use_bau=true;p.settings.system='Grid connected';
 Object.assign(p.configuration.bau_components,{pv:true,battery:false,diesel:true});
 p.bau_components.pv.fixed=65;p.bau_components.diesel.fixed=560;p.bau_components.grid.fixed=1000;
 assert.equal(bauSizesComplete(p),true);
 p.bau_components.diesel.fixed=null;
 assert.equal(bauSizesComplete(p),false);
 p.bau_components.diesel.fixed=560;
 p.configuration.bau_components.battery=true;p.bau_components.battery.fixed=100;
 p.settings.bau_power_mode='Independent';p.bau_components.power.fixed=null;
 assert.equal(bauSizesComplete(p),false);
 p.bau_components.power.fixed=50;
 assert.equal(bauSizesComplete(p),true);
});
