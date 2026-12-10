import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {spawnSync} from 'node:child_process';
import ts from 'typescript';
import React from 'react';
import * as jsx from 'react/jsx-runtime';
import {renderToStaticMarkup} from 'react-dom/server';
import {boqGuide} from '../app/boq-guide.ts';
import {newConfiguration,featureEnabled} from '../app/system-options.ts';
import {keepReference} from '../app/existing-assets.ts';
import {fieldId,freshProject} from '../app/workflow.ts';
import seed from '../public/defaults.json' with {type:'json'};
import schema from '../public/schema.json' with {type:'json'};

const items=schema.boq_items;
const preview=(p,bound='max')=>boqGuide(p,items,bound);
const find=(result,row)=>result.groups.flatMap(g=>g.lines).find(line=>line.row===row);
function example(){
  const p=structuredClone(seed);
  p.configuration=newConfiguration();
  Object.assign(p.configuration,{distribution:true,extra_costs:true,components:{pv:true,battery:true,diesel:true}});
  Object.assign(p.settings,{connections:125,mv_line:500,main_line:860,branch_line:400,
    mv_poles:7,poles:38,stepup:2,stepdown:5,shs:3,pv_spares:3,container_units:2,meter_spares:10});
  Object.assign(p.components.pv,{fixed:300,min:5,max:555});
  Object.assign(p.components.battery,{fixed:200,min:30,max:120});
  p.components.diesel.fixed=50;
  p.boq_rates[30]=125;
  p.currency_inputs={groups:{pv:'EUR',network:'EUR'},rates:{EUR:{base:'USD',rate:1.2,source:'Manual',date:'2026-01-01'}}};
  return p;
}

// Compare against the production calculator. No hand-entered expected tax subtotals.
function compareEngine(p,bound='max'){
  const script=`
import sys,json
sys.path.insert(0,'public')
import model,system_config,currency_inputs,existing_assets
p,bound=json.load(sys.stdin)
system_config.apply(p)
currency_inputs.normalize(p)
z=model.sizes(p)
for k in z:
    if existing_assets.optimized(p,k):z[k]=p['components'][k][bound]
print(json.dumps(model.boq(p,z)))
`;
  const proc=spawnSync('python',['-B','-c',script],{input:JSON.stringify([p,bound]),encoding:'utf8',cwd:new URL('../',import.meta.url)});
  assert.equal(proc.status,0,proc.stderr);
  const expected=JSON.parse(proc.stdout),actual=preview(p,bound);
  function equal(a,b,id){assert.ok(a!==null&&Math.abs(a-b)<1e-7,id+' '+a+' vs '+b);}
  for(const group of actual.groups){
    equal(group.total,expected.totals[group.id],group.name);
    for(const line of group.lines){
      equal(line.quantity,expected.quantities[line.row],'Quantity '+line.code);
      equal(line.amount,expected.totals[line.row],line.code);
    }
    for(const charge of group.charges){
      equal(charge.basis,expected.rates[charge.row],charge.label+' basis');
      equal(charge.amount,expected.totals[charge.row],charge.label);
    }
  }
  equal(actual.groups.at(-1).running,expected.gross,'Last running total');
  equal(actual.gross,expected.gross,'Gross CAPEX');
  equal(actual.priced,actual.gross,'Priced amount');
  return actual;
}

test('all sections match Python including foreign prices, linked spares and percentage bases',()=>{
  const p=example(),saved=structuredClone(p),result=compareEngine(p);
  assert.deepEqual(p,saved);
  assert.equal(result.groups.length,9);
  assert.equal(result.variable,false);
  assert.equal(find(result,75).linked,'A.2.1');
  assert.equal(find(result,76).quantity,13);
  assert.equal(find(result,86).quantity,3);
  assert.equal(find(result,28).quantity,62.5);
  assert.equal(find(result,30).quantity,100);
  assert.equal(find(result,21).currency,'EUR');
  assert.equal(find(result,75).amount,9*p.boq_rates[21]*1.2);
  assert.equal(find(result,76).price,p.boq_rates[65]);
  assert.equal(find(result,68).quantity,21.5);
  compareEngine(seed);
});

test('only additional purchases count at each search bound and for retained fixed sizes',()=>{
  const p=example();
  Object.assign(p.settings,{use_bau:true,retain_bau_sizes:true,bau_power_mode:'C-rate',bau_c_rate:.25});
  p.configuration.bau_components={pv:true,battery:true,diesel:false};
  p.bau_components.pv.fixed=15;
  p.bau_components.battery.fixed=40;
  const fixed=compareEngine(p);
  assert.equal(find(fixed,21).quantity,285);
  assert.equal(find(fixed,30).quantity,90);
  p.settings.study='Optimize';
  const lo=compareEngine(p,'min'),hi=compareEngine(p,'max');
  assert.equal(hi.variable,true);
  assert.equal(find(lo,21).quantity,5);
  assert.equal(find(hi,21).quantity,555);
  assert.equal(find(lo,30).quantity,25);
  assert.ok(lo.gross<hi.gross);
});

