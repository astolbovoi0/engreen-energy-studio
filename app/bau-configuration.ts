type D=Record<string,any>;
/** Missing BAU controls preserve the previous shared C-rate policy. */
export function capacityPowerMode(p:D,scope='components'):string {
 const mode=scope==='bau_components'?(p.settings.bau_power_mode??'Follow project'):'Follow project';
 return mode==='Follow project'?p.settings.power_mode:mode;
}
export function capacityCRate(p:D,scope='components'):any {
 return scope==='bau_components'&&p.settings.bau_power_mode==='C-rate'?(p.settings.bau_c_rate===undefined?.5:p.settings.bau_c_rate):p.settings.c_rate;
}
export function editBauSize(p:D,key:string,value:number|null):D {
 return {...p,bau_components:{...p.bau_components,[key]:{...p.bau_components[key],fixed:value,optimize:false}}};
}
