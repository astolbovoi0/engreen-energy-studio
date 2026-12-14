import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import React from 'react';
import * as jsxRuntime from 'react/jsx-runtime';
import {renderToStaticMarkup} from 'react-dom/server';
import * as currencyInputs from '../app/currency-inputs.ts';
import * as financialComparison from '../app/financial-comparison.ts';
import * as energyFlow from '../app/energy-flow.ts';
import * as sizingSearch from '../app/sizing-search.ts';
import {fieldId} from '../app/workflow.ts';

function loadComponent(file, named = false) {
  const source = fs.readFileSync(new URL('../app/' + file, import.meta.url), 'utf8');
  const compiled = ts.transpileModule(source, {compilerOptions: {target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX}}).outputText;
  const module = {exports: {}};
  const require = name => {
    if (name === 'react') return React;
    if (name === 'react/jsx-runtime') return jsxRuntime;
    if (name === './currency-inputs') return currencyInputs;
    if (name === './financial-comparison') return financialComparison;
    if (name === './energy-flow') return energyFlow;
    if (name === './sizing-search') return sizingSearch;
    if (name === './InvestmentReturns') return {default: loadComponent('InvestmentReturns.tsx')};
    if (name === './EnergyFlowOverview') return {default: loadComponent('EnergyFlowOverview.tsx')};
    if (name === './ObjectiveSelection') return loadComponent('ObjectiveSelection.tsx', true);
    if (name === './workflow') return {fieldId};
    if (name === './InfoPopover') return {default: ({children}) => React.createElement('aside', null, children), HelpNote: ({children}) => React.createElement('aside', null, children)};
    if (name === './help-content') return {BudgetPolicyHelp: () => null};
    if (name.endsWith('.css')) return {};
    throw new Error('Unexpected dependency ' + name);
  };
  vm.runInNewContext(compiled, {module, exports: module.exports, require});
  return named ? module.exports : module.exports.default;
}
const ScenarioComparison = loadComponent('ScenarioComparison.tsx');
const BudgetComparison = loadComponent('BudgetComparison.tsx');
const ResultsDashboard = loadComponent('ResultsDashboard.tsx');

function entry(name, npv, variant = 'within') {
  return {
    name, source_scenario: 'Base', budget_variant: variant,
    case: {budget_mode: variant === 'within' ? 'Shared' : 'None', total_budget: 500},
    budget_reference: {budget_mode: 'Shared', total_budget: 500},
    inputs: {settings: {budget_policy: 'Best objective'}},
    bau: {financial: {npv: -500}},
    result: {
      npv_basis: 'Versus BAU', npv: -98765,
      sizes: {pv: 1, battery: 0, power: 0, diesel: 0, grid: 1},
      boq: {gross: 200, grants: 50, equity: 150},
      financial: {npv, lcoe_gross: .5, lcoe_net: .4},
      annual: [{grid: 10, diesel: 0}], served_pct: 100, unserved: 0,
      within_budget: true, within_reference_budget: true, feasible: true,
    },
  };
}
const result = entries => ({project: {settings: {base_currency: 'USD'}}, results: entries});
const props = {stale: false, busy: false, onInspect() {}, onAdopt() {}, onBau() {}};
const row = (html, text) => [...html.matchAll(/<tr[^>]*>(.*?)<\/tr>/gs)].find(match => match[1].includes(text))?.[1];

test('scenario display reconciles each BAU benefit and its change from the reference', () => {
  const a = entry('Reference', -400), b = entry('Alternative', -260);
  let html = renderToStaticMarkup(React.createElement(ScenarioComparison, {...props, result: result([a, b])}));
  assert.match(row(html, 'Alternative'), /<td>240<\/td><td>140<\/td>/);
  assert.doesNotMatch(html, /98,765/);
  assert.match(html, /assigned economic value of unserved energy/);
  a.result.financial.npv = -500;
  html = renderToStaticMarkup(React.createElement(ScenarioComparison, {...props, result: result([a])}));
  assert.match(row(html, 'Reference<small>Reference'), /<td>0<\/td><td>0<\/td>/, 'zero benefit is available');
});

