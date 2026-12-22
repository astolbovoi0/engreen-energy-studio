import {inactiveProjectPowerTarget} from './bau-configuration.ts';
import {prepareInputs} from './workflow.ts';
import {selectedKpis} from './financial-kpis.ts';
import {canEstimateYears,sizingReferenceYear} from './simulation-pathways.ts';
import {MODEL_REVISION,upgradeProject} from './project-updates.ts';
// Keep archived reports readable, but rerun before exporting decisions
// made with earlier optimization rules or without the balance audit.
const RUN_RULES_REVISION=MODEL_REVISION+'-20261215-optimization-horizon-audit';
import {preliminary,detailedOnlySetting,linkedBoq} from './investment.ts';
import {manualItems} from './boq-costs.ts';
import {withConfiguration} from './system-options.ts';

type D = Record<string, any>;
export type Selections = Record<string, Record<string, number | null>>;
export type Freshness = {fresh:boolean; reason:string; message:string};
export type LinkedKind = 'pvgis' | 'fx';
export type LinkedChange = {
  id:string; kind:LinkedKind; status:'pending'|'retained'; title:string;
  before:D; after:D; changes:{key:string; label:string; before:any; after:any}[];
  effect:string; updateLabel:string; keepLabel:string; page:string;
  source:D;
};
const componentKeys = ['pv','battery','power','diesel','grid'];
const metadataKeys = new Set(['financial_kpis','boq_document','boq_requested','sources','accepted_defaults','annual_custom_fields','profile_patterns','analysis_workspace','linked_data','history','ui','saved_at','created_at','updated_at','state_binding','model_revision','update_history','calendar_history']);
const pvgisKeys = ['latitude','longitude','tilt','azimuth','loss','weather_year','database','utc_offset','leap_day'];
const labels:D = {latitude:'Latitude',longitude:'Longitude',tilt:'Panel tilt',azimuth:'Panel orientation',loss:'System losses',weather_year:'Weather year',database:'Weather database',utc_offset:'Local time offset',leap_day:'Leap-day rule',calendar:'Profile calendar',base:'Cost currency',target:'Report currency'};
const copy = <T,>(value:T):T => structuredClone(value);
const object = (value:any):value is D => !!value && typeof value === 'object' && !Array.isArray(value);
const finite = (value:any) => typeof value === 'number' && Number.isFinite(value);

// Exact canonical JSON is intentional: freshness must not depend on hash collisions.
// It is stored only in the local/project envelope, never shown as user-facing text.
function canonical(value:any):string {
  if(value === undefined)return 'null';
  if(typeof value === 'number' && !Number.isFinite(value))return JSON.stringify({invalid_number:String(value)});
  if(Array.isArray(value))return '['+value.map(canonical).join(',')+']';
  if(object(value))return '{'+Object.keys(value).filter(k=>value[k]!==undefined).sort().map(k=>JSON.stringify(k)+':'+canonical(value[k])).join(',')+'}';
  return JSON.stringify(value);
}

/** Normalize inactive inputs as the engine does; retain unknown future input fields. */
function inputSignature(project:D,profileSignature?:string):string {
  // Exclude provenance before per-case preparation, so a large reference
  // snapshot is not cloned repeatedly just to be discarded from the signature.
  const inputs={...project};
  for(const key of metadataKeys)if(key!=='boq_document'||!linkedBoq(project))delete inputs[key];
  // Preparation changes scalar assumptions, never profile rows. Do not copy a
  // full sub-hourly calendar for the reference and again for every scenario.
  // Serialize the original values exactly once, with the same v1 envelope.
  const normalized = prepareInputs({...inputs,profiles:[]});
  for(const key of metadataKeys)delete normalized[key];
  delete normalized.settings.inputs_reviewed;
  delete normalized.settings.name;
  const rows = profileSignature??canonical(project.profiles.map((row:D)=>{
    const next={...row};delete next._row;return next;
  }));
  return 'engreen-inputs-v1:{'+Object.keys(normalized).filter(key=>normalized[key]!==undefined).sort().map(key=>JSON.stringify(key)+':'+(key==='profiles'?rows:canonical(normalized[key]))).join(',')+'}';
}

export function projectSignature(project:D):string {return inputSignature(project);}

/** React state is immutable. Cache only within an explicitly created reader;
 * the public verification functions remain uncached for imported/mutable data. */
