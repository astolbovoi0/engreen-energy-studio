import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import React from 'react';
import * as jsxRuntime from 'react/jsx-runtime';
import { renderToStaticMarkup } from 'react-dom/server';
import * as demand from '../app/demand-plan.ts';
import * as system from '../app/system-options.ts';
import { inputCurrency } from '../app/currency-inputs.ts';
import { fieldId, freshProject, issuesFor } from '../app/workflow.ts';

function project(life=20) {
  return {
    years:Array.from({length:life},(_,i)=>({year:i+1,profile:'Grand Total'})),
    profiles:[], configuration:{...system.newConfiguration(),demand_categories:true},
    settings:{life,growth_enabled:true,revenue_mode:'Export only',base_currency:'USD',step:.25},
  };
}

test('a new category table can track connected users only, with energy and prices optional',()=>{
  const p=project();
  const initial=demand.editableDemandPlan(p);
  assert.equal(initial.basis,'Users');
  const row={name:'Homes',users:[12,15,19,22,26]};
  p.demand_plan={basis:'Users',categories:[row]};
  assert.deepEqual(demand.annualDemandIssues(p),[]);
  assert.deepEqual(demand.normalizedDemandPlan(p).categories[0].users,row.users);
  assert.equal(demand.atYear(row.users,19),26);
  p.settings.revenue_mode='Retail and export';
  assert.match(demand.annualDemandIssues(p)[0],/retail sales/);
  assert.equal(demand.editableDemandPlan({...p,demand_plan:undefined}).basis,'Percent');
  p.settings.revenue_mode='Export only';
  row.users[0]=1.5;
  assert.match(demand.annualDemandIssues(p)[0],/whole number/);
});

test('the preview only interpolates counts and preserves entered data until applied',()=>{
  const plan={basis:'Users',categories:[
    {...demand.emptyCategory('Homes'),opening_users:3,users:[10,70,11,91,21],energy:[98,90],fee:[5,3],tariff:[.26,.2]},
    {...demand.emptyCategory('Clinics'),users:[6,6,6,6,0]},
  ]};
  const before=structuredClone(plan);
  const next=demand.interpolateComposition(plan,'users',5);
  assert.deepEqual(plan,before);
  assert.deepEqual(next.categories[0],{...before.categories[0],users:[10,13,16,18,21]});
  assert.deepEqual(next.categories[1].users,[6,5,3,2,0]);
  assert.throws(()=>demand.interpolateComposition(plan,'energy',5),/allocation/);
  assert.throws(()=>demand.interpolateComposition(plan,'users',2));
  assert.throws(()=>demand.interpolateComposition(demand.editCategory(plan,0,'users',4,null,5),'users',5),/years 1 and 5/);
  assert.deepEqual(demand.interpolateComposition(plan,'users',3).categories[0].users,[10,11,11,91,21]);
});

test('optional allocations preserve fractions, tariffs and original basis across toggles',()=>{
  const plan={basis:'kWh',categories:[
    {...demand.emptyCategory('Homes'),users:[5],energy:[10,5,0,10,11],tariff:[.2,.4],fee:[5,8]},
  ]};
  const next=demand.interpolateComposition(plan,'energy',5);
  assert.deepEqual(next.categories[0],{...plan.categories[0],energy:[10,10.25,10.5,10.75,11]});
  const counts=demand.changeAllocation(next,'Users',[]);
  assert.equal(counts.saved_basis,'kWh');
  assert.deepEqual(demand.changeAllocation(counts,'kWh',[]),next);
  const pct={basis:'Percent',categories:[
    {...demand.emptyCategory('Households'),users:[20],energy:[60,40,30,90,61]},
    {...demand.emptyCategory('Schools'),users:[2],energy:[40,60,70,10,39]},
  ]};
  const result=demand.interpolateComposition(pct,'energy',5);
  assert.deepEqual(result.categories[0].energy,[60,60.25,60.5,60.75,61]);
  assert.deepEqual(demand.annualDemandIssues({...project(),demand_plan:result}),[]);
});

test('the default editor offers five years of active counts and hides irrelevant allocation fields',()=>{
  const source=readFileSync(new URL('../app/DemandPlan.tsx',import.meta.url),'utf8');
  const compiled=ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX}}).outputText;
  const module={exports:{}},imports={'react/jsx-runtime':jsxRuntime,react:React,'./workflow':{fieldId},'./system-options':system,
    './demand-plan':demand,'./currency-inputs':{inputCurrency},'./InfoPopover':{default:()=>null},'./demand-plan.css':{}};
  vm.runInNewContext(compiled,{module,exports:module.exports,require:key=>imports[key]});
  const render=p=>renderToStaticMarkup(React.createElement(module.exports.DemandCategories,{project:p,change(){}}));
  const html=render(project());
  assert.match(html,/Households connected users year 5/);
  assert.match(html,/Preview interpolation for years 2–4/);
  assert.match(html,/Year 5 counts repeat for years 6–20/);
  assert.doesNotMatch(html,/connected users year 6|Base tariffs|100%/);
  assert.doesNotMatch(render(project(2)),/Preview interpolation/);
  assert.match(render(project(3)),/Preview interpolation for year 2/);
});

test('project setup activates the right table for new and legacy projects and retains it when toggled',()=>{
  const source=readFileSync(new URL('../app/SystemSetup.tsx',import.meta.url),'utf8');
  const compiled=ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX}}).outputText;
  const module={exports:{}},imports={'react/jsx-runtime':jsxRuntime,'./workflow':{fieldId},'./system-options':system,
    './demand-plan':demand,'./investment':{preliminary:()=>true},'./InfoPopover':{default:()=>null,HelpNote:()=>null},'./system-setup.css':{}};
  vm.runInNewContext(compiled,{module,exports:module.exports,require:key=>imports[key],structuredClone});
  const find=node=>{
    if(!node||typeof node!=='object')return;
    if(Array.isArray(node))return node.map(find).find(Boolean);
    if(node.props?.id===fieldId('feature.demand_categories'))return node;
    return find(node.props?.children);
  };
  const toggle=(project,checked)=>{
    let next;
    const setup=module.exports.default({project,change:n=>{next=n;}});
    find(setup).props.onChange({target:{checked}});
    return next;
  };
  const fresh=freshProject(JSON.parse(readFileSync(new URL('../public/defaults.json',import.meta.url),'utf8')));
  const enabled=toggle(fresh,true);
  assert.equal(enabled.demand_plan.basis,'Users');
  assert.deepEqual(demand.annualDemandIssues(enabled),[]);
  assert.ok(!issuesFor(enabled,'Years',{},{}).some(i=>/energy shares/i.test(i.message)));
  assert.equal(fresh.demand_plan,undefined);
  enabled.demand_plan.categories[0].users=[15,21];
  const disabled=toggle(enabled,false);
  assert.equal(disabled.settings.revenue_mode,'Export only');
  const restored=toggle(disabled,true);
  assert.equal(JSON.stringify(restored.demand_plan),JSON.stringify(enabled.demand_plan));
  fresh.years.forEach(y=>{y.households=23;y.hh_tariff=.25;});
  const legacy=toggle(fresh,true).demand_plan;
  assert.equal(legacy.basis,'Users');
  assert.equal(legacy.categories[0].users[0],23);
  assert.equal(legacy.categories[0].tariff[0],.25);
  fresh.years.forEach(y=>{y.hh_share=100;});
  assert.equal(toggle(fresh,true).demand_plan.basis,'Percent');
});
