import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import React from 'react';
import * as jsxRuntime from 'react/jsx-runtime';
import {renderToStaticMarkup} from 'react-dom/server';

const module = {exports:{}};
const source = fs.readFileSync(new URL('../app/RunAudit.tsx',import.meta.url),'utf8');
const code = ts.transpileModule(source,{compilerOptions:{
  target:ts.ScriptTarget.ES2022, module:ts.ModuleKind.CommonJS, jsx:ts.JsxEmit.ReactJSX,
}}).outputText;
vm.runInNewContext(code,{module,exports:module.exports,require:name=>{
  if(name === 'react/jsx-runtime')return jsxRuntime;
  if(name.endsWith('.css'))return {};
  throw new Error(name);
}});
const render = (audit,stale=false,extra={})=>renderToStaticMarkup(React.createElement(module.exports.default,
  {entry:{result:{audit},...extra},stale}));
const example = ()=>({currency:'EUR',budget_mode:'Separate',status:'ok',
  steps:[{key:'battery',current:520,step:10,maximum:700,target:530,power_change:5,delta_gross:1900,
    remaining:1200,delta_limit:1900,shortfall:700,status:'over'}],
  sides:{project:{years:20,estimated:14,metrics:{
    bus:{year:1,error:2e-8,allowed:1e-6,unit:'kWh',failed:false},
    npv:{year:null,error:0,allowed:.005,unit:'EUR',failed:false},
  }}}});

test('budget explanations disclose remaining funds, extra PCS and the original budget',()=>{
  const text = render(example(),false,{budget_variant:'without'}).replace(/<[^>]+>/g,' ');
  assert.match(text,/original budget/);
  assert.match(text,/5 kW of total inverter capacity/);
  assert.match(text,/1,900 EUR/);
  assert.match(text,/1,200 EUR/);
  assert.match(text,/700 EUR more needed/);
  assert.match(text,/14 years use estimated annual totals/);
  assert.match(text,/2.00e-8 kWh/);
});

test('a stale, partial or legacy result cannot receive a successful status',()=>{
  for(const html of [render(undefined),render(example(),true),render(example(),false,{bau:{}}),
                     render({...example(),status:'incomplete'}),render({...example(),sides:{}})]){
    assert.doesNotMatch(html,/within tolerance|Cost of the next size/);
    assert.match(html,/Run the study again|Recalculate/);
  }
});

test('failed balances open the details and flag the affected year',()=>{
  const audit=example();
  audit.status='warning';
  Object.assign(audit.sides.project.metrics.bus,{year:4,error:3.25,failed:true});
  const html=render(audit);
  assert.match(html,/role="alert"/);
  assert.match(html,/<details open/);
  assert.match(html,/4<\/td><td>3.25 kWh/);
  assert.match(html,/Review/);
  assert.doesNotMatch(html,/Project balances are within tolerance/);
});