export function createFreshnessReader(){
  const projects=new WeakMap<D,string>(),profiles=new WeakMap<D[],string>();
  const signature=(project:D)=>{
    let value=projects.get(project);
    if(value!==undefined)return value;
    let rows=profiles.get(project.profiles);
    if(rows===undefined){rows=canonical(project.profiles.map((row:D)=>{const next={...row};delete next._row;return next;}));profiles.set(project.profiles,rows);}
    value=inputSignature(project,rows);projects.set(project,value);return value;
  };
  return (project:D,result?:D,selected?:Selections)=>checkFreshness(project,result,selected,signature);
}

export function selectedFromResult(result?:D):Selections {
  if(!Array.isArray(result?.results))return {};
  return Object.fromEntries(result!.results.map((run:D)=>[run.name,copy(run.result?.sizes||{})]));
}

function selectionSignature(selected:Selections):string {
  return canonical(Object.fromEntries(Object.entries(selected).map(([name,sizes])=>[
    name,Object.fromEntries(componentKeys.map(k=>[k,sizes?.[k]??null]))
  ])));
}

/** Call with the project captured BEFORE awaiting the calculation. Never current UI state. */
export function bindRunResult(result:D,requestedProject:D,requestedSelections?:Selections):D {
  const next=copy(result);
  next.state_binding={
    version:1,model_revision:RUN_RULES_REVISION,
    input_signature:projectSignature(requestedProject),
    run_project_signature:projectSignature(next.project),
    selected_signature:selectionSignature(selectedFromResult(next)),
    ...(requestedSelections?{requested_selection_signature:selectionSignature(requestedSelections)}:{})
  };
  return next;
}

export function resultFreshness(project:D,result?:D,selected?:Selections):Freshness {
  return checkFreshness(project,result,selected,projectSignature);
}

function checkFreshness(project:D,result:D|undefined,selected:Selections|undefined,signature:(project:D)=>string):Freshness {
  if(!result)return {fresh:false,reason:'no-result',message:'No calculation has been saved for this project.'};
  const binding=result.state_binding;
  if(binding?.version!==1)return {fresh:false,reason:'unverified',message:'This earlier result has no verified input link. Recalculate before using or exporting it as the current design.'};
  if(binding.model_revision!==RUN_RULES_REVISION)return {fresh:false,reason:'model-updated',message:'The calculation rules have been updated. Your inputs and previous results are retained; review the update notice and recalculate.'};
  try {
    if(binding.run_project_signature!==signature(result.project))return {fresh:false,reason:'unverified',message:'The saved run inputs no longer match their recorded revision. Recalculate this project.'};
    if(binding.input_signature!==signature(project))return {fresh:false,reason:'inputs-changed',message:'These results belong to an earlier set of inputs. Recalculate to update Energy, Business Plan and BoQ.'};
    const computed=selectionSignature(selectedFromResult(result));
    if(binding.selected_signature!==computed || (selected&&selectionSignature(selected)!==computed))return {fresh:false,reason:'sizes-changed',message:'The selected sizes have not all been recalculated. The displayed results still use the previous sizes.'};
  } catch {
    return {fresh:false,reason:'unverified',message:'The saved input link cannot be verified. Review the project and recalculate.'};
  }
  // Preserve old saved inputs, but never mark a result from the former
  // default Y5/years-6–19 approximation as current under the new pathways.
  for(const entry of result.results||[]){
    const inputs=entry.inputs||result.project||project;
    const annual=entry.result?.annual||[];
    if(!canEstimateYears(inputs)&&annual.some((y:D)=>y.estimated===true))
      return {fresh:false,reason:'model-updated',message:'This result estimated years that the selected annual pathway now simulates in full. Your saved inputs are unchanged; recalculate before using these results.'};
    if(inputs.settings?.study==='Optimize'&&entry.search?.sizing_year!=null
       &&Number(entry.search.sizing_year)!==sizingReferenceYear(inputs))
      return {fresh:false,reason:'model-updated',message:'Sizing now uses a different representative year for this annual pathway. Your saved inputs are unchanged; recalculate the optimization.'};
  }
  return {fresh:true,reason:'current',message:'Results match the current inputs and selected sizes.'};
}

