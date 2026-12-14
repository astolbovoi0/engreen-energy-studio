import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import React from 'react';
import * as jsxRuntime from 'react/jsx-runtime';
import {renderToStaticMarkup} from 'react-dom/server';
import * as plan from '../app/demand-plan.ts';
import * as simulation from '../app/simulation-pathways.ts';
import * as system from '../app/system-options.ts';
import {inputCurrency} from '../app/currency-inputs.ts';
import {criticalReserveRequirement} from '../app/operating-assumptions.ts';
import {fieldId,issuesFor,prepareInputs} from '../app/workflow.ts';

const read=file=>fs.readFileSync(new URL(file,import.meta.url),'utf8');
const seed=JSON.parse(read('../public/defaults.json'));
const customer=(name,users,energy)=>({...plan.emptyCategory(name),users,energy,tariff:[0.15],fee:[3]});
const customers=()=>({basis:'Percent',categories:[
  {...customer('Households',[11,14,25,40,62],[70]),opening_users:10},
  customer('Public services',[2],[30]),
]});
function project(life=20){
  const p=structuredClone(seed);
  p.configuration={...system.newConfiguration(),demand_categories:true};
  p.years=Array.from({length:life},(_,i)=>({...p.years[0],year:i+1}));
  Object.assign(p.settings,{life,step:.25,period_mode:'Annualize sample',revenue_mode:'Retail and export',priority_mode:'Profile',
    load_margin:0,distribution_loss:0,startup_hours:1/12,rte:1,base_currency:'USD'});
  p.profiles=[
    {profile:'Base',timestamp:'2027-01-01 00:00',load_kW:8,load_kWh:2,priority_load_kW:2,grid_price:.3,grid_available:1,pv_capacity_factor:.1,_row:7},
    {profile:'Base',timestamp:'2027-01-01 00:15',load_kWh:3,priority_load_kW:6,grid_price:.5,grid_available:0,irradiance_W_m2:400,_row:8},
  ];
  return p;
}
const checks=(p,page='Years')=>issuesFor(p,page,{},{});

test('annual peaks and copies ignore dormant priority data and validate it when selected',()=>{
  const p=project();
  p.profiles[0].priority_load_kW=20;
  p.profiles[1].priority_load_kW='missing';
  for(const mode of ['None','All']){
    p.settings.priority_mode=mode;
    const metrics=plan.profileMetrics(p).get('Base');
    assert.equal(metrics.valid,true);
    assert.equal(metrics.peak,12);
    const q=plan.duplicateProfile(p,'Base',1,'Next',25);
    assert.equal(q.profiles[3].priority_load_kW,'missing');
    assert.equal(plan.profileMetrics(q).get('Next').peak,15);
    assert.equal(p.profiles[0].priority_load_kW,20);
  }
  p.settings.priority_mode='Profile';
  assert.equal(plan.profileMetrics(p).get('Base').valid,false);
  assert.throws(()=>plan.duplicateProfile(p,'Base',1,'Next',25),/valid demand/);
});

test('growth copy scales interval energy, power and priority only, including saved source patterns',()=>{
  const p=plan.setGrowthMode(project(),true);
  p.profile_patterns=[{profile:'Base',rows:[p.profiles[0]]}];
  const original=structuredClone(p);
  const q=plan.duplicateProfile(p,'Base',4,' Mature ',25);
  assert.deepEqual(p,original);
  assert.deepEqual(q.years.map(y=>y.profile),[...Array(4).fill('Base'),...Array(16).fill('Mature')]);
  assert.deepEqual(q.profiles[2],{profile:'Mature',timestamp:'2027-01-01 00:00',load_kW:10,load_kWh:2.5,priority_load_kW:2.5,grid_price:.3,grid_available:1,pv_capacity_factor:.1});
  assert.deepEqual(q.profiles[3],{profile:'Mature',timestamp:'2027-01-01 00:15',load_kWh:3.75,priority_load_kW:7.5,grid_price:.5,grid_available:0,irradiance_W_m2:400});
  assert.deepEqual(q.profile_patterns[1].rows,[q.profiles[2]]);
  assert.deepEqual(plan.profileMetrics(q).get('Mature'),{energy:109500,peak:15,rows:2,valid:true});
  assert.throws(()=>plan.duplicateProfile(q,'Base',1,'mature',1),/already exists/);
  assert.throws(()=>plan.duplicateProfile(q,'Base',1,'Copy',-100),/percentage/);
  assert.throws(()=>plan.assignProfile(q,5,'Base'),/project year/);
  assert.equal(q.settings.inputs_reviewed,false);
});

