import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import * as jsx from 'react/jsx-runtime';
import * as doc from '../app/boq-document.ts';
import * as workbook from '../app/boq-project.ts';
import {boqExcel} from '../app/boq-excel.ts';
import {exportName} from '../app/export-name.ts';
import {freshProject} from '../app/workflow.ts';
import seed from '../public/defaults.json' with {type:'json'};

// Exercise the real workbook controls with an in-memory dialog and download.
function editor({valid=true,online=true,returnLabel='Project setup'}={}){
  const project=freshProject(seed),slots=[],downloads=[];
  project.settings.name='Cape Town';
  project.boq_document={...doc.newBoqDraft(),title:'Solar',location:'Site',base:'EUR',second:'USD',fx:valid?1.1:null,enabledSections:['A.1']};
  let index=0,mount,cleanup,returns=0;
  const box={open:false,showModal(){this.open=true},close(){this.open=false},appendChild(){}};
  const hooks={
    Fragment:jsx.Fragment,useId:()=>'boq',useLayoutEffect:fn=>{mount=fn},
    useRef(value){const i=index++;return slots[i]??={current:value}},
    useState(value){const i=index++;if(!(i in slots))slots[i]=value;return [slots[i],v=>{slots[i]=v}]},
  };
  const deps={'react':hooks,'react/jsx-runtime':jsx,'./boq-document':doc,'./boq-project':workbook,
    './currency-inputs':{},'lucide-react':{FileSpreadsheet:'svg',PencilLine:'svg'},'./boq-document.css':{},'./boq-excel':{boqExcel},'./export-name':{exportName}};
  function compile(name){
    const source=fs.readFileSync(new URL('../app/'+name+'.tsx',import.meta.url),'utf8');
    const code=ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX}}).outputText;
    const exports={};
    vm.runInNewContext(code,{exports,require:id=>deps[id],Blob,URL,setTimeout:fn=>fn(),
      fetch:async()=>new Response(fs.readFileSync(new URL('../public/BoQ_template.xlsx',import.meta.url)),{status:online?200:503}),
      document:{createElement:()=>({click(){downloads.push(this.download)},remove(){}})}});
    return exports;
  }
  deps['./BoqDocument']=compile('BoqDocument');
  const Workspace=compile('BoqWorkspace').default;
  function walk(node){
    if(Array.isArray(node))return node.flatMap(walk);
    if(!node?.props)return [];
    if(node.type===deps['./BoqDocument'].default)return walk(node.type(node.props));
    return [node,...walk(node.props.children)];
  }
  function render(){
    index=0;
    const dialog=Workspace({project,busy:false,change:draft=>project.boq_document=draft,returnLabel,onReturn:()=>returns++,saveState:'Saved'});
    dialog.props.ref.current=box;
    cleanup??=mount();
    const nodes=walk(dialog);
    const button=label=>nodes.find(n=>n.type==='button'&&[n.props.children].flat().filter(c=>typeof c==='string').join('')===label)?.props;
    return {nodes,button,dialog};
  }
  return {render,box,downloads,close:()=>cleanup(),returns:()=>returns};
}

test('the workbook keeps a return control at every step and handles Escape',()=>{
  const h=editor({valid:false,returnLabel:'Energy'});
  const start=h.render();
  assert.ok(h.box.open);assert.ok(start.button('Back to Energy'));
  start.button('Continue to Design').onClick();
  const section=h.render();
  assert.ok(section.button('Back to Energy'));assert.ok(section.button('Previous BoQ step'));
  section.button('Review BoQ').onClick();
  const review=h.render();
  assert.ok(review.button('Download BoQ Excel').disabled);
  review.button('Return to Energy').onClick();assert.equal(h.returns(),1);
  let prevented=false;
  review.dialog.props.onCancel({preventDefault(){prevented=true}});
  assert.ok(prevented);assert.equal(h.returns(),2);
  h.close();assert.equal(h.box.open,false);
});

for(const online of [true,false])test('return to project setup after '+(online?'Excel download':'template failure'),async()=>{
  const h=editor({online});
  h.render().button('Review').onClick();
  const action=h.render().button('Download BoQ Excel');
  assert.equal(action.disabled,false);
  await action.onClick();
  const after=h.render();
  assert.equal(h.downloads.length,online?1:0);
  if(online)assert.match(h.downloads[0],/^Engreen_Cape_Town_BoQ_Solar_\d{8}_\d{6}\.xlsx$/);
  assert.equal(after.nodes.some(n=>n.props.role==='alert'),!online);
  assert.equal(h.returns(),0);
  after.button('Return to Project setup').onClick();
  assert.equal(h.returns(),1);
  h.close();
});
