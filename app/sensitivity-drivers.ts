import {incrementalNpv} from './financial-comparison.ts';

type D=Record<string,any>;
const components=[
  ['grid_cost','Grid purchase savings',-1],
  ['diesel_cost','Fuel savings',-1],
  ['om','Maintenance savings',-1],
  ['revenue','Revenues',1],
  ['replacement','Replacements',-1],
  ['residual','Residual value',1],
  ['unserved_cost','Unserved energy valuation',-1],
] as const;
const labels=['Net investment',...components.map(([,label])=>label)];
const finite=(v:unknown):v is number=>typeof v==='number' && Number.isFinite(v);
const reconciles=(values:number[],npv:number)=>finite(npv) &&
  Math.abs(values.reduce((sum,value)=>sum+value,0)-npv)<=0.01;

/** Rebuild the signed present values behind model._financial_schedule. */
function presentValues(schedule:D,life:number):number[]|null {
  if(!finite(schedule?.net_capex)||!Array.isArray(schedule.years)||schedule.years.length!==life)return null;
  const amounts=[-schedule.net_capex,...components.map(()=>0)];
  for(const [index,row] of schedule.years.entries()){
    if(row?.year!==index+1||!finite(row.factor)||row.factor<=0)return null;
    for(const [j,[key,,sign]] of components.entries()){
      if(!finite(row[key]))return null;
      amounts[j+1]+=sign*row[key]*row.factor;
    }
  }
  return reconciles(amounts,schedule.npv)?amounts:null;
}

function contributions(entry:D,life:number){
  if(entry.inputs?.settings?.life!==undefined && entry.inputs.settings.life!==life)return null;
  const project=entry.result.financial, bau=entry.bau.financial;
  const p=presentValues(project,life), b=presentValues(bau,life);
  if(!p||!b||project.years.some((y:D,i:number)=>y.factor!==bau.years[i].factor))return null;
  return p.map((value,i)=>value-b[i]);
}

/** Inputs are reportingResult entries. Positive amounts increase B's NPV versus A.
 * Each project is compared with its own BAU and uses its own discount schedule. */
export function npvDrivers(a:D,b:D):{label:string;delta:number}[]|null {
  const first=incrementalNpv(a),second=incrementalNpv(b);
  if(first===null||second===null)return null;
  const currency=(entry:D)=>entry._reporting_currency??entry.inputs?.settings?.base_currency;
  const unit=currency(a),life=a.result.financial.years?.length;
  if(typeof unit!=='string'||!unit.trim()||unit!==currency(b)||!Number.isInteger(life)||life<1)return null;
  const from=contributions(a,life),to=contributions(b,life);
  if(!from||!to)return null;
  const deltas=to.map((value,i)=>value-from[i]);
  if(!reconciles(deltas,second-first))return null;
  return deltas.map((delta,i)=>({label:labels[i],delta})).sort((x,y)=>Math.abs(y.delta)-Math.abs(x.delta));
}
