import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import React from 'react';
import * as jsxRuntime from 'react/jsx-runtime';
import {renderToStaticMarkup} from 'react-dom/server';
import * as operating from '../app/operating-assumptions.ts';
import {applyConfiguration,targetEnabled,hasProjectReserveComponents} from '../app/system-options.ts';
import {freshProject,issuesFor,relevantSetting,prepareInputs} from '../app/workflow.ts';

const read=name=>JSON.parse(fs.readFileSync(new URL('../public/'+name,import.meta.url),'utf8'));
const close=(actual,expected)=>assert(Math.abs(actual-expected)<1e-10,`${actual} != ${expected}`);
function reserveProject(){return {settings:{priority_mode:'Profile',step:1,rte:.81,startup_hours:1/12,load_margin:10,distribution_loss:.05,reserve_extra_power_kW:10,reserve_design_enforced:true,reserve:20},years:[{year:1,profile:'Base'}],profiles:[{profile:'Base',load_kW:100,priority_load_kW:80},{profile:'Unused',load_kW:1000,priority_load_kW:900}]};}

test('reserve preview uses only profiles selected by economic years and matches the bus peak formula',()=>{
  const p=reserveProject(),r=operating.criticalReserveRequirement(p);close(r.peak,80*1.1*1.05);close(r.power,80*1.1*1.05+10);close(r.reserve,r.power/12/.9);close(r.minutes,5);
  p.profiles[1].priority_load_kW=null;assert.deepEqual(operating.criticalReserveRequirement(p),r);
  p.years.push({year:2,profile:'Missing'});assert.equal(operating.criticalReserveRequirement(p),null);
});
test('reserve preview matches prepared inputs when distribution losses are disabled and re-enabled',()=>{
  const p=freshProject(read('defaults.json')),sample=reserveProject();
  Object.assign(p.configuration.components,{battery:true,diesel:true});
  Object.assign(p.settings,sample.settings,{distribution_loss:.04});
  p.profiles=sample.profiles;
  p.years=sample.years;
  for(const enabled of [false,true,false]){
    p.configuration.distribution=enabled;
    const prepared=applyConfiguration(p);
    const preview=operating.criticalReserveRequirement(p);
    assert.equal(prepared.settings.distribution_loss,enabled ? .04 : 0);
    assert.equal(p.settings.distribution_loss,.04);
    assert.deepEqual(preview,operating.criticalReserveRequirement(prepared));
    const busPeak=80*1.1*(enabled?1.04:1);
    close(preview.rawPeak,80);
    close(preview.peak,busPeak);
    close(preview.design,busPeak);
    close(preview.power,busPeak+10);
    close(preview.reserve,(busPeak+10)/12/.9);
  }
  p.settings.distribution_loss=null;
  assert.equal(operating.criticalReserveRequirement(p).peak,88);
  p.configuration.distribution=true;
  assert.equal(operating.criticalReserveRequirement(p),null);
});
test('cleared controls are excluded when reserve is off and still required when switched back on',()=>{
  const p=freshProject(read('defaults.json'));
  Object.assign(p.configuration.components,{battery:true,diesel:true});
  Object.assign(p.settings,{reserve:0,reserve_design_enforced:false,reserve_coverage_pct:null,reserve_extra_power_kW:null});
  const problems=()=>issuesFor(p,'Supply',read('schema.json'),{}).map(i=>i.path).filter(path=>path.startsWith('settings.reserve_'));
  assert.deepEqual(problems(),[]);
  const prepared=prepareInputs(p);
  assert.equal(prepared.settings.reserve_coverage_pct,100);
  assert.equal(prepared.settings.reserve_extra_power_kW,0);
  assert.equal(p.settings.reserve_coverage_pct,null);
  p.settings.reserve_design_enforced=true;
  assert.deepEqual(problems(),['settings.reserve_coverage_pct','settings.reserve_extra_power_kW']);
  assert.equal(prepareInputs(p).settings.reserve_coverage_pct,null);
});
test('zero delay requires neither stored reserve nor BESS power for the startup bridge',()=>{
  const p=reserveProject();p.settings.startup_hours=0;const r=operating.criticalReserveRequirement(p);assert(r.peak>0);assert.equal(r.power,0);assert.equal(r.reserve,0);
});
test('all-load reserve accepts energy-only rows but rejects invalid active input',()=>{
  const p=reserveProject();Object.assign(p.settings,{priority_mode:'All',step:.25,load_margin:0,distribution_loss:0,reserve_extra_power_kW:0});p.profiles[0]={profile:'Base',load_kW:'',load_kWh:6};
  assert.equal(operating.criticalReserveRequirement(p).peak,24);p.profiles[0].load_kW='invalid';assert.equal(operating.criticalReserveRequirement(p),null);
  delete p.profiles[0].load_kW;p.settings.startup_hours=-1;assert.equal(operating.criticalReserveRequirement(p),null);p.settings.startup_hours=1/12;p.settings.rte=1.1;assert.equal(operating.criticalReserveRequirement(p),null);
});
test('excluded equipment neutralizes only explicit optional controls and preserves raw and legacy inputs',()=>{
  const p=freshProject(read('defaults.json'));p.configuration.components.battery=false;p.configuration.components.diesel=false;
  Object.assign(p.settings,{initial_soc_mode:'Minimum plus reserve',annual_state_mode:'Repeat initial state',reserve_design_enforced:true,reserve_extra_power_kW:20,priority_mode:'None'});
  const prepared=applyConfiguration(p);for(const [key,value] of Object.entries(operating.operatingDefaults)){assert.equal(prepared.settings[key],value);assert.equal(targetEnabled(p,'settings.'+key),false);}
  assert.equal(p.settings.reserve_design_enforced,true);assert.equal(p.settings.initial_soc_mode,'Minimum plus reserve');assert(!issuesFor(p,'Supply',read('schema.json'),{}).some(issue=>issue.path==='settings.priority_mode'));
  const legacy=structuredClone(p);for(const key of Object.keys(operating.operatingDefaults))delete legacy.settings[key];const legacyPrepared=applyConfiguration(legacy);for(const key of Object.keys(operating.operatingDefaults))assert(!Object.hasOwn(legacyPrepared.settings,key));
  p.configuration.components.battery=true;assert(targetEnabled(p,'settings.initial_soc_mode'));assert(targetEnabled(p,'settings.annual_state_mode'));assert(!targetEnabled(p,'settings.reserve_design_enforced'));
  p.configuration.components.diesel=true;assert(targetEnabled(p,'settings.reserve_design_enforced'));assert(targetEnabled(p,'settings.reserve_extra_power_kW'));
});

