type D=Record<string,any>;
export type AnnualDemandPath='repeated'|'growth'|'custom';

/** The number of imported 8,760-row profiles is not the economic lifetime.
 * Routes are chosen by the actual annual assignments and the explicit growth toggle.
 */
export function annualDemandPath(p:D):AnnualDemandPath{
 if(p?.settings?.growth_enabled===true)return 'growth';
 const profiles=new Set((p?.years||[]).map((y:D)=>String(y?.profile??'Base')));
 return profiles.size>1?'custom':'repeated';
}

/** Intermediate-year interpolation is a feature of the five-year growth path only. */
export function canEstimateYears(p:D):boolean{
 return annualDemandPath(p)==='growth'&&Number(p?.settings?.life)>6;
}
export function estimatesActive(p:D):boolean{
 return canEstimateYears(p)&&p.settings.estimate_energy===true;
}
/** Repeated single-profile sizing is anchored on Y1, not arbitrarily Y5.
 * Legacy explicit multi-profile/no-growth studies retain representative Y5.
 */
export function sizingReferenceYear(p:D):number{
 const life=Math.max(1,Number(p?.settings?.life)||p?.years?.length||1);
 return annualDemandPath(p)==='repeated'?1:Math.min(5,life);
}
export function annualPathDescription(p:D):string{
 const life=Number(p?.settings?.life)||p?.years?.length||1;
 const path=annualDemandPath(p);
 if(path==='repeated')return 'One annual load profile is reused for '+life+' economic year'+(life===1?'':'s')+'. Every year is simulated with its own calendar, PV degradation, operating assumptions and cash flows. No intermediate-year estimates.';
 if(path==='custom')return 'Different annual load profiles are assigned. Every economic year is simulated using its actual assigned profile; there is no intermediate-year interpolation.';
 return 'Five-year demand-growth pathway: sizing uses year '+Math.min(5,life)+'. '+(estimatesActive(p)?'Only years 1–5 and '+life+' are dispatched; intermediate years are estimated.':'Every economic year is simulated at the selected capacities.');
}
