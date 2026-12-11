import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import React from 'react';
import * as jsxRuntime from 'react/jsx-runtime';
import {renderToStaticMarkup} from 'react-dom/server';
import * as operating from '../app/operating-assumptions.ts';
import {hasProjectReserveComponents} from '../app/system-options.ts';
import {fieldId} from '../app/workflow.ts';

const source = fs.readFileSync(new URL('../app/ReserveSetup.tsx', import.meta.url), 'utf8');
const compiled = ts.transpileModule(source, {compilerOptions: {target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX}}).outputText;
const module = {exports: {}};
const require = name => {
  if (name === 'react/jsx-runtime') return jsxRuntime;
  if (name === './operating-assumptions') return operating;
  if (name === './system-options') return {hasProjectReserveComponents};
  if (name === './workflow') return {fieldId};
  if (name === './InfoPopover') return {default: ({children}) => React.createElement('span', null, children)};
  if (name.endsWith('.css')) return {};
  throw new Error('Unexpected dependency ' + name);
};
vm.runInNewContext(compiled, {module, exports: module.exports, require});
const ReserveSetup = module.exports.default;
const clean = value => JSON.parse(JSON.stringify(value));
const html = (project, extra = {}) => renderToStaticMarkup(React.createElement(ReserveSetup, {project, onChange() {}, onCriticalLoads() {}, ...extra}));
function elements(node) {
  if (!node || typeof node !== 'object') return [];
  if (Array.isArray(node)) return node.flatMap(elements);
  return [node, ...elements(node.props?.children)];
}
function project() {
  return {
    settings: {system: 'Grid-connected', use_bau: false, priority_mode: 'Profile', step: 1, rte: .9025, startup_hours: 10 / 60, load_margin: 0, distribution_loss: 0, reserve_extra_power_kW: 0, reserve_design_enforced: true, reserve: 42},
    configuration: {components: {battery: true, diesel: true}, bau_components: {battery: false, diesel: false}},
    components: {battery: {fixed: 500, optimize: false}, diesel: {fixed: 560, optimize: false}},
    years: [{year: 1, profile: 'Base'}],
    profiles: [{profile: 'Base', load_kW: 297.108, priority_load_kW: 237.6864}]
  };
}

test('Excel example separates entered 42 kWh from the 10-minute calculated minimum without a guarantee checkbox', () => {
  const p = project(), before = structuredClone(p), rendered = html(p);
  assert.match(rendered, /Minimum required reserve[\s\S]*41\.699368/);
  assert.match(rendered, /Minimum BESS output power[\s\S]*237\.6864/);
  assert.match(rendered, /Sufficient energy for the calculated startup requirement/);
  assert.match(rendered, /Selected reserve: 42 kWh/);
  assert.match(rendered, /This is an energy sizing comparison/);
  assert.doesNotMatch(rendered, /type="checkbox"|Guarantee reserve at peak critical load/);
  assert.deepEqual(p, before);
});

test('profile and bus peaks stay separate from the design percentile and hidden distribution losses', () => {
  const p = project();
  p.profiles = [20, 100].map(priority_load_kW => ({profile: 'Base', load_kW: 120, priority_load_kW}));
  Object.assign(p.settings, {reserve_coverage_pct: 50, load_margin: 10, distribution_loss: .04});
  p.configuration.distribution = false;
  const off = html(p);
  assert.match(off, /Profile peak<\/dt><dd>100 kW/);
  assert.match(off, /Load margin<\/dt><dd>10%/);
  assert.match(off, /Distribution losses<\/dt><dd>Off \(0%\)/);
  assert.match(off, /Peak at the system bus<\/dt><dd>110 kW/);
  assert.match(off, /Minimum BESS output power<\/dt><dd>66 /);
  p.configuration.distribution = true;
  const on = html(p);
  assert.match(on, /Profile peak<\/dt><dd>100 kW/);
  assert.match(on, /Distribution losses<\/dt><dd>4%/);
  assert.match(on, /Peak at the system bus<\/dt><dd>114\.4 kW/);
  assert.match(on, /Minimum BESS output power<\/dt><dd>68\.64 /);
});

test('minutes edit and clearing inputs produce one-field atomic patches using original focus IDs', () => {
  const p = project(), patches = [];
  const nodes = elements(ReserveSetup({project: p, onChange: patch => patches.push(clean(patch)), onCriticalLoads() {}}));
  const delay = nodes.find(node => node.type === 'input' && node.props.id === fieldId('settings.startup_hours'));
  assert.equal(delay.props.value, 10);
  delay.props.onChange({target: {value: '5'}});
  assert.deepEqual(patches[0], {startup_hours: 1 / 12});
  delay.props.onChange({target: {value: ''}});
  assert.deepEqual(patches[1], {startup_hours: null});
  const reserve = nodes.find(node => node.type === 'input' && node.props.id === fieldId('settings.reserve'));
  assert.equal(reserve.props.value, 42);
  reserve.props.onChange({target: {value: '50'}});
  assert.deepEqual(patches[2], {reserve: 50});
  assert(nodes.some(node => node.type === 'input' && node.props.id === fieldId('settings.reserve_extra_power_kW')));
  assert.equal(p.settings.reserve, 42);
  assert.equal(p.settings.startup_hours, 10 / 60);
});

