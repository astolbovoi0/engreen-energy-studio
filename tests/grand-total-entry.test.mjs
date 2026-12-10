import test from 'node:test';
import assert from 'node:assert/strict';
import {previewEntries,applyEntries,readTotal,forecastCounts,splitAnnualTable,annualValues} from '../app/grand-total-entry.ts';
import {interpolationIssue} from '../app/grand-total.ts';
import {issuesFor} from '../app/workflow.ts';
import {interpolateComposition,emptyCategory} from '../app/demand-plan.ts';

const p={settings:{life:20,step:null,period_mode:'Full year'},profiles:[],
 years:Array.from({length:20},(_,i)=>({year:i+1,profile:'Base'}))};
const pair=(size=8760,year=2026)=>({values:[Array(size).fill(10000),null,null,null,Array(size).fill(18000)],year,unit:'Wh'});
test('Paste rows and columns with international formatting. Never compress blanks or negatives.',()=>{
  assert.deepEqual(readTotal('8,816.21\t5.2\r\n','.',1),[8816.21,5.2]);
  assert.deepEqual(readTotal('8.816,21\r\n5,2\n',',',5),[8816.21,5.2]);
  for(const v of ['1\t\t2','1\t','1\n\n2','-3','1\t2\n3\t4','2.12,23','HHs','Infinity'])assert.throws(()=>readTotal(v,',',1));
});
test('Annual profiles remain independent of user counts. Stale interpolations prevent calculation.',()=>{
  const d=pair();
  for(const n of [24,48,96])assert.throws(()=>applyEntries(p,pair(n)),/full year/);
  const preview=previewEntries(p,d);
  assert.deepEqual(preview.years.map(row=>row.energy),[10,12,14,16,18].map(x=>x*8760));
  const result=applyEntries(p,d);
  result.demand_plan=interpolateComposition({basis:'Users',categories:[{...emptyCategory('Customers'),users:[1,0,0,0,8]}]},'users',5);
  assert.deepEqual(result.demand_plan.categories[0].users,[1,3,5,6,8]);
  assert.equal(result.profiles.length,43800);
  assert.deepEqual(result.grand_total.supplied,[true,false,false,false,true]);
  assert.equal(result.years.at(-1).profile,result.grand_total.last);
  assert.equal(interpolationIssue(result),null);
  assert.equal(p.profiles.length,0);
  assert.deepEqual(issuesFor(result,'Load profiles',{},{}),[]);
  result.profiles[0].load_kW=1;
  assert.ok(issuesFor(result,'Load profiles',{},{}).some(r=>r.path==='grand_total'));
});
test('Quarter-hour and half-hour energy units preserve interval energy and convert peak to kW',()=>{
  for(const n of [48,96]){
    const plan=previewEntries(p,pair(n*366,2028));
    assert.equal(plan.intervals,n*366);
    assert.equal(plan.years[0].energy,n*10*366);
    assert.equal(plan.years[4].peak,18*n/24);
  }
  assert.throws(()=>previewEntries(p,pair(8760,2028)),/29 February/);
  const wrong=pair();wrong.values[3]=[1];
  assert.throws(()=>previewEntries(p,wrong),/Year 4 contains/);
  assert.throws(()=>previewEntries(p,{...pair(),year:NaN}),/calendar/);
});
test('Complete series include seasonal variation and are never repeated as a single day',()=>{
  const d={...pair(8784,2028),unit:'kWh'};
  d.values[0].fill(2);d.values[4].fill(4);d.values[4][8783]=8;
  const q=applyEntries(p,d);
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

test('A pasted table accepts nonconsecutive years without treating blanks within a year as absent',()=>{
  const values=annualValues(splitAnnualTable('Year 1\tYear 3\tYear 5\n'+'10\t19\t24\n'.repeat(8760)),'.');
  const result=applyEntries(p,{year:2026,unit:'kW',values});
  assert.deepEqual(result.grand_total.supplied,[true,false,true,false,true]);
  assert.deepEqual(result.grand_total.names.map(name=>result.profiles.find(r=>r.profile===name).load_kW),[10,14.5,19,21.5,24]);
  assert.equal(interpolationIssue(result),null);
  assert.throws(()=>annualValues(splitAnnualTable('1\t\t4\t\t7\n1\t\t\t\t8\n'),'.'),/blank or invalid/);
  assert.throws(()=>splitAnnualTable('1\t2\t3\n1\t2\t3'),/headings/);
  assert.deepEqual(annualValues(splitAnnualTable('1\t2\n3\t4'),'.'),[[1,3],null,null,null,[2,4]]);
  assert.deepEqual(annualValues(splitAnnualTable('1\t\t2\t\t4\n2\t\t5\t\t6'),'.'),[[1,2],null,[2,5],null,[4,6]]);
});
test('The annual table keeps distinct non-linear values in all five years, including zeros',()=>{
  const values=annualValues(splitAnnualTable('10\t31\t9\t40\t16\n'.repeat(8759)+'0\t0\t0\t0\t0'),'.');
  const q=applyEntries(p,{year:2026,values,unit:'kW'});
  assert.deepEqual(q.grand_total.supplied,[true,true,true,true,true]);
  assert.deepEqual(q.grand_total.names.map(name=>q.profiles.find(row=>row.profile===name).load_kW),[10,31,9,40,16]);
  assert.equal(q.profiles.at(-1).load_kW,0);
  assert.equal(interpolationIssue(q),null);
});
