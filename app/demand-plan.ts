type D = Record<string,any>;
type Amount = number | null;
export type CategoryKey = 'users' | 'energy' | 'tariff' | 'fee';
export type DemandCategory = {name: string,opening_users?:Amount} & Record<CategoryKey,Amount[]>;
export type DemandPlan = {basis: 'Percent' | 'kWh' | 'Users', saved_basis?: 'Percent' | 'kWh', categories: DemandCategory[]};
export function hasEditableRows(plan:DemandPlan):boolean{
  return Array.isArray(plan?.categories)&&plan.categories.every(row=>typeof row?.name==='string'&&
    (['users','energy','tariff','fee'] as const).every(key=>Array.isArray(row[key])||(plan.basis==='Users'&&key!=='users'&&row[key]===undefined)));
}
export const demandYears = (p:D):number => Math.min(p.settings.growth_enabled?5:Infinity,p.years.length);
const present=(v:any)=>v!=null && v!=='';
const valid=(v:any)=>present(v) && typeof v!=='boolean' && Number.isFinite(Number(v)) && Number(v)>=0;
const keyOf=(name:string)=>name.trim().toLowerCase();
export const atYear=(values:Amount[],i:number):Amount=>values[Math.min(i,values.length-1)]??null;
const expand=(values:Amount[],n:number)=>Array.from({length:n},(_,i)=>atYear(values,i));
const compact=(values:Amount[])=>values.every(v=>v===values[0])?values.slice(0,1):values;
export const legacyCategoryFields=['households','businesses','anchors','hh_share','business_share','anchor_share','hh_tariff','business_tariff','anchor_tariff','hh_fee','business_fee','anchor_fee'];

/** Aggregate the actual input calendar once. The source profile already represents every connected user. */
export function profileMetrics(p:D){
  const step=Number(p.settings.step),result=new Map<string,{energy:number;peak:number;rows:number;valid:boolean}>();
  for(const row of p.profiles||[]){
    const name=String(row.profile??'');
    if(!name.trim())continue;
    if(!result.has(name))result.set(name,{energy:0,peak:0,rows:0,valid:[.25,.5,1].includes(step)});
    const m=result.get(name)!;
    const kw=present(row.load_kW),kwh=present(row.load_kWh);
    const power=kw?Number(row.load_kW):Number(row.load_kWh)/step;
    const energy=power*step;
    m.rows++;
    if((!kw&&!kwh)||(kw&&!valid(row.load_kW))||(kwh&&!valid(row.load_kWh))||
      (kw&&kwh&&Math.abs(energy-Number(row.load_kWh))>1e-7*Math.max(1,energy))||
      (p.settings.priority_mode==='Profile'&&present(row.priority_load_kW)&&(!valid(row.priority_load_kW)||Number(row.priority_load_kW)>power+1e-8))){
      m.valid=false;
    }else{
      m.peak=Math.max(m.peak,power);
      m.energy+=energy;
    }
  }
  for(const m of result.values()){
    if(p.settings.period_mode==='Annualize sample')m.energy*=8760/(m.rows*step);
    if(!Number.isFinite(m.energy)||m.energy<=0)m.valid=false;
  }
  return result;
}

/** Assign an existing profile. The last growth year always supplies the mature load. */
export function assignProfile(p:D,index:number|null,profile:string):D{
  const end=demandYears(p)-1;
  if(index!==null&&(!Number.isInteger(index)||index<0||index>end))throw new Error('Choose an available project year.');
  const years=p.years.map((y:D,i:number)=>index===null||i===index||index===end&&i>end?{...y,profile}:y);
  return {...p,years,settings:{...p.settings,inputs_reviewed:false}};
}

