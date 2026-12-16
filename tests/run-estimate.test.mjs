import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {plannedWork,runEstimate,recordRunTiming,durationRange} from '../app/run-estimate.ts';
import {freshProject,prepareInputs} from '../app/workflow.ts';
const seed=JSON.parse(readFileSync(new URL('../public/defaults.json',import.meta.url),'utf8'));

function example(){
 const p=freshProject(seed);
 Object.assign(p.settings,{study:'Optimize',use_bau:true,objective:'Max NPV',search_method:'Genetic algorithm',pv_size_step:1});
 p.configuration.components.pv=true;
 Object.assign(p.components.pv,{min:0,max:300,optimize:true});
 p.years.forEach(y=>y.profile='Base');
 p.profiles=Array.from({length:8760},()=>({profile:'Base'}));
 p.scenarios=[{name:'Example',enabled:true,budget_mode:'None',changes:[]}];
 return p;
}

test('planning accounts for optimization mode, caps, paired solutions, enabled scenarios and shared baseline',()=>{
 const p=example(),s=p.settings;
 assert.deepEqual(plannedWork(p),{screening:60,horizon:15,solutions:1,baseline:1,rows:8760*(60+17*20)});
 s.optimization_precision='Detailed';
 assert.deepEqual(plannedWork(p),{screening:0,horizon:60,solutions:1,baseline:1,rows:8760*62*20});
 s.optimization_precision='Quick';
 p.scenarios[0].budget_mode='Shared';
 assert.deepEqual(plannedWork(p),{screening:60,horizon:0,solutions:1,baseline:1,rows:8760*(60+2*20)});
 assert.equal(prepareInputs(p).scenarios[0].run_without_budget,undefined);
 p.scenarios[0].run_without_budget=true;
 assert.equal(prepareInputs(p).scenarios[0].run_without_budget,true);
 assert.deepEqual(plannedWork(p),{screening:120,horizon:0,solutions:2,baseline:1,rows:8760*(120+3*20)});
 p.scenarios.push({enabled:false,budget_mode:'Separate'});
 assert.equal(plannedWork(p).solutions,2);
 p.scenarios[0].changes=[{target:'settings.ga_max_evaluations',value:30}];
 assert.equal(plannedWork(p).screening,60);
 s.study='Simulate';
 assert.deepEqual(plannedWork(p),{screening:0,horizon:0,solutions:1,baseline:1,rows:8760*40});
 s.growth_enabled=true;s.estimate_energy=true;
 assert.equal(plannedWork(p).rows,8760*12);
 p.profiles=[];
 assert.equal(runEstimate(p),null);
});

test('estimate includes the actual profile length, tiny grids and the one-year path',()=>{
 const p=example();
 p.settings.search_method='Complete search';
 p.components.pv.max=4;
 const original=plannedWork(p);
 assert.equal(original.horizon,5);
 assert.equal(original.screening,5);
 p.profiles.push(...p.profiles);
 assert.equal(plannedWork(p).rows,2*original.rows);
 p.settings.life=1;p.years=p.years.slice(0,1);
 assert.equal(plannedWork(p).screening,0);
 assert.equal(plannedWork(p).horizon,5);
 assert.equal(durationRange(.01,.9),'< 1 s');
 assert.equal(durationRange(10,30),'10–30 s');
 assert.equal(durationRange(120,360),'2–6 min');
 assert.equal(durationRange(7200,28800),'2–8 h');
});

test('a completed run stores only measured speed and malformed or unavailable browser storage is harmless',()=>{
 const p=example(),store=new Map();
 const data={results:[{inputs:{settings:p.settings,years:p.years},search:{screening_designs:30,full_horizon_designs:5,full_horizon_reused:1},bau:{}}]};
 const previous=globalThis.localStorage;
 try{
  globalThis.localStorage={getItem:k=>store.get(k),setItem:(k,v)=>store.set(k,v)};
  assert.equal(runEstimate(p).calibrated,false);
  recordRunTiming(p,data,30000);
  assert.deepEqual([...store.values()],['0.2']);
  assert.equal(runEstimate(p).calibrated,true);
  assert.equal(runEstimate(p).pace,.2);
  globalThis.localStorage={getItem:()=>{throw new Error('restricted')},setItem:()=>{throw new Error('restricted')}};
  recordRunTiming(p,data,30000);
  assert.equal(runEstimate(p).calibrated,false);
 }finally{
  if(previous===undefined)delete globalThis.localStorage;else globalThis.localStorage=previous;
 }
});
