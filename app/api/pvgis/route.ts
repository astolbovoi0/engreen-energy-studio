import {lookupResponse} from '../pages-origin.ts';

export async function GET(request: Request) {
  return lookupResponse(request, await lookup(request));
}

async function lookup(request:Request){
 const s=new URL(request.url).searchParams;const q=new URLSearchParams({outputformat:'json',pvcalculation:'1',peakpower:'1',pvtechchoice:'crystSi',mountingplace:'free',trackingtype:'0',usehorizon:'1'});
 for(const [key,min,max] of [['lat',-90,90],['lon',-180,180],['angle',0,90],['aspect',-180,180],['loss',0,100],['startyear',2005,2100]] as const){const raw=s.get(key),v=Number(raw);if(raw===null||raw.trim()===''||!Number.isFinite(v)||v<min||v>max)return Response.json({error:'Invalid PVGIS parameter: '+key},{status:400});q.set(key,String(v));}
 q.set('endyear',q.get('startyear')!);const db=s.get('raddatabase');if(!db||!['PVGIS-SARAH3','PVGIS-ERA5','PVGIS-NSRDB'].includes(db))return Response.json({error:'Select a PVGIS database.'},{status:400});q.set('raddatabase',db);
 const source='https://re.jrc.ec.europa.eu/api/v5_3/seriescalc?'+q;
 try{const r=await fetch(source,{signal:AbortSignal.timeout(60000)});const body=await r.text();if(!r.ok)throw new Error(`PVGIS ${r.status}: ${body.slice(0,300)}`);const data=JSON.parse(body);if(!data.outputs?.hourly?.length)throw new Error('No hourly series in the response.');return Response.json({data,source,retrieved_at:new Date().toISOString()},{headers:{'Cache-Control':'no-store'}});}catch(e){return Response.json({error:String(e)+'. No substitute profile was created.',source},{status:502});}
}
