import test from 'node:test';
import assert from 'node:assert/strict';
import {currencyIssues,inputCurrency,reportingEntry,reportingResult,reportingDispatchValue,reportingDispatchRows} from '../app/currency-inputs.ts';
import {profileImportPlan} from '../app/profile-import.ts';
import {columnImportPlan} from '../app/profile-inputs.ts';

const project=()=>({settings:{base_currency:'USD',display_currency:'GBP',fx_rate:.8,step:.25},profiles:[],years:[],currency_inputs:{groups:{pv:'EUR',revenue:'ZAR',grid_purchase:'ZAR'},rates:{EUR:{base:'USD',rate:2,date:'2026-12-01',source:'Manual planning assumption'},ZAR:{base:'USD',rate:.1,date:'2026-12-01',source:'Manual planning assumption'}}}});
test('input labels and import checks follow the source category, not reporting currency',()=>{
  const p=project();
  assert.equal(inputCurrency(p,'settings.capex_pv'),'EUR');assert.equal(inputCurrency(p,'boq_rates.21'),'EUR');
  assert.equal(inputCurrency(p,'settings.sell_price'),'ZAR');assert.equal(inputCurrency(p,'years.3.capacity_revenue'),'ZAR');
  assert.equal(inputCurrency(p,'settings.capex_battery'),'USD');
  const row={profile:'Base',timestamp:'2027-01-01 00:00:00',load_kW:10,grid_price:2,export_price:1};
  const parsed={profiles:[row],source:{price_currencies:{grid_price:'ZAR',export_price:'ZAR'}},summary:{inferred_step:.25}};
  assert.equal(profileImportPlan(p,parsed,'add',.25).error,'');
  p.profiles=[row];assert.equal(columnImportPlan(p,parsed,['grid_price','export_price'],.25).error,'');
  const wrong={...parsed,source:{price_currencies:{grid_price:'EUR'}}};
  assert.match(columnImportPlan(p,wrong,['grid_price'],.25).error,/input currency/);
});

test('BAU investment and ongoing costs share the existing-assets input currency',()=>{
  const p=project();
  assert.equal(inputCurrency(p,'bau_initial_capex'),'USD');
  p.currency_inputs.groups.existing_assets='EUR';
  assert.equal(inputCurrency(p,'bau_initial_capex'),'EUR');
  assert.equal(inputCurrency(p,'settings.bau_om_pv'),'EUR');
});

test('changing calculation currency invalidates source cross rates and points to editable fields',()=>{
  const p=project();assert.deepEqual(currencyIssues(p),[]);
  p.settings.base_currency='GBP';
  assert.ok(currencyIssues(p).some(issue=>issue.path==='currency_inputs.rates.EUR.rate'&&/calculation currency/.test(issue.message)));
  delete p.currency_inputs.rates.EUR;
  const issues=currencyIssues(p);assert.ok(issues.some(issue=>issue.path.endsWith('.date')));assert.ok(issues.some(issue=>issue.path.endsWith('.source')));
});

function entry(){
  const financial={npv:200,npc:800,lcoe_gross:.2,lcoe_net:.16,discounted_cost:1000,discounted_energy:5000,gross_capex:1000,net_capex:800,years:[{year:1,discount:5,factor:.95,retail:400,revenue:500,grid_cost:100,diesel_cost:50,fuel_litres:20,om:20,opex:170,unserved_cost:10,replacement:0,residual:0,cash:320,discounted_cash:304,discounted_energy:500,discounted_cost:161.5,emissions:30}]};
  const result={npv:250,irr:.15,irr_status:'OK_UNIQUE',financial_irr:.12,financial,boq:{gross:1000,equity:800,grants:200,converted_total:800,assets:{pv:600,battery:400},rates:{21:100,87:1000,88:800,89:900,90:1200},quantities:{21:6,87:.1,88:.05,89:.2,90:.15},totals:{21:600,87:100,88:40,89:180,90:180,93:1000},items:[{rate:100,cost:600,quantity:6}]},annual:[{year:1,load:5000,served:4900,grid_cost:100,export_revenue:30}],dispatch:[{load:10,grid_price:2}],sizes:{pv:6,battery:4},incremental_cash_flows:[-800,320],financial_incremental_cash_flows:[-800,330]};
  return {name:'Base',inputs:{settings:{...project().settings,community_contribution:20,unserved_cost:1},years:[]},result,bau:{...result,npv:-50,financial:{...financial,npv:-50}},case:{budget_mode:'Shared',total_budget:1100},search:{pareto:{points:[{id:'p1',gross_capex:1000,net_capex:800,sizes:result.sizes,values:{npv_vs_bau:250,lcoe_net:.16,irr_vs_bau_pct:15,served_pct:98,emissions_kg:30},metrics:{npv_vs_bau:250,lcoe_net:.16,irr_vs_bau_pct:15}}]}}};
}
test('reporting view converts money consistently while preserving dispatch, sizes, percentages and IRR',()=>{
  const raw=entry(),snapshot=structuredClone(raw),view=reportingEntry(raw);
  assert.equal(view._reporting_currency,'GBP');assert.equal(view.result.financial.npv,160);assert.equal(view.bau.financial.npv,-40);assert.equal(view.case.total_budget,880);
  assert.equal(view.result.boq.rates[87],800,'tax base is monetary');assert.equal(view.result.boq.quantities[87],.1,'tax percentage is unchanged');
  assert.equal(view.result.boq.items[0].cost,480);assert.equal(view.result.boq.items[0].quantity,6);
  assert.equal(view.result.financial.discounted_energy,5000);assert.equal(view.result.financial.years[0].emissions,30);assert.equal(view.result.financial.years[0].fuel_litres,20);
  assert.equal(view.result.irr,.15);assert.equal(view.result.financial_irr,.12);assert.equal(view.result.financial.years[0].factor,.95);
  assert.equal(view.search.pareto.points[0].values.npv_vs_bau,200);assert.equal(view.search.pareto.points[0].values.irr_vs_bau_pct,15);
  assert.equal(view.result.dispatch,raw.result.dispatch,'the full chronological array is not copied on navigation');assert.equal(view.result.sizes,raw.result.sizes);
  assert.deepEqual(raw,snapshot);assert.equal(reportingEntry(raw),view,'repeat renders reuse the immutable display view');assert.equal(reportingEntry(view),view,'nested display components cannot convert twice');
});
test('reporting an invalid legacy rate never relabels unconverted values',()=>{
  const raw=entry();raw.inputs.settings.fx_rate=0;
  const r={project:{settings:raw.inputs.settings},results:[raw]};
  assert.equal(reportingResult(r).project.settings.base_currency,'USD');assert.equal(reportingResult(r).results[0],raw);
});

test('dispatch tariff cells and CSV use the output currency without converting energy or mutating saved rows',()=>{
  const raw=entry();raw.result.dispatch=[{timestamp:'2027-01-01 00:00:00',load:10,soc_end:12,grid_price:2,export_price:1}];
  const view=reportingEntry(raw),before=structuredClone(raw.result.dispatch);
  assert.equal(reportingDispatchValue(view,'grid_price',2),1.6);
  assert.equal(reportingDispatchValue(view,'load',10),10);
  const csvRows=reportingDispatchRows(view);
  assert.equal(csvRows[0].grid_price,1.6);assert.equal(csvRows[0].export_price,.8);
  assert.equal(csvRows[0].load,10);assert.equal(csvRows[0].soc_end,12);
  assert.deepEqual(raw.result.dispatch,before);
  assert.equal(view.result.dispatch,raw.result.dispatch);
  assert.equal(reportingDispatchRows(raw),raw.result.dispatch);
});
