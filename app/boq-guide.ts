import {currencyIssues,inputCurrency} from './currency-inputs.ts';
import {capacityCRate,capacityPowerMode} from './bau-configuration.ts';
import {keepReference,newCostQuantity,optimizedAddition} from './existing-assets.ts';
import {componentSelected,featureEnabled,rateRequired} from './system-options.ts';
import {independentSearchKeys} from './sizing-search.ts';
import rules from '../public/system_options.json' with {type:'json'};

type D=Record<string,any>;
type Value=number|null;
export type Bound='min'|'max';

const sections:[number,string,number[]][]=[
  [17,'Design & licensing',[15,16]],
  [29,'Plant equipment',[21,22,23,24,25,26,27,28,30]],
  [38,'Site works',[33,34,35,36,37]],
  [46,'Network design',[43,44]],
  [60,'Distribution lines',[50,51,52,53,54,55,56,57,58,59]],
  [70,'Customer connections',[64,65,66,67,68,69]],
  [78,'Spare parts',[75,76,77]],
  [83,'Commissioning',[81,82]],
  [91,'Shipping, taxes & fees',[86]],
];

// Same eligible lines as public/model.py. A percentage never applies to itself.
const additions:[number,string,string,number[],string][]=[
  [87,'logistics','Logistics',[83,78,70,60,46,38,29,17],'All items before shipping'],
  [88,'duties','Import duties',[78,65,66,67,68,37,36,29],'Plant equipment, safety, monitoring, meters, communications, connection hardware, streetlights and spares'],
  [89,'vat','VAT',[78,65,66,67,68,60,37,36,35,34,29],'Duty-eligible items plus distribution lines, fencing and site offices'],
  [90,'epc','EPC fee',[89,88,86,83,78,70,60,46,38,29,17],'All items including shipping, duties and VAT, excluding logistics'],
];

function numeric(v:unknown):Value {
  if(typeof v==='string'&&v.trim())v=Number(v);
  return typeof v==='number'&&Number.isFinite(v)&&v>=0?v:null;
}
function sum(values:Value[]):Value {
  return values.includes(null)?null:values.reduce<number>((n,v)=>n+v!,0);
}
function divide(value:Value,divisor:Value):Value {
  return value===0?0:value===null||!divisor?null:value/divisor;
}

// Native Detailed BoQ row IDs, matching BOQ_ASSET_ROWS in public/model.py.
const pvRows=[21,22,23,75],bessRows=[24,25,30];