export function makeSnapshot(project:D,result?:D,selected?:Selections,ui?:D):D {
  return {
    kind:'engreen-project-state',state_version:1,saved_at:new Date().toISOString(),
    project:copy(project),...(result?{result:copy(result)}:{}),
    selected:copy(selected||selectedFromResult(result)),...(ui?{ui:copy(ui)}:{})
  };
}

/** Accept current envelopes, old local snapshots, project JSON and run JSON. */
export function restoreSnapshot(raw:D):D {
  if(!object(raw))throw new Error('Choose a saved Engreen project or run.');
  const candidate=raw.project||raw;
  if(candidate?.version!==2 || !object(candidate.settings) || !object(candidate.components) || !object(candidate.bau_components) || !object(candidate.boq_rates) || !['profiles','years','scenarios'].every(k=>Array.isArray(candidate[k])) || !componentKeys.every(k=>object(candidate.components[k])&&object(candidate.bau_components[k])))throw new Error('This file is not a complete Engreen v2 project.');
  if(candidate.capex_lines!==undefined&&(!Array.isArray(candidate.capex_lines)||!candidate.capex_lines.every(object)))throw new Error('Each CAPEX item in the project file must be a cost row.');
  const upgrade=upgradeProject(copy(candidate));
  const project=withConfiguration(upgrade.project);
  project.settings.inputs_reviewed=false;
  const result=object(raw.result)?copy(raw.result):Array.isArray(raw.results)&&object(raw.project)?copy(raw):undefined;
  const selected=object(raw.selected)?copy(raw.selected):selectedFromResult(result);
  const freshness=resultFreshness(project,result,selected);
  return {project,result,selected,upgraded:upgrade.upgraded,...freshness,dirty:!!result&&!freshness.fresh,ui:object(raw.ui)?copy(raw.ui):undefined};
}

function resolveScenario(project:D,scenario:D):D {
  const next=copy(project);
  const changes=[...(scenario.changes||[])].sort((a:D,b:D)=>Number(!String(a.target).startsWith('years.*.'))-Number(!String(b.target).startsWith('years.*.')));
  for(const change of changes){
    if(inactiveProjectPowerTarget(change.target))continue;
    const parts=String(change.target).split('.');
    if(parts[0]==='years'&&parts.length===3){
      const rows=next.years.filter((year:D)=>parts[1]==='*'||String(year.year)===parts[1]);
      if(!rows.length)throw new Error('The selected scenario refers to an unavailable year.');
      for(const year of rows)year[parts[2]]=copy(change.value);
    }else if(parts.length===1&&parts[0]==='bau_initial_capex')next.bau_initial_capex=copy(change.value);
    else if(['settings','components','bau_components','boq_rates'].includes(parts[0])){
      let target=next;
      for(const key of parts.slice(0,-1)){if(!object(target[key]))throw new Error('The selected scenario contains an unsupported input.');target=target[key];}
      if(!Object.hasOwn(target,parts.at(-1)!)&&!(parts[0]==='settings'&&['service_aggregation','diesel_min_start_pct','pv_loss_allocation','service_enabled','service_min','service_scope','service_period','service_unit','pv_degradation_pct','compare_dispatch','growth_enabled','estimate_energy','dispatch_change_year','later_dispatch_order','later_outage_dispatch_order'].includes(parts[1])))throw new Error('The selected scenario contains an unsupported input.');
      target[parts.at(-1)!]=copy(change.value);
    }else throw new Error('The selected scenario contains an unsupported input.');
  }
  return next;
}

