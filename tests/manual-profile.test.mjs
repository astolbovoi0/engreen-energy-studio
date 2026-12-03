import test from 'node:test';
import assert from 'node:assert/strict';
import {manualProfilePlan,createManualProfile} from '../app/manual-profile.ts';

const empty=()=>({settings:{step:null,inputs_reviewed:true},profiles:[],years:[{year:1,profile:'Base'}]});
const options=(step=.25,start='2027-01-01T00:00')=>({name:'Base',step,start,period:'year',intervals:null});

test('annual empty calendars distinguish hours from 15/30/60-minute intervals, including leap years',()=>{
  for(const [year,hours] of [[2027,8760],[2028,8784]])for(const step of [.25,.5,1]){
    const p=empty(),opts=options(step,`${year}-01-01T00:00`),plan=manualProfilePlan(p,opts);
    assert.equal(plan.error,'');assert.equal(plan.intervals,hours/step);assert.equal(plan.hours,hours);
    assert.equal(plan.end,`${year+1}-01-01 00:00:00`);
    const next=createManualProfile(p,opts);
    assert.equal(next.profiles.length,hours/step);assert.equal(next.settings.step,step);
    assert.equal(next.profiles[0].timestamp,`${year}-01-01 00:00:00`);
    assert.equal(next.profiles.at(-1).timestamp,`${year}-12-31 ${step===1?'23:00':step===.5?'23:30':'23:45'}:00`);
    assert.deepEqual(Object.keys(next.profiles[0]),['profile','timestamp'],'No load, production or prices are invented');
    assert.equal(next.settings.inputs_reviewed,false);assert.equal(p.profiles.length,0);
  }
});

test('creation preserves existing profiles and rejects duplicate names or mixed resolutions',()=>{
  const p={...empty(),settings:{step:.25},profiles:[{profile:'Existing',timestamp:'2027-01-01 00:00',load_kW:4,load_kWh:1,pv_capacity_factor:.3,grid_price:.2}]};
  const before=structuredClone(p),opts={...options(),period:'day'};
  const next=createManualProfile(p,opts);
  assert.equal(next.profiles.length,97);assert.equal(next.profiles[0],p.profiles[0]);assert.deepEqual(p,before);
  assert.throws(()=>createManualProfile(p,{...opts,name:'Existing'}),/already in use/);
  assert.throws(()=>createManualProfile(p,{...opts,step:.5}),/same interval duration/);
  assert.throws(()=>createManualProfile(next,opts),/already in use/,'A second apply cannot append the same profile again');
});

test('manual durations generate explicit calendars without silently normalizing invalid inputs',()=>{
  assert.equal(manualProfilePlan(empty(),{...options(.5),period:'week'}).intervals,336);
  assert.equal(manualProfilePlan(empty(),{...options(.25),period:'custom',intervals:120}).hours,30);
  assert.equal(manualProfilePlan(empty(),options(.25,'2027-10-01T00:00')).intervals,35136,'An October-to-October year includes February 2028');
  for(const patch of [{name:''},{start:''},{start:'2027-02-29T00:00'},{start:'2028-02-29T00:00'},{step:.1},{period:'custom',intervals:1.5},{period:'custom',intervals:35137}]){
    assert.notEqual(manualProfilePlan(empty(),{...options(),...patch}).error,'',JSON.stringify(patch));
  }
  assert.equal(manualProfilePlan(empty(),{...options(1),period:'custom',intervals:9000}).intervals,0,'A row limit must follow the selected duration');
});