// Only the selected row's priced amount is excluded. Its price and any
// percentage bases that depend on it remain part of the full investment.
function budgetPreview(project:D,entries:{row:number;amount:Value}[],validCurrency:boolean,invalidFx:D[]){
  const scenario=project.scenarios?.[0],mode=scenario?.budget_mode;
  const activeMode=mode==='Shared'||mode==='Separate';
  const otherModes=(project.scenarios??[]).slice(1).filter((c:D)=>[true,1,'True','TRUE','Yes'].includes(c.enabled))
    .map((c:D)=>c.budget_mode).filter((m:string)=>m==='Shared'||m==='Separate');
  if(!activeMode&&!otherModes.length)return null;
  const scopes=new Map<number,string>();
  const base=project.settings.base_currency;
  const code=inputCurrency(project,'scenarios.0.total_budget');
  const fx=code===base?1:invalidFx.some(x=>x.path.startsWith('currency_inputs.rates.'+code+'.'))?null:numeric(project.currency_inputs?.rates?.[code]?.rate);
  const cost=(rows:typeof entries)=>validCurrency?sum(rows.map(r=>r.amount)):null;
  const selected=(row:number)=>project.boq_budget?.[row]!==false;
  const limit=(label:string,key:string,rows?:number[])=>{
    const applicable=rows?entries.filter(e=>rows.includes(e.row)):entries;
    for(const entry of applicable)scopes.set(entry.row,label);
    const value=numeric(scenario[key]);
    const maximum=validCurrency&&fx&&value!==null?numeric(value*fx):null;
    const counted=cost(applicable.filter(e=>selected(e.row)));
    const balance=maximum!==null&&counted!==null?maximum-counted:null;
    return {label,maximum,counted,remaining:balance!==null&&Math.abs(balance)<=1e-7?0:balance};
  };
  // Match the native BoQ allocation in model.py, including spare PV modules.
  const limits=mode==='Shared'?[limit('Project','total_budget')]:mode==='Separate'?[
    ...(componentSelected(project,'pv')?[limit('PV','pv_budget',pvRows)]:[]),
    ...(componentSelected(project,'battery')?[limit('BESS + PCS','bess_budget',bessRows)]:[]),
  ]:[];
  // Flags are project-wide. Allow editing them even when only a scenario
  // has a budget, without comparing reference sizes to a scenario's limit.
  const editable=new Map(scopes);
  if(!activeMode&&otherModes.includes('Separate')){
    for(const entry of entries){
      if(pvRows.includes(entry.row)&&componentSelected(project,'pv'))editable.set(entry.row,'PV');
      if(bessRows.includes(entry.row)&&componentSelected(project,'battery'))editable.set(entry.row,'BESS + PCS');
    }
  }
  if(otherModes.includes('Shared')){
    for(const entry of entries)if(!editable.has(entry.row))editable.set(entry.row,'Total budget only');
  }
  const counted=(row:number)=>scopes.has(row)&&selected(row);
  return {mode,scopes,editable,activeMode,hasScenarioLimits:otherModes.length>0,limits,
    counted:activeMode?cost(entries.filter(e=>counted(e.row))):null,
    outside:activeMode?cost(entries.filter(e=>!counted(e.row))):null};
}

export function newInvestmentSizes(project:D,bound:Bound) {
  const s=project.settings;
  const read=(k:string)=>numeric(s[k]);
  const input=(key:string)=>{
    if(!componentSelected(project,key))return 0;
    const c=project.components[key];
    return numeric(c[optimizedAddition(project,key)?bound:'fixed']);
  };
  const newSize=(key:string):Value=>{
    if(!componentSelected(project,key))return 0;
    let amount=input(key);
    if(key==='power'){
      const battery=input('battery'),rate=read('c_rate');
      amount=battery===0?0:battery===null||rate===null?null:battery*rate;
      if(keepReference(project)&&componentSelected(project,key,'bau_components')&&
         capacityPowerMode(project,'bau_components')==='C-rate'&&numeric(capacityCRate(project,'bau_components'))===null)return null;
    }
    return numeric(newCostQuantity(project,key,amount));
  };
  const z:Record<string,Value>={pv:newSize('pv'),battery:newSize('battery'),power:newSize('power'),diesel:newSize('diesel')};
  return z;
}

export function pvInverterSize(project:D,newPv:Value):Value {
  const ac=numeric(project.settings?.pv_inverter_kw);
  return newPv!==null&&newPv>0&&ac!==null&&ac>0?ac:newPv;
}

function quantities(project:D,bound:Bound) {
  const read=(k:string)=>numeric(project.settings[k]);
  const z=newInvestmentSizes(project,bound);
  // Reuse the quantity definitions used to validate required rates. Apply the
  // unit conversions that do not affect whether a field is required separately.
  const qty:Record<number,Value>={};
  for(const [id,basis] of Object.entries(rules.quantity_basis) as [string,D][]){
    let value:Value=basis.component?z[basis.component]:sum(basis.settings.map(read));
    for(const key of basis.factors||[]){
      const factor=read(key);
      value=value===0||factor===0?0:value===null||factor===null?null:value*factor;
    }
    if(value!==null&&basis.scale)value/=basis.scale;
    if(value!==null&&basis.round)value=Math.floor(value+.5);
    qty[Number(id)]=value;
  }
  qty[23]=pvInverterSize(project,z.pv);
  qty[24]=!project.configuration?1:z.battery===null?null:Number(z.battery>0);
  qty[28]=divide(z.diesel,read('diesel_pf'));
  qty[68]=divide(read('main_line'),read('streetlight_spacing'));
  const shipments=divide(z.pv,read('shipping_capacity'));
  qty[86]=shipments===null?null:1+Math.floor(shipments+.5);
  return qty;
}

