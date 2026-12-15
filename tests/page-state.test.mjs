import {recordRunTiming} from '../app/run-estimate.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import {freshProject,prepareInputs,blank} from '../app/workflow.ts';
import {withConfiguration} from '../app/system-options.ts';
import {boqWorkbookEnabled} from '../app/investment.ts';
import {initialBoq} from '../app/boq-project.ts';
import * as state from '../app/project-state.ts';
import * as workspace from '../app/study-workspace.ts';
import {scenarioCheckpoint} from '../app/scenario-history.ts';
import {exportName,runScope} from '../app/export-name.ts';

// Exercise the actual async page handlers without a browser or the numerical
// engine. AST selection keeps the tests independent of whitespace/formatting.
const source=fs.readFileSync(new URL('../app/page.tsx',import.meta.url),'utf8');
const ast=ts.createSourceFile('page.tsx',source,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
const home=ast.statements.find(node=>ts.isFunctionDeclaration(node)&&node.name?.text==='Home');
const handlers=home.body.statements.filter(ts.isFunctionDeclaration);
const effects=home.body.statements.filter(ts.isExpressionStatement).map(node=>node.expression).filter(node=>ts.isCallExpression(node)&&node.expression.getText(ast)==='useEffect');
const dependencies=effect=>ts.isArrayLiteralExpression(effect.arguments[1])?effect.arguments[1].elements.map(item=>item.getText(ast)):[];
const bootstrap=effects.find(effect=>!dependencies(effect).length&&effect.arguments[0].getText(ast).includes("fetch('/defaults.json')"));
const autosave=effects.find(effect=>dependencies(effect).includes('projectActive'));
const savedProjectsEffect=effects.find(effect=>dependencies(effect).join(',')==='ready,tab');
const seed=JSON.parse(fs.readFileSync(new URL('../public/defaults.json',import.meta.url),'utf8'));
const tick=()=>new Promise(resolve=>setImmediate(resolve));
const deferred=()=>{let resolve,reject;const promise=new Promise((yes,no)=>{resolve=yes;reject=no;});return {promise,resolve,reject};};

function project(name='Page state'){
  const p=freshProject(seed);
  p.settings={...p.settings,name,step:1,life:1,period_mode:'Annualize sample',rte:.9,c_rate:.5,initial_soc:50,latitude:45,longitude:9,utc_offset:1,inputs_reviewed:true};
  p.configuration.components.pv=true;p.configuration.components.battery=true;
  p.components.pv.fixed=10;p.components.battery.fixed=20;p.components.power.fixed=10;p.components.grid.fixed=100;
  p.years=p.years.slice(0,1);p.years[0].discount=5;
  p.profiles=[{profile:'Base',timestamp:'2027-01-01 00:00',load_kW:10,pv_capacity_factor:.2}];
  p.scenarios=[{enabled:true,name:'Base',budget_mode:'None',outage_hours:0,changes:[]}];
  return p;
}
function calculated(p,sizes={pv:10,battery:20,power:10,diesel:0,grid:100}){
  return {version:2,project:prepareInputs(p),results:p.scenarios.filter(c=>c.enabled).map(c=>({name:c.name,case:c,result:{sizes},inputs:{settings:structuredClone(p.settings),components:structuredClone(p.components),years:structuredClone(p.years)}}))};
}
function harness(p=project()){
  const timers=new Map();let timerSeq=0;
  const context={...state,...workspace,freshProject,prepareInputs,withConfiguration,blank,structuredClone,Date,crypto,URLSearchParams,AbortController,console,
    scenarioCheckpoint,editSession:{current:{}},unsavedVersions:[],
    p,currentUI:{tab:'Supply',inputPage:2},pages:()=>[],spec:{},result:undefined,selected:{},scenario:0,validated:true,busy:false,pendingSize:false,dirty:false,ready:true,
    tab:'Supply',projectActive:true,importPurpose:'project',saved:[],savedStatus:'idle',savedError:'',
    boqWorkbookEnabled,boqOpen:false,setBoqOpen:value=>{context.boqOpen=value;},
    revision:{current:0},latestProject:{current:p},latestResult:{current:undefined},pendingSave:{current:false},resizeGeneration:{current:0},timer:{current:null},
    worker:{current:null},tasks:{current:{}},requestGeneration:{current:0},saveGeneration:{current:0},draftQueue:{current:Promise.resolve()},
    savedRequest:{current:0},projectReturnTrail:{current:[]},projectTemplate:{current:seed},
    performance,recordRunTiming,allIssues:()=>[],formSections:{},
    setTimeout(fn){const id=++timerSeq;timers.set(id,fn);return id;},clearTimeout(id){timers.delete(id);},
    library:async()=>[],engine:async(type,args)=>calculated(args.project),fetch:async()=>{throw new Error('Unexpected fetch');},
    document:{querySelector:()=>null,getElementById:()=>null},window:{scrollTo(){}},
    money:value=>String(value),showIssues(){},keys:['pv','battery','power','diesel','grid']
  };
  const setters={UnsavedVersions:'unsavedVersions',P:'p',Result:'result',Selected:'selected',Dirty:'dirty',PendingSize:'pendingSize',Confirmed:'confirmed',Validated:'validated',Busy:'busy',Err:'err',Notice:'notice',Tab:'tab',Scenario:'scenario',Offset:'offset',Problems:'problems',Logs:'logs',CalculationState:'calculationProgress',Saved:'saved',SensitivityTarget:'sensitivityTarget',SaveState:'saveState',InputPage:'inputPage',YearGroup:'yearGroup',ProfileEditorOpen:'profileEditorOpen',TablePage:'tablePage',WindowSize:'windowSize',ChartTitle:'chartTitle',Series:'series',NewProfile:'newProfile',TemplateDate:'templateDate',TemplateCount:'templateCount',PasteText:'pasteText',ProjectActive:'projectActive',ImportPurpose:'importPurpose',SavedStatus:'savedStatus',SavedError:'savedError',Spec:'spec',Ready:'ready'};
  for(const [setter,key] of Object.entries(setters))context[setter]=value=>{context[key]=typeof value==='function'?value(context[key]):value;if(key==='p')context.latestProject.current=context.p;if(key==='result')context.latestResult.current=context.result;};
  vm.createContext(context);
  for(const name of ['task','restoreViewState','change','setting','run','cancel','resize','recalculateSelectedSizes','choosePareto','fx','pvgis','navigate','openBoq','editBoq','editKpis','backFromProjects','openSavedProjects','openProjectFile','refreshSavedProjects','manageSavedProjects','preserveWorkingProject','openSavedProject','applyImportedProject','closeProject','saveSnapshot','importJSON','openSnapshot','newProject','startAnalysis','returnToReference','adoptSolution']){
    const declaration=handlers.find(node=>node.name?.text===name);
    assert.ok(declaration,`Page handler ${name} exists`);
    const code=ts.transpileModule(declaration.getText(ast),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext}}).outputText;
    vm.runInContext(code,context,{filename:`page-handler-${name}.js`});
  }
  assert.ok(autosave,'Autosave effect exists');
  // Real React effects capture each render's p/result/selected. Preserve that
  // behavior instead of accidentally resolving these three through globals.
  vm.runInContext(ts.transpileModule(`function autosaveForRender(p,result,selected){return (${autosave.arguments[0].getText(ast)});}`,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext}}).outputText,context);
  for(const [name,effect] of [['bootstrapForRender',bootstrap],['savedProjectsForRender',savedProjectsEffect]]){
    assert.ok(effect,`${name} effect exists`);
    vm.runInContext(ts.transpileModule(`function ${name}(){return (${effect.arguments[0].getText(ast)});}`,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext}}).outputText,context);
  }
  return Object.assign(context,{timers,async flushTimers(){const jobs=[...timers.values()];timers.clear();for(const job of jobs)await job();await tick();}});
}

