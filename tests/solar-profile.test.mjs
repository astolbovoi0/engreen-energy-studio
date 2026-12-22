import test from 'node:test';
import assert from 'node:assert/strict';
import {applySolarProfile,readSolarProject} from '../app/solar-profile.ts';
import {linkedChanges} from '../app/project-state.ts';
import {solarInputStatus} from '../app/solar-inputs.ts';

const ac={field:'pv_capacity_factor',name:'Older project'};
const rows=[{timestamp:'2027-01-01 00:00',pv_capacity_factor:0},
            {timestamp:'2027-01-01 01:00',pv_capacity_factor:.62}];
function fixture(){
  return {
    version:2,settings:{step:1,pv_mode:'AC factor',pv_pr:.75,latitude:42,inputs_reviewed:true,outage_seed:38},
    profiles:rows.map((r,i)=>({...r,profile:'Base',load_kW:10+i,grid_price:.21+i,grid_available:i,
      priority_load_kW:4,export_price:.15,irradiance_W_m2:600,pv_capacity_factor:.1})),
    scenarios:[{name:'Reference',changes:[]}],years:[{year:1,profile:'Base'}],
    sources:[{kind:'PVGIS',parameters:{latitude:31}},{kind:'ECB'}],
    linked_data:{pvgis:{request:{latitude:31}},fx:{source:'ECB'}},
    history:[{note:'Keep this history'}],
  };
}

test('import matches local interval starts independently of order and preserves all non-solar data',()=>{
  const project=fixture(),before=structuredClone(project);
  const source=rows.map((r,i)=>({...r,profile:'Other',load_kW:i,grid_price:1000,grid_available:0})).reverse();
  const next=applySolarProfile(project,source,ac);
  assert.deepEqual(project,before);
  assert.deepEqual(next.profiles,project.profiles.map((r,i)=>{
    const updated={...r,pv_capacity_factor:rows[i].pv_capacity_factor};
    delete updated.irradiance_W_m2;
    return updated;
  }));
  assert.deepEqual(next.settings,{...project.settings,inputs_reviewed:false});
  assert.deepEqual(next.history,project.history);
  assert.deepEqual(next.scenarios,project.scenarios);
  assert.deepEqual(next.years,project.years);
  assert.equal(linkedChanges(before).length,1);
  assert.deepEqual(linkedChanges(next),[]);
  assert.deepEqual(next.linked_data,{fx:project.linked_data.fx});
  assert.deepEqual(next.sources[0].parameters,{latitude:31});
  assert.deepEqual(next.sources[1],project.sources[1]);
  assert.equal(next.sources.at(-1).name,'Older project');
  assert.equal(solarInputStatus(next).complete,true);
  assert.equal(solarInputStatus(next).fromPVGIS,false);
});

test('normalizes AC power to reference kWp and applies the same profile to each compatible load calendar',()=>{
  const project=fixture();
  project.profiles.push(...project.profiles.map(r=>({...r,profile:'Alternative'})));
  const source=rows.map((r,i)=>({...r,pv_power_kW:16*i}));
  const power={field:'pv_power_kW',name:'Measured',referenceKWp:40};
  const next=applySolarProfile(project,source,power);
  assert.deepEqual(next.profiles.map(r=>r.pv_capacity_factor),[0,.4,0,.4]);
  assert.equal(next.sources.at(-1).referenceKWp,40);
  assert.equal(next.settings.pv_mode,'AC factor');
  for(const referenceKWp of [0,-5,Infinity,NaN,null,undefined,15])
    assert.throws(()=>applySolarProfile(project,source,{...power,referenceKWp}));
});

