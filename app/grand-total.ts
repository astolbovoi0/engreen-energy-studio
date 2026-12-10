import {setGrowthMode} from './demand-plan.ts';
import {profileTimestamp} from './profile-time.ts';

type D=Record<string,any>;
type GrandTotalLink={first:string,last:string,names:string[]};
type Preview={years:{year:number,name:string,energy:number,peak:number}[],warnings:string[],intervals:number,step:number};
const series:Record<string,string>={
  pv_capacity_factor:'PV output', irradiance_W_m2:'irradiance', grid_available:'grid availability',
  grid_price:'grid purchases', export_price:'export prices'
};
const present=(v:unknown)=>v!==undefined&&v!==null&&v!=='';
const nonNegative=(v:unknown)=>(typeof v==='number'||(typeof v==='string'&&v.trim()!==''))&&Number.isFinite(Number(v))&&Number(v)>=0;
const same=(x:number,y:number)=>Math.abs(x-y)<=1e-7*Math.max(1,x,y);
const key=(s:string)=>s.trim().toLowerCase();
const mix=(a:number,b:number,j:number)=>a*(1-j/4)+b*(j/4);
const relink='Reapply the Grand Total interpolation or switch to custom profiles.';

function demand(row:D,step:number,index:number){
  const power=row.load_kW,energy=row.load_kWh,priority=row.priority_load_kW;
  const label=()=>row.profile+', interval '+(index+1);
  if((!present(power)&&!present(energy))||(present(power)&&!nonNegative(power))||(present(energy)&&!nonNegative(energy)))
    throw new Error('Enter a non-negative kW or kWh value for '+label()+'.');
  const kw=present(power)?Number(power):Number(energy)/step;
  if(present(energy)&&!same(kw*step,energy))
    throw new Error('The kW and kWh values disagree for '+label()+'.');
  if(present(priority)&&(!nonNegative(priority)||priority>kw+1e-8))
    throw new Error('Priority demand must be between zero and the Grand Total for '+label()+'.');
  return kw;
}

function linked(p:D):GrandTotalLink|undefined{
  const link=p.grand_total;
  if(link==null)return;
  if(!Array.isArray(link.names)||link.names.length!==5||link.names.some((v:any)=>typeof v!=='string'||!v.trim())||
      new Set(link.names).size!==5||link.first!==link.names[0]||link.last!==link.names[4])
    throw new Error('Invalid Grand Total links. Switch to custom profiles and select both source profiles again.');
  return link;
}

function namesFor(p:D,first:string,last:string,link:GrandTotalLink|undefined){
  if(link){
    const middle=link.names.slice(1,4);
    if(middle.includes(first)||middle.includes(last))
      throw new Error('Choose original profiles for years 1 and 5. To use an interpolated profile as an input, switch to custom profiles first.');
    return [first,...middle,last];
  }
  const taken=new Set<string>();
  for(const r of [...p.years,...(p.profile_patterns||[])])taken.add(key(String(r.profile)));
  for(const r of p.profiles)taken.add(key(String(r.profile)));
  const names=[first];
  for(let year=2;year<=4;year++){
    const base='Grand Total · Year '+year;
    let name=base,suffix=2;
    while(taken.has(key(name)))name=base+' ('+(suffix++)+')';
    names.push(name);
  }
  return [...names,last];
}

/** Work in average kW at each interval. Only add energy after the interval
 * powers are known, so a peak need not be at the same time in both years. */