test('opening and editing the optional workbook leaves the current page and selected design in place',async()=>{
  const h=harness(),run=state.bindRunResult(calculated(h.p),h.p);
  h.Result(run);h.Selected(state.selectedFromResult(run));h.Confirmed(true);
  h.openBoq();assert.equal(h.boqOpen,false,'not enabled for this study');
  h.editBoq(true);
  h.PendingSize(true);h.openBoq();assert.equal(h.boqOpen,false);
  h.PendingSize(false);
  for(const tab of ['Project','Scenarios','Dashboard','Energy','Business Plan']){
    h.Tab(tab);h.Notice('Existing message');h.InputPage(2);h.Offset(48);
    h.openBoq();assert.equal(h.boqOpen,true);
    const draft=initialBoq(h.p);draft.lines[21].rate=173.5;
    h.editBoq(draft);h.setBoqOpen(false);
    assert.equal(h.tab,tab);assert.equal(h.offset,48);assert.equal(h.inputPage,2);
    assert.equal(h.notice,'Existing message');assert.equal(h.result,run);
    assert.equal(h.confirmed,true);assert.equal(h.dirty,false);
    assert.equal(state.resultFreshness(h.p,run,h.selected).fresh,true);
  }
  h.editBoq(false);assert.equal(boqWorkbookEnabled(h.p),false);
  h.editBoq(true);
  let saved;
  h.library=async(action,value)=>{if(action==='save')saved=value;};
  h.autosaveForRender(h.p,run,h.selected)();await h.flushTimers();
  assert.equal(saved.project.boq_document.lines[21].rate,173.5);
  assert.equal(h.p.settings.inputs_reviewed,true);
});

test('welcome loads a blank template without reopening or overwriting the dormant draft',async()=>{
  const h=harness(),stored=state.makeSnapshot(project('Dormant work')),calls=[],schema={sections:[]};
  h.P(undefined);h.Ready(false);h.ProjectActive(false);h.Tab('Overview');
  h.library=async(action,value)=>{calls.push({action,value});return stored;};
  h.fetch=async url=>({ok:true,json:async()=>url==='/defaults.json'?seed:schema});
  const cleanup=h.bootstrapForRender()();await tick();
  assert.equal(h.ready,true);assert.equal(h.spec,schema);assert.equal(h.p.settings.name,'');
  assert.equal(h.projectActive,false);assert.equal(h.tab,'Overview');
  h.autosaveForRender(h.p,h.result,h.selected)();await h.flushTimers();
  await h.saveSnapshot();
  assert.equal(calls.length,0,'an inactive welcome must neither restore nor save a project');
  assert.equal(h.pendingSave.current,false);assert.equal(stored.project.settings.name,'Dormant work');
  cleanup();
});

test('refreshing input definitions cannot reset an already active project',async()=>{
  const h=harness(project('Active edits')),current=h.p;
  h.fetch=async url=>({ok:true,json:async()=>url==='/defaults.json'?seed:{sections:[]}});
  const cleanup=h.bootstrapForRender()();await tick();
  assert.equal(h.p,current);assert.equal(h.p.settings.name,'Active edits');
  assert.equal(h.projectActive,true);cleanup();
});