test('irradiance uses W/m² and a fraction for performance ratio, removing old AC factors',()=>{
  const source=rows.map((r,i)=>({...r,irradiance_W_m2:1100*i}));
  const options={field:'irradiance_W_m2',name:'Station',pr:.83};
  const next=applySolarProfile(fixture(),source,options);
  assert.equal(next.settings.pv_mode,'Irradiance');
  assert.equal(next.settings.pv_pr,.83);
  assert.equal(next.profiles[1].irradiance_W_m2,1100);
  assert.ok(next.profiles.every(r=>!('pv_capacity_factor' in r)));
  assert.equal(solarInputStatus(next).complete,true);
  for(const pr of [0,-.8,80,NaN,null,undefined])assert.throws(()=>applySolarProfile(fixture(),source,{...options,pr}));
});

test('several solar profiles must match each load profile by name',()=>{
  const project=fixture();
  project.profiles.push(...project.profiles.map(r=>({...r,profile:'Peak'})));
  const source=[...rows.map(r=>({...r,profile:'Peak',pv_capacity_factor:.5})),
                ...rows.map(r=>({...r,profile:'Base'}))];
  const next=applySolarProfile(project,source,ac);
  assert.deepEqual(next.profiles.map(r=>r.pv_capacity_factor),[0,.62,.5,.5]);
  assert.throws(()=>applySolarProfile(fixture(),source,ac),/matching profile/);
  source[2].profile=source[3].profile='New';
  assert.throws(()=>applySolarProfile(project,source,ac),/matching solar profile/);
});

test('a different year requires opt-in and still matches month, day, local time and leap day',()=>{
  const source=rows.map(r=>({...r,timestamp:r.timestamp.replace('2027','2025')}));
  assert.throws(()=>applySolarProfile(fixture(),source,ac),/matching solar input/);
  const options={...ac,matchYearless:true};
  const next=applySolarProfile(fixture(),source,options);
  assert.equal(next.profiles[1].timestamp,'2027-01-01 01:00');
  assert.equal(next.profiles[1].pv_capacity_factor,.62);
  assert.equal(next.sources.at(-1).matchYearless,true);
  for(const date of ['2024-02-29','2025-01-02','2025-02-29'])
    assert.throws(()=>applySolarProfile(fixture(),source.map(r=>({...r,timestamp:date+r.timestamp.slice(10)})),options));
  assert.throws(()=>applySolarProfile(fixture(),[...source,...rows],options),/Duplicate/);
});

test('incompatible intervals, partial calendars and invalid solar inputs never alter the target',()=>{
  const project=fixture(),before=structuredClone(project);
  for(const source of [[],[rows[0]],[rows[0],rows[0]], [...rows,{...rows[0],timestamp:'2027-01-01 02:00'}],
    [rows[0],{...rows[1],timestamp:'2027-01-01 00:30'}],[rows[0],{...rows[1],timestamp:'invalid'}]])
    assert.throws(()=>applySolarProfile(project,source,ac));
  assert.throws(()=>applySolarProfile(project,rows,{...ac,sourceStep:.25}),/time step/);
  for(const value of [-1,1.1,null,undefined,'',' ',false,'abc',[],Infinity,NaN])
    assert.throws(()=>applySolarProfile(project,[rows[0],{...rows[1],pv_capacity_factor:value}],ac));
  assert.deepEqual(project,before);
  project.profiles[1].timestamp=project.profiles[0].timestamp;
  assert.throws(()=>applySolarProfile(project,rows,ac),/Duplicate load/);
});

test('project, run and saved JSON use the active project inputs, never a dispatch array or stale result',()=>{
  const p=fixture();
  for(const wrapper of [p,{project:p,results:[]},{kind:'engreen-project-state',project:p,result:{project:{}}}])
    assert.deepEqual(readSolarProject(wrapper),p);
  for(const invalid of [null,{},[],{version:1},{...p,profiles:[]},{...p,profiles:[{timestamp:rows[0].timestamp}]},
    {...p,settings:{...p.settings,pv_mode:'No PV'}},{...p,settings:{...p.settings,step:.25}}])
    assert.throws(()=>readSolarProject(invalid));
});
