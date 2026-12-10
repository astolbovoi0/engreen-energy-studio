import test from 'node:test';
import assert from 'node:assert/strict';
import {applyGrandTotal, interpolationIssue, planGrandTotal} from '../app/grand-total.ts';
import {criticalReserveRequirement} from '../app/operating-assumptions.ts';

function project(step=1,n=8760/step){
  const profiles=[];
  for(let i=0;i<n;i++){
    const timestamp=new Date(Date.UTC(2026,0,1)+i*step*3600000).toISOString().slice(0,16);
    const common={pv_capacity_factor:.3,grid_available:i%2};
    profiles.push({profile:'First',timestamp,load_kW:i%2?0:12,priority_load_kW:i%2?0:4,_row:i+2,...common},
                  {profile:'Last',timestamp:timestamp.replace('2026','2030'),load_kWh:(i%2?8:4)*step,priority_load_kW:2,...common});
  }
  return {profiles,settings:{life:20,step,period_mode:'Full year',inputs_reviewed:true,priority_mode:'All',rte:1,startup_hours:1/12,load_margin:0,distribution_loss:0},
    years:Array.from({length:20},(_,i)=>({year:i+1,profile:'First',revenue_multiplier:i+1})),
    sources:[{file:'example.xlsx'}],annual_custom_fields:['revenue_multiplier'],
    demand_plan:{basis:'Percent',categories:[{name:'HH',users:[3,7,9,11,13],energy:[100],tariff:[.4,.5,.6,.7,.8,.9],fee:[1]}]}};
}
const preview=(p,middle)=>planGrandTotal(p,'First','Last',middle);
const apply=(p,middle)=>applyGrandTotal(p,'First','Last',middle);
const rows=(q,j)=>q.profiles.filter(row=>row.profile===q.grand_total.names[j-1]);
function supply(p,name,load,attributes={}){
  const input=p.profiles.filter(row=>row.profile==='First').map(row=>({...row,profile:name,load_kW:load,...attributes}));
  p.profiles.push(...input);
  return input;
}

for(const step of [.25,.5,1]){
  test('Full year of interval demand in kW and kWh, '+step*60+' min',()=>{
    const p=project(step),plan=preview(p),q=apply(p);
    assert.equal(plan.step,step);
    assert.equal(plan.intervals,8760/step);
    assert.deepEqual(plan.warnings,[]);
    assert.deepEqual(plan.years.map(y=>y.energy),Array(5).fill(6*8760));
    assert.deepEqual(plan.years.map(y=>y.peak),[12,10,8,6,8]);
    assert.deepEqual(q.grand_total.names,plan.years.map(y=>y.name));
    assert.deepEqual(q.grand_total.supplied,[true,false,false,false,true]);
    assert.deepEqual(q.years.map(y=>y.profile),[...q.grand_total.names,...Array(15).fill('Last')]);
    assert.equal(q.settings.growth_enabled,true);
    assert.equal(q.settings.inputs_reviewed,false);
    assert.equal(criticalReserveRequirement(q).peak,8);
    assert.deepEqual(q.annual_custom_fields,['revenue_multiplier','profile']);
    assert.deepEqual(q.sources,p.sources);
    assert.deepEqual(q.demand_plan,p.demand_plan);
    assert.deepEqual(q.years.map(y=>y.revenue_multiplier),p.years.map(y=>y.revenue_multiplier));
    assert.equal(p.profiles.length,2*8760/step);
    assert.equal(q.profiles.length,5*8760/step);
    assert.ok(p.profiles.every((r,j)=>r===q.profiles[j]));
    const three=rows(q,3);
    assert.deepEqual(three.slice(0,2).map(r=>r.load_kW),[8,4]);
    assert.deepEqual(three.slice(0,2).map(r=>r.priority_load_kW),[3,1]);
    assert.equal(three.at(-1).timestamp,step===.25?'2026-12-31T23:45':step===.5?'2026-12-31T23:30':'2026-12-31T23:00');
    assert.ok(!('_row' in three[0] || 'load_kWh' in three[0]));
    assert.equal(interpolationIssue(q),null);
  });
}

test('A supplied year 3 is preserved and becomes the anchor on both sides',()=>{
  const p=project();
  const supplied=supply(p,'Actual 3',20,{priority_load_kW:6});
  const middle=[null,'Actual 3',null],plan=preview(p,middle),q=apply(p,middle);
  assert.deepEqual(plan.supplied,[true,false,true,false,true]);
  assert.deepEqual(plan.years.map(y=>[y.from,y.to]),[[1,1],[1,3],[3,3],[3,5],[5,5]]);
  assert.deepEqual(plan.years.map(y=>y.energy),[6,13,20,13,6].map(n=>n*8760));
  assert.deepEqual(plan.years.map(y=>y.peak),[12,16,20,14,8]);
  assert.ok(rows(q,3).every((r,j)=>r===supplied[j]));
  assert.deepEqual(rows(q,2).slice(0,2).map(r=>r.load_kW),[16,10]);
  assert.deepEqual(rows(q,4).slice(0,2).map(r=>r.load_kW),[12,14]);
  assert.deepEqual(rows(q,2).slice(0,2).map(r=>r.priority_load_kW),[5,3]);
  assert.equal(interpolationIssue(q),null);
  supplied[0].load_kW=26;
  assert.match(interpolationIssue(q),/year 2/);
  const refreshed=apply(q);
  assert.equal(rows(refreshed,2)[0].load_kW,19);
  assert.equal(rows(refreshed,4)[0].load_kW,15);
  assert.equal(rows(refreshed,3)[0],supplied[0]);
  assert.equal(interpolationIssue(refreshed),null);
});

