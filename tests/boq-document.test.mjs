import {boqWorkbookEnabled} from '../app/investment.ts';
import {projectSignature} from '../app/project-state.ts';
import {freshProject} from '../app/workflow.ts';
import seed from '../public/defaults.json' with {type:'json'};
import test from 'node:test';
import assert from 'node:assert/strict';
import {boqSections, calculateBoq, newBoqDraft} from '../app/boq-document.ts';

function example() {
  return {...newBoqDraft(), title: 'Solar mini-grid', location: 'Site 1', base: 'EUR', second: 'USD', fx: 2.25};
}
function close(actual, expected) {
  assert.ok(Math.abs(actual - expected) < 1e-8, actual + ' vs ' + expected);
}

test('the procurement template starts with zero prices and accepts a complete zero-cost document', () => {
  const draft = example();
  const items = boqSections.flatMap(section => section.items);
  assert.equal(new Set(items.map(item => item.code)).size, 47);
  assert.equal(items.find(item => item.row === 45).code, 'A.4.5');
  assert.equal(draft.lines[26].unit, 'kW');
  assert.equal(draft.lines[74].unit, 'm²');
  assert.equal(draft.lines[16].qty, 1);
  assert.equal(draft.lines[21].qty, 0);
  assert.ok(Object.values(draft.lines).every(line => line.rate === 0));
  const {rows, errors} = calculateBoq(draft);
  assert.deepEqual(errors, []);
  assert.equal(rows[105].total, 0);
  assert.equal(rows[105].converted, 0);
  draft.lines[21].rate = 125;
  assert.equal(example().lines[21].rate, 0);
});

test('linked items follow the PV size, unit price, spare share, LV poles and line lengths', () => {
  const d = example();
  Object.assign(d.lines[21], {qty: 125, rate: 80});
  d.spares = 3;
  d.lines[61].qty = 4;
  d.lines[62].qty = 5.5;
  d.lines[63].qty = 2.5;
  d.lines[64].qty = 7;
  d.lines[68].rate = 30;
  d.lines[69].rate = 5;
  // Values stored on calculated fields must never override linked amounts.
  d.lines[85].rate = 999;
  d.lines[68].qty = 99;
  d.lines[69].qty = 99;
  const before = structuredClone(d);
  const {rows, formulas, errors} = calculateBoq(d);
  assert.deepEqual(errors, []);
  assert.deepEqual(d, before);
  assert.equal(rows[68].total, 120);
  assert.equal(rows[69].total, 75);
  assert.deepEqual(rows[85], {qty: 3.75, rate: 80, total: 300, converted: 675});
  assert.equal(rows[105].total, 10495);
  assert.equal(formulas.E85, 'E21*$E$6');
  assert.equal(formulas.F85, 'F21');
  assert.equal(formulas.H85, 'G85*$H$6');
  assert.equal(formulas.E68, 'E61');
  assert.equal(formulas.E69, 'SUM(E62:E64)');
  assert.ok(Object.values(formulas).every(f => !/[!=\[\]]/.test(f)));
  d.lines[21].qty = 0;
  assert.equal(calculateBoq(d).rows[105].total, 195);
});

test('the document applies the four distinct percentage bases and counts the PUE section once', () => {
  const d = example();
  // Each ordinary item costs 100 except the three metres of grid installation
  // (300) and PV spares (2). This checks all groups with non-zero quantities.
  for (const line of Object.values(d.lines)) Object.assign(line, {qty: 1, rate: 100});
  d.lines[99].qty = 20;
  d.lines[100].qty = 10;
  d.lines[101].qty = 15;
  d.lines[102].qty = 5;
  const {rows, errors} = calculateBoq(d);
  assert.deepEqual(errors, []);
  assert.equal(rows[95].total, 4302);
  assert.equal(rows[99].rate, 3902);
  assert.equal(rows[100].rate, 1502);
  assert.equal(rows[101].rate, 2902);
  close(rows[102].rate, 4587.5);
  close(rows[103].total, 1695.275);
  close(rows[105].total, 5997.275);
  close(rows[105].converted, 13493.86875);
  d.lines[45].rate = 0;
  d.lines[99].qty = 0;
  const changed = calculateBoq(d).rows;
  close(changed[105].total, 5997.275 - 100 - 780.4);
  close(changed[102].rate, 4587.5);
  d.fx = 0.5;
  const converted = calculateBoq(d).rows;
  close(converted[105].total, changed[105].total);
  close(converted[105].converted, changed[105].total / 2);
});

