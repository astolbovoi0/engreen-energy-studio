import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import React from 'react';
import * as jsx from 'react/jsx-runtime';
import {renderToStaticMarkup} from 'react-dom/server';
import * as money from '../app/currency-inputs.ts';
import * as finance from '../app/financial-comparison.ts';
import * as search from '../app/sizing-search.ts';

const stub=()=>null;
const deps={'react/jsx-runtime':jsx,'./financial-comparison':finance,'./currency-inputs':money,
  './sizing-search':search,'./InfoPopover':{default:stub,HelpNote:stub},'./help-content':{BudgetPolicyHelp:stub},
  './InvestmentReturns':{default:stub},'./EnergyFlowOverview':{default:stub},'./results-dashboard.css':{}};
function load(name){
  const source=fs.readFileSync(new URL('../app/'+name+'.tsx',import.meta.url),'utf8');
  const code=ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2022,
    module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX}}).outputText;
  const exports={};
  vm.runInNewContext(code,{exports,require:n=>deps[n]});
  return props=>renderToStaticMarkup(React.createElement(exports.default,{stale:false,kpis:[],currency:'EUR',...props}));
}
const dashboard=load('ResultsDashboard'),comparison=load('BudgetComparison');
const settings={base_currency:'EUR',display_currency:'ZAR',fx_rate:2,life:5};
function run(mode='Shared',unlimited=false){
  const reference={budget_mode:mode,total_budget:235000,pv_budget:100000,bess_budget:130000};
  return {
    name:unlimited?'Base · Without budget':'Base',source_scenario:'Base',budget_variant:unlimited?'without':'within',
    inputs:{settings},case:unlimited?{budget_mode:'None'}:reference,budget_reference:reference,
    result:{within_budget:true,within_reference_budget:!unlimited,annual:[],financial:{},sizes:{},feasible:true,
      boq:{gross:unlimited?275000:250000,budget_gross:unlimited?250000:225000,
        assets:{pv:110000,battery:120000,power:10000},
        budget_assets:{pv:unlimited?105000:95000,battery:120000,power:10000},grants:50000,equity:unlimited?225000:200000}}
  };
}
test('shared budget, gross CAPEX, excluded spend and remaining amount are reported separately after conversion',()=>{
  const entry=run();
  const html=dashboard({entry});
  assert.match(html,/Gross CAPEX<\/dt><dd>500,000 ZAR/);
  assert.match(html,/Outside the budget<\/dt><dd>50,000 ZAR/);
  assert.match(html,/Counted against budget<\/dt><dd>450,000 ZAR/);
  assert.match(html,/Remaining budget<\/dt><dd>20,000 ZAR/);
  assert.equal(entry.result.boq.budget_gross,225000);
  const result={project:{settings},results:[entry,run('Shared',true)]};
  const table=comparison({result});
  assert.match(table,/Counted against budget · ZAR<\/th><td>450,000<\/td><td>500,000/);
  assert.match(table,/Budget balance · ZAR<\/th><td>20,000<\/td><td>-30,000/);
});
test('separate limits compare selected PV and BESS plus PCS to original limits on both designs',()=>{
  const normal=run('Separate'),alt=run('Separate',true);
  const display=money.reportingEntry(normal);
  const b=finance.budgetSummary(display);
  assert.deepEqual(b.limits.map(l=>[l.investment,l.remaining]),[[190000,10000],[260000,0]]);
  assert.equal(b.outsideInvestment,50000);
  const html=dashboard({entry:money.reportingEntry(alt)});
  assert.match(html,/without the budget limit/);
  assert.match(html,/Over budget<\/dt><dd>10,000 ZAR/);
  const table=comparison({result:{project:{settings},results:[normal,alt]}});
  assert.match(table,/Solar PV balance · ZAR<\/th><td>10,000<\/td><td>-10,000/);
  assert.match(table,/BESS \+ PCS counted · ZAR<\/th><td>260,000<\/td><td>260,000/);
});
test('a budget amount of zero is explicit, missing amounts remain unknown and only legacy runs fall back to gross',()=>{
  const entry=run();
  entry.result.boq.budget_gross=0;
  assert.equal(finance.budgetSummary(entry).countedInvestment,0);
  entry.result.boq.budget_gross=null;
  assert.equal(finance.budgetSummary(entry).outsideInvestment,null);
  delete entry.result.boq.budget_gross;
  assert.equal(finance.budgetSummary(money.reportingEntry(entry)).countedInvestment,500000);
  const rounded=run();
  rounded.result.boq.budget_gross=rounded.case.total_budget+0.9e-7;
  assert.equal(finance.budgetSummary(money.reportingEntry(rounded)).limits[0].remaining,0);
});
