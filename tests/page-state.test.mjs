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
    saveName:'',saving:{current:false},saveDialog:{current:{open:false,showModal(){this.open=true;},close(){this.open=false;}}},
    p,currentUI:{tab:'Supply',inputPage:2},pages:()=>[],spec:{},result:undefined,selected:{},scenario:0,validated:true,busy:false,pendingSize:false,dirty:false,ready:true,
    tab:'Supply',projectActive:true,importPurpose:'project',saved:[],savedStatus:'idle',savedError:'',
    boqWorkbookEnabled,boqOpen:false,setBoqOpen:value=>{context.boqOpen=value;},
    revision:{current:0},latestProject:{current:p},latestResult:{current:undefined},pendingSave:{current:false},resizeGeneration:{current:0},timer:{current:null},
    worker:{current:null},tasks:{current:{}},requestGeneration:{current:0},
    savedRequest:{current:0},projectReturnTrail:{current:[]},projectTemplate:{current:seed},
    performance,recordRunTiming,allIssues:()=>[],formSections:{},
    setTimeout(fn){const id=++timerSeq;timers.set(id,fn);return id;},clearTimeout(id){timers.delete(id);},
    writes:[],library:async(action,value)=>{if(action==='save')context.writes.push(structuredClone(value));return [];},
    engine:async(type,args)=>calculated(args.project),fetch:async()=>{throw new Error('Unexpected fetch');},
    document:{querySelector:()=>null,getElementById:()=>null},window:{scrollTo(){},confirm:()=>true},
    money:value=>String(value),showIssues(){},keys:['pv','battery','power','diesel','grid']
  };
  const setters={SaveName:'saveName',P:'p',Result:'result',Selected:'selected',Dirty:'dirty',PendingSize:'pendingSize',Confirmed:'confirmed',Validated:'validated',Busy:'busy',Err:'err',Notice:'notice',Tab:'tab',Scenario:'scenario',Offset:'offset',Problems:'problems',Logs:'logs',CalculationState:'calculationProgress',Saved:'saved',SensitivityTarget:'sensitivityTarget',SaveState:'saveState',InputPage:'inputPage',YearGroup:'yearGroup',ProfileEditorOpen:'profileEditorOpen',TablePage:'tablePage',WindowSize:'windowSize',ChartTitle:'chartTitle',Series:'series',NewProfile:'newProfile',TemplateDate:'templateDate',TemplateCount:'templateCount',PasteText:'pasteText',ProjectActive:'projectActive',ImportPurpose:'importPurpose',SavedStatus:'savedStatus',SavedError:'savedError',Spec:'spec',Ready:'ready'};
  for(const [setter,key] of Object.entries(setters))context[setter]=value=>{context[key]=typeof value==='function'?value(context[key]):value;if(key==='p')context.latestProject.current=context.p;if(key==='result')context.latestResult.current=context.result;};
  vm.createContext(context);
  for(const name of ['task','restoreViewState','change','setting','run','cancel','resize','recalculateSelectedSizes','choosePareto','inspectScenario','fx','pvgis','navigate','openBoq','editBoq','editKpis','backFromProjects','openSavedProjects','openProjectFile','refreshSavedProjects','manageSavedProjects','markUnsaved','mayDiscard','confirmSave','openSavedProject','applyImportedProject','closeProject','saveSnapshot','importJSON','openSnapshot','newProject','startAnalysis','returnToReference','adoptSolution']){
    const declaration=handlers.find(node=>node.name?.text===name);
    assert.ok(declaration,`Page handler ${name} exists`);
    const code=ts.transpileModule(declaration.getText(ast),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext}}).outputText;
    vm.runInContext(code,context,{filename:`page-handler-${name}.js`});
  }
  for(const [name,effect] of [['bootstrapForRender',bootstrap],['savedProjectsForRender',savedProjectsEffect]]){
    assert.ok(effect,`${name} effect exists`);
    vm.runInContext(ts.transpileModule(`function ${name}(){return (${effect.arguments[0].getText(ast)});}`,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext}}).outputText,context);
  }
  return Object.assign(context,{timers,async flushTimers(){const jobs=[...timers.values()];timers.clear();for(const job of jobs)await job();await tick();}});
}

