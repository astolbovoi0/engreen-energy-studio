import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import React from 'react';
import * as jsxRuntime from 'react/jsx-runtime';
import {renderToStaticMarkup} from 'react-dom/server';
import * as sensitivity from '../app/sensitivity-results.ts';
import * as currency from '../app/currency-inputs.ts';
import * as sizing from '../app/sizing-search.ts';

const source=fs.readFileSync(new URL('../app/SensitivityResults.tsx',import.meta.url),'utf8');
const code=ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX}}).outputText;
const mod={exports:{}};
vm.runInNewContext(code,{module:mod,exports:mod.exports,require:name=>{
  if(name==='react')return React;
  if(name==='react/jsx-runtime')return jsxRuntime;
  if(name==='./sensitivity-results')return sensitivity;
  if(name==='./currency-inputs')return currency;
  if(name==='./sizing-search')return sizing;
  throw Error('Unexpected dependency '+name);
}});
const financial=(cost)=>({npv:-cost,net_capex:0,years:[{year:1,grid_cost:cost,om:0,revenue:0,factor:1,
  diesel_cost:0,unserved_cost:0,replacement:0,residual:0}]});
function scenario(name,cost=20){
  const sizes={pv:40,battery:0,power:0,grid:10,diesel:0};
  return {name,source_scenario:name,inputs:{settings:{base_currency:'USD',life:1}},
    case:{name,changes:[],budget_mode:'None'},bau:{financial:financial(100)},
    result:{sizes,boq:{gross:500},npv_basis:'Versus BAU',financial:financial(cost),feasible:true,
      served_pct:97,annual:[{year:1,profile:name,load:1000,served:970,unserved:30,pv:100,curtail:5,grid:875}]}};
}
const kpis=['npv','capex','irr'];
function render(results,stale=false,settings={}){
  return renderToStaticMarkup(React.createElement(mod.exports.default,{
    result:{project:{settings:{base_currency:'USD',...settings}},results},kpis,variables:[],stale}));
}
const compare=(a,b)=>sensitivity.sensitivityComparison(a,b,'USD',kpis);

test('the first alternative is another scenario, not the companion run without a budget',()=>{
  const a=scenario('A'),b=scenario('B'),free={...a,name:'A without',budget_variant:'without'};
  assert.equal(render([a]),'');
  assert.equal(render([a,free]),'');
  const results=[a,free,b,{...b,name:'B without',budget_variant:'without'}];
  assert.deepEqual(sensitivity.otherScenarios(results,a).map(e=>e.name),['B','B without']);
  assert.equal(sensitivity.otherScenarios(results,free)[0].name,'B without');
  assert.match(render(results),/B compared with A/);
});

test('load change uses aggregate energy and percentage points, with the displayed Pareto sizes',()=>{
  const a=scenario('Reference'),b=scenario('Shifted',15);
  b.case.load_only_profiles=['Shifted'];
  b.case.changes=[{target:'years.*.profile',value:'Shifted'}];
  b.result.annual[0].curtail=2;
  b.result.annual[0].grid-=10;
  b.search={pareto:{points:[{sizes:{pv:50}},{sizes:b.result.sizes}]}};
  const before=structuredClone(b),html=render([a,b]);
  assert.match(html,/Load profile/);
  assert.match(html,/N1_P002/);
  assert.match(html,/same installed capacities/);
  assert.match(html,/3 percentage points higher/);
  assert.match(html,/Grid purchases are 10 kWh lower/);
  assert.match(html,/Grid purchase savings \+5 USD/);
  assert.match(html,/Economic NPV vs BAU is 5 USD higher/);
  assert.equal(compare(b,a).rows.find(r=>r.key==='used').delta,-3);
  assert.deepEqual(before,b);
  b.result.total_sizes={...b.result.sizes,pv:44};
  assert.match(render([a,b]),/Installed capacities differ for PV/);
});

test('money converts once and missing BAU, stale or incomparable results suppress claims',()=>{
  const a=scenario('A'),b=scenario('B',15);
  assert.match(render([a,b],false,{display_currency:'ZAR',fx_rate:2}),/10 ZAR higher/);
  assert.doesNotMatch(render([a,b],true),/5 USD higher/);
  delete b.bau;
  const html=render([a,b]);
  assert.match(html,/both scenarios to include a complete BAU/);
  assert.doesNotMatch(html,/What explains|USD higher/);
  b.result.annual[0].year=2;
  assert.equal(compare(a,b),null);
  b.result.annual[0].year=1;
  b.inputs.settings.base_currency='EUR';
  assert.equal(compare(a,b),null);
});

test('annual PV shares are energy-weighted and scope, estimate and input differences stay explicit',()=>{
  const a=scenario('A'),b=scenario('B');
  a.result.annual.push({year:2,load:300,pv:200,curtail:10});
  b.result.annual.push({year:2,load:300,pv:500,curtail:55,estimated:true});
  b.case.changes=[{target:'years.2.diesel_price',value:1.55}];
  b.case.budget_mode='Shared';b.case.total_budget=500;
  a.result.service={scope:'Total',coverage_pct:96};
  b.result.service={scope:'Priority',coverage_pct:99};
  const c=compare(a,b);
  assert.equal(c.rows.find(r=>r.key==='used').delta,-5);
  assert.ok(c.estimated);
  assert.ok(!c.rows.some(r=>r.key==='service'));
  assert.deepEqual(sensitivity.changedInputs(a,b,[{target:'years.*.diesel_price',label:'Fuel price'}]),['Hourly profile','Fuel price','Investment budget']);
  b.result.annual[1].pv=null;
  assert.equal(compare(a,b).rows.find(r=>r.key==='used').delta,null);
  assert.ok(!sensitivity.sensitivityComparison(a,b,'USD',[]).rows.some(r=>r.key==='npv'));
});
