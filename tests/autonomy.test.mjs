import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import React from 'react';
import * as jsx from 'react/jsx-runtime';
import {renderToStaticMarkup} from 'react-dom/server';
import * as system from '../app/system-options.ts';
import * as workflow from '../app/workflow.ts';

const source=readFileSync(new URL('../app/Autonomy.tsx',import.meta.url),'utf8');
const code=ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX}}).outputText;
const components={};
vm.runInNewContext(code,{exports:components,require:id=>({'react/jsx-runtime':jsx,'./system-options':system,'./workflow':workflow})[id]});
const seed=JSON.parse(readFileSync(new URL('../public/defaults.json',import.meta.url),'utf8'));

test('autonomy is off-grid only and independent of Level of Service',()=>{
  const p=workflow.freshProject(seed);
  const render=()=>renderToStaticMarkup(React.createElement(components.AutonomySetup,{project:p,busy:false,change(){}}));
  p.settings.system='Off-grid';
  p.settings.service_enabled=true;
  p.settings.step=1;
  p.configuration.components.diesel=true;
  assert.doesNotMatch(render(),/tank capacity/);
  p.autonomy={enabled:true,year:1,scope:'Total',minimum:24,day:'Typical',start:0,duration:72,tank:500,fill:100};
  assert.match(render(),/tank capacity/);
  assert.equal(workflow.prepareInputs(p).autonomy.tank,500);
  assert.equal(workflow.prepareInputs(p).settings.service_enabled,true);
  p.configuration.components.diesel=false;
  assert.doesNotMatch(render(),/tank capacity/);
  assert.equal(workflow.prepareInputs(p).autonomy.tank,undefined);
  p.settings.system='Grid connected';
  assert.equal(render(),'');
  assert.equal(workflow.prepareInputs(p).autonomy,undefined);
  assert.equal(workflow.prepareInputs(p).settings.service_enabled,true);
});