test('only active prices appear, and prices requested for BAU or scenarios do not inflate base costs',()=>{
  const p=example();
  Object.assign(p.configuration,{distribution:false,extra_costs:false,components:{pv:true,battery:false,diesel:false}});
  p.settings.use_bau=true;
  p.settings.bau_cost_mode='Shared rates';
  p.configuration.bau_components.diesel=true;
  p.bau_components.diesel.fixed=100;
  const result=compareEngine(p);
  assert.deepEqual(result.groups.map(g=>g.id),[29]);
  assert.deepEqual(result.groups[0].lines.map(l=>l.row),[21,22,23,28]);
  assert.equal(find(result,28).amount,0);
  p.components.pv.fixed=0;
  p.scenarios=[{enabled:true,changes:[{target:'components.pv.fixed',value:50}]}];
  assert.equal(find(preview(p),21).amount,0);
  assert.equal(preview(p).gross,0);
});

test('unknown quantity, price, exchange rate or tax never becomes a zero-valued quote',()=>{
  const p=freshProject(seed);
  Object.assign(p.settings,{investment_mode:'Detailed BoQ',base_currency:'USD'});
  p.configuration.components.pv=true;
  const blank=preview(p);
  assert.equal(blank.openPrices,3);
  assert.equal(blank.openQuantities,3);
  assert.equal(blank.gross,null);
  p.components.pv.fixed=100;
  Object.assign(p.boq_rates,{21:120,22:0});
  const partial=preview(p);
  assert.equal(partial.priced,12000);
  assert.equal(partial.gross,null);
  assert.equal(partial.openPrices,1);
  p.boq_rates[23]=0;
  assert.equal(preview(p).gross,12000);
  const q=example();
  q.currency_inputs.rates.EUR.base='CAD';
  assert.equal(preview(q).missingFx,true);
  assert.equal(preview(q).gross,null);
  delete q.currency_inputs;
  q.settings.vat=null;
  assert.equal(preview(q).openCharges,1);
  assert.equal(preview(q).gross,null);
  q.settings.vat=0;
  compareEngine(q);
});

const source=fs.readFileSync(new URL('../app/BoqGuide.tsx',import.meta.url),'utf8');
const compiled=ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX}}).outputText;
const dependencies={react:React,'react/jsx-runtime':jsx,'./workflow':{fieldId},'./system-options':{featureEnabled},'./existing-assets':{keepReference},'./boq-guide':{boqGuide},'./boq-guide.css':{}};
const exports={};
vm.runInNewContext(compiled,{exports,require:name=>dependencies[name]});
const render=(project,focusPath='')=>renderToStaticMarkup(React.createElement(exports.default,{project,items,focusPath,busy:false}));
test('guided entry opens the correct section for validation and distinguishes previews from final costs',()=>{
  const p=example();
  const start=render(p);
  assert.match(start,/Gross CAPEX/);
  assert.match(start,/Show all prices/);
  assert.match(start,/Running total/);
  assert.match(start,/input-boq_rates-15/);
  assert.doesNotMatch(start,/input-boq_rates-21/);
  p.settings.study='Optimize';
  const equipment=render(p,'boq_rates.21');
  assert.match(equipment,/input-boq_rates-21/);
  assert.match(equipment,/CAPEX preview/);
  assert.match(equipment,/Upper bounds/);
  const spares=render(p,'boq_rates.77');
  assert.match(spares,/From A.2.1/);
  assert.doesNotMatch(spares,/input-boq_rates-75/);
  const fees=render(p,'boq_rates.86');
  assert.match(fees,/Eligible cost USD/);
  assert.match(fees,/VAT percent/);
});

test('next, back, all rows and review preserve edits in the original calculation inputs',()=>{
  let cursor=0;
  const state=[],hooks={
    useState(initial){const i=cursor++;if(!(i in state))state[i]=initial;return [state[i],value=>{state[i]=value;}];},
    useEffect(){},useRef(){return {current:null};}
  };
  const components={};
  vm.runInNewContext(compiled,{exports:components,require:name=>name==='react'?hooks:dependencies[name]});
  const project=example(),props={project,items,focusPath:'',busy:false,change:p=>{props.project=p;}};
  const nodes=node=>Array.isArray(node)?node.flatMap(nodes):node?.props?[node,...nodes(node.props.children)]:[];
  const tree=()=>{cursor=0;return nodes(components.default(props));};
  const click=match=>tree().find(n=>n.type==='button'&&String(n.props.children).includes(match)).props.onClick();
  const field=label=>tree().find(n=>n.props['aria-label']===label);
  const update=(label,value)=>field(label).props.onChange({target:{value}});
  click('Next');
  update('A.2.1 unit price','100');
  click('Previous section');
  assert.ok(field('A.1.1 unit price'));
  click('Show all prices');
  assert.equal(field('A.2.1 unit price').props.value,100);
  assert.equal(field('C.1.1 unit price'),undefined);
  update('VAT percent','7');
  assert.equal(props.project.settings.vat,7);
  assert.notEqual(project.settings.vat,7);
  assert.equal(props.project.boq_rates[21],100);
  assert.notEqual(project.boq_rates[21],100);
  click('Step by step');
  click('Review CAPEX');
  assert.ok(field('CAPEX by section'));
  assert.equal(field('A.2.1 unit price'),undefined);
  click('Plant equipment');
  update('A.2.1 unit price','');
  assert.equal(preview(props.project).gross,null);
  assert.equal(props.project.boq_rates[21],null);
});
