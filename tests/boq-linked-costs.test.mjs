import assert from 'node:assert/strict';
import test from 'node:test';
import {execFileSync} from 'node:child_process';
import {newBoqDraft,calculateBoq} from '../app/boq-document.ts';
import {selectCostSource} from '../app/investment.ts';
import {prepareInputs,issuesFor} from '../app/workflow.ts';
import {capexPreview} from '../app/capex-lines.ts';
import {projectSignature,makeSnapshot,restoreSnapshot} from '../app/project-state.ts';
import spec from '../public/schema.json' with {type:'json'};

const engine=(src,data)=>JSON.parse(execFileSync('python',['-c',
  'import json,sys;sys.path.insert(0,"tests");from test_sizing_search import project,run,model;'+src],
  {input:JSON.stringify(data),encoding:'utf8'}));
const initial=engine('print(json.dumps(project()))',{});
function sample(){
  const p=structuredClone(initial),d=newBoqDraft();
  Object.assign(p.settings,{base_currency:'EUR',display_currency:'EUR',fx_rate:1});
  Object.assign(d,{base:'EUR',second:'USD',fx:1.2,enabledSections:['A.1','A.2','C.1','D']});
  p.boq_document=d;
  for(const [row,rate] of [[15,750],[21,70],[22,20],[23,10],[25,25],[98,90]])d.lines[row].rate=rate;
  for(const id of [21,22,23,25])d.lines[id].qty=5;
  for(const [id,pct] of [[99,2],[100,4],[101,15],[102,7]])d.lines[id].qty=pct;
  p.boq_choices={15:{include_in_budget:false}};
  p.scenarios[0].budget_mode='Shared';
  p.scenarios[0].total_budget=400;
  return p;
}

test('workbook quantity is illustrative while equipment rates and fees reprice every candidate',()=>{
  const p=selectCostSource(sample(),'full');
  const preview=capexPreview(p);
  assert.deepEqual(preview.linkIssues,[]);
  assert.equal(preview.baseTotal,0);
  assert.ok(Math.abs(preview.gross-calculateBoq(p.boq_document).rows[105].total)<1e-8);
  assert.equal(preview.gross-preview.budgetGross,750);
  p.boq_document.lines[21].qty=999;
  assert.equal(capexPreview(p).gross,preview.gross);
  p.boq_document.lines[21].rate=140;
  assert.ok(capexPreview(p).gross>preview.gross);
  assert.equal(prepareInputs(p).settings.capex_pv,0);
  assert.equal(p.settings.capex_pv,100);
});
test('mixed costs skip quoted equipment and preserve budget choices when repriced or switched',()=>{
  const p=selectCostSource(sample(),'extras');
  const preview=capexPreview(p);
  assert.ok(!preview.rows.some(l=>[21,22,23,24,25,28].includes(l.boq_row)));
  assert.equal(preview.baseTotal,675);
  assert.equal(preview.gross-preview.budgetGross,750);
  const sig=projectSignature(p);
  p.boq_document.lines[15].rate=800;
  assert.notEqual(projectSignature(p),sig);
  const saved=restoreSnapshot(makeSnapshot(p)).project;
  assert.equal(capexPreview(saved).gross-capexPreview(saved).budgetGross,800);
  const again=prepareInputs(prepareInputs(saved));
  assert.equal(again.capex_lines.filter(l=>l.boq_row===15).length,1);
  const standalone=selectCostSource(saved,'standalone');
  assert.equal(capexPreview(standalone).gross,675);
  const original=projectSignature(standalone);
  standalone.boq_document.lines[15].rate=900;
  assert.equal(projectSignature(standalone),original);
  assert.equal(capexPreview(selectCostSource(standalone,'extras')).gross-
    capexPreview(selectCostSource(standalone,'extras')).budgetGross,900);
});
test('both optimizer variants and the client preview agree with the shared Python calculation',()=>{
  for(const mode of ['standalone','extras','full']){
    const p=selectCostSource(sample(),mode);
    p.settings.inputs_reviewed=true;
    const output=engine('p=json.load(sys.stdin);print(json.dumps([[x["result"]["sizes"],x["result"]["boq"]["gross"],x["result"]["boq"]["budget_gross"]] for x in run(p)["results"]]))',prepareInputs(p));
    assert.equal(output.length,2);
    assert.ok(output[0][2]<=400);
    for(const [sizes,total,counted] of output){
      for(const key of ['pv','battery'])p.components[key].max=sizes[key];
      const preview=capexPreview(p);
      assert.ok(Math.abs(preview.gross-total)<1e-7,mode+' total');
      assert.ok(Math.abs(preview.budgetGross-counted)<1e-7,mode+' budget');
    }
  }
});
test('incomplete prices and invalid currencies are visible before running',()=>{
  const p=selectCostSource(sample(),'full'),d=p.boq_document;
  const messages=()=>issuesFor(p,'Investment costs',spec,{}).map(i=>i.message).join(' ');
  d.base='USD';d.second='EUR';d.fx=2;
  assert.equal(capexPreview(p).rows.find(l=>l.boq_row===21).rate,140);
  d.fx=null;assert.match(messages(),/currency/);
  d.base='EUR';d.lines[25].rate=0;
  assert.match(messages(),/BESS/);
  d.lines[25].rate=20;d.lines[21].unit='box';
  assert.match(messages(),/unit price/);
});