/** Apply scenario assumptions once and make the accepted sizes an independent fixed-size base. */
export function promoteSelectedScenario(result:D,scenarioName:string,projectName?:string):D {
  const run=result.results?.find((item:D)=>item.name===scenarioName);
  if(!run?.result?.sizes || !object(result.project))throw new Error('Choose a completed scenario before creating a new base project.');
  // Resolved monetary inputs are in the calculation currency, while the run's
  // original profiles and saved patterns still carry their source currencies.
  // Promote one coherent set of entered inputs, rather than combining the two.
  const enteredCurrencies=object(run.inputs?._currency_conversion)&&Object.keys(result.project.currency_inputs?.groups||{}).length>0;
  const sourceCase=enteredCurrencies?result.project.scenarios?.find((item:D)=>item.name===(run.source_scenario||run.case?.name||scenarioName)):undefined;
  if(enteredCurrencies&&!sourceCase)throw new Error('The original scenario inputs are missing. Recalculate before promoting a design with mixed input currencies.');
  const scenario=copy(sourceCase||run.case||{enabled:true,name:scenarioName,budget_mode:'None',outage_hours:0,changes:[]});
  if(enteredCurrencies&&run.budget_variant==='without')scenario.budget_mode='None';
  const next=resolveScenario(result.project,scenario);
  if(object(run.inputs)&&!enteredCurrencies)Object.assign(next,copy(run.inputs));
  if(preliminary(next)){
    if(linkedBoq(next))next.capex_lines=manualItems(next);
    // The engine neutralizes unused detailed prices only in its calculation
    // copy. Retain the saved input set when adopting this preliminary design.
    next.boq_rates=copy(result.project.boq_rates);
    for(const [key,value] of Object.entries(result.project.settings))if(detailedOnlySetting(key))next.settings[key]=copy(value);
  }
  const sizes=run.result.total_sizes||run.result.sizes;
  for(const key of componentKeys){
    if(!finite(sizes[key])||sizes[key]<0)throw new Error('Recalculate valid selected sizes before creating a base project.');
    next.components[key]={...next.components[key],fixed:sizes[key],min:0,max:0,optimize:false};
  }
  if((sizes.battery>0||sizes.power>0)&&(!finite(next.settings.c_rate)||next.settings.c_rate<=0||Math.abs(sizes.power-sizes.battery*next.settings.c_rate)>1e-8*Math.max(1,sizes.power)))throw new Error('Recalculate this case with battery power derived from its C-rate before creating a base project.');
  next.settings.power_mode='C-rate';
  next.settings.study='Simulate';
  next.settings.inputs_reviewed=false;
  next.settings.name=projectName?.trim()||`${result.project.settings.name||'Project'} · ${scenarioName}`;
  next.scenarios=[{...scenario,enabled:true,name:'Base',changes:[]}];
  delete next.scenarios[0].entered_changes;
  delete next.analysis_workspace;
  next.sources=[...(next.sources||[]),{kind:'Selected scenario promoted',original_project:result.project.settings.name,original_scenario:scenarioName,selected_sizes:copy(sizes),created_at:new Date().toISOString(),effect:'Resolved scenario assumptions and selected sizes are now a separate fixed-size base project.'}];
  return next;
}

function latestSource(project:D,kind:string):D|undefined {
  return [...(project.sources||[])].reverse().find((source:D)=>source.kind===kind);
}
function calendar(project:D):D {
  const rows=(project.profiles||[]).map((row:D)=>[row.profile,row.timestamp]);
  return {step:project.settings.step,intervals:rows.length,start:rows[0]?.[1]??null,end:rows.at(-1)?.[1]??null,signature:canonical(rows)};
}
function requestFor(project:D,kind:LinkedKind):D {
  return kind==='fx'?{base:project.settings.base_currency,target:project.settings.display_currency}:{...Object.fromEntries(pvgisKeys.map(k=>[k,project.settings[k]])),calendar:calendar(project)};
}
function validFxPair(pair:D|undefined):boolean {
  return !!pair&&[pair.base,pair.target].every(value=>typeof value==='string'&&/^[A-Z]{3}$/i.test(value.trim()));
}
function currentRequest(project:D,kind:LinkedKind,binding:D):D {
  const request=requestFor(project,kind);
  // Legacy PVGIS sources did not retain calendar metadata; do not invent an old calendar.
  return Object.fromEntries(Object.keys(binding.request).map(key=>[key,request[key]]));
}
function dataSignature(project:D,kind:LinkedKind):string {
  return kind==='fx'?canonical({rate:project.settings.fx_rate,date:project.settings.fx_date,source:project.settings.fx_source}):canonical((project.profiles||[]).map((row:D)=>[row.profile,row.timestamp,row.pv_capacity_factor]));
}
function inferBinding(project:D,kind:LinkedKind):D|undefined {
  const stored=project.linked_data?.[kind];
  if(object(stored)&&(kind!=='fx'||validFxPair(stored.request)&&finite(stored.data?.rate)&&stored.data.rate>0))return copy(stored);
  if(kind==='pvgis'){
    const source=latestSource(project,'PVGIS');
    if(!object(source?.parameters))return undefined;
    return {request:Object.fromEntries(pvgisKeys.filter(k=>Object.hasOwn(source.parameters,k)).map(k=>[k,source.parameters[k]])),source:copy(source)};
  }
  const source=latestSource(project,'ECB');
  if(source&&validFxPair(source)&&finite(source.rate)&&source.rate>0)return {request:{base:source.base,target:source.target},source:copy(source),data:{rate:source.rate,date:source.date,source:source.source}};
  if(!validFxPair(requestFor(project,'fx'))||!finite(project.settings.fx_rate)||project.settings.fx_rate<=0)return undefined;
  return {request:requestFor(project,'fx'),source:{kind:'Manual FX input',base:project.settings.base_currency,target:project.settings.display_currency,source:project.settings.fx_source,date:project.settings.fx_date,rate:project.settings.fx_rate},data:{rate:project.settings.fx_rate,date:project.settings.fx_date,source:project.settings.fx_source}};
}