export function duplicateProfile(p:D,source:string,index:number,name:string,percent:number):D{
  const profile=name.trim(),scale=1+percent/100,metrics=profileMetrics(p),sourceMetrics=metrics.get(source);
  if(!sourceMetrics?.valid)throw new Error('Choose a profile with valid demand values and an interval duration.');
  if(!profile||profile.startsWith('=')||Object.hasOwn(Object.prototype,profile))throw new Error('Give the copy a valid new name.');
  if([...metrics.keys()].some(n=>keyOf(n)===keyOf(profile)))throw new Error('This profile already exists. Choose another name to keep both profiles.');
  if(!Number.isFinite(percent)||scale<=0||!Number.isFinite(sourceMetrics.energy*scale))throw new Error('Enter a valid growth percentage above −100%.');
  const next=assignProfile(p,index,profile);
  const copy=(row:D)=>{
    const out:D={...row,profile};
    delete out._row;
    // Preserve dormant non-numeric entries so they can be reviewed if re-enabled.
    for(const k of ['load_kW','load_kWh','priority_load_kW'])if(valid(row[k]))out[k]=Number(row[k])*scale;
    return out;
  };
  next.profiles=[...p.profiles,...p.profiles.filter((row:D)=>String(row.profile)===source).map(copy)];
  const pattern=p.profile_patterns?.find((item:D)=>item.profile===source);
  if(pattern)next.profile_patterns=[...p.profile_patterns,{...pattern,profile,rows:pattern.rows.map(copy)}];
  next.sources=[...(p.sources||[]),{kind:'Load profile copy',profile,original:source,growth_pct:percent,year:index+1}];
  return next;
}

/** Project lifetime changes affect the visible horizon but never compact distinct tariff years. */
export function normalizedDemandPlan(p:D):DemandPlan|undefined{
  const plan:DemandPlan|undefined=p.demand_plan;
  if(!plan||!hasEditableRows(plan))return plan;
  return {...plan,categories:editableDemandPlan(p).categories.map(row=>({...row,
    users:row.users.slice(0,demandYears(p)),energy:row.energy.slice(0,demandYears(p)),
    tariff:row.tariff.slice(0,p.years.length),fee:row.fee.slice(0,p.years.length),
  }))};
}

export function growthChangeWouldReplaceData(p:D){
  if(p.years.length<=5)return false;
  if(p.years.slice(5).some((y:D)=>y.profile!==p.years[4].profile))return true;
  if(p.demand_plan)return hasEditableRows(p.demand_plan)&&editableDemandPlan(p).categories.some((row:DemandCategory)=>
    (['users','energy'] as const).some(key=>row[key].slice(5).some(v=>v!==row[key][4])));
  return p.years.slice(5).some((y:D)=>legacyCategoryFields.slice(0,6).some(key=>y[key]!==p.years[4][key]));
}

export function setGrowthMode(p:D,enabled:boolean):D{
  const fields=new Set<string>(p.annual_custom_fields||[]);
  if(enabled)fields.add('profile');
  // A setting hidden in a different pathway must not become an active
  // interpolation merely because the user switches the demand mode.
  const estimate_energy=p.settings.growth_enabled===enabled?p.settings.estimate_energy:false;
  const next:D={...p,settings:{...p.settings,growth_enabled:enabled,estimate_energy,inputs_reviewed:false},annual_custom_fields:[...fields]};
  if(enabled&&p.years.length>5){
    next.years=p.years.map((year:D,i:number)=>{
      if(i<5)return year;
      const row:D={...year,profile:p.years[4].profile};
      if(!p.demand_plan)for(const key of legacyCategoryFields.slice(0,6))row[key]=p.years[4][key];
      return row;
    });
  }
  if(p.demand_plan)next.demand_plan=normalizedDemandPlan(next);
  return next;
}

/** Choose a guided annual-input pathway. Economic life and all source data
 * remain unchanged; stale, now-hidden growth preferences are cleared. */
export function chooseAnnualDemandPath(p:D,mode:'repeated'|'growth'):D{
  if(mode==='growth')return setGrowthMode(p,true);
  const next=setGrowthMode(p,false),source=String(p.years[0]?.profile??'Base');
  next.years=next.years.map((year:D)=>({...year,profile:source}));
  next.annual_custom_fields=(next.annual_custom_fields||[]).filter((field:string)=>field!=='profile');
  delete next.grand_total;
  next.settings={...next.settings,estimate_energy:false,post_growth_pct:0,inputs_reviewed:false};
  return next;
}

