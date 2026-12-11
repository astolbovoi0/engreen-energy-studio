import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import React from 'react';
import * as jsxRuntime from 'react/jsx-runtime';
import {renderToStaticMarkup} from 'react-dom/server';
import * as options from '../app/system-options.ts';
import * as existing from '../app/existing-assets.ts';

const source=fs.readFileSync(new URL('../app/SystemOverview.tsx',import.meta.url),'utf8');
const compiled=ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX}}).outputText;
const module={exports:{}};
const require=name=>{
  if(name==='react/jsx-runtime')return jsxRuntime;
  if(name==='./system-options')return options;
  if(name==='./existing-assets')return existing;
  if(name.endsWith('.css'))return {};
  throw new Error('Unexpected dependency '+name);
};
vm.runInNewContext(compiled,{module,exports:module.exports,require});
const SystemOverview=module.exports.default;
const html=p=>renderToStaticMarkup(React.createElement(SystemOverview,{project:p,onOpen(){}}));
function nodes(node){if(!node||typeof node!=='object')return [];if(Array.isArray(node))return node.flatMap(nodes);return [node,...nodes(node.props?.children)];}
function project(){
  const p=JSON.parse(fs.readFileSync(new URL('../public/defaults.json',import.meta.url),'utf8'));
  p.configuration=options.newConfiguration();
  p.configuration.components={pv:true,battery:true,diesel:true};
  p.settings.study='Simulate';p.settings.system='Grid connected';p.settings.use_bau=true;p.settings.retain_bau_sizes=true;p.settings.power_mode='C-rate';p.settings.c_rate=.5;
  p.configuration.bau_components={pv:true,battery:true,diesel:true};
  Object.assign(p.components.pv,{fixed:270,min:0,max:500,optimize:true});
  Object.assign(p.components.battery,{fixed:500,min:100,max:900,optimize:true});
  p.components.diesel.fixed=560;p.components.grid.fixed=250;
  p.bau_components.pv.fixed=65;p.bau_components.battery.fixed=100;p.bau_components.diesel.fixed=560;
  p.profiles=[{profile:'Base',load_kW:150},{profile:'Base',load_kW:160}];
  return p;
}

test('simulation shows entered final sizes despite optimize flags and does not add retained equipment twice',()=>{
  const p=project(),before=structuredClone(p),rendered=html(p);
  assert.match(rendered,/270 kWp/);assert.doesNotMatch(rendered,/335 kWp|To optimize/);
  assert.match(rendered,/Final total, including 65 kWp retained/);
  assert.match(rendered,/PCS · 250 kW · 0.5C/);
  assert.match(rendered,/1 load profile</);
  assert.deepEqual(p,before);
});

test('optimization ranges are new additions when retaining BAU while C-rate power uses total battery capacity',()=>{
  const p=project();p.settings.study='Optimize';
  const rendered=html(p);
  assert.match(rendered,/0–500 kWp/);assert.match(rendered,/65 kWp retained; range is new capacity/);
  assert.match(rendered,/100–900 kWh/);assert.match(rendered,/PCS · 100–500 kW total · 0.5C/);
  assert.match(rendered,/560 kW/);assert.match(rendered,/Final total, including 560 kW retained/);
});

test('excluded project components and off-grid connections are omitted, including components used only by the BAU',()=>{
  const p=project();p.configuration.components.pv=false;p.settings.system='Off-grid';p.components.diesel.fixed=0;
  const rendered=html(p);
  assert.doesNotMatch(rendered,/data-component="pv"|data-component="grid"/);
  assert.match(rendered,/data-component="battery"/);assert.match(rendered,/data-component="diesel"/);
  assert.match(rendered,/0 kW/);
});

test('missing inputs stay undefined and stale PCS search limits never create an independent axis',()=>{
  const p=project();p.components.pv.fixed=null;p.profiles=[];p.settings.power_mode='Independent';p.settings.study='Optimize';p.components.pv.min=700;p.components.pv.max=500;
  p.components.battery.optimize=false;
  Object.assign(p.components.power,{min:50,max:300,optimize:true});
  const rendered=html(p);
  assert.match(rendered,/To define/);assert.doesNotMatch(rendered,/700–500|0 load profiles/);
  assert.match(rendered,/PCS · 250 kW · 0.5C/);
  assert.doesNotMatch(rendered,/50–300 kW/);
  p.settings.c_rate=null;assert.match(html(p),/Set a positive C-rate/);
});

test('component, demand and operating actions navigate to their matching existing inputs',()=>{
  const p=project(),visits=[];
  const tree=nodes(SystemOverview({project:p,onOpen:(...args)=>visits.push(args)}));
  tree.find(node=>node.props?.['data-component']==='pv').props.onClick();
  tree.find(node=>node.props?.['aria-label']==='Review load profiles').props.onClick();
  tree.find(node=>node.type==='button'&&node.props.children==='Review operating rules').props.onClick();
  assert.deepEqual(visits,[['Components','components.pv.fixed'],['Load profiles'],['Supply']]);
});
