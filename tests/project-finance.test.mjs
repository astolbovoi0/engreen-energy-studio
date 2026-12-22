import test from 'node:test';
import assert from 'node:assert/strict';
import {financeDefaults,financeIssues,projectFinance} from '../app/project-finance.ts';

function source(net_capex, revenues, overrides={}) {
  const years=revenues.map((revenue,i)=>({
    year:i+1, factor:1/1.05**(i+1), revenue, opex:0, replacement:0, residual:0,
    ...overrides[i+1],
  }));
  return {financial:{net_capex,years}};
}
const sample=(n=3)=>({result:source(100,Array(n).fill(60))});
const loan={debtEnabled:true,debtPct:60,interestPct:10,tenor:3,grace:1,feePct:1};
const close=(a,b)=>assert.ok(Number.isFinite(a) && Math.abs(a-b)<1e-8, String(a)+' ≠ '+b);
const totals=(rows,key)=>rows.reduce((s,r)=>s+r[key],0);

test('with no modules, project minus BAU reconciles to cash-only flows and annual discount factors',()=>{
  const entry={
    result:source(100,[50,60],{
      1:{opex:10,unserved_cost:70,cash:-30},2:{opex:15,replacement:5,residual:20,unserved_cost:10,cash:50,factor:.85},
    }),
    bau:source(20,[5,5],{
      1:{opex:20,unserved_cost:90,cash:-105},2:{opex:25,residual:1,unserved_cost:0,cash:-19,factor:.85},
    }),
  };
  const original=structuredClone(entry);
  const f=projectFinance(entry);
  assert.deepEqual(entry,original);
  assert.deepEqual(f.errors,[]);
  assert.equal(f.incremental,true);
  assert.equal(f.equity,80);
  assert.equal(f.debt,0);
  assert.equal(f.minDscr,null);
  assert.equal(f.avgDscr,null);
  assert.equal(f.covenantMet,null);
  for (const k of ['cashFlow','projectCashFlow','equityCashFlow'])
    assert.deepEqual(f.rows.map(r=>r[k]),[-80,55,79]);
  close(f.projectNpv,-80+55/1.05+79*.85);
  close(f.equityNpv,f.projectNpv);
  close(f.projectIrr,(55+Math.sqrt(55**2+4*80*79))/160-1);
  close(f.equityIrr,f.projectIrr);
});

test('standalone uses the project schedule, without a fictitious comparator or ENS cash',()=>{
  const f=projectFinance({result:source(100,[80],{1:{cash:-1000,unserved_cost:1080}})});
  assert.equal(f.incremental,false);
  close(f.projectNpv,-100+80/1.05);
  close(f.projectIrr,-.2);
  assert.deepEqual(f.rows.map(r=>r.year),[0,1]);
});

test('linear debt includes interest during principal grace, fee at draw, and the full payoff',()=>{
  const f=projectFinance(sample(),{...loan,repayment:'linear',equityDiscountPct:0});
  assert.deepEqual(f.errors,[]);
  const r=f.rows;
  assert.deepEqual(r.map(x=>x.principal),[0,0,30,30]);
  assert.deepEqual(r.map(x=>x.interest),[0,6,6,3]);
  assert.deepEqual(r.map(x=>x.debtService),[0,6,36,33]);
  assert.deepEqual(r.map(x=>x.closingDebt),[60,60,30,0]);
  assert.deepEqual(r.map(x=>x.equityCashFlow),[-40.6,54,24,27]);
  assert.deepEqual(r.map(x=>x.projectCashFlow),[-100,60,60,60]);
  close(f.equityNpv,-40.6+54+24+27);
  close(f.minDscr,60/36);
  close(f.avgDscr,(60/6+60/36+60/33)/3);
  assert.equal(f.covenantMet,true);
});

test('annuity handles both zero and nonzero rates, including a one-year tenor',()=>{
  for (const interestPct of [0,5,10]) {
    const f=projectFinance(sample(5),{...loan,interestPct});
    const rate=interestPct/100;
    const annual=rate ? 60*rate/(1-(1+rate)**-2) : 30;
    close(f.rows[2].debtService,annual);
    close(f.rows[3].debtService,annual);
    close(totals(f.rows,'principal'),60);
    assert.equal(f.rows[3].closingDebt,0);
    assert.equal(f.rows[4].dscr,null);
    if (!rate) assert.equal(f.rows[1].dscr,null);
  }
  const f=projectFinance(sample(),{...loan,tenor:1,grace:0});
  close(f.rows[1].debtService,66);
});