export const emptyCategory=(name:string):DemandCategory=>({name,opening_users:0,users:[0],energy:[0],tariff:[0],fee:[0]});
export function editableDemandPlan(p:D):DemandPlan{
  if(p.demand_plan){
    const plan:DemandPlan=p.demand_plan;
    if(plan.basis!=='Users'||!hasEditableRows(plan))return plan;
    return {...plan,categories:plan.categories.map(row=>({...emptyCategory(row.name),...row}))};
  }
  const series=(key:string,n:number)=>compact(p.years.slice(0,n).map((y:D)=>y[key]===undefined?0:y[key]));
  const categories:DemandCategory[]=[['Households','households','hh'],['Businesses','businesses','business'],['Anchor loads','anchors','anchor']]
    .map(([name,count,key])=>({name,opening_users:0,users:series(count,demandYears(p)),energy:series(key+'_share',demandYears(p)),
      tariff:series(key+'_tariff',p.years.length),fee:series(key+'_fee',p.years.length)}));
  if(!categories.some(categoryHasValues))return {basis:p.settings.revenue_mode==='Retail and export'?'Percent':'Users',categories:['Households','Public services','Businesses','Anchor loads'].map(emptyCategory)};
  const countsOnly=p.settings.revenue_mode!=='Retail and export'&&!categories.some(row=>row.energy.some(Boolean));
  return {basis:countsOnly?'Users':'Percent',categories};
}
export function categoryHasValues(row:DemandCategory){
  return Boolean(row.opening_users)||(['users','energy','tariff','fee'] as const).some(key=>row[key].some(x=>x!=null&&x!==0));
}

export function editCategory(plan:DemandPlan,row:number,key:CategoryKey,index:number|null,value:Amount,columns:number):DemandPlan{
  const categories=plan.categories.slice(),old=categories[row];
  const values=index===null?[value]:expand(old[key],columns);
  if(index!==null)values[index]=value;
  categories[row]={...old,[key]:values};
  return {...plan,categories};
}

export function annualDemandIssues(p:D):string[]{
  if((p.configuration&&!p.configuration.demand_categories)||!p.demand_plan)return [];
  const plan:DemandPlan=p.demand_plan,retail=p.settings.revenue_mode==='Retail and export';
  if(!['kWh','Percent','Users'].includes(plan.basis)||!Array.isArray(plan.categories)||!plan.categories.length)return ['Add a demand category and choose how to track it.'];
  if(plan.basis==='Users'&&retail)return ['Allocate energy by category to calculate retail sales or switch off retail sales.'];
  const names=new Set<string>(),problems:string[]=[];
  const n=demandYears(p),totals=Array<number>(n).fill(0);
  for(const [j,row] of plan.categories.entries()){
    if(typeof row?.name!=='string'||!row.name.trim()||row.name.trim().startsWith('='))return ['Enter a valid name for category '+(j+1)+'.'];
    const key=keyOf(row.name);
    if(names.has(key))return ['Use a different name for each demand category. The name “'+row.name+'” is repeated.'];
    names.add(key);
    if(row.opening_users!==undefined&&(!Number.isSafeInteger(row.opening_users)||Number(row.opening_users)<0))return ['Enter a whole number of existing connections for '+row.name+'.'];
    for(const field of ['users','energy','tariff','fee'] as const){
      if(plan.basis==='Users'&&field!=='users')continue;
      if(!retail&&(field==='tariff'||field==='fee'))continue;
      const values=row[field],years=field==='users'||field==='energy'?n:p.years.length;
      if(!Array.isArray(values)||!values.length||values.length>years)return [row.name+' needs between 1 and '+years+' values for '+field+'.'];
      const invalid=values.findIndex(v=>typeof v!=='number'||!valid(v)||(field==='users'&&!Number.isSafeInteger(v)));
      if(invalid>=0)return [row.name+' in year '+(invalid+1)+' needs '+(field==='users'?'a whole number of connected users.':'a non-negative '+field+' value.')];
    }
    if(plan.basis==='Users')continue;
    for(let i=0;i<n;i++){
      const energy=Number(atYear(row.energy,i));
      if(energy>0&&Number(atYear(row.users,i))===0)problems.push(row.name+' has energy but no connected users in year '+(i+1)+'.');
      totals[i]+=energy;
    }
  }
  totals.forEach((v,i)=>{
    if(plan.basis==='Percent'&&Math.abs(v-100)>1e-6)problems.push('Energy shares must total 100% in year '+(i+1)+'.');
    if(plan.basis==='kWh'&&v<=0)problems.push('Enter a positive total energy in year '+(i+1)+'.');
  });
  return problems;
}