function renderReserve(project){
  const source=fs.readFileSync(new URL('../app/ReserveRequirement.tsx',import.meta.url),'utf8');const compiled=ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX}}).outputText;const module={exports:{}};
  const require=name=>{if(name==='react/jsx-runtime')return jsxRuntime;if(name==='./operating-assumptions')return operating;if(name==='./system-options')return {hasProjectReserveComponents};if(name==='./InfoPopover')return {default:({children})=>React.createElement('aside',null,children)};if(name.endsWith('.css'))return {};throw new Error('Unexpected dependency '+name);};
  vm.runInNewContext(compiled,{module,exports:module.exports,require});return renderToStaticMarkup(React.createElement(module.exports.default,{project}));
}
test('an unset selected reserve is shown as missing instead of as zero',()=>{
  const p=reserveProject();p.settings.reserve=null;const html=renderReserve(p);assert.match(html,/Selected reserve: <b>Not set kWh<\/b>/);assert.doesNotMatch(html,/Selected reserve: <b>0 kWh<\/b>/);
});
test('selected zero-size equipment keeps the reserve control editable, but deselection hides the preview',()=>{
  const p=freshProject(read('defaults.json'));Object.assign(p.settings,reserveProject().settings);p.settings.use_bau=false;p.profiles=reserveProject().profiles;p.years=reserveProject().years;
  p.configuration.components.battery=true;p.configuration.components.diesel=true;p.components.battery.fixed=0;p.components.battery.optimize=false;p.components.diesel.fixed=0;p.components.diesel.optimize=false;
  assert(relevantSetting(p,'reserve_design_enforced'));assert(relevantSetting(p,'reserve_extra_power_kW'));assert.match(renderReserve(p),/Critical-load reserve requirement/);
  p.configuration.components.battery=false;assert(!relevantSetting(p,'reserve_design_enforced'));assert.equal(renderReserve(p),'');
});

