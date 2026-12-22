import test from 'node:test';
import assert from 'node:assert/strict';
import {reportingEntry} from '../app/currency-inputs.ts';
import {financialStatement,statementForExport} from '../app/statement-export.ts';

const settings={base_currency:'USD',display_currency:'ZAR',fx_rate:2};
const makeProject=(options,mode='advanced')=>({settings,financial_analysis:{mode,options}});
const makeSide=(net_capex,revenue)=>({
  dispatch:[{privateField:'intervals are not part of this payload'}],
  financial:{net_capex,years:[1,2].map(year=>({year,factor:1,revenue,opex:0,replacement:0,residual:0}))},
});
const makeEntry=capex=>({inputs:{settings},result:makeSide(capex,80),bau:makeSide(20,5)});
const line=(payload,label)=>payload.sections.flatMap(section=>section.lines).find(row=>row.label===label)?.values;
const kpi=(payload,label)=>payload.kpis.find(row=>row.label===label)?.value;

test('basic, multipliers alone and paused modules do not add a statement',()=>{
  assert.equal(statementForExport(makeProject({taxEnabled:true},'basic'),makeEntry(100)),undefined);
  assert.equal(statementForExport(makeProject({}),makeEntry(100)),undefined);
  assert.equal(statementForExport(makeProject({dsraEnabled:true,debtEnabled:false}),makeEntry(100)),undefined);
});

test('each candidate uses its own BAU delta and converts money exactly once, like Economics',()=>{
  const project=makeProject({extraCostsEnabled:true,items:[
    {label:'Maintenance',kind:'cost',amount:2,start:2,end:2,escalationPct:0},
  ]});
  for(const capex of [100,125]){
    const raw=makeEntry(capex);
    const original=structuredClone(raw);
    const payload=statementForExport(project,raw);
    assert.deepEqual(payload,financialStatement(project,reportingEntry(raw),'ZAR'));
    assert.deepEqual(raw,original);
    assert.equal(payload.currency,'ZAR');
    assert.deepEqual(line(payload,'Project cash flow'),[-2*(capex-20),150,146]);
    assert.equal(kpi(payload,'Project NPV'),296-2*(capex-20));
    assert.equal(line(payload,'DSCR'),undefined);
    assert.equal(line(payload,'Balance difference'),undefined);
    assert.doesNotMatch(JSON.stringify(payload),/privateField|dispatch/);
  }
});

test('construction, financing, reserves and taxes preserve all periods and the balance check',()=>{
  const p=makeProject({debtEnabled:true,tenor:2,debtPct:50,interestPct:5,dsraEnabled:true,
    constructionEnabled:true,constructionYears:2,constructionShares:[25,75],
    workingCapitalEnabled:true,taxEnabled:true,taxPct:20,depreciationYears:2});
  const s=statementForExport(p,makeEntry(100));
  assert.deepEqual(s.periods.map(p=>p.label),['Build 1','Build 2','Year 0','Year 1','Year 2']);
  assert.deepEqual(line(s,'Drawdown'),[20,60,0,0,0]);
  assert.ok(line(s,'Balance difference').every(n=>Math.abs(n)<1e-8));
  assert.equal(kpi(s,'Minimum DSCR'),Math.min(...line(s,'DSCR').slice(3)));
  assert.ok(kpi(s,'Equity IRR')>0);
  assert.equal(kpi(s,'Target DSCR'),1.2);
  assert.equal(line(s,'Equity cash flow').length,5);
  const noLoan=statementForExport(p,makeEntry(20));
  assert.equal(kpi(noLoan,'Minimum DSCR'),undefined);
  assert.ok(noLoan.notices.length>0);
});

test('reject invalid finance inputs and incomplete data before writing a workbook',()=>{
  assert.throws(()=>statementForExport(makeProject({debtEnabled:true,tenor:3}),makeEntry(100)),/Loan duration/);
  const entry=makeEntry(100);
  entry.bau.financial.years.pop();
  assert.throws(()=>statementForExport(makeProject({taxEnabled:true}),entry),/baseline/);
});
