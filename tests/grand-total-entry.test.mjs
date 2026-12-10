import test from 'node:test';
import assert from 'node:assert/strict';
import {previewEntries,applyEntries,readTotal,forecastCounts} from '../app/grand-total-entry.ts';
import {interpolationIssue} from '../app/grand-total.ts';
import {issuesFor} from '../app/workflow.ts';
import {interpolateComposition,emptyCategory} from '../app/demand-plan.ts';

const p={settings:{life:20,step:null,period_mode:'Full year'},profiles:[],
 years:Array.from({length:20},(_,i)=>({year:i+1,profile:'Base'}))};
const pair=(size=24,year=2026)=>({first:Array(size).fill(10000),last:Array(size).fill(18000),year,unit:'Wh'});
test('Paste rows and columns with international formatting. Never compress blanks or negatives.',()=>{
  assert.deepEqual(readTotal('8,816.21\t5.2\r\n','.',1),[8816.21,5.2]);
  assert.deepEqual(readTotal('8.816,21\r\n5,2\n',',',5),[8816.21,5.2]);
  for(const v of ['1\t\t2','1\t','1\n\n2','-3','1\t2\n3\t4','2.12,23','HHs','Infinity'])assert.throws(()=>readTotal(v,',',1));
});
test('Grand Total days require consent and retain actual energy instead of scaling by reported totals',()=>{
  const d={...pair(),reference:[73000,150000]};
  assert.throws(()=>applyEntries(p,d,false),/Confirm/);
  const preview=previewEntries(p,d);
  assert.deepEqual(preview.years.map(row=>row.energy),[10,12,14,16,18].map(x=>x*8760));
  const result=applyEntries(p,d,true);
  result.demand_plan=interpolateComposition({basis:'Users',categories:[{...emptyCategory('Customers'),users:[1,0,0,0,8]}]},'users',5);
  assert.deepEqual(result.demand_plan.categories[0].users,[1,3,5,6,8]);
  assert.equal(result.profiles.length,43800);
  assert.equal(result.grand_total.repeat_days,365);
  assert.equal(result.years.at(-1).profile,result.grand_total.last);
  assert.equal(interpolationIssue(result),null);
  assert.equal(p.profiles.length,0);
  assert.deepEqual(issuesFor(result,'Load profiles',{},{}),[]);
  result.profiles[0].load_kW=1;
  assert.ok(issuesFor(result,'Load profiles',{},{}).some(r=>r.path==='grand_total'));
});
test('Quarter-hour and half-hour energy units preserve interval energy and convert peak to kW',()=>{
  for(const n of [48,96]){
    const plan=previewEntries(p,pair(n,2028));
    assert.equal(plan.days,366);
    assert.equal(plan.years[0].energy,n*10*366);
    assert.equal(plan.years[4].peak,18*n/24);
  }
  assert.throws(()=>previewEntries(p,pair(8760,2028)),/complete year/);
  assert.throws(()=>previewEntries(p,{...pair(),first:[1]}),/same number/);
  assert.throws(()=>previewEntries(p,{...pair(),year:NaN}),/calendar/);
});
test('Complete series include seasonal variation and are never repeated as a single day',()=>{
  const d={...pair(8784,2028),unit:'kWh'};
  d.first.fill(2);d.last.fill(4);d.last[8783]=8;
  const q=applyEntries(p,d,false);
  assert.equal(q.profiles.filter(r=>r.profile===q.years[2].profile).at(-1).load_kW,5);
  assert.equal(q.profiles.at(-1).timestamp,'2028-12-31 23:00:00');
  assert.equal(q.grand_total.repeat_days,undefined);
  assert.equal(interpolationIssue(q),null);
});

test('A single workbook can preserve annual connections or interpolate each category independently',()=>{
  const data={plan:{basis:'kWh',categories:[{name:'A',users:[1,1,1,2,3],energy:[70]},{name:'B',users:[2,5,7,8,8],energy:[30]}]}};
  assert.equal(forecastCounts(data,'Keep'),undefined);
  const byYear=forecastCounts(data,'Workbook'),linear=forecastCounts(data,'Interpolate');
  assert.deepEqual(byYear.totals,[3,6,8,10,11]);
  assert.deepEqual(linear.totals,[3,6,7,10,11]);
  assert.deepEqual(linear.plan.categories[0].users,[1,2,2,3,3]);
  assert.equal(linear.plan.basis,'Users');
  assert.deepEqual(linear.plan.categories[0].energy,[0]);
  assert.deepEqual(data.plan.categories[0].users,[1,1,1,2,3]);
  assert.throws(()=>forecastCounts({plan:{categories:[]}},'Workbook'),/no customer/);
});
