import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import React from 'react';
import * as jsxRuntime from 'react/jsx-runtime';
import {renderToStaticMarkup} from 'react-dom/server';
import * as money from '../app/currency-inputs.ts';
import * as finance from '../app/financial-comparison.ts';

function component(name) {
  const source = readFileSync(new URL('../app/'+name+'.tsx',import.meta.url),'utf8');
  const js = ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX,target:ts.ScriptTarget.ES2022}}).outputText;
  const module={exports:{}};
  const empty=()=>null;
  const require=id=>{
    if(id==='react')return React;
    if(id==='react/jsx-runtime')return jsxRuntime;
    if(id==='./financial-comparison')return finance;
    if(id==='./currency-inputs')return money;
    if(id==='./InvestmentReturns')return {default:InvestmentReturns};
    if(id==='./EnergyFlowOverview')return {default:()=>'Energy diagram'};
    if(id==='./InfoPopover')return {default:empty};
    if(id==='lucide-react')return {ArrowLeft:empty,ArrowRight:empty,Download:empty};
    if(id==='./ObjectiveSelection')return {ObjectiveFormula:empty};
    if(id.endsWith('.css'))return {};
    throw new Error(id);
  };
  vm.runInNewContext(js,{require,module,exports:module.exports});
  return module.exports.default;
}
const InvestmentReturns=component('InvestmentReturns');
const Dashboard=component('ResultsDashboard');
const Statement=component('CashStatement');
const Comparison=component('CashFlowComparison');
const render=(ui,entry,kpis,stale=false)=>renderToStaticMarkup(React.createElement(ui,{entry,kpis,currency:'EUR',stale}));
function sample(){
  const item={year:1,revenue:150,capacity_revenue:10,opex:50,cash:100,unserved_cost:0,factor:.95,discounted_cash:95};
  return {name:'Fit',case:{budget_mode:'Shared',total_budget:200},inputs:{settings:{base_currency:'EUR'}},
    result:{financial:{years:[item],net_capex:60,gross_capex:90,npv:35},boq:{gross:90,equity:60,grants:30},annual:[{year:1,load:10,served:10,unserved:0}],
      npv_basis:'Versus BAU',irr_basis:'Versus BAU',irr:.22,financial_irr:.18,irr_status:'OK_UNIQUE',financial_irr_status:'OK_UNIQUE',discounted_pbp_status:'RECOVERED',discounted_pbp:1},
    bau:{financial:{npv:0,years:[{...item,opex:73,cash:0,discounted_cash:0}],net_capex:0},boq:{equity:0}},
  };
}
test('Explicit selections move headlines to the shared panel. Budget and energy stay on the dashboard',()=>{
 const e=sample();
 assert.match(render(Dashboard,e),/Annual return versus BAU/);
 const html=render(Dashboard,e,['ebitda']);
 assert.match(html,/Energy diagram/);
 assert.match(html,/Remaining budget/);
 assert.match(html,/<details class="rd-operation">/);
 assert.doesNotMatch(html,/rd-benefit|rd-funding-grid|investment-returns|rd-reconciliation/);
 assert.match(render(Dashboard,e,['npv']),/rd-reconciliation/);
 assert.doesNotMatch(render(Dashboard,e,['npv'],true),/rd-reconciliation|rd-operation/);
 assert.doesNotMatch(render(Dashboard,e,[]),/rd-operation|rd-benefit|investment-returns/);
});
test('Custom summaries retain annual detail and optional revenue and operating cost savings without repeating headline KPIs',()=>{
 const e=sample();
 assert.match(render(Statement,e),/cs-summary/);
 const html=render(Statement,e,['revenue','savings']);
 assert.doesNotMatch(html,/cs-summary|Payback is/);
 assert.match(html,/Total revenue including capacity payments/);
 assert.match(html,/Operating cost savings vs BAU.*?23\.00/);
 assert.match(html,/Incremental financial cash flow/);
 assert.match(render(Comparison,e),/investment-returns/);
 assert.doesNotMatch(render(Comparison,e,['irr']),/investment-returns/);
 assert.match(render(Comparison,e,['irr']),/BAU flow/);
 const single=render(InvestmentReturns,e,['financial_irr']);
 assert.match(single,/Financial IRR/);
 assert.doesNotMatch(single,/Economic IRR|Discounted PBP/);
});
test('Custom results do not advertise unavailable comparisons when a study has no BAU',()=>{
 const e=sample();delete e.bau;e.result.npv_basis='Absolute';
 assert.equal(render(Comparison,e,['npv']),'');
 assert.equal(render(InvestmentReturns,e,['irr']),'');
 assert.doesNotMatch(render(Statement,e,['savings','npv']),/Operating cost savings vs BAU|Requires a BAU simulation/);
 assert.doesNotMatch(render(Dashboard,e,['npv']),/Configure BAU|<th>BAU<|rd-reconciliation|Set the BAU/);
});
