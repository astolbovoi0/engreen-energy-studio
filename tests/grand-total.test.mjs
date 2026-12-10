import test from 'node:test';
import assert from 'node:assert/strict';
import {applyGrandTotal, interpolationIssue, planGrandTotal} from '../app/grand-total.ts';
import {criticalReserveRequirement} from '../app/operating-assumptions.ts';

function project(step=1, n=2){
  const profiles=[];
  for(let i=0;i<n;i++){
    const timestamp=new Date(Date.UTC(2026,0,1)+i*step*3600000).toISOString().slice(0,16);
    const common={pv_capacity_factor:.3,grid_available:i%2};
    profiles.push({profile:'First',timestamp,load_kW:i%2?0:12,priority_load_kW:i%2?0:4,_row:i+2,...common},
                  {profile:'Last',timestamp:timestamp.replace('2026','2030'),load_kWh:(i%2?8:4)*step,priority_load_kW:2,...common});
  }
  return {profiles,settings:{life:20,step,inputs_reviewed:true,priority_mode:'All',rte:1,startup_hours:1/12,load_margin:0,distribution_loss:0},
    years:Array.from({length:20},(_,i)=>({year:i+1,profile:'First',revenue_multiplier:i+1})),
    sources:[{file:'example.xlsx'}],annual_custom_fields:['revenue_multiplier'],
    demand_plan:{basis:'Percent',categories:[{name:'HH',users:[3,7,9,11,13],energy:[100],tariff:[.4,.5,.6,.7,.8,.9],fee:[1]}]}};
}
const preview=p=>planGrandTotal(p,'First','Last');
const apply=p=>applyGrandTotal(p,'First','Last');
const rows=(q,j)=>q.profiles.filter(row=>row.profile===q.grand_total.names[j-1]);

for(const step of [.25,.5,1]){
  test('Per-interval demand in kW and kWh, '+step*60+' min',()=>{
    const p=project(step),original=structuredClone(p);
    const plan=preview(p);
    assert.equal(plan.step,step);
    assert.equal(plan.intervals,2);
    assert.deepEqual(plan.years.map(y=>y.energy),Array(5).fill(12*step));
    assert.deepEqual(plan.years.map(y=>y.peak),[12,10,8,6,8]);
    const q=apply(p);
    assert.deepEqual(q.grand_total.names,plan.years.map(y=>y.name));
    assert.deepEqual(q.years.map(y=>y.profile),[...q.grand_total.names,...Array(15).fill('Last')]);
    assert.equal(q.settings.growth_enabled,true);
    assert.equal(q.settings.inputs_reviewed,false);
    assert.equal(criticalReserveRequirement(q).peak,8);
    assert.deepEqual(q.annual_custom_fields,['revenue_multiplier','profile']);
    assert.deepEqual(q.sources,p.sources);
    assert.deepEqual(q.demand_plan,p.demand_plan);
    assert.deepEqual(q.years.map(y=>y.revenue_multiplier),p.years.map(y=>y.revenue_multiplier));
    assert.deepEqual(q.profiles.slice(0,p.profiles.length),original.profiles);
    assert.deepEqual(rows(q,3).map(r=>r.load_kW),[8,4]);
    assert.deepEqual(rows(q,3).map(r=>r.priority_load_kW),[3,1]);
    for(const row of rows(q,3)){
      assert.ok(row.timestamp.startsWith('2026'));
      assert.ok(!('_row' in row || 'load_kWh' in row));
    }
    assert.equal(interpolationIssue(q),null);
    assert.deepEqual(p,original);
  });
}

test('Full year at 15 min retains every interval and the source energy',()=>{
  const p=project(.25,35040);
  for(const r of p.profiles)delete r.priority_load_kW;
  const plan=preview(p),q=apply(p);
  assert.deepEqual(plan.warnings,[]);
  assert.equal(plan.years[2].energy,6*8760);
  assert.equal(q.profiles.length,35040*5);
  assert.equal(rows(q,4).at(-1).timestamp,'2026-12-31T23:45');
  assert.equal(interpolationIssue(q),null);
});

