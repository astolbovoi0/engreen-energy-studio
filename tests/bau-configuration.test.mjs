import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import React from 'react';
import * as jsxRuntime from 'react/jsx-runtime';
import {renderToStaticMarkup} from 'react-dom/server';
import * as system from '../app/system-options.ts';
import * as bau from '../app/bau-configuration.ts';
import * as assets from '../app/existing-assets.ts';
import {fieldId,freshProject,prepareInputs,issuesFor} from '../app/workflow.ts';
const clean=v=>JSON.parse(JSON.stringify(v));
function component(file){
 const source=fs.readFileSync(new URL('../app/'+file,import.meta.url),'utf8');
 const compiled=ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX}}).outputText,module={exports:{}};
 const require=name=>{
  if(name==='react/jsx-runtime')return jsxRuntime;
  if(name==='./system-options')return system;
  if(name==='./bau-configuration')return bau;
  if(name==='./existing-assets')return assets;
  if(name==='./workflow')return {fieldId};
  if(name==='./currency-inputs')return {inputCurrency:()=> 'EUR'};
  if(name==='./InfoPopover')return {default:({children})=>React.createElement('span',null,children),HelpNote:({children})=>React.createElement('aside',null,children)};
  throw new Error('Unexpected dependency '+name);
 };vm.runInNewContext(compiled,{module,exports:module.exports,require,structuredClone});return module.exports.default;
}
const Editor=component('BauConfiguration.tsx'),Reference=component('ExistingAssets.tsx');
function elements(node){return !node||typeof node!=='object'?[]:Array.isArray(node)?node.flatMap(elements):[node,...elements(node.props?.children)];}
function project(){const p=freshProject(JSON.parse(fs.readFileSync(new URL('../public/defaults.json',import.meta.url))));p.settings.use_bau=true;p.settings.power_mode='C-rate';p.settings.c_rate=.5;p.settings.retain_bau_sizes=false;p.configuration.bau_components={pv:true,battery:true,diesel:true};p.bau_components.battery.fixed=40;p.bau_components.power.fixed=7;return p;}
test('reference table exposes the BAU editor even with reference retention off',()=>{
 const p=project();let visits=0;const node=Reference({project:p,change(){},sizes:true,onEditBau(){visits++;}});
 const button=elements(node).find(n=>n.type==='button'&&n.props.children==='Edit BAU configuration');assert(button);button.props.onClick();assert.equal(visits,1);
 const html=renderToStaticMarkup(node);assert.match(html,/Reference capacity/);assert.match(html,/Not set/);assert.match(html,/Reference only; retention is off/);
});
test('BAU fixed edits and component selection preserve the project and its power settings',()=>{
 const p=project(),saved=structuredClone(p),changes=[];
 let nodes=elements(Editor({project:p,change:n=>changes.push(clean(n)),onProject(){}}));
 nodes.find(n=>n.type==='input'&&n.props.id===fieldId('bau_components.battery.fixed')).props.onChange({target:{value:'80'}});
 assert.equal(changes[0].bau_components.battery.fixed,80);assert.deepEqual(changes[0].components,saved.components);assert.deepEqual(changes[0].settings,saved.settings);
 nodes.find(n=>n.type==='input'&&n.props['aria-label']==='BAU: Solar PV').props.onChange({target:{checked:false}});
 assert.equal(changes[1].configuration.bau_components.pv,false);assert.deepEqual(changes[1].configuration.components,saved.configuration.components);assert.deepEqual(p,saved);
 const selector=nodes.find(n=>n.type==='select');selector.props.onChange({target:{value:'Independent'}});
 const independent=changes.at(-1);nodes=elements(Editor({project:independent,change:n=>changes.push(clean(n)),onProject(){}}));
 const pcs=nodes.find(n=>n.type==='input'&&n.props.id===fieldId('bau_components.power.fixed'));assert(pcs);pcs.props.onChange({target:{value:'9'}});
 assert.equal(changes.at(-1).bau_components.power.fixed,9);assert.equal(changes.at(-1).settings.power_mode,'C-rate');assert.equal(changes.at(-1).settings.c_rate,.5);
 const prepared=prepareInputs(changes.at(-1));assert.equal(prepared.bau_components.power.fixed,9);
});
test('BAU blank, zero, busy and own C-rate inputs remain explicit',()=>{
 const p=project();p.settings.bau_power_mode='Independent';p.bau_components.power.fixed=null;
 const html=renderToStaticMarkup(React.createElement(Editor,{project:p,change(){},onProject(){}}));assert.match(html,/Blank is not zero/);assert.doesNotMatch(html,/aria-label=".*optimize/);
 const nodes=elements(Editor({project:p,change(){},onProject(){},busy:true}));assert(nodes.filter(n=>['input','select','button'].includes(n.type)).every(n=>n.props.disabled));
 p.settings.bau_power_mode='C-rate';p.settings.bau_c_rate=0;
 assert(issuesFor(p,'BAU',{groups:{}},{}).some(i=>i.path==='settings.bau_c_rate'));
});

test('completed BAU renders a compact summary with editable settings collapsed',()=>{
 const p=project();
 p.configuration.bau_components.battery=false;
 p.bau_components.pv.fixed=65;p.bau_components.diesel.fixed=560;p.bau_components.grid.fixed=1000;
 p.bau_initial_capex=0;
 const html=renderToStaticMarkup(React.createElement(Editor,{project:p,change(){},onProject(){}},React.createElement('span',null,'Future baseline investment')));
 assert.match(html,/BAU already configured/);
 assert.match(html,/65 kWp/);assert.match(html,/560 kW/);assert.match(html,/1,000 kW/);
 assert.match(html,/<details>/);assert.match(html,/<summary>Edit BAU details<\/summary>/);
 assert.match(html,/Future baseline investment/);
});
