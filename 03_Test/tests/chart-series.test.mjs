import test from 'node:test';
import assert from 'node:assert/strict';
import {chartSeries} from '../app/chart-series.ts';

test('a full 15-minute leap year keeps the full range and peaks without an argument-stack overflow',()=>{
  const rows=Array.from({length:35136},(_,index)=>({load:12,pv:index%96<48?0:8,unserved:0}));
  rows[20001].load=450;rows[30001].pv=-4;rows.at(-1).unserved=99;
  const out=chartSeries(rows,[{key:'load'},{key:'pv'},{key:'unserved'}]);
  assert.equal(out.intervals,35136);assert.equal(out.sampled,true);assert.equal(out.max,450);assert.equal(out.min,-4);
  for(const series of out.data){
    assert.ok(series.points.length<=1000);
    assert.equal(series.points[0].index,0);assert.equal(series.points.at(-1).index,35135);
    assert.ok(series.points.every((point,i)=>!i||point.index>series.points[i-1].index));
  }
  assert.ok(out.data[0].points.some(point=>point.index===20001&&point.value===450));
  assert.ok(out.data[1].points.some(point=>point.index===30001&&point.value===-4));
  assert.equal(out.data[2].points.at(-1).value,99);
});

test('zoomed dispatch plots retain every interval and never mutate source data',()=>{
  const rows=[{load:5},{load:0},{load:12},{load:null}];
  const before=structuredClone(rows),out=chartSeries(rows,[{key:'load'}]);
  assert.equal(out.sampled,false);
  assert.deepEqual(out.data[0].points,[{index:0,value:5},{index:1,value:0},{index:2,value:12},{index:3,value:0}]);
  assert.deepEqual(rows,before);
  const empty=chartSeries([],[]);assert.equal(empty.min,0);assert.equal(empty.max,1);
});
