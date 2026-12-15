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
import {fieldId} from '../app/workflow.ts';

function loadComponent(file) {
  const source = fs.readFileSync(new URL('../app/' + file, import.meta.url), 'utf8');
  const compiled = ts.transpileModule(source, {compilerOptions: {target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX}}).outputText;
  const module = {exports: {}};
  const require = name => {
    if (name === 'react') return React;
    if (name === 'react/jsx-runtime') return jsxRuntime;
    if (name === './currency-inputs') return currencyInputs;
    if (name === './financial-comparison') return financialComparison;
    if (name === './workflow') return {fieldId};
    if (name === './InfoPopover') return {default: ({children}) => React.createElement('aside', null, children)};
    if (name.endsWith('.css')) return {};
    throw new Error('Unexpected dependency ' + name);
  };
  vm.runInNewContext(compiled, {module, exports: module.exports, require});
  return module.exports;
}
const {default: ObjectiveSelection, ObjectiveFormula} = loadComponent('ObjectiveSelection.tsx');
const {default: ParetoResults} = loadComponent('ParetoResults.tsx');
const render = (component, props) => renderToStaticMarkup(React.createElement(component, props));

function entry() {
  const point = (id, pv, npv, served, co2) => ({id, sizes: {pv, battery: 0, power: 0, diesel: 0, grid: 10}, total_sizes: {pv, battery: 0, power: 0, diesel: 0, grid: 10}, new_sizes: {pv, battery: 0, power: 0, diesel: 0, grid: 0}, metrics: {npv_vs_bau: npv, lcoe_net: .3, served_pct: served, emissions_kg: co2}, values: {npv_vs_bau: npv, served_pct: served, emissions_kg: co2}, feasible: true, violation: 0, gross_capex: pv * 100, net_capex: pv * 80});
  const points = [point('P1', 1, 100, 98, 1200), point('P2', 2, 80, 100, 700)];
  return {name: 'Base', inputs: {settings: {life: 20}}, result: {sizes: points[0].sizes, npv_basis: 'Versus BAU', served_pct: 98, financial: {npv: -400, lcoe_net: .3, years: [{emissions: 1200}]}}, bau: {financial: {npv: -500}}, search: {pareto: {objectives: [{name: 'Max NPV', key: 'npv_vs_bau', label: 'NPV versus BAU', unit: 'USD', direction: 'max'}, {name: 'Max load served', key: 'served_pct', label: 'Load served', unit: '%', direction: 'max'}, {name: 'Min CO2', key: 'emissions_kg', label: 'Operating CO2', unit: 'kg CO2', direction: 'min'}], points, exact: true, horizon_years: 20, representative_id: 'P1', representative_rule: 'Starting point for inspection, not a unique optimum.'}}};
}
const resultProps = value => ({entry: value, currency: 'USD', busy: false, stale: false, onSelect() {}});

test('objective picker preserves the supported single goals and exposes validation focus targets', () => {
  const project = {settings: {objective: 'Max NPV', use_bau: false}};
  let html = render(ObjectiveSelection, {project, onChange() {}, onBau() {}});
  assert.match(html, /id="input-settings-objective" tabindex="-1"/);
  const select = html.match(/<select.*?<\/select>/s)[0];
  assert.match(select, /value="Max NPV"/); assert.match(select, /value="Max load served"/);
  assert.doesNotMatch(select, /Min LCOE|Min CO2/);
  assert.match(html, /Configure BAU/);
  project.settings.objective = 'Multi-objective'; project.settings.pareto_objectives = ['Max NPV', 'Min LCOE', 'Min CO2'];
  html = render(ObjectiveSelection, {project, onChange() {}});
  assert.match(html, /id="input-settings-pareto_objectives" tabindex="-1"/);
  assert.match(html, /3 selected/); assert.match(html, /type="checkbox" disabled=""/);
});

