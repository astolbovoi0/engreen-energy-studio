import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {unzipSync,strFromU8} from 'fflate';
import {boqSections,newBoqDraft,calculateBoq} from '../app/boq-document.ts';
import {boqExcel} from '../app/boq-excel.ts';

const template=readFileSync(new URL('../public/BoQ_template.xlsx',import.meta.url));
function draft(){
  return {...newBoqDraft(),title:'Example',location:'Test site',base:'USD',second:'ZAR',fx:18.5};
}
function worksheet(d){
  const files=unzipSync(boqExcel(d,template));
  assert.ok(!Object.keys(files).some(name=>/comments|externalLinks|vbaProject/i.test(name)));
  assert.match(strFromU8(files['xl/workbook.xml']),/Print_Titles/);
  const xml=strFromU8(files['xl/worksheets/sheet1.xml']);
  assert.ok(xml.includes('fitToWidth="1"'));
  return Object.fromEntries([...xml.matchAll(/<x:c r="([A-H]\d+)" s="\d+" t="([^"]+)">([\s\S]*?)<\/x:c>/g)]
    .map(([,ref,type,body])=>[ref,{type,body}]));
}

test('zero costs, both currency headers and user text survive a safe single-sheet export',()=>{
  const d=draft();
  d.title='=SUM(1,2) & <test>';
  d.lines[21].description='</x:t>_x000D_$&\u0003';
  const c=worksheet(d);
  assert.equal(c.B3.type,'inlineStr');
  assert.ok(c.B3.body.includes('=SUM(1,2) &amp; &lt;test&gt;'));
  assert.ok(c.C21.body.includes('&lt;/x:t&gt;_x005F_x000D_$&amp;'));
  assert.ok(!c.C21.body.includes('\u0003'));
  assert.ok(c.G6.body.includes('ZAR / USD'));
  assert.ok(c.F8.body.includes('Rate (USD)'));
  assert.ok(c.G8.body.includes('Total (USD)'));
  assert.ok(c.H8.body.includes('Total (ZAR)'));
  for(const {items} of boqSections)for(const {code,row} of items){
    assert.ok(c['B'+row].body.includes('>'+code+'<'));
    assert.ok(c['F'+row].body.includes('<x:v>0</x:v>'));
  }
  assert.ok(c.H105.body.includes('<x:v>0</x:v>'));
});

test('live formulas, eligible bases and cached currency totals agree with the review',()=>{
  const d=draft();
  Object.assign(d.lines[21],{qty:100,rate:80});
  d.lines[99].qty=10;
  d.lines[101].qty=15;
  const c=worksheet(d);
  assert.equal(c.H6.body,'<x:v>18.5</x:v>');
  assert.equal(c.E6.body,'<x:v>0.02</x:v>');
  assert.equal(c.E99.body,'<x:v>0.1</x:v>');
  assert.equal(c.E101.body,'<x:v>0.15</x:v>');
  assert.equal(c.E85.body,'<x:f>E21*$E$6</x:f><x:v>2</x:v>');
  assert.equal(c.H21.body,'<x:f>G21*$H$6</x:f><x:v>148000</x:v>');
  const {rows,formulas}=calculateBoq(d);
  for(const [key,f] of Object.entries(formulas))assert.ok(c[key].body.startsWith('<x:f>'+f+'</x:f>'),key);
  assert.equal(Object.keys(rows).length,59);
  for(const [row,{total,converted}] of Object.entries(rows)){
    assert.ok(c['G'+row].body.endsWith('<x:v>'+total+'</x:v>'));
    assert.ok(c['H'+row].body.endsWith('<x:v>'+converted+'</x:v>'));
  }
});
test('invalid data or a missing worksheet cannot silently download a blank form',()=>{
  assert.throws(()=>boqExcel({...draft(),fx:0},template),/exchange rate/);
  assert.throws(()=>boqExcel(draft(),new Uint8Array()));
});
