type D=Record<string,any>;
/** Missing BAU controls preserve the previous shared C-rate policy. */
export function capacityPowerMode(p:D,scope='components'):string {
 const mode=scope==='bau_components'?(p.settings.bau_power_mode??'Follow project'):'Follow project';
 return mode==='Follow project'?'C-rate':mode;
}
export function capacityCRate(p:D,scope='components'):any {
 return scope==='bau_components'&&p.settings.bau_power_mode==='C-rate'?(p.settings.bau_c_rate===undefined?.5:p.settings.bau_c_rate):p.settings.c_rate;
}
export function editBauSize(p:D,key:string,value:number|null):D {
 return {...p,bau_components:{...p.bau_components,[key]:{...p.bau_components[key],fixed:value,optimize:false}}};
}

/** Project PCS power follows energy capacity in every scenario. */
export function inactiveProjectPowerTarget(target:string):boolean {
 return ['settings.power_mode','settings.power_size_step','components.power.fixed','components.power.min','components.power.max','components.power.optimize'].includes(target);
}

/** A separate BAU power assumption does not use the project C-rate. */
export function usesProjectCRate(p:D):boolean {
 const projectBattery=!p.configuration||p.configuration.components?.battery===true;
 const baselineBattery=p.settings.use_bau&&(!p.configuration||p.configuration.bau_components?.battery===true);
 return projectBattery||baselineBattery&&(p.settings.bau_power_mode??'Follow project')==='Follow project';
}

/** A saved BAU can be reviewed as a summary without requesting its sizes again. */
export function bauSizesComplete(p:D):boolean {
 if(p.settings.use_bau!==true)return false;
 const included=(key:string)=>key==='grid'?p.settings.system!=='Off-grid':!p.configuration||p.configuration.bau_components?.[key]===true;
 const keys=['pv','battery','diesel','grid'].filter(included);
 const valid=(v:unknown)=>typeof v==='number'&&Number.isFinite(v)&&v>=0;
 if(!valid(p.bau_initial_capex))return false;
 if(!keys.length||keys.some(key=>!valid(p.bau_components?.[key]?.fixed)))return false;
 if(keys.includes('battery')){
  const mode=capacityPowerMode(p,'bau_components');
  if(mode==='Independent')return valid(p.bau_components?.power?.fixed);
  return mode==='C-rate'&&typeof capacityCRate(p,'bau_components')==='number'&&Number.isFinite(capacityCRate(p,'bau_components'))&&capacityCRate(p,'bau_components')>0;
 }
 return true;
}
