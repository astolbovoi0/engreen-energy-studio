import {lookupResponse} from '../pages-origin.ts';

export async function GET(request: Request) {
  return lookupResponse(request, await lookup(request));
}

async function lookup(request:Request){
 const q=new URL(request.url).searchParams;const base=(q.get('base')||'').toUpperCase(),target=(q.get('target')||'').toUpperCase();
 if(!/^[A-Z]{3}$/.test(base)||!/^[A-Z]{3}$/.test(target))return Response.json({error:'Use three-letter currency codes.'},{status:400});
 const source='https://www.ecb.europa.eu/stats/eurofxref/eurofxref-daily.xml';
 try{const r=await fetch(source,{signal:AbortSignal.timeout(30000)});if(!r.ok)throw new Error('ECB '+r.status);const xml=await r.text();const rates:Record<string,number>={EUR:1};for(const match of xml.matchAll(/currency=['"]([A-Z]{3})['"]\s+rate=['"]([\d.]+)['"]/g))rates[match[1]]=Number(match[2]);const date=xml.match(/time=['"]([\d-]+)['"]/)?.[1];if(!rates[base]||!rates[target]||!date)throw new Error('Currency unavailable in the ECB feed. Enter a manual rate and source.');return Response.json({rate:rates[target]/rates[base],date,source,base,target},{headers:{'Cache-Control':'no-store'}});}catch(e){return Response.json({error:String(e)},{status:502});}
}