for(const entry of ['new project','saved project','JSON import'])test(`inactive ${entry} archives the dormant draft before activating new work`,async()=>{
  const h=harness(freshProject(seed)),dormantProject=project('Previous working draft'),chosen=project('Chosen project');
  const dormantResult=state.bindRunResult(calculated(dormantProject),dormantProject);
  const dormant={...state.makeSnapshot(dormantProject,dormantResult,state.selectedFromResult(dormantResult),{tab:'Energy'}),id:'__draft__'};
  const chosenResult=state.bindRunResult(calculated(chosen),chosen);
  const target={...state.makeSnapshot(chosen,chosenResult,state.selectedFromResult(chosenResult),{tab:'Energy',scenario:99,inputPage:99}),id:'chosen'};
  const originalDraft=structuredClone(dormant),writes=[];
  h.ProjectActive(false);h.Tab('My projects');
  h.fetch=async()=>({ok:true,json:async()=>seed});
  h.library=async(action,value)=>{
    if(action==='get')return value.id==='__draft__'?dormant:target;
    if(action==='save'){writes.push(structuredClone(value));return;}
    throw new Error('Unexpected storage operation '+action);
  };
  if(entry==='new project')await h.newProject();
  else if(entry==='saved project')await h.openSavedProject({id:'chosen'});
  else await h.importJSON({name:'chosen.json',text:async()=>JSON.stringify(target)});
  assert.equal(h.err,'');assert.equal(h.projectActive,true);
  assert.equal(writes.length,1,'preserve the actual dormant work, not the blank welcome template');
  assert.notEqual(writes[0].id,'__draft__');assert.equal(writes[0].project.settings.name,'Previous working draft');
  assert.ok(writes[0].result,'the archived copy includes its calculated results');
  assert.deepEqual(dormant,originalDraft,'opening must not mutate the source snapshot');
  assert.equal(h.p.settings.name,entry==='new project'?'':'Chosen project');
  assert.equal(h.tab,entry==='new project'?'Project guide':'Overview','only new projects start with the guide');
  if(entry!=='new project'){
    assert.equal(h.result.project.settings.name,'Chosen project');assert.equal(h.selected.Base.pv,10);
    assert.equal(h.scenario,0);assert.equal(h.inputPage,0,'restored UI indices are clamped to available data');
  }
  h.autosaveForRender(h.p,h.result,h.selected)();await h.flushTimers();await h.draftQueue.current;
  assert.equal(writes.length,2);assert.equal(writes[1].id,'__draft__');
  assert.equal(writes[1].project.settings.name,h.p.settings.name,'the new draft is written only after preserving the old one');
});

test('opening the latest draft explicitly retains its inputs and results without a duplicate archive',async()=>{
  const p=project('Latest draft'),run=state.bindRunResult(calculated(p),p),h=harness(freshProject(seed)),writes=[];
  const raw={...state.makeSnapshot(p,run,state.selectedFromResult(run),{tab:'Supply'}),id:'__draft__'};
  h.ProjectActive(false);h.Tab('My projects');
  h.library=async(action,value)=>action==='get'?raw:writes.push(value);
  await h.openSavedProject({id:'__draft__'});
  assert.equal(h.err,'');assert.equal(h.p.settings.name,'Latest draft');assert.equal(h.tab,'Overview');
  assert.equal(h.projectActive,true);assert.equal(h.selected.Base.battery,20);assert.ok(h.result);
  assert.equal(writes.length,0,'an unchanged latest draft does not need to be archived against itself');
});

test('entering saved projects automatically loads recent versions and keeps errors distinct from empty',async()=>{
  const h=harness(),loading=deferred();let calls=0;
  h.library=async action=>{assert.equal(action,'list');calls++;return loading.promise;};
  assert.equal(h.savedProjectsForRender()(),undefined);assert.equal(calls,0,'other sections do not read the project list');
  h.Tab('My projects');const cleanup=h.savedProjectsForRender()();await tick();
  assert.equal(calls,1);assert.equal(h.savedStatus,'loading');assert.equal(h.savedError,'');
  loading.resolve([{id:'older',date:'2026-11-01T10:00:00Z'},{id:'__draft__',date:'2026-12-02T10:00:00Z'},{id:'newer',date:'2026-12-03T10:00:00Z'}]);await tick();
  assert.equal(h.savedStatus,'ready');assert.deepEqual(Array.from(h.saved,item=>item.id),['newer','__draft__','older']);
  h.library=async()=>{throw new Error('Storage unavailable');};await h.refreshSavedProjects();
  assert.equal(h.savedStatus,'error');assert.match(h.savedError,/Storage unavailable/);
  assert.equal(h.saved.length,3,'a failed read must not claim there are no saved projects');
  h.library=async()=>[];await h.refreshSavedProjects();
  assert.equal(h.savedStatus,'ready');assert.equal(h.savedError,'');assert.equal(h.saved.length,0);
  cleanup();
});

test('Back returns through the import and project list without changing work or accepting late list data',async()=>{
  const h=harness(),loading=deferred(),original=h.p,existing=[{id:'already-shown'}];
  h.Result(state.bindRunResult(calculated(h.p),h.p));h.Selected(state.selectedFromResult(h.result));
  const originalResult=h.result,originalSelection=h.selected;h.Saved(existing);
  h.library=async action=>{assert.equal(action,'list','Back must not save or replace the draft');return loading.promise;};
  h.navigate('My projects');const cleanup=h.savedProjectsForRender()();
  h.openProjectFile();assert.equal(h.tab,'Open project');
  h.backFromProjects();assert.equal(h.tab,'My projects');
  h.backFromProjects();assert.equal(h.tab,'Supply');
  loading.resolve([{id:'late-response'}]);await tick();
  assert.equal(h.saved,existing,'a cancelled list request must not replace the visible list later');
  assert.equal(h.p,original);assert.equal(h.result,originalResult);assert.equal(h.selected,originalSelection);
  assert.equal(h.projectActive,true);assert.equal(h.projectReturnTrail.current.length,0);
  cleanup();
});

