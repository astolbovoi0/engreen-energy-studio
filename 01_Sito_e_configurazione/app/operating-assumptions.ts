type D=Record<string,any>;

/** Legacy files retain their original operating policy unless a choice is made. */
export const operatingDefaults:D={
  initial_soc_mode:'Fixed percentage',
  annual_state_mode:'Continuous',
  reserve_design_enforced:false,
  reserve_extra_power_kW:0,
};
export const operatingValue=(settings:D,key:string)=>settings[key]===undefined?operatingDefaults[key]:settings[key];
const finite=(value:any)=>value!==null&&value!==undefined&&String(value).trim()!==''&&typeof value!=='boolean'&&Number.isFinite(Number(value));

export function criticalReserveRequirement(project:D){
  const s=project.settings,selected=new Set((project.years||[]).map((year:D)=>String(year.profile)));
  const profile=(row:D)=>String(row.profile===undefined?'Base':row.profile);
  const rows=(project.profiles||[]).filter((row:D)=>selected.has(profile(row)));
  if(!['All','Profile'].includes(s.priority_mode)||!rows.length||[...selected].some(id=>!rows.some((row:D)=>profile(row)===id))||!finite(s.step)||Number(s.step)<=0||!finite(s.rte)||Number(s.rte)<=0||Number(s.rte)>1||!finite(s.startup_hours)||Number(s.startup_hours)<0)return null;
  const loads=rows.map((row:D)=>s.priority_mode==='All'?((row.load_kW===null||row.load_kW===undefined||row.load_kW==='')?(finite(row.load_kWh)?Number(row.load_kWh)/Number(s.step):null):row.load_kW):row.priority_load_kW);
  if(loads.some((value:any)=>!finite(value)||Number(value)<0))return null;
  const extra=operatingValue(s,'reserve_extra_power_kW');
  if(!finite(extra)||Number(extra)<0||!finite(s.load_margin)||Number(s.load_margin)<0||!finite(s.distribution_loss)||Number(s.distribution_loss)<0||Number(s.distribution_loss)>1)return null;
  const peak=loads.reduce((maximum:number,value:any)=>Math.max(maximum,Number(value)),0)*(1+Number(s.load_margin)/100)*(1+Number(s.distribution_loss));
  const power=Number(s.startup_hours)>0?peak+Number(extra):0,reserve=power*Number(s.startup_hours)/Math.sqrt(Number(s.rte));
  return {peak,power,reserve,minutes:Number(s.startup_hours)*60};
}
