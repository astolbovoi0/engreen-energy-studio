import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import * as jsx from 'react/jsx-runtime';
import * as costs from '../app/capex-lines.ts';
import * as investment from '../app/investment.ts';
import * as workbook from '../app/boq-costs.ts';
import * as currency from '../app/currency-inputs.ts';
import * as comparison from '../app/financial-comparison.ts';
import * as assets from '../app/existing-assets.ts';
import * as workflow from '../app/workflow.ts';
import {initialBoq} from '../app/boq-project.ts';
import seed from '../public/defaults.json' with {type:'json'};

const source=fs.readFileSync(new URL('../app/CapexEditor.tsx',import.meta.url),'utf8');
const code=ts.transpileModule(source,{compilerOptions:{
  target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX,
}}).outputText;

// Exercise the actual editor buttons and price calculations without a DOM.
function editor(project,onOpenBoq){
  const slots=[],exports={};
  let index=0;
  const hooks={useId:()=>'picker',useRef:current=>({current}),
    useState(value){const i=index++;if(!(i in slots))slots[i]=value;return [slots[i],v=>{slots[i]=v}]}};
  const deps={react:hooks,'react/jsx-runtime':jsx,'./capex-lines':costs,'./investment':investment,
    './boq-costs':workbook,'./currency-inputs':currency,'./financial-comparison':comparison,
    './existing-assets':assets,'./workflow':workflow,'./InfoPopover':{default:'aside'},
    'lucide-react':{FileSpreadsheet:'svg',Plus:'svg',Trash2:'svg'},'./capex-editor.css':{}};
  vm.runInNewContext(code,{exports,require:id=>deps[id]});
  function walk(node){
    if(Array.isArray(node))return node.flatMap(walk);
    if(!node?.props||node.props.hidden)return [];
    if(typeof node.type==='function')return walk(node.type(node.props));
    return [node,...walk(node.props.children)];
  }
  function button(label){
    index=0;
    const tree=exports.default({project,onOpenBoq,busy:false,invalidPaths:new Set(),change:p=>{project=p}});
    return walk(tree).find(n=>n.type==='button'&&[n.props.children].flat().some(c=>c===label||c?.props?.children===label))?.props;
  }
  function click(label){
    const action=button(label);
    assert.ok(action&&!action.disabled,label+' must be available');
    action.onClick();
  }
  return {button,click,project:()=>project};
}

test('Retrieve is available before creating a workbook and never links costs on open or cancel',()=>{
  const p=workflow.freshProject(seed);
  let opened=false;
  const h=editor(p,()=>{opened=true});
  h.click('Retrieve from BoQ');
  assert.ok(h.button('Import additional costs').disabled);
  assert.ok(h.button('Use full BoQ').disabled);
  h.click('Create BoQ workbook');
  assert.ok(opened);
  h.click('Cancel');
  assert.equal(h.button('Retrieve from BoQ')['aria-expanded'],false);
  assert.equal(h.project(),p);
});

test('switching links preserves manual costs and budget exclusions without duplicating BoQ rows',()=>{
  const p=workflow.freshProject(seed);
  Object.assign(p.settings,{base_currency:'EUR',display_currency:'EUR',capex_pv:100,capex_grid:0,capex_other:0});
  p.configuration.components.pv=true;
  p.components.pv.fixed=10;
  p.capex_lines=[{...costs.blankCostLine(),label:'Survey',rate:10}];
  const draft=p.boq_document=initialBoq(p);
  draft.enabledSections=['A.1','A.2'];
  draft.lines[21].rate=50; // PV per kWp
  p.boq_choices={15:{include_in_budget:false}};
  const h=editor(p,()=>{});
  h.click('Retrieve from BoQ');
  assert.ok(h.button('Import additional costs').disabled);
  draft.lines[15].rate=200; // Design
  for(const [label,mode,total] of [['Import additional costs','extras',1210],['Use full BoQ','full',710],['Import additional costs','extras',1210]]){
    h.click(label);
    assert.equal(h.button('Retrieve from BoQ')['aria-expanded'],false);
    assert.equal(h.project().boq_link,mode);
    const preview=costs.capexPreview(h.project());
    assert.equal(preview.gross,total);
    assert.equal(preview.budgetGross,total-200);
    assert.deepEqual(preview.rows.map(row=>row.boq_row??row.label),mode==='full'?['Survey',15,21]:['Survey',15]);
    h.click('Retrieve from BoQ');
    assert.ok(h.button(label).disabled);
  }
});