/** Capture a manual FX basis before a currency edit; user-entered rates are explicitly manual. */
export function trackLinkedInputs(previous:D,next:D):D {
  // Refresh/retain helpers have already recorded an explicit decision. Do not
  // reinterpret that source update as another manual edit in the UI change hook.
  if(object(next.linked_data?.fx)&&canonical(next.linked_data.fx)!==canonical(previous.linked_data?.fx))return next;
  const oldPair=requestFor(previous,'fx'),newPair=requestFor(next,'fx');
  // Text inputs pass through incomplete currency codes. Keep the last valid
  // quotation now so completing a different code cannot silently reuse it.
  // linkedChanges suppresses the warning until both codes are complete.
  if(!validFxPair(newPair)){
    const binding=validFxPair(oldPair)?inferBinding(previous,'fx'):undefined;
    return binding?{...next,linked_data:{...next.linked_data,fx:binding}}:next;
  }
  if(canonical(oldPair)!==canonical(newPair)){
    if(newPair.base===newPair.target){
      return {...next,linked_data:{...next.linked_data,fx:{request:newPair,source:{kind:'Same currency',...newPair,rate:1},data:{rate:1,date:'',source:'Same currency'}}}};
    }
    if(!validFxPair(oldPair))return next;
    const binding=inferBinding(previous,'fx');
    if(!binding)return next;
    return {...next,linked_data:{...next.linked_data,fx:binding}};
  }
  const changed=['fx_rate','fx_date','fx_source'].some(key=>previous.settings[key]!==next.settings[key]);
  if(!changed||!finite(next.settings.fx_rate)||next.settings.fx_rate<=0)return next;
  const official=latestSource(next,'ECB');
  if(official&&canonical(official)!==canonical(latestSource(previous,'ECB'))&&official.base===newPair.base&&official.target===newPair.target&&official.rate===next.settings.fx_rate)return recordLinkedRefresh(next,'fx',next);
  const n=copy(next),original=inferBinding(previous,'fx');
  const description=String(n.settings.fx_source||'User-entered rate');
  n.settings.fx_source=description.startsWith('Manual')?description:`Manual rate for ${newPair.base} to ${newPair.target}: ${description}`;
  n.linked_data={...n.linked_data,fx:{request:newPair,source:{kind:'Manual FX input',...newPair,source:n.settings.fx_source,date:n.settings.fx_date,rate:n.settings.fx_rate},data:{rate:n.settings.fx_rate,date:n.settings.fx_date,source:n.settings.fx_source}}};
  n.sources=[...(n.sources||[]),{kind:'Manual FX assumption',...newPair,rate:n.settings.fx_rate,date:n.settings.fx_date,source:n.settings.fx_source,previous_source:original?.source,recorded_at:new Date().toISOString()}];
  return n;
}

/** Tag successful source application with the request captured before the asynchronous fetch. */
export function recordLinkedRefresh(project:D,kind:LinkedKind,requestProject:D):D {
  const next=copy(project),source=latestSource(next,kind==='pvgis'?'PVGIS':'ECB');
  const request=requestFor(requestProject,kind);
  next.linked_data={...next.linked_data,[kind]:{
    request,source:copy(source||{kind:kind==='pvgis'?'PVGIS':'Manual FX input'}),
    data_signature:dataSignature(next,kind),
    ...(kind==='fx'?{data:{rate:next.settings.fx_rate,date:next.settings.fx_date,source:next.settings.fx_source}}:{})
  }};
  next.settings.inputs_reviewed=false;
  return next;
}

