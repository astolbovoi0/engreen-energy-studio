import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {advancedFinance,pickFinanceMode,activeFinanceInputs,multiplierTarget} from '../app/finance-mode.ts';
import {freshProject,issuesFor,prepareInputs} from '../app/workflow.ts';
import {makeSnapshot,restoreSnapshot,projectSignature,runForDownload} from '../app/project-state.ts';

const seed=JSON.parse(readFileSync(new URL('../public/defaults.json',import.meta.url)));
test('Basic is lightweight and report assumptions do not invalidate dispatch',()=>{
  const base=freshProject(seed);
  assert.equal(advancedFinance(base),false);
  const next=pickFinanceMode(base,'advanced');
  next.financial_analysis.options={debtEnabled:true,tenor:5};
  assert.equal(advancedFinance(next),true);
  assert.equal(projectSignature(next),projectSignature(base));
  assert.equal(prepareInputs(next).financial_analysis,undefined);
  assert.deepEqual(runForDownload({project:base},next).project.financial_analysis,next.financial_analysis);
  const restored=restoreSnapshot(makeSnapshot(next)).project;
  assert.deepEqual(restored.financial_analysis,next.financial_analysis);
});

test('legacy schedules remain visible, Basic pauses them without deleting them',()=>{
  const p=freshProject(seed);
  Object.assign(p.years[0],{grid_factor:1.04,om_factor:0,replacement_factor:1.12,om_factor_pv:2,revenue_multiplier:1.05,discount:6});
  const copy=structuredClone(p);
  assert(advancedFinance(p));
  const basic=pickFinanceMode(p,'basic');
  const prepared=prepareInputs(basic);
  for(const key of ['grid_factor','om_factor','replacement_factor','revenue_multiplier'])assert.equal(prepared.years[0][key],1);
  assert.equal(prepared.years[0].discount,6);
  assert.equal(prepared.years[0].om_factor_pv,undefined);
  assert.notEqual(projectSignature(basic),projectSignature(p));
  assert.equal(projectSignature(pickFinanceMode(basic,'advanced')),projectSignature(p));
  assert.deepEqual(p,copy);
});
test('inactive multiplier overrides do not silently reappear in scenario calculations',()=>{
  const p=freshProject(seed);
  p.scenarios[0].changes=[{target:'years.*.replacement_factor_battery',value:1.3},{target:'years.2.grid_factor',value:1.2},{target:'settings.buy_price',value:0.22}];
  assert(advancedFinance(p));
  assert(multiplierTarget('years.2.replacement_factor_battery'));
  assert(!multiplierTarget('years.2.discount'));
  const active=activeFinanceInputs(pickFinanceMode(p,'basic'));
  assert.deepEqual(active.scenarios[0].changes,[p.scenarios[0].changes[2]]);
  assert.equal(p.scenarios[0].changes.length,3);
});
test('disabled finance modules cannot block a basic run',()=>{
  const p=pickFinanceMode(freshProject(seed),'advanced');
  p.financial_analysis.options={debtEnabled:true,tenor:-1};
  p.years[0].om_factor_pv=-1;
  const paths=p=>issuesFor(p,'Annual adjustments',{},{}).map(v=>v.path);
  assert(paths(p).includes('financial_analysis'));
  assert(paths(p).includes('years.0.om_factor_pv'));
  const basic=pickFinanceMode(p,'basic');
  assert(!paths(basic).includes('financial_analysis'));
  assert(!paths(basic).includes('years.0.om_factor_pv'));
});
