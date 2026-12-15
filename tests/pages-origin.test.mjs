import test from 'node:test';
import assert from 'node:assert/strict';
import {GET as fx} from '../app/api/fx/route.ts';
import {GET as pv} from '../app/api/pvgis/route.ts';
const page='https://astolbovoi0.github.io';
function request(query,origin=page){
 return new Request('https://example.org/api/'+query,{headers:origin?{Origin:origin}:{}});
}
function check(res,code,expectedOrigin){
 assert.equal(res.status,code);
 assert.equal(res.headers.get('access-control-allow-origin'),expectedOrigin);
 assert.equal(res.headers.get('access-control-allow-credentials'),null);
 assert.match(res.headers.get('vary'),/\bOrigin\b/i);
}
for (const [name,lookup,query] of [
 ['ECB',fx,'fx?base=EUR&target=ZAR'],
 ['PVGIS',pv,'pvgis?lat=44&lon=8&angle=20&aspect=0&loss=14&startyear=2020&raddatabase=PVGIS-ERA5']
]) {
 test(name+' grants only the project Pages origin access to public lookup results and errors',async t=>{
  const offline=t.mock.method(globalThis,'fetch',async target=>{
   if(name==='ECB'){
    assert.equal(new URL(target).hostname,'www.ecb.europa.eu');
    return new Response(`<Cube time='2026-03-16'><Cube currency='ZAR' rate='19.75'/></Cube>`);
   }
   assert.equal(new URL(target).hostname,'re.jrc.ec.europa.eu');
   return Response.json({outputs:{hourly:[{P:147}]}});
  });
  const a=await lookup(request(query));
  check(a,200,page);
  const body=await a.json();
  if(name==='ECB')assert.equal(body.rate,19.75);else assert.equal(body.data.outputs.hourly[0].P,147);
  for(const origin of ['','null','https://other.github.io','https://astolbovoi0.github.io.example.com']){
   check(await lookup(request(query,origin)),200,null);
  }
  check(await lookup(request(name)),400,page);
  offline.mock.mockImplementation(async()=>new Response('unavailable',{status:502}));
  check(await lookup(request(query)),502,page);
 });
}
