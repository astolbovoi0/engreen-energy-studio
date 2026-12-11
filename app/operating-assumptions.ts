type D=Record<string,any>;

/** Legacy files retain their original operating policy unless a choice is made. */
export const operatingDefaults:D={
  initial_soc_mode:'Fixed percentage',
  annual_state_mode:'Continuous',
  reserve_design_enforced:false,
  reserve_extra_power_kW:0,
  reserve_coverage_pct:100,
};
export const operatingValue=(settings:D,key:string)=>settings[key]===undefined?operatingDefaults[key]:settings[key];
const finite=(value:any)=>value!==null&&value!==undefined&&String(value).trim()!==''&&typeof value!=='boolean'&&Number.isFinite(Number(value));

// Before the separate loss control, the network selection also governed losses.
export function distributionLossesEnabled(project:D):boolean {
  const c=project.configuration;
  return !c || (c.distribution_losses===undefined ? c.distribution : c.distribution_losses)===true;
}

export function criticalReserveRequirement(project:D){
  const s=project.settings,years=project.years||[];
  const basis=s.growth_enabled?years.slice(0,5).slice(-1):years;
  const selected=new Set(basis.map((year:D)=>String(year.profile)));
  const profile=(row:D)=>String(row.profile===undefined?'Base':row.profile);
  const rows=(project.profiles||[]).filter((row:D)=>selected.has(profile(row)));
  if(!['All','Profile'].includes(s.priority_mode)||!rows.length||[...selected].some(id=>!rows.some((row:D)=>profile(row)===id))||!finite(s.step)||Number(s.step)<=0||!finite(s.rte)||Number(s.rte)<=0||Number(s.rte)>1||!finite(s.startup_hours)||Number(s.startup_hours)<0)return null;
  const loads=rows.map((row:D)=>s.priority_mode==='All'?((row.load_kW===null||row.load_kW===undefined||row.load_kW==='')?(finite(row.load_kWh)?Number(row.load_kWh)/Number(s.step):null):row.load_kW):row.priority_load_kW);
  if(loads.some((value:any)=>!finite(value)||Number(value)<0))return null;
  const extra=operatingValue(s,'reserve_extra_power_kW');
  // The editor retains the last loss ratio even when distribution is off.
  // Match applyConfiguration before validation, including legacy projects.
  const distributionEnabled=distributionLossesEnabled(project);
  const loss=distributionEnabled?s.distribution_loss:0;
  if(!finite(extra)||Number(extra)<0||!finite(s.load_margin)||Number(s.load_margin)<0||!finite(loss)||Number(loss)<0||Number(loss)>1)return null;
  const coverage=operatingValue(s,'reserve_coverage_pct');
  if(!finite(coverage)||Number(coverage)<0||Number(coverage)>100)return null;
  const marginPct=Number(s.load_margin),lossPct=Number(loss)*100;
  const factor=(1+marginPct/100)*(1+Number(loss));
  const sorted=loads.map(Number).sort((a:number,b:number)=>a-b);
  // Excel PERCENTILE.INC: zero-based rank (n - 1) * p, linear interpolation.
  const rank=(sorted.length-1)*Number(coverage)/100,index=Math.floor(rank);
  const design=(sorted[index]+(sorted[Math.min(index+1,sorted.length-1)]-sorted[index])*(rank-index))*factor;
  const rawPeak=sorted[sorted.length-1],peak=rawPeak*factor;
  const threshold=design+Number(extra),covered=sorted.filter((load:number)=>load*factor<=threshold+1e-9).length;
  const power=Number(s.startup_hours)>0?threshold:0,reserve=power*Number(s.startup_hours)/Math.sqrt(Number(s.rte));
  return {rawPeak,marginPct,distributionEnabled,lossPct,peak,design,power,reserve,coverage:Number(coverage),observedCoverage:100*covered/sorted.length,coveredHours:covered*Number(s.step),totalHours:sorted.length*Number(s.step),minutes:Number(s.startup_hours)*60};
}
