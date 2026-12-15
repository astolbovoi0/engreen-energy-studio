import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import React from 'react';
import * as jsxRuntime from 'react/jsx-runtime';
import {renderToStaticMarkup} from 'react-dom/server';
import * as summary from '../app/executive-summary.ts';
import {reportingEntry} from '../app/currency-inputs.ts';

const {executiveReport,printName} = summary;
const source = fs.readFileSync(new URL('../app/ExecutiveSummary.tsx',import.meta.url),'utf8');
const compiled = ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX}}).outputText;
const module = {exports:{}};
vm.runInNewContext(compiled,{module,exports:module.exports,require:name=>{
  if (name==='react') return React;
  if (name==='react/jsx-runtime') return jsxRuntime;
  if (name==='./executive-summary') return summary;
  if (name.endsWith('.css')) return {};
  throw Error('Unexpected dependency '+name);
}});
const render = (entry,stale=false)=>renderToStaticMarkup(React.createElement(module.exports.default,{entry,currency:'EUR',stale}));
function sample() {
  const annual = {year:1,load:100,served:90,unserved:10,distribution_losses:0,
    pv:40,pv_charge:9,curtail:1,export:0,charge:10,discharge:8,
    diesel_to_battery:1,diesel_to_load:2,grid:50,factor:1,starting_soc:0,ending_soc:0};
  return {
    name:'Base',inputs:{settings:{name:'Example',study:'Optimize',objective:'Max NPV',base_currency:'EUR',display_currency:'ZAR',fx_rate:2,grid_emissions:0.4,diesel_emissions:2.5},configuration:{emissions:true}},
    search:{method:'Genetic algorithm',optimization_precision:'Standard',evaluated_designs:18,full_horizon_designs:6},
    result:{
      total_sizes:{pv:70,battery:12,diesel:5},new_sizes:{pv:20,battery:12,diesel:0},boq:{gross:70,equity:66},
      npv_basis:'Versus BAU',irr:0.15,irr_status:'OK_UNIQUE',irr_basis:'Versus BAU',
      discounted_pbp_status:'RECOVERED',discounted_pbp:2,
      annual:[annual,{...annual,year:2,estimated:true}],
      financial:{npv:20,lcoe_net:.12,years:[
        {year:1,opex:50,fuel_litres:1,emissions:22.5},
        {year:2,opex:30,fuel_litres:1,emissions:22.5}]}
    },
    bau:{sizes:{pv:50,battery:0,diesel:5},annual:[{year:2,grid:10},{year:1,grid:30}],
      financial:{npv:-30,years:[{year:2,opex:20,fuel_litres:0,emissions:4},{year:1,opex:90,fuel_litres:10,emissions:37}]}}
  };
}

test('Executive brief uses incremental returns, separates retained equipment and never converts submitted results twice',()=>{
  const entry=sample(),x=executiveReport(reportingEntry(entry),'EUR');
  assert.equal(x.currency,'ZAR');
  assert.equal(x.capex,140);
  assert.equal(x.npv,100);
  assert.equal(x.irr.economic.value,15);
  assert.equal(x.lcoe,.24);
  assert.equal(x.payback,'Year 2');
  assert.deepEqual(x.equipment[0],{key:'pv',label:'Solar PV',unit:'kWp',bau:50,project:70,added:20});
  assert.equal(entry.result.financial.npv,20);
});

test('Savings follow the economic year even when BAU is reordered. Only monetary amounts are converted.',()=>{
  const row=sample();
  const x = executiveReport(structuredClone(row),'EUR');
  assert.deepEqual(x.impact.map(i=>i.saving),[80,-20,9,14.5,null]);
  assert.deepEqual(x.mix.map(i=>i.value),[30,50,2,8]);
  assert.equal(x.mix.reduce((sum,i)=>sum+i.percent,0),100);
  const y=executiveReport(structuredClone(row),'EUR',2);
  assert.equal(y.estimated,true);
  assert.deepEqual(y.impact.map(i=>i.saving),[-20,-40,-1,-18.5,null]);
  row.bau.financial.years.shift();
  assert.equal(executiveReport(structuredClone(row),'EUR',2).impact[0].saving,null);
  row.result.annual[0].grid=60;
  assert.equal(executiveReport(structuredClone(row),'EUR').mix.length,0);
});

test('Disabled emissions and absent BAU never imply zero savings. Zero factors are explicit and missing factors suppress totals.',()=>{
  const row=sample();
  row.inputs.settings.grid_emissions=0;
  assert.match(render(structuredClone(row)),/zero factor excludes/);
  row.inputs.settings.grid_emissions=null;
  assert.equal(executiveReport(structuredClone(row),'EUR').impact.find(i=>i.unit==='kg CO₂').saving,null);
  row.inputs.configuration.emissions=false;
  delete row.bau;
  const html=render(structuredClone(row));
  assert.match(html,/Project figures only/);
  assert.doesNotMatch(html,/Savings|Economic IRR|Discounted payback|CO₂|NPV vs BAU/);
});

test('Selection text explains search scope. Stale results cannot invoke the PDF print control.',()=>{
  const row=sample();
  assert.match(render(structuredClone(row)),/6 designs over the project life/);
  row.search.optimization_precision='Detailed';
  row.search.complete=true;
  assert.match(render(structuredClone(row)),/complete permitted grid/);
  delete row.search.optimization_precision;
  row.search.sizing_year=5;
  assert.match(render(structuredClone(row)),/projected year 5/);
  row.manual_override=true;
  row.result.audit={status:'warning'};
  row.result.feasible=false;
  const html=render(structuredClone(row),true);
  assert.match(html,/selected sizes directly/);
  assert.match(html,/Diagnostic design/);
  assert.match(html,/Review the balance checks/);
  assert.match(html,/disabled="">Print \/ Save PDF/);
  assert.match(html,/\.\/engreen-reference.png/);
  assert.equal(printName('A/B','South test',3,new Date(2026,2,10,10,21,32)),'Engreen_A_B_South_test_Summary_Y3_20260310_102132');
});
