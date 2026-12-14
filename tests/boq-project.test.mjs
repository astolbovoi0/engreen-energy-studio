import test from 'node:test';
import assert from 'node:assert/strict';
import seed from '../public/defaults.json' with {type:'json'};
import {freshProject} from '../app/workflow.ts';
import {trackLinkedInputs} from '../app/project-state.ts';
import {boqSizes,hydrateBoq,initialBoq,withBoqSizes} from '../app/boq-project.ts';
import {calculateBoq} from '../app/boq-document.ts';

function project(){
  const p=freshProject(seed);
  Object.assign(p.settings,{name:'Study',location:'Site',base_currency:'USD',display_currency:'ZAR',fx_rate:18,fx_source:'Manual'});
  p.configuration.components={pv:true,battery:true,diesel:true};
  return p;
}

test('the document copies a confirmed header without inheriting project prices or an obsolete rate',()=>{
  const p=project();
  p.boq_rates[21]=300;
  p.settings.capex_pv=400;
  const draft=initialBoq(p);
  assert.deepEqual(draft.enabledSections,[]);
  assert.deepEqual([draft.title,draft.location,draft.base,draft.second,draft.fx],['Study','Site','USD','ZAR',18]);
  assert.ok(Object.values(draft.lines).every(row=>row.rate===0));
  const changed=trackLinkedInputs(p,{...p,settings:{...p.settings,display_currency:'GBP'}});
  assert.equal(initialBoq(changed).fx,null);
  p.settings.display_currency='USD';
  assert.equal(initialBoq(p).second,'');
  assert.equal(initialBoq(p).fx,null);
  assert.equal(initialBoq(freshProject(seed)).base,'');
});

test('saved edits including blanks and zeroes survive a round trip without picking up a new FX rate',()=>{
  const p=project(),draft=initialBoq(p);
  draft.title='';
  draft.lines[15]={qty:0,rate:0,description:'Permit',unit:'each'};
  draft.lines[21].rate=null;
  draft.fx=null;
  draft.spares=0;
  p.settings.base_currency='EUR';
  assert.deepEqual(hydrateBoq(JSON.parse(JSON.stringify(draft)),p),draft);
  const partial=hydrateBoq({base:'CAD',lines:{21:{qty:true,rate:[],description:{}},999:{qty:5}}},p);
  assert.equal(partial.fx,null);
  assert.equal(partial.lines[21].qty,null);
  assert.equal(partial.lines[21].rate,null);
  assert.equal(typeof partial.lines[21].description,'string');
  assert.equal(partial.lines[999],undefined);
  assert.ok(calculateBoq(partial).errors.length>0);
});

test('fixed capacities only supply new purchases, never search bounds, missing references or inactive equipment',()=>{
  const p=project();
  Object.assign(p.settings,{use_bau:true,retain_bau_sizes:true,diesel_pf:.8});
  p.configuration.bau_components={pv:true,battery:true,diesel:true};
  p.bau_components.pv.fixed=65;
  p.bau_components.battery.fixed=200;
  p.bau_components.diesel.fixed=100;
  p.components.pv.fixed=100;
  p.components.battery.fixed=200;
  p.components.diesel.fixed=120;
  assert.deepEqual(boqSizes(p),{21:35,22:35,23:35,25:0,28:25});
  p.settings.study='Optimize';
  Object.assign(p.components.pv,{min:2,max:420,optimize:true});
  p.components.battery.optimize=false;
  p.bau_components.battery.fixed=null;
  assert.deepEqual(boqSizes(p),{28:25});
  p.settings.diesel_pf=0;
  assert.deepEqual(boqSizes(p),{});
  p.settings.diesel_pf=.8;
  p.configuration.components.diesel=false;
  assert.deepEqual(boqSizes(p),{});
});

test('selected scenario uses new capacities and its own generator power factor, preserving prices and other quantities',()=>{
  const p=project(),draft=initialBoq(p);
  p.settings.diesel_pf=.8;
  const entry={inputs:{settings:{diesel_pf:.9}},result:{
    new_sizes:{pv:5,battery:50,diesel:90},total_sizes:{pv:70,battery:200,diesel:180}
  }};
  draft.lines[21].rate=100;
  draft.lines[26].qty=10;
  draft.lines[26].rate=2;
  draft.enabledSections=['A.2','C.1'];
  const previous=structuredClone(draft);
  const sizes=boqSizes(p,entry);
  assert.deepEqual(sizes,{21:5,22:5,23:5,25:50,28:100});
  const next=withBoqSizes(draft,{...sizes,26:20});
  assert.deepEqual(draft,previous);
  assert.equal(next.lines[26].qty,10);
  const {rows,errors}=calculateBoq(next);
  assert.deepEqual(errors,[]);
  assert.equal(rows[105].total,530);
  assert.equal(rows[105].converted,9540);
});
