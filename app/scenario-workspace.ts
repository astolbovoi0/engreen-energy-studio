import {factorRows,factorKey,factorKinds,factorLabels,effectiveFactor} from './component-factors.ts';
import {inputCurrency} from './currency-inputs.ts';
import {relevantSetting, type Issue} from './workflow.ts';
import {componentSelected,targetEnabled, rateRequired, profileFields, resolveScenarioInputs} from './system-options.ts';
export {resolveScenarioInputs} from './system-options.ts';
import {settingDisplay, componentUnit, annualUnit} from './input-units.ts';
type D=Record<string,any>;
const keys=['pv','battery','power','diesel','grid'];
const enabled=(scenario:D)=>[true,1,'TRUE','True','Yes'].includes(scenario.enabled);
export function usesRandomOutages(project:D){return project.settings.system!=='Off-grid'&&project.settings.grid_mode==='Random';}
export function scenarioWithChanges(project:D,scenario:D,changes:D[]):D {
  const next:D={...structuredClone(scenario),changes:structuredClone(changes)};
  if(!usesRandomOutages(resolveScenarioInputs(project,scenario))&&usesRandomOutages(resolveScenarioInputs(project,next)))next.outage_hours=null;
  return next;
}
export function scenarioProfileFields(project:D):string[] {
  return [...new Set([...profileFields(project),...(project.scenarios||[]).filter(enabled).flatMap((scenario:D)=>profileFields(resolveScenarioInputs(project,scenario)))])];
}
export function availableScenarioVariables(project:D,spec:D,sections:D,pageNames:D,yearKeys:string[],labels:D,index=0):D[] {
  const p=resolveScenarioInputs(project,project.scenarios[index]||project.scenarios[0]);
  const excluded=['investment_mode','life','step','name','study','inputs_reviewed','base_currency','display_currency','fx_rate','fx_date','fx_source','latitude','longitude','tilt','azimuth','loss','weather_year','database','utc_offset','leap_day'];
  const variables:D[]=[];
  for(const [group,rows] of Object.entries(spec.groups) as [string,any[]][])for(const [key,,label,unit,help,choices] of rows){
    if(excluded.includes(key)||(group==='GA'&&p.settings.study!=='Optimize'))continue;
    variables.push({target:'settings.'+key,label,group:pageNames[Object.keys(sections).find(g=>sections[g].some((x:any[])=>x[1].includes(key)))||group]||group,type:unit==='bool'?'bool':choices?'text':['text','choice'].includes(unit)?'text':'number',options:choices,help,base:p.settings[key],reference:project.settings[key],...settingDisplay(key,unit,inputCurrency(p,'settings.'+key))});
  }
  for(const scope of ['components','bau_components'])for(const key of keys)for(const [field,label] of Object.entries({fixed:'Fixed size',min:'Minimum size',max:'Maximum size',optimize:'Optimize',om:'Annual O&M',grant:'Grant',replacement_year:'Replacement year',replacement_pct:'Replacement cost',residual:'Residual value'})){
    if(['min','max','optimize'].includes(field)&&(p.settings.study!=='Optimize'||scope==='bau_components'))continue;
    variables.push({target:`${scope}.${key}.${field}`,label:labels[key]+' · '+label,group:scope==='components'?'Components':'Baseline components',type:field==='optimize'?'bool':'number',base:p[scope][key][field],reference:project[scope][key][field],unit:componentUnit(key,field,p.settings.base_currency),scale:1});
  }
  for(const item of spec.boq_items)if(![75,76].includes(item.row)&&rateRequired(p,item.row))variables.push({target:'boq_rates.'+item.row,label:item.label,group:'Equipment prices',type:'number',base:p.boq_rates[item.row],reference:project.boq_rates[item.row],unit:inputCurrency(p,'boq_rates.'+item.row)+'/'+item.unit,scale:1});
  for(const key of yearKeys.filter(k=>k!=='year'))variables.push({target:'years.*.'+key,label:spec.year_columns[yearKeys.indexOf(key)],group:'Annual assumptions',type:key==='profile'?'text':'number',base:p.years[0][key],reference:project.years[0][key],unit:annualUnit(key,inputCurrency(p,'years.*.'+key)),scale:1,help:key==='profile'?'Choose a profile supplied under Shared inputs & profiles.':'Apply to every year or select one economic year.'});
  for(const {id,label} of factorRows(p))for(const kind of factorKinds){
    const key=factorKey(kind,id);
    variables.push({target:'years.*.'+key,label:label+' · '+factorLabels[kind],group:'Annual assumptions',
      type:'number',base:effectiveFactor(p.years[0],kind,id),reference:effectiveFactor(project.years[0],kind,id),
      unit:'multiplier',scale:1,help:'Replace the default multiplier for this component in all years or a single year.'});
  }
  variables.push({target:'years.*.revenue_multiplier',label:'Sales tariff multiplier',group:'Annual assumptions',type:'number',base:p.years[0].revenue_multiplier??1,reference:project.years[0].revenue_multiplier??1,unit:'multiplier',scale:1,help:'Apply to electricity sold to users, independently of grid costs and inflation.'});
  variables.push({target:'settings.pv_degradation_pct',label:'Annual PV degradation',group:'Operating rules',type:'number',base:p.settings.pv_degradation_pct??0,reference:project.settings.pv_degradation_pct??0,unit:'%',scale:1});
  if(componentSelected(p,'diesel')||componentSelected(p,'diesel','bau_components'))variables.push({target:'settings.diesel_min_start_pct',label:'Minimum load for diesel start (%)',group:'Operating rules',type:'number',base:p.settings.diesel_min_start_pct??0,reference:project.settings.diesel_min_start_pct??0,unit:'%',scale:1});
  if(p.settings.service_enabled)variables.push({target:'settings.service_min',label:'Minimum fully served time · '+(p.settings.service_period||'Weekly'),group:'Operating rules',type:'number',base:p.settings.service_min,reference:project.settings.service_min,unit:p.settings.service_unit==='Percent'?'%':'h',scale:1});
  variables.push({target:'bau_initial_capex',label:'BAU initial CAPEX',group:'Baseline components',type:'number',base:p.bau_initial_capex,reference:project.bau_initial_capex,unit:inputCurrency(p,'bau_initial_capex'),scale:1});
  return variables.filter(variable=>targetEnabled(p,variable.target)&&(!variable.target.startsWith('settings.')||relevantSetting(p,variable.target.slice(9))));
}
/** Turn a prerequisite into an editable case override, without changing its reference. */
export function addScenarioRequirement(project:D,issue:Issue):{project:D;path:string}|null {
  const index=issue.scenarioIndex,source=issue.sourcePath;
  if(index===undefined||!source||source.startsWith('profiles.')||source.startsWith('scenarios.'))return null;
  const parts=source.split('.');let target=source;
  if(parts[0]==='years'){const year=project.years[Number(parts[1])];if(!year)return null;target=`years.${year.year}.${parts[2]}`;}
  if(!['settings','components','bau_components','boq_rates','years','bau_initial_capex'].includes(parts[0]))return null;
  const p=structuredClone(project),scenario=p.scenarios[index],resolved=resolveScenarioInputs(p,scenario);
  let changeIndex=scenario.changes.findIndex((change:D)=>change.target===target||parts[0]==='years'&&change.target===`years.*.${parts[2]}`);
  if(changeIndex<0){let value:any=resolved;for(const part of parts)value=value?.[part];scenario.changes.push({target,value:value??null});changeIndex=scenario.changes.length-1;}
  return {project:p,path:`scenarios.${index}.changes.${changeIndex}.value`};
}
export function npvDifference(result:D,reference:D):number|null {
  return result.npv_basis===reference.npv_basis?result.npv-reference.npv:null;
}