test('economic comparison components use the selected reporting currency and scaled amounts',()=>{
  const a=entry('Reference',-400),b=entry('Alternative',-260,'without');
  const study={project:{settings:{base_currency:'USD',display_currency:'GBP',fx_rate:.8}},results:[a,b]};
  const scenarios=renderToStaticMarkup(React.createElement(ScenarioComparison,{...props,result:study}));
  assert.match(scenarios,/Gross investment<small>GBP/);
  assert.match(row(scenarios,'Alternative'),/<td>160<\/td><td>192<\/td><td>112<\/td>/);
  const budgets=renderToStaticMarkup(React.createElement(BudgetComparison,{...props,result:study}));
  assert.match(row(budgets,'NPV versus BAU'),/<td>80<\/td><td>192<\/td>/);
  assert.match(budgets,/NPV versus BAU 112 GBP/);
  assert.equal(study.results[0].result.boq.gross,200,'displaying currency does not change calculation records');
});

test('scenario display cannot show an absolute or incomplete NPV as a BAU benefit', () => {
  const a = entry('No BAU', -12345), b = entry('With BAU', -260);
  a.result.npv_basis = 'Absolute'; delete a.bau;
  const html = renderToStaticMarkup(React.createElement(ScenarioComparison, {...props, result: result([a, b])}));
  assert.match(row(html, 'No BAU<small>'), /<td>Not available<\/td><td>Not available<\/td>/);
  assert.match(row(html, 'With BAU'), /<td>240<\/td><td>Not available<\/td>/);
  assert.doesNotMatch(html, /12,345|98,765/);
  assert.match(html, />Configure BAU<\/button>/);
});

test('budget comparison preserves the NPV difference only between valid BAU benefits', () => {
  const a = entry('Limited', -400), b = entry('Unconstrained', -260, 'without');
  let html = renderToStaticMarkup(React.createElement(BudgetComparison, {...props, result: result([a, b])}));
  assert.match(row(html, 'NPV versus BAU'), /<td>100<\/td><td>240<\/td>/);
  assert.match(html, /NPV versus BAU 140 USD/);
  assert.doesNotMatch(html, /98,765/);
  b.bau.financial.npv = null;
  html = renderToStaticMarkup(React.createElement(BudgetComparison, {...props, result: result([a, b])}));
  assert.match(row(html, 'NPV versus BAU'), /<td>100<\/td><td>Not available<\/td>/);
  assert.match(html, /NPV versus BAU Not available;/);
  assert.match(html, />Configure BAU<\/button>/);
});

test('budget comparison without BAU never subtracts the two absolute project values', () => {
  const a = entry('Limited', -12345), b = entry('Unconstrained', -6789, 'without');
  for (const e of [a, b]) { e.result.npv_basis = 'Absolute'; delete e.bau; }
  const html = renderToStaticMarkup(React.createElement(BudgetComparison, {...props, result: result([a, b])}));
  assert.match(row(html, 'NPV versus BAU'), /<td>Not available<\/td><td>Not available<\/td>/);
  assert.doesNotMatch(html, /12,345|6,789|5,556|98,765/);
  assert.match(html, /NPV versus BAU Not available;/);
});

test('multi-objective comparisons identify displayed designs and offer the full frontiers', () => {
  const a = entry('Limited', -400), b = entry('Unconstrained', -260, 'without');
  a.search = {pareto: {points: []}};b.search = {pareto: {points: []}};
  for (const component of [ScenarioComparison, BudgetComparison]) {
    const html = renderToStaticMarkup(React.createElement(component, {...props, result: result([a, b])}));
    assert.match(html, /comparison between the displayed points/);
    assert.match(html, /Open each Pareto frontier to compare all trade-offs/);
    assert.match(html, /not unique optima/);
    assert.match(html, />Open Pareto frontier<\/button>/);
  }
});

test('a selected Pareto design retains original search counts separately from the fixed rerun', () => {
  const e = entry('Selected point', -400);e.manual_override = true;
  e.search = {method: 'Manual selected sizes', algorithm: 'NSGA-II', evaluations: 999, complete: false, stop_reason: 'All grid combinations checked', pareto: {selected_id: 'P2', points: [{id: 'P2'}], evaluations: 12, new_evaluations: 8, reused_evaluations: 4, exact: false}};
  const html = renderToStaticMarkup(React.createElement(ResultsDashboard, {entry: e, currency: 'USD', stale: false, onEnergy() {}, onFinance() {}, onBudget() {}, onBau() {}}));
  const footer = html.match(/<p class="rd-search-note">(.*?)<\/p>/s)[1];
  assert.match(footer, /Selected Pareto design/);
  assert.match(footer, /Original search: NSGA-II/);
  assert.match(footer, /12 evaluated designs/);assert.match(footer, /8 new simulations/);assert.match(footer, /4 reused evaluations/);
  assert.match(footer, /recalculated at fixed sizes/);assert.match(footer, /saved Pareto search was not rerun/);
  assert.doesNotMatch(footer, /999|Manual selected sizes|All grid combinations checked|Best solution/);
});