type PasteFormat = 'auto'|'.'|',';
function sheetNumber(raw:string,format:PasteFormat,label:string,whole:boolean){
  // Excel puts the displayed (possibly grouped) number on the clipboard.
  // Never guess whether 1.000 means one or a thousand.
  const value=raw.replace(/[\u00A0\u202F]/g,' ');
  const point=format!==','&&/^(?:(?:\d+|[1-9]\d{0,2}(?:,\d{3})+|[1-9]\d{0,2}(?: \d{3})+)(?:\.\d+)?|\.\d+)$/.test(value);
  const comma=format!=='.'&&/^(?:(?:\d+|[1-9]\d{0,2}(?:\.\d{3})+|[1-9]\d{0,2}(?: \d{3})+)(?:,\d+)?|,\d+)$/.test(value);
  if(point&&comma&&/[.,]/.test(value))throw new Error(label+' contains “'+raw+'”. Choose the decimal separator used in Excel to confirm the amount.');
  const result=point?Number(value.replace(/[ ,]/g,'')):comma?Number(value.replace(/[ .]/g,'').replace(',','.')):NaN;
  if(!Number.isFinite(result)||(whole&&!Number.isSafeInteger(result)))throw new Error(label+' needs '+(whole?'a whole number.':'a non-negative number.')+' Use 0 for none.');
  return result;
}

/** Paste named rows from the external tool. Unlisted categories and other fields are retained. */
export function pastedDemand(plan:DemandPlan,field:CategoryKey,source:string,years:number,format:PasteFormat='auto'){
  const lines=source.replace(/^\uFEFF/,'').split(/\r\n?|\n/).filter(line=>line.trim());
  if(!lines.length)throw new Error('Paste one category per row.');
  const separator=lines[0].includes('\t')?'\t':lines[0].includes(';')?';':',';
  if(separator===','&&format===',')throw new Error('Use tabs or semicolons between columns when entering decimal commas.');
  const rows=lines.map(line=>line.split(separator).map(cell=>cell.trim()));
  const first=rows[0];
  const opening=/^(opening(?: users)?|existing(?: users)?|iniziali|utenti iniziali|(?:year|anno|y)\s*0)$/i.test(first[1]);
  const offset=opening?2:1;
  let headerColumns=0;
  if(opening||/^(category|type|customer type|user type|demand category|connected users|categoria|tipologia|utenza|tipologia di utenza|utenti connessi|)$/i.test(first[0])||/^(year|anno|y)\s*1$/i.test(first[1])){
    if(opening&&field!=='users')throw new Error('Include the Opening column only when pasting connected users.');
    if(!first.slice(offset).every((v,i)=>new RegExp('^(?:(?:year|anno|y)\\s*)?'+(i+1)+'$','i').test(v)))throw new Error('Use consecutive column headers from Year 1 or paste the rows without a header.');
    headerColumns=rows.shift()!.length;
  }
  if(!rows.length)throw new Error('Include at least one category under the header.');
  const n=rows[0].length-offset;
  if(headerColumns&&headerColumns!==n+offset)throw new Error('Each category needs one value under each year in the header.');
  if(n<1||n>years)throw new Error('Start each row with a category name and paste '+(years===1?'one annual value':'up to '+years+' annual values')+'.');
  const names=new Set<string>(),matches:string[]=[],added:string[]=[];
  const categories=plan.categories.slice();
  const positions=new Map<string,number>();
  for(const [index,row] of categories.entries()){
    if(positions.has(keyOf(row.name)))throw new Error('Rename duplicate category “'+row.name+'” in the table before pasting.');
    positions.set(keyOf(row.name),index);
  }
  const entries=rows.map(([name,...cells],index)=>{
    if(!name||name.startsWith('=')||/^(?:grand total|total|totale)(?:\s|$)/i.test(name))throw new Error('Use one category name per row and exclude the totals row.');
    if(!headerColumns&&/^[\d.,\s]+$/.test(name))throw new Error('Copy the category names in the first column. For numeric names include the Category header.');
    if(names.has(keyOf(name)))throw new Error('The category “'+name+'” is repeated.');
    names.add(keyOf(name));
    if(cells.length+1!==n+offset)throw new Error('Row '+(index+1)+' has a different number of years.');
    const openingUsers=opening?sheetNumber(cells.shift()!,format,name+' before year 1',true):undefined;
    const values=cells.map((cell,i)=>sheetNumber(
      field==='energy'&&plan.basis==='Percent'?cell.replace(/\s*%$/,''):cell,
      format,name+' in year '+(i+1),field==='users'
    ));
    const position=positions.get(keyOf(name));
    const old=position===undefined?emptyCategory(name):categories[position];
    const row={...old,[field]:[...values,...old[field].slice(n,years)]};
    if(openingUsers!==undefined)row.opening_users=openingUsers;
    if(position===undefined){
      categories.push(row);
      added.push(name);
    }else{
      categories[position]=row;
      matches.push(old.name);
    }
    return {name:row.name,openingUsers,values};
  });
  return {next:{...plan,categories},matches,added,columns:n,opening,entries};
}

