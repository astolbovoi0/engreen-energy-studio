import {setGrowthMode} from './demand-plan.ts';
import {profileTimestamp} from './profile-time.ts';

type D=Record<string,any>;
type GrandTotalLink={first:string,last:string,names:string[],supplied:boolean[]};
type Middle=(string|null)[];
type PreviewYear={year:number,name:string,energy:number,peak:number,supplied:boolean,from:number,to:number};
type Preview={years:PreviewYear[],supplied:boolean[],warnings:string[],intervals:number,step:number};
const series:Record<string,string>={
  pv_capacity_factor:'PV output', irradiance_W_m2:'irradiance', grid_available:'grid availability',
  grid_price:'grid purchases', export_price:'export prices'
};
const present=(v:unknown)=>v!==undefined&&v!==null&&v!=='';
const nonNegative=(v:unknown)=>(typeof v==='number'||(typeof v==='string'&&v.trim()!==''))&&Number.isFinite(Number(v))&&Number(v)>=0;
const same=(x:number,y:number)=>Math.abs(x-y)<=1e-7*Math.max(1,x,y);
const key=(s:string)=>s.trim().toLowerCase();
const mix=(a:number,b:number,weight:number)=>a*(1-weight)+b*weight;
const relink='Reapply the Grand Total schedule or switch to custom profiles.';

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
  // Before input years 2–4 were optional the only two supplied years were 1 and 5.
  const supplied=link.supplied===undefined?[true,false,false,false,true]:link.supplied;
  if(!Array.isArray(link.names)||link.names.length!==5||link.names.some((v:any)=>typeof v!=='string'||!v.trim())||
      new Set(link.names).size!==5||link.first!==link.names[0]||link.last!==link.names[4]||
      !Array.isArray(supplied)||supplied.length!==5||!supplied[0]||!supplied[4]||supplied.some(v=>typeof v!=='boolean'))
    throw new Error('Invalid Grand Total links. Switch to custom profiles and select the source profiles again.');
  return {...link,supplied};
}

function schedule(p:D,first:string,last:string,middle:Middle|undefined,link:GrandTotalLink|undefined){
  if(typeof first!=='string'||!first.trim()||typeof last!=='string'||!last.trim()||first===last)
    throw new Error('Select two different source profiles for years 1 and 5.');
  const previous=link?.names.slice(1,4).map((name,j)=>link.supplied[j+1]?name:null);
  const choices=middle===undefined?previous??[null,null,null]:middle;
  if(!Array.isArray(choices)||choices.length!==3||choices.some(v=>v!==null&&typeof v!=='string'))
    throw new Error('For each of years 2, 3 and 4, select a supplied profile or leave it blank to interpolate.');
  const selected=[first,...choices,last].map(v=>v?.trim()?v:null);
  const inputs=selected.filter((v):v is string=>v!==null);
  if(new Set(inputs).size!==inputs.length)throw new Error('Choose a different source profile for each supplied year.');
  if(link?.names.some((name,j)=>!link.supplied[j]&&inputs.includes(name)))
    throw new Error('Choose original source profiles. To use a calculated year as an input, switch to custom profiles first.');
  const supplied=selected.map(v=>v!==null);
  const taken=new Set<string>(inputs.map(key));
  if(selected.some((v,j)=>!v&&(!link||link.supplied[j]))){
    for(const r of [...p.years,...(p.profile_patterns||[])])taken.add(key(String(r.profile)));
    for(const r of p.profiles)taken.add(key(String(r.profile)));
  }
  const names=selected.map((v,j)=>{
    if(v)return v;
    // Only reuse rows we generated. Deselecting an imported year must never overwrite it.
    if(link&&!link.supplied[j])return link.names[j];
    const base='Grand Total · Year '+(j+1);
    let name=base,suffix=2;
    while(taken.has(key(name)))name=base+' ('+(suffix++)+')';
    return name;
  });
  const years=names.map((name,j)=>{
    let left=j,right=j;
    while(!supplied[left])left--;
    while(!supplied[right])right++;
    return {year:j+1,name,energy:0,peak:0,supplied:supplied[j],from:left+1,to:right+1};
  });
  return {years,names,supplied};
}

