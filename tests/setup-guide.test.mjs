import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import React from 'react';
import * as jsxRuntime from 'react/jsx-runtime';
import {renderToStaticMarkup} from 'react-dom/server';
import * as pathways from '../app/simulation-pathways.ts';
import * as sizing from '../app/sizing-search.ts';
import * as investment from '../app/investment.ts';
import {freshProject,pages} from '../app/workflow.ts';

const read=file=>readFileSync(new URL('../'+file,import.meta.url),'utf8');
const seed=JSON.parse(read('public/defaults.json'));
function load(file){
  const source=read('app/'+file+'.tsx');
  const compiled=ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX}}).outputText;
  const module={exports:{}};
  const imports={'react/jsx-runtime':jsxRuntime,'react':{...React,useRef:()=>({current:null}),useEffect:()=>{}},
    './simulation-pathways':pathways,'./sizing-search':sizing,'./investment':investment,
    './InfoPopover':{default:({children})=>React.createElement('aside',null,children)},
    'lucide-react':Object.fromEntries(['ChartNoAxesCombined','Calculator','ClipboardList','SunMedium'].map(name=>[name,()=>null])),
    './project-guide.css':{}};
  vm.runInNewContext(compiled,{module,exports:module.exports,require:name=>imports[name]});
  return module.exports.default;
}
const buttons=el=>!React.isValidElement(el)?[]:el.type==='button'?[el]:React.Children.toArray(el.props.children).flatMap(buttons);
test('the guide has two exits to setup and an independent route home',()=>{
  let home=0,proceed=0;
  const render=load('ProjectGuide');
  const guide=render({busy:false,onHome:()=>home++,onContinue:()=>proceed++,notice:'',error:''});
  const html=renderToStaticMarkup(guide);
  for(const name of ['Skip guide','Simulate or optimize','Preliminary costs','Detailed BoQ','procurement workbook','Continue to project setup'])assert(html.includes(name));
  const controls=buttons(guide);
  assert.equal(controls.length,3);
  for(const button of controls)button.props.onClick();
  assert.equal(home,1);
  assert.equal(proceed,2);
  assert(buttons(render({busy:true})).every(x=>x.props.disabled));
});

test('both investment choices keep user rates and leave the separate procurement workbook alone',()=>{
  const render=load('InvestmentMode');
  let project=freshProject(seed);
  project.configuration.components.pv=true;
  project.components.pv.fixed=10;
  project.settings.capex_pv=1200;
  project.boq_rates['21']=510;
  project.boq_requested=false;
  project.settings.inputs_reviewed=true;
  const select=i=>buttons(render({project,change:next=>{project=next;}}))[i].props.onClick();
  select(1);
  assert.equal(project.settings.inputs_reviewed,false);
  assert(pages(project).includes('BoQ rates'));
  assert(!pages(project).includes('Investment costs'));
  assert.equal(investment.boqWorkbookEnabled(project),false);
  project.boq_requested=true;
  select(0);
  assert(pages(project).includes('Investment costs'));
  assert(!pages(project).includes('BoQ rates'));
  assert.equal(investment.boqWorkbookEnabled(project),true);
  assert.equal(project.settings.capex_pv,1200);
  assert.equal(project.boq_rates['21'],510);
});

test('a low simulation cap warns about an incomplete initial generation and shows the right sizing year',()=>{
  const Guide=load('SearchGuide'),project=freshProject(seed);
  Object.assign(project.settings,{study:'Optimize',population:300,ga_max_evaluations:250,search_method:'Genetic algorithm'});
  const render=()=>renderToStaticMarkup(React.createElement(Guide,{project,change(){}}));
  assert.match(render(),/may stop before the first generation/);
  assert.match(render(),/dispatch for year 1 only/);
  project.settings.growth_enabled=true;
  project.settings.ga_max_evaluations=1000;
  assert.match(render(),/dispatch for year 5 only/);
  assert.doesNotMatch(render(),/may stop before the first generation/);
  project.settings.search_method='Complete search';
  project.settings.ga_max_evaluations=50;
  assert.doesNotMatch(render(),/may stop before the first generation/);
});
