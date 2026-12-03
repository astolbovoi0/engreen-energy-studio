import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import vm from 'node:vm';
import {solarInputStatus} from '../app/solar-inputs.ts';
import {relevantSetting,issuesFor} from '../app/workflow.ts';
import {checks} from '../app/sizing-search.ts';
const read=p=>JSON.parse(fs.readFileSync(new URL(p,import.meta.url),'utf8'));
const seed=read('../public/defaults.json'),spec=read('../public/schema.json');
const page=fs.readFileSync(new URL('../app/page.tsx',import.meta.url),'utf8');
const sections=vm.runInNewContext('('+page.split(/const formSections\s*:\s*D\s*=\s*/)[1].split('\n};')[0]+'\n})');
function project(){const p=structuredClone(seed);p.components.pv.fixed=100;p.components.battery.fixed=500;p.components.diesel.fixed=560;p.profiles=[{profile:'Base',timestamp:'2024-10-01 00:00',load_kW:10,pv_capacity_factor:0},{profile:'Base',timestamp:'2024-10-01 01:00',load_kW:12,pv_capacity_factor:.4}];p.sources=[{kind:'Workbook import',name:'reference.xlsx'}];return p;}
test('complete external solar is accepted with original provenance and incomplete data is blocked',()=>{const p=project(),before=structuredClone(p);assert.equal(solarInputStatus(p).complete,true);assert.equal(solarInputStatus(p).fromPVGIS,false);assert.deepEqual(issuesFor(p,'PVGIS',spec,sections),[]);assert.deepEqual(p,before);p.profiles[1].pv_capacity_factor=' ';assert.equal(solarInputStatus(p).complete,false);assert(issuesFor(p,'PVGIS',spec,sections).some(x=>x.path==='pvgis-production'));});
test('irradiance needs valid PR and every interval',()=>{const p=project();p.settings.pv_mode='Irradiance';p.settings.pv_pr=.85;p.profiles.forEach(r=>r.irradiance_W_m2=300);assert.equal(solarInputStatus(p).complete,true);p.settings.pv_pr=null;assert.equal(solarInputStatus(p).complete,false);p.settings.pv_pr=.85;delete p.profiles[1].irradiance_W_m2;assert.equal(solarInputStatus(p).complete,false);});
test('minimum-plus-reserve mode removes irrelevant percentage and reserve still requires critical profile',()=>{const p=project();p.settings.initial_soc_mode='Minimum plus reserve';p.settings.initial_soc=null;p.settings.reserve_design_enforced=true;p.settings.priority_mode='None';assert.equal(relevantSetting(p,'initial_soc'),false);assert.equal(relevantSetting(p,'initial_soc_mode'),true);const issues=issuesFor(p,'Supply',spec,sections);assert(!issues.some(x=>x.path==='settings.initial_soc'));assert(issues.some(x=>x.path==='settings.priority_mode'));});
test('constraint status explains power and onset violations and undefined IRR without false success',()=>{assert.match(checks({result:{feasible:false,constraint_violations:{battery_power_shortfall_kW:12.68},continuity_violation:0}}),/critical-load power/);assert.match(checks({result:{feasible:false,constraint_violations:{reserve_at_blackout_start_shortfall_kWh:2},continuity_violation:0}}),/blackout onset/);assert.match(checks({search:{objective_status:'NO_FEASIBLE_UNIQUE_IRR'},result:{feasible:true}}),/unique IRR/);assert.equal(checks({result:{feasible:true}}),'Targets met');});