export function changeAllocation(plan:DemandPlan,basis:DemandPlan['basis'],annualEnergy:Amount[]):DemandPlan{
  if(basis===plan.basis)return plan;
  if(basis==='Users')return {...plan,basis,saved_basis:plan.basis==='kWh'?'kWh':'Percent'};
  if(plan.basis==='Users'){
    const previous:DemandPlan={basis:plan.saved_basis??'Percent',categories:editableDemandPlan({demand_plan:plan}).categories};
    return changeAllocation(previous,basis,annualEnergy);
  }
  const totals=annualEnergy.map((_,i)=>plan.categories.reduce((sum,row)=>sum+Number(atYear(row.energy,i)),0));
  const categories=plan.categories.map(row=>({...row,energy:compact(annualEnergy.map((kwh,i)=>{
    const value=atYear(row.energy,i);
    if(!value)return value;
    if(basis==='Percent')return totals[i]===0?0:100*value/totals[i];
    if(typeof kwh!=='number'||!Number.isFinite(kwh)||kwh<=0)throw new Error('Assign a load profile to year '+(i+1)+' to convert existing shares into kWh.');
    return value*kwh/100;
  }))}));
  return {basis,categories};
}


/** Derive only the selected intermediate cells. The caller explicitly accepts the preview. */
export function interpolateComposition(plan:DemandPlan,field:'users'|'energy',years:number):DemandPlan{
  if(!Number.isInteger(years)||years<3||years>5)throw new Error('Choose a period between 3 and 5 years.');
  if(field==='energy'&&plan.basis==='Users')throw new Error('Enable energy allocation first.');
  const categories=plan.categories.map(row=>{
    const values=row[field],start=atYear(values,0),end=atYear(values,years-1);
    if(start===null||end===null||![start,end].every(x=>typeof x==='number'&&valid(x)&&(field!=='users'||Number.isSafeInteger(x))))
      throw new Error('Check '+row.name+' in years 1 and '+years+'. Enter non-negative '+(field==='users'?'whole numbers.':'values.'));
    const next=expand(values,Math.max(values.length,years));
    for(let i=1;i<years-1;i++){
      const value=start+(end-start)*i/(years-1);
      next[i]=field==='users'?Math.round(value):value;
    }
    return {...row,[field]:next};
  });
  return {...plan,categories};
}
