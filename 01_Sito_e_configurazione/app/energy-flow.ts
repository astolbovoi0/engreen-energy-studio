import {finiteNumber} from './financial-comparison.ts';
type D=Record<string,any>;
export type EnergyFlow={key:string;label:string;value:number|null};
const amount=(value:unknown)=>{const n=finiteNumber(value);return n===null||n<0?null:n;};
const sum=(values:(number|null)[])=>values.some(value=>value===null)?null:values.reduce<number>((total,value)=>total+value!,0);
const balanced=(a:number|null,b:number|null)=>a===null||b===null?null:Math.abs(a-b)<=1e-8*Math.max(1,Math.abs(a),Math.abs(b));

/** Use the saved annual totals: dispatch samples must not be annualized a second time. */
export function energyFlowSummary(entry?:D,year?:number|null){
  const rows=entry?.result?.annual;
  if(!Array.isArray(rows)||!rows.length)return null;
  const row=(year==null?undefined:rows.find((item:D)=>finiteNumber(item.year)===year))||rows.find((item:D)=>finiteNumber(item.year)!==null)||rows[0];
  const demand=amount(row.load),served=amount(row.served),unserved=amount(row.unserved),distributionLosses=amount(row.distribution_losses);
  const pv=amount(row.pv),pvCharge=amount(row.pv_charge),exported=amount(row.export),curtailed=amount(row.curtail),charge=amount(row.charge),discharge=amount(row.discharge),dieselCharge=amount(row.diesel_to_battery);
  const pvOther=sum([pvCharge,exported,curtailed]);
  const directRaw=pv===null||pvOther===null?null:pv-pvOther;
  const pvDirect=directRaw===null||directRaw < -1e-8*Math.max(1,pv!)?null:Math.max(0,directRaw);
  const sources:EnergyFlow[]=[{key:'pv',label:'PV directly to load',value:pvDirect},{key:'grid',label:'Grid imports',value:amount(row.grid)},{key:'diesel',label:'Diesel directly to load',value:amount(row.diesel_to_load)},{key:'battery',label:'Battery discharge',value:discharge}];
  const busSupply=sum(sources.map(source=>source.value)),busDemand=sum([served,distributionLosses]);
  const demandBalanced=balanced(demand,sum([served,unserved])),busBalanced=balanced(busSupply,busDemand),chargeBalanced=balanced(charge,sum([pvCharge,dieselCharge]));
  const factor=amount(row.factor),start=amount(row.starting_soc),end=amount(row.ending_soc);
  // SOC endpoints are physical sample states, while charge and discharge already include factor.
  const storedChange=factor===null||start===null||end===null?null:(end-start)*factor;
  const batteryLossRaw=charge===null||discharge===null||storedChange===null?null:charge-discharge-storedChange;
  const batteryLosses=batteryLossRaw===null||batteryLossRaw < -1e-8*Math.max(1,charge!)?null:Math.max(0,batteryLossRaw);
  return {year:finiteNumber(row.year),profile:typeof row.profile==='string'?row.profile:null,sampleHours:amount(row.sample_hours),factor,demand,served,unserved,distributionLosses,sources,busSupply,busDemand,pv,pvCharge,exported,curtailed,charge,discharge,dieselCharge,storedChange,batteryLosses,demandBalanced,busBalanced,chargeBalanced,
    servedPercent:demandBalanced&&demand!==null&&demand>0?100*served!/demand:null,
    unservedPercent:demandBalanced&&demand!==null&&demand>0?100*unserved!/demand:null,
    inconsistent:demandBalanced===false||busBalanced===false||chargeBalanced===false||directRaw!==null&&pvDirect===null||batteryLossRaw!==null&&batteryLosses===null};
}