test('only explicit Save as confirmation can write to the project library',()=>{
  const writers=[];
  function visit(node){
    if(ts.isCallExpression(node)&&node.expression.getText(ast)==='library'&&node.arguments[0]?.text==='save'){
      const handler=ts.findAncestor(node,ts.isFunctionDeclaration);
      writers.push(handler?.name?.text);
    }
    ts.forEachChild(node,visit);
  }
  visit(home);
  assert.deepEqual(writers,['confirmSave'],'no effects, checkpoints or project transitions may create copies');
});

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
  await h.flushTimers();
  assert.equal(h.pendingSave.current,true);assert.equal(h.writes.length,0);
  h.saveSnapshot();await h.confirmSave();
  assert.equal(h.writes.length,1);assert.equal(h.writes[0].project.boq_document.lines[21].rate,173.5);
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
  await h.flushTimers();h.saveSnapshot();
  assert.equal(h.saveDialog.current.open,false);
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

for(const entry of ['new project','saved project','JSON import'])test(`inactive ${entry} leaves any legacy draft untouched`,async()=>{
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
  assert.equal(writes.length,0);
  assert.deepEqual(dormant,originalDraft,'opening must not mutate the source snapshot');
  assert.equal(h.p.settings.name,entry==='new project'?'':'Chosen project');
  assert.equal(h.tab,entry==='new project'?'Project guide':'Overview','only new projects start with the guide');
  if(entry!=='new project'){
    assert.equal(h.result.project.settings.name,'Chosen project');assert.equal(h.selected.Base.pv,10);
    assert.equal(h.scenario,0);assert.equal(h.inputPage,0,'restored UI indices are clamped to available data');
  }
  await h.flushTimers();assert.equal(writes.length,0);
  assert.equal(h.pendingSave.current,entry!=='saved project');
});

