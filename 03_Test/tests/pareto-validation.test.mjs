import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {allIssues,issuesFor,prepareInputs} from '../app/workflow.ts';
import {newConfiguration} from '../app/system-options.ts';

const read=name=>JSON.parse(fs.readFileSync(new URL('../public/'+name,import.meta.url),'utf8'));
const spec=read('schema.json');
function project(){
 const p=read('defaults.json');p.configuration=newConfiguration();
 p.configuration.components={pv:true,battery:true,diesel:false};
 Object.assign(p.settings,{study:'Optimize',objective:'Multi-objective',pareto_objectives:['Max NPV','Max load served'],use_bau:true,search_method:'Genetic algorithm',ga_max_evaluations:20,ga_stall_generations:3,budget_policy:'Best objective'});
 for(const key of ['pv','battery'])Object.assign(p.components[key],{optimize:true,min:0,max:2});
 return p;
}
const on=(p,page,path)=>issuesFor(p,page,spec,{}).filter(issue=>issue.path===path);

test('multi-objective UI validates two or three distinct explicit choices',()=>{
 const p=project();assert.equal(on(p,'Project','settings.pareto_objectives').length,0);
 for(const goals of [undefined,null,[],['Max NPV'],['Max NPV','Max NPV'],['Max NPV','Min LCOE','Max load served','Min CO2'],['Unknown','Min LCOE']]){
  p.settings.pareto_objectives=goals;assert.equal(on(p,'Project','settings.pareto_objectives').length,1);
 }
 p.settings.pareto_objectives=['Max NPV','Min LCOE','Max load served'];assert.equal(on(p,'Project','settings.pareto_objectives').length,0);
});

test('BAU requirement follows the selected Pareto goals and resolved case overrides',()=>{
 const p=project();p.settings.use_bau=false;
 assert.equal(on(p,'Project','settings.use_bau').length,1);
 p.settings.pareto_objectives=['Min LCOE','Max load served'];assert.equal(on(p,'Project','settings.use_bau').length,0);
 p.settings.use_bau=true;
 p.scenarios[0].changes=[{target:'settings.pareto_objectives',value:['Max NPV','Max load served']},{target:'settings.use_bau',value:false}];
 const gate=allIssues(p,spec,{}).find(issue=>issue.label.includes('BAU reference'));
 assert.equal(gate.path,'scenarios.0.changes.1.value');assert.equal(gate.sourcePath,'settings.use_bau');
});

test('multi-objective search offers NSGA-II or Complete and keeps budgets as constraints',()=>{
 const p=project();p.settings.search_method='Fast search';assert.match(on(p,'GA','settings.search_method')[0].message,/NSGA-II/);
 p.settings.search_method='Genetic algorithm';p.settings.budget_policy='Use available budget';p.scenarios[0].budget_mode='Shared';
 assert.match(on(p,'GA','settings.budget_policy')[0].message,/hard spending limit/);
 p.settings.budget_policy='Best objective';assert.equal(on(p,'GA','settings.budget_policy').length,0);
 p.settings.elite=null;assert.equal(on(p,'GA','settings.elite').length,0);
 p.settings.search_method='Complete search';
 for(const key of ['population','generations','elite','tournament','mutation','seed','fast_evaluations','ga_max_evaluations','ga_stall_generations'])p.settings[key]=null;
 assert.deepEqual(issuesFor(p,'GA',spec,{}),[]);
});

test('CO2 requires enabled accounting and only the active source factors',()=>{
 const p=project();p.settings.pareto_objectives=['Min CO2','Max load served'];
 p.configuration.emissions=false;assert.equal(on(p,'Project','configuration.emissions').length,1);
 p.configuration.emissions=true;p.settings.grid_emissions=null;p.settings.diesel_emissions=null;
 assert.equal(on(p,'Project','settings.grid_emissions').length,1);
 assert.equal(on(p,'Project','settings.diesel_emissions').length,0);
 p.settings.grid_emissions=0;assert.equal(on(p,'Project','settings.grid_emissions').length,0,'explicit zero is a valid supplied factor');
});

test('legacy single-objective preparation adds no Pareto settings and scenario goal arrays survive preparation',()=>{
 const p=read('defaults.json');assert(!Object.hasOwn(p.settings,'pareto_objectives'));
 const before=structuredClone(p);const prepared=prepareInputs(p);
 assert(!Object.hasOwn(prepared.settings,'pareto_objectives'));assert.deepEqual(p,before);
 p.scenarios[0].changes=[{target:'settings.objective',value:'Multi-objective'},{target:'settings.pareto_objectives',value:['Min LCOE','Max load served']}];
 const resolved=prepareInputs(p);
 assert.deepEqual(resolved.scenarios[0].changes.find(change=>change.target==='settings.pareto_objectives').value,['Min LCOE','Max load served']);
 assert(!Object.hasOwn(resolved.settings,'pareto_objectives'),'case-specific goals must not modify the shared single objective');
});
