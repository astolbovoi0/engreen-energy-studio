import test from 'node:test';
import assert from 'node:assert/strict';
import {trackLinkedInputs,linkedChanges} from '../app/project-state.ts';

const project=()=>({settings:{base_currency:'EUR',display_currency:'USD',fx_rate:2,fx_date:'2027-01-01',fx_source:'Manual USD rate',pv_mode:'No PV'},profiles:[],sources:[]});

test('typing a reporting currency retains the previous quotation until explicitly reviewed',()=>{
  let p=project();
  for(const display_currency of ['','G','GB']){
    p=trackLinkedInputs(p,{...p,settings:{...p.settings,display_currency}});
    assert.equal(linkedChanges(p).length,0,'An incomplete code should not show a premature dependency warning.');
  }
  p=trackLinkedInputs(p,{...p,settings:{...p.settings,display_currency:'GBP'}});
  const issues=linkedChanges(p);
  assert.equal(issues.length,1,'Typing three characters must not silently reuse the USD rate for GBP.');
  assert.equal(issues[0].status,'pending');
  assert.deepEqual(issues[0].before,{base:'EUR',target:'USD'});
  assert.deepEqual(issues[0].after,{base:'EUR',target:'GBP'});
  assert.equal(p.settings.fx_rate,2,'The earlier assumption remains available for an explicit keep/update decision.');
});

test('typing a calculation currency also retains the original exchange-rate pair',()=>{
  let p=project();
  for(const base_currency of ['Z','ZA','ZAR'])p=trackLinkedInputs(p,{...p,settings:{...p.settings,base_currency}});
  const issue=linkedChanges(p)[0];
  assert.ok(issue,'Changing the calculation currency requires reviewing an existing reporting rate.');
  assert.equal(issue.status,'pending');
  assert.deepEqual(issue.before,{base:'EUR',target:'USD'});
  assert.deepEqual(issue.after,{base:'ZAR',target:'USD'});
});

test('an unfinished new project does not fabricate a previous FX quotation',()=>{
  let p={settings:{base_currency:'',display_currency:'',fx_rate:null,pv_mode:'No PV'},profiles:[],sources:[]};
  for(const base_currency of ['E','EU','EUR'])p=trackLinkedInputs(p,{...p,settings:{...p.settings,base_currency}});
  for(const display_currency of ['U','US','USD'])p=trackLinkedInputs(p,{...p,settings:{...p.settings,display_currency}});
  assert.deepEqual(linkedChanges(p),[]);
  assert.equal(p.settings.fx_rate,null);
});
