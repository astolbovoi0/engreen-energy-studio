import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import React from 'react';
import * as jsxRuntime from 'react/jsx-runtime';
import {renderToStaticMarkup} from 'react-dom/server';
import * as pathways from '../app/simulation-pathways.ts';
import * as estimates from '../app/run-estimate.ts';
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
    './simulation-pathways':pathways,'./sizing-search':sizing,'./run-estimate':estimates,'./investment':investment,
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

test('switching among three modes retains quoted prices and independent drafts',()=>{
  const render=load('InvestmentMode');
  let project=freshProject(seed);
  project.configuration.components.pv=true;
  project.components.pv.fixed=10;
  project.settings.capex_pv=1200;
  project.boq_rates['21']=510;
  project.boq_requested=false;
  project.settings.inputs_reviewed=true;
  const select=i=>buttons(render({project,change:next=>{project=next;}}))[i].props.onClick();
  select(2);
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
  select(1);
  assert.equal(project.boq_link,'extras');
  select(2);
  assert.equal(project.boq_link,'full');
  assert.equal(project.settings.capex_pv,1200);
  select(0);
  assert.equal(project.boq_link,undefined);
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

test('precision and search depth change independently and the GA cap remedy leaves all other inputs intact',()=>{
  const Guide=load('SearchGuide');
  let project=freshProject(seed);
  assert.equal(project.settings.optimization_precision,'Standard');
  Object.assign(project.settings,{study:'Optimize',population:300,ga_max_evaluations:250,inputs_reviewed:true});
  project.configuration.components.pv=true;
  Object.assign(project.components.pv,{min:0,max:900, optimize:true});
  const render=()=>Guide({project,change(next){project=next;}});
  const button=label=>buttons(render()).find(b=>renderToStaticMarkup(b).includes(label));
  const before=structuredClone(project.settings);
  button('Set cap to 600').props.onClick();
  assert.deepEqual({...project.settings},{...before,ga_max_evaluations:600,inputs_reviewed:false});
  button('Detailed').props.onClick();
  assert.equal(project.settings.optimization_precision,'Detailed');
  assert.equal(project.settings.investment_mode,before.investment_mode);
  assert.doesNotMatch(renderToStaticMarkup(render()),/simulates dispatch for year 1 only/);
  button('Balanced search').props.onClick();
  assert.equal(project.settings.optimization_precision,'Detailed');
  assert.equal(project.settings.population,24);
  assert.equal(project.settings.ga_max_evaluations,250);
  button('Quick</b>').props.onClick();
  assert.equal(project.settings.optimization_precision,'Quick');
  assert.match(renderToStaticMarkup(render()),/simulates dispatch for year 1 only/);
  delete project.settings.optimization_precision;
  assert.match(renderToStaticMarkup(render()),/retains its original Quick ranking/);
  project.settings.life=1;
  assert.doesNotMatch(renderToStaticMarkup(render()),/aria-label="Optimization precision"/);
});

test('results distinguish representative screening from actual lifetime verification',()=>{
  const source=read('app/StudyBasis.tsx');
  const compiled=ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX}}).outputText;
  const module={exports:{}};
  const imports={'react/jsx-runtime':jsxRuntime,'./simulation-pathways':pathways,'./InfoPopover':{default:()=>null}};
  vm.runInNewContext(compiled,{module,exports:module.exports,require:name=>imports[name]});
  const project=freshProject(seed);
  const render=search=>renderToStaticMarkup(React.createElement(module.exports.SizingBasis,{project,entry:{search:{sizing_year:1,...search}}}));
  assert.match(render({}),/Capacity selection uses year 1 only/);
  const standard=render({optimization_precision:'Standard',screening_designs:60,full_horizon_designs:17,neighbour_designs:8,verification_changed_sizes:true});
  assert.match(standard,/60 designs screened .*17 lifetime checks.*8 additional nearby designs/);
  assert.match(standard,/Lifetime checks changed the suggested sizes/);
  assert.doesNotMatch(standard,/Capacity selection uses year 1 only/);
  const detailed=render({optimization_precision:'Detailed',full_horizon_designs:72,complete:true});
  assert.match(detailed,/Compare candidates over 20 years/);
  assert.match(detailed,/All admissible grid designs checked over the project life/);
  assert.doesNotMatch(detailed,/screened|Capacity selection uses year 1 only/);
});
