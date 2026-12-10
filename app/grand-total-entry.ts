import {interpolateComposition,emptyCategory,type DemandPlan} from './demand-plan.ts';
import {planGrandTotal,applyGrandTotal} from './grand-total.ts';

type D=Record<string,any>;
export type Unit='Wh'|'kWh'|'kW';
export type Endpoints={first:number[],last:number[],year:number,unit:Unit,reference?:(number|null)[],variant?:string,rows?:number[]};

/** Copy values without row headings. A tab or line break is a cell boundary, even at an empty cell. */
export function readTotal(text:string,decimal:'.'|',',year:number):number[]{
  const lines=text.replace(/\r\n?/g,'\n').replace(/\n$/,'').split('\n');
  if(lines.length>1&&lines.some(r=>/[\t;]/.test(r)))throw new Error('Year '+year+' needs a single row or column of values, without headings.');
  const cells=lines.length===1?lines[0].split(/[\t;]/):lines;
  const pattern=decimal==='.'?/^(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d+)?(?:e[+-]?\d+)?$/i:/^(?:\d+|\d{1,3}(?:\.\d{3})+)(?:,\d+)?(?:e[+-]?\d+)?$/i;
  return cells.map((cell,i)=>{
    const raw=cell.trim();
    const v=Number(decimal==='.'?raw.replaceAll(',',''):raw.replaceAll('.','').replace(',','.'));
    if(!pattern.test(raw)||!Number.isFinite(v)||v<0)throw new Error('Year '+year+', value '+(i+1)+' is blank or invalid. Check the decimal separator and copy only non-negative numbers.');
    return v;
  });
}

function makeSources(p:D,d:Endpoints,expand:boolean){
  const n=d.first.length;
  if(!n||d.last.length!==n)throw new Error('Both years need the same number of values. Check for missing cells or a leap day.');
  if(!Number.isInteger(d.year)||d.year<1900||d.year>9900)throw new Error('Enter a reference calendar year between 1900 and 9900.');
  const start=Date.UTC(d.year,0,1),days=(Date.UTC(d.year+1,0,1)-start)/86400000;
  const daily=[24,48,96].includes(n);
  const step=daily?24/n:days*24/n;
  if(![1,.5,.25].includes(step))throw new Error('Enter one day (24, 48 or 96 values) or one complete year for '+d.year+' ('+[1,2,4].map(f=>days*24*f).join(', ')+ ' values).');
  if(p.profiles.length&&(p.settings.step!==step||p.settings.period_mode!=='Full year'))throw new Error('These inputs need full-year profiles at '+step*60+' minutes. Check existing profiles and the study period first.');
  const taken=new Set<string>([...p.profiles,...(p.profile_patterns||[])].map((r:D)=>String(r.profile).trim().toLowerCase()));
  function name(j:number){
    const base='Grand Total · Year '+j;
    let candidate=base,k=2;
    while(taken.has(candidate.toLowerCase()))candidate=base+' ('+(k++)+')';
    return candidate;
  }
  const first=name(1),last=name(5);
  const profiles=p.profiles.slice();
  const count=daily&&expand?n*days:n;
  const factor=d.unit==='Wh'?1/(1000*step):d.unit==='kWh'?1/step:1;
  for(const [id,values] of [[first,d.first],[last,d.last]] as const){
    if(!values.every(v=>Number.isFinite(v)&&v>=0))throw new Error('Check both Grand Total series for invalid or missing values.');
    for(let i=0;i<count;i++)profiles.push({profile:id,timestamp:new Date(start+i*step*3600000).toISOString().slice(0,19).replace('T',' '),load_kW:values[i%n]*factor});
  }
  return {project:{...p,profiles,settings:{...p.settings,step,period_mode:'Full year'}},first,last,daily,days};
}

export function previewEntries(p:D,d:Endpoints){
  const {project,first,last,daily,days}=makeSources(p,d,false);
  const plan=planGrandTotal(project,first,last);
  return {...plan,days,daily,years:plan.years.map(y=>({...y,energy:y.energy*(daily?days:1)})),
    warnings:daily?plan.warnings.filter(w=>!w.startsWith('Energy covers only')):plan.warnings};
}

export function applyEntries(p:D,d:Endpoints,repeat:boolean){
  const {project,first,last,daily,days}=makeSources(p,d,true);
  if(daily&&!repeat)throw new Error('Confirm repetition of the daily profiles or supply full annual series.');
  const result=applyGrandTotal(project,first,last);
  result.grand_total={...result.grand_total,calendar:d.year,...(daily?{repeat_days:days}:{}),
    ...(d.reference?{reference:d.reference,variant:d.variant,rows:d.rows}:{})};
  return result;
}

export type CountChoice='Keep'|'Interpolate'|'Workbook';

export function forecastCounts(forecast:D,mode:CountChoice){
  if(mode==='Keep')return;
  const rows=forecast?.plan?.categories;
  if(!Array.isArray(rows)||!rows.length)throw new Error('There are no customer counts to import.');
  const input:DemandPlan={basis:'Users',categories:rows.map((row:D)=>{
    if(!Array.isArray(row.users)||row.users.length!==5||!row.users.every((n:number)=>Number.isSafeInteger(n)&&n>=0))
      throw new Error('Check the five active user counts for '+row.name+'.');
    return {...emptyCategory(row.name),users:row.users.slice(),tariff:[null]};
  })};
  const plan=mode==='Interpolate'?interpolateComposition(input,'users',5):input;
  const totals=Array.from({length:5},(_,i)=>plan.categories.reduce((total,row)=>total+Number(row.users[i]),0));
  return {plan,totals};
}
