type D=Record<string,any>;
const valid=(value:any,min=0,max=Infinity)=>value!==null&&value!==undefined&&!(typeof value==='string'&&!value.trim())&&typeof value!=='boolean'&&Number.isFinite(Number(value))&&Number(value)>=min&&Number(value)<=max;
/** Validate supplied production without treating its provenance as a prerequisite. */
export function solarInputStatus(project:D){
 const mode=project.settings.pv_mode,field=mode==='Irradiance'?'irradiance_W_m2':'pv_capacity_factor';
 const rows=project.profiles||[];
 const complete=['AC factor','Irradiance'].includes(mode)&&rows.length>0&&rows.every((row:D)=>valid(row[field],0,mode==='Irradiance'?Infinity:1))&&(mode!=='Irradiance'||valid(project.settings.pv_pr,Number.EPSILON,1));
 return {complete,mode,field,intervals:rows.length,fromPVGIS:project.sources?.some((source:D)=>source.kind==='PVGIS')===true};
}