test('sculpting targets coverage until maturity and reports shortfalls, including forced balloons',()=>{
  const f=projectFinance({result:source(100,[24,24,24])},{...loan,grace:0,repayment:'sculpted',targetDscr:1.2});
  close(f.rows[1].principal,14);
  close(f.rows[2].principal,15.4);
  close(f.rows[1].dscr,1.2);
  close(f.rows[2].dscr,1.2);
  close(f.rows[3].principal,30.6);
  assert.equal(f.rows[3].closingDebt,0);
  assert.equal(f.covenantMet,false);
  assert.ok(f.notices.length>0);
  const poor=projectFinance({result:source(100,[-10,80,40])},{...loan,grace:0,repayment:'sculpted'});
  assert.equal(poor.rows[1].principal,0);
  close(poor.rows[1].debtService,6);
  close(poor.minDscr,-10/6);
  assert.equal(poor.rows[3].dscr,null);
});

test('project taxes exclude the debt shield, equity taxes apply it only once',()=>{
  const tax={taxEnabled:true,taxPct:25,depreciationYears:2};
  const a=projectFinance(sample(),tax);
  const b=projectFinance(sample(),{...tax,...loan});
  assert.deepEqual(b.rows.map(x=>x.depreciation),[0,50,50,0]);
  assert.deepEqual(b.rows.map(x=>x.projectTax),[0,2.5,2.5,15]);
  close(b.rows[1].ebit,10);
  close(b.rows[1].ebt,4);
  close(b.rows[1].tax,1);
  close(b.rows[1].netIncome,3);
  close(b.rows[1].cfads,59);
  close(b.rows[1].equityCashFlow,53);
  close(a.projectNpv,b.projectNpv);
  close(a.projectIrr,b.projectIrr);
});

test('depreciation cohorts start after replacement, sale is taxed against remaining book value',()=>{
  const entry={result:source(100,[100,100,100],{2:{replacement:40},3:{residual:30}})};
  const f=projectFinance(entry,{taxEnabled:true,taxPct:20,depreciationYears:2});
  assert.deepEqual(f.rows.map(r=>r.depreciation),[0,50,50,20]);
  close(f.rows[2].projectCashFlow,50);
  close(f.rows[3].disposalGain,10);
  close(f.rows[3].projectTax,18);
  close(f.rows[3].projectCashFlow,112);
});

test('separate tax loss ledgers apply to positive earnings only',()=>{
  const entry={result:source(100,[20,100,150])};
  const opts={...loan,taxEnabled:true,taxPct:20,depreciationYears:2};
  const a=projectFinance(entry,opts), b=projectFinance(entry,{...opts,lossCarryforward:true});
  assert.equal(a.rows[1].tax,0);
  close(a.rows[2].projectTax,10);
  close(b.rows[2].projectTax,4);
  close(b.rows[2].tax,1.6);
  close(a.rows[3].tax,b.rows[3].tax);
});

test('working capital is recovered in the final year, with no trailing operating costs',()=>{
  const entry={result:source(100,[365,730,730],{1:{opex:73},2:{opex:73}})};
  const f=projectFinance(entry,{workingCapitalEnabled:true,receivableDays:30,payableDays:15});
  assert.deepEqual(f.rows.map(x=>x.workingCapital),[0,27,57,0]);
  assert.deepEqual(f.rows.map(x=>x.changeInWorkingCapital),[0,27,30,-57]);
  assert.deepEqual(f.rows.map(x=>x.projectCashFlow),[-100,265,627,787]);
  close(totals(f.rows,'changeInWorkingCapital'),0);
});

test('construction disburses proportional CAPEX and loan, paying interest in arrears before commissioning',()=>{
  const f=projectFinance(sample(),{...loan,constructionEnabled:true,constructionYears:2,constructionShares:[25,75]});
  assert.deepEqual(f.rows.map(r=>r.year),[-2,-1,0,1,2,3]);
  assert.deepEqual(f.rows.map(r=>r.capex),[25,75,0,0,0,0]);
  assert.deepEqual(f.rows.map(r=>r.drawdown),[15,45,0,0,0,0]);
  assert.deepEqual(f.rows.map(r=>r.constructionInterest),[0,1.5,6,0,0,0]);
  assert.deepEqual(f.rows.map(r=>r.operating),[false,false,false,true,true,true]);
  close(f.constructionInterest,7.5);
  close(f.rows[0].equityCashFlow,-10.6);
  close(f.rows[1].equityCashFlow,-31.5);
  close(f.rows[2].equityCashFlow,-6);
  close(f.rows[3].debtService,6);
  close(f.rows[3].discountFactor,1/1.05**3);
  close(totals(f.rows,'drawdown'),totals(f.rows,'principal'));
});

test('debt reserve uses next year service, releases at maturity, and leaves CFADS unchanged',()=>{
  const debt={...loan,repayment:'linear',constructionEnabled:true};
  const a=projectFinance(sample(),debt),b=projectFinance(sample(),{...debt,dsraEnabled:true,dsraMonths:6});
  assert.deepEqual(b.rows.map(r=>r.dsra),[0,3,18,16.5,0]);
  assert.deepEqual(b.rows.map(r=>r.dsraChange),[0,3,15,-1.5,-16.5]);
  close(b.initialDsra,3);
  close(b.projectNpv,a.projectNpv);
  close(b.minDscr,a.minDscr);
  assert.ok(b.equityNpv<a.equityNpv);
  close(totals(b.rows,'equityCashFlow'),totals(a.rows,'equityCashFlow'));
});

