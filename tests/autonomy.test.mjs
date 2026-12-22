import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import React from 'react';
import * as jsx from 'react/jsx-runtime';
import {renderToStaticMarkup} from 'react-dom/server';
import * as system from '../app/system-options.ts';
import * as paths from '../app/simulation-pathways.ts';
import {projectSignature} from '../app/project-state.ts';
import * as workflow from '../app/workflow.ts';

const source=readFileSync(new URL('../app/Autonomy.tsx',import.meta.url),'utf8');
const code=ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX}}).outputText;
const components={};
vm.runInNewContext(code,{exports:components,require:id=>({'react/jsx-runtime':jsx,'./system-options':system,'./workflow':workflow,'./simulation-pathways':paths})[id]});
const seed=JSON.parse(readFileSync(new URL('../public/defaults.json',import.meta.url),'utf8'));

test('legacy single starts stay off-grid only and independent of Level of Service',()=>{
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
  assert.match(render(),/System autonomy/);
  assert.doesNotMatch(render(),/Start time|Minimum autonomy/);
  assert.equal(workflow.prepareInputs(p).autonomy,undefined);
  assert.equal(workflow.prepareInputs(enable(p)).settings.service_enabled,true);
  assert.equal(workflow.prepareInputs(p).settings.service_enabled,true);
});

const {AutonomySetup,AutonomyResult}=components;
const render=(component,props)=>renderToStaticMarkup(React.createElement(component,props));
const setup=project=>render(AutonomySetup,{project,busy:false,change:()=>{}});
const errors=p=>workflow.issuesFor(p,'Supply',{},{}).map(x=>x.path).filter(x=>x.startsWith('autonomy.'));
function study(system='Grid connected'){
  const p=workflow.freshProject(seed);
  Object.assign(p.settings,{system,step:1,base_currency:'EUR',display_currency:'EUR',growth_enabled:false});
  Object.assign(p.configuration.components,{pv:true,battery:true,diesel:true});
  return p;
}
function enable(project){
  let next;
  const ui=AutonomySetup({project,busy:false,change:p=>{next=p;}});
  const label=React.Children.toArray(ui.props.children).find(c=>c.type==='label');
  const input=React.Children.toArray(label.props.children).find(c=>c.type==='input');
  input.props.onChange({target:{checked:true}});
  return next;
}

function chooseDay(project,day){
  let next;
  const ui=AutonomySetup({project,busy:false,change:p=>{next=p;}});
  const find=node=>{
    if(!React.isValidElement(node))return;
    if(node.props.id===workflow.fieldId('autonomy.day'))return node;
    return React.Children.toArray(node.props.children).map(find).find(Boolean);
  };
  find(ui).props.onChange({target:{value:day}});
  return next;
}

test('switching test modes keeps valid thresholds and supplies legacy manual inputs',()=>{
  const p=enable(study('Off-grid'));
  p.autonomy.include_diesel=false;
  const legacy=chooseDay(p,'Typical');
  assert.equal(legacy.autonomy.minimum,24);
  assert.equal(legacy.autonomy.start,0);
  assert.equal(legacy.autonomy.soc,100);
  assert.deepEqual(errors(legacy),[]);
  legacy.autonomy.minimum=72;
  const hourly=chooseDay(legacy,'Average');
  assert.equal(hourly.autonomy.minimum,24);
  assert.deepEqual(errors(hourly),[]);
  legacy.autonomy.minimum=6;
  assert.equal(chooseDay(legacy,'Average').autonomy.minimum,6);
});

test('hourly starts default to the sizing year for new off-grid and grid-connected tests',()=>{
  for(const system of ['Off-grid','Grid connected']){
    const base=study(system);
    assert.doesNotMatch(setup(base),/Minimum autonomy|diesel generator/);
    const p=enable(base);
    assert.equal(p.autonomy.year,1);
    assert.equal(p.autonomy.day,'Average');
    assert.equal(p.autonomy.minimum,0);
    assert.equal(p.autonomy.include_diesel,true);
    assert.match(setup(p),/one blackout starting each hour/);
    assert.doesNotMatch(setup(p),/Start time|Test duration|Initial SOC for this test/);
    assert.deepEqual(errors(p),['autonomy.tank']);
    base.settings.growth_enabled=true;
    base.settings.estimate_energy=true;
    const growth=enable(base);
    assert.equal(growth.autonomy.year,5);
    assert.doesNotMatch(setup(growth),/Year 6 /);
    assert.match(setup(growth),/Year 20 /);
    growth.autonomy.year=6;
    assert.ok(errors(growth).includes('autonomy.year'));
    growth.settings.estimate_energy=false;
    assert.ok(!errors(growth).includes('autonomy.year'));
  }
});

