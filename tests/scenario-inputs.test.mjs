import assert from 'node:assert/strict';
import fs from 'node:fs';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {prepareInputs} from '../app/workflow.ts';
import {newConfiguration,resolveScenarioInputs} from '../app/system-options.ts';
const root=fileURLToPath(new URL('..',import.meta.url));
const defaults=JSON.parse(fs.readFileSync(new URL('../public/defaults.json',import.meta.url),'utf8'));
function project(){
 const p=structuredClone(defaults);
 Object.assign(p.settings,{name:'Synthetic scenario regression',inputs_reviewed:true,step:1,life:2,period_mode:'Annualize sample',prices:'Constant',buy_price:.25,sell_price:.05,pv_mode:'AC factor',power_mode:'C-rate',c_rate:1/3,initial_soc:20,unserved_cost:5});
 p.configuration=newConfiguration();p.configuration.components={pv:true,battery:true,diesel:true};
 p.years=p.years.slice(0,2);for(const y of p.years)Object.assign(y,{profile:'Base',diesel_price:1.2,diesel_yield:3.3});
 for(const scope of ['components','bau_components'])for(const key of Object.keys(p[scope]))Object.assign(p[scope][key],{fixed:scope==='components'?({pv:20,battery:30,power:10,diesel:15,grid:20}[key]):key==='grid'?20:0,min:0,max:0,optimize:false});
 p.profiles=Array.from({length:24},(_,hour)=>({profile:'Base',timestamp:`2027-01-01 ${String(hour).padStart(2,'0')}:00`,load_kW:10,pv_capacity_factor:hour>=7&&hour<18?.8:0,grid_price:.2,export_price:.05}));
 p.boq_rates=Object.fromEntries(Object.keys(p.boq_rates).map(key=>[key,0]));Object.assign(p.boq_rates,{'21':900,'24':1000,'25':300,'30':150,'28':200});
 p.scenarios=[{enabled:true,name:'Reference',budget_mode:'None',pv_budget:0,bess_budget:0,total_budget:0,outage_hours:0,changes:[]}];
 return p;
}
function scenario(p,name,changes){p.scenarios.push({...p.scenarios[0],name,changes});return p;}
const cases=[];
let p=project();scenario(p,'Enable BAU',[{target:'settings.use_bau',value:true}]);cases.push({name:'BAU activation preserves stored baseline',project:p,raw:true});
p=project();p.settings.prices='Profile';p.settings.buy_price=null;scenario(p,'Constant price',[{target:'settings.prices',value:'Constant'},{target:'settings.buy_price',value:.3}]);cases.push({name:'Profile to constant explicit tariff',project:p});
p=project();p.settings.system='Off-grid';p.years.forEach(y=>y.grid_factor=1.2);scenario(p,'Connect grid',[{target:'years.*.grid_factor',value:1.3},{target:'settings.buy_price',value:.4},{target:'settings.system',value:'Grid connected'}]);cases.push({name:'Off-grid to grid restores capacity and permits unordered dependents',project:p,raw:true});
p=project();p.settings.power_mode='C-rate';scenario(p,'Independent PCS',[{target:'settings.power_mode',value:'Independent'}]);cases.push({name:'Obsolete independent-power target is ignored',project:p,raw:true});
p=project();Object.assign(p.settings,{study:'Optimize',objective:'Max load served',population:4,generations:2,elite:1,tournament:2});Object.assign(p.components.pv,{min:0,max:50,optimize:false});Object.assign(p.components.battery,{min:0,max:50,optimize:true});scenario(p,'Optimize PV too',[{target:'components.pv.optimize',value:true}]);cases.push({name:'Scenario optimization restores dormant bounds',project:p,raw:true});
p=project();
Object.assign(p.settings,{pv_pr:null,use_bau:true,bau_power_mode:'C-rate',bau_c_rate:null,grid_mode:'Always available'});
p.scenarios[0].outage_hours=null;
p.profiles.forEach(row=>row.irradiance_W_m2=400);
scenario(p,'Use irradiance and generated outages',[
 {target:'settings.pv_mode',value:'Irradiance'},{target:'settings.pv_pr',value:.75},
 {target:'settings.grid_mode',value:'Random'}
]);
p.scenarios[1].outage_hours=1;
const hidden=prepareInputs(p);
assert.equal(hidden.settings.pv_pr,1);
assert.equal(hidden.settings.bau_c_rate,1);
assert.deepEqual(hidden.scenarios.map(c=>c.outage_hours),[0,1]);
assert.equal(resolveScenarioInputs(hidden,hidden.scenarios[1]).settings.pv_pr,.75);
assert.equal(p.settings.pv_pr,null);
assert.equal(p.settings.bau_c_rate,null);
assert.equal(p.scenarios[0].outage_hours,null);
cases.push({name:'Hidden PR, BAU battery rate and outage quota do not block the active modes',project:p});
p=project();
Object.assign(p.settings,{system:'Off-grid',grid_mode:'',use_bau:true,bau_power_mode:'C-rate',bau_c_rate:0});
p.scenarios[0].outage_hours=null;
scenario(p,'Connect using the supplied calendar',[
 {target:'settings.system',value:'Grid connected'},{target:'settings.grid_mode',value:'Profile'}
]);
p.profiles.forEach(row=>row.grid_available=1);
const disconnected=prepareInputs(p);
assert.equal(disconnected.settings.system,'Off-grid');
assert.equal(disconnected.settings.grid_mode,'Always available');
assert.equal(resolveScenarioInputs(disconnected,disconnected.scenarios[1]).settings.grid_mode,'Profile');
assert.equal(p.settings.grid_mode,'');
cases.push({name:'Off-grid reference ignores an incomplete calendar and keeps the grid scenario intact',project:p});
const payload=cases.map(test=>{
 const original=structuredClone(test.project),prepared=prepareInputs(test.project);
 assert.deepEqual(test.project,original,'preparation must not mutate the editing project');
 assert.deepEqual(prepareInputs(prepared),prepared,'preparation must be idempotent: '+test.name);
 assert.equal(prepared.profiles.length,24,'profiles remain a single shared payload');
 assert(!prepared.scenarios.some(c=>'profiles' in c),'no profile copies in scenario payloads');
 const independent=test.project.scenarios.map(c=>prepareInputs(resolveScenarioInputs(test.project,c)));
 return {name:test.name,prepared,independent,raw:test.raw?test.project:null};
});
p=project();p.components.battery.fixed=0;p.settings.rte=null;scenario(p,'Battery needs efficiency',[{target:'components.battery.fixed',value:30}]);
const missing=prepareInputs(p);assert(missing.scenarios[1].changes.some(c=>c.target==='settings.rte'&&c.value===null),'missing active efficiency is not converted to unity');
p=project();
Object.assign(p.settings,{use_bau:true,bau_power_mode:'C-rate',bau_c_rate:null,pv_mode:'Irradiance',pv_pr:null,grid_mode:''});
p.configuration.bau_components.battery=true;
p.scenarios[0].outage_hours=null;
const active=prepareInputs(p);
assert.equal(active.settings.bau_c_rate,null);
assert.equal(active.settings.pv_pr,null);
assert.equal(active.settings.grid_mode,'');
p.settings.grid_mode='Random';
assert.equal(prepareInputs(p).scenarios[0].outage_hours,null,'a missing active blackout quota must never become zero');
const python=String.raw`
import json,sys,copy
sys.path.insert(0,sys.argv[1]+'/public')
import model
data=json.load(sys.stdin)
for test in data['tests']:
 actual=model.run(test['prepared'],log=lambda _:None)['results']
 expected=[model.run(p,log=lambda _:None)['results'][0] for p in test['independent']]
 for a,b in zip(actual,expected):
  for key in ['result','bau','history']:
   assert a[key]==b[key],(test['name'],key)
 if test['raw']:
  raw=model.run(test['raw'],log=lambda _:None)['results']
  for a,b in zip(actual,raw):
   for key in ['result','bau','history']:assert a[key]==b[key],(test['name'],'raw',key)
 print('PASS '+test['name'])
try:model.run(data['missing'],log=lambda _:None)
except ValueError as error:
 assert 'number is required' in str(error),str(error)
 print('PASS missing active efficiency remains an error')
else:raise AssertionError('missing active efficiency became an inferred value')
`;
console.log(execFileSync('python',['-c',python,root],{input:JSON.stringify({tests:payload,missing}),encoding:'utf8',env:{...process.env,PYTHONDONTWRITEBYTECODE:'1'}}));
console.log('Passed: per-scenario preparation, engine parity, immutable raw inputs, compact payload and double-preparation stability.');