test('equipment only in BAU retains operating inputs without imposing candidate reserve design',()=>{
  for(const excluded of [['battery'],['diesel'],['battery','diesel']]){
    const p=freshProject(read('defaults.json'));
    Object.assign(p.settings,{use_bau:true,priority_mode:'None',startup_load_scope:'All load',battery_running_scope:'All load',startup_hours:.25,reserve:3,reserve_design_enforced:true,reserve_extra_power_kW:5,initial_soc_mode:'Fixed percentage',initial_soc:50,annual_state_mode:'Repeat initial state'});
    p.configuration.components.battery=true;p.configuration.components.diesel=true;
    p.configuration.bau_components.battery=true;p.configuration.bau_components.diesel=true;
    for(const key of excluded)p.configuration.components[key]=false;
    for(const scope of ['components','bau_components'])for(const [key,fixed] of Object.entries({battery:20,power:10,diesel:20}))p[scope][key].fixed=fixed;
    const original=structuredClone(p),prepared=prepareInputs(p);
    assert(!hasProjectReserveComponents(p));
    assert(!targetEnabled(p,'settings.reserve_design_enforced'));assert(!targetEnabled(p,'settings.reserve_extra_power_kW'));
    assert(!relevantSetting(p,'reserve_design_enforced'));assert(!relevantSetting(p,'reserve_extra_power_kW'));
    assert(relevantSetting(p,'startup_hours'));assert(relevantSetting(p,'reserve'));
    assert(!issuesFor(p,'Supply',read('schema.json'),{}).some(issue=>issue.path==='settings.priority_mode'));
    assert.equal(prepared.settings.reserve_design_enforced,false);assert.equal(prepared.settings.reserve_extra_power_kW,0);
    for(const key of ['reserve','startup_hours','initial_soc_mode','initial_soc','annual_state_mode'])assert.equal(prepared.settings[key],p.settings[key]);
    assert.deepEqual(p,original);
    p.configuration.components.battery=true;p.configuration.components.diesel=true;
    p.components.battery.fixed=0;p.components.power.fixed=0;p.components.diesel.fixed=0;
    assert(hasProjectReserveComponents(p));assert(targetEnabled(p,'settings.reserve_design_enforced'));
    const restored=prepareInputs(p);assert.equal(restored.settings.reserve_design_enforced,true);assert.equal(restored.settings.reserve_extra_power_kW,5);assert.equal(restored.settings.reserve,3);
    assert(issuesFor(p,'Supply',read('schema.json'),{}).some(issue=>issue.path==='settings.priority_mode'));
  }
});

test('BAU capacity still validates the normal reserve when candidate reserve design is inactive',()=>{
  const p=freshProject(read('defaults.json'));
  Object.assign(p.settings,{use_bau:true,reserve:5,dod:.9,initial_soc_mode:'Fixed percentage',initial_soc:50});
  p.configuration.bau_components.battery=true;p.configuration.bau_components.diesel=true;
  p.bau_components.battery.fixed=1;
  assert(issuesFor(p,'Supply',read('schema.json'),{}).some(issue=>issue.path==='settings.reserve'&&issue.message.startsWith('Baseline')));
});