test('excluded diesel and stale manual settings stay out of the run and its signature',()=>{
  const p=enable(study());
  Object.assign(p.autonomy,{include_diesel:false,minimum:0});
  const before=projectSignature(p);
  Object.assign(p.autonomy,{tank:null,fill:-1,day:'Average',start:1234,soc:-1,duration:-1,date:'2027-01-01'});
  assert.equal(projectSignature(p),before);
  assert.deepEqual(errors(p),[]);
  assert.doesNotMatch(setup(p),/Initial tank fill|Usable diesel tank capacity/);
  const run=workflow.prepareInputs(p);
  assert.equal(run.configuration.components.diesel,true);
  assert.equal(run.autonomy.include_diesel,false);
  for(const key of ['tank','fill','start','soc','duration','date'])assert.ok(!(key in run.autonomy));
  p.autonomy.minimum=24;
  assert.deepEqual(errors(p),[]);
  p.autonomy.minimum=24.01;
  assert.deepEqual(errors(p),['autonomy.minimum']);
  p.autonomy.minimum=4;
  Object.assign(p.autonomy,{include_diesel:true,tank:40,fill:80});
  assert.equal(workflow.prepareInputs(p).autonomy.tank,40);
  assert.notEqual(projectSignature(p),before);
  p.configuration.components.diesel=false;
  assert.doesNotMatch(setup(p),/diesel generator|tank capacity/);
  assert.equal(workflow.prepareInputs(p).autonomy.include_diesel,false);
  p.autonomy.enabled=false;
  assert.equal(workflow.prepareInputs(p).autonomy,undefined);
});

test('off-grid legacy single starts survive and cannot silently turn on grid tests',()=>{
  const p=study('Off-grid');
  p.autonomy={enabled:true,day:'Typical',start:60,minimum:36,duration:48,soc:100,scope:'Total',tank:20,fill:50,year:1};
  assert.deepEqual(errors(p),[]);
  assert.deepEqual(workflow.prepareInputs(p).autonomy,p.autonomy);
  assert.match(setup(p),/Start time/);
  p.settings.system='Grid connected';
  assert.equal(workflow.prepareInputs(p).autonomy,undefined);
  assert.doesNotMatch(setup(p),/Minimum autonomy|Start time/);
  assert.equal(enable(p).autonomy.day,'Average');
});

test('results show all independent starts, partial caps, mean, target and minimum',()=>{
  const trials=Array.from({length:24},(_,i)=>({start:i*60,hours:i===23?2.5:24,lower_bound:i!==23,
    end_soc_pct:30,reason:i===23?'First unmet load':'Test duration reached'}));
  const data={day:'Average',trials,year:5,days_considered:365,profile:'Base',scope:'Total',
    min_h:2.5,mean_h:23.1041666667,soc:72,include_diesel:false,minimum:4,passed:false,shortfall_h:1.5,start:1380};
  const html=render(AutonomyResult,{data,stale:false});
  assert.match(html,/2.5 h/);
  assert.match(html,/23.104 h/);
  assert.match(html,/23 \/ 24/);
  assert.match(html,/starting at 23:00. Shortfall of 1.5 h/);
  const report=render(AutonomyResult,{data:{...data,minimum:0,passed:true},stale:false});
  assert.match(report,/starting at 23:00/);
  assert.match(report,/Mean \(lower bound\)/);
  assert.doesNotMatch(report,/Shortfall of/);
  assert.match(html,/&gt;24 h/);
  assert.doesNotMatch(html,/Fuel used/);
  assert.equal(html.match(/scope="row"/g).length,24);
  const complete=render(AutonomyResult,{data:{...data,lower_bound:true,minimum:0,
    trials:trials.map(t=>({...t,hours:24,lower_bound:true}))},stale:false});
  assert.match(complete,/Report only/);
  assert.match(complete,/24 \/ 24/);
  assert.doesNotMatch(complete,/Shortfall of/);
});