test('Keep unrelated profiles and same-calendar data. Never interpolate grid and solar',()=>{
  const p=project();
  p.profiles.push({profile:'Grand Total · Year 2',load_kW:90});
  p.profiles[1].grid_price=.35;
  p.profiles[0].grid_price=.42;
  p.profiles[1].irradiance_W_m2=100;
  const plan=preview(p);
  assert.match(plan.warnings.join(' '),/grid purchases/);
  assert.match(plan.warnings.join(' '),/irradiance/);
  const q=apply(p);
  assert.equal(q.profiles[4].load_kW,90);
  assert.notEqual(q.grand_total.names[1],q.profiles[4].profile);
  const row=rows(q,2)[0];
  assert.equal(row.grid_available,0);
  assert.equal(row.pv_capacity_factor,.3);
  assert.equal(row.grid_price,undefined);
  assert.equal(row.irradiance_W_m2,undefined);
  row.grid_price=.23;
  row.pv_capacity_factor=.1;
  assert.equal(interpolationIssue(q),null);
  assert.deepEqual(apply(q),q);
  rows(q,1)[0].load_kW=16;
  assert.match(interpolationIssue(q),/year 2/);
  const updated=apply(q);
  assert.equal(rows(updated,2)[0].load_kW,13);
  assert.equal(rows(updated,2)[0].grid_price,.23);
  assert.equal(rows(updated,2)[0].pv_capacity_factor,.1);
  assert.equal(interpolationIssue(updated),null);
  rows(updated,4)[0].load_kW+=1;
  assert.match(interpolationIssue(updated),/year 4/);
  updated.years[19].profile='First';
  assert.match(interpolationIssue(updated),/assignments/);
  delete updated.grand_total;
  assert.equal(interpolationIssue(updated),null);
});

test('Stop before replacing unrelated data after a calendar change',()=>{
  const q=apply(project());
  for(const j of [1,5])for(const row of rows(q,j))row.timestamp=row.timestamp.replace('-01-01','-01-02');
  assert.throws(()=>apply(q),/misalign/);
});

test('Reject mismatched calendars, missing and invalid demand, ambiguous units and priority',()=>{
  function invalid(edit,expected){
    const p=project();
    edit(p,p.profiles);
    assert.throws(()=>preview(p),expected);
  }
  invalid(p=>p.years.splice(4),/five operating years/);
  invalid(p=>p.settings.step=.2,/15, 30/);
  invalid(p=>p.settings.step=.5,/incorrect time step/);
  invalid((p,r)=>r.pop(),/different interval counts/);
  invalid((p,r)=>r[3].timestamp=r[1].timestamp,/duplicate/);
  invalid((p,r)=>r[3].timestamp='2030-01-01T02:00',/Gap/);
  invalid((p,r)=>r[1].timestamp='2030-01-02T00:00',/must match/);
  invalid((p,r)=>r[1].timestamp='2030-02-29T00:00',/dates and times/);
  invalid((p,r)=>['2028-02-28T23:00','2030-02-28T23:00','2028-02-29T00:00','2030-03-01T00:00'].forEach((ts,i)=>r[i].timestamp=ts),/29 February/);
  invalid((p,r)=>delete r[0].load_kW,/non-negative/);
  invalid((p,r)=>r[0].load_kW=NaN,/non-negative/);
  invalid((p,r)=>r[0].load_kW=-1,/non-negative/);
  invalid((p,r)=>r[0].load_kWh=11,/disagree/);
  invalid((p,r)=>r[0].priority_load_kW=13,/Priority/);
  invalid((p,r)=>delete r[0].priority_load_kW,/priority demand/);
  invalid((p,r)=>{r[0].load_kW=0;r[0].priority_load_kW=0},/positive total/);
  assert.throws(()=>planGrandTotal(project(),'First','First'),/different source/);
});

test('Growth follows endpoint kWh even with numeric strings and independent customer counts',()=>{
  const p=project(.5);
  p.profiles[0].load_kW='4';
  p.profiles[1].load_kWh='6';
  p.profiles[3].load_kWh='4';
  assert.deepEqual(preview(p).years.map(y=>y.energy),[2,4,6,8,10]);
  p.demand_plan.categories[0].users=[5,50,500,5000,50000];
  const q=apply(p);
  assert.deepEqual(rows(q,3).map(row=>row.load_kW),[8,4]);
  assert.equal(interpolationIssue(q),null);
});
