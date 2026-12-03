import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import React from 'react';
import * as jsxRuntime from 'react/jsx-runtime';
import * as importing from '../app/profile-import.ts';
import * as profileInputs from '../app/profile-inputs.ts';
import * as manual from '../app/manual-profile.ts';
import * as currencies from '../app/currency-inputs.ts';

function nodes(node){if(!node||typeof node!=='object')return [];if(Array.isArray(node))return node.flatMap(nodes);return [node,...nodes(node.props?.children)];}
function harness(file,props){
  const slots=[];let cursor=0;
  const hooks={useState(value){const index=cursor++;if(!(index in slots))slots[index]=typeof value==='function'?value():value;return [slots[index],value=>slots[index]=typeof value==='function'?value(slots[index]):value];},useRef(value){const index=cursor++;if(!(index in slots))slots[index]={current:value};return slots[index];},useEffect(){},useMemo(factory){return factory();}};
  const source=fs.readFileSync(new URL('../app/'+file,import.meta.url),'utf8');
  const compiled=ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX}}).outputText;
  const module={exports:{}};
  const require=name=>{
    if(name==='react')return hooks;
    if(name==='react/jsx-runtime')return jsxRuntime;
    if(name==='./InfoPopover')return {default:({children})=>React.createElement('span',null,children),HelpNote:({children})=>children};
    if(name==='./profile-import')return importing;
    if(name==='./profile-inputs')return profileInputs;
    if(name==='./manual-profile')return manual;
    if(name==='./currency-inputs')return currencies;
    if(name==='./scenario-workspace')return {scenarioProfileFields:()=>['grid_price','export_price']};
    if(name.endsWith('.css'))return {};
    throw new Error('Unexpected dependency '+name);
  };
  vm.runInNewContext(compiled,{module,exports:module.exports,require,TextEncoder,ArrayBuffer,structuredClone});
  return ()=>{cursor=0;return nodes(module.exports.default(props));};
}
const p=()=>({settings:{step:1,base_currency:'USD'},profiles:[],years:[{profile:'Base'}]});
const inspected=()=>({kind:'profiles',headers:['timestamp','load_kW'],header_row:1,sheets:[],source_rows:2,mapping:{timestamp:0,load_kW:1},preview:[['2027-01-01 00:00',4],['2027-01-01 00:15',8]]});
const parsed=()=>({profiles:[{profile:'Base',timestamp:'2027-01-01 00:00',load_kW:4},{profile:'Base',timestamp:'2027-01-01 00:15',load_kW:8}],summary:{inferred_step:.25,warnings:[],skipped_empty_rows:0,profiles:[{name:'Base',rows:2,first:'2027-01-01 00:00',last:'2027-01-01 00:15',step:.25,load_missing:0}]},source:{name:'load.csv',mapping:{timestamp:0,load_kW:1}}});
const input=(tree,label)=>tree.find(node=>node.props?.['aria-label']===label);
const chooseFile=async render=>{
  render().find(node=>node.type==='input'&&node.props.type==='file').props.onChange({target:{files:[{name:'load.csv',arrayBuffer:async()=>new ArrayBuffer(8)}],value:'load.csv'}});
  await new Promise(resolve=>setImmediate(resolve));
};

test('a recognized load file opens a preview directly and changes no inputs until Add is clicked',async()=>{
  const calls=[],changes=[],project=p(),before=structuredClone(project);
  const render=harness('ProfileImport.tsx',{scope:'load',project,busy:false,onChange:value=>changes.push(value),callWorker:async type=>{calls.push(type);return type==='inspect_import'?inspected():parsed();}});
  await chooseFile(render);
  const tree=render();
  assert.deepEqual(calls,['inspect_import','parse_import']);assert.deepEqual(changes,[]);assert.deepEqual(project,before);
  assert.equal(input(tree,'Confirmed import time step').props.value,.25);
  assert.equal(tree.find(node=>node.type==='details'&&node.props.className==='profileimport-mapping').props.open,false);
  const add=tree.find(node=>node.type==='button'&&node.props.children==='Add this profile');
  assert.equal(add.props.disabled,false);assert.equal(tree.filter(node=>node.type==='input'&&node.props.type==='checkbox').length,0,'Adding a new profile needs no redundant confirmation checkbox');
  add.props.onClick();assert.equal(changes.length,1);assert.equal(changes[0].profiles.length,2);assert.equal(changes[0].settings.step,.25);
  assert.equal(changes[0].profiles[1].load_kW,8);assert.deepEqual(project,before);
});

test('replacing values on an existing calendar still requires explicit confirmation',async()=>{
  const incoming=parsed(),project={...p(),settings:{step:.25,base_currency:'USD'},profiles:incoming.profiles.map(row=>({...row,load_kW:1,pv_capacity_factor:.4,grid_available:1}))},changes=[];
  const render=harness('ProfileImport.tsx',{scope:'load',project,busy:false,onChange:value=>changes.push(value),callWorker:async type=>type==='inspect_import'?inspected():incoming});
  await chooseFile(render);
  let tree=render(),apply=tree.find(node=>node.type==='button'&&node.props.children==='Update values on this calendar');
  assert.equal(apply.props.disabled,true);apply.props.onClick();assert.equal(changes.length,0);
  tree.find(node=>node.type==='input'&&node.props.type==='checkbox').props.onChange({target:{checked:true}});
  tree=render();apply=tree.find(node=>node.type==='button'&&node.props.children==='Update values on this calendar');
  assert.equal(apply.props.disabled,false);apply.props.onClick();
  assert.equal(changes[0].profiles[0].load_kW,4);assert.equal(changes[0].profiles[0].pv_capacity_factor,.4);assert.equal(changes[0].profiles[0].grid_available,1);
  assert.equal(project.profiles[0].load_kW,1);
});

test('unrecognized timestamps leave mapping visible and do not guess a calendar',async()=>{
  const calls=[],render=harness('ProfileImport.tsx',{scope:'load',project:p(),busy:false,onChange(){throw new Error('Must not apply');},callWorker:async type=>{calls.push(type);return {...inspected(),mapping:{load_kW:1}};}});
  await chooseFile(render);
  assert.deepEqual(calls,['inspect_import']);
  assert.equal(render().find(node=>node.type==='details'&&node.props.className==='profileimport-mapping').props.open,true);
  assert(!render().some(node=>node.type==='button'&&node.props.children==='Add this profile'));
});

test('manual entry stays optional, previews the actual calendar, then opens the first new row',()=>{
  const changes=[],opened=[],project=p(),render=harness('ManualProfileEntry.tsx',{project,busy:false,onChange:value=>changes.push(value),onCreated:row=>opened.push(row)});
  let tree=render();
  assert.equal(tree[0].type,'details');assert.equal(tree[0].props.open,undefined);
  assert.equal(tree.find(node=>node.type==='button').props.disabled,true,'A start date is explicitly required');
  input(tree,'Manual profile start').props.onChange({target:{value:'2027-01-01T00:00'}});
  input(render(),'Manual profile interval duration').props.onChange({target:{value:'.25'}});
  tree=render();
  assert.equal(tree.find(node=>node.type==='button').props.disabled,false);
  tree.find(node=>node.type==='button').props.onClick();
  assert.equal(changes[0].profiles.length,35040);assert.deepEqual(opened,[0]);assert.equal(changes[0].profiles[0].load_kW,undefined);
});
