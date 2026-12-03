import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import React from 'react';
import * as jsxRuntime from 'react/jsx-runtime';
import {renderToStaticMarkup} from 'react-dom/server';
import * as flows from '../app/energy-flow.ts';
import * as financial from '../app/financial-comparison.ts';
const {energyFlowSummary}=flows;
const annual=()=>({year:1,profile:'Base',sample_hours:8760,factor:1,load:1000,served:900,unserved:100,distribution_losses:90,pv:700,pv_charge:200,export:50,curtail:50,grid:250,diesel:240,diesel_to_load:190,diesel_to_battery:50,charge:250,discharge:150,starting_soc:100,ending_soc:150});
const entry=(rows=[annual()])=>({result:{annual:rows}});

test('bus supply excludes PV charging, exports, curtailment and diesel charging so stored energy is counted once',()=>{
  const flow=energyFlowSummary(entry());
  assert.deepEqual(flow.sources.map(source=>source.value),[400,250,190,150]);
  assert.equal(flow.busSupply,990);assert.equal(flow.busDemand,990);assert.equal(flow.busBalanced,true);
  assert.equal(flow.servedPercent,90);assert.equal(flow.unservedPercent,10);assert.equal(flow.demandBalanced,true);
  assert.equal(flow.charge,250);assert.equal(flow.chargeBalanced,true);
  assert.equal(flow.storedChange,50);assert.equal(flow.batteryLosses,50);assert.equal(flow.inconsistent,false);
});

test('annualized sample totals are used once while the physical change in SOC is scaled for battery losses',()=>{
  const row=annual();
  for(const key of ['load','served','unserved','distribution_losses','pv','pv_charge','export','curtail','grid','diesel','diesel_to_load','diesel_to_battery','charge','discharge'])row[key]*=10;
  row.factor=10;row.sample_hours=876;
  const flow=energyFlowSummary(entry([row]));
  assert.equal(flow.demand,10000);assert.equal(flow.busSupply,9900);
  assert.equal(flow.storedChange,500);assert.equal(flow.batteryLosses,500);assert.equal(flow.inconsistent,false);
});

test('missing source or SOC data stays unavailable rather than becoming zero or assigned to another source',()=>{
  const row=annual();delete row.pv_charge;delete row.ending_soc;row.grid=null;
  const flow=energyFlowSummary(entry([row]));
  assert.equal(flow.sources[0].value,null);assert.equal(flow.sources[1].value,null);
  assert.equal(flow.busSupply,null);assert.equal(flow.busBalanced,null);assert.equal(flow.batteryLosses,null);
  assert.equal(flow.servedPercent,90);
  assert.equal(energyFlowSummary({result:{}}),null);
});

test('zero demand has no invented coverage percent and incompatible balances are detected',()=>{
  const zero=Object.fromEntries(Object.keys(annual()).map(key=>[key,0]));zero.year=1;zero.factor=1;
  const empty=energyFlowSummary(entry([zero]));
  assert.equal(empty.servedPercent,null);assert.equal(empty.unservedPercent,null);assert.equal(empty.inconsistent,false);
  const row=annual();row.pv_charge=900;
  const invalid=energyFlowSummary(entry([row]));
  assert.equal(invalid.sources[0].value,null);assert.equal(invalid.chargeBalanced,false);assert.equal(invalid.inconsistent,true);
  row.pv_charge=200;row.served=950;
  const mismatch=energyFlowSummary(entry([row]));assert.equal(mismatch.demandBalanced,false);assert.equal(mismatch.servedPercent,null);assert.equal(mismatch.busBalanced,false);
});

test('economic-year selection uses matching saved annual data and falls back when a new entry lacks that year',()=>{
  const first=annual(),second={...annual(),year:2,load:2000,served:1800,unserved:200};
  assert.equal(energyFlowSummary(entry([first,second]),2).demand,2000);
  assert.equal(energyFlowSummary(entry([first,second])).year,1);
  assert.equal(energyFlowSummary(entry([first]),2).year,1);
});

const source=fs.readFileSync(new URL('../app/EnergyFlowOverview.tsx',import.meta.url),'utf8');
const compiled=ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX}}).outputText;
const module={exports:{}};
const require=name=>{
  if(name==='react')return React;
  if(name==='react/jsx-runtime')return jsxRuntime;
  if(name==='./energy-flow')return flows;
  if(name==='./financial-comparison')return financial;
  if(name.endsWith('.css'))return {};
  throw new Error('Unexpected dependency '+name);
};
vm.runInNewContext(compiled,{module,exports:module.exports,require});
const EnergyFlowOverview=module.exports.default;
test('visual output identifies units, year, storage and actual unavailable data',()=>{
  const row=annual();row.factor=2;row.sample_hours=4380;row.ending_soc=null;
  const html=renderToStaticMarkup(React.createElement(EnergyFlowOverview,{entry:entry([row,{...row,year:2}]),onEnergy(){},stale:true}));
  assert.match(html,/Economic year/);assert.match(html,/Year 1.*kWh.*Previous inputs/);
  assert.match(html,/Annualized totals from 4,380 simulated hours/);
  assert.match(html,/PV directly to load/);assert.match(html,/Battery conversion losses/);
  assert.match(html,/Not available/);assert.match(html,/aria-label="90 percent served; 10 percent unserved"/);
  assert.match(html,/Explore energy details/);
});