/** Work on the same interval of each supplied year. Only fill wholly missing
 * years, never missing cells in an uploaded series. */
function interpolate(p:D,first:string,last:string,mode:'preview'|'apply'|'check',middle?:Middle){
  const step=Number(p.settings.step),dt=step*3600000;
  if(![.25,.5,1].includes(step))throw new Error('Choose a 15, 30 or 60 minute interval first.');
  if(p.years.length<5)throw new Error('Grand Total interpolation requires at least five operating years.');
  const link=linked(p);
  const {years,names,supplied}=schedule(p,first,last,middle,link);
  const groups:D[][]=names.map(()=>[]),rest:D[]=[];
  for(const row of p.profiles){
    const j=names.indexOf(String(row.profile));
    if(j>=0)groups[j].push(row);
    if(mode==='apply'&&(j<0||supplied[j]))rest.push(row);
  }
  const n=groups[0].length;
  const inputs=years.filter(y=>y.supplied).map(y=>y.year-1);
  const generated=years.filter(y=>!y.supplied);
  const legacy=mode==='check'&&p.grand_total?.supplied===undefined;
  for(const j of inputs){
    const rows=groups[j];
    if(!rows.length)throw new Error('Import the source profile for year '+(j+1)+'.');
    if(rows.length!==n)throw new Error('Years 1 and '+(j+1)+' have different interval counts. Align their dates and check for gaps or 29 February.');
    if(!legacy){
      const start=profileTimestamp(rows[0].timestamp),end=new Date(start);
      if(!Number.isFinite(start))throw new Error('Check the dates and times in year '+(j+1)+'.');
      const month=end.getUTCMonth();
      end.setUTCFullYear(end.getUTCFullYear()+1);
      if(end.getUTCMonth()!==month||end.getTime()!==start+n*dt)
        throw new Error('Year '+(j+1)+' must cover one full year at '+step*60+' minutes. Check for gaps or 29 February.');
    }
  }
  if(mode==='check'&&generated.some(y=>groups[y.year-1].length!==n))
    throw new Error('Intervals are missing or extra in the calculated years.');
  const warnings:string[]=[],columns=Object.keys(series);
  const previous=names.map(()=>0),power=names.map(()=>0);
  const priority=groups.map(rows=>present(rows[0]?.priority_load_kW));
  const spans=generated.map(y=>{
    const j=y.year-1,l=y.from-1,r=y.to-1;
    if(priority[l]!==priority[r])throw new Error('Provide priority demand for both years '+y.from+' and '+y.to+', or leave it blank for both.');
    return {j,l,r,weight:(j-l)/(r-l),different:new Set<string>()};
  });
  for(let i=0;i<n;i++){
    const anchor=groups[0][i];
    const t0=profileTimestamp(anchor.timestamp);
    for(const j of inputs){
      const row=groups[j][i],t=row.timestamp===anchor.timestamp?t0:profileTimestamp(row.timestamp);
      if(!Number.isFinite(t))throw new Error('Check the dates and times in year '+(j+1)+', interval '+(i+1)+'.');
      if(i>0&&t-previous[j]!==dt)
        throw new Error('Gap, duplicate or incorrect time step in year '+(j+1)+', interval '+(i+1)+'. Use regular '+step*60+' minute intervals.');
      if(t!==t0&&new Date(t).toISOString().slice(4)!==new Date(t0).toISOString().slice(4))
        throw new Error('Month, day and time must match in year '+(j+1)+', interval '+(i+1)+'. Check for shifted calendars or 29 February.');
      previous[j]=t;
      if(priority[j]!==present(row.priority_load_kW))
        throw new Error('Provide priority demand for all intervals in year '+(j+1)+' or leave it blank.');
      power[j]=demand(row,step,i);
    }
    for(const {j,l,r,weight,different} of spans){
      const a=groups[l][i],b=groups[r][i],row=groups[j][i];
      power[j]=mix(power[l],power[r],weight);
      const shifted=row&&row.timestamp!==anchor.timestamp&&profileTimestamp(row.timestamp)!==t0;
      if(mode==='check'){
        if(shifted||!same(demand(row,step,i),power[j])||present(row.priority_load_kW)!==priority[l]||
            (priority[l]&&!same(row.priority_load_kW,mix(a.priority_load_kW,b.priority_load_kW,weight))))
          throw new Error('The calculated demand or calendar differs in year '+(j+1)+', interval '+(i+1)+'.');
      }else{
        if(shifted&&columns.some(k=>present(row[k])))
          throw new Error('The new calendar would misalign other data in year '+(j+1)+'. Switch to custom profiles to keep the previous series.');
        for(const k of columns)if((present(a[k])||present(b[k]))&&a[k]!==b[k])different.add(k);
      }
    }
    for(let j=0;j<5;j++){
      years[j].energy+=power[j]*step;
      years[j].peak=Math.max(years[j].peak,power[j]);
    }
  }
  const empty=years.find(y=>!Number.isFinite(y.energy)||y.energy<=0);
  if(empty)throw new Error('Year '+empty.year+' must have positive total consumption.');
  for(const {j,l,r,weight,different} of spans){
    const oldRows=groups[j];
    if(oldRows.length>n&&oldRows.slice(n).some(row=>columns.some(k=>present(row[k]))))
      throw new Error('The shorter calendar would remove other data. Switch to custom profiles before using the shorter calendar.');
    if(different.size)warnings.push('Years '+(l+1)+' and '+(r+1)+' differ in '+[...different].map(k=>series[k]).join(', ')+'. Supply these series separately for year '+(j+1)+' when needed. Existing entries are kept.');
    if(mode!=='apply')continue;
    const common=columns.filter(k=>!different.has(k));
    for(let i=0;i<n;i++){
      const a=groups[l][i],b=groups[r][i],old=oldRows[i];
      // Keep solar, outage and pricing edits. Copy a new series only if both neighbours agree.
      const row:D={...old,profile:names[j],timestamp:groups[0][i].timestamp,load_kW:mix(demand(a,step,i),demand(b,step,i),weight)};
      delete row._row;
      delete row.load_kWh;
      if(priority[l])row.priority_load_kW=mix(a.priority_load_kW,b.priority_load_kW,weight);
      else delete row.priority_load_kW;
      if(!old)for(const k of common)if(present(a[k]))row[k]=a[k];
      rest.push(row);
    }
  }
  const plan:Preview={years,warnings,intervals:n,step,supplied};
  return {plan,names,profiles:rest};
}

export function planGrandTotal(p:D,first:string,last:string,middle?:Middle):Preview{
  return interpolate(p,first,last,'preview',middle).plan;
}

export function applyGrandTotal(p:D,first:string,last:string,middle?:Middle):D{
  const {names,profiles,plan}=interpolate(p,first,last,'apply',middle);
  const next=setGrowthMode(p,true);
  next.settings.period_mode='Full year';
  const years=next.years.map((year:D,i:number)=>({...year,profile:names[Math.min(i,4)]}));
  return {...next,years,profiles,grand_total:{first,last,names,supplied:plan.supplied}};
}

export function interpolationIssue(p:D):string|null{
  if(!p.grand_total)return null;
  try{
    const link=linked(p)!;
    if(!p.settings.growth_enabled||p.years.some((y:D,i:number)=>y.profile!==link.names[Math.min(i,4)]))
      throw new Error('The annual assignments no longer match the Grand Total profiles.');
    if(p.grand_total.supplied!==undefined&&p.settings.period_mode!=='Full year')
      throw new Error('Choose Full year in Project setup to use the supplied annual profiles.');
    interpolate(p,link.first,link.last,'check');
    return null;
  }catch(e){
    return (e as Error).message+' '+relink;
  }
}