export function linkedChanges(project:D):LinkedChange[] {
  const issues:LinkedChange[]=[];
  for(const kind of ['pvgis','fx'] as LinkedKind[]){
    if(kind==='fx'&&(!validFxPair(requestFor(project,'fx'))||project.settings.base_currency===project.settings.display_currency))continue;
    if(kind==='pvgis'&&(project.settings.pv_mode!=='AC factor'||(project.configuration&&project.configuration.components?.pv!==true&&!(project.settings.use_bau&&project.configuration.bau_components?.pv===true))))continue;
    const binding=inferBinding(project,kind);if(!binding)continue;
    const after=currentRequest(project,kind,binding);
    if(canonical(after)===canonical(binding.request))continue;
    const id=kind+':'+canonical({before:binding.request,after,source:binding.source});
    const retained=binding.retained?.id===id&&binding.retained?.data_signature===dataSignature(project,kind);
    const effect=kind==='pvgis'?'Keeping these values retains the existing production series from the previous location and PV settings. It does not calculate production for the new settings. Energy, Business Plan and BoQ will use that retained series until you update it.':`Keeping the numerical rate treats it as an explicit manual assumption for ${after.base} to ${after.target}. The earlier source quoted ${binding.request.base} to ${binding.request.target}; it is not a quote for the new pair. Changing the cost currency also does not convert the amounts already entered.`;
    issues.push({id,kind,status:retained?'retained':'pending',title:kind==='pvgis'?(retained?'Retained production from previous PV settings':'PV settings changed after production was retrieved'):(retained?'Retained exchange rate — manual assumption':'Currencies changed after the exchange rate was set'),before:copy(binding.request),after,changes:Object.keys(after).filter(key=>canonical(after[key])!==canonical(binding.request[key])).map(key=>({key,label:labels[key]||key,before:binding.request[key],after:after[key]})),effect,updateLabel:kind==='pvgis'?'Update production from PVGIS':'Update rate from ECB',keepLabel:kind==='pvgis'?'Keep existing production':'Keep rate as a manual assumption',page:kind==='pvgis'?'PVGIS':'Energy prices',source:copy(binding.source)});
  }
  return issues;
}

/** An acknowledgement applies to this exact old/new request and retained data, not later edits. */
export function retainLinkedChange(project:D,issue:LinkedChange):D {
  const current=linkedChanges(project).find(item=>item.id===issue.id&&item.kind===issue.kind);
  if(!current)throw new Error('These linked inputs have changed again. Review the current values first.');
  const next=copy(project),binding=inferBinding(next,issue.kind)!;
  if(issue.kind==='fx'){
    const rate=binding.data?.rate;
    if(!finite(rate)||rate<=0)throw new Error('The earlier exchange rate is unavailable. Enter or retrieve a valid rate.');
    next.settings.fx_rate=rate;
    // A retained same-currency factor has no quotation date. Its date is the
    // explicit manual-assumption date, not a fabricated market quotation.
    next.settings.fx_date=binding.data?.date||new Date().toISOString().slice(0,10);
    next.settings.fx_source=`Manual assumption for ${current.after.base} to ${current.after.target}: retained ${binding.request.base} to ${binding.request.target} rate from ${String(binding.data?.source||binding.source?.source||'earlier input')}`;
  }
  next.linked_data={...next.linked_data,[issue.kind]:{...binding,retained:{id:current.id,for_request:copy(current.after),data_signature:dataSignature(next,issue.kind),accepted_at:new Date().toISOString(),effect:current.effect}}};
  next.sources=[...(next.sources||[]),{kind:'Linked input decision',dependency:issue.kind,choice:'keep existing values',previous_parameters:copy(binding.request),current_parameters:copy(current.after),original_source:copy(binding.source),assumption:current.effect,accepted_at:new Date().toISOString()}];
  next.settings.inputs_reviewed=false;
  return next;
}

// Keep the calculation snapshot intact even if the user later edits their
// report. The format is shared between the standalone run and detailed XLSX.
export function runForDownload(result:D,project:D):D {
  const keys=selectedKpis(project);
  return {...result,financial_kpis:keys,project:{...result.project,financial_kpis:keys,...(project.financial_analysis?{financial_analysis:copy(project.financial_analysis)}:{})}};
}