test('complete 15-minute profile copies retain all 35,040 intervals',()=>{
  const p=project();
  p.settings.period_mode='Full year';
  p.profiles=Array.from({length:35040},(_,i)=>({profile:'Base',load_kWh:2,
    timestamp:new Date(Date.UTC(2027,0,1,0,i*15)).toISOString().slice(0,16).replace('T',' ')}));
  const q=plan.duplicateProfile(plan.setGrowthMode(p,true),'Base',1,'Year 2',50);
  assert.equal(q.profiles.length,70080);
  assert.deepEqual(plan.profileMetrics(q).get('Year 2'),{energy:105120,peak:12,rows:35040,valid:true});
  assert.deepEqual(checks(q,'Load profiles'),[]);
});

test('mature year drives reserve even when earlier peaks are higher, including shorter horizons',()=>{
  for(const life of [2,5,20]){
    const p=plan.setGrowthMode(project(life),true),last=Math.min(life,5)-1;
    const q=plan.duplicateProfile(p,'Base',last,'Mature',-50);
    assert.equal(criticalReserveRequirement(q).peak,3);
    assert.equal(criticalReserveRequirement(q).totalHours,.5);
    assert.equal(criticalReserveRequirement(plan.setGrowthMode(q,false)).peak,6);
    assert(q.years.slice(last).every(y=>y.profile==='Mature'));
    assert.deepEqual(plan.assignProfile(q,null,'Base').years,p.years);
  }
});

test('growth warns before retiring distinct post-year-5 assumptions and keeps yearly prices',()=>{
  const p=project();
  p.years[8].profile='Other';p.years[8].hh_tariff=.91;
  assert(plan.growthChangeWouldReplaceData(p));
  p.demand_plan=customers();
  const c=p.demand_plan.categories[0];c.users.push(76);c.tariff=[1,2,3,4,5,6,7,8];
  const q=plan.setGrowthMode(p,true);
  assert.equal(q.years[8].profile,'Base');
  assert.equal(q.years[8].hh_tariff,.91);
  assert.deepEqual(q.demand_plan.categories[0].tariff,c.tariff);
  assert.equal(plan.atYear(q.demand_plan.categories[0].users,19),62);
  assert.equal(c.users[5],76);
  const short=plan.normalizedDemandPlan({...q,years:q.years.slice(0,3)});
  assert.deepEqual(short.categories[0].users,[11,14,25]);
  assert.deepEqual(short.categories[0].tariff,[1,2,3]);
});

test('migration preserves existing counts and tariffs and charges can be excluded without deleting the category table',()=>{
  const p=project();
  p.years.forEach((y,i)=>Object.assign(y,{households:i+1,hh_share:100,hh_tariff:.20+i*.01,business_fee:i}));
  const original=structuredClone(p),legacy=plan.editableDemandPlan(p);
  assert.equal(legacy.categories.length,3);
  assert.deepEqual(legacy.categories[0].users,p.years.map(y=>y.households));
  assert.deepEqual(legacy.categories[0].tariff,p.years.map(y=>y.hh_tariff));
  assert.deepEqual(legacy.categories[1].fee,p.years.map(y=>y.business_fee));
  const edited=plan.editCategory(legacy,0,'users',2,26,20);
  assert.equal(edited.categories[0].users[2],26);
  assert.equal(legacy.categories[0].users[2],3);
  assert.deepEqual(p,original);
  p.demand_plan=edited;p.years[0].anchors=null;
  assert.deepEqual(checks(p),[]);
  assert.equal(prepareInputs(p).demand_plan.categories[0].users[2],26);
  p.configuration.demand_categories=false;
  assert.equal(prepareInputs(p).demand_plan,undefined);
  assert.deepEqual(p.demand_plan,edited);
});

test('named grid paste merges matching rows, keeps other amounts and refuses incomplete or ambiguous rows',()=>{
  const before=customers();
  const data=plan.pastedDemand(before,'users','Category\tYear 1\tYear 2\r\nHOUSEHOLDS\t9\t22\r\nWorkshops\t1\t3\r\n',5);
  assert.deepEqual(data.matches,['Households']);
  assert.deepEqual(data.added,['Workshops']);
  assert.deepEqual(data.next.categories[0].users,[9,22,25,40,62]);
  assert.equal(data.next.categories[0].opening_users,10);
  assert.deepEqual(data.next.categories[0].fee,[3]);
  assert.deepEqual(data.next.categories[1],before.categories[1]);
  assert.deepEqual(before,customers());
  const decimal=plan.pastedDemand(before,'energy','Households;61,5%;70%\nPublic services;38,5%;30%',5);
  assert.deepEqual(decimal.next.categories[0].energy,[61.5,70]);
  assert.deepEqual(plan.pastedDemand(before,'energy','Health centre,32,31',5).next.categories[2].energy,[32,31]);
  for(const bad of ['Households\t3\t','Users\t3.1','Users\t-1','A\t1\nA\t2','Total\t10','Category\t1\t2\nA\t1','A\t1\nB\t2\t3','A\t1\t2\t3\t4\t5\t6']){
    assert.throws(()=>plan.pastedDemand(before,'users',bad,5));
  }
});