test('the dashboard displays economic and financial IRRs versus BAU with their distinct scopes', () => {
  const e = entry('IRR design', -400);
  Object.assign(e.result, {irr_basis: 'Versus BAU', irr: .125, irr_status: 'OK_UNIQUE', financial_irr: .08, financial_irr_status: 'OK_UNIQUE'});
  const html = renderToStaticMarkup(React.createElement(ResultsDashboard, {entry: e, currency: 'USD', stale: false, onEnergy() {}, onFinance() {}, onBudget() {}, onBau() {}}));
  assert.match(html, /Annual return versus BAU/);assert.match(html, /Economic IRR/);assert.match(html, />12.5%<\/strong>/);
  assert.match(html, /Financial IRR · excluding unserved-energy value/);assert.match(html, />8%<\/strong>/);assert.match(html, /year-zero net investment/);
});


test('discounted PBP is visible in the main results with an explicit BAU basis and honest unavailable statuses', () => {
  const e = entry('Payback example', -400);
  const render = () => renderToStaticMarkup(React.createElement(ResultsDashboard, {entry: e, currency: 'USD', stale: false, onEnergy() {}, onFinance() {}, onBudget() {}, onBau() {}}));
  Object.assign(e.result, {discounted_pbp: 7, discounted_pbp_status: 'RECOVERED', discounted_pbp_reversal_year: null});
  let html = render();
  assert.match(html, /Discounted PBP · versus BAU/);
  assert.match(html, />Year 7<\/strong>/);
  assert.match(html, /Financial cash flows only; excludes monetized unserved energy/);
  e.result.discounted_pbp_status = 'NOT_REACHED'; e.result.discounted_pbp = null;
  html = render(); assert.match(html, />Not reached<\/strong>/);
  assert.doesNotMatch(html, />Year 7<\/strong>/);
  e.result.discounted_pbp_status = 'NO_INCREMENTAL_INVESTMENT';
  html = render(); assert.match(html, />No extra outlay<\/strong>/);
  e.result.discounted_pbp_status = 'RECOVERED'; e.result.discounted_pbp = 2; e.result.discounted_pbp_reversal_year = 5;
  html = render(); assert.match(html, /balance becomes negative again in year 5/);
  delete e.bau;
  html = render(); assert.match(html, />BAU required<\/strong>/);
  e.bau = {financial: {npv: -500}};
  delete e.result.discounted_pbp_status;
  html = render(); assert.match(html, />Recalculate<\/strong>/);
});

test('budget summary explains retained, new and total PV without counting the retained asset as new CAPEX',()=>{
 const e=entry('Budgeted system',-400);
 e.case={budget_mode:'Separate',pv_budget:100000,bess_budget:100000};
 e.budget_reference=e.case;
 Object.assign(e.result,{sizes:{pv:195,battery:470,power:235,diesel:560,grid:1000},
   total_sizes:{pv:260,battery:470,power:235,diesel:560,grid:1000},
   retained_sizes:{pv:65,battery:0,power:0,diesel:560,grid:1000},
   new_sizes:{pv:195,battery:470,power:235,diesel:0,grid:0},
   boq:{...e.result.boq,gross:186800,assets:{pv:97500,battery:89300,power:0,diesel:0,grid:0}}});
 const html=renderToStaticMarkup(React.createElement(ResultsDashboard,{entry:e,currency:'EUR',stale:false,onEnergy(){},onFinance(){},onBudget(){},onBau(){}}));
 assert.match(html,/PV installed:/);
 assert.match(html,/65 kWp retained from BAU/);
 assert.match(html,/195 kWp new/);
 assert.match(html,/260 kWp total/);
 assert.match(html,/Only the new capacity is priced against the PV investment limit/);
});
