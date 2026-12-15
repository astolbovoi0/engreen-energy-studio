import test from 'node:test';
import assert from 'node:assert/strict';
import {checkedOrigin, pagesData} from '../scripts/pages/api.mjs';

const oldSite = 'https://engreen-energy-studio.miniebony16.chatgpt.site';
const newSite = 'https://engreen-energy-studio.andrea-stolbovoi.chatgpt.site';
const fx = new URLSearchParams({base:'EUR', target:'ZAR'});
const solar = new URLSearchParams({lat:'-30.5',lon:'27',angle:'26',aspect:'-180',loss:'12',startyear:'2023',raddatabase:'PVGIS-SARAH3'});

test('Pages reloads its local API origin for each lookup without sending credentials or a referrer',async()=>{
  const origins = [oldSite, newSite];
  const calls = [];
  const fetcher = async (url,options)=>{
    calls.push(url);
    assert.deepEqual(options,{cache:'no-store',credentials:'omit',referrerPolicy:'no-referrer',redirect:'error'});
    return url === './api-origin.json' ? Response.json({origin:origins.shift()}) : Response.json({ok:true});
  };
  assert.deepEqual(await (await pagesData('fx',fx,fetcher)).json(),{ok:true});
  assert.deepEqual(await (await pagesData('pvgis',solar,fetcher)).json(),{ok:true});
  assert.deepEqual(calls,['./api-origin.json',oldSite+'/api/fx?'+fx,'./api-origin.json',newSite+'/api/pvgis?'+solar]);
});

test('Pages rejects unreviewed hosts and missing configuration before contacting any external service',async()=>{
  for (const origin of [undefined, null, oldSite+'/',oldSite+'.example.org',oldSite+'@example.org',newSite+'/other',newSite.replace('https:','http:')]) {
    assert.throws(()=>checkedOrigin(origin),/Unrecognized/);
    await assert.rejects(pagesData('fx',fx,async url=>{
      assert.equal(url,'./api-origin.json');
      return Response.json({origin});
    }),/Unrecognized/);
  }
  await assert.rejects(pagesData('fx',fx,async()=>new Response(null,{status:404})),/configuration/);
});

test('Pages rejects unsupported calls, duplicate fields and project data before any network request',async()=>{
  let count=0;
  const fetcher=async()=>{count++;throw new Error('Unexpected request');};
  for (const [service,data] of [
    ['run',solar],['fx',new URLSearchParams('base=EUR&base=USD')],
    ['fx',new URLSearchParams('base=EUR&target=ZAR&load=10')],
    ['fx',new URLSearchParams('base=EUR&target=ProjectName')],
    ['pvgis',new URLSearchParams(solar+'&profiles=private')],
    ['pvgis',new URLSearchParams({...Object.fromEntries(solar),raddatabase:'Other'})],
    ['pvgis',new URLSearchParams({...Object.fromEntries(solar),lat:'profile names'})]
  ]) await assert.rejects(pagesData(service,data,fetcher),/Unsupported request|Check the value/);
  assert.equal(count,0);
});