test('allocation conversion uses annual input totals and never scales the load profile',()=>{
  const p=plan.setGrowthMode(project(),true),original=structuredClone(p.profiles);
  p.demand_plan=plan.changeAllocation(customers(),'kWh',[1000,2000,3000,4000,5000]);
  assert.deepEqual(p.demand_plan.categories[0].energy,[700,1400,2100,2800,3500]);
  assert.deepEqual(plan.changeAllocation(p.demand_plan,'Percent',[1,2,3,4,5]),customers());
  assert.deepEqual(plan.annualDemandIssues(p),[]);
  assert.deepEqual(p.profiles,original);
  assert.throws(()=>plan.changeAllocation(customers(),'kWh',[null]),/profile/);
});

test('navigation targets the customer table and handles inactive sales and annual retail multiplier separately',()=>{
  const p=plan.setGrowthMode(project(),true);
  p.demand_plan=customers();
  const row=p.demand_plan.categories[0];
  assert.deepEqual(checks(p),[]);
  for(const patch of [{name:'Public Services'},{opening_users:-1},{users:[1.5]},{users:[0]},{energy:[69]},{fee:[null]},{tariff:[-1]},{users:[1,2,3,4,5,6]}]){
    p.demand_plan.categories[0]={...row,...patch};
    const problems=checks(p);
    assert.equal(problems.length,1);assert.equal(problems[0].path,'demand_plan');assert.equal(problems[0].yearGroup,'Demand and users');
  }
  p.demand_plan.categories[0]=row;
  assert.equal(prepareInputs(p).years[0].revenue_multiplier,1);
  p.years[1].revenue_multiplier=-.1;
  assert.equal(checks(p,'Annual adjustments')[0].path,'years.1.revenue_multiplier');
  assert.equal(checks(p,'Annual adjustments')[0].yearGroup,'Prices and revenues');
  p.settings.revenue_mode='Export only';row.tariff=[null];
  assert.deepEqual(checks(p),[]);
  assert.equal(prepareInputs(p).years[1].revenue_multiplier,1);
  p.settings.operation_year=2026.5;
  assert.equal(checks(p)[0].yearGroup,'Financial assumptions');
  assert.equal(checks(p)[0].path,'settings.operation_year');
});

test('scenario controls reject legacy category inputs, retain active sales and apply mature profile overrides',()=>{
  const p=plan.setGrowthMode(project(),true);p.demand_plan=customers();
  assert.equal(system.targetEnabled(p,'years.*.hh_tariff'),false);
  assert.equal(system.targetEnabled(p,'years.6.profile'),false);
  assert.equal(system.targetEnabled(p,'years.11.revenue_multiplier'),true);
  assert.equal(system.targetEnabled(p,'settings.pv_degradation_pct'),false);
  p.scenarios=[{name:'Check',budget_mode:'None',enabled:true,changes:[{target:'years.*.hh_share',value:90}]}];
  assert(checks(p,'Scenarios').some(x=>x.message.includes('three-category')));
  p.scenarios[0].changes=[{target:'years.5.profile',value:'Mature'}];
  const scenario=system.resolveScenarioInputs(p,p.scenarios[0]);
  assert(scenario.years.slice(4).every(y=>y.profile==='Mature'));
  assert.equal(p.years[4].profile,'Base');
  p.settings.revenue_mode='Export only';
  assert.equal(system.targetEnabled(p,'years.11.revenue_multiplier'),false);
});

test('hour limits follow calendar sizes, priority requires priority demand and inactive settings stay optional',()=>{
  const p=project();
  const has=key=>checks(p,'Supply').some(x=>x.path==='settings.'+key);
  Object.assign(p.settings,{priority_mode:'None',service_enabled:false,service_min:null,pv_degradation_pct:101});
  assert(!has('service_min'));assert(!has('pv_degradation_pct'));
  p.configuration.components.pv=true;
  assert(has('pv_degradation_pct'));
  Object.assign(p.settings,{service_enabled:true,service_scope:'Priority',service_unit:'Hours'});
  assert(has('service_scope'));assert(has('service_min'));
  p.settings.priority_mode='Profile';
  assert(!has('service_scope'));
  p.profiles.forEach(row=>row.priority_load_kW=0);
  assert(has('service_scope'));
  p.settings.service_scope='Total';
  for(const [service_period,maximum] of [['Daily',24],['Weekly',168],['Monthly',744],['Annual',8784]]){
    Object.assign(p.settings,{service_period,service_min:maximum});assert(!has('service_min'));
    p.settings.service_min+=.25;assert(has('service_min'));
  }
  Object.assign(p.settings,{service_unit:'Percent',service_min:100});assert(!has('service_min'));
  p.settings.service_min=100.1;assert(has('service_min'));
});

