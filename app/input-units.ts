type D = Record<string, any>;

export function settingDisplay(key:string, unit:string, currency='USD') {
  if (key === 'startup_hours') return {unit:'minutes', scale:60};
  if (unit === '0–1') return {unit:'%', scale:100};
  return {unit: ['text','choice','bool','date','ISO code'].includes(unit) ? '' : unit.replaceAll('currency',currency), scale:1};
}
export function displayed(value:any, scale=1) { return value === null || value === undefined || value === '' ? value : typeof value === 'number' ? value * scale : value; }
export function stored(value:any, scale=1) { return value === null || value === undefined || value === '' ? value : typeof value === 'number' ? value / scale : value; }
export function componentUnit(component:string, field:string, currency='USD') {
  if (['fixed','min','max'].includes(field)) return component==='pv'?'kWp':component==='battery'?'kWh':'kW';
  if (field==='replacement_year') return 'year';
  if (field==='optimize') return '';
  return '%';
}
export function annualUnit(key:string,currency='USD') {
  if(key.endsWith('_share')||key==='discount')return '%';
  if(key.endsWith('_factor')||key==='revenue_multiplier')return 'multiplier';
  if(key==='diesel_yield')return 'kWh/litre';
  if(key==='diesel_price')return currency+'/litre';
  if(key.endsWith('_tariff'))return currency+'/kWh';
  if(key.endsWith('_fee'))return currency+'/connection';
  if(key==='capacity_revenue')return currency+'/year';
  return key==='profile'?'':'users';
}
export function sensitivityInputs(text:string, variable:D):any[] {
  const parts=text.split(/[;\n]+/).map(x=>x.trim()).filter(Boolean);
  if(!parts.length||parts.length>50)throw new Error('Enter 1–50 values, separated by semicolons or new lines.');
  return parts.map(raw=>{
    if(variable.type==='bool') {
      if(/^(true|yes)$/i.test(raw))return true;
      if(/^(false|no)$/i.test(raw))return false;
      throw new Error('Use Yes or No for this variable.');
    }
    if(variable.type!=='number')return raw;
    const value=Number(raw.replace(',','.'));
    if(!Number.isFinite(value))throw new Error('Enter numeric values separated by semicolons. A decimal comma is supported.');
    return stored(value,variable.scale||1);
  });
}
