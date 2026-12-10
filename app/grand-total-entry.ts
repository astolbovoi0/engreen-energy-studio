import {interpolateComposition,emptyCategory,type DemandPlan} from './demand-plan.ts';
import {planGrandTotal,applyGrandTotal} from './grand-total.ts';

type D=Record<string,any>;
export type Unit='Wh'|'kWh'|'kW';
export type AnnualInputs={values:(number[]|null)[],year:number,unit:Unit};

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

/** A block pasted from Excel can be labelled or use the two- or five-column layout. */
export function splitAnnualTable(text:string):string[]{
  const rows=text.replace(/\r\n?/g,'\n').replace(/\n$/,'').split('\n');
  const sep=rows[0].includes('\t')?'\t':';';
  const header=rows[0].split(sep);
  const ids=header.map(s=>Number(s.trim().match(/^(?:year|anno|y)\s*([1-5])$/i)?.[1]||0));
  const labeled=ids.some(Boolean);
  if(labeled&&(!ids.every(Boolean)||new Set(ids).size!==ids.length))throw new Error('Use one heading per column, e.g. Year 1, Year 3 and Year 5. Leave out timestamps when pasting.');
  if(!labeled&&![2,5].includes(header.length))throw new Error('For a partial set, copy the Year headings too. Without headings, paste columns 1 and 5 or all five columns.');
  const order=labeled?ids:header.length===2?[1,5]:[1,2,3,4,5];
  const columns=Array.from({length:5},()=>[] as string[]);
  for(let i=Number(labeled);i<rows.length;i++){
    const cells=rows[i].split(sep);
    if(cells.length!==order.length)throw new Error('The number of columns changes at row '+(i+1)+'. Check the copied range.');
    for(let j=0;j<cells.length;j++)columns[order[j]-1].push(cells[j]);
  }
  return columns.map(c=>c.every(v=>!v.trim())?'':c.join('\n')+'\n');
}

export const isCompleteLength=(n:number)=>[8760,8784,17520,17568,35040,35136].includes(n);
export const isLeapLength=(n:number)=>[8784,17568,35136].includes(n);

export function annualValues(text:string[],decimal:'.'|','){
  return text.map((v,i)=>v.trim()?readTotal(v,decimal,i+1):null);
}

function makeSources(p:D,d:AnnualInputs){
  if(d.values.length!==5||!d.values[0]?.length||!d.values[4]?.length)throw new Error('Supply full annual profiles for years 1 and 5.');
  const n=d.values[0].length;
  if(!Number.isInteger(d.year)||d.year<1900||d.year>9900)throw new Error('Enter a reference calendar year between 1900 and 9900.');
  const start=Date.UTC(d.year,0,1),days=(Date.UTC(d.year+1,0,1)-start)/86400000;
  const step=days*24/n;
  if(!isCompleteLength(n))throw new Error('Year 1 has '+n.toLocaleString('en-GB')+' values. Supply a full year at 60, 30 or 15 minutes. Daily profiles cannot be used here.');
  if(![1,.5,.25].includes(step))throw new Error('The profiles cover '+(isLeapLength(n)?366:365)+' days. Choose a matching reference year. Check 29 February.');
  if(p.profiles.length&&p.settings.step!==step)throw new Error('Existing profiles use a different step. Use the same interval duration for all profiles.');
  if(p.profiles.length&&p.settings.period_mode!=='Full year')throw new Error('Check existing profile lengths and choose Full year in Project setup before adding annual profiles.');
  d.values.forEach((values,i)=>{
    if(values===null)return;
    if(values.length!==n)throw new Error('Year '+(i+1)+' contains '+values.length.toLocaleString('en-GB')+' values. Each supplied year needs '+n.toLocaleString('en-GB')+' values. Check for missing intervals or a leap day.');
    if(!values.every(v=>Number.isFinite(v)&&v>=0))throw new Error('Check year '+(i+1)+' for invalid or missing demand.');
  });
  const taken=new Set<string>([...p.profiles,...(p.profile_patterns||[])].map((r:D)=>String(r.profile).trim().toLowerCase()));
  const profiles=p.profiles.slice();
  const factor=d.unit==='Wh'?1/(1000*step):d.unit==='kWh'?1/step:1;
  const timestamps=Array.from({length:n},(_,i)=>new Date(start+i*step*3600000).toISOString().slice(0,19).replace('T',' '));
  const names=d.values.map((values,j)=>{
    if(!values)return null;
    const base='Grand Total · Year '+(j+1);
    let profile=base,k=2;
    while(taken.has(profile.toLowerCase()))profile=base+' ('+(k++)+')';
    taken.add(profile.toLowerCase());
    for(let i=0;i<n;i++)profiles.push({profile,timestamp:timestamps[i],load_kW:values[i]*factor});
    return profile;
  });
  return {project:{...p,profiles,settings:{...p.settings,step,period_mode:'Full year'}},first:names[0]!,last:names[4]!,middle:names.slice(1,4)};
}

export function previewEntries(p:D,d:AnnualInputs){
  const {project,first,last,middle}=makeSources(p,d);
  return planGrandTotal(project,first,last,middle);
}

export function applyEntries(p:D,d:AnnualInputs){
  const {project,first,last,middle}=makeSources(p,d);
  const result=applyGrandTotal(project,first,last,middle);
  result.grand_total={first,last,names:result.grand_total.names,supplied:result.grand_total.supplied,calendar:d.year};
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
