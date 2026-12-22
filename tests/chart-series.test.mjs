import test from 'node:test';
import assert from 'node:assert/strict';
import {chartSeries,dispatchChannels,availableChannels} from '../app/chart-series.ts';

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

test('saved chart colours and visibility survive the expanded dispatch picker',()=>{
  const options=dispatchChannels([{key:'load',on:false,color:'#123456'}]);
  assert.equal(options.find(s=>s.key==='load').on,false);
  assert.equal(options.find(s=>s.key==='load').color,'#123456');
  assert.equal(options.find(s=>s.key==='soc_end').on,true);
  assert.equal(new Set(options.map(s=>s.key)).size,options.length);
  const old=availableChannels(options,{pv_charge:0,charge:4,soc_end:10},{pv:true,battery:true,grid:true});
  assert.deepEqual(old.map(s=>s.key),['pv_charge','charge','soc_end']);
  assert.equal(old[0].label,'PV → Battery');
});

test('each BESS flow plots the actual interval power, separately from SOC and tariffs',()=>{
  const rows=[{pv_charge:3,grid_to_battery:2,diesel_to_battery:0,charge:5,soc_end:8,grid_price:.2},
              {pv_charge:0,grid_to_battery:0,diesel_to_battery:4,charge:4,soc_end:12,grid_price:.3}];
  const options=dispatchChannels();
  const shown=availableChannels(options,rows[0],{pv:true,grid:true,battery:true,diesel:true});
  const data=chartSeries(rows,shown.filter(s=>s.unit==='kW')).data;
  assert.deepEqual(data.map(s=>s.points.map(p=>p.value)),[[3,0],[2,0],[0,4],[5,4]]);
  assert.deepEqual(shown.slice(-2).map(s=>s.unit),['kWh','price']);
  const offgrid=availableChannels(options,rows[0],{pv:true,battery:true});
  assert.deepEqual(offgrid.map(s=>s.key),['pv_charge','charge','soc_end']);
  assert.equal(availableChannels(options,rows[0],{}).length,0);
});
