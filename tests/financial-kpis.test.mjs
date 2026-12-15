import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import React from 'react';
import * as jsxRuntime from 'react/jsx-runtime';
import {renderToStaticMarkup} from 'react-dom/server';
import * as kpis from '../app/financial-kpis.ts';
import {freshProject,pages} from '../app/workflow.ts';

const seed=JSON.parse(fs.readFileSync('public/defaults.json','utf8'));
const src=fs.readFileSync('app/FinancialKpis.tsx','utf8');
const compiled=ts.transpileModule(src,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX}}).outputText;
const module={exports:{}};
vm.runInNewContext(compiled,{module,exports:module.exports,require:n=>{
  if(n==='react')return React;
  if(n==='react/jsx-runtime')return jsxRuntime;
  if(n==='./financial-kpis')return kpis;
  if(n.endsWith('.css'))return {};
  throw Error(n);
}});
const render=p=>renderToStaticMarkup(React.createElement(module.exports.FinancialKpis,{project:p,change:()=>{},open:()=>{},disabled:false}));
test('KPI selection is the last setup step and follows enabled features',()=>{
 const p=freshProject(seed);
 p.settings.study='Simulate';p.settings.use_bau=false;
 assert.deepEqual(pages(p,false).slice(-2),['Financial KPIs','Review']);
 const basic=render(p);
 assert.match(basic,/Gross CAPEX/);
 assert.doesNotMatch(basic,/Economic IRR|Financial NPV|Discounted payback|PV \+ BESS LCOE|OPEX savings/);
 p.settings.study='Optimize';p.settings.use_bau=true;p.configuration.components.pv=true;
 assert.deepEqual(pages(p,false).slice(-3),['GA','Financial KPIs','Review']);
 const full=render(p);
 assert.equal((full.match(/type="checkbox"/g)||[]).length,13);
 assert.match(full,/6 of 13 selected/);
 p.financial_kpis=[];
 assert.match(render(p),/0 of 13 selected/);
});
test('preferences safely skip unrecognized options, preserve explicit none, and distinguish zero from unavailable',()=>{
 assert.deepEqual(kpis.selectedKpis({}),kpis.essentials);
 assert.deepEqual(kpis.selectedKpis({financial_kpis:['opex','ebitda','ebitda','ebt']}),['opex','ebitda']);
 const e={inputs:{settings:{base_currency:'EUR'}},result:{financial:{years:[{year:1,revenue:0,opex:0},{year:2,opex:40}]}}};
 assert.deepEqual(kpis.kpiValues(e,'EUR',[]),[]);
 assert.deepEqual(kpis.kpiValues(e,'EUR',['ebitda','irr','lcoe'],1).map(r=>r.value),['0 EUR']);
 assert.equal(kpis.kpiValues(e,'EUR',['ebitda'],2)[0].value,'—');
});
test('one project can include scenarios with and without a BAU',()=>{
 const p=freshProject(seed);
 p.settings.use_bau=false;
 p.scenarios=[{enabled:true,changes:[{target:'settings.use_bau',value:true}]},{enabled:true,changes:[]}];
 assert.equal(kpis.applicableKpis(p,['npv']).length,1);
 p.scenarios[0].enabled=false;
 assert.equal(kpis.applicableKpis(p,['npv']).length,0);
});
