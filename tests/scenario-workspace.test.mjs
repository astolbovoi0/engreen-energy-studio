import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import * as financeMode from '../app/finance-mode.ts';
import * as workflow from '../app/workflow.ts';
import * as options from '../app/system-options.ts';
import * as units from '../app/input-units.ts';
import * as workspace from '../app/study-workspace.ts';
import * as scenarios from '../app/scenario-workspace.ts';
import {profileCoverage} from '../app/profile-coverage.ts';

const source=fs.readFileSync(new URL('../app/page.tsx',import.meta.url),'utf8');
const ast=ts.createSourceFile('page.tsx',source,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
const declarations=ast.statements.filter(ts.isVariableStatement).flatMap(node=>node.declarationList.declarations);
const constant=(name,bindings={})=>vm.runInNewContext('('+declarations.find(d=>d.name.getText(ast)===name).initializer.getText(ast)+')',bindings);
const formSections=constant('formSections'),pageNames=constant('pageNames',{resultTabs:constant('resultTabs')}),keys=constant('keys'),labels=constant('labels'),yearKeys=constant('yearKeys');
const home=ast.statements.find(node=>ts.isFunctionDeclaration(node)&&node.name?.text==='Home');
const catalog=home.body.statements.find(node=>ts.isFunctionDeclaration(node)&&node.name?.text==='scenarioVariables');
const spec=JSON.parse(fs.readFileSync(new URL('../public/schema.json',import.meta.url),'utf8'));
const seed=JSON.parse(fs.readFileSync(new URL('../public/defaults.json',import.meta.url),'utf8'));
function project(){
 const p=workflow.freshProject(seed);p.settings.investment_mode='Detailed BoQ';p.settings.base_currency='USD';p.settings.display_currency='USD';Object.assign(p.settings,{name:'Scenario checks',step:1,life:1,period_mode:'Annualize sample',buy_price:.2,unserved_cost:0});
 p.components.grid.fixed=100;p.years=p.years.slice(0,1);p.years[0].discount=5;
 p.profiles=[{profile:'Base',timestamp:'2027-01-01 00:00',load_kW:10,grid_price:.2}];return p;
}
function variant(p,changes){p=workspace.beginAnalysis(p);p.scenarios.push({...structuredClone(p.scenarios[0]),name:'Variant',changes});return p;}
function variables(p,index=1){
 const context={p,spec,formSections,pageNames,keys,labels,yearKeys,sensitivityBase:0,...workflow,...options,...units,...scenarios,...financeMode};
 vm.createContext(context);vm.runInContext(ts.transpileModule(catalog.getText(ast),{compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText,context);
 return Array.from(context.scenarioVariables(index));
}
test('Profile to Constant offers the new purchase price in that scenario, without changing the reference',()=>{
 let p=project();p.settings.prices='Profile';p.settings.buy_price=null;p=variant(p,[{target:'settings.prices',value:'Constant'}]);
 assert.ok(variables(p).some(v=>v.target==='settings.buy_price'));
 assert.ok(!variables(p,0).some(v=>v.target==='settings.buy_price'));
 assert.equal(p.analysis_workspace.reference_project.settings.prices,'Profile');
});
test('Off-grid to grid connected offers import size and price only for the connected scenario',()=>{
 let p=project();p.settings.system='Off-grid';p.components.grid.fixed=null;p.settings.buy_price=null;
 p.configuration.components.diesel=true;p.components.diesel.fixed=10;p.boq_rates[28]=300;p.years[0].diesel_price=1;p.years[0].diesel_yield=3;
 p=variant(p,[{target:'settings.system',value:'Grid connected'}]);
 for(const target of ['components.grid.fixed','settings.buy_price'])assert.ok(variables(p).some(v=>v.target===target),target);
 assert.ok(!variables(p,0).some(v=>v.target==='components.grid.fixed'));
 p.scenarios[1].changes.push({target:'components.grid.fixed',value:100},{target:'settings.buy_price',value:.2});
 assert.deepEqual(workflow.allIssues(p,spec,formSections),[],'explicit connected-case prerequisites pass the UI check');
});
test('Always available to Random exposes the random calendar prerequisites',()=>{
 const p=variant(project(),[{target:'settings.grid_mode',value:'Random'}]);
 for(const target of ['settings.outage_period','settings.outage_seed'])assert.ok(variables(p).some(v=>v.target===target),target);
 assert.ok(!variables(p,0).some(v=>v.target==='settings.outage_period'));
});
test('creating a workspace from accepted fixed sizes retains original optimization inputs separately',()=>{
 const original=project();original.settings.study='Optimize';Object.assign(original.components.grid,{min:10,max:80,optimize:true});
 const accepted=structuredClone(original);accepted.settings.study='Simulate';Object.assign(accepted.components.grid,{fixed:42,min:0,max:0,optimize:false});
 const p=workspace.beginAnalysis(accepted,'Current base',{optimizationSource:original});
 assert.equal(p.analysis_workspace.optimization_setup.components.grid.min,10);
 assert.equal(p.analysis_workspace.optimization_setup.components.grid.max,80);
 assert.equal(p.analysis_workspace.reference_project.components.grid.fixed,42);
});
test('the service target is reachable and validated for an off-grid base',()=>{
 const p=project();p.settings.system='Off-grid';p.settings.max_unserved_pct=-1;
 assert.equal(p.settings.limit_unserved,false);
 assert.ok(!workflow.issuesFor(p,'Supply',spec,formSections).some(issue=>issue.path==='settings.max_unserved_pct'));
 p.settings.limit_unserved=true;
 assert.ok(formSections.Supply.some(([,fields])=>fields.includes('max_unserved_pct')));
 assert.ok(workflow.issuesFor(p,'Supply',spec,formSections).some(issue=>issue.path==='settings.max_unserved_pct'));
});
test('activating Random requires an explicit quota, including an intentional zero',()=>{
 const p=project(),c=p.scenarios[0];
 const changed=scenarios.scenarioWithChanges(p,c,[{target:'settings.grid_mode',value:'Random'}]);
 assert.equal(changed.outage_hours,null);
 p.scenarios.push({...changed,name:'Random'});
 const issue=workflow.allIssues(p,spec,formSections).find(item=>item.path==='scenarios.1.outage_hours');
 assert.ok(issue,'validation points to the actual scenario quota');
 p.scenarios[1].outage_hours=0;assert.ok(!workflow.allIssues(p,spec,formSections).some(item=>item.path==='scenarios.1.outage_hours'));
});
test('a prerequisite becomes a case-specific input, and new profile columns stay reachable',()=>{
 let p=project();p.settings.prices='Profile';p.settings.buy_price=null;p=variant(p,[{target:'settings.prices',value:'Constant'}]);
 const reference=structuredClone(p.analysis_workspace.reference_project);
 const issue=workflow.allIssues(p,spec,formSections).find(item=>item.sourcePath==='settings.buy_price');assert.ok(issue);
 const opened=scenarios.addScenarioRequirement(p,issue);assert.equal(opened.path,'scenarios.1.changes.1.value');
 assert.deepEqual(opened.project.scenarios[1].changes[1],{target:'settings.buy_price',value:null});
 assert.deepEqual(opened.project.analysis_workspace.reference_project,reference);
 p.scenarios[1].changes=[{target:'settings.grid_mode',value:'Profile'}];
 assert.ok(scenarios.scenarioProfileFields(p).includes('grid_available'));
 assert.ok(!options.profileFields(p).includes('grid_available'),'new column comes only from the scenario requirement');
});
test('switching analysis modes restores only supplied bounds, preserving the immutable reference',()=>{
 const source=project();source.settings.study='Optimize';Object.assign(source.components.grid,{min:10,max:80,optimize:true});
 const accepted=structuredClone(source);accepted.settings.study='Simulate';Object.assign(accepted.components.grid,{fixed:42,min:0,max:0,optimize:false});
 let p=workspace.beginAnalysis(accepted,'Accepted',{optimizationSource:source});const original=structuredClone(p.analysis_workspace.reference_project);
 p=workspace.setAnalysisMode(p,'Optimize');assert.equal(p.components.grid.min,10);assert.equal(p.components.grid.max,80);assert.equal(p.components.grid.optimize,true);
 p.components.grid.max=90;p=workspace.setAnalysisMode(p,'Simulate');assert.equal(p.components.grid.fixed,42);
 p=workspace.setAnalysisMode(p,'Optimize');assert.equal(p.components.grid.max,90);assert.deepEqual(p.analysis_workspace.reference_project,original);
 const unbounded=workspace.setAnalysisMode(workspace.beginAnalysis(project()),'Optimize');
 assert.equal(unbounded.components.grid.min,null);assert.equal(unbounded.components.grid.max,null);assert.equal(unbounded.components.grid.optimize,false);
});
test('comparison does not subtract an absolute NPV from a versus-BAU NPV',()=>{
 assert.equal(scenarios.npvDifference({npv:10,npv_basis:'Versus BAU'},{npv:-100,npv_basis:'Absolute'}),null);
 assert.equal(scenarios.npvDifference({npv:10,npv_basis:'Absolute'},{npv:-100,npv_basis:'Absolute'}),110);
});
test('UI preflight rejects fractional search settings, bad calendars and annual row mismatches',()=>{
 const p=project();p.settings.study='Optimize';p.settings.population=4.5;p.settings.generations=1.5;
 assert.ok(workflow.issuesFor(p,'GA',spec,formSections).some(issue=>issue.path==='settings.population'));
 assert.ok(workflow.issuesFor(p,'GA',spec,formSections).some(issue=>issue.path==='settings.generations'));
 p.settings.grid_mode='Random';p.settings.outage_seed=1.5;
 assert.ok(workflow.issuesFor(p,'Grid & outages',spec,formSections).some(issue=>issue.path==='settings.outage_seed'));
 p.settings.life=3;assert.ok(workflow.issuesFor(p,'Project',spec,formSections).some(issue=>issue.path==='settings.life'));
 p.settings.life=1;p.profiles[0].timestamp='2027-02-30 00:00';
 assert.ok(workflow.issuesFor(p,'Load profiles',spec,formSections).some(issue=>issue.path==='profiles.0.timestamp'));
 assert.equal(profileCoverage(p)[0].missing,true);
});
test('reserve checks use fixed or maximum usable capacity and also cover BAU',()=>{
 const p=project();p.configuration.components.battery=true;p.components.battery.fixed=20;Object.assign(p.settings,{dod:.8,reserve:17,rte:.9,c_rate:.5,initial_soc:50});
 assert.ok(workflow.issuesFor(p,'Supply',spec,formSections).some(issue=>issue.path==='settings.reserve'&&issue.message.includes('16 kWh')));
 p.settings.study='Optimize';Object.assign(p.components.battery,{optimize:true,min:0,max:30});
 assert.ok(!workflow.issuesFor(p,'Supply',spec,formSections).some(issue=>issue.path==='settings.reserve'));
 p.settings.use_bau=true;p.configuration.bau_components.battery=true;p.bau_components.battery.fixed=10;
 assert.ok(workflow.issuesFor(p,'Supply',spec,formSections).some(issue=>issue.path==='settings.reserve'&&issue.message.startsWith('Baseline')));
 p.settings.system='Off-grid';assert.ok(!workflow.issuesFor(p,'Supply',spec,formSections).some(issue=>issue.path==='settings.reserve'));
});

test('Basic hides multiplier sensitivities and Advanced restores them',()=>{
 const p=project();
 assert.equal(variables(p,0).some(v=>financeMode.multiplierTarget(v.target)),false);
 const advanced=financeMode.pickFinanceMode(p,'advanced');
 assert(variables(advanced,0).some(v=>v.target==='years.*.om_factor'));
 assert(variables(advanced,0).some(v=>v.target==='years.*.discount'));
});