test('objective formulas distinguish PV and BESS LCOE, horizon service, operating emissions and incremental economic benefit', () => {
  let html = render(ObjectiveFormula, {name: 'Min LCOE'});
  assert.match(html, /production cost of PV/); assert.match(html, /Grid purchases, diesel, grants, distribution and sales are excluded/);assert.match(html,/curtailment/);
  html = render(ObjectiveFormula, {name: 'Min CO2'});
  assert.match(html, /kg CO₂\/litre/); assert.match(html, /undiscounted kg CO₂/);
  html = render(ObjectiveFormula, {name: 'Max load served'});
  assert.match(html, /full economic horizon/);
  html = render(ObjectiveFormula, {name: 'Max NPV'});
  assert.match(html, /NPV\(project\) − NPV\(BAU\)/); assert.match(html, /not solely cash savings/);
});

test('Pareto result keeps all three objectives visible with horizon units and keyboard accessible points', () => {
  const html = render(ParetoResults, resultProps(entry()));
  assert.match(html, /Complete frontier on the chosen grid/);
  assert.match(html, /20-year horizon/); assert.match(html, /kg CO2/);
  assert.match(html, /Horizontal axis/); assert.match(html, /Vertical axis/);
  assert.match(html, /role="button" tabindex="0"/);
  assert.match(html, /Preview design P2/); assert.match(html, /Currently displayed/);
  assert.match(html, /two-dimensional projection/);
  assert.match(html, /percentage points vs displayed solution/);
});

test('a manual design outside the frontier does not silently reselect the representative', () => {
  const e = entry();e.result.sizes = {...e.result.sizes, pv: 5};e.search.pareto.selected_id = null;
  const html = render(ParetoResults, resultProps(e));
  assert.match(html, /outside the saved frontier/);
  assert.doesNotMatch(html, /Preview · design|Currently displayed/);
  assert.match(html, /Preview design P1/);
});

test('served-energy chart axes remain between zero and one hundred, including constant objectives', () => {
  for (const percentages of [[0, 100], [100, 100], [0, 0]]) {
    const e = entry();e.search.pareto.points.forEach((point, index) => {point.values.served_pct = percentages[index];point.metrics.served_pct = percentages[index];});
    const html = render(ParetoResults, resultProps(e));
    const ticks = [...html.matchAll(/<text x="94"[^>]*>([\d.,-]+)<\/text>/g)].map(match => Number(match[1].replaceAll(',', '')));
    assert.equal(ticks.length, 5);
    assert(ticks.every(tick => tick >= 0 && tick <= 100), 'percentage ticks must remain in the physical range');
    assert.doesNotMatch(html, /translate\(NaN|translate\(Infinity/);
  }
});

test('infeasible or stale results cannot offer an applicable feasible frontier', () => {
  let e = entry();e.search.pareto.points = [];e.search.pareto.exact = true;e.search.pareto.status = 'No design meets service constraints.';
  let html = render(ParetoResults, resultProps(e));
  assert.match(html, /No feasible Pareto designs found/);assert.doesNotMatch(html, /<svg|Apply and simulate this design/);
  assert.match(html, /Complete search on the chosen grid/);assert.doesNotMatch(html, /Complete frontier on the chosen grid/);
  e = entry();e.result.sizes = {...e.result.sizes, pv: 5};
  html = render(ParetoResults, {...resultProps(e), stale: true});
  assert.match(html, /<button[^>]*disabled=""[^>]*>Apply and simulate this design<\/button>/);
  assert.match(html, /Recalculate before applying a point/);
});

test('Pareto ranking always identifies its actual horizon, including Quick and Standard previews',()=>{
 const e=entry();
 e.search.pareto.sizing_year=5;
 e.search.pareto.optimization_precision='Quick';
 const quick=render(ParetoResults,resultProps(e));
 assert.match(quick,/Quick ranking.*year 5 operating conditions repeated/);
 assert.doesNotMatch(quick,/Pareto design metrics for the full study horizon/);
 for(const mode of ['Standard','Detailed']){
   e.search.pareto.optimization_precision=mode;
   e.search.pareto.exact=mode==='Detailed';
   const html=render(ParetoResults,resultProps(e));
   assert.match(html,new RegExp(mode+' ranking.*Each point uses the project schedule'));
   assert.doesNotMatch(html,/operating conditions repeated/);
   if(mode==='Standard'){
    assert.match(html,/verified the shortlist and nearby designs/);
    assert.doesNotMatch(html,/Complete frontier on the chosen grid/);
   }
 }
});
