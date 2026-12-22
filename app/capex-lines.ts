import {newInvestmentSizes,pvInverterSize,type Bound} from './boq-guide.ts';
import {inputCurrency,currencyIssues} from './currency-inputs.ts';
import {distributionCostIncluded,investmentFields,preliminaryRequired} from './investment.ts';
import {manualItems,workbookCosts} from './boq-costs.ts';

type D=Record<string,any>;
type Value=number|null;
export const scopes:Record<string,string>={other:'Project',pv:'Solar PV',battery:'BESS energy',power:'PCS',diesel:'Generator',grid:'Grid / network'};
export const units:Record<string,string>={pv:'kWp',battery:'kWh',power:'kW',diesel:'kW'};
export function blankCostLine(){
  return {id:crypto.randomUUID(),label:'',component:'other',basis:'fixed',quantity:1,rate:null,enabled:true};
}
function amount(v:unknown):Value {
  if(typeof v==='string'&&v.trim())v=Number(v);
  return typeof v==='number'&&Number.isFinite(v)&&v>=0?v:null;
}
function sum(values:Value[]):Value {
  if(values.includes(null))return null;
  return amount(values.reduce<number>((total,n)=>total+n!,0));
}
function multiply(q:Value,r:Value):Value {
  return q===0?0:q==null||r==null?null:amount(q*r);
}

export function capexIssues(lines:D[]=[]){
  const issues:{path:string,label:string,message:string}[]=[];
  if(!Array.isArray(lines))return [{path:'capex_lines',label:'CAPEX',message:'The cost list must contain rows.'}];
  const ids=new Set<string>();
  lines.forEach((row,i)=>{
    const add=(field:string,message:string)=>issues.push({path:'capex_lines.'+i+'.'+field,label:'CAPEX item '+(i+1),message});
    if(typeof row?.enabled!=='boolean')return add('enabled','Choose whether to include this item.');
    if(!row.enabled)return;
    if(row.include_in_budget!==undefined&&typeof row.include_in_budget!=='boolean')add('include_in_budget','Choose whether this item counts towards the budget.');
    if(typeof row.id!=='string'||!row.id.trim()||ids.has(row.id))add('id','Remove this duplicate or invalid row and add it again.');
    ids.add(row.id);
    if(typeof row.label!=='string'||!row.label.trim())add('label','Give this cost a name.');
    if(!Object.hasOwn(scopes,row.component))add('component','Choose a valid scope.');
    if(!['fixed','unit','percent'].includes(row.basis)||row.basis==='unit'&&!Object.hasOwn(units,row.component))add('basis','Choose a calculation method available for this scope.');
    if(row.basis==='fixed'&&amount(row.quantity)===null)add('quantity','Enter a quantity of zero or more.');
    if(amount(row.rate)===null)add('rate','Enter a rate of zero or more.');
  });
  return issues;
}

// Preview of the current sizes. Each optimizer candidate is priced independently
// in investment.py, with the same two passes so percentages never compound.
export function capexPreview(p:D,bound:Bound='max'){
  const {rows:generated,issues:linkIssues}=workbookCosts(p);
  const full=p.boq_link==='full';
  const currency=p.settings.base_currency||'';
  const fxIssues=currencyIssues(p);
  const sizes:Record<string,Value>={...newInvestmentSizes(p,bound),grid:Number(distributionCostIncluded(p)),other:1};
  const totals:Record<string,Value>={};
  const base=investmentFields.map(field=>{
    const {key,component}=field;
    const code=inputCurrency(p,'settings.'+key);
    const fx=code===currency?1:fxIssues.some(issue=>issue.path.startsWith('currency_inputs.rates.'+code+'.'))?null:amount(p.currency_inputs?.rates?.[code]?.rate);
    const quantity=sizes[component],rate=amount(p.settings[key]);
    const cost=full?0:multiply(quantity,multiply(rate,fx));
    totals[component]=cost;
    return {...field,code,quantity,rate,cost,required:preliminaryRequired(p,key)};
  });
  const baseTotal=sum(Object.values(totals));
  const sources={...totals},budgetAssets={...totals};
  const rows:D[]=[...manualItems(p),...generated];
  const lines=rows.map(row=>{
    const size=sizes[row?.component]??null;
    const inverter=row?.boq_row===23&&row.component==='pv'&&row.basis==='unit';
    const quantity=inverter?pvInverterSize(p,size):row?.basis==='fixed'&&size!==null&&size>0?amount(row.quantity):size;
    const rate=amount(row?.rate);
    const cost=row?.enabled?multiply(quantity,rate):0;
    if(row?.boq_row!=null&&row.basis!=='percent')sources[row.boq_row]=cost;
    if(row?.enabled&&row.basis!=='percent')totals[row.component]=sum([totals[row.component],cost]);
    return {quantity,cost,rate,applicable:size!==0};
  });
  const subtotal=sum(Object.values(totals));
  rows.map((row,i)=>({row,i})).sort((a,b)=>(a.row.boq_row||0)-(b.row.boq_row||0)).forEach(({row,i})=>{
    if(row?.basis!=='percent')return;
    const line=lines[i];
    line.quantity=Array.isArray(row.boq_basis)?sum(row.boq_basis.map((id:string|number)=>Object.hasOwn(sources,id)?sources[id]:0)):
      row.component==='other'?subtotal:totals[row.component];
    line.cost=row.enabled?multiply(line.quantity,line.rate===null?null:line.rate/100):0;
    if(row.boq_row!=null)sources[row.boq_row]=line.cost;
  });
  rows.forEach((row,i)=>{
    if(row.enabled&&row.include_in_budget!==false)budgetAssets[row.component]=sum([budgetAssets[row.component],lines[i].cost]);
  });
  const additions=sum(lines.map(row=>row.cost));
  const gross=linkIssues.length?null:sum([baseTotal,additions]);
  const budgetGross=linkIssues.length?null:sum(Object.values(budgetAssets));
  return {currency,base:full?[]:base.filter(b=>b.required),lines,rows,baseTotal,additions,gross,budgetGross,budgetAssets,linkIssues};
}
