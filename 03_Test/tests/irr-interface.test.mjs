import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {investmentReturns} from '../app/financial-comparison.ts';
import {allIssues,issuesFor} from '../app/workflow.ts';
import {newConfiguration} from '../app/system-options.ts';

const read=name=>JSON.parse(fs.readFileSync(new URL('../public/'+name,import.meta.url),'utf8'));
const spec=read('schema.json');
function project(){const p=read('defaults.json');p.configuration=newConfiguration();p.settings.study='Optimize';p.settings.objective='Max IRR';p.settings.use_bau=false;return p;}
const bauIssues=p=>issuesFor(p,'Project',spec,{}).filter(x=>x.path==='settings.use_bau');

test('IRR is an explicit single and Pareto objective and both require a simulated BAU',()=>{
  assert(spec.groups.Project.find(row=>row[0]==='objective')[5].includes('Max IRR'));
  const p=project();assert.equal(bauIssues(p).length,1);p.settings.use_bau=true;assert.equal(bauIssues(p).length,0);
  p.settings.objective='Multi-objective';p.settings.pareto_objectives=['Max NPV','Max IRR'];
  assert.equal(issuesFor(p,'Project',spec,{}).filter(x=>x.path==='settings.pareto_objectives').length,0);
  p.settings.use_bau=false;assert.equal(bauIssues(p).length,1);
  p.settings.pareto_objectives=['Max IRR','Min LCOE'];assert.equal(bauIssues(p).length,1);
  p.settings.study='Simulate';assert.equal(bauIssues(p).length,0);
});

test('a scenario override selecting IRR is checked against its own BAU setting',()=>{
  const p=project();p.settings.objective='Max load served';p.settings.use_bau=true;
  p.scenarios[0].changes=[{target:'settings.objective',value:'Max IRR'},{target:'settings.use_bau',value:false}];
  const gate=allIssues(p,spec,{}).find(x=>x.sourcePath==='settings.use_bau');
  assert.equal(gate.path,'scenarios.0.changes.1.value');assert.match(gate.message,/IRR/);
});

test('display uses verified incremental IRR fractions and keeps economic and financial scope separate',()=>{
  const e={bau:{},result:{irr_basis:'Versus BAU',irr:.125,irr_status:'OK_UNIQUE',financial_irr:.08,financial_irr_status:'OK_UNIQUE'}};
  assert.equal(investmentReturns(e).economic.value,12.5);assert.equal(investmentReturns(e).financial.value,8);
  e.result.irr=0;assert.equal(investmentReturns(e).economic.value,0);
  e.result.irr=-.25;assert.equal(investmentReturns(e).economic.value,-25);
  e.result.irr=1.5;assert.equal(investmentReturns(e).economic.value,150);
});

test('missing, zero-investment, multiple or ambiguous IRRs are unavailable rather than zero',()=>{
  const e={bau:{},result:{irr_basis:'Versus BAU',irr:.1,irr_status:'MULTIPLE_ROOTS',financial_irr:0,financial_irr_status:'ZERO_INITIAL_INVESTMENT'}};
  assert.equal(investmentReturns(e).economic.value,null);assert.match(investmentReturns(e).economic.explanation,/more than one/);assert.equal(investmentReturns(e).financial.value,null);
  for(const status of ['NO_ROOT','NO_SIGN_CHANGE','AMBIGUOUS_NUMERICAL','NO_INITIAL_OUTFLOW','AMBIGUOUS_REPEATED_OR_CLOSE_ROOTS']){e.result.irr_status=status;assert.equal(investmentReturns(e).economic.value,null);}
  e.result.irr_status='OK_UNIQUE';e.result.irr=NaN;assert.equal(investmentReturns(e).economic.value,null);
  e.result.irr=.1;e.result.irr_basis='Absolute';assert.equal(investmentReturns(e).economic.value,null);
  assert.equal(investmentReturns({bau:{},result:{}}).economic.status,'NOT_CALCULATED');assert.equal(investmentReturns({result:{}}).economic.status,'NO_BAU_REFERENCE');
});
