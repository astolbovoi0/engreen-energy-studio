import {finiteNumber as num, incrementalNpv, investmentReturns, unservedValueContribution} from './financial-comparison.ts';
import {reportingEntry} from './currency-inputs.ts';
type D=Record<string,any>;
export type KpiDefinition={key:string;label:string;description:string;group:'Investment'|'Returns'|'Annual operations';needs?:'bau'|'pv'};
export const kpiCatalog:KpiDefinition[]=[
  {key:'capex',label:'Gross CAPEX',group:'Investment',description:'Initial investment before grants and community contributions.'},
  {key:'grants',label:'Grants',group:'Investment',description:'Upfront grants only. Community contributions are accounted for separately.'},
  {key:'net_capex',label:'Net investment',group:'Investment',description:'Initial amount to fund after grants and community contributions.'},
  {key:'npv',label:'Economic NPV',group:'Returns',needs:'bau',description:'Discounted benefit over business as usual, including the assigned value of unserved energy.'},
  {key:'financial_npv',label:'Financial NPV',group:'Returns',needs:'bau',description:'Discounted benefit from cash flows only, excluding the assigned value of unserved energy.'},
  {key:'irr',label:'Economic IRR',group:'Returns',needs:'bau',description:'Annual return on the extra investment, including the value of unserved energy.'},
  {key:'financial_irr',label:'Financial IRR',group:'Returns',needs:'bau',description:'Annual return on incremental cash flows only, before financing and income tax.'},
  {key:'payback',label:'Discounted payback',group:'Returns',needs:'bau',description:'First year-end when discounted cash flows recover the extra initial investment.'},
  {key:'lcoe',label:'PV + BESS LCOE',group:'Returns',needs:'pv',description:'Discounted PV and battery costs per useful kWh of solar generation after curtailment.'},
  {key:'revenue',label:'Revenue',group:'Annual operations',description:'Sales, connection fees, grid exports and additional annual payments.'},
  {key:'opex',label:'OPEX',group:'Annual operations',description:'Operating expenses for grid purchases, diesel fuel and maintenance.'},
  {key:'ebitda',label:'EBITDA',group:'Annual operations',description:'Operating margin after subtracting OPEX from revenue, before interest, tax and depreciation.'},
  {key:'savings',label:'OPEX savings',group:'Annual operations',needs:'bau',description:'Operating expenses under business as usual minus project operating expenses.'}
];
export const essentials=['capex','npv','irr','payback','lcoe','ebitda'];
export const allKpis=kpiCatalog.map(item=>item.key);
export function selectedKpis(project:D):string[]{
  const selected=Array.isArray(project.financial_kpis)?project.financial_kpis:essentials;
  return allKpis.filter(k=>selected.includes(k));
}
// Preserve preferences across pathway changes. Only applicable metrics are displayed.
export function applicableKpis(project:D,selected:string[]):KpiDefinition[]{
  const cases=(project.scenarios||[]).filter((c:D)=>[true,1,'Yes','True','TRUE'].includes(c.enabled));
  const bau=cases.length?cases.some((c:D)=>[...(c.changes||[])].reverse().find((v:D)=>v.target==='settings.use_bau')?.value??project.settings?.use_bau):project.settings?.use_bau;
  const pv=!project.configuration||!!project.configuration.components?.pv;
  return kpiCatalog.filter(item=>selected.includes(item.key)&&(!item.needs||(item.needs==='bau'?bau:pv)));
}
export function annualYears(entry:D){
  const years:number[]=(entry?.result?.financial?.years||[]).map((y:D)=>Number(y.year)).filter((v:number)=>Number.isInteger(v)&&v>0);
  return [...new Set(years)].sort((a,b)=>a-b);
}
export type KpiValue={key:string;label:string;value:string;detail:string};
export function kpiValues(source:D,currency:string,chosen:string[],year:number|null=1):KpiValue[]{
  const entry=reportingEntry(source);
  const target=entry._reporting_currency||currency;
  const r=entry.result||{}, fin=r.financial||{},bau=entry.bau;
  const hasBau=!!bau&&r.npv_basis==='Versus BAU';
  const hasPV=Number((r.total_sizes||r.sizes)?.pv)>0||num(fin.lcoe_net)!=null;
  const y=year??annualYears(entry)[0];
  const row=(f?:D)=>f?.years?.find((a:D)=>Number(a.year)===y);
  const annual=row(fin),base=row(bau?.financial);
  const yearly='Year '+y+(r.annual?.some((a:D)=>a.year===y&&a.estimated)?' · estimated':'');
  const number=(x:unknown,digits=2,unit=' '+target)=>num(x)===null?'—':num(x)!.toLocaleString('en-GB',{maximumFractionDigits:digits})+unit;
  const delta=(a:unknown,b:unknown)=>num(a)===null||num(b)===null?null:num(a)!-num(b)!;
  const npv=incrementalNpv(entry),irr=investmentReturns(entry);
  const values:KpiValue[]=[];
  for(const metric of kpiCatalog){
    const {key,label,needs}=metric;
    if(!chosen.includes(key)||(needs==='bau'&&!hasBau)||(needs==='pv'&&!hasPV))continue;
    const add=(value:string,detail:string)=>values.push({key,label,value,detail:value==='—'&&key!=='irr'&&key!=='financial_irr'&&key!=='lcoe'?'Unavailable in this run':detail});
    switch(key){
      case 'capex':add(number(r.boq?.gross??fin.gross_capex),'Before funding');break;
      case 'grants':add(number(r.boq?.grants),'Upfront grants');break;
      case 'net_capex':add(number(r.boq?.equity??fin.net_capex),'After contributions');break;
      case 'npv':add(number(npv),'vs BAU · includes unserved energy value');break;
      case 'financial_npv':add(number(delta(npv,unservedValueContribution(entry))),'vs BAU · cash only');break;
      case 'irr':
      case 'financial_irr':{
        const m=key==='irr'?irr.economic:irr.financial;
        add(number(m.value,2,'%'),m.value===null?m.explanation:key==='irr'?'vs BAU · includes unserved energy value':'vs BAU · cash only');
        break;
      }
      case 'payback':{
        const text=r.discounted_pbp_status==='NO_INCREMENTAL_INVESTMENT'?'No extra outlay':
          r.discounted_pbp_status==='NOT_REACHED'?'Not reached':
          r.discounted_pbp_status==='RECOVERED'&&num(r.discounted_pbp)!>0?'Year '+r.discounted_pbp:'—';
        add(text,r.discounted_pbp_reversal_year?'Negative again in year '+r.discounted_pbp_reversal_year:'vs BAU · discounted cash');
        break;
      }
      case 'lcoe':add(number(fin.lcoe_net,4,' '+target+'/kWh'),num(fin.lcoe_net)===null?'No usable PV generation':'Useful solar generation');break;
      case 'revenue':add(number(annual?.revenue),yearly);break;
      case 'opex':add(number(annual?.opex),yearly);break;
      case 'ebitda':add(number(delta(annual?.revenue,annual?.opex)),yearly+' · revenue less OPEX');break;
      case 'savings':add(number(delta(base?.opex,annual?.opex)),yearly+' · BAU less project');break;
    }
  }
  return values;
}
