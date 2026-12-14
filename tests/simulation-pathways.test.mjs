import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {annualDemandPath,annualPathDescription,canEstimateYears,estimatesActive,sizingReferenceYear} from '../app/simulation-pathways.ts';
import {freshProject,prepareInputs} from '../app/workflow.ts';
const seed=JSON.parse(readFileSync(new URL('../public/defaults.json',import.meta.url),'utf8'));

test('one repeated 8,760-hour load profile never offers intermediate estimates, even with 20 economic years',()=>{
 const p=freshProject(seed);
 assert.equal(p.settings.life,20);
 assert.equal(annualDemandPath(p),'repeated');
 assert.equal(sizingReferenceYear(p),1);
 assert.equal(canEstimateYears(p),false);
 assert.equal(estimatesActive(p),false);
 assert.equal(p.settings.estimate_energy,false);
 assert.match(annualPathDescription(p),/Every year is simulated/);
 const saved=structuredClone(p);
 saved.settings.estimate_energy=true;
 const prepared=prepareInputs(saved);
 assert.equal(prepared.settings.estimate_energy,false);
 assert.equal(saved.settings.estimate_energy,true,'old saved preference is left untouched');
});

test('five-year growth unlocks optional estimation, never enables it automatically',()=>{
 const p=freshProject(seed);
 p.settings.growth_enabled=true;
 assert.equal(annualDemandPath(p),'growth');
 assert.equal(canEstimateYears(p),true);
 assert.equal(estimatesActive(p),false);
 assert.equal(sizingReferenceYear(p),5);
 p.settings.estimate_energy=true;
 assert.equal(estimatesActive(p),true);
 assert.match(annualPathDescription(p),/intermediate years are estimated/);
 p.settings.life=1;p.years=p.years.slice(0,1);
 assert.equal(canEstimateYears(p),false);
 assert.equal(estimatesActive(p),false);
});

test('distinct annual profiles remain full-dispatch and keep an explicit representative year',()=>{
 const p=freshProject(seed);
 p.years[6].profile='Different';
 p.settings.estimate_energy=true;
 assert.equal(annualDemandPath(p),'custom');
 assert.equal(canEstimateYears(p),false);
 assert.equal(sizingReferenceYear(p),5);
 assert.equal(prepareInputs(p).settings.estimate_energy,false);
 assert.match(annualPathDescription(p),/Every economic year is simulated/);
});

test('simulation-years settings are rendered only for the growth route',()=>{
 const source=readFileSync(new URL('../app/DispatchSetup.tsx',import.meta.url),'utf8');
 assert.match(source,/const estimateAvailable=canEstimateYears\(p\)/);
 assert.match(source,/\{estimateAvailable&&<section className="card dispatch-setup">/);
});