test('Multiple optional inputs only fill gaps and unmatched price series are not blended',()=>{
  const p=project();
  supply(p,'Actual 2',16,{grid_price:.2});
  supply(p,'Actual 4',8,{grid_price:.2});
  const q=apply(p,['Actual 2',null,'Actual 4']);
  assert.deepEqual(q.grand_total.supplied,[true,true,false,true,true]);
  assert.equal(rows(q,3)[0].load_kW,12);
  assert.equal(rows(q,3)[0].grid_price,.2);
  assert.equal(interpolationIssue(q),null);
  const left=preview(p,['Actual 2',null,null]);
  assert.deepEqual(left.years.map(y=>[y.from,y.to]),[[1,1],[2,2],[2,5],[2,5],[5,5]]);
  assert.ok(Math.abs(left.years[2].energy-(16*2+6)*8760/3)<1e-6);
  assert.match(left.warnings.join(' '),/grid purchases/);
  const right=preview(p,[null,null,'Actual 4']);
  assert.deepEqual(right.years.map(y=>[y.from,y.to]),[[1,1],[1,4],[1,4],[4,4],[5,5]]);
  assert.ok(Math.abs(right.years[2].energy-(6+8*2)*8760/3)<1e-6);
});

test('All five annual inputs skip interpolation, including after an independent source edit',()=>{
  const p=project();
  supply(p,'Two',16,{grid_price:.2});
  supply(p,'Three',34,{grid_price:.4});
  supply(p,'Four',9,{grid_price:.6});
  const middle=['Two','Three','Four'],q=apply(p,middle);
  assert.deepEqual(q.grand_total.supplied,Array(5).fill(true));
  assert.equal(q.profiles.length,p.profiles.length);
  assert.ok(p.profiles.every((row,i)=>row===q.profiles[i]));
  rows(q,3)[0].load_kW=42;
  assert.equal(interpolationIssue(q),null);
  assert.deepEqual(preview(q).warnings,[]);
  assert.deepEqual(preview(q).years.map(y=>y.peak),[12,16,42,9,8]);
});

test('Switch between imported and interpolated years without deleting original inputs',()=>{
  const p=project();
  const supplied=supply(p,'Grand Total · Year 3',26);
  const q=apply(p,[null,supplied[0].profile,null]);
  const latest=apply(q,[null,null,null]);
  assert.notEqual(latest.grand_total.names[2],supplied[0].profile);
  assert.equal(rows(latest,3)[0].load_kW,8);
  assert.ok(latest.profiles.includes(supplied[0]));
  assert.equal(supplied[0].load_kW,26);
  assert.throws(()=>apply(latest,[null,latest.grand_total.names[2],null]),/original source/);
  const restored=apply(latest,[null,supplied[0].profile,null]);
  assert.equal(rows(restored,3)[0],supplied[0]);
  assert.equal(interpolationIssue(restored),null);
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
  assert.equal(q.profiles[p.profiles.length-1].load_kW,90);
  assert.notEqual(q.grand_total.names[1],p.profiles.at(-1).profile);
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
  for(const j of [1,5])for(const row of rows(q,j))row.timestamp=new Date(Date.parse(row.timestamp+'Z')+86400000).toISOString().slice(0,16);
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
  invalid(p=>p.settings.step=.5,/full year/);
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
  invalid((p,r)=>{for(const row of r)if(row.profile==='First'){row.load_kW=0;row.priority_load_kW=0}},/positive total/);
  assert.throws(()=>planGrandTotal(project(),'First','First'),/different source/);
});

test('Reject partial supplied years, internal gaps and missing values without inferring demand',()=>{
  const p=project(),middle=[null,'Third',null];
  assert.throws(()=>apply(project(1,24)),/full year/);
  assert.throws(()=>preview(p,middle),/year 3/);
  const input=supply(p,'Third',18);
  assert.throws(()=>apply(p,['Third','Third',null]),/different source/);
  input[476].load_kW=null;
  assert.throws(()=>preview(p,middle),/Third, interval 477/);
  input[476].load_kW=9;
  input[476].timestamp=input[475].timestamp;
  assert.throws(()=>apply(p,middle),/duplicate.*year 3/);
  p.profiles.pop();
  assert.throws(()=>preview(p,middle),/different interval counts/);
});

test('Old two-endpoint projects stay readable, including deliberately annualized legacy samples',()=>{
  const q=apply(project());
  delete q.grand_total.supplied;
  assert.equal(interpolationIssue(q),null);
  q.profiles=q.profiles.filter(r=>r.timestamp.slice(4,10)==='-01-01');
  q.settings.period_mode='Annualize sample';
  assert.equal(interpolationIssue(q),null);
  assert.throws(()=>apply(q),/full year/);
  rows(q,2)[0].load_kW=9;
  assert.match(interpolationIssue(q),/year 2/);
});

test('Growth follows endpoint kWh even with numeric strings and independent customer counts',()=>{
  const p=project(.5);
  p.profiles[0].load_kW='4';
  p.profiles[1].load_kWh='6';
  p.profiles[3].load_kWh='4';
  assert.deepEqual(preview(p).years.map(y=>y.energy),[2,4,6,8,10].map(n=>n+6*8759));
  p.demand_plan.categories[0].users=[5,50,500,5000,50000];
  const q=apply(p);
  assert.deepEqual(rows(q,3).slice(0,2).map(row=>row.load_kW),[8,4]);
  assert.equal(interpolationIssue(q),null);
});