test('opening a saved project preserves edits made while the preceding project is being archived',async()=>{
  const h=harness(),save=deferred(),raw=state.makeSnapshot(project('Other saved project'));
  h.library=async action=>action==='get'?raw:save.promise;
  const opening=h.openSavedProject({id:'other'});await tick();
  const edited=structuredClone(h.p);edited.components.pv.fixed=37;h.change(edited);
  save.resolve();await opening;
  assert.equal(h.p.settings.name,'Page state');assert.equal(h.p.components.pv.fixed,37);
  assert.match(h.err,/changed.*preserved/i);
});

test('a missing saved project leaves the welcome inactive and reports a recoverable error',async()=>{
  const h=harness(freshProject(seed)),calls=[],original=h.p;h.ProjectActive(false);h.Tab('My projects');
  h.library=async(action,value)=>{calls.push({action,value});return undefined;};
  await h.openSavedProject({id:'removed'});
  assert.equal(h.p,original);assert.equal(h.projectActive,false);assert.equal(h.tab,'My projects');
  assert.match(h.err,/no longer available.*Refresh/i);assert.equal(calls.length,1);assert.equal(calls[0].action,'get');
});

test('leaving the chooser cancels a late reference open even when the project inputs did not change',async()=>{
  const h=harness(),save=deferred(),original=h.p;h.Tab('My projects');h.library=()=>save.promise;
  const opening=h.startAnalysis(h.p);await tick();const revision=h.revision.current;
  h.navigate('Supply');save.resolve();
  await assert.rejects(opening,/cancelled.*preserved/i);
  assert.equal(h.revision.current,revision);assert.equal(h.p,original);assert.equal(h.tab,'Supply');
  assert.equal(h.p.analysis_workspace,undefined,'the cancelled operation must not create a workspace later');
});

test('returning home waits for queued work and saves the latest draft before leaving the project',async()=>{
  const h=harness(),queued=deferred(),save=deferred(),writes=[];
  h.Result(state.bindRunResult(calculated(h.p),h.p));h.Selected(state.selectedFromResult(h.result));
  h.autosaveForRender(h.p,h.result,h.selected)();
  const edited=structuredClone(h.p);edited.components.pv.fixed=37;h.change(edited);
  h.Selected({...h.selected,Base:{...h.selected.Base,pv:41}});
  h.draftQueue.current=queued.promise;
  h.library=async(action,value)=>{assert.equal(action,'save');writes.push(structuredClone(value));await save.promise;};
  const closing=h.closeProject();await tick();
  assert.equal(writes.length,0,'Home must wait for an earlier draft transaction');
  assert.equal(h.projectActive,true);assert.equal(h.tab,'Supply');
  queued.resolve();await tick();
  assert.equal(writes.length,1);assert.equal(writes[0].id,'__draft__','Home updates the working draft without creating a named version');
  assert.equal(writes[0].project.components.pv.fixed,37);assert.equal(writes[0].selected.Base.pv,41);assert.ok(writes[0].result);
  assert.equal(h.projectActive,true,'the project stays open until persistence succeeds');
  save.resolve();await closing;
  assert.equal(h.projectActive,false);assert.equal(h.tab,'Overview');assert.equal(h.pendingSave.current,false);
  assert.equal(h.p.settings.name,'');assert.equal(h.p.profiles.length,0);assert.equal(h.result,undefined);
  assert.equal(Object.keys(h.selected).length,0);assert.equal(h.dirty,false);
  h.autosaveForRender(h.p,h.result,h.selected)();await h.flushTimers();await h.draftQueue.current;
  assert.equal(writes.length,1,'an obsolete autosave timer must not overwrite the flushed draft after Home');
});

test('a failed Home save keeps the project and unsaved changes open',async()=>{
  const h=harness(),edited=structuredClone(h.p);edited.components.pv.fixed=37;h.change(edited);
  const original=h.p;h.library=async()=>{throw new Error('Storage quota exceeded');};
  await h.closeProject();
  assert.equal(h.projectActive,true);assert.equal(h.p,original);assert.equal(h.tab,'Supply');
  assert.equal(h.pendingSave.current,true);assert.match(h.err,/Storage quota exceeded/);
});

test('page run binds the captured request and preserves edits made while engine is running',async()=>{
  const h=harness(),requested=structuredClone(h.p),worker=deferred();h.engine=()=>worker.promise;
  const running=h.run();const edited=structuredClone(h.p);edited.components.pv.fixed=21;h.change(edited);
  worker.resolve(calculated(requested));await running;
  assert.equal(h.p.components.pv.fixed,21);assert.equal(h.dirty,true);
  assert.equal(state.resultFreshness(h.p,h.result,h.selected).reason,'inputs-changed');
  assert.match(h.notice,/previous inputs/);
});

test('adopting a solution cannot overwrite edits made while the previous study is being saved',async()=>{
  const h=harness(),save=deferred();h.Result(state.bindRunResult(calculated(h.p),h.p));h.Selected(state.selectedFromResult(h.result));
  h.library=()=>save.promise;const operation=h.adoptSolution('Base');await tick();
  const edited=structuredClone(h.p);edited.components.pv.fixed=21;h.change(edited);
  save.resolve([]);await operation;
  assert.equal(h.p.components.pv.fixed,21,'late persistence must not replace the edited project');
  assert.match(h.err,/changed|preserved|again/i);
});

test('adopting a fresh selected solution authorizes its verification run and persists fixed sizes',async()=>{
  const h=harness();h.Result(state.bindRunResult(calculated(h.p),h.p));h.Selected(state.selectedFromResult(h.result));
  let request;
  h.engine=async(type,args)=>{request=args.project;assert.equal(args.project.settings.inputs_reviewed,true);return calculated(args.project);};
  await h.adoptSolution('Base');
  assert.equal(h.err,'');assert.equal(request.settings.study,'Simulate');
  assert.equal(h.p.components.pv.fixed,10);assert.equal(h.confirmed,true);
  assert.equal(state.resultFreshness(h.p,h.result,h.selected).fresh,true);
});