test('opening the latest draft explicitly retains its inputs and results without a duplicate archive',async()=>{
  const p=project('Latest draft'),run=state.bindRunResult(calculated(p),p),h=harness(freshProject(seed)),writes=[];
  const raw={...state.makeSnapshot(p,run,state.selectedFromResult(run),{tab:'Supply'}),id:'__draft__'};
  h.ProjectActive(false);h.Tab('My projects');
  h.library=async(action,value)=>action==='get'?raw:writes.push(value);
  await h.openSavedProject({id:'__draft__'});
  assert.equal(h.err,'');assert.equal(h.p.settings.name,'Latest draft');assert.equal(h.tab,'Overview');
  assert.equal(h.projectActive,true);assert.equal(h.selected.Base.battery,20);assert.ok(h.result);
  assert.equal(writes.length,0);assert.equal(h.pendingSave.current,false);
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

test('a late saved project read cannot overwrite current edits',async()=>{
  const h=harness(),read=deferred(),raw=state.makeSnapshot(project('Other saved project'));
  h.library=async action=>{assert.equal(action,'get');return read.promise;};
  const opening=h.openSavedProject({id:'other'});await tick();
  const edited=structuredClone(h.p);edited.components.pv.fixed=37;h.change(edited);
  read.resolve(raw);await opening;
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
  const h=harness(),read=deferred(),original=h.p;h.Tab('My projects');h.ImportPurpose('reference');
  h.library=async action=>{assert.equal(action,'get');return read.promise;};
  const opening=h.openSavedProject({id:'reference'});await tick();const revision=h.revision.current;
  h.navigate('Supply');read.resolve(state.makeSnapshot(project('Reference')));await opening;
  assert.match(h.err,/cancelled.*preserved/i);
  assert.equal(h.revision.current,revision);assert.equal(h.p,original);assert.equal(h.tab,'Supply');
  assert.equal(h.p.analysis_workspace,undefined,'the cancelled operation must not create a workspace later');
});

test('Home respects cancellation, then discards edits without creating a draft',async()=>{
  const h=harness();
  h.Result(state.bindRunResult(calculated(h.p),h.p));h.Selected(state.selectedFromResult(h.result));
  const edited=structuredClone(h.p);edited.components.pv.fixed=37;h.change(edited);
  let prompts=0;h.window.confirm=()=>++prompts>1;
  await h.closeProject();
  assert.equal(h.projectActive,true);assert.equal(h.tab,'Supply');
  assert.equal(h.p.components.pv.fixed,37);assert.equal(h.pendingSave.current,true);
  assert.equal(h.writes.length,0);
  await h.closeProject();assert.equal(prompts,2);
  assert.equal(h.projectActive,false);assert.equal(h.tab,'Overview');assert.equal(h.pendingSave.current,false);
  assert.equal(h.p.settings.name,'');assert.equal(h.p.profiles.length,0);assert.equal(h.result,undefined);
  assert.equal(Object.keys(h.selected).length,0);assert.equal(h.dirty,false);
  await h.flushTimers();assert.equal(h.writes.length,0);
});

test('a clean project can close without prompting or writing',async()=>{
  const h=harness();let prompts=0;h.window.confirm=()=>{prompts++;return false;};
  await h.closeProject();assert.equal(h.projectActive,false);
  assert.equal(prompts,0);assert.equal(h.writes.length,0);
});

test('page run binds the captured request and preserves edits made while engine is running',async()=>{
  const h=harness(),requested=structuredClone(h.p),worker=deferred();h.engine=()=>worker.promise;
  const running=h.run();const edited=structuredClone(h.p);edited.components.pv.fixed=21;h.change(edited);
  worker.resolve(calculated(requested));await running;
  assert.equal(h.p.components.pv.fixed,21);assert.equal(h.dirty,true);
  assert.equal(state.resultFreshness(h.p,h.result,h.selected).reason,'inputs-changed');
  assert.match(h.notice,/previous inputs/);
});

test('adopting a solution cannot overwrite edits made during verification',async()=>{
  const h=harness(),worker=deferred();h.Result(state.bindRunResult(calculated(h.p),h.p));h.Selected(state.selectedFromResult(h.result));
  h.engine=()=>worker.promise;const operation=h.adoptSolution('Base');await tick();
  const edited=structuredClone(h.p);edited.components.pv.fixed=21;h.change(edited);
  worker.resolve(calculated(edited));await operation;
  assert.equal(h.p.components.pv.fixed,21);assert.equal(h.writes.length,0);
  assert.match(h.err,/changed|preserved|again/i);
});

test('adopting a fresh selected solution verifies the fixed sizes without saving a version',async()=>{
  const h=harness();h.Result(state.bindRunResult(calculated(h.p),h.p));h.Selected(state.selectedFromResult(h.result));
  let request;
  h.engine=async(type,args)=>{request=args.project;assert.equal(args.project.settings.inputs_reviewed,true);return calculated(args.project);};
  await h.adoptSolution('Base');
  assert.equal(h.err,'');assert.equal(request.settings.study,'Simulate');
  assert.equal(h.p.components.pv.fixed,10);assert.equal(h.confirmed,true);
  assert.equal(state.resultFreshness(h.p,h.result,h.selected).fresh,true);
  assert.equal(h.pendingSave.current,true);assert.equal(h.writes.length,0);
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

test('applying imported inputs asks before discarding work and keeps the import unsaved',async()=>{
  const h=harness(),other=project('Imported project');h.setting('name','My edits');
  h.window.confirm=()=>false;await h.applyImportedProject(other);
  assert.equal(h.p.settings.name,'My edits');assert.equal(h.pendingSave.current,true);
  h.window.confirm=()=>true;await h.applyImportedProject(other);
  assert.equal(h.p.settings.name,'Imported project');assert.equal(h.pendingSave.current,true);
  assert.equal(h.writes.length,0);
});

test('starting analysis from a fresh result retains inactive imported scenario presets',async()=>{
  const p=project();p.scenarios.push({name:'Prepared case',enabled:false,budget_mode:'None',changes:[{target:'settings.buy_price',value:.3}]});
  const h=harness(p);h.Result(state.bindRunResult(calculated(h.p),h.p));h.Selected(state.selectedFromResult(h.result));
  await h.startAnalysis(h.p);
  assert.equal(workspace.isAnalysis(h.p),true);assert.equal(h.p.scenarios.length,2);
  assert.equal(h.p.scenarios[1].name,'Prepared case');assert.equal(h.p.scenarios[1].enabled,false);
  assert.equal(h.p.scenarios[1].changes[0].value,.3);
  assert.equal(h.pendingSave.current,true);assert.equal(h.writes.length,0);
});

test('returning to the reference can be cancelled and never archives a scenario automatically',async()=>{
  const h=harness(workspace.beginAnalysis(project()));
  const edited=structuredClone(h.p);edited.components.pv.fixed=21;h.change(edited);
  h.window.confirm=()=>false;await h.returnToReference();
  assert.equal(h.p.components.pv.fixed,21);assert.equal(workspace.isAnalysis(h.p),true);
  h.window.confirm=()=>true;await h.returnToReference();
  assert.equal(h.p.components.pv.fixed,10);assert.equal(workspace.isAnalysis(h.p),false);
  assert.equal(h.writes.length,0);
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

test('starting a new project leaves the previous study out of storage',async()=>{
  const h=harness();h.Result(state.bindRunResult(calculated(h.p),h.p));h.Selected(state.selectedFromResult(h.result));
  h.fetch=async()=>({ok:true,json:async()=>seed});
  await h.newProject();
  assert.equal(h.writes.length,0);assert.equal(h.pendingSave.current,true);
  assert.equal(h.p.settings.name,'');assert.equal(h.p.profiles.length,0);assert.equal(h.result,undefined);assert.equal(h.validated,false);assert.equal(h.pendingSize,false);
});

test('new project does not discard an edit made while the template loads',async()=>{
  const h=harness(),defaults=deferred();h.fetch=async()=>({ok:true,json:()=>defaults.promise});
  const operation=h.newProject();await tick();const edited=structuredClone(h.p);edited.components.pv.fixed=21;h.change(edited);defaults.resolve(seed);await operation;
  assert.equal(h.p.components.pv.fixed,21);assert.match(h.err,/changed.*preserved/);
  assert.equal(h.writes.length,0);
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

test('opening Save as, cancelling, or submitting a blank name leaves work in memory',async()=>{
  const h=harness();h.setting('name','Unfinished');
  h.saveSnapshot();assert.equal(h.saveDialog.current.open,true);assert.equal(h.saveName,'Unfinished');
  h.SaveName('Cancelled');h.saveDialog.current.close();await h.confirmSave();await h.flushTimers();
  assert.equal(h.writes.length,0);assert.equal(h.p.settings.name,'Unfinished');
  h.saveSnapshot();assert.equal(h.saveName,'Unfinished');
  h.SaveName('   ');await h.confirmSave();await h.flushTimers();
  assert.equal(h.writes.length,0);assert.equal(h.pendingSave.current,true);
  assert.equal(h.p.settings.name,'Unfinished');
});

test('a confirmed name writes one restorable copy including results and current sizes',async()=>{
  const h=harness();h.engine=async(type,args)=>calculated(h.p,args.overrides?.Base);
  await h.run();await h.flushTimers();
  assert.ok(h.result);assert.equal(h.pendingSave.current,true);assert.equal(h.writes.length,0);
  h.saveSnapshot();h.SaveName('  Village  ');await h.confirmSave();
  assert.equal(h.saveDialog.current.open,false);assert.equal(h.writes.length,1);
  const [saved]=h.writes;assert.ok(saved.id);assert.notEqual(saved.id,'__draft__');
  assert.equal(saved.label,'Village');assert.equal(saved.project.settings.name,'Village');
  assert.equal(h.p.settings.name,'Village');assert.equal(h.pendingSave.current,false);
  const restored=state.restoreSnapshot(saved);
  assert.ok(restored.result);assert.equal(restored.selected.Base.pv,10);
  assert.equal(restored.fresh,true);
  h.resize('Base','pv',22);await h.flushTimers();
  assert.equal(h.pendingSave.current,true);assert.equal(h.writes.length,1);
  assert.equal(saved.selected.Base.pv,10,'later edits must leave the named copy intact');
  h.saveSnapshot();h.SaveName('Larger PV');await h.confirmSave();
  assert.equal(h.writes.length,2);assert.notEqual(h.writes[1].id,saved.id);
  assert.equal(h.writes[1].selected.Base.pv,22);assert.equal(h.pendingSave.current,false);
});

test('repeated confirmation writes once and late completion preserves newer edits',async()=>{
  const h=harness(),save=deferred(),writes=[];h.setting('name','Working project');
  h.library=async(action,value)=>{assert.equal(action,'save');writes.push(value);await save.promise;};
  h.saveSnapshot();h.SaveName('Original sizes');
  const first=h.confirmSave(),duplicate=h.confirmSave();await tick();
  assert.equal(writes.length,1);assert.equal(writes[0].project.components.pv.fixed,10);
  const edited=structuredClone(h.p);edited.components.pv.fixed=21;h.change(edited);
  save.resolve();await Promise.all([first,duplicate]);await h.flushTimers();
  assert.equal(writes.length,1);assert.equal(h.pendingSave.current,true);
  assert.equal(h.p.settings.name,'Working project');assert.equal(h.p.components.pv.fixed,21);
});

test('a failed manual save preserves edits without writing a fallback copy',async()=>{
  const h=harness();h.setting('name','My edits');
  let attempts=0;h.library=async()=>{attempts++;throw new Error('Storage quota exceeded');};
  h.saveSnapshot();h.SaveName('Proposed name');await h.confirmSave();await h.flushTimers();
  assert.equal(attempts,1);assert.equal(h.pendingSave.current,true);
  assert.equal(h.p.settings.name,'My edits');assert.equal(h.saving.current,false);
  assert.match(h.err,/quota|storage|save/i);
});

test('multi-objective runs open the active frontier before the four detailed views',async()=>{
  const h=harness(),run=calculated(h.p);
  const point={id:'p0',sizes:run.results[0].result.sizes,feasible:true};
  run.results[0].search={pareto:{points:[point],representative_id:'p0'}};
  let runs=0;
  h.engine=async()=>{runs++;return run;};
  await h.run();
  assert.equal(h.tab,'Pareto');
  h.choosePareto(point);
  assert.equal(h.tab,'Dashboard');
  assert.equal(h.pendingSize,false);
  h.navigate('Pareto');
  h.choosePareto(point);
  await h.flushTimers();
  assert.equal(runs,1,'returning to the current point reuses the computed result');
  h.openSnapshot(state.makeSnapshot(h.p,h.result,h.selected));
  assert.equal(h.tab,'Pareto');
  const single=harness();
  await single.run();
  assert.equal(single.tab,'Dashboard');
  const tabs=home.parent.statements.filter(ts.isVariableStatement)
    .flatMap(node=>node.declarationList.declarations).find(node=>node.name.getText(ast)==='resultTabs');
  assert.deepEqual(tabs.initializer.properties.map(p=>p.initializer.text),['Overview','Energy & Dispatch','Economics','Export']);
});

test('scenario selection resets the chart, offers only that frontier, and rejects stale choices',async()=>{
  const h=harness();
  h.p.scenarios.push({...h.p.scenarios[0],name:'Other'});
  const run=calculated(h.p),first={id:'p0',sizes:run.results[1].result.sizes,feasible:true};
  const second={id:'p1',sizes:{...first.sizes,pv:20},feasible:true};
  run.results[1].search={pareto:{points:[first,second],representative_id:'p0'}};
  h.engine=async()=>run;
  await h.run();
  assert.equal(h.scenario,1);
  assert.equal(h.tab,'Pareto');
  h.Offset(123);h.TablePage(3);h.inspectScenario(0);
  assert.equal(h.tab,'Dashboard');
  assert.equal(h.offset,0);assert.equal(h.tablePage,0);
  h.choosePareto(second);
  assert.equal(h.pendingSize,false,'the other scenario has no Pareto set');
  h.inspectScenario(1);
  assert.equal(h.tab,'Pareto');
  h.change({...h.p,settings:{...h.p.settings,buy_price:42}});
  h.choosePareto(second);
  assert.equal(h.pendingSize,false);
  assert.equal(h.tab,'Pareto');
});

test('a failed Pareto recalculation keeps the last valid result and selection',async()=>{
  const h=harness(),run=calculated(h.p);
  const first={id:'p0',sizes:run.results[0].result.sizes,feasible:true};
  const second={id:'p1',sizes:{...first.sizes,pv:20},feasible:true};
  run.results[0].search={pareto:{points:[first,second],representative_id:'p0'}};
  h.Result(state.bindRunResult(run,h.p));h.Selected(state.selectedFromResult(h.result));
  h.engine=async()=>{throw new Error('Failed to calculate this point.');};
  h.choosePareto(second);
  assert.equal(h.selected.Base.pv,10);
  await h.flushTimers();
  assert.equal(h.pendingSize,false);
  assert.equal(h.tab,'Pareto');
  assert.equal(h.selected.Base.pv,10);
  assert.equal(state.resultFreshness(h.p,h.result,h.selected).fresh,true);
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

test('scenario edits create no checkpoints and only the explicitly named scenario is persisted',async()=>{
  const p=workspace.beginAnalysis(project('Village'));
  p.scenarios.push({...structuredClone(p.scenarios[0]),name:'Solar'});
  const h=harness(p);
  h.Result(state.bindRunResult(calculated(h.p),h.p));h.Selected(state.selectedFromResult(h.result));
  const rename=name=>h.change({...h.p,scenarios:[h.p.scenarios[0],{...h.p.scenarios[1],name}]});
  rename('S');rename('Su');rename('Sun');await h.flushTimers();
  assert.equal(h.writes.length,0);assert.equal(h.pendingSave.current,true);
  h.saveSnapshot();h.SaveName('Scenario study');await h.confirmSave();
  rename('Wind');await h.flushTimers();
  assert.equal(h.writes.length,1);assert.equal(h.writes[0].label,'Scenario study');
  assert.equal(state.restoreSnapshot(h.writes[0]).project.scenarios[1].name,'Sun');
  assert.equal(h.p.scenarios[1].name,'Wind');assert.equal(h.pendingSave.current,true);
});

test('scenario additions, disabling, removal and mode switches stay in memory',async()=>{
  const h=harness(workspace.beginAnalysis(project('Farm')));
  h.change(structuredClone(h.p));
  h.change({...h.p,scenarios:[...h.p.scenarios,{...structuredClone(h.p.scenarios[0]),name:'Grid'}]});
  h.change({...h.p,scenarios:[h.p.scenarios[0],{...h.p.scenarios[1],enabled:false}]});
  h.change({...h.p,scenarios:[h.p.scenarios[0]]});
  h.change(workspace.setAnalysisMode(h.p,h.p.settings.study==='Optimize'?'Simulate':'Optimize'));
  await h.flushTimers();
  assert.equal(h.writes.length,0);assert.equal(h.pendingSave.current,true);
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
  assert.equal(h.pendingSave.current,true);assert.equal(h.writes.length,0);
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
