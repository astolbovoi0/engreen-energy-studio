import test from 'node:test';
import assert from 'node:assert/strict';
import {profileCoverage} from '../app/profile-coverage.ts';
import {loadSummary,summarizeProfileIssues,columnImportPlan,mergeProfileColumns} from '../app/profile-inputs.ts';
import {rebaseLoadCalendar} from '../app/load-calendar.ts';

function annual(step,year=2027){
  const first=Date.UTC(year,0,1),end=Date.UTC(year+1,0,1);
  return {settings:{step,base_currency:'EUR'},profiles:Array.from({length:(end-first)/(step*3600000)},(_,i)=>({
    profile:'Measured',timestamp:new Date(first+i*step*3600000).toISOString().slice(0,19).replace('T',' '),
    load_kW:12,load_kWh:12*step,
  }))};
}

test('annual 15/30/60-minute coverage uses elapsed hours, including leap days',()=>{
  for(const [year,hours] of [[2027,8760],[2028,8784]])for(const step of [1,.5,.25]){
    const p=annual(step,year),coverage=profileCoverage(p)[0],summary=loadSummary(p)[0];
    assert.equal(coverage.rows,hours/step);assert.equal(coverage.hours,hours);
    assert.equal(coverage.ok,true);assert.equal(coverage.leap,year===2028);
    assert.equal(summary.missingLoad,0);assert.equal(summary.invalidLoad,0);
    assert.equal(p.profiles.reduce((sum,row)=>sum+row.load_kWh,0),12*hours);
  }
});

test('late subhourly defects and interval-energy mistakes remain visible after 8760 rows',()=>{
  const p=annual(.25);
  p.profiles[35000].timestamp=p.profiles[34999].timestamp;
  assert.equal(profileCoverage(p)[0].gaps,true);assert.equal(profileCoverage(p)[0].ok,false);
  p.profiles[35039].load_kWh=12;
  assert.equal(loadSummary(p)[0].invalidLoad,1,'12 kW in 15 minutes is 3 kWh, not 12 kWh.');
});

test('35040 timestamp-matched series values import without truncation or row-order assumptions',()=>{
  const p=annual(.25),original=p.profiles[35039];
  const parsed={source:{price_currencies:{grid_price:'EUR'}},summary:{inferred_step:.25},profiles:p.profiles.map((row,i)=>({profile:row.profile,timestamp:row.timestamp,grid_price:i/100000})).reverse()};
  assert.equal(columnImportPlan(p,parsed,['grid_price'],.25).error,'');
  const next=mergeProfileColumns(p,parsed,['grid_price'],.25,'prices');
  assert.equal(next.profiles.length,35040);assert.equal(next.profiles[35039].grid_price,.35039);
  assert.equal(next.profiles[35039].load_kWh,3);assert.equal(original.grid_price,undefined);
  const incomplete={...parsed,profiles:parsed.profiles.slice(1)};
  assert.match(columnImportPlan(p,incomplete,['grid_price'],.25).error,/all 35,040 intervals/);
});

test('all missing values summarize once while a distinct late data error stays visible',()=>{
  const p=annual(.25);
  const missing=p.profiles.map((_,i)=>({page:'Load profiles',path:`profiles.${i}.load_kW`,label:'Load',message:`Row ${i+1}: supply average kW or interval kWh.`,row:i}));
  const late={page:'Load profiles',path:'profiles.35039.load_kW',label:'Load',message:'The supplied number is invalid.',row:35039};
  const summary=summarizeProfileIssues([...missing,late],p);
  assert.equal(summary.length,2);assert.match(summary[0].message,/35,040 intervals/);assert.equal(summary[1],late);
  assert.equal(missing.length,35040,'Grouping the display must not discard source validation records.');
});

test('calendar rebasing preserves every quarter-hour value and requires explicit leap-year completion',()=>{
  const p=annual(.25);p.profiles[35039].pv_capacity_factor=.6;
  const next=rebaseLoadCalendar(p,'Measured','2028-01-01T00:00');
  assert.equal(next.profiles.length,35040);assert.equal(next.profiles[35039].load_kWh,3);
  assert.equal(next.profiles[35039].pv_capacity_factor,null);
  assert.equal(profileCoverage(next)[0].ok,false,'Relabelling a 365-day profile must not silently invent Feb 29 demand.');
  assert.equal(p.profiles[35039].timestamp,'2027-12-31 23:45:00');
});
