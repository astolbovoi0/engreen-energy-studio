import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import React from 'react';
import * as jsxRuntime from 'react/jsx-runtime';
import {renderToStaticMarkup} from 'react-dom/server';

const source=fs.readFileSync(new URL('../app/SavedProjects.tsx',import.meta.url),'utf8');
const compiled=ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX}}).outputText;
const module={exports:{}};
vm.runInNewContext(compiled,{module,exports:module.exports,require:name=>{
  if(name==='react/jsx-runtime')return jsxRuntime;
  if(name.endsWith('.css'))return {};
  throw new Error('Unexpected dependency '+name);
}});
const SavedProjects=module.exports.default;
const noop=()=>{};
const defaults={items:[],status:'ready',error:'',busy:false,currentName:'',purpose:'project',backLabel:'Back to welcome',onOpen:noop,onBack:noop,onImport:noop,onRefresh:noop,onSave:noop};
const render=props=>renderToStaticMarkup(React.createElement(SavedProjects,{...defaults,...props}));
const item=(id,name)=>({id,date:'2026-12-03T11:30:00Z',project:{settings:{name}}});
function buttons(tree){
  const found=[];
  function walk(node){
    if(Array.isArray(node)){node.forEach(walk);return;}
    if(!node||typeof node!=='object')return;
    if(node.type==='button')found.push(node);
    walk(node.props?.children);
  }
  walk(tree);return found;
}

test('empty saved projects gives one primary back action without a project-selection dead end',()=>{
  let back=0,imports=0;
  const props={...defaults,onBack:()=>back++,onImport:()=>imports++};
  const html=render(props),actions=buttons(SavedProjects(props));
  assert.match(html,/No saved projects yet/);
  assert.match(html,/No projects have been saved in this browser/);
  assert.equal((html.match(/>Back to welcome<\/button>/g)||[]).length,1);
  assert.doesNotMatch(html,/Save current project|Refresh list|aria-label="Open project:/);
  const backAction=actions.find(button=>button.props.onClick===props.onBack);
  assert.equal(backAction.props.className,'primary');backAction.props.onClick();
  actions.find(button=>button.props.onClick===props.onImport).props.onClick();
  assert.equal(back,1);assert.equal(imports,1);
});

test('loading and a storage failure are distinct from an empty project library',()=>{
  const stale=item('old','Old visible project');
  const loading=render({status:'loading',items:[stale]});
  assert.match(loading,/Loading saved projects/);assert.match(loading,/role="status"/);
  assert.doesNotMatch(loading,/No saved projects yet|Old visible project/);
  let retries=0;
  const props={...defaults,status:'error',error:'Storage could not be read.',onRefresh:()=>retries++};
  const failed=render(props);
  assert.match(failed,/role="alert"/);assert.match(failed,/Storage could not be read/);
  assert.match(failed,/>Back to welcome<\/button>/);assert.doesNotMatch(failed,/No saved projects yet/);
  buttons(SavedProjects(props)).find(button=>button.props.onClick===props.onRefresh).props.onClick();
  assert.equal(retries,1);
});

test('a legacy draft is shown and opens only after its explicit button is clicked',()=>{
  const draft=item('__draft__','Current working design'),named=item('v1','Saved design');
  const opened=[];const props={...defaults,items:[draft,named],onOpen:value=>opened.push(value)};
  const html=render(props),tree=SavedProjects(props);
  assert.equal(opened.length,0);
  assert.match(html,/Draft from an earlier version/);assert.match(html,/It opens only when you choose it/);
  assert(html.indexOf('Current working design')<html.indexOf('Saved design'));
  buttons(tree).find(button=>button.props['aria-label']==='Open project: Current working design · draft from an earlier version').props.onClick();
  assert.equal(opened.length,1);assert.equal(opened[0],draft);
});

test('reference selection has an explicit different action and keeps scenario-study metadata',()=>{
  const reference=item('scenario1','Scenario comparison');reference.project.analysis_workspace={enabled:true};
  let chosen;
  const props={...defaults,purpose:'reference',items:[reference],onOpen:value=>chosen=value};
  const html=render(props);
  assert.match(html,/Choose a reference project/);assert.match(html,/Scenario study/);
  assert.match(html,/>Open as reference<\/button>/);
  buttons(SavedProjects(props)).find(button=>button.props['aria-label']==='Open as reference: Scenario comparison').props.onClick();
  assert.equal(chosen,reference);
});

test('an active project offers saving and back context, while an inactive welcome offers no fake save',()=>{
  let saves=0;
  const props={...defaults,currentName:'My active project',items:[item('v1','Stored project')],onSave:()=>saves++};
  const html=render(props);
  assert.match(html,/Current project: <strong>My active project<\/strong>/);
  assert.match(html,/Going back keeps it open/);assert.match(html,/Save current project as…/);
  assert.match(html,/Each confirmed save creates one named copy/);
  assert.doesNotMatch(html,/automatic draft/);
  buttons(SavedProjects(props)).find(button=>button.props.onClick===props.onSave).props.onClick();
  assert.equal(saves,1);
  assert.doesNotMatch(render({items:props.items}),/Current project:|Save current project/);
});

test('busy opening prevents conflicting picker actions and an unknown save date stays readable',()=>{
  const record=item('v1','Undated project');record.date='not-a-date';
  const props={...defaults,items:[record],currentName:'Active',busy:true};
  assert.match(render(props),/Save date unavailable/);
  for(const button of buttons(SavedProjects(props)))assert.equal(button.props.disabled,true);
});

const management={selecting:false,selected:[],start:noop,cancel:noop,toggle:noop,requestDelete:noop};
test('Delete targets only the exact version, including when names and dates match',()=>{
  const versions=[item('first','Demo'),item('second','Demo')];
  let requested;
  const props={...defaults,items:versions,management:{...management,requestDelete:records=>requested=records}};
  const remove=buttons(SavedProjects(props)).filter(b=>b.props['aria-label']?.startsWith('Delete version'));
  assert.equal(remove.length,2);
  assert.equal(requested,undefined);
  remove[1].props.onClick();
  assert.equal(requested.length,1);
  assert.equal(requested[0],versions[1]);
  assert.match(render(props),/Select multiple/);
  assert.doesNotMatch(render({...props,purpose:'reference'}),/Delete version|Select multiple/);
});
test('the active draft is protected and a dormant draft can be selected from Home',()=>{
  const props={...defaults,items:[item('__draft__','Autosave')],management};
  const button=currentName=>buttons(SavedProjects({...props,currentName})).find(b=>b.props['aria-label']?.startsWith('Delete draft'));
  assert.equal(button('Working').props.disabled,true);
  assert.equal(button('').props.disabled,false);
  assert.match(render({...props,currentName:'Working'}),/go Home first/);
});
test('bulk deletion requires an explicit selection and Undo is available on an empty list',()=>{
  const records=[item('a','Alpha'),item('b','Beta')];
  let group;
  const props={...defaults,items:records,management:{...management,selecting:true,requestDelete:items=>group=items}};
  const remove=()=>buttons(SavedProjects(props)).find(b=>b.props.className==='saved-projects-danger');
  assert.equal(remove().props.disabled,true);
  props.management.selected=records;
  assert.equal(remove().props.disabled,false);
  remove().props.onClick();assert.equal(group,records);
  assert.match(render({...props,items:[],management:{...management,status:'Undo'}}),/Undo/);
});