test('an empty selected capacity stays editable and does not launch an invalid calculation',async()=>{
  const h=harness();h.Result(state.bindRunResult(calculated(h.p),h.p));h.Selected(state.selectedFromResult(h.result));
  let calls=0;h.engine=async(type,args)=>{calls++;return calculated(args.project,args.overrides.Base);};
  h.resize('Base','pv',null);await h.flushTimers();
  assert.equal(calls,0);assert.equal(h.selected.Base.pv,null);assert.equal(h.pendingSize,false);
  assert.equal(state.resultFreshness(h.p,h.result,h.selected).reason,'sizes-changed');
  h.resize('Base','pv',125);await h.flushTimers();
  assert.equal(calls,1);assert.equal(h.selected.Base.pv,125);
});

test('creating a scenario workspace preserves edits made during reference persistence',async()=>{
  const h=harness(),save=deferred();h.library=()=>save.promise;
  const operation=h.startAnalysis(h.p);await tick();const edited=structuredClone(h.p);edited.components.pv.fixed=21;h.change(edited);
  save.resolve([]);await operation.catch(error=>h.Err(String(error)));
  assert.equal(h.p.components.pv.fixed,21);assert.equal(h.p.analysis_workspace,undefined);
  assert.match(h.err,/changed|preserved|again/i);
});

test('starting analysis from a fresh result retains inactive imported scenario presets',async()=>{
  const p=project();p.scenarios.push({name:'Prepared case',enabled:false,budget_mode:'None',changes:[{target:'settings.buy_price',value:.3}]});
  const h=harness(p);h.Result(state.bindRunResult(calculated(h.p),h.p));h.Selected(state.selectedFromResult(h.result));
  await h.startAnalysis(h.p);
  assert.equal(workspace.isAnalysis(h.p),true);assert.equal(h.p.scenarios.length,2);
  assert.equal(h.p.scenarios[1].name,'Prepared case');assert.equal(h.p.scenarios[1].enabled,false);
  assert.equal(h.p.scenarios[1].changes[0].value,.3);
});

test('returning to the reference preserves scenario edits made during save',async()=>{
  const h=harness(workspace.beginAnalysis(project())),save=deferred();h.library=()=>save.promise;
  const operation=h.returnToReference();await tick();const edited=structuredClone(h.p);edited.components.pv.fixed=21;h.change(edited);
  save.resolve([]);await operation;
  assert.equal(h.p.components.pv.fixed,21);assert.equal(workspace.isAnalysis(h.p),true);
  assert.match(h.err,/changed|preserved|again/i);
});

test('opening a saved study invalidates a previous pending size recalculation',async()=>{
  const h=harness();h.Result(state.bindRunResult(calculated(h.p),h.p));h.Selected(state.selectedFromResult(h.result));
  h.resize('Base','pv',12);
  const other=project('Another study');other.components.pv.fixed=30;
  const otherResult=state.bindRunResult(calculated(other,{pv:30,battery:20,power:10,diesel:0,grid:100}),other);
  h.openSnapshot(state.makeSnapshot(other,otherResult));await h.flushTimers();
  assert.equal(h.p.settings.name,'Another study');assert.equal(h.result.project.settings.name,'Another study');
  assert.equal(h.selected.Base.pv,30);assert.equal(state.resultFreshness(h.p,h.result,h.selected).fresh,true);
});

test('cancelling a rate request prevents the late response from changing the project',async()=>{
  const p=project();p.settings={...p.settings,base_currency:'EUR',display_currency:'USD',fx_rate:1.1,fx_date:'2026-11-23',fx_source:'Manual rate'};
  const h=harness(p),http=deferred();h.fetch=()=>http.promise;
  const operation=h.fx();await tick();h.cancel();
  http.resolve({ok:true,json:async()=>({rate:1.2,date:'2026-11-24',base:'EUR',target:'USD',source:'ECB'})});await operation;
  assert.equal(h.p.settings.fx_rate,1.1,'cancelled external data must not apply later');
});

test('scenario workspace and immutable reference survive a snapshot round trip',()=>{
  const base=project(),analysis=workspace.beginAnalysis(base);analysis.components.pv.fixed=44;
  const h=harness();h.openSnapshot(state.makeSnapshot(analysis));
  assert.equal(workspace.isAnalysis(h.p),true);assert.equal(h.p.components.pv.fixed,44);
  assert.equal(h.p.analysis_workspace.reference_project.components.pv.fixed,10);
  assert.equal(h.p.analysis_workspace.reference_project.analysis_workspace,undefined);
  h.p.components.pv.fixed=55;assert.equal(base.components.pv.fixed,10);
});

test('starting a new project saves the previous study before clearing its working state',async()=>{
  const h=harness(),saved=[];h.Result(state.bindRunResult(calculated(h.p),h.p));h.Selected(state.selectedFromResult(h.result));
  h.fetch=async()=>({ok:true,json:async()=>seed});h.library=async(action,value)=>saved.push(value);
  await h.newProject();
  assert.equal(saved.length,1);assert.equal(saved[0].project.settings.name,'Page state');assert.ok(saved[0].result);
  assert.equal(h.p.settings.name,'');assert.equal(h.p.profiles.length,0);assert.equal(h.result,undefined);assert.equal(h.validated,false);assert.equal(h.pendingSize,false);
  assert.match(h.notice,/previous work.*available/i);
});

