import test from 'node:test';
import assert from 'node:assert/strict';
import {criticalReserveRequirement} from '../app/operating-assumptions.ts';
import {issuesFor} from '../app/workflow.ts';
import {editBauSize,capacityPowerMode,capacityCRate} from '../app/bau-configuration.ts';
import {sizingBreakdown,newCostQuantity} from '../app/existing-assets.ts';
const close=(a,b)=>assert(Math.abs(a-b)<1e-8,`${a} != ${b}`);
function project(step=1){return {settings:{step,priority_mode:'Profile',rte:.9025,startup_hours:1/6,load_margin:0,distribution_loss:0,reserve_extra_power_kW:0,reserve_coverage_pct:80},years:[{profile:'Base'}],profiles:[10,10,10,10,100].map(priority_load_kW=>({profile:'Base',priority_load_kW,load_kW:100}))};}
test('Excel inclusive percentile differs from a percentage of peak and is time based at every supported step',()=>{
 for(const step of [1,.5,.25]){const r=criticalReserveRequirement(project(step));close(r.design,28);assert.equal(r.peak,100);assert.notEqual(r.design,r.peak*.8);close(r.reserve,28/6/.95);assert.equal(r.observedCoverage,80);assert.equal(r.coveredHours,4*step);assert.equal(r.totalHours,5*step);}
});
test('percentile boundaries, ties, finite sample interpolation, extra power and no startup delay',()=>{
 const p=project();p.settings.reserve_coverage_pct=0;assert.equal(criticalReserveRequirement(p).design,10);
 p.settings.reserve_coverage_pct=100;assert.equal(criticalReserveRequirement(p).design,100);
 delete p.settings.reserve_coverage_pct;assert.equal(criticalReserveRequirement(p).design,100);
 p.settings.reserve_coverage_pct=80;p.profiles=p.profiles.slice(3);const r=criticalReserveRequirement(p);assert.equal(r.design,82);assert.equal(r.observedCoverage,50);
 p.settings.reserve_extra_power_kW=18;assert.equal(criticalReserveRequirement(p).observedCoverage,100);
 p.settings.startup_hours=0;assert.equal(criticalReserveRequirement(p).power,0);assert.equal(criticalReserveRequirement(p).reserve,0);
 p.profiles.forEach(row=>row.priority_load_kW=0);assert.equal(criticalReserveRequirement(p).design,0);
 for(const value of [-1,101,null,'',true,NaN]){p.settings.reserve_coverage_pct=value;assert.equal(criticalReserveRequirement(p),null);}
});
test('selected profiles count once and unused profiles cannot affect the percentile',()=>{
 const p=project(),before=criticalReserveRequirement(p);p.years.push({profile:'Base'});p.profiles.push({profile:'Unused',priority_load_kW:9999});assert.deepEqual(criticalReserveRequirement(p),before);
});
test('BAU edits preserve project capacities and search bounds and support a separate PCS power rule',()=>{
 const p={settings:{power_mode:'C-rate',c_rate:.5},components:{battery:{fixed:500,min:100,max:900,optimize:true}},bau_components:{battery:{fixed:100,optimize:true}}},saved=structuredClone(p);
 const q=editBauSize(p,'battery',200);assert.deepEqual(q.components,saved.components);assert.deepEqual(q.settings,saved.settings);assert.equal(q.bau_components.battery.fixed,200);assert.equal(q.bau_components.battery.optimize,false);assert.deepEqual(p,saved);
 assert.equal(capacityPowerMode(p,'bau_components'),'C-rate');assert.equal(capacityCRate(p,'bau_components'),.5);
 q.settings={...q.settings,bau_power_mode:'Independent'};assert.equal(capacityPowerMode(q,'bau_components'),'Independent');assert.equal(capacityPowerMode(q),'C-rate');
 q.settings.bau_power_mode='C-rate';q.settings.bau_c_rate=.2;assert.equal(capacityCRate(q,'bau_components'),.2);assert.equal(capacityCRate(q),.5);
});
test('retained BAU PCS is counted at its own power while the project keeps its C-rate',()=>{
 const sizes=values=>Object.fromEntries(['pv','battery','power','diesel','grid'].map(k=>[k,{fixed:values[k]??0,optimize:false}]));
 const p={settings:{system:'Grid connected',use_bau:true,retain_bau_sizes:true,power_mode:'C-rate',c_rate:.5,bau_power_mode:'Independent',study:'Simulate'},components:sizes({battery:100}),bau_components:sizes({battery:40,power:7})};
 const r=sizingBreakdown(p);assert.equal(r.total.power,50);assert.equal(r.retained.power,7);assert.equal(r.added.power,43);assert.equal(newCostQuantity(p,'power',50),43);
 p.settings.study='Optimize';p.components.battery.optimize=true;assert.equal(newCostQuantity(p,'power',0),13);
});
