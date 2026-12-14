import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {factorRows,effectiveFactor,updateFactor,factorVaries} from '../app/component-factors.ts';
import {issuesFor,prepareInputs,freshProject} from '../app/workflow.ts';
import {makeSnapshot,restoreSnapshot,projectSignature} from '../app/project-state.ts';
import {availableScenarioVariables,resolveScenarioInputs} from '../app/scenario-workspace.ts';

const seed=JSON.parse(readFileSync(new URL('../public/defaults.json',import.meta.url),'utf8'));
function example(){
  const p=freshProject(seed);
  Object.assign(p.settings,{use_bau:true,system:'Grid connected',life:3,step:1});
  Object.assign(p.configuration.components,{pv:true,battery:true,diesel:false});
  p.configuration.bau_components.diesel=true;
  p.years=p.years.slice(0,3);
  p.years.forEach((y,i)=>Object.assign(y,{discount:5,om_factor:i===2?1.15:1,replacement_factor:1.2}));
  p.scenarios=[{enabled:true,name:'Base',budget_mode:'None',outage_hours:0,changes:[]}];
  return p;
}
test('component factors support independent annual schedules, an explicit zero and falling back to defaults',()=>{
  const p=example(),before=structuredClone(p);
  const pv=updateFactor(p,'om_factor','pv',3);
  const replacement=updateFactor(pv,'replacement_factor','power',0,1);
  assert.deepEqual(p,before);
  assert.equal(factorVaries(pv.years,'om_factor_pv'),false);
  assert.equal(factorVaries(replacement.years,'replacement_factor_power'),true);
  assert.deepEqual(replacement.years.map(y=>effectiveFactor(y,'replacement_factor','power')),[1.2,0,1.2]);
  assert.equal(effectiveFactor(replacement.years[2],'om_factor','pv'),3);
  assert.equal(effectiveFactor(replacement.years[2],'om_factor','battery'),1.15);
  const global=updateFactor(replacement,'om_factor','',2);
  assert.equal(effectiveFactor(global.years[1],'om_factor','pv'),3);
  assert.equal(effectiveFactor(global.years[1],'om_factor','battery'),2);
  assert.deepEqual(updateFactor(pv,'om_factor','pv',null),p);
});
test('project save, reload and validation retain per-component overrides and legacy schedules',()=>{
  const p=example();
  const use=updateFactor(p,'replacement_factor','battery',0,2);
  const saved=restoreSnapshot(JSON.parse(JSON.stringify(makeSnapshot(use))));
  assert.equal(saved.project.years[2].replacement_factor_battery,0);
  assert.equal(saved.project.years[0].replacement_factor_battery,undefined);
  assert.notEqual(projectSignature(p),projectSignature(use));
  assert.equal(projectSignature(updateFactor(use,'replacement_factor','battery',null)),projectSignature(p));
  const legacy=restoreSnapshot(JSON.parse(JSON.stringify(makeSnapshot(p))));
  assert.equal(legacy.project.years[2].om_factor,1.15);
  assert.ok(!Object.hasOwn(legacy.project.years[2],'om_factor_pv'));
  for(const invalid of [-1,'bad',Infinity]){
    const q=updateFactor(p,'om_factor','pv',invalid,1);
    const warning=issuesFor(q,'Annual adjustments',{},{}).find(x=>x.path==='years.1.om_factor_pv');
    assert.equal(warning?.yearGroup,'Financial assumptions');
  }
});
test('scenario and sensitivity variables use the right component, baseline and year',()=>{
  const p=example();
  assert.deepEqual(factorRows(p).map(r=>r.id),['pv','battery','power','diesel','grid']);
  const vars=availableScenarioVariables(p,{groups:{},boq_items:[],year_columns:[]},{},{},[],{});
  assert.equal(vars.find(v=>v.target==='years.*.replacement_factor_power').base,1.2);
  assert.equal(vars.find(v=>v.target==='years.*.om_factor_diesel').unit,'multiplier');
  p.scenarios.push({...p.scenarios[0],name:'Solar',changes:[
    {target:'years.2.om_factor_pv',value:0},{target:'years.*.om_factor_pv',value:1.03}
  ]});
  const prepared=prepareInputs(p);
  const resolved=resolveScenarioInputs(prepared,prepared.scenarios[1]);
  assert.deepEqual(resolved.years.map(y=>y.om_factor_pv),[1.03,0,1.03]);
  assert.equal(prepared.years[1].om_factor_pv,undefined);
  assert.equal(effectiveFactor(resolved.years[1],'om_factor','battery'),1);
});
