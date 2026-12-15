import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import React from 'react';
import * as jsxRuntime from 'react/jsx-runtime';
import {renderToStaticMarkup} from 'react-dom/server';
import * as simulation from '../app/simulation-pathways.ts';
import {allIssues,issuesFor} from '../app/workflow.ts';

const read=name=>JSON.parse(fs.readFileSync(new URL('../public/'+name,import.meta.url),'utf8'));
const spec=read('schema.json');
const project=()=>read('defaults.json');
const referenceIssues=p=>allIssues(p,spec,{}).filter(issue=>issue.label.includes('BAU reference'));

function loadComponent(file){
 const source=fs.readFileSync(new URL('../app/'+file,import.meta.url),'utf8');
 const compiled=ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX}}).outputText;
 const module={exports:{}};
 const require=name=>{
  if(name==='./simulation-pathways')return simulation;
  if(name==='react')return {...React,useEffect:()=>{},useState:()=>[0,()=>{}]};
  if(name==='react/jsx-runtime')return jsxRuntime;
  if(name==='./InfoPopover')return {default:({children})=>React.createElement('aside',null,children)};
  throw new Error('Unexpected component dependency '+name);
 };
 vm.runInNewContext(compiled,{module,exports:module.exports,require});
 return module.exports;
}

test('Max NPV needs an explicit BAU reference; simulation and the service objective remain available',()=>{
 const p=project();p.settings.study='Optimize';p.settings.use_bau=false;
 const issue=issuesFor(p,'Project',spec,{}).find(issue=>issue.path==='settings.use_bau');
 assert.match(issue.message,/Enable BAU comparison and configure the reference system/);
 assert.equal(referenceIssues(p).length,1);
 assert.equal(p.settings.use_bau,false);
 p.settings.study='Simulate';assert.equal(referenceIssues(p).length,0);
 p.settings.study='Optimize';p.settings.objective='Max load served';assert.equal(referenceIssues(p).length,0);
});

test('the run gate checks each scenario after its BAU override',()=>{
 const p=project();p.settings.study='Optimize';p.settings.use_bau=true;
 p.scenarios[0].changes=[{target:'settings.use_bau',value:false}];
 let issues=referenceIssues(p);assert.equal(issues.length,1);
 assert.equal(issues[0].scenarioIndex,0);
 assert.equal(issues[0].path,'scenarios.0.changes.0.value');
 assert.equal(issues[0].sourcePath,'settings.use_bau');
 p.settings.use_bau=false;p.scenarios[0].changes[0].value=true;
 assert.equal(referenceIssues(p).length,0,'an explicit case reference must not be blocked by the shared toggle');
 assert(!issuesFor(p,'Project',spec,{}).some(issue=>issue.label==='BAU reference'),'step navigation must also respect the explicit case reference');
 p.scenarios.push({...p.scenarios[0],name:'No reference',changes:[{target:'settings.use_bau',value:false}]});
 assert.equal(referenceIssues(p).length,1,'one valid case cannot conceal another case without a reference');
 p.scenarios[1].enabled=false;assert.equal(referenceIssues(p).length,0);
});

test('objective help explains incremental cash flows, cumulative discounting and noncash service value',()=>{
 const {ObjectiveHelp}=loadComponent('help-content.tsx');const p=project();
 let text=renderToStaticMarkup(React.createElement(ObjectiveHelp,{project:p}));
 assert.match(text,/net CAPEX of project − net CAPEX of BAU/);
 assert.match(text,/CF of projectₜ − CF of BAUₜ/);
 assert.match(text,/r₁/);assert.match(text,/rₜ/);
 assert.match(text,/same load, economic years, prices and blackout calendar/);
 assert.match(text,/not solely cash savings/);
 assert.match(text,/not an extra cost added to NPV/);
 assert.match(text,/Enable BAU comparison and configure the reference system/);
 p.settings.use_bau=true;text=renderToStaticMarkup(React.createElement(ObjectiveHelp,{project:p}));
 assert.match(text,/BAU comparison is enabled/);
});

test('live progress keeps absolute NPV out of the main result and explains it inside details',()=>{
 const Progress=loadComponent('CalculationProgress.tsx').default;
 const progress={kind:'candidate_result',evaluations:2,message:'Design 2 evaluated: NPV -12,345.00 USD',npv_basis:'Absolute',currency:'USD',best:{npv:-12345,unserved:10,feasible:true}};
 const render=()=>renderToStaticMarkup(React.createElement(Progress,{busy:true,progress,logs:[],onCancel:()=>{}}));
 let html=render();const [main,details]=html.split('<details');
 assert.doesNotMatch(main,/12,345|NPV/);
 assert.match(main,/Unserved energy/);
 assert.match(details,/Project cash-flow NPV \(no BAU comparison\)/);
 assert.match(details,/-12,345/);
 progress.npv_basis='Versus BAU';progress.best.npv=150;
 html=render();assert.match(html.split('<details')[0],/NPV versus BAU/);
 assert.match(html.split('<details')[0],/150/);
});
