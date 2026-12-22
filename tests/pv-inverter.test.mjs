import test from 'node:test';
import assert from 'node:assert/strict';
import seed from '../public/defaults.json' with {type:'json'};
import spec from '../public/schema.json' with {type:'json'};
import {freshProject,issuesFor,prepareInputs} from '../app/workflow.ts';
import {projectSignature} from '../app/project-state.ts';
import {boqSizes} from '../app/boq-project.ts';
import {blankCostLine,capexPreview} from '../app/capex-lines.ts';
import {dispatchChannels,availableChannels} from '../app/chart-series.ts';

function project(){
  const p=freshProject(seed);
  Object.assign(p.settings,{base_currency:'EUR',display_currency:'EUR',capex_grid:0,capex_pv:100,capex_other:50,study:'Simulate'});
  p.configuration.components.pv=true;
  p.components.pv.fixed=10;
  return p;
}

test('blank rating preserves legacy results and only project PV needs a positive rating',()=>{
  const p=project(),before=projectSignature(p);
  const issue=()=>issuesFor(p,'Components',spec,{}).some(i=>i.path==='settings.pv_inverter_kw');
  p.settings.pv_inverter_kw=null;
  assert.equal(issue(),false);
  assert.equal(projectSignature(p),before);
  for(const invalid of [-1,0,Infinity,true]){p.settings.pv_inverter_kw=invalid;assert.equal(issue(),true);}
  p.settings.pv_inverter_kw=8;
  assert.equal(issue(),false);
  assert.notEqual(projectSignature(p),before);
  assert.equal(prepareInputs(p).settings.pv_inverter_kw,8);
  p.configuration.components.pv=false;
  p.settings.use_bau=true;
  p.configuration.bau_components.pv=true;
  p.settings.pv_inverter_kw=-1;
  assert.equal(issue(),false);
  assert.equal(prepareInputs(p).settings.pv_inverter_kw,undefined);
});

test('only inverter row 23 has an AC quantity, independent of DC capacity and manual prices',()=>{
  const p=project();
  p.settings.pv_inverter_kw=8;
  const line={...blankCostLine(),label:'PV inverter',component:'pv',basis:'unit',rate:5};
  p.capex_lines=[{...line,boq_row:23},{...line,id:'manual',label:'Module installation'}];
  assert.deepEqual(capexPreview(p).lines.map(row=>row.cost),[40,50]);
  assert.equal(capexPreview(p).gross,1140);
  for(const dc of [0,5,10,20]){
    const copied=boqSizes(p,{new_sizes:{pv:dc}});
    assert.deepEqual([copied[21],copied[22],copied[23]],[dc,dc,dc>0?8:0]);
  }
});

test('clipping is an optional channel, separate from surplus curtailment',()=>{
  const keys=sample=>availableChannels(dispatchChannels(),sample,{pv:true}).map(v=>v.key);
  assert.deepEqual(keys({curtail:1}),['curtail']);
  assert.deepEqual(keys({pv_clipping:0,curtail:1}),['pv_clipping','curtail']);
});