test('missing fields, invalid exchange rates and non-finite totals block export without hiding valid lines', () => {
  const d = example();
  d.lines[16].rate = 250;
  for (const invalid of [
    {base: 'USD'}, {base: '€'}, {second: 'usd'}, {second: ''},
    {title: ' '}, {location: ''}, {spares: -5}, {spares: null},
    ...[0, null, NaN, -1, Infinity, '1.1'].map(fx => ({fx})),
  ]) {
    const result = calculateBoq({...d, ...invalid});
    assert.ok(result.errors.length);
    assert.equal(result.rows[16].total, 250);
  }
  for (const invalid of [
    {qty: null}, {qty: -1}, {rate: null}, {rate: -1}, {rate: NaN},
    {rate: Infinity}, {qty: 1e200, rate: 1e200}, {unit: ''}, {description: ' '},
  ]) {
    const copy = structuredClone(d);
    Object.assign(copy.lines[21], invalid);
    const result = calculateBoq(copy);
    assert.ok(result.errors.some(message => message.includes('A.2.1')));
    assert.ok(Number.isFinite(result.rows[105].total));
    assert.ok(Number.isFinite(result.rows[105].converted));
  }
});

test('standalone procurement BoQ is opt-in, invisible when unchecked and never invalidates energy results',()=>{
 const p=freshProject(seed);
 assert.equal(p.boq_requested,false);
 assert.equal(boqWorkbookEnabled(p),false);
 const before=projectSignature(p);
 p.boq_requested=true;
 assert.equal(boqWorkbookEnabled(p),true);
 assert.equal(projectSignature(p),before,'BoQ choice must not affect optimizer assumptions');
 p.boq_document=newBoqDraft();
 p.boq_requested=false;
 assert.equal(boqWorkbookEnabled(p),false,'unchecked hides saved draft but does not delete it');
 assert.ok(p.boq_document);
 p.boq_requested=undefined;
 assert.equal(boqWorkbookEnabled(p),true,'older saved BoQ remains discoverable');
});
test('new studies have no mandatory ENS limits unless user deliberately opts in',()=>{
 const p=freshProject(seed);
 assert.equal(p.settings.limit_priority_unserved,false);
 assert.equal(p.settings.limit_unserved,false);
 assert.equal(seed.settings.limit_priority_unserved,false);
 assert.equal(seed.settings.limit_unserved,false);
 assert.equal(p.settings.priority_unserved_pct,null);
 assert.equal(p.settings.max_unserved_pct,null);
});

test('unselected BoQ sections ask no price, count zero, and retain saved values for later selection',()=>{
 const d=example();
 d.enabledSections=['A.2'];
 d.lines[21].qty=5;d.lines[21].rate=100;
 d.lines[60].qty=10;d.lines[60].rate=10000;
 d.lines[99].qty=15;
 d.lines[98].rate=null;
 const before=structuredClone(d);
 const {rows,formulas,errors}=calculateBoq(d);
 assert.deepEqual(errors,[]);
 assert.equal(rows[21].total,500);
 assert.equal(rows[60].total,0);
 assert.equal(rows[99].total,0);
 assert.equal(rows[105].total,500);
 assert.equal(formulas.G60,'0');
 assert.equal(formulas.G99,'0');
 assert.deepEqual(d,before,'opt-out does not destroy entered values');
 d.enabledSections.push('B.2');
 assert.equal(calculateBoq(d).rows[60].total,100000);
});
