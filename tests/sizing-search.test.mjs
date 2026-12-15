import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {gridSummary,independentSearchKeys,pairedRuns,searchDefaults} from '../app/sizing-search.ts';
import {freshProject,issuesFor,prepareInputs} from '../app/workflow.ts';
import {upgradeProject,INVESTMENT_REVISION,MODEL_REVISION} from '../app/project-updates.ts';
import {bindRunResult,selectedFromResult,resultFreshness,makeSnapshot,restoreSnapshot,promoteSelectedScenario} from '../app/project-state.ts';
const read=file=>JSON.parse(fs.readFileSync(new URL(file,import.meta.url),'utf8'));
const seed=read('../public/defaults.json'),spec=read('../public/schema.json');
const source=fs.readFileSync(new URL('../app/page.tsx',import.meta.url),'utf8');
const sections=vm.runInNewContext('('+source.split(/const formSections\s*:\s*D\s*=\s*/)[1].split('\n};')[0]+'\n})');
function project(){const p=freshProject(seed);p.settings={...p.settings,study:'Optimize',base_currency:'USD',step:1,c_rate:.5,power_mode:'C-rate',search_method:'Complete search',pv_size_step:2,battery_size_step:5};p.configuration.components.pv=true;p.configuration.components.battery=true;p.components.pv={...p.components.pv,optimize:true,min:1,max:6};p.components.battery={...p.components.battery,optimize:true,min:0,max:11};return p;}
test('technical grid uses minimum as origin and independent capacities only',()=>{
 const p=project();assert.deepEqual(independentSearchKeys(p),['pv','battery']);assert.equal(gridSummary(p).count,9);assert.deepEqual(gridSummary(p).axes.map(a=>a.values),[3,3]);
 p.settings.power_mode='Independent';p.components.power.optimize=true;p.components.power.min=0;p.components.power.max=3;assert.equal(gridSummary(p).count,9);assert.deepEqual(independentSearchKeys(p),['pv','battery']);
 p.configuration.components.battery=false;assert.deepEqual(independentSearchKeys(p),['pv']);
});
test('component steps and excessive complete grids are validated without changing entered maxima',()=>{
 const p=project();p.settings.pv_size_step=0;assert.ok(issuesFor(p,'Components',spec,sections).some(x=>x.path==='settings.pv_size_step'));
 p.settings.pv_size_step=1;p.components.pv.max=100000;p.components.battery.max=100000;
 assert.ok(issuesFor(p,'GA',spec,sections).some(x=>x.path==='settings.search_method'));
 p.settings.search_method='Fast search';assert.ok(!issuesFor(p,'GA',spec,sections).some(x=>x.path==='settings.search_method'));assert.equal(prepareInputs(p).components.pv.max,100000);
});
test('v12 upgrade retains all inputs, warns once and makes previous runs stale',()=>{
 const p=project();p.model_revision=INVESTMENT_REVISION;p.settings.rte=.0095;for(const k of Object.keys(searchDefaults))delete p.settings[k];p.components.pv.max=100000;
 const original=structuredClone(p),q=upgradeProject(p).project;assert.deepEqual(p,original);assert.equal(q.settings.rte,.0095);assert.equal(q.components.pv.max,100000);assert.equal(q.settings.pv_size_step,1);assert.equal(q.update_history.length,2);assert.equal(q.update_history.at(-1).id,MODEL_REVISION);assert.equal(q.update_history.at(-1).pending,true);assert.equal(upgradeProject(q).upgraded,false);
});
test('paired results, selected sizes and current section survive a project round trip',()=>{
 const p=project(),caseInfo={...p.scenarios[0],budget_mode:'Separate',pv_budget:100,bess_budget:200};p.scenarios=[caseInfo];
 const sizes={pv:3,battery:5,power:2.5,diesel:0,grid:10};const a={name:'Base',source_scenario:'Base',budget_variant:'within',case:caseInfo,result:{sizes},inputs:{settings:p.settings}};
 const b={...a,name:'Base · Without budget',budget_variant:'without',case:{...caseInfo,name:'Base · Without budget',budget_mode:'None'},result:{sizes:{...sizes,battery:10,power:5}}};
 const raw={version:2,project:prepareInputs(p),results:[a,b]},bound=bindRunResult(raw,p),selected=selectedFromResult(bound);
 const restored=restoreSnapshot(makeSnapshot(p,bound,selected,{tab:'Compare',scenario:1}));assert.equal(restored.fresh,true);assert.equal(restored.ui.tab,'Compare');assert.equal(restored.ui.scenario,1);assert.equal(pairedRuns(restored.result).length,1);assert.equal(restored.selected[b.name].battery,10);
 selected[b.name].battery=11;assert.equal(resultFreshness(p,bound,selected).reason,'sizes-changed');
 const adopted=promoteSelectedScenario(bound,b.name);assert.equal(adopted.settings.study,'Simulate');assert.equal(adopted.components.battery.fixed,10);assert.equal(adopted.scenarios[0].budget_mode,'None');
});

