import test from 'node:test';
import assert from 'node:assert/strict';
import {annualComparisons,budgetSummary,finiteNumber,incrementalNpv,unservedValueContribution} from '../app/financial-comparison.ts';

function entry(){return {
  case:{budget_mode:'None'},inputs:{settings:{life:2}},
  result:{npv_basis:'Versus BAU',npv:135,boq:{gross:500,grants:400,equity:100,assets:{pv:200,battery:200,power:100}},financial:{npv:-265,years:[{year:1,grid_cost:80,diesel_cost:10,om:5,unserved_cost:10,factor:.9,cash:-105},{year:2,unserved_cost:20,factor:.8}]},annual:[{year:1,load:1000,served:990,unserved:10,grid:600,diesel:100,pv:300}]},
  bau:{financial:{npv:-400,years:[{year:1,grid_cost:100,diesel_cost:20,om:5,unserved_cost:20,factor:.9,cash:-145},{year:2,unserved_cost:30,factor:.8}]},annual:[{year:1,load:1000,served:980,unserved:20,grid:800,diesel:200,pv:0}]},
};}

test('NPV benefit is project minus simulated BAU, including a zero benefit',()=>{
  const e=entry();assert.equal(incrementalNpv(e),135);
  e.result.npv=999;assert.equal(incrementalNpv(e),135,'reconcile the financial values, not an unexplained headline');
  e.result.financial.npv=-400;assert.equal(incrementalNpv(e),0);
  e.result.financial.npv=-500;assert.equal(incrementalNpv(e),-100);
});

test('absolute, missing and incomplete BAU results never become an investment benefit',()=>{
  const e=entry();e.result.npv_basis='Absolute';assert.equal(incrementalNpv(e),null);
  e.result.npv_basis='Versus BAU';delete e.bau;assert.equal(incrementalNpv(e),null);
  e.bau={financial:{npv:null}};assert.equal(incrementalNpv(e),null);
  e.bau.financial.npv=-400;e.result.financial.npv=Infinity;assert.equal(incrementalNpv(e),null);
  assert.equal(incrementalNpv(),null);
});

test('monetized unserved energy is separated with its correct sign and discount factors',()=>{
  const e=entry();assert.equal(unservedValueContribution(e),17);
  const swapped=entry();[swapped.bau.financial,swapped.result.financial]=[swapped.result.financial,swapped.bau.financial];
  assert.equal(unservedValueContribution(swapped),-17);
  e.result.financial.years[0].factor=null;assert.equal(unservedValueContribution(e),null,'missing discount factors are not zero');
});

test('annual comparison uses matching years, project-minus-BAU deltas and percentage points',()=>{
  const e=entry();e.bau.financial.years.reverse();
  const c=annualComparisons(e);assert.equal(c.year,1);
  const grid=c.financial.find(row=>row.key==='grid_cost');assert.equal(grid.bau,100);assert.equal(grid.project,80);assert.equal(grid.difference,-20);
  assert.equal(c.financial.find(row=>row.key==='cash').difference,40);
  const served=c.energy.find(row=>row.key==='served_pct');assert.equal(served.project,99);assert.equal(served.bau,98);assert.equal(served.difference,1);
  e.bau.financial.years=e.bau.financial.years.filter(row=>row.year!==1);
  assert.equal(annualComparisons(e).financial[0].difference,null,'never compare against a different BAU year');
});

test('without BAU the annual view retains project data but no reference or difference',()=>{
  const e=entry();e.result.npv_basis='Absolute';delete e.bau;
  const c=annualComparisons(e);assert.equal(c.financial[0].project,80);assert.equal(c.financial[0].bau,null);assert.equal(c.financial[0].difference,null);
  e.result.annual[0].load=0;assert.equal(annualComparisons(e).energy.find(row=>row.key==='served_pct').project,null);
});

test('no budget is distinct from within budget even if the engine check is true',()=>{
  const e=entry();e.result.within_budget=true;const b=budgetSummary(e);
  assert.equal(b.mode,'None');assert.deepEqual(b.limits,[]);assert.equal(b.referenceOnly,false);
});

test('shared budget compares gross initial investment before grants',()=>{
  const e=entry();e.case={budget_mode:'Shared',total_budget:450};
  const b=budgetSummary(e);assert.equal(b.limits[0].investment,500);assert.equal(b.limits[0].remaining,-50);assert.equal(b.limits[0].within,false);
  e.case.total_budget=500;assert.equal(budgetSummary(e).limits[0].within,true);
  e.case.total_budget=null;assert.equal(budgetSummary(e).limits[0].within,null);
});

test('separate limits include battery energy and inverter; missing values stay missing',()=>{
  const e=entry();e.case={budget_mode:'Separate',pv_budget:250,bess_budget:300};
  const b=budgetSummary(e);assert.equal(b.limits[0].remaining,50);assert.equal(b.limits[1].investment,300);assert.equal(b.limits[1].remaining,0);
  delete e.result.boq.assets.power;assert.equal(budgetSummary(e).limits[1].investment,null);
  e.inputs.configuration={components:{pv:false,battery:true}};assert.equal(budgetSummary(e).limits.length,1);
});

test('the unconstrained alternative is explicitly checked against the original budget',()=>{
  const e=entry();e.budget_variant='without';e.budget_reference={budget_mode:'Shared',total_budget:450};
  const b=budgetSummary(e);assert.equal(b.referenceOnly,true);assert.equal(b.mode,'Shared');assert.equal(b.limits[0].remaining,-50);
});

test('number parsing does not turn blank or invalid values into zeros',()=>{
  for(const value of [null,undefined,'',' ',false,NaN,Infinity,'unknown'])assert.equal(finiteNumber(value),null);
  assert.equal(finiteNumber(0),0);assert.equal(finiteNumber('0'),0);
});
