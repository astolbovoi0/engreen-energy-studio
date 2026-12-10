import test from 'node:test';
import assert from 'node:assert/strict';
import seed from '../public/defaults.json' with {type:'json'};
import spec from '../public/schema.json' with {type:'json'};
import {freshProject,issuesFor,prepareInputs} from '../app/workflow.ts';
import {makeSnapshot,restoreSnapshot,projectSignature} from '../app/project-state.ts';
import {capexPreview,blankCostLine} from '../app/capex-lines.ts';
import {reportingEntry} from '../app/currency-inputs.ts';

function project(){
  const p=freshProject(seed);
  Object.assign(p.settings,{base_currency:'EUR',display_currency:'EUR',capex_grid:0,capex_pv:100,capex_other:50});
  p.configuration.components.pv=true;
  p.components.pv.fixed=10;
  p.capex_lines=[];
  return p;
}
function row(label,rate,component='other',basis='fixed',quantity=1){
  return {...blankCostLine(),label,rate,component,basis,quantity};
}
test('active contributions add to prior prices, irrespective of row order',()=>{
  const p=project();
  assert.equal(capexPreview(p).gross,1050);
  p.capex_lines=[row('A',10,'pv','percent'),row('B',5,'other','percent'),row('C',5,'pv','unit'),row('D',20,'other','fixed',2),{...blankCostLine(),enabled:false}];
  const calc=capexPreview(p);
  assert.deepEqual(calc.lines.map(x=>x.cost),[105,57,50,40,0]);
  assert.equal(calc.additions,252);
  assert.equal(calc.gross,1302);
  p.capex_lines.reverse();
  assert.equal(capexPreview(p).gross,1302);
  assert.deepEqual(prepareInputs(p).capex_lines,p.capex_lines);
  assert.deepEqual(restoreSnapshot(makeSnapshot(p,undefined,undefined,{tab:'Investment costs'})).project.capex_lines,p.capex_lines);
});
test('a pure list is valid with zero base prices, blanks are not silently zero',()=>{
  const p=project();p.settings.capex_pv=null;p.settings.capex_other=0;
  p.capex_lines=[row('A',22.25),row('B',4.5,'other','fixed',3)];
  assert.equal(capexPreview(p).gross,null);
  p.settings.capex_pv=0;
  assert.equal(capexPreview(p).gross,35.75);
  p.capex_lines[0].rate=null;
  assert.equal(capexPreview(p).gross,null);
  assert.deepEqual(issuesFor(p,'Investment costs',spec,{}).map(x=>x.path),['capex_lines.0.rate']);
  p.capex_lines[0].enabled=false;
  assert.equal(capexPreview(p).gross,13.5);
  assert.deepEqual(issuesFor(p,'Investment costs',spec,{}),[]);
  p.capex_lines.push(blankCostLine());
  assert.deepEqual(issuesFor(p,'Investment costs',spec,{}).map(x=>x.path),['capex_lines.2.label','capex_lines.2.rate']);
  p.settings.investment_mode='Detailed BoQ';
  assert.deepEqual(issuesFor(p,'Investment costs',spec,{}),[]);
});
test('component items use additional sizes, including both optimization endpoints',()=>{
  const p=project();
  p.capex_lines=[row('A',10,'pv','unit'),row('B',100,'pv'),row('C',20)];
  Object.assign(p.settings,{use_bau:true,retain_bau_sizes:true});
  p.configuration.bau_components.pv=true;
  p.bau_components.pv.fixed=10;
  assert.equal(capexPreview(p).gross,70);
  p.settings.study='Optimize';
  Object.assign(p.components.pv,{optimize:true,min:0,max:5});
  assert.equal(capexPreview(p,'min').gross,70);
  assert.equal(capexPreview(p,'max').gross,720);
});
test('currency changes only scale money, and the preview and output agree',()=>{
  const p=project();
  p.currency_inputs={groups:{pv:'USD'},rates:{USD:{base:'EUR',rate:0.8,date:'2026-01-01',source:'test'}}};
  p.capex_lines=[row('A',10,'pv','unit'),row('B',5,'pv','percent')];
  const calc=capexPreview(p);
  assert.equal(calc.gross,995);
  const boq={base_gross:calc.baseTotal,gross:calc.gross,capex_lines:p.capex_lines.map((line,i)=>({...line,...calc.lines[i]}))};
  const entry=reportingEntry({inputs:p,result:{boq}},{base_currency:'EUR',display_currency:'GBP',fx_rate:0.5});
  assert.equal(entry.result.boq.gross,497.5);
  assert.equal(entry.result.boq.base_gross,425);
  assert.deepEqual(entry.result.boq.capex_lines.map(x=>[x.rate,x.quantity,x.cost]),[[5,10,50],[5,450,22.5]]);
  assert.equal(p.capex_lines[0].rate,10);
  delete p.currency_inputs.rates.USD;
  assert.equal(capexPreview(p).gross,null);
});

test('a cost edit invalidates older results and corrupt rows cannot crash the editor',()=>{
  const p=project();p.capex_lines=[row('A',5)];
  const sig=projectSignature(p);
  p.capex_lines[0].rate=10;
  assert.notEqual(projectSignature(p),sig);
  assert.throws(()=>restoreSnapshot({...p,capex_lines:[null]}),/CAPEX item/);
});