function interpolate(p:D,first:string,last:string,mode:'preview'|'apply'|'check'){
  const step=Number(p.settings.step);
  if(![.25,.5,1].includes(step))throw new Error('Choose a 15, 30 or 60 minute interval first.');
  if(p.years.length<5)throw new Error('Grand Total interpolation requires at least five operating years.');
  if(!first?.trim()||!last?.trim()||first===last)throw new Error('Select two different source profiles for years 1 and 5.');
  const link=linked(p),names=namesFor(p,first,last,link);
  const groups:D[][]=names.map(()=>[]),rest:D[]=[];
  for(const row of p.profiles){
    const i=names.indexOf(String(row.profile));
    if(i>=0)groups[i].push(row);
    if(mode==='apply'&&(i<=0||i===4))rest.push(row);
  }
  const start=groups[0],end=groups[4],n=start.length;
  if(!n||!end.length)throw new Error('Import both source profiles before interpolating.');
  if(n!==end.length)throw new Error('The two profiles have different interval counts. Align their dates and check for gaps or 29 February.');
  const middle=groups.slice(1,4);
  if(mode==='check'&&middle.some(rows=>rows.length!==n))throw new Error('Intervals are missing or extra in years 2–4.');
  const years=names.map((name,j)=>({year:j+1,name,energy:0,peak:0}));
  const warnings:string[]=[],different=new Set<string>(),columns=Object.keys(series);
  const priorities=present(start[0].priority_load_kW);
  let previousA=0,previousB=0;
  for(let i=0;i<n;i++){
    const a=start[i],b=end[i];
    const ta=profileTimestamp(a.timestamp),tb=a.timestamp===b.timestamp?ta:profileTimestamp(b.timestamp);
    if(!Number.isFinite(ta)||!Number.isFinite(tb))throw new Error('Check the dates and times at interval '+(i+1)+'.');
    if(i>0&&(ta-previousA!==step*3600000||tb-previousB!==step*3600000))
      throw new Error('Gap, duplicate or incorrect time step at interval '+(i+1)+'. Both profiles must have regular '+step*60+' minute intervals.');
    if(ta!==tb&&new Date(ta).toISOString().slice(4)!==new Date(tb).toISOString().slice(4))
      throw new Error('Month, day and time must match at interval '+(i+1)+'. Check for shifted calendars or 29 February.');
    previousA=ta;previousB=tb;
    if(priorities!==present(a.priority_load_kW)||priorities!==present(b.priority_load_kW))
      throw new Error('Provide priority demand for all intervals of both source profiles or leave it blank for both.');
    const ka=demand(a,step,i),kb=demand(b,step,i);
    if(mode!=='check')for(const k of columns){
      if((present(a[k])||present(b[k]))&&a[k]!==b[k])different.add(k);
    }
    for(let j=0;j<5;j++){
      const kw=mix(ka,kb,j);
      years[j].energy+=kw*step;
      years[j].peak=Math.max(years[j].peak,kw);
      if(j===0||j===4)continue;
      const row=groups[j][i];
      const shifted=row&&row.timestamp!==a.timestamp&&profileTimestamp(row.timestamp)!==ta;
      if(mode==='check'){
        if(shifted||!same(demand(row,step,i),kw)||
            present(row.priority_load_kW)!==priorities||
            (priorities&&!same(row.priority_load_kW,mix(a.priority_load_kW,b.priority_load_kW,j))))
          throw new Error('The interpolated demand or calendar differs in year '+(j+1)+', interval '+(i+1)+'.');
      }else if(shifted&&columns.some(k=>present(row[k]))){
        throw new Error('The new calendar would misalign other data in year '+(j+1)+'. Switch to custom profiles to keep the previous series before interpolating again.');
      }
    }
  }
  if(years.some(y=>!Number.isFinite(y.energy)||y.energy<=0))throw new Error('Both source profiles must have positive total consumption.');
  if(mode!=='check'){
    if(middle.some(rows=>rows.length>n&&rows.slice(n).some(row=>columns.some(k=>present(row[k])))))
      throw new Error('The shorter calendar would remove other data. Switch to custom profiles before using the shorter calendar.');
    if(different.size)warnings.push('The two sources differ in '+[...different].map(k=>series[k]).join(', ')+'. Supply these series separately for years 2–4 when needed. Existing entries are kept.');
    if(n*step<8760)warnings.push('Energy covers only the supplied '+(n*step)+' hours. Check the period settings before simulation.');
  }
  if(mode==='apply'){
    const common=columns.filter(k=>!different.has(k));
    for(let j=1;j<4;j++)for(let i=0;i<n;i++){
      const a=start[i],b=end[i],old=groups[j][i];
      // Retain separately entered prices, PV and outage data on a refresh.
      const row:D={...old,profile:names[j],timestamp:a.timestamp,load_kW:mix(demand(a,step,i),demand(b,step,i),j)};
      delete row._row;
      delete row.load_kWh;
      if(priorities)row.priority_load_kW=mix(a.priority_load_kW,b.priority_load_kW,j);
      else delete row.priority_load_kW;
      if(!old)for(const k of common)if(present(a[k]))row[k]=a[k];
      rest.push(row);
    }
  }
  const plan:Preview={years,warnings,intervals:n,step};
  return {plan,names,profiles:rest};
}

export function planGrandTotal(p:D,first:string,last:string):Preview{
  return interpolate(p,first,last,'preview').plan;
}

export function applyGrandTotal(p:D,first:string,last:string):D{
  const {names,profiles}=interpolate(p,first,last,'apply');
  const next=setGrowthMode(p,true);
  const years=next.years.map((year:D,i:number)=>({...year,profile:names[Math.min(i,4)]}));
  return {...next,years,profiles,grand_total:{first,last,names}};
}

export function interpolationIssue(p:D):string|null{
  if(!p.grand_total)return null;
  try{
    const link=linked(p)!;
    if(!p.settings.growth_enabled||p.years.some((y:D,i:number)=>y.profile!==link.names[Math.min(i,4)]))
      throw new Error('The annual assignments no longer match the Grand Total profiles.');
    interpolate(p,link.first,link.last,'check');
    return null;
  }catch(e){
    return (e as Error).message+' '+relink;
  }
}
