import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {freshProject, issuesFor, prepareInputs} from '../app/workflow.ts';
import {beginAnalysis} from '../app/study-workspace.ts';
import {reviewRows} from '../app/review-inputs.ts';

const read = file => readFileSync(new URL('../' + file, import.meta.url), 'utf8');
const schema = JSON.parse(read('public/schema.json'));
function project() {
  const p = freshProject(JSON.parse(read('public/defaults.json')));
  Object.assign(p.configuration.components, {pv:true, battery:true});
  Object.assign(p.settings, {study:'Optimize', base_currency:'USD'});
  return p;
}

test('one project chooser in sizing setup and one independent chooser per scenario', () => {
  const page = read('app/page.tsx');
  const chooser = read('app/BudgetInputs.tsx');
  assert.equal(page.match(/\bbudgetFields\(0\)/g)?.length, 1);
  assert.match(page, /How would you like to size the system\?[\s\S]*?!isAnalysis\(p\)&&[\s\S]*?budgetFields\(0\)/);
  assert.equal(page.match(/\bbudgetFields\(index\)/g)?.length, 1);
  assert.doesNotMatch(page, /<BudgetRunOption\b/);
  assert.deepEqual(Array.from(chooser.matchAll(/\boption\('([^']+)'/g), m => m[1]), ['None','Shared','Separate']);
  assert.equal(chooser.match(/<BudgetRunOption\b/g)?.length, 1);
  assert.equal(chooser.match(/type="checkbox"/g)?.length, 1);
});

test('an optional comparison is active only on a capped optimization', () => {
  const p = project();
  const item = p.scenarios[0];
  Object.assign(item, {total_budget:235000, pv_budget:125000, bess_budget:110000});
  for (const study of ['Optimize', 'Simulate']) {
    p.settings.study = study;
    for (const mode of ['None','Shared','Separate']) {
      Object.assign(item, {budget_mode:mode, run_without_budget:true});
      const active = study === 'Optimize' && mode !== 'None';
      assert.equal(prepareInputs(p).scenarios[0].run_without_budget, active ? true : undefined);
      const review = Object.fromEntries(reviewRows(p, item));
      assert.equal(review['Budget searches'], active ? 'Within budget and without budget' : undefined);
    }
  }
});

test('a budget override belongs to the edited case, with validation targeting the missing amount', () => {
  const source = project();
  Object.assign(source.scenarios[0], {budget_mode:'Shared', total_budget:235000});
  const before = structuredClone(source);
  const workspace = beginAnalysis(source);
  workspace.scenarios.push({...workspace.scenarios[0], name:'Alternative', budget_mode:'Separate',
    pv_budget:125000, bess_budget:null, run_without_budget:true});
  const budgetIssues = () => issuesFor(workspace,'Scenarios',schema,{}).filter(x=>x.path.endsWith('_budget'));
  assert.deepEqual(budgetIssues().map(x=>x.path), ['scenarios.1.bess_budget']);
  workspace.scenarios[1].bess_budget = 110000;
  assert.deepEqual(budgetIssues(), []);
  const [reference, alternative] = prepareInputs(workspace).scenarios;
  assert.equal(reference.total_budget,235000);
  assert.equal(reference.run_without_budget,undefined);
  assert.equal(alternative.run_without_budget,true);
  assert.equal(alternative.bess_budget,110000);
  assert.equal(alternative.pv_budget,125000);
  assert.deepEqual(source,before);
});