/** Non-persistent preview of the base case. Simulations always compute their own BoQ. */
export function boqGuide(project:D,items:D[],bound:Bound='max'){
  const base=project.settings.base_currency||'';
  const validCurrency=/^[A-Z]{3}$/.test(base);
  const invalidFx=currencyIssues(project);
  const qty=quantities(project,bound);
  const amounts:Record<number,Value>={};
  const byRow=new Map(items.map(item=>[item.row,item]));
  const line=(row:number)=>{
    const item=byRow.get(row)!;
    const source=row===75?21:row===76?65:row;
    const price=numeric(project.boq_rates[source]);
    const currency=inputCurrency(project,'boq_rates.'+source);
    const invalid=invalidFx.some(i=>i.path.startsWith('currency_inputs.rates.'+currency+'.'));
    const fx=!validCurrency||invalid?null:currency===base?1:numeric(project.currency_inputs?.rates?.[currency]?.rate);
    const quantity=Object.hasOwn(qty,row)?qty[row]:1;
    const amount=quantity===0?0:quantity===null||price===null||!fx?null:numeric(quantity*(price*fx));
    amounts[row]=amount;
    return {row,code:item.code,reference:item.source,label:row===75?'Spare PV modules':row===76?'Spare smart meters':item.label,
      unit:row===86||row===26?'containers':item.unit==='ls'?'lump sum':item.unit==='n'?'units':item.unit,
      linked:source!==row?byRow.get(source)!.code:null,price,currency,quantity,amount,missingFx:validCurrency&&!fx};
  };
  const charge=([row,key,label,parts,help]:typeof additions[number])=>{
    const basis=sum(parts.map(k=>amounts[k]));
    const percent=numeric(project.settings[key]);
    const amount=percent===0?0:basis===null||percent===null?null:numeric(basis*(percent/100));
    amounts[row]=amount;
    return {row,key,label,basis,help,percent,amount};
  };
  let running:Value=0,priced=0;
  const groups=sections.map(([id,name,rows])=>{
    for(const row of rows)amounts[row]=0;
    const lines=rows.filter(row=>rateRequired(project,row)).map(line);
    const charges=id===91&&featureEnabled(project,'extra_costs')?additions.map(charge):[];
    const costs=[...lines,...charges].map(entry=>entry.amount);
    const total=sum(costs);
    amounts[id]=total;
    running=sum([running,total]);
    priced+=costs.reduce<number>((n,v)=>n+(v??0),0);
    return {id,name,lines,charges,total,running,
      openPrices:lines.filter(entry=>!entry.linked&&entry.price===null).length,
      openQuantities:lines.filter(entry=>entry.quantity===null).length,
      openCharges:charges.filter(entry=>entry.percent===null).length,
      missingFx:lines.some(entry=>entry.missingFx)};
  }).filter(g=>g.lines.length||g.charges.length);
  const budget=budgetPreview(project,groups.flatMap(g=>[...g.lines,...g.charges]),validCurrency,invalidFx);
  return {groups,base,validCurrency,priced,gross:validCurrency?running:null,budget,
    variable:independentSearchKeys(project).length>0,
    openPrices:groups.reduce((n,g)=>n+g.openPrices,0),
    openQuantities:groups.reduce((n,g)=>n+g.openQuantities,0),
    openCharges:groups.reduce((n,g)=>n+g.openCharges,0),
    missingFx:groups.some(g=>g.missingFx)};
}
