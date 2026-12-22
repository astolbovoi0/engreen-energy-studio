import {finiteNumber as num,incrementalNpv,investmentReturns,unservedValueContribution} from './financial-comparison.ts';
import {npvDrivers} from './sensitivity-drivers.ts';

type D=Record<string,any>;
type Amount=number|null;
export type ComparisonMetric={key:string;label:string;unit:string;left:Amount;right:Amount;delta:Amount;digits:number};
const diff=(a:Amount,b:Amount)=>a===null||b===null?null:b-a;
const source=(e:D)=>e.source_scenario||e.case?.name||e.name;
const variant=(e:D)=>e.budget_variant==='without'?'without':'main';

// Without-budget companions stay with their source scenario. The dedicated
// budget panel handles a comparison between two runs of a single scenario.
export function otherScenarios(entries:D[],a:D){
  const alternatives=entries.filter(e=>source(e)!==source(a));
  return [...alternatives.filter(e=>variant(e)===variant(a)),...alternatives.filter(e=>variant(e)!==variant(a))];
}
export function solutionLabel(entry:D){
  const points:D[]=entry.search?.pareto?.points||[];
  if(!points.length)return entry.name;
  const index=points.findIndex(p=>p.feasible!==false&&['pv','battery','power','diesel','grid'].every(k=>
    Math.abs((p.sizes?.[k]??0)-(entry.result.sizes?.[k]??0))<1e-8));
  return entry.name+(index<0?' · outside front':' · N1_P'+String(index+1).padStart(3,'0'));
}

export function changedInputs(a:D,b:D,variables:D[]){
  const overrides=(entry:D)=>new Map<string,unknown>((entry.case?.changes||[]).map((c:D)=>[c.target,c.value]));
  const x=overrides(a),y=overrides(b),labels=new Set<string>();
  const profiles=(entry:D)=>entry.result.annual.map((row:D)=>row.profile);
  if(JSON.stringify(profiles(a))!==JSON.stringify(profiles(b))){
    const loadOnly=[a,b].some(e=>profiles(e).some((name:string)=>e.case?.load_only_profiles?.includes(name)));
    labels.add(loadOnly?'Load profile':'Hourly profile');
  }
  for(const key of new Set([...x.keys(),...y.keys()])){
    if(typeof key!=='string'||x.get(key)===y.get(key)||/^years\.[^.]+\.profile$/.test(key))continue;
    const target=key.replace(/^years\.\d+\./,'years.*.');
    const variable=variables.find(v=>v.target===target);
    const label=variable?.label||target.split('.').at(-1)!.replaceAll('_',' ');
    labels.add(target.startsWith('bau_components.')?'BAU '+label:label);
  }
  if(a.case?.outage_hours!==b.case?.outage_hours)labels.add('Blackout hours');
  const budget=(entry:D)=>{
    const c=entry.case||{};
    return c.budget_mode==='Shared'?[c.total_budget]:c.budget_mode==='Separate'?[c.pv_budget,c.bess_budget]:[];
  };
  if(JSON.stringify(budget(a))!==JSON.stringify(budget(b))||variant(a)!==variant(b))labels.add('Investment budget');
  return [...labels];
}

function totals(entry:D){
  const r=entry.result,annual:D[]=r.annual;
  function sum(key:string):Amount{
    let value=0;
    for(const row of annual){
      const amount=num(row[key]);
      if(amount===null)return null;
      value+=amount;
    }
    return value;
  }
  const pv=sum('pv'),curtail=sum('curtail'),npv=incrementalNpv(entry);
  const returns=investmentReturns(entry);
  return {
    capex:num(r.boq?.gross),net_capex:num(r.boq?.equity),npv,
    financial_npv:diff(unservedValueContribution(entry),npv),
    irr:returns.economic.value,financial_irr:returns.financial.value,
    payback:r.discounted_pbp_status==='RECOVERED'?num(r.discounted_pbp):null,
    lcoe:num(r.financial?.lcoe_net),demand:sum('load'),generation:pv,curtail,
    used:pv!==null&&pv>0&&curtail!==null?100*(pv-curtail)/pv:null,
    grid:sum('grid'),diesel:sum('diesel'),unserved:num(r.unserved)??sum('unserved'),
    served:num(r.served_pct),service:num(r.service?.coverage_pct)
  };
}

export function sensitivityComparison(a:D,b:D,currency:string,kpis:string[]){
  const annual:D[]=a.result.annual||[],other:D[]=b.result.annual||[];
  if(!annual.length||annual.length!==other.length||annual.some((y,i)=>y.year!==i+1||other[i]?.year!==y.year))return null;
  if([a,b].some(e=>(e._reporting_currency||e.inputs?.settings?.base_currency||currency)!==currency))return null;
  const left=totals(a),right=totals(b);
  const rows:ComparisonMetric[]=[];
  function append(key:string,label:string,unit:string,l:Amount,r:Amount,digits=2){
    if(l===null&&r===null)return;
    rows.push({key,label,unit,left:l,right:r,delta:diff(l,r),digits});
  }
  function metric(key:keyof typeof left,label:string,unit:string,digits=2){
    append(key,label,unit,left[key],right[key],digits);
  }
  if(kpis.includes('npv'))metric('npv','Economic NPV vs BAU',currency);
  if(kpis.includes('financial_npv'))metric('financial_npv','Cash-only NPV vs BAU',currency);
  if(kpis.includes('capex'))metric('capex','Gross investment',currency);
  if(kpis.includes('net_capex'))metric('net_capex','Net investment',currency);
  if(kpis.includes('irr'))metric('irr','Economic IRR vs BAU','%');
  if(kpis.includes('financial_irr'))metric('financial_irr','Cash-only IRR vs BAU','%');
  if(kpis.includes('payback'))metric('payback','Discounted payback','years',0);
  if(kpis.includes('lcoe'))metric('lcoe','PV + BESS LCOE',currency+'/kWh',4);
  const sizes=(e:D)=>e.result.total_sizes||e.result.sizes||{};
  const changed:string[]=[];
  for(const [key,label,unit] of [['pv','PV','kWp'],['battery','BESS','kWh'],['power','PCS','kW'],['diesel','Generator','kW'],['grid','Grid limit','kW']]){
    const l=num(sizes(a)[key]),r=num(sizes(b)[key]);
    if(l!==null&&r!==null&&Math.abs(l-r)>1e-8)changed.push(label);
    if(l||r)append('size_'+key,'Installed '+label,unit,l,r,3);
  }
  metric('demand','Demand','kWh');
  if(left.generation||right.generation){
    metric('generation','PV generation','kWh');
    metric('used','PV used or exported','%');
    metric('curtail','PV curtailment','kWh');
  }
  if(left.grid||right.grid)metric('grid','Grid purchases','kWh');
  if(left.diesel||right.diesel)metric('diesel','Diesel generation','kWh');
  metric('served','Share of demand served','%');
  metric('unserved','Unserved energy','kWh');
  const scope=a.result.service?.scope;
  if(scope&&scope===b.result.service?.scope)metric('service',scope+' load · fully served hours','%');
  const drivers=kpis.includes('npv')?npvDrivers(a,b)?.filter(d=>Math.abs(d.delta)>=.005):null;
  const estimated=[...annual,...other].some(y=>y.estimated);
  return {rows,drivers,changed,estimated,years:annual.length};
}