test('new and imported projects protect GA generation room without blocking exhaustive small grids or changing inputs',()=>{
 const p=project();
 Object.assign(p.settings,{search_method:'Genetic algorithm',population:12,ga_max_evaluations:9});
 const capIssue=()=>issuesFor(p,'GA',spec,sections).find(i=>i.path==='settings.ga_max_evaluations');
 assert.equal(capIssue(),undefined,'all 9 combinations fit');
 p.settings.ga_max_evaluations=8;
 assert.match(capIssue().message,/Raise the cap to 9/);
 p.settings.ga_max_evaluations=12;
 p.components.pv.max=300;
 assert.match(capIssue().message,/Raise the cap to 24/);
 p.settings.ga_max_evaluations=13;
 assert.equal(capIssue(),undefined);
 p.settings.ga_max_evaluations=12;
 delete p.settings.optimization_precision;
 const original=structuredClone(p);
 assert.match(capIssue().message,/Raise the cap to 24/);
 assert.equal(prepareInputs(p).settings.optimization_precision,undefined);
 assert.deepEqual(p,original);
 p.settings.optimization_precision='unknown';
 assert(issuesFor(p,'GA',spec,sections).some(i=>i.path==='settings.optimization_precision'));
});

test('legacy 300-person GA flags the 250-run cap only when recalculating and preserves the original study',()=>{
 const p=project();
 delete p.settings.optimization_precision;
 Object.assign(p.settings,{search_method:'Genetic algorithm',population:300,ga_max_evaluations:250,
  pv_size_step:5,battery_size_step:10,objective:'Multi-objective',pareto_objectives:['Max NPV','Max IRR']});
 Object.assign(p.components.pv,{min:0,max:400});Object.assign(p.components.battery,{min:0,max:700});
 Object.assign(p.scenarios[0],{budget_mode:'Separate',pv_budget:100000,bess_budget:100000});
 const original=structuredClone(p),snap=makeSnapshot(p,null,{},{}),reopened=restoreSnapshot(snap);
 assert.equal(reopened.project.settings.ga_max_evaluations,250);
 assert.equal(reopened.project.settings.optimization_precision,undefined);
 assert.equal(gridSummary(p).count,5751);
 const check=()=>issuesFor(p,'GA',spec,sections).find(i=>i.path==='settings.ga_max_evaluations');
 assert.match(check().message,/Raise the cap to 600/);
 assert.deepEqual(p,original);
 p.settings.ga_max_evaluations=600;
 assert.equal(check(),undefined);
 p.settings.population=4;p.settings.ga_max_evaluations=4;
 assert.match(check().message,/Raise the cap to 8/);
 assert.doesNotMatch(check().message,/reduce the population/);
 p.settings.study='Simulate';
 assert.equal(check(),undefined);
});
