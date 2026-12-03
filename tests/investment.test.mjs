import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {freshProject,issuesFor,pages,prepareInputs,relevantSetting} from '../app/workflow.ts';
import {preliminary,preliminaryRequired,investmentDefaults} from '../app/investment.ts';
import {withConfiguration} from '../app/system-options.ts';
import {upgradeProject,MODEL_REVISION,SERVICE_REVISION,INVESTMENT_REVISION} from '../app/project-updates.ts';
import {makeSnapshot,restoreSnapshot,bindRunResult,promoteSelectedScenario} from '../app/project-state.ts';
const read=name=>JSON.parse(fs.readFileSync(new URL(name,import.meta.url),'utf8'));
const seed=read('../public/defaults.json'),spec=read('../public/schema.json');
const source=fs.readFileSync(new URL('../app/page.tsx',import.meta.url),'utf8');
const sections=vm.runInNewContext('('+source.split(/const formSections\s*:\s*D\s*=\s*/)[1].split('\n};')[0]+'\n})');
function project(){const p=freshProject(seed);p.settings.base_currency='USD';p.settings.display_currency='USD';p.settings.step=1;p.configuration.components.pv=true;p.components.pv.fixed=10;p.components.grid.fixed=100;return p;}
test('new studies start with preliminary financial costs and omit detailed BoQ steps',()=>{
 const p=project();assert.equal(preliminary(p),true);assert.ok(pages(p).includes('Investment costs'));assert.ok(!pages(p).includes('BoQ rates'));assert.ok(!pages(p).includes('BoQ inputs'));
 const issues=issuesFor(p,'Investment costs',spec,sections);assert.ok(issues.some(x=>x.path==='settings.capex_pv'));assert.ok(issues.some(x=>x.path==='settings.capex_grid'));assert.ok(!issues.some(x=>x.path.startsWith('boq_rates.')));
 assert.equal(relevantSetting(p,'diesel_pf'),false);assert.equal(relevantSetting(p,'main_line'),false);
});
test('preliminary fields use included equipment, optimization bounds and scenario capacities',()=>{
 const p=project();p.components.pv.fixed=0;assert.equal(preliminaryRequired(p,'capex_pv'),false);
 p.scenarios[0].changes=[{target:'components.pv.fixed',value:8}];assert.equal(preliminaryRequired(p,'capex_pv'),true);
 p.scenarios[0].changes=[];p.settings.study='Optimize';p.components.pv.optimize=true;p.components.pv.max=10;assert.equal(preliminaryRequired(p,'capex_pv'),true);
 p.configuration.components.pv=false;assert.equal(preliminaryRequired(p,'capex_pv'),false);
});
test('switching methods and saving retains both price sets without conversion',()=>{
 const p=project();p.settings.capex_pv=700;p.boq_rates['21']=900;p.configuration.extra_costs=true;p.settings.vat=17;
 p.settings.investment_mode='Detailed BoQ';assert.ok(pages(p).includes('BoQ rates'));assert.ok(!pages(p).includes('Investment costs'));
 const restored=restoreSnapshot(makeSnapshot(p,undefined,undefined,{tab:'Project'})).project;restored.settings.investment_mode='Preliminary component costs';
 assert.equal(restored.settings.capex_pv,700);assert.equal(restored.boq_rates['21'],900);assert.equal(restored.settings.vat,17);
 const prepared=prepareInputs(restored);assert.equal(prepared.boq_rates['21'],900);assert.equal(prepared.settings.vat,17);
});
test('existing studies retain detailed costing and receive explicit costing and search update notices',()=>{
 const p=project();p.model_revision=SERVICE_REVISION;delete p.settings.investment_mode;for(const key of Object.keys(investmentDefaults))if(key.startsWith('capex_'))delete p.settings[key];p.boq_rates['21']=450;
 const old=structuredClone(p),q=upgradeProject(p).project;assert.deepEqual(p,old);assert.equal(q.settings.investment_mode,'Detailed BoQ');assert.equal(q.boq_rates['21'],450);assert.equal(q.update_history.length,3);assert.ok(q.update_history.some(x=>x.id===INVESTMENT_REVISION));assert.ok(q.update_history.some(x=>x.id===MODEL_REVISION));assert.equal(upgradeProject(q).upgraded,false);
 assert.equal(withConfiguration(p).settings.investment_mode,'Detailed BoQ');
});
test('unused cost-method scenario entries are retained but do not block or enter the calculation',()=>{
 const p=project();p.settings.capex_pv=500;p.settings.capex_grid=0;p.scenarios[0].changes=[{target:'boq_rates.21',value:null}];
 assert.ok(!issuesFor(p,'Scenarios',spec,sections).some(x=>x.path.endsWith('changes.0.value')));
 const n=prepareInputs(p);assert.ok(!n.scenarios[0].changes.some(x=>x.target==='boq_rates.21'));assert.equal(n.scenarios[0].entered_changes[0].target,'boq_rates.21');assert.equal(p.scenarios[0].changes.length,1);
});
test('adopting a preliminary design preserves retained BoQ values from the saved input set',()=>{
 const p=project();p.configuration.extra_costs=true;p.settings.vat=19;p.boq_rates['21']=812;
 const sizes={pv:10,battery:0,power:0,diesel:0,grid:100};const run={project:p,results:[{name:'Base',case:p.scenarios[0],inputs:{settings:{...p.settings,vat:0},boq_rates:{...p.boq_rates,'21':0}},result:{sizes}}]};
 const promoted=promoteSelectedScenario(run,'Base');assert.equal(promoted.boq_rates['21'],812);assert.equal(promoted.settings.vat,19);assert.equal(promoted.settings.investment_mode,'Preliminary component costs');
});
