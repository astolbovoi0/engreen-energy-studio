type D = Record<string, any>;
export function isAnalysis(project:D) { return project.analysis_workspace?.enabled === true; }
const enabled = (scenario:D) => [true,1,'TRUE','True','Yes'].includes(scenario.enabled);
function uniqueScenarioNames(scenarios:D[]):D[] {
  const original = new Set(scenarios.map(scenario => String(scenario.name || '').trim()).filter(Boolean));
  const used = new Set<string>();
  return scenarios.map((scenario,index) => {
    const base = String(scenario.name || '').trim() || (index === 0 ? 'Reference' : 'Scenario '+index);
    let name = base, suffix = 2;
    if (used.has(name)) {
      do {name = `${base} (${suffix++})`;} while (used.has(name) || original.has(name));
    }
    used.add(name);
    return {...scenario,name};
  });
}
export function referenceCopy(project:D):D {
  const copy=structuredClone(project);
  delete copy.analysis_workspace;
  copy.settings.inputs_reviewed=false;
  return copy;
}
function optimizationSetup(project:D):D {
  const optimizing=project.settings.study==='Optimize';
  return {settings:Object.fromEntries(['population','generations','elite','mutation','tournament','seed'].map(key=>[key,project.settings[key]])),components:Object.fromEntries(Object.entries(project.components||{}).map(([key,value])=>{const row=value as D;return [key,{min:optimizing?row.min:null,max:optimizing?row.max:null,optimize:optimizing&&row.optimize===true}];}))};
}
export function beginAnalysis(project:D, source='Current base case',options:{optimizationSource?:D}={}):D {
  const reference=referenceCopy(project);
  const work=structuredClone(reference);
  work.analysis_workspace={enabled:true,reference_name:reference.settings.name||'Reference project',source,created_at:new Date().toISOString(),reference_project:reference,optimization_setup:optimizationSetup(options.optimizationSource||project)};
  work.settings.name=(reference.settings.name||'Project')+' · scenarios';
  const scenarios:D[]=work.scenarios || [], firstIndex=scenarios.findIndex(enabled), first=scenarios[firstIndex];
  const referenceCase={...(first||{pv_budget:0,bess_budget:0,total_budget:0}),name:'Reference',enabled:true,budget_mode:first?.budget_mode||'None',outage_hours:first?.outage_hours??0,changes:structuredClone(first?.changes||[])};
  work.scenarios=uniqueScenarioNames([referenceCase,...scenarios.filter((_,index)=>index!==firstIndex)]);
  return work;
}
export function setAnalysisMode(project:D,mode:'Simulate'|'Optimize'):D {
  if(!isAnalysis(project))throw new Error('Open a scenario workspace first.');
  if(project.settings.study===mode)return project;
  const p=structuredClone(project);
  if(mode==='Optimize'){
    const setup=p.analysis_workspace.optimization_setup||optimizationSetup(p.analysis_workspace.reference_project);
    for(const [key,row] of Object.entries(p.components) as [string,D][]){const saved=setup.components[key];row.min=saved?.min??null;row.max=saved?.max??null;row.optimize=saved?.optimize===true;}
    Object.assign(p.settings,setup.settings);
  }else{
    p.analysis_workspace.optimization_setup=optimizationSetup(p);
    for(const row of Object.values(p.components) as D[])row.optimize=false;
  }
  p.settings.study=mode;p.settings.inputs_reviewed=false;
  return p;
}
export function preserveImportedWorkspace(project:D):D {
  const scenarios:D[]=project.scenarios || [], activeCount=scenarios.filter(enabled).length, firstIndex=scenarios.findIndex(enabled);
  if(isAnalysis(project)||activeCount===0||activeCount===1&&firstIndex===0)return project;
  const copy=structuredClone(project);
  copy.scenarios=[copy.scenarios[firstIndex],...copy.scenarios.filter((_:D,index:number)=>index!==firstIndex)];
  if(activeCount===1)return copy;
  copy.scenarios=uniqueScenarioNames(copy.scenarios);
  const reference=referenceCopy(copy);
  reference.scenarios=[structuredClone(copy.scenarios[0])];
  copy.analysis_workspace={enabled:true,reference_name:reference.settings.name||'Imported reference',source:'Imported study with scenarios',created_at:new Date().toISOString(),reference_project:reference};
  return copy;
}
