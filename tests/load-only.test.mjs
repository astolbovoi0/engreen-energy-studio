import test from 'node:test';
import assert from 'node:assert/strict';
import {loadOnlyScenario,resolveScenarioInputs} from '../app/system-options.ts';

function fixture(){
 const profiles=['A','B'].flatMap((profile,j)=>[0,30].map((m,i)=>({
   profile,timestamp:'2027-01-01 00:'+(m?'30':'00'),load_kW:10,load_kWh:5,priority_load_kW:1,
   grid_available:i,grid_price:.2+i,export_price:.1,pv_capacity_factor:.3+j*.2
 })));
 const project={settings:{step:.5,priority_mode:'Profile',grid_charge_enabled:true,outage_seed:42},
   years:[{year:1,profile:'A'},{year:2,profile:'A'}],profiles,
   scenarios:[{name:'Reference',enabled:true,outage_hours:3,budget_mode:'Shared',total_budget:235000,
     changes:[{target:'settings.outage_seed',value:52}]}],components:{},bau_components:{}};
 const parsed={profiles:profiles.slice(0,2).reverse().map((r,i)=>({profile:'A',timestamp:r.timestamp+':00',
   load_kWh:i+2,grid_price:50,grid_available:1,pv_capacity_factor:0,priority_load_kW:10}))};
 return {project,parsed};
}

test('load only forks hourly inputs by timestamp and preserves the reference and scenario settings',()=>{
 const {project,parsed}=fixture(),before=structuredClone(project);
 const {next,name,total}=loadOnlyScenario(project,0,'Reference',parsed);
 assert.deepEqual(project,before);
 assert.equal(total,5);
 assert.equal(name,'Reference (2)');
 const s=next.scenarios[1],resolved=resolveScenarioInputs(next,s);
 assert.equal(s.total_budget,235000);
 assert.equal(s.outage_hours,3);
 assert.equal(resolved.settings.outage_seed,52);
 assert.equal(resolved.settings.grid_charge_enabled,true);
 assert.equal(resolved.years[1].profile,resolved.years[0].profile);
 const copy=next.profiles.slice(4);
 assert.deepEqual(copy,project.profiles.slice(0,2).map((row,i)=>({...row,profile:resolved.years[0].profile,load_kW:i?4:6,load_kWh:null})));
 assert.deepEqual(next.profiles.slice(0,4),project.profiles);
});

test('different annual solar curves are retained and an individual profile can be selected',()=>{
 const {project,parsed}=fixture();
 project.years[1].profile='B';
 const {next}=loadOnlyScenario(project,0,'Alternative',parsed);
 assert.equal(next.profiles[6].pv_capacity_factor,project.profiles[2].pv_capacity_factor);
 const alt=loadOnlyScenario(project,0,'Alternative',parsed,'B').next;
 const y=resolveScenarioInputs(alt,alt.scenarios[1]).years;
 assert.equal(y[0].profile,'A');
 assert.equal(y[1].profile,alt.profiles[4].profile);
});

test('a fifth-year load curve continues into the mature years without changing the source',()=>{
 const {project,parsed}=fixture();
 project.settings.growth_enabled=true;
 project.grand_total={names:['A','A','A','A','B']};
 project.years=Array.from({length:20},(_,i)=>({year:i+1,profile:i<4?'A':'B'}));
 const {next}=loadOnlyScenario(project,0,'Mature',parsed,'B');
 const alt=resolveScenarioInputs(next,next.scenarios[1]);
 assert.equal(alt.years[19].profile,next.profiles[4].profile);
 assert.equal(alt.years[3].profile,'A');
 assert.equal(alt.grand_total,undefined);
 assert.deepEqual(next.grand_total,project.grand_total);
});

test('reject incomplete, shifted, duplicate or unsafe loads without changing the workspace',()=>{
 for(const patch of [r=>r.pop(),r=>r[0].timestamp=r[1].timestamp,r=>r[0].timestamp='2027-01-01 01:00',
    r=>r[0].load_kWh=.1,r=>r[0].load_kWh=-1,r=>r[0].load_kW=100,r=>r[0].load_kWh=null]){
   const {project,parsed}=fixture(),before=structuredClone(project);
   patch(parsed.profiles);
   assert.throws(()=>loadOnlyScenario(project,0,'New',parsed));
   assert.deepEqual(project,before);
 }
});

test('other active scenarios validate the same priority rows even when the starting case ignores priority',()=>{
 const {project,parsed}=fixture();
 project.scenarios.push({name:'Other',enabled:true,changes:[{target:'settings.priority_mode',value:'None'}]});
 parsed.profiles[0].load_kWh=.1;
 assert.throws(()=>loadOnlyScenario(project,1,'New',parsed),/priority load/);
 project.settings.priority_mode='None';
 project.scenarios[0].changes.push({target:'settings.priority_mode',value:'Profile'});
 assert.throws(()=>loadOnlyScenario(project,1,'New',parsed),/priority load/);
 project.scenarios[0].enabled=false;
 assert.equal(loadOnlyScenario(project,1,'New',parsed).intervals,2);
});