test('overlapping maintenance reserves release once against each replacement',()=>{
  const entry={result:source(100,[60,60,60,60],{2:{replacement:20},3:{replacement:30}})};
  const f=projectFinance(entry,{maintenanceReserveEnabled:true,reserveYears:3});
  assert.deepEqual(f.rows.map(r=>r.maintenanceReserve),[20,40,30,0,0]);
  assert.deepEqual(f.rows.map(r=>r.maintenanceChange),[20,20,-10,-30,0]);
  close(totals(f.rows,'cashFlow'),totals(f.rows,'projectCashFlow'));
  close(f.rows[3].cfads,60);
});

test('annual items start at the entered amount, end inclusively, and apply once to project only',()=>{
  const entry={result:source(100,[10,20,30,40]),bau:source(0,[5,5,5,5])};
  const opts={extraCostsEnabled:true,extraRevenueEnabled:true,items:[
    {kind:'cost',label:'Rent',amount:20,escalationPct:5,start:2,end:3},
    {kind:'revenue',label:'Lease',amount:100,escalationPct:-10,start:1,end:2},
  ]};
  const f=projectFinance(entry,opts);
  assert.deepEqual(f.rows.map(x=>x.extraRevenue),[0,100,90,0,0]);
  assert.deepEqual(f.rows.map(x=>x.extraCosts),[0,0,20,21,0]);
  assert.deepEqual(f.rows.map(x=>x.equityCashFlow),[-100,105,85,4,35]);
  const reporting=projectFinance({...entry,_reporting_factor:2},opts);
  assert.deepEqual(reporting.rows.map(x=>x.extraCosts),[0,0,40,42,0]);
  const off=projectFinance(entry,{...opts,extraCostsEnabled:false});
  close(off.rows[2].projectCashFlow,105);
});

test('invalid inputs never yield false KPI values or schedule rows',()=>{
  const cases=[
    {...loan,tenor:4},{...loan,grace:3},{...loan,interestPct:null},{...loan,debtPct:0},
    {...loan,targetDscr:0},{...loan,repayment:'unknown'},{...loan,dsraEnabled:true,dsraMonths:15},
    {...loan,equityDiscountPct:-100},{workingCapitalEnabled:true,payableDays:-1},
    {taxEnabled:true,taxPct:110},{taxEnabled:true,depreciationYears:0},{maintenanceReserveEnabled:true,reserveYears:.5},
    {constructionEnabled:true,constructionYears:2,constructionShares:[50,40]},
    {constructionEnabled:true,constructionYears:2,constructionShares:[100]},
    {extraCostsEnabled:true,items:[{kind:'cost',label:'',amount:-4,escalationPct:-100,start:2,end:1}]},
  ];
  for (const opts of cases) {
    assert.ok(financeIssues(opts,3).length>0);
    const f=projectFinance(sample(),opts);
    assert.ok(f.errors.length>0);
    assert.deepEqual(f.rows,[]);
    assert.equal(f.projectNpv,null);
  }
  const inactive={...financeDefaults,tenor:null,dsraEnabled:true,dsraMonths:null,taxPct:700,constructionShares:null};
  assert.deepEqual(projectFinance(sample(),inactive),projectFinance(sample()));
});

test('incomplete or misaligned baseline is rejected, negative incremental investment draws no debt',()=>{
  for(const entry of [{},{...sample(),inputs:{settings:{use_bau:true}}},
    {...sample(),bau:source(0,[5])},{...sample(),bau:source(0,[5,5,5],{1:{factor:.8}})},
    {result:source(100,[5],{1:{opex:null}})}]) {
    assert.ok(projectFinance(entry).errors.length>0);
  }
  const f=projectFinance({...sample(),bau:source(150,[0,0,0])},loan);
  assert.equal(f.debt,0);
  assert.equal(f.minDscr,null);
  assert.ok(f.notices.length>0);
  assert.equal(f.projectIrr,null);
});

test('IRR rejects multiple, repeated or absent roots and supports a single non-conventional solution',()=>{
  const irr=(outlay,amounts)=>projectFinance({result:source(outlay,amounts)}).projectIrr;
  assert.equal(irr(100,[230,-132]),null);
  assert.equal(irr(100,[200,-100]),null);
  assert.equal(irr(100,[-5,-2]),null);
  assert.equal(irr(0,[10]),null);
  close(irr(100,[200,-200,100]),0);
  close(irr(1,[2600]),2599);
  close(irr(1,[0,0,0,0,1]),0);
});