test('rendered demand form exposes a clear opt-in, sizing year, existing connections and annual currency controls',()=>{
  const source=read('../app/DemandPlan.tsx');
  const compiled=ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX}}).outputText;
  const module={exports:{}},imports={'react/jsx-runtime':jsxRuntime,react:React,'./workflow':{fieldId},'./system-options':system,
    './demand-plan':plan,'./simulation-pathways':simulation,'./currency-inputs':{inputCurrency},'./InfoPopover':{default:()=>null},'./demand-plan.css':{}};
  vm.runInNewContext(compiled,{module,exports:module.exports,require:key=>imports[key]});
  const p=plan.setGrowthMode(project(),true);
  const html=key=>renderToStaticMarkup(React.createElement(module.exports[key],{project:p,change(){}}));
  assert.match(html('GrowthPlan'),/Sizing year/);
  assert.equal(html('GrowthPlan').match(/Duplicate a profile for year/g).length,5);
  assert.match(html('DemandCategories'),/Public services opening users/);
  assert.match(html('DemandCategories'),/Base tariffs/);
  assert.match(html('DemandCategories'),/Paste connected users from Excel/);
  p.configuration.demand_categories=false;
  assert.match(html('DemandCategories'),/Add demand categories/);
  assert.doesNotMatch(html('DemandCategories'),/opening users/);
});

test('switching annual pathways does not silently reactivate a hidden estimation preference',()=>{
 const p=project();p.settings.growth_enabled=false;p.settings.estimate_energy=true;
 const on=plan.setGrowthMode(p,true);
 assert.equal(on.settings.growth_enabled,true);
 assert.equal(on.settings.estimate_energy,false);
 on.settings.estimate_energy=true;
 const off=plan.setGrowthMode(on,false);
 assert.equal(off.settings.growth_enabled,false);
 assert.equal(off.settings.estimate_energy,false);
 const again=plan.setGrowthMode(off,true);
 assert.equal(again.settings.estimate_energy,false);
});

test('choosing a repeated annual input retains 20 economic years, prices and source profiles',()=>{
 const growing=plan.setGrowthMode(project(),true);
 const supplied=plan.duplicateProfile(growing,'Base',4,'Year 5',20);
 supplied.grand_total={first:'Base',last:'Year 5',names:['Base','Base','Base','Base','Year 5'],supplied:[true,false,false,false,true]};
 supplied.settings.estimate_energy=true;
 supplied.settings.post_growth_pct=3;
 supplied.years[7].discount=12;
 const original=structuredClone(supplied);
 const repeated=plan.chooseAnnualDemandPath(supplied,'repeated');
 assert.equal(simulation.annualDemandPath(repeated),'repeated');
 assert.equal(repeated.settings.life,20);
 assert.deepEqual(repeated.years.map(y=>y.profile),Array(20).fill('Base'));
 assert.equal(repeated.settings.growth_enabled,false);
 assert.equal(repeated.settings.estimate_energy,false);
 assert.equal(repeated.settings.post_growth_pct,0);
 assert.equal(repeated.settings.inputs_reviewed,false);
 assert.equal(repeated.years[7].discount,12);
 assert.equal(simulation.canEstimateYears(repeated),false);
 assert.ok(!('grand_total' in repeated));
 assert.deepEqual(repeated.profiles,original.profiles);
 assert.deepEqual(supplied,original,'do not mutate saved growth input');
 const again=plan.chooseAnnualDemandPath(repeated,'growth');
 assert.equal(again.settings.growth_enabled,true);
 assert.equal(again.settings.estimate_energy,false,'year estimates require an explicit choice');
 assert.equal(simulation.canEstimateYears(again),true);
});

test('guided choice explains why one input year differs from 20 economic years',()=>{
 const source=read('../app/AnnualDemandPathway.tsx');
 const compiled=ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX}}).outputText;
 const module={exports:{}},imports={'react/jsx-runtime':jsxRuntime,'./workflow':{fieldId},'./demand-plan':plan,'./simulation-pathways':simulation,'./demand-plan.css':{}};
 vm.runInNewContext(compiled,{module,exports:module.exports,require:key=>imports[key]});
 const render=p=>renderToStaticMarkup(React.createElement(module.exports.default,{project:p,change(){},onProfiles(){},onYears(){}}));
 const normal=render(project());
 assert.match(normal,/One annual profile, repeated/);
 assert.match(normal,/Up to five years of demand growth/);
 assert.match(normal,/20-year economic life/);
 assert.match(normal,/Selected: one repeated input year/);
 const growth=render(plan.setGrowthMode(project(),true));
 assert.match(growth,/Selected: five-year demand growth/);
});