test('new project does not discard an edit made while the preceding study is being saved',async()=>{
  const h=harness(),save=deferred();h.fetch=async()=>({ok:true,json:async()=>seed});h.library=()=>save.promise;
  const operation=h.newProject();await tick();const edited=structuredClone(h.p);edited.components.pv.fixed=21;h.change(edited);save.resolve();await operation;
  assert.equal(h.p.components.pv.fixed,21);assert.match(h.err,/changed.*preserved/);
});

test('the actual Optimize each case click changes the active workspace after calculated sensitivities',()=>{
  const base=project('Grid reference');base.configuration.components={pv:false,battery:false,diesel:false};
  let p=workspace.beginAnalysis(base);p.scenarios.push(...[.15,.25,.4].map(price=>({...structuredClone(p.scenarios[0]),name:'Price '+price,changes:[{target:'settings.buy_price',value:price}]})));p.settings.inputs_reviewed=true;
  // Optional local replay of an exported project; no private dataset is stored
  // in the test suite or required for its ordinary synthetic regression.
  if(process.env.ENGREEN_PROJECT_REPLAY_JSON)p=JSON.parse(fs.readFileSync(process.env.ENGREEN_PROJECT_REPLAY_JSON,'utf8'));
  const h=harness(p);h.Result(state.bindRunResult(calculated(p,{pv:0,battery:0,power:0,diesel:0,grid:p.components.grid.fixed}),p));h.Selected(state.selectedFromResult(h.result));
  let button;
  function find(node){if(ts.isJsxElement(node)&&node.openingElement.tagName.getText(ast)==='button'&&node.getText(ast).includes('<b>Optimize each case</b>'))button=node;ts.forEachChild(node,find);}
  find(home);assert.ok(button,'the real workspace action exists');
  const click=button.openingElement.attributes.properties.find(attribute=>ts.isJsxAttribute(attribute)&&attribute.name.getText(ast)==='onClick').initializer.expression;
  vm.runInContext(ts.transpileModule('globalThis.clickOptimize='+click.getText(ast),{compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText,h);
  const reference=structuredClone(h.p.analysis_workspace.reference_project),caseCount=h.p.scenarios.length;h.clickOptimize();
  assert.equal(h.p.settings.study,'Optimize');assert.equal(h.p.settings.inputs_reviewed,false);
  assert.equal(h.latestProject.current.settings.study,'Optimize');assert.equal(h.dirty,true);
  assert.equal(h.p.scenarios.length,caseCount);assert.deepEqual(h.p.analysis_workspace.reference_project,reference);
});

test('autosave serializes draft writes and never falls back to old inputs after a newer edit',async()=>{
  const h=harness(),firstSave=deferred(),writes=[];
  h.Result(state.bindRunResult(calculated(h.p),h.p));h.Selected(state.selectedFromResult(h.result));
  h.library=async(action,value)=>{writes.push(structuredClone(value));if(writes.length===1)await firstSave.promise;};
  const cleanup=h.autosaveForRender(h.p,h.result,h.selected)();await h.flushTimers();
  assert.equal(writes.length,1);
  const edited=structuredClone(h.p);edited.components.pv.fixed=21;h.change(edited);cleanup();
  h.autosaveForRender(h.p,h.result,h.selected)();await h.flushTimers();
  assert.equal(writes.length,1,'a second draft write must wait for the first transaction');
  firstSave.reject(new Error('QuotaExceededError'));await h.draftQueue.current;
  assert.equal(writes.length,2,'the obsolete full-run save must not enqueue its old input-only fallback');
  assert.equal(writes.at(-1).project.components.pv.fixed,21);assert.equal(h.pendingSave.current,false);assert.match(h.saveState,/^Saved /);
});

test('a result or size-only change keeps the draft pending until that newer state is saved',async()=>{
  const h=harness(),firstSave=deferred(),secondSave=deferred(),writes=[];
  h.Result(state.bindRunResult(calculated(h.p),h.p));h.Selected(state.selectedFromResult(h.result));
  h.library=async(action,value)=>{writes.push(structuredClone(value));await (writes.length===1?firstSave.promise:secondSave.promise);};
  const revision=h.revision.current;
  const cleanup=h.autosaveForRender(h.p,h.result,h.selected)();await h.flushTimers();
  h.Selected({...h.selected,Base:{...h.selected.Base,pv:22}});cleanup();h.autosaveForRender(h.p,h.result,h.selected)();await h.flushTimers();
  firstSave.resolve();await tick();
  assert.equal(h.revision.current,revision,'selection editing does not change the project revision');
  assert.equal(h.pendingSave.current,true);assert.equal(h.saveState,'Saving draft…');
  secondSave.resolve();await h.draftQueue.current;
  assert.equal(writes.at(-1).selected.Base.pv,22);assert.equal(h.pendingSave.current,false);
});

test('quota fallback saves the latest inputs and states that large results were not persisted',async()=>{
  const h=harness(),writes=[];h.Result(state.bindRunResult(calculated(h.p),h.p));h.Selected(state.selectedFromResult(h.result));
  h.library=async(action,value)=>{writes.push(structuredClone(value));if(writes.length===1)throw new Error('QuotaExceededError');};
  h.autosaveForRender(h.p,h.result,h.selected)();await h.flushTimers();await h.draftQueue.current;
  assert.equal(writes.length,2);assert.ok(writes[0].result);assert.equal(writes[1].result,undefined);
  assert.equal(writes[1].project.components.pv.fixed,10);assert.equal(h.pendingSave.current,false);
  assert.match(h.saveState,/Inputs saved.*download the run/);
});


test('choosing a Pareto point applies all capacities atomically and preserves the alternatives',async()=>{
  const h=harness(),run=calculated(h.p);
  const first={id:'p0',sizes:{pv:10,battery:20,power:10,diesel:0,grid:100}};
  const second={id:'p1',sizes:{pv:14,battery:30,power:15,diesel:0,grid:100}};
  run.results[0].search={method:'Complete search',evaluations:2,pareto:{points:[first,second],representative_id:'p0',exact:true}};
  h.Result(state.bindRunResult(run,h.p));h.Selected(state.selectedFromResult(h.result));
  const requests=[];
  h.engine=async(type,args)=>{requests.push(args);return calculated(args.project,args.overrides.Base);};
  h.choosePareto(second);
  assert.equal(h.pendingSize,true);assert.equal(h.tab,'Dashboard');
  await h.flushTimers();
  assert.equal(requests.length,1);
  assert.deepEqual(JSON.parse(JSON.stringify(requests[0].overrides.Base)),second.sizes);
  assert.deepEqual(JSON.parse(JSON.stringify(h.result.results[0].result.sizes)),second.sizes);
  assert.equal(h.result.results[0].search.pareto.points.length,2);
  assert.equal(h.result.results[0].search.pareto.selected_id,'p1');
  assert.equal(state.resultFreshness(h.p,h.result,h.selected).fresh,true);
  h.resize('Base','pv',15);await h.flushTimers();
  assert.equal(h.result.results[0].search.pareto.selected_id,null);
  assert.equal(h.result.results[0].search.pareto.points.length,2,'manual edits keep the comparison archive without claiming a frontier selection');
});

test('a page update settles pending worker operations instead of leaving busy buttons indefinitely',async()=>{
  const h=harness(),operation=deferred();let terminated=0;
  h.fetch=async url=>({ok:true,json:async()=>url==='/defaults.json'?seed:{sections:[]}});
  h.worker.current={terminate(){terminated++;}};
  h.tasks.current={1:{resolve:operation.resolve,reject:operation.reject}};
  const rejected=assert.rejects(operation.promise,/page was updated/);
  const cleanup=h.bootstrapForRender()();await tick();cleanup();await rejected;
  assert.equal(terminated,1);assert.equal(h.worker.current,null);assert.equal(Object.keys(h.tasks.current).length,0);
  assert.equal(h.projectActive,true);assert.equal(h.p.settings.name,'Page state');
});


test('choosing the initial calculation currency also establishes truthful same-currency reporting',()=>{
  const h=harness(),before=h.p;
  h.setting('base_currency','eur');
  assert.equal(h.p.settings.base_currency,'EUR');assert.equal(h.p.settings.display_currency,'EUR');assert.equal(h.p.settings.fx_rate,1);
  assert.equal(before.settings.base_currency,'');assert.equal(before.settings.display_currency,'');
  assert.equal(h.p.profiles,before.profiles,'editing a scalar does not copy the full calendar');
  h.setting('display_currency','GBP');h.setting('base_currency','USD');
  assert.equal(h.p.settings.display_currency,'GBP','an explicit reporting choice is retained');
});

test('deleting and undoing saved copies refreshes the list without touching the open project',async()=>{
  const h=harness(),current=h.p;
  const one={id:'one',date:'2026-12-01',project:{settings:{name:'Demo'}}};
  const another={...one,id:'two'};
  h.Tab('My projects');
  let records=[one,another];h.Saved([...records]);
  h.library=async(action,data)=>{
    assert.notEqual(action,'list');
    assert.equal(data.projectActive,true);
    if(action==='delete'){assert.equal(data.items[0],one);records=[another];return [one];}
    if(action==='restore'){records.push(...data.items);return [];}
    assert.fail(action);
  };
  const undo=await h.manageSavedProjects('delete',[one]);
  assert.deepEqual(h.saved,[another]);
  await h.manageSavedProjects('restore',undo);
  assert.equal(h.saved.length,2);assert.equal(h.p,current);assert.equal(h.busy,false);
  h.library=async()=>{throw new Error('Selection changed');};
  await assert.rejects(h.manageSavedProjects('delete',[another]),/Selection changed/);
  assert.equal(h.saved.length,2);assert.equal(h.busy,false);
});

test('scenario session captures the original version once and serializes it before the working draft',async()=>{
  const p=workspace.beginAnalysis(project('Village'));
  p.scenarios.push({...structuredClone(p.scenarios[0]),name:'Solar'});
  const h=harness(p),writes=[],saving=deferred();
  h.Result(state.bindRunResult(calculated(h.p),h.p));h.Selected(state.selectedFromResult(h.result));
  h.library=async(action,value)=>{assert.equal(action,'save');writes.push(value);if(writes.length===1)await saving.promise;};
  const rename=name=>h.change({...h.p,scenarios:[h.p.scenarios[0],{...h.p.scenarios[1],name}]});
  rename('S');rename('Su');rename('Sun');
  h.autosaveForRender(h.p,h.result,h.selected)();await h.flushTimers();
  assert.equal(writes.length,1);assert.match(writes[0].label,/Before editing Solar/);
  assert.notEqual(writes[0].id,'__draft__');
  assert.equal(writes[0].project.scenarios[1].name,'Solar');
  assert.equal(state.restoreSnapshot(writes[0]).project.scenarios[1].name,'Solar');
  assert.ok(writes[0].result);
  saving.resolve();await h.draftQueue.current;
  assert.equal(writes.length,2);assert.equal(writes[1].id,'__draft__');assert.equal(writes[1].project.scenarios[1].name,'Sun');
  await h.saveSnapshot();rename('Wind');await h.draftQueue.current;
  assert.equal(writes.length,4);assert.match(writes[3].label,/Before editing Sun/);
  assert.equal(writes[3].project.scenarios[1].name,'Sun');assert.equal(writes[3].result,undefined);
});

test('scenario edits, additions, removal and mode switches each preserve the pre-change inputs',async()=>{
  const h=harness(workspace.beginAnalysis(project('Farm'))),writes=[];
  h.library=async(_,value)=>writes.push(value);
  h.change(structuredClone(h.p));
  h.change({...h.p,scenarios:[...h.p.scenarios,{...structuredClone(h.p.scenarios[0]),name:'Grid'}]});
  h.change({...h.p,scenarios:[h.p.scenarios[0],{...h.p.scenarios[1],enabled:false}]});
  h.change({...h.p,scenarios:[h.p.scenarios[0]]});
  h.change(workspace.setAnalysisMode(h.p,h.p.settings.study==='Optimize'?'Simulate':'Optimize'));
  await h.draftQueue.current;
  assert.equal(writes.length,4);assert.equal(new Set(writes.map(x=>x.id)).size,4);
  assert.equal(writes[0].project.scenarios.length,1);
  assert.equal(writes[1].project.scenarios[1].enabled,true);
  assert.equal(writes[2].project.scenarios[1].enabled,false);
  assert.notEqual(writes[3].project.settings.study,h.p.settings.study);
});

test('automatic scenario version falls back to inputs or offers a recoverable copy when storage fails',async()=>{
  for(const full of [true,false]){
    const h=harness(workspace.beginAnalysis(project('Reserve'))),writes=[];
    h.Result(state.bindRunResult(calculated(h.p),h.p));h.Selected(state.selectedFromResult(h.result));
    h.library=async(_,value)=>{writes.push(value);if(full||value.result)throw new Error('Storage full');};
    h.change({...h.p,scenarios:[...h.p.scenarios,{...structuredClone(h.p.scenarios[0]),name:'BESS'}]});
    await h.draftQueue.current;
    assert.equal(writes.length,2);
    assert.ok(writes[0].result);assert.equal(writes[1].result,undefined);
    assert.equal(writes[0].id,writes[1].id);
    assert.equal(h.unsavedVersions.length,full?1:0);
    const previous=state.restoreSnapshot(full?h.unsavedVersions[0]:writes[1]);
    assert.equal(previous.project.scenarios.length,1);assert.equal(h.p.scenarios.length,2);
  }
});

test('actual Download run JSON button rejects stale, pending and unverified runs, while project inputs remain downloadable',()=>{
  const h=harness(project('Solar park')),files=[];
  h.Result(state.bindRunResult(calculated(h.p),h.p));h.Selected(state.selectedFromResult(h.result));
  Object.assign(h,{exportName,runScope,download:(name,text)=>files.push({name,data:JSON.parse(text)})});
  function control(label,attribute){
    let button;
    function find(node){
      if(ts.isJsxElement(node)&&node.openingElement.tagName.getText(ast)==='button'&&
        node.children.some(child=>ts.isJsxText(child)&&child.text.trim()===label))button=node;
      ts.forEachChild(node,find);
    }
    find(home);assert.ok(button);
    const expression=button.openingElement.attributes.properties.find(prop=>ts.isJsxAttribute(prop)&&prop.name.getText(ast)===attribute).initializer.expression;
    return vm.runInContext('('+expression.getText(ast)+')',h);
  }
  h.freshness=state.resultFreshness(h.p,h.result,h.selected);
  assert.equal(control('Download run JSON','disabled'),false);
  control('Download run JSON','onClick')();
  assert.match(files[0].name,/^Engreen_Solar_park_Base_Run_\d{8}_\d{6}\.json$/);
  for(const key of ['busy','pendingSize','dirty']){
    h[key]=true;
    assert.equal(control('Download run JSON','disabled'),true);
    h[key]=false;
  }
  h.p={...h.p,settings:{...h.p.settings,name:'Updated study'},components:{...h.p.components,pv:{...h.p.components.pv,fixed:75}}};
  h.freshness=state.resultFreshness(h.p,h.result,h.selected);
  assert.equal(h.freshness.fresh,false);
  assert.equal(control('Download run JSON','disabled'),true);
  control('Download project','onClick')();
  assert.match(files[1].name,/^Engreen_Updated_study_Project_\d{8}_\d{6}\.json$/);
  assert.equal(files[1].data.result,undefined);
  assert.equal(files[1].data.project.components.pv.fixed,75);
});

test('editing KPIs preserves current results, validation and the run snapshot across both JSON formats',async()=>{
  const h=harness();
  const original=state.bindRunResult(calculated(h.p),h.p);
  h.Result(original);
  h.Selected(state.selectedFromResult(original));
  const signature=state.projectSignature(h.p);
  h.editKpis(['capex','ebitda']);
  assert.deepEqual(h.p.financial_kpis,['capex','ebitda']);
  assert.equal(h.p.settings.inputs_reviewed,true);
  assert.equal(h.validated,true);
  assert.equal(state.projectSignature(h.p),signature);
  assert.equal(state.resultFreshness(h.p,h.result,h.selected).fresh,true);
  assert.equal(prepareInputs(h.p).financial_kpis,undefined);
  assert.equal(original.project.financial_kpis,undefined);
  for(const envelope of [state.makeSnapshot(h.p,h.result,h.selected),state.runForDownload(h.result,h.p)]){
    const r=state.restoreSnapshot(JSON.parse(JSON.stringify(envelope)));
    assert.deepEqual(r.project.financial_kpis,['capex','ebitda']);
    assert.equal(r.dirty,false);
  }
  h.editKpis([]);
  assert.deepEqual(state.runForDownload(h.result,h.p).project.financial_kpis,[]);
  h.busy=true;
  h.editKpis(['opex']);
  assert.deepEqual(h.p.financial_kpis,[]);
});