test('legacy false and absent flags remain unchanged until the explicit Excel-check action', () => {
  for (const absent of [false, true]) {
    const p = project(), patches = [];
    if (absent) delete p.settings.reserve_design_enforced;
    else p.settings.reserve_design_enforced = false;
    const rendered = html(p);
    assert.match(rendered, /keeps its previous reserve rule/);
    assert.match(rendered, /requirement below is advisory/);
    assert.doesNotMatch(rendered, /Excel reserve checks are active/);
    const nodes = elements(ReserveSetup({project: p, onChange: patch => patches.push(clean(patch)), onCriticalLoads() {}}));
    nodes.find(node => node.type === 'button' && node.props.children === 'Apply Excel reserve checks').props.onClick();
    assert.deepEqual(patches, [{reserve_design_enforced: true}]);
    assert.equal(p.settings.reserve_design_enforced, absent ? undefined : false);
    assert.equal(p.settings.reserve, 42);
  }
});

test('insufficient and missing reserve are distinct from a positive sizing result', () => {
  const p = project();
  p.settings.reserve = 30;
  assert.match(html(p), /Increase the reserve by 11\.699368 kWh/);
  assert.match(html(p), /entered value is kept unchanged/);
  assert.doesNotMatch(html(p), /Sufficient energy for/);
  p.settings.reserve = null;
  assert.match(html(p), /Enter the reserve to maintain to check its energy adequacy/);
  assert.doesNotMatch(html(p), /Selected reserve: 0 kWh|Sufficient energy for/);
});

test('undefined critical demand prompts for the critical-load setup instead of assuming zero', () => {
  const p = project();
  p.settings.priority_mode = 'None';
  let visits = 0;
  const nodes = elements(ReserveSetup({project: p, onChange() {}, onCriticalLoads: () => {visits++;}}));
  nodes.find(node => node.type === 'button' && node.props.children === 'Define critical loads').props.onClick();
  assert.equal(visits, 1);
  assert.match(html(p), /Define critical loads to calculate/);
  assert.doesNotMatch(html(p), /Sufficient energy for|Minimum required reserve<\/dt>/);
  p.settings.priority_mode = 'Profile';
  p.profiles[0].priority_load_kW = null;
  assert.match(html(p), /Missing critical demand is not assumed to be zero/);
  assert.doesNotMatch(html(p), /Sufficient energy for/);
});

test('explicit zero critical load and zero delay remain valid, while negative data do not show adequacy', () => {
  const p = project();
  p.profiles[0].priority_load_kW = 0;
  p.settings.reserve = 0;
  assert.match(html(p), /Sufficient energy for/);
  p.profiles[0].priority_load_kW = -1;
  assert.doesNotMatch(html(p), /Sufficient energy for/);
  p.profiles[0].priority_load_kW = 237.6864;
  p.settings.startup_hours = 0;
  assert.match(html(p), /Minimum required reserve<\/dt><dd>0 /);
  assert.match(html(p), /Minimum BESS output power<\/dt><dd>0 /);
});

test('selected zero-size equipment keeps the block; exclusions hide it; busy blocks edits but permits reading', () => {
  const p = project();
  p.components.battery.fixed = 0;
  p.components.diesel.fixed = 0;
  assert.match(html(p), /Battery reserve during diesel startup/);
  p.settings.reserve_design_enforced = false;
  const nodes = elements(ReserveSetup({project: p, onChange() {}, onCriticalLoads() {}, busy: true}));
  assert(nodes.filter(node => node.type === 'input').every(node => node.props.disabled));
  assert.equal(nodes.find(node => node.type === 'button' && node.props.children === 'Apply Excel reserve checks').props.disabled, true);
  assert(!nodes.find(node => node.type === 'button' && node.props.children === 'Review critical loads').props.disabled);
  p.configuration.components.battery = false;
  assert.equal(html(p), '');
  p.configuration.components.battery = true;
  p.configuration.components.diesel = false;
  assert.equal(html(p), '');
  p.settings.use_bau = true;
  p.configuration.bau_components.battery = true;
  p.configuration.bau_components.diesel = true;
  assert.equal(html(p), '', 'BAU equipment must not activate candidate reserve design');
  p.configuration.components.diesel = true;
  assert.match(html(p), /Battery reserve during diesel startup/);
});
