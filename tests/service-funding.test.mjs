import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {freshProject,issuesFor,relevantSetting,prepareInputs} from '../app/workflow.ts';
import {MODEL_REVISION,DIESEL_REVISION,SERVICE_REVISION,upgradeProject} from '../app/project-updates.ts';
import {annualUnit} from '../app/input-units.ts';
const read=p=>JSON.parse(fs.readFileSync(new URL(p,import.meta.url),'utf8'));
const seed=read('../public/defaults.json'),spec=read('../public/schema.json');
const text=fs.readFileSync(new URL('../app/page.tsx',import.meta.url),'utf8');
const sections=vm.runInNewContext('('+text.split(/const formSections\s*:\s*D\s*=\s*/)[1].split('\n};')[0]+'\n})');
test('cost currency is required in Project before monetary annual assumptions',()=>{
 const p=freshProject(seed);assert.equal(p.settings.base_currency,'');assert.ok(issuesFor(p,'Project',spec,sections).some(x=>x.path==='settings.base_currency'));
 assert.ok(sections.Project.flatMap(x=>x[1]).includes('base_currency'));assert.ok(!sections['Energy prices'].flatMap(x=>x[1]).includes('base_currency'));
 assert.equal(annualUnit('diesel_price','ZAR'),'ZAR/litre');assert.equal(annualUnit('diesel_yield','ZAR'),'kWh/litre');
});
test('service switches are independent; disabled blank thresholds do not block navigation',()=>{
 const p=structuredClone(seed);Object.assign(p.settings,{limit_unserved:false,limit_priority_unserved:false,max_unserved_pct:null,priority_unserved_pct:null,priority_mode:'Profile'});
 assert.equal(relevantSetting(p,'max_unserved_pct'),false);assert.equal(relevantSetting(p,'priority_unserved_pct'),false);
 assert.ok(!issuesFor(p,'Supply',spec,sections).some(x=>['settings.max_unserved_pct','settings.priority_unserved_pct'].includes(x.path)));
 p.settings.limit_priority_unserved=true;assert.equal(relevantSetting(p,'priority_unserved_pct'),true);assert.ok(issuesFor(p,'Supply',spec,sections).some(x=>x.path==='settings.priority_unserved_pct'));
});
test('a version 10 project keeps thresholds without activating unsupplied ENS limits, and preserves currencies, grants and resume state',()=>{
 const p=structuredClone(seed);p.model_revision=DIESEL_REVISION;delete p.settings.limit_unserved;delete p.settings.limit_priority_unserved;Object.assign(p.settings,{max_unserved_pct:12,priority_unserved_pct:2,base_currency:'ZAR'});p.components.diesel.grant=35;
 const before=structuredClone(p),q=upgradeProject(p).project;assert.deepEqual(p,before);assert.equal(q.settings.limit_unserved,false);assert.equal(q.settings.limit_priority_unserved,false);
 assert.equal(q.settings.max_unserved_pct,12);assert.equal(q.settings.priority_unserved_pct,2);assert.equal(q.settings.base_currency,'ZAR');assert.equal(q.components.diesel.grant,35);
 assert.equal(q.update_history.length,4);assert.ok(q.update_history.some(x=>x.id===MODEL_REVISION));assert.ok(q.update_history.some(x=>x.id===SERVICE_REVISION));assert.equal(q.update_history[0].pending,true);
});
test('distribution grant is retained when the network is included in an off-grid project',()=>{
 const p=freshProject(seed);p.settings.system='Off-grid';p.configuration.components.diesel=true;p.configuration.distribution=true;p.components.grid.grant=45;
 p.model_revision=DIESEL_REVISION;const migration=upgradeProject(p).project;assert.ok(migration.update_history.flatMap(x=>x.changes).some(x=>x.label==='Off-grid distribution grant'));
 const q=prepareInputs(p);assert.equal(q.components.grid.grant,45);assert.equal(q.components.grid.fixed,0);
 p.configuration.distribution=false;assert.equal(prepareInputs(p).components.grid.grant,0);
});

test('an explicitly selected critical ENS limit in a legacy project remains active after migration',()=>{
 const p=structuredClone(seed);p.model_revision=DIESEL_REVISION;
 p.settings.limit_priority_unserved=true;p.settings.priority_unserved_pct=0;
 const q=upgradeProject(p).project;
 assert.equal(q.settings.limit_priority_unserved,true);
 assert.equal(q.settings.priority_unserved_pct,0);
});
