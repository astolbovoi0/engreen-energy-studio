import test from 'node:test';
import assert from 'node:assert/strict';
import {npvDrivers} from '../app/sensitivity-drivers.ts';
import {reportingResult} from '../app/currency-inputs.ts';

function schedule(net_capex=0,npv=0,first={},second={}){
  const amounts={grid_cost:0,diesel_cost:0,om:0,revenue:0,replacement:0,residual:0,unserved_cost:0};
  return {net_capex,npv,years:[
    {...amounts,year:1,factor:.5,...first},{...amounts,year:2,factor:.25,...second}
  ]};
}
function entry(project=schedule(),bau=schedule()){
  return {inputs:{settings:{base_currency:'USD',life:2}},result:{npv_basis:'Versus BAU',financial:project},bau:{financial:bau}};
}
const example=()=>entry(
  schedule(20,-31,{grid_cost:10,om:4},{revenue:20,diesel_cost:20,replacement:20,residual:4}),
  schedule(8,-40,{grid_cost:50,om:8,unserved_cost:6},{revenue:4,diesel_cost:4})
);

test('discounted project versus own BAU reconciles to the economic NPV change in either direction',()=>{
  const a=entry(),b=example(),before=structuredClone(b);
  const changes=npvDrivers(a,b);
  assert.deepEqual(Object.fromEntries(changes.map(r=>[r.label,r.delta])),{
    'Grid purchase savings':20,'Net investment':-12,Replacements:-5,'Fuel savings':-4,
    Revenues:4,'Unserved energy valuation':3,'Maintenance savings':2,'Residual value':1
  });
  assert.deepEqual(changes.map(r=>Math.abs(r.delta)),[20,12,5,4,4,3,2,1]);
  assert.equal(changes.reduce((v,r)=>v+r.delta,0),9);
  assert.deepEqual(npvDrivers(b,a),changes.map(r=>({...r,delta:-r.delta})));
  assert.ok(npvDrivers(a,a).every(r=>r.delta===0));
  assert.deepEqual(b,before);
});

test('uses the reporting currency once and discounts each scenario on its own schedule',()=>{
  const a=entry(schedule(0,-5,{grid_cost:10})),b=entry(schedule(0,-8,{grid_cost:10,factor:.8}),schedule(0,0,{factor:.8}));
  const {results}=reportingResult({project:{settings:{base_currency:'USD',display_currency:'ZAR',fx_rate:2}},results:[a,b]});
  assert.deepEqual(npvDrivers(...results)[0],{label:'Grid purchase savings',delta:-6});
});

test('incomplete or inconsistent schedules and incomparable amounts produce no attribution',()=>{
  for(const damage of [
    b=>delete b.bau,b=>b.result.npv_basis='Absolute',b=>b.inputs.settings.base_currency='EUR',
    b=>b.inputs.settings.life=3,b=>b.bau.financial.years.pop(),b=>b.result.financial.years[1].year=1,
    b=>b.result.financial.years[0].factor=0,b=>b.bau.financial.years[0].factor=.9,
    b=>b.result.financial.net_capex=NaN,b=>b.bau.financial.years[1].om=null,
    b=>b.result.financial.years[0].diesel_cost=Infinity,b=>b.result.financial.npv+=.02,
    b=>{b.result.financial.npv+=.008;b.bau.financial.npv-=.008;}
  ]){
    const b=example();
    damage(b);
    assert.equal(npvDrivers(entry(),b),null,String(damage));
  }
});
