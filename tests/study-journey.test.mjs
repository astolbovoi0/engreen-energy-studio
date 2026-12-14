import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import React from 'react';
import * as jsxRuntime from 'react/jsx-runtime';
import {renderToStaticMarkup} from 'react-dom/server';
import {freshProject,pages as basePages} from '../app/workflow.ts';
import {isAnalysis} from '../app/study-workspace.ts';

const source=fs.readFileSync(new URL('../app/StudyJourney.tsx',import.meta.url),'utf8');
const compiled=ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX}}).outputText;
const module={exports:{}};
vm.runInNewContext(compiled,{module,exports:module.exports,require:name=>{
  if(name==='react/jsx-runtime')return jsxRuntime;
  if(name==='./study-workspace')return {isAnalysis};
  if(name.endsWith('.css'))return {};
  throw new Error('Unexpected dependency '+name);
}});
const {default:StudyJourney,studyJourneyStages}=module.exports;
const seed=JSON.parse(fs.readFileSync(new URL('../public/defaults.json',import.meta.url),'utf8'));
const render=props=>renderToStaticMarkup(React.createElement(StudyJourney,props));
const plain=value=>JSON.parse(JSON.stringify(value));
function buttons(tree){
  const found=[];
  function walk(node){if(Array.isArray(node)){node.forEach(walk);return;}if(!node||typeof node!=='object')return;if(node.type==='button')found.push(node);walk(node.props?.children);}
  walk(tree);return found;
}

test('a simple simulation only offers the setup pages actually enabled for the project',()=>{
  const project=freshProject(seed);project.settings.study='Simulate';project.settings.use_bau=false;
  project.settings.system='Grid-connected';project.configuration.components={pv:false,battery:false,diesel:false};
  const pages=basePages(project,false),stages=studyJourneyStages(project,pages,false);
  const mapped=Array.from(stages).flatMap(stage=>Array.from(stage.pages));
  assert.deepEqual([...mapped].sort(),[...pages].sort());assert.equal(new Set(mapped).size,pages.length);
  assert.equal(stages.length,5);assert(!mapped.includes('PVGIS'));assert(!mapped.includes('GA'));assert(!mapped.includes('BAU'));
  const opened=[],props={project,currentPage:'Load profiles',pages,hasResults:false,onOpen:page=>opened.push(page)};
  const html=render(props),actions=buttons(StudyJourney(props));
  assert.equal(opened.length,0);assert.equal((html.match(/aria-current="step"/g)||[]).length,1);
  assert.match(html,/<strong>Next:<\/strong> Component sizes/);
  assert.doesNotMatch(html,/View results|<progress|completed/i);
  actions.find(button=>button.props['aria-label'].startsWith('Open System & operation:')).props.onClick();
  assert.deepEqual(opened,['Components']);
});

test('the full project is grouped without skipping routes and next always follows the real page order',()=>{
  const project=freshProject(seed);project.settings.study='Optimize';project.settings.use_bau=true;
  project.configuration.components={pv:true,battery:true,diesel:true};
  const pages=basePages(project,false),stages=studyJourneyStages(project,pages,true);
  assert.equal(stages.length,6);
  const setup=stages.filter(stage=>stage.id!=='results');
  assert.deepEqual(Array.from(setup).flatMap(stage=>Array.from(stage.pages)).sort(),[...pages].sort());
  const system=stages.find(stage=>stage.id==='system');assert(system.pages.includes('PVGIS'));assert(system.pages.includes('BAU'));
  for(const stage of setup)assert.deepEqual(Array.from(stage.pages),pages.filter(page=>stage.pages.includes(page)));
  const props={project,currentPage:'Years',pages,hasResults:true,onOpen:()=>{}};
  assert.match(render(props),/<strong>Next:<\/strong> Prices &amp; funding/);
  assert.match(render({...props,currentPage:'BAU'}),/<strong>Next:<\/strong> Yearly financial adjustments/);
  assert.match(render({...props,currentPage:'Overview'}),/<strong>Start:<\/strong> Project setup/);
});

test('scenario studies expose scenario, optional sizing and review stages without the base project forms',()=>{
  const project={...freshProject(seed),analysis_workspace:{enabled:true}};
  assert.deepEqual(plain(studyJourneyStages(project,['Scenarios','Review'],false)).map(stage=>stage.label),['Scenarios','Review']);
  const pages=['Scenarios','Components','GA','Review'],stages=studyJourneyStages(project,pages,true);
  assert.deepEqual(plain(stages).map(stage=>stage.label),['Scenarios','Sizes & search','Review','Results']);
  const opened=[],props={project,currentPage:'GA',pages,hasResults:true,onOpen:page=>opened.push(page)};
  const html=render(props);assert.match(html,/SCENARIO STUDY/);assert.match(html,/<strong>Next:<\/strong> Review &amp; run/);
  assert.doesNotMatch(html,/Open Load:|Open Costs:|Open Project:/);
  buttons(StudyJourney(props)).find(button=>button.props['aria-label'].startsWith('Open Review:')).props.onClick();
  assert.deepEqual(opened,['Review']);
});

test('results require actual results, empty journeys stay empty and navigation can be disabled',()=>{
  const project=freshProject(seed),opened=[];
  assert.equal(StudyJourney({project,currentPage:'Overview',pages:[],hasResults:false,onOpen:page=>opened.push(page)}),null);
  assert.equal(studyJourneyStages(project,['Dashboard'],false).length,0,'a route name alone is not evidence that results exist');
  const props={project,currentPage:'Overview',pages:[],hasResults:true,onOpen:page=>opened.push(page)};
  const actions=buttons(StudyJourney(props));assert.equal(actions.length,1);actions[0].props.onClick();assert.deepEqual(opened,['Dashboard']);
  const active=render({...props,currentPage:'Energy'});assert.match(active,/aria-current="step"/);assert.doesNotMatch(active,/Section -?\d+ of 0|Start:|undefined/);
  for(const button of buttons(StudyJourney({...props,disabled:true})))assert.equal(button.props.disabled,true);
});

test('financial adjustment section belongs to costs, not the initial demand step',()=>{
 const project=freshProject(seed),order=basePages(project,false),stages=studyJourneyStages(project,order,false);
 assert(stages.find(stage=>stage.id==='costs').pages.includes('Annual adjustments'));
 assert(!stages.find(stage=>stage.id==='load').pages.includes('Annual adjustments'));
 assert(order.indexOf('Annual adjustments')>order.indexOf('Operating costs'));
});
