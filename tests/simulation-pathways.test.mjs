import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {annualDemandPath,annualPathDescription,canEstimateYears,estimatesActive,sizingReferenceYear} from '../app/simulation-pathways.ts';
import {freshProject,prepareInputs,pages,issuesFor} from '../app/workflow.ts';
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

test('five-year profile uploader is gated by the growth route, not the economic lifetime',()=>{
 const source=readFileSync(new URL('../app/page.tsx',import.meta.url),'utf8');
 assert(source.includes("tab==='Project'&&<AnnualDemandPathway"));
 assert(source.includes("p.settings.growth_enabled===true&&<GrandTotalSetup"));
 assert(source.includes("p.settings.growth_enabled===true&&<ForecastImport"));
 assert(!source.includes('Simulation length</h2>'));
 assert(source.includes("p.settings.growth_enabled&&p.grand_total?<GrandTotalSummary"));
});

test('annual multipliers follow base prices, CAPEX and operating costs',()=>{
 const p=freshProject(seed);
 const order=pages(p);
 assert(order.indexOf('Years')<order.indexOf('Energy prices'));
 assert(order.indexOf('Energy prices')<order.indexOf('Annual adjustments'));
 assert(order.indexOf('Operating costs')<order.indexOf('Annual adjustments'));
 assert(order.indexOf('Annual adjustments')<order.indexOf('Review'));
 const revised=structuredClone(p);
 revised.years[0].om_factor=-2;
 assert(!issuesFor(revised,'Years',{},{}).some(x=>x.path==='years.0.om_factor'),'base load setup must not block on a future cost multiplier');
 assert(issuesFor(revised,'Annual adjustments',{},{}).some(x=>x.path==='years.0.om_factor'));
});

test('unused locked advanced finance placeholder is not displayed in project setup',()=>{
 const source=readFileSync(new URL('../app/page.tsx',import.meta.url),'utf8');
 assert(!source.includes('<FinancialMode/>'));
});
