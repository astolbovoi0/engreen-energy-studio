'use client';
import { useEffect, useRef, useState, useId, useMemo } from 'react';
import GrandTotalSetup,{GrandTotalSummary,GrowthAfterFive} from './GrandTotalSetup';
import {GrowthPlan,DemandCategories} from './DemandPlan';
import ProjectGuide from './ProjectGuide';
import AnnualDemandPathway from './AnnualDemandPathway';
import {normalizedDemandPlan} from './demand-plan';
import {ServiceOptions,OperatingYear,ForecastImport} from './StudyOptions';
import {StudyWarnings,warningCount,ServiceSummary,DemandResults} from './StudyResults';
import CashStatement from './CashStatement';
import ManualProfileEntry from './ManualProfileEntry';
import {chartSeries,dispatchChannels,availableChannels,type DispatchChannel} from './chart-series';
import CurrencySetup from './CurrencySetup';
import {currencyCodeHint,inputCurrency,reportingEntry,reportingDispatchValue,reportingDispatchRows} from './currency-inputs';
import {SizingBasis} from './StudyBasis';
import BoqGuide from './BoqGuide';
import ComponentFactors from './ComponentFactors';
import InvestmentMode from './InvestmentMode';
import BoqWorkspace from './BoqWorkspace';
import type {BoqDraft} from './boq-document';
import DependencyReview from './DependencyReview';
import ReportMenu from './ReportMenu';
import {compactRun,dispatchArchive,filenames,workbookBytes,type ReportKind} from './report-download';
import {combinedRun,dispatchPayload,globalPayload,paretoArchive,paretoFiles} from './pareto-archive';
import {hasFinancialStatement} from './statement-export';
import {exportName,runScope} from './export-name';
import DispatchSetup,{ChargingSetup,OperatingAlerts} from './DispatchSetup';
import {applyAlternative,needsDetailedYears} from './dispatch-policy';

import CapexEditor,{CapexBreakdown} from './CapexEditor';
import ExistingAssets from './ExistingAssets';
import BauConfiguration from './BauConfiguration';
import {usesProjectCRate} from './bau-configuration';
import {estimatesActive,annualPathDescription,sizingReferenceYear} from './simulation-pathways';
import InstalledSizes from './InstalledSizes';
import SearchGuide,{RunEstimate} from './SearchGuide';
import {recordRunTiming} from './run-estimate';
import ExecutiveSummary from './ExecutiveSummary';
import RunAudit from './RunAudit';
import {InputViewSwitch,ReviewInputs,TechnicalSettings,useInputView} from './ReviewInputs';
import {isFoldedInput,isTechnicalInput} from './review-inputs';
import LoadCalendar from './LoadCalendar';
import {retainedPV,keepReference,optimizedAddition} from './existing-assets';
import CalculationProgress from './CalculationProgress';
import {operatingValue} from './operating-assumptions';
import {solarInputStatus} from './solar-inputs';
import SolarProfileInput from './SolarProfileInput';
import {readPVGIS} from './solar-manual';
import ReserveSetup from './ReserveSetup';
import {AutonomySetup,AutonomyResult} from './Autonomy';
import DistributionLosses from './DistributionLosses';
import SavedProjectManager from './SavedProjectManager';
import {deleteSavedProjects,restoreSavedProjects} from './saved-project-storage';
import Welcome from './Welcome';
import SystemOverview,{batteryPowerText} from './SystemOverview';
import StudyJourney from './StudyJourney';
import InfoPopover,{HelpNote} from './InfoPopover';
import {settingHelp,BudgetPolicyHelp} from './help-content';
import BudgetComparison from './BudgetComparison';
import BudgetInputs,{budgetLabel} from './BudgetInputs';
import ResultsDashboard from './ResultsDashboard';
import CashFlowComparison from './CashFlowComparison';
import ObjectiveSelection from './ObjectiveSelection';
import ParetoResults from './ParetoResults';
import EnergyFlowOverview from './EnergyFlowOverview';
import './result-navigation.css';
import {FinancialKpis,KpiCards,KpiReview} from './FinancialKpis';
import {selectedKpis} from './financial-kpis';
import {incrementalNpv} from './financial-comparison';
import {runForDownload} from './project-state';
import {gridSummary,COMPLETE_LIMIT} from './sizing-search';
import {preliminary,distributionCostIncluded,inactiveInvestmentTarget,boqWorkbookEnabled,investmentLabel} from './investment';
import ProfileRepeat from './ProfileRepeat';
import ProfileSummary from './ProfileSummary';
import ConstantLoad from './ConstantLoad';
import ProfileSeries from './ProfileSeries';
import {loadSummary,loadColumns,summarizeProfileIssues} from './profile-inputs';
import ProfileCoverage from './ProfileCoverage';
import SystemSetup from './SystemSetup';
import ProfileImport from './ProfileImport';
import {acknowledgeUpdate} from './project-updates';
import LinkedChanges from './LinkedChanges';
import ScenarioComparison from './ScenarioComparison';
import SensitivityResults from './SensitivityResults';
import { createFreshnessReader, bindRunResult, resultFreshness, makeSnapshot, restoreSnapshot, selectedFromResult, promoteSelectedScenario, linkedChanges, retainLinkedChange, recordLinkedRefresh, trackLinkedInputs } from './project-state';
import { isAnalysis, beginAnalysis, preserveImportedWorkspace, setAnalysisMode } from './study-workspace';
import { availableScenarioVariables, resolveScenarioInputs, scenarioWithChanges, scenarioProfileFields, addScenarioRequirement, usesRandomOutages } from './scenario-workspace';
import { settingDisplay, displayed, stored, componentUnit, annualUnit, sensitivityInputs } from './input-units';
import { loadOnlyScenario, componentSelected, hasProjectReserveComponents, featureEnabled, yearEnabled, withConfiguration, targetEnabled, profileFields } from './system-options';
import {advancedFinance,customFactors,multiplierTarget} from './finance-mode';
import {AnalysisChoice,FinanceModules,FinanceResults} from './FinancePanel';
import { approvedDefaults, blank, fieldId, freshProject, pages as basePages, potential, relevantSetting, issuesFor, allIssues, prepareInputs, useApprovedDefault, type Issue } from './workflow';
import './study-workspace.css';
type D = Record<string, any>;
const keys = ['pv', 'battery', 'power', 'diesel', 'grid'];
const labels: D = { pv: 'Solar PV', battery: 'Battery energy', power: 'Battery power / PCS', diesel: 'Diesel generator', grid: 'Grid import' };
const yearKeys = ['year', 'profile', 'households', 'businesses', 'anchors', 'hh_share', 'business_share', 'anchor_share', 'discount', 'grid_factor', 'export_factor', 'diesel_price', 'diesel_yield', 'hh_tariff', 'business_tariff', 'anchor_tariff', 'hh_fee', 'business_fee', 'anchor_fee', 'capacity_revenue', 'om_factor', 'replacement_factor', 'unserved_factor'];
const resultTabs: Record<string,string> = {Dashboard:'Overview', Energy:'Energy & Dispatch', 'Business Plan':'Economics', Export:'Export'};
const resultPages = ['Pareto',...Object.keys(resultTabs),'Executive Summary','Warnings','BoQ'];
const pageNames: D = { ...resultTabs, Pareto:'Pareto front', 'Review': 'Review & run', 'Overview': 'Project overview', 'Project': 'Project setup', 'Years': 'Load growth & users', 'Annual adjustments': 'Financial inputs', 'Supply': 'Operating rules', 'Components': 'Component sizes', 'BAU': 'Baseline (BAU)', 'PVGIS': 'Solar production', 'BoQ inputs': 'Infrastructure & taxes', 'Investment costs':'Investment costs', 'BoQ rates': 'Bill of quantities', 'Operating costs': 'Operation & lifecycle costs', 'GA': 'Optimization settings', 'Grid & outages': 'Grid & outages', 'Energy prices': 'Prices & funding', 'Scenarios':'Scenarios & sensitivity', 'Compare':'Compare results', 'Open project':'Import a project file', 'My projects':'Open saved project' };
const pages=(project:D):string[]=>isAnalysis(project)?['Scenarios',...(project.settings.study==='Optimize'?['Components','GA']:[]),'Financial KPIs','Review']:basePages(project,false);
const navigation = [
    { title: 'Project & goals', description: 'Choose system type, study mode and objective.', items: ['Project'] },
    { title: 'Demand & users', description: 'Enter demand profiles, users and annual variations.', items: ['Load profiles', 'Years'] },
    { title: 'Energy system', description: 'Choose component capacities and solar production.', items: ['Components', 'PVGIS', 'BAU'] },
    { title: 'Operation & service', description: 'Choose grid availability and operating priorities.', items: ['Supply', 'Grid & outages'] },
    { title: 'Costs & funding', description: 'Enter only the prices and lifecycle assumptions your system needs.', items: ['Energy prices','Investment costs','BoQ inputs','BoQ rates','Operating costs','Annual adjustments'] },
    { title: 'Review & run', description: 'Check your inputs and calculate the study.', items: ['GA','Financial KPIs','Review'] }
];
const formSections: D = {
    'Project': [['Calculation currency', ['base_currency']], ['Project and objective', ['name', 'objective', 'use_bau']], ['Time and demand', ['life', 'step', 'period_mode', 'annual_state_mode', 'load_margin']]],
    'Energy prices': [['Energy prices and revenue', ['prices', 'buy_price', 'sell_price', 'revenue_mode', 'unserved_cost']], ['Currencies and reporting', ['display_currency', 'fx_rate', 'fx_date', 'fx_source']], ['Initial funding', ['grant_other', 'community_contribution']]],
    'Grid & outages': [['Grid operation', ['grid_mode', 'export_limit']], ['Random blackout calendar', ['outage_period', 'outage_seed']]],
    'Supply': [['Battery storage', ['c_rate', 'dod', 'rte', 'initial_soc_mode', 'initial_soc', 'reserve', 'use_battery_grid']], ['Dispatch priority', ['dispatch_order', 'diesel_mode', 'diesel_pf']], ['Diesel startup and BESS support', ['startup_hours', 'diesel_start_trigger', 'startup_load_scope', 'battery_running_scope', 'outage_dispatch_order', 'diesel_charge_battery', 'diesel_charge_target']], ['Blackout reserve guarantee', ['reserve_design_enforced','reserve_extra_power_kW','reserve_coverage_pct']], ['Service target', ['limit_unserved', 'max_unserved_pct']], ['Distribution and infrastructure', ['distribution_loss', 'connections', 'poles', 'main_line', 'branch_line']], ['Priority loads', ['priority_mode', 'limit_priority_unserved', 'priority_unserved_pct']], ['Emissions', ['grid_emissions', 'diesel_emissions']]],
    'PVGIS': [['Solar input', ['pv_mode', 'pv_pr']], ['Location for PVGIS', ['latitude', 'longitude', 'utc_offset']], ['PV installation', ['tilt', 'azimuth', 'loss']], ['Weather data and calendar', ['database', 'weather_year', 'leap_day']]],
    'Investment costs': [['Preliminary installed costs', ['capex_pv','capex_battery','capex_power','capex_diesel','capex_grid','capex_other']]],
    'BoQ inputs': [['Plant facilities', ['container_units', 'fence_length']], ['Distribution network', ['mv_poles', 'mv_line', 'stepup', 'stepdown', 'shs', 'streetlight_spacing']], ['Spare parts', ['pv_spares', 'meter_spares']], ['Logistics and taxes', ['shipping_capacity', 'logistics', 'duties', 'vat', 'epc']]],
    'Operating costs': [['Calculation method', ['om_mode']], ['Staffing', ['watchmen', 'watchman_salary', 'technicians', 'technician_salary', 'linemen', 'lineman_salary']], ['Monitoring and repairs', ['monitoring_fixed', 'monitoring_threshold', 'monitoring_per_kw', 'repairs_pct', 'billing_pct']]],
    'GA': [['Search method', ['search_method','fast_evaluations','ga_max_evaluations','ga_stall_generations']], ['Search size', ['population', 'generations']], ['Selection and variation', ['elite', 'tournament', 'mutation']], ['Reproducibility', ['seed']]]
};
const money = (x: any, n = 2) => x == null ? 'n.a.' : new Intl.NumberFormat('en-GB', { maximumFractionDigits: n }).format(Number(x));
const linkedPowerText=(energy:any,rate:any)=>blank(energy)||blank(rate)?'Set BESS energy and C-rate':money(Number(energy)*Number(rate));
function download(name: string, body: BlobPart, type = 'application/json') { const url = URL.createObjectURL(new Blob([body], { type })); const a = document.createElement('a'); a.href = url; a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(url), 3000); }
function csv(rows: D[]) { if (!rows.length)
    return ''; const k = Object.keys(rows[0]); return [k, ...rows.map(r => k.map(x => r[x] ?? ''))].map(row => row.map(v => '"' + String(v).replaceAll('"', '""') + '"').join(',')).join('\n'); }
function Field({ label, value, change, type = 'number', help = '', options, unit = '', path, required = false, invalid = false, disabled = false }: any) {
    const automaticId=useId(),id=path?fieldId(path):automaticId;
    const currencyCode=path==='settings.base_currency'||path==='settings.display_currency';
    if(path==='settings.life')return <div className={'field'+(invalid?' invalid':'')}><div className="field-heading"><label htmlFor={id}>{label} *</label>{help&&<InfoPopover title={label}>{help}</InfoPopover>}<small>{unit}</small></div>
        <input key={String(value)} disabled={disabled} id={id} aria-label={label} type="number" min={1} max={100} step={1} defaultValue={value??''}
          onKeyDown={e=>{if(e.key==='Enter')e.currentTarget.blur();if(e.key==='Escape'){e.currentTarget.value=String(value??'');e.currentTarget.blur()}}}
          onBlur={e=>{const input=e.currentTarget,next=Number(input.value);
            if(next===value)return;
            if(!Number.isInteger(next)||next<1||next>100){input.value=String(value??'');return}
            if(next<value&&!window.confirm('Shorten the study to '+next+' years? This removes annual assumptions after year '+next+'. The original interval profiles remain available.')){input.value=String(value??'');return}
            change(next)
          }}/></div>;
    return <div className={'field'+(invalid?' invalid':'')}><div className="field-heading"><label htmlFor={id}>{label}{required&&<span className="required" title="Required for this study">*</span>}</label>{help&&<InfoPopover title={label}>{help}</InfoPopover>}<small>{unit}</small></div>{options?<select disabled={disabled} id={id} aria-label={label} aria-required={required} aria-invalid={invalid} value={blank(value)?'':String(value)} onChange={event=>change(type==='bool'?event.target.value==='true':event.target.value)}><option value="" disabled>Choose an option</option>{options.map((x:any)=><option key={String(x)} value={String(x)}>{type==='bool'?(x?'Yes':'No'):x}</option>)}</select>:<input disabled={disabled} id={id} aria-label={label} aria-required={required} aria-invalid={invalid} type={type} step="any"
        {...(currencyCode?{placeholder:'e.g. EUR',autoCapitalize:'characters',spellCheck:false,'aria-describedby':id+'-code-hint'}:{})} value={value??''} onChange={event=>change(type==='number'?(event.target.value===''?null:Number(event.target.value)):event.target.value)}/>}
        {currencyCode&&<small id={id+'-code-hint'}>{currencyCodeHint}</small>}</div>;
}
function Plot({ rows, title, series, x = 'timestamp', unit = 'kW' }: {
    rows: D[];
    title: string;
    series: D[];
    x?: string;
    unit?: string;
}) {
    const ref = useRef<SVGSVGElement>(null);
    const plotted=useMemo(()=>chartSeries(rows,series),[rows,series]);
    const {max,min}=plotted;
    const height=375+Math.max(0,Math.ceil(series.length/4)-3)*26;
    const py = (v: number) => 245 - (v - min) / (max - min) * 190;
    async function jpeg() { if (!ref.current)
        return; const raw = new XMLSerializer().serializeToString(ref.current); const image = new Image(); const url = URL.createObjectURL(new Blob([raw], { type: 'image/svg+xml' })); image.onload = () => { const canvas = document.createElement('canvas'); canvas.width = 2400; canvas.height = Math.round(height*2.4); const c = canvas.getContext('2d')!; c.fillStyle = '#fff'; c.fillRect(0, 0, 2400, canvas.height); c.drawImage(image, 0, 0, 2400, canvas.height); canvas.toBlob(b => { if (b)
        download(title.replaceAll(/[^a-z0-9]/gi, '_') + '.jpg', b, 'image/jpeg'); URL.revokeObjectURL(url); }, 'image/jpeg', .95); }; image.src = url; }
    return <div className="plot"><svg ref={ref} xmlns="http://www.w3.org/2000/svg" viewBox={'0 0 1000 '+height} role="img" aria-label={title}><rect width="1000" height={height} fill="white"/><text x="65" y="30" fontFamily="Arial" fontSize="20" fontWeight="bold" fill="#142f48">{title}</text>{[0, .25, .5, .75, 1].map(t => <g key={t}><line x1="65" x2="970" y1={py(min + (max - min) * t)} y2={py(min + (max - min) * t)} stroke="#dce4eb"/><text x="55" y={py(min + (max - min) * t) + 4} textAnchor="end" fontFamily="Arial" fontSize="12" fill="#506070">{money(min + (max - min) * t, unit.endsWith('/kWh')?4:1)}</text></g>)}<text x="10" y="48" fontFamily="Arial" fontSize="12" fill="#506070">{unit}</text>{plotted.data.map(s => <polyline key={s.key} fill="none" stroke={s.color} strokeWidth="2.3" points={s.points.map(point => `${65 + point.index * 905 / Math.max(1, rows.length - 1)},${py(point.value)}`).join(' ')}/>)}<text x="65" y="270" fontFamily="Arial" fontSize="12" fill="#506070">{String(rows[0]?.[x] ?? '')}</text><text x="970" y="270" textAnchor="end" fontFamily="Arial" fontSize="12" fill="#506070">{String(rows.at(-1)?.[x] ?? '')}</text>{series.map((s, i) => <g key={s.key}><rect x={65 + (i % 4) * 225} y={292 + Math.floor(i / 4) * 26} width="20" height="4" fill={s.color}/><text x={92 + (i % 4) * 225} y={298 + Math.floor(i / 4) * 26} fontFamily="Arial" fontSize="13" fill="#263a4c">{s.label}</text></g>)}</svg>{plotted.sampled&&<p className="muted">{plotted.intervals.toLocaleString('en-GB')} intervals · overview preserves the peaks in each time window. Show fewer intervals to inspect every value. Excel exports retain every interval.</p>}<button onClick={jpeg}>Download JPEG</button></div>;
}
function DispatchPlots({entry,project,rows,title,currency,series,setSeries}:{
 entry:D;project:D;rows:D[];title:string;currency:string;series:DispatchChannel[];setSeries:(next:DispatchChannel[])=>void
}){
 const sample=entry.result.dispatch[0];
 const available=availableChannels(series,sample,{
   battery:componentSelected(project,'battery'),pv:componentSelected(project,'pv')||retainedPV(project)>0,
   grid:componentSelected(project,'grid'),diesel:componentSelected(project,'diesel'),
   priority:project.settings.priority_mode!=='None',export:featureEnabled(project,'grid_export')
 });
 const active=available.filter(s=>s.on);
 const groups=[...new Set(available.map(s=>s.group))];
 const units=[...new Set(active.map(s=>s.unit))];
 const update=(key:string,patch:Partial<DispatchChannel>)=>setSeries(series.map(s=>s.key===key?{...s,...patch}:s));
 const select=(predicate:(item:DispatchChannel)=>boolean)=>setSeries(series.map(s=>({...s,on:predicate(s)})));
 const prices=units.includes('price');
 const priceRows=useMemo(()=>!prices?[]:rows.map(row=>({timestamp:row.timestamp,
    grid_price:reportingDispatchValue(entry,'grid_price',row.grid_price),
    export_price:reportingDispatchValue(entry,'export_price',row.export_price)
 })),[rows,entry,prices]);
 return <>
  <div className="actions">
   <button type="button" onClick={()=>setSeries(dispatchChannels())}>Default view</button>
   {groups.includes('Battery flows')&&<button type="button" onClick={()=>select(s=>s.group==='Battery flows'||s.key==='soc_end')}>Battery flows</button>}
   <button type="button" onClick={()=>select(()=>true)}>Select all</button>
   <button type="button" onClick={()=>select(()=>false)}>Clear all</button>
  </div>
  <p>{active.length} series selected. Different units use separate charts over the same intervals.</p>
  <div style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(min(100%,255px),1fr))',gap:12,marginBottom:16}}>
   {groups.map(group=><div key={group} className="dispatch-lane">
    <strong>{group}</strong>
    {available.filter(s=>s.group===group).map(s=><div key={s.key} style={{display:'flex',justifyContent:'space-between',alignItems:'center',marginTop:8,gap:6}}>
     <label className="toggle"><input type="checkbox" checked={s.on} onChange={e=>update(s.key,{on:e.target.checked})}/>{s.label}</label>
     <input style={{width:32,height:26,padding:2,flexShrink:0}} aria-label={s.label+' colour'} type="color" value={s.color} onChange={e=>update(s.key,{color:e.target.value})}/>
    </div>)}
   </div>)}
  </div>
  {!active.length&&<p role="status">Choose a series above to draw the dispatch chart.</p>}
  {units.map(unit=>{
    const label=unit==='price'?currency+'/kWh':unit;
    return <Plot key={unit} rows={unit==='price'?priceRows:rows} title={unit==='kW'?title:title+' · '+label} unit={label} series={active.filter(s=>s.unit===unit)}/>;
  })}
 </>
}
async function library(action: string, value?: D) {
    const db=await new Promise<IDBDatabase>((ok,no)=>{const request=indexedDB.open('engreen-general-v2',1);request.onupgradeneeded=()=>request.result.createObjectStore('projects',{keyPath:'id'});request.onsuccess=()=>ok(request.result);request.onerror=()=>no(request.error);});
    if(action==='delete'||action==='restore'){
        try{
            if(action==='delete')return await deleteSavedProjects(db,value!.items,value!.projectActive);
            await restoreSavedProjects(db,value!.items);
        }finally{db.close();}
        return [];
    }
    return new Promise<any>((ok,no)=>{const tx=db.transaction('projects',action==='save'?'readwrite':'readonly');const store=tx.objectStore('projects');const request=action==='save'?store.put(value):action==='get'?store.get(value!.id):store.getAll();tx.oncomplete=()=>{ok(request.result);db.close();};tx.onerror=()=>{no(tx.error);db.close();};tx.onabort=()=>{no(tx.error||new Error('Storage was interrupted.'));db.close();};});
}
export default function Home() {
    const inputView=useInputView();
    const [kpiReturn,setKpiReturn]=useState<string>();
    const [p, P] = useState<D>(), [spec, Spec] = useState<D>(), [tab, Tab] = useState('Overview'), [err, Err] = useState(''), [notice, Notice] = useState(''), [busy, Busy] = useState(false), [logs, Logs] = useState<string[]>([]), [calculationProgress,CalculationState]=useState<D>(), [result, Result] = useState<D>(), [scenario, Scenario] = useState(0), [selected, Selected] = useState<D>({}), [pendingSize, PendingSize] = useState(false), [confirmed, Confirmed] = useState(false), [dirty, Dirty] = useState(false), [fileName, FileName] = useState(''), [offset, Offset] = useState(0), [windowSize, WindowSize] = useState(168), [chartTitle, ChartTitle] = useState('Energy dispatch'), [code, Code] = useState(''), [codeFile, CodeFile] = useState('model.py'), [saved, Saved] = useState<D[]>([]), [templateDate, TemplateDate] = useState('2027-01-01T00:00'), [templateCount, TemplateCount] = useState(8760), [newProfile, NewProfile] = useState('Base'), [tablePage, TablePage] = useState(0), [inputPage, InputPage] = useState(0), [pasteText, PasteText] = useState(''), [yearGroup, YearGroup] = useState('Demand and users'), [sensitivityBase, SensitivityBase] = useState(0), [sensitivityTarget, SensitivityTarget] = useState(''), [sensitivityValues, SensitivityValues] = useState(''), [sensitivityName, SensitivityName] = useState('Sensitivity');
    const [problems, Problems] = useState<Issue[]>([]), [focusPath, FocusPath] = useState(''), [validated, Validated] = useState(false);
    const [profileEditorOpen,ProfileEditorOpen]=useState(false);
    useEffect(()=>{if(tab!=='Financial KPIs'&&kpiReturn)setKpiReturn(undefined);},[tab,kpiReturn]);
    const [templateStep,TemplateStep]=useState<number|null>(null);
    const [ready, Ready]=useState(false),[projectActive,ProjectActive]=useState(false),[saveState,SaveState]=useState(''),[importPurpose,ImportPurpose]=useState<'project'|'reference'>('project');
    const [savedStatus,SavedStatus]=useState<'idle'|'loading'|'ready'|'error'>('idle'),[savedError,SavedError]=useState('');
    const [series, Series] = useState(()=>dispatchChannels());
    const currentUI={tab,scenario,inputPage,yearGroup,profileEditorOpen,tablePage,offset,windowSize,chartTitle,series,newProfile,templateDate,templateCount,pasteText};
    const revision = useRef(0),requestGeneration=useRef(0);
    const savedRequest=useRef(0),projectReturnTrail=useRef<string[]>([]);
    const saveDialog=useRef<HTMLDialogElement>(null),saving=useRef(false);
    const [saveName,SaveName]=useState('');
    const [boqOpen,setBoqOpen]=useState(false);
    const projectTemplate=useRef<D|undefined>(undefined);
    const latestProject=useRef<D|undefined>(undefined), latestResult=useRef<D|undefined>(undefined), pendingSave=useRef(false),resizeGeneration=useRef(0);
    latestProject.current=p;latestResult.current=result;
    const freshnessReader=useRef(createFreshnessReader());
    const freshness=useMemo(()=>p?freshnessReader.current(p,result,selected):{fresh:false,reason:'no-result',message:''},[p,result,selected]);
    const linked=useMemo(()=>p?linkedChanges(p):[],[p]);
    const annualCoverage=useMemo(()=>p?loadSummary(p):[],[p?.profiles,p?.settings.step,p?.profile_patterns]);
    const visibleProblems=useMemo(()=>p?summarizeProfileIssues(problems,p):[],[problems,p?.profiles]);
    const invalidPaths=useMemo(()=>new Set(problems.map(item=>item.path)),[problems]);
    const chartDispatch=result?.results[scenario]?.result?.dispatch||result?.results[0]?.result?.dispatch;
    const chartRows=useMemo(()=>{
        const rows=chartDispatch?.slice(offset,offset+windowSize)||[];
        const gap=rows.findIndex((row:D,i:number)=>i>0&&row.year>rows[i-1].year+1);
        return gap<0?rows:rows.slice(0,gap);
    },[chartDispatch,offset,windowSize]);

    const worker = useRef<Worker | null>(null), tasks = useRef<D>({}), seq = useRef(0), timer = useRef<ReturnType<typeof setTimeout> | null>(null);
    useEffect(()=>{
        let mounted=true;
        Promise.all([fetch('/defaults.json').then(r=>{if(!r.ok)throw new Error('Project template unavailable.');return r.json() as Promise<D>;}),fetch('/schema.json').then(r=>{if(!r.ok)throw new Error('Input definitions unavailable.');return r.json() as Promise<D>;})]).then(([defaults,schema])=>{
            if(!mounted)return;
            projectTemplate.current=defaults;Spec(schema);if(!projectActive)P(freshProject(defaults));Ready(true);
        }).catch(e=>{if(mounted)Err('Engreen could not finish loading. Reload to try again. '+String(e));});
        return()=>{
            mounted=false;
            for(const pending of Object.values(tasks.current) as D[])pending.reject(new Error('The page was updated while this operation was running. Your inputs are retained; start the operation again.'));
            tasks.current={};worker.current?.terminate();worker.current=null;
            if(timer.current)clearTimeout(timer.current);
        };
    },[]);
    function markUnsaved(){
        pendingSave.current=true;
        SaveState('Unsaved changes');
    }
    function mayDiscard(){
        return !pendingSave.current||window.confirm('Discard unsaved changes? Choose Cancel to go back and use Save as.');
    }
    useEffect(()=>{
        if(!ready||tab!=='My projects')return;
        refreshSavedProjects();
        return()=>{savedRequest.current++;};
    },[ready,tab]);
    useEffect(()=>{const leave=(event:BeforeUnloadEvent)=>{if(pendingSave.current){event.preventDefault();event.returnValue='';}};window.addEventListener('beforeunload',leave);return()=>window.removeEventListener('beforeunload',leave);},[]);
    useEffect(()=>{if(result)Dirty(!freshness.fresh);},[result,freshness]);
    function engine(type: string, payload: D, file?: ArrayBuffer) { return new Promise<any>((resolve, reject) => { if (!worker.current) {
        worker.current = new Worker('/compute-worker.js?v=20261222-pareto-archive', { type: 'module' });
        worker.current.onmessage = ({data})=>{
            if(data.type==='progress'){
                if(tasks.current[data.id]){const label=tasks.current[data.id].archiveLabel;CalculationState(label?{...data.progress,phase:label}:data.progress);if(data.progress.message)Logs(previous=>previous.at(-1)===data.progress.message?previous:[...previous.slice(-499),data.progress.message]);}
                return;
            }
            if(data.type==='log'){Logs(previous=>previous.at(-1)===data.text?previous:[...previous.slice(-499),data.text]);return;}
            const item=tasks.current[data.id];
            if(item){delete tasks.current[data.id];data.type==='error'?item.reject(new Error(data.error)):item.resolve(data.result);}
        };
        worker.current.onerror = e => { for (const t of Object.values(tasks.current) as D[])
            t.reject(new Error(e.message)); tasks.current = {}; worker.current?.terminate(); worker.current = null; };
    } const id = ++seq.current; tasks.current[id] = { resolve, reject, archiveLabel:payload?.archiveLabel }; worker.current.postMessage({ id, type, payload, file }); }); }
    function change(next: D) {
        const previous=latestProject.current;
        revision.current++;markUnsaved();ProjectActive(true);Validated(false);Problems([]);
        const tracked=previous?trackLinkedInputs(previous,next):next;
        const updated={...tracked,settings:{...tracked.settings,inputs_reviewed:false}};
        latestProject.current=updated;P(updated);Dirty(true);Confirmed(false);
    }
    function setting(k: string, v: any) { const next:D = {...p!,settings:{...p!.settings,[k]:v}}; if (k === 'system') {
        if(next.settings.objective!=='Multi-objective')next.settings.objective = v === 'Off-grid' ? 'Max load served' : 'Max NPV';
    } if (k === 'life' && Number.isInteger(v) && v >= 1 && v <= 100) {
        if(v<5&&next.grand_total){
            if(!window.confirm('A study under five years cannot use the year 1 to 5 interpolation. Keep the profile data and shorten your annual schedule?'))return;
            delete next.grand_total;
        }
        next.years=[...p!.years];
        while (next.years.length < v)
            next.years.push({ ...next.years.at(-1), year: next.years.length + 1 });
        next.years = next.years.slice(0, v).map((row:D,index:number)=>({...row,year:index+1}));
        if(next.demand_plan)next.demand_plan=normalizedDemandPlan(next);
    } if (['base_currency', 'display_currency'].includes(k)) {
        next.settings[k] = String(v).trim().toUpperCase();
        if(k==='base_currency'&&/^[A-Z]{3}$/.test(next.settings.base_currency)&&blank(next.settings.display_currency))next.settings.display_currency=next.settings.base_currency;
        if (next.settings.base_currency === next.settings.display_currency) {
            next.settings.fx_rate = 1;
            next.settings.fx_date = '';
            next.settings.fx_source = 'Same currency';
        }
    } if (k === 'inputs_reviewed') {
        markUnsaved();P({ ...p!, settings: { ...p!.settings, inputs_reviewed: v } });
        return;
    } change(next); }
    function objectiveChange(patch:D){
        const next={...p!,settings:{...p!.settings},configuration:p!.configuration?{...p!.configuration}:undefined},adjustments:string[]=[];
        Object.assign(next.settings,patch);
        if(next.settings.objective==='Multi-objective'){
            if(next.settings.search_method==='Fast search'){next.settings.search_method='Genetic algorithm';adjustments.push('Search changed to the genetic algorithm (NSGA-II).');}
            if(next.settings.budget_policy!=='Best objective'){next.settings.budget_policy='Best objective';adjustments.push('The budget is used as a spending limit, without prioritizing its utilization.');}
            if(next.settings.pareto_objectives?.includes('Min CO2')&&next.configuration&&!next.configuration.emissions){next.configuration.emissions=true;adjustments.push('Emissions assessment enabled. Review the emission factors in Operating rules.');}
        }
        change(next);
        Notice(adjustments.length?adjustments.join(' '):'Objectives updated. Review the study and recalculate to compare the new choices.');
    }
    useEffect(() => { if (!focusPath)
        return; const el = document.getElementById(fieldId(focusPath)); if (el) {
        for (let parent = el.parentElement; parent; parent = parent.parentElement)
            if (parent.tagName === 'DETAILS')
                (parent as HTMLDetailsElement).open = true;
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
        el.focus();
        FocusPath('');
    } }, [tab, focusPath, inputPage, yearGroup, profileEditorOpen]);
    function showIssues(items: Issue[]) { Problems(items.map(item=>item.path==='settings.budget_policy'?{...item,page:isAnalysis(p!)?'Scenarios':'Project'}:item.page==='Scenarios'&&!isAnalysis(p!)?{...item,page:item.path.endsWith('outage_hours')?'Grid & outages':'Project'}:item)); Err(''); setTimeout(() => document.getElementById('missing-inputs')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 0); }
    function jump(item: Issue) { if(isAnalysis(p!)){const requirement=addScenarioRequirement(p!,item);if(requirement){change(requirement.project);Tab('Scenarios');FocusPath(requirement.path);Notice('Complete this input for the selected scenario. The reference project is unchanged.');return;}} Tab(item.page); if (item.row !== undefined) {
        if(item.page==='Load profiles')ProfileEditorOpen(true);
        InputPage(Math.floor(item.row / 100)); } if (item.yearGroup)
        YearGroup(item.yearGroup); let path = item.path; if (path.startsWith('years.')) {
        const key = path.split('.')[2];
        if (!annualCustom(key))
            path = 'years.all.' + key;
    } FocusPath(path); }
    function navigate(next: string) {
        const browsing=(name:string)=>['My projects','Open project'].includes(name);
        if(next!==tab&&browsing(tab)){savedRequest.current++;requestGeneration.current++;}
        if(browsing(next)){
            if(!browsing(tab))projectReturnTrail.current=[tab];
            else if(next!==tab){
                if(projectReturnTrail.current.at(-1)===next)projectReturnTrail.current.pop();
                else projectReturnTrail.current.push(tab);
            }
        }else projectReturnTrail.current=[];
        Problems([]);
        Err('');
        Notice('');
        Tab(next);
        window.scrollTo({ top: 0, behavior: 'smooth' });
    }
    function openKpis(){
        setKpiReturn(tab);
        navigate('Financial KPIs');
    }
    function editKpis(keys:string[]){
        // Display preferences are separate from physical inputs and run validity.
        if(busy||pendingSize||!latestProject.current)return;
        const next={...latestProject.current,financial_kpis:keys};
        markUnsaved();
        latestProject.current=next;
        P(next);
    }
    function openBoq(){
        if(busy||pendingSize||!projectActive||!boqWorkbookEnabled(latestProject.current!))return;
        setBoqOpen(true);
    }
    function editBoq(value:BoqDraft|boolean){
        // Only linked edits are cost inputs. An independent draft stays metadata.
        if(typeof value!=='boolean'&&latestProject.current?.boq_link){
            change({...latestProject.current,boq_document:value});
            return;
        }
        revision.current++;markUnsaved();
        const patch=typeof value==='boolean'?{boq_requested:value}:{boq_document:value};
        const next={...latestProject.current!,...patch};
        latestProject.current=next;P(next);
    }
    function backFromProjects(){
        const previous=projectReturnTrail.current.pop()||'Overview';
        savedRequest.current++;requestGeneration.current++;Problems([]);Err('');Notice('');Tab(previous);
        window.scrollTo({top:0,behavior:'smooth'});
    }
    function openSavedProjects(purpose:'project'|'reference'='project'){
        ImportPurpose(purpose);navigate('My projects');
        if(tab==='My projects')refreshSavedProjects();
    }
    function openProjectFile(purpose:'project'|'reference'='project'){
        ImportPurpose(purpose);navigate('Open project');
    }
    async function manageSavedProjects(action:'delete'|'restore',items:D[]):Promise<D[]>{
        if(tab!=='My projects'||busy||!items.length)throw new Error('Return to the saved projects list and try again.');
        Busy(true);Err('');Notice('');
        try{
            const removed=await library(action,{items,projectActive});
            // Only update the list after storage commits. Re-reading all interval
            // data for every other saved study can take several seconds.
            const changedIds=new Set(items.map(item=>item.id));
            Saved(previous=>{
                const remaining=previous.filter(record=>!changedIds.has(record.id));
                if(action==='delete')return remaining;
                return [...remaining,...items].sort((a,b)=>(Date.parse(b.date)||0)-(Date.parse(a.date)||0));
            });
            return removed;
        }finally{Busy(false);}
    }
    async function refreshSavedProjects(){
        const generation=++savedRequest.current;SavedStatus('loading');SavedError('');
        try{
            const items=await library('list');
            if(generation!==savedRequest.current)return;
            Saved(items.sort((a:D,b:D)=>(Date.parse(b.date)||0)-(Date.parse(a.date)||0)));SavedStatus('ready');
        }catch(error){
            if(generation!==savedRequest.current)return;
            SavedError('The project list could not be read from this browser. '+String(error));SavedStatus('error');
        }
    }
    function continueStep() { const order = pages(p!), index = order.indexOf(tab); const missing = issuesFor(p!, tab, spec!, formSections); if (missing.length) {
        showIssues(missing);
        return;
    } navigate(order[Math.min(index + 1, order.length - 1)]); }
    function acceptDefault(item: Issue) { const next = useApprovedDefault(p!, item.path); change(next); Problems(problems.filter(x => x.path !== item.path)); Notice('You selected the default: ' + item.label + ' = ' + approvedDefaults[item.path].label + '.'); }
    function mark(path: string) { const solarDownload=['latitude','longitude','utc_offset','tilt','azimuth','loss','weather_year','database','leap_day'].includes(path.split('.')[1]);return { path, required: !solarDownload, invalid: problems.some(x => x.path === path) }; }
    async function validateReview() { if(linkedChanges(p!).some(issue=>issue.status==='pending')){Err('Review the linked input changes: update the data or explicitly keep the previous values before calculating.');document.querySelector('.linkedchanges')?.scrollIntoView({behavior:'smooth',block:'center'});return;} const missing = allIssues(p!, spec!, formSections); if (missing.length) {
        showIssues(missing);
        return;
    } await task(async () => { const before = revision.current; await engine('validate', prepareInputs(p!)); if (before !== revision.current)
        throw new Error('Inputs changed during the check. Check them again.'); Validated(true); Notice('Input checks passed. Confirm the assumptions below, then run.'); }); }
    function editFinance(next:D){
        if(busy||pendingSize||!p)return;
        // Changing an active schedule affects sizing. Report-only assumptions
        // recalculate against the same dispatch, including a chosen Pareto point.
        if(advancedFinance(p)!==advancedFinance(next)&&customFactors(p)){
            change(next);
            return;
        }
        markUnsaved();Validated(false);Confirmed(false);Problems([]);
        latestProject.current=next;
        P(next);
    }
    function annualCustom(k: string) { return (p!.annual_custom_fields || []).includes(k) || p!.years.some((y: D) => y[k] !== p!.years[0][k]); }
    function annualMode(k: string, custom: boolean) { const n = {...p!}; const set = new Set<string>((n.annual_custom_fields || []).concat(yearKeys.filter(f => f !== 'year' && annualCustom(f)))); if (custom)
        set.add(k);
    else {
        set.delete(k);
        n.years = n.years.map((y: D) => ({ ...y, [k]: n.years[0][k] }));
    } n.annual_custom_fields = Array.from(set); change(n); }
    function annualValue(k: string, value: any, index?: number) { const n = {...p!}; n.years = n.years.map((y: D, i: number) => index === undefined || index === i ? { ...y, [k]: value } : y); change(n); }
    function scenarioVariables(index=sensitivityBase){return !spec||!p?[]:availableScenarioVariables(p,spec,formSections,pageNames,yearKeys,labels,index)
        .filter(variable=>advancedFinance(p)||!multiplierTarget(variable.target));}

    function scenarioEdit(i: number, key: string, value: any) { const n = {...p!,scenarios:p!.scenarios.map((row:D,j:number)=>i===j?{...row}:row)}; if(key==='changes')n.scenarios[i]=scenarioWithChanges(p!,p!.scenarios[i],value);else {n.scenarios[i][key]=value;if(key==='budget_mode'&&value==='None')delete n.scenarios[i].run_without_budget;} change(n); }
    function scenarioChange(i: number, j: number, field: string, value: any) { const changes=structuredClone(p!.scenarios[i].changes);changes[j][field]=value;scenarioEdit(i,'changes',changes); }
    function variableSelect(value: string, onChange: (v: string) => void, label: string, index=sensitivityBase) { const vars = scenarioVariables(index); return <label className="field"><span>{label}</span><select aria-label={label} value={value.replace(/^years\.\d+\./, 'years.*.')} onChange={e => onChange(e.target.value)}>{label==='Sensitivity variable'&&<option value="load-only">Load only</option>}{value!=='load-only'&&!vars.some(v => v.target === value.replace(/^years\.\d+\./, 'years.*.')) && <option value={value} disabled>{value?(inactiveInvestmentTarget(p!,value)?'Saved cost assumption · inactive for this estimate':'Unavailable input — choose another'):'Choose a variable'}</option>}{Array.from(new Set(vars.map(v => v.group))).map(g => <optgroup label={String(g)} key={String(g)}>{vars.filter(v => v.group === g).map(v => <option key={v.target} value={v.target}>{v.label}</option>)}</optgroup>)}</select></label>; }
    async function task(fn: () => Promise<void>) { CalculationState(undefined);Logs([]);Busy(true); Err(''); try {
        await fn();
    }
    catch (e) {
        const message = String(e);
        const details = Array.from(message.matchAll(/(?:ValueError|TypeError): ([^\n]+)/g));
        Err(details.at(-1)?.[1] || message);
    }
    finally {
        Busy(false);
    } }
    async function importFile(f?: File) { if (!f)
        return; await task(async () => { FileName('Reading ' + f.name + '…'); const d = await engine('import', { name: f.name }, await f.arrayBuffer()); if (d.project) {
        change(withConfiguration(d.project));
        Notice('Master imported: settings, profiles, annual users and BoQ rates.');
    }
    else {
        const rows = d.profiles.map((r: D) => ({ ...r, profile: r.profile || newProfile }));
        change({ ...p!, profiles: rows, profile_patterns: [], sources: (p!.sources || []).filter((x: D) => x.kind !== 'Profile repetition') });
        Notice(`${rows.length} intervals loaded. Review timestamps and complete any missing inputs.`);
    } FileName(f.name); }); }
    async function repeatProfile(args: D) { await task(async () => { const before = revision.current; const out = await engine('repeat', { project: p, ...args }); if (before !== revision.current)
        throw new Error('Inputs changed during preparation. Repeat the profile again.'); change(out.project); Problems([]); InputPage(0); Notice(`${out.summary.source_rows} source rows repeated into ${out.summary.output_rows} chronological intervals. Review production, prices and grid settings before running.`); }); }
    async function restoreProfile(profile: string) { await task(async () => { const before = revision.current; const out = await engine('restore_pattern', { project: p, profile }); if (before !== revision.current)
        throw new Error('Inputs changed during preparation. Try again.'); change(out); Problems([]); InputPage(0); Notice('Original pattern restored. Edits to the expanded profile have been replaced.'); }); }
    async function run() {
        const missing=allIssues(p!,spec!,formSections);
        if(missing.length){showIssues(missing);return;}
        if(!validated){Tab('Review');Err('Check all inputs before calculating.');return;}
        if(!p?.settings.inputs_reviewed){Err('Review and confirm the inputs before calculating.');return;}
        const requested=structuredClone(p),before=revision.current;
        await task(async()=>{
            Logs([]);
            const calculationStarted=performance.now();
            const computed=await engine('run',{dispatch_limit:100000,project:prepareInputs(requested)});
            recordRunTiming(requested,computed,performance.now()-calculationStarted);
            const out=bindRunResult(computed,requested);
            const frontierIndex=out.results.findIndex((entry:D)=>entry.search?.pareto?.points?.some((point:D)=>point.feasible!==false));
            markUnsaved();Result(out);Selected(selectedFromResult(out));PendingSize(false);Confirmed(false);Scenario(Math.max(frontierIndex,0));Offset(0);TablePage(0);
            const changed=before!==revision.current;
            Dirty(changed);Tab(frontierIndex>=0?'Pareto':isAnalysis(requested)||out.results.some((entry:D)=>entry.budget_variant==='without')?'Compare':'Dashboard');
            window.scrollTo({top:0});
            Notice(changed?'The calculation finished for the previous inputs. Your edits are retained. Recalculate to update the results.':frontierIndex>=0?'':'Calculation complete. Review the sizes and results, then use the selected solution as your base case.');
        });
    }

    function cancel(){
        requestGeneration.current++;resizeGeneration.current++;if(timer.current)clearTimeout(timer.current);
        worker.current?.terminate();worker.current=null;
        for(const item of Object.values(tasks.current) as D[])item.reject(new Error('Calculation cancelled.'));
        tasks.current={};CalculationState(undefined);Busy(false);PendingSize(false);
    }

    function resize(name:string,key:string,value:any){
        if(key==='power')return;
        const next={...selected,[name]:{...selected[name],[key]:value}};
        const inputs=result!.results.find((x:D)=>x.name===name)?.inputs||result!.project;
        if(key==='battery')next[name].power=value===null?null:Number(value)*inputs.settings.c_rate;
        recalculateSelectedSizes(next);
    }
    function inspectScenario(index:number){
        const entry=result?.results?.[index];
        if(!entry||busy||pendingSize)return;
        Scenario(index);Offset(0);TablePage(0);Confirmed(false);
        navigate(entry.search?.pareto?.points?.some((point:D)=>point.feasible!==false)?'Pareto':'Dashboard');
    }
    function choosePareto(point:D){
        if(!result||busy||pendingSize||!resultFreshness(p!,result,selected).fresh)return;
        const entry=result.results[scenario]||result.results[0];
        const same=(sizes:D)=>keys.every(k=>Math.abs(Number(sizes[k]||0)-Number(point.sizes[k]||0))<1e-8);
        const choice=entry.search?.pareto?.points?.find((candidate:D)=>candidate.id===point.id&&same(candidate.sizes));
        if(!choice||choice.feasible===false)return;
        Offset(0);TablePage(0);navigate('Dashboard');
        // A representative (or previously opened point) already has full dispatch.
        if(same(entry.result.sizes))return;
        recalculateSelectedSizes({...selected,[entry.name]:{...entry.result.sizes,...choice.sizes}},true);
    }
    function recalculateSelectedSizes(next:D,fromPareto=false){
        next=Object.fromEntries(Object.entries(next).map(([name,value])=>{
            const sizes=value as D,rate=(result!.results.find((entry:D)=>entry.name===name)?.inputs||result!.project).settings.c_rate;
            return [name,{...sizes,power:blank(sizes.battery)||blank(rate)?null:Number(sizes.battery)*Number(rate)}];
        }));
        const baseResult=result!,requested=structuredClone(p!),before=revision.current;
        // Commit a Pareto choice only after a successful simulation. Manual edits
        // stay live, so a partially typed capacity remains in the input field.
        if(!fromPareto){markUnsaved();Selected(next);}
        PendingSize(true);Confirmed(false);
        const generation=++resizeGeneration.current;
        if(timer.current)clearTimeout(timer.current);
        if(Object.values(next).some((sizes:any)=>Object.values(sizes).some(value=>value===null||value===''||!Number.isFinite(Number(value))||Number(value)<0))){PendingSize(false);Notice('Complete all selected capacities with non-negative numbers to recalculate. Previous results are retained.');return;}
        timer.current=setTimeout(()=>{task(async()=>{
            try{
                const out=await engine('run',{dispatch_limit:100000,project:baseResult.project,overrides:next});
                if(generation!==resizeGeneration.current)return;
                out.results.forEach((entry:D)=>{
                    const previous=baseResult.results.find((x:D)=>x.name===entry.name);
                    entry.suggested_sizes=previous?.suggested_sizes||previous?.result.sizes;
                    if(previous?.search?.pareto){
                        const frontier=previous.search.pareto;
                        const point=frontier.points.find((point:D)=>keys.every(key=>Math.abs(Number(point.sizes[key]||0)-Number(entry.result.sizes[key]||0))<1e-8));
                        entry.search={...previous.search,...entry.search,pareto:{...frontier,selected_id:point?.id??null}};
                    }
                });
                const bound=bindRunResult(out,requested,next);
                if(fromPareto)Selected(next);
                markUnsaved();Result(bound);Dirty(before!==revision.current);
                Notice(before===revision.current?'Selected sizes recalculated. Energy and financial results now use these sizes.':'Inputs changed during the calculation. These results still belong to the previous inputs.');
            }catch(error){
                if(fromPareto&&generation===resizeGeneration.current)Tab('Pareto');
                throw error;
            }finally{if(generation===resizeGeneration.current)PendingSize(false);}
        });},650);
    }

    async function pvgis(){await task(async()=>{
        const request=structuredClone(latestProject.current!),before=revision.current,generation=requestGeneration.current,s=request.settings;
        if(!request.profiles.length)throw new Error('Import a load profile with timestamps first.');
        const absent=['latitude','longitude','utc_offset'].filter(k=>blank(s[k]));
        if(absent.length){showIssues(absent.map(k=>({page:'PVGIS',path:'settings.'+k,label:k==='utc_offset'?'UTC offset (hours)':k,message:'Required to retrieve solar production from PVGIS.'})));Tab('PVGIS');return;}
        const query=new URLSearchParams({lat:String(s.latitude),lon:String(s.longitude),angle:String(s.tilt),aspect:String(s.azimuth),loss:String(s.loss),startyear:String(s.weather_year),raddatabase:s.database});
        const response=await fetch('/api/pvgis?'+query).catch(()=>{
            throw new Error('PVGIS could not be reached. Choose Import or paste or Reuse a project in Solar production.');
        });
        const data=await readPVGIS(response);
        if(generation!==requestGeneration.current)throw new Error('Request cancelled.');
        const next=await engine('pvgis',{project:request,data:data.data,source:data.source});
        if(generation!==requestGeneration.current)throw new Error('Request cancelled.');
        if(before!==revision.current)throw new Error('Inputs changed while production was being retrieved. Your edits are preserved; request production again.');
        change(recordLinkedRefresh(next,'pvgis',request));Notice('PVGIS production updated for the selected location and settings.');
    });}
    async function fx(){await task(async()=>{
        const request=structuredClone(latestProject.current!),before=revision.current,generation=requestGeneration.current;
        const query=new URLSearchParams({base:request.settings.base_currency,target:request.settings.display_currency});
        const response=await fetch('/api/fx?'+query),data=await response.json() as D;
        if(generation!==requestGeneration.current)throw new Error('Request cancelled.');
        if(!response.ok)throw new Error(data.error);
        if(before!==revision.current)throw new Error('Inputs changed while the exchange rate was being retrieved. Your edits are preserved; request the rate again.');
        const next={...request,settings:{...request.settings,fx_rate:data.rate,fx_date:data.date,fx_source:data.source},sources:[...(request.sources||[]),{kind:'ECB',...data}]};
        change(recordLinkedRefresh(next,'fx',request));Notice(`Exchange rate updated: 1 ${data.base} = ${money(data.rate,6)} ${data.target} (${data.date}).`);
    });}
    function restoreViewState(ui:D|undefined,project:D,loadedResult?:D){
        const view=ui||{};
        const safe=(v:any,fallback=0)=>Number.isInteger(v)&&v>=0?v:fallback;
        const index=Math.min(safe(view.scenario),Math.max(0,(loadedResult?.results?.length||1)-1));
        Scenario(index);
        Tab(loadedResult?.results?.[index]?.search?.pareto?.points?.some((point:D)=>point.feasible!==false)?'Pareto':'Overview');
        InputPage(Math.min(safe(view.inputPage),Math.max(0,Math.ceil(project.profiles.length/100)-1)));TablePage(safe(view.tablePage));Offset(safe(view.offset));
        YearGroup(['Demand and users','Prices and revenues','Financial assumptions'].includes(view.yearGroup)?view.yearGroup:'Demand and users');ProfileEditorOpen(view.profileEditorOpen===true);
        if([24,48,168,720].includes(view.windowSize))WindowSize(view.windowSize);
        if(typeof view.chartTitle==='string')ChartTitle(view.chartTitle);
        if(Array.isArray(view.series)&&view.series.every((x:D)=>typeof x.key==='string'&&typeof x.color==='string'&&typeof x.on==='boolean'))Series(dispatchChannels(view.series));
        if(typeof view.newProfile==='string')NewProfile(view.newProfile);
        if(typeof view.templateDate==='string')TemplateDate(view.templateDate);
        if(safe(view.templateCount)>0)TemplateCount(view.templateCount);
        if(typeof view.pasteText==='string')PasteText(view.pasteText);
    }
    function openSnapshot(raw:D,saved=false){
        const restored=restoreSnapshot(raw),project=preserveImportedWorkspace(withConfiguration(restored.project));
        resizeGeneration.current++;savedRequest.current++;if(timer.current)clearTimeout(timer.current);requestGeneration.current++;
        projectReturnTrail.current=[];ProjectActive(true);Err('');
        revision.current++;latestProject.current=project;P(project);Result(restored.result);Selected(restored.selected||{});Dirty(!!restored.result&&!restored.fresh);
        Validated(false);Problems([]);PendingSize(false);Confirmed(false);restoreViewState(restored.ui,project,restored.result);
        if(saved){pendingSave.current=false;SaveState('Saved in this browser');}
        else markUnsaved();
        Notice((restored.upgraded?'Project opened with updated input definitions. Review the update notice. ':'Project opened. ')+(restored.result&&!restored.fresh?'Previous results are retained and marked for recalculation.':'Your inputs and selected sizes are available.'));
    }
    async function openSavedProject(item:D){await task(async()=>{
        const before=revision.current,generation=++requestGeneration.current,purpose=importPurpose;
        const raw=await library('get',{id:item.id});
        if(before!==revision.current||generation!==requestGeneration.current)throw new Error('Opening was cancelled or the project changed. Your current inputs are preserved.');
        if(!raw?.project)throw new Error('This saved project is no longer available. Refresh the list and choose a project again.');
        const restored=restoreSnapshot(raw);
        if(!mayDiscard())return;
        if(purpose==='reference'){await startAnalysis(withConfiguration(restored.project),'Saved project');return;}
        openSnapshot(raw,true);
    });}
    async function applyImportedProject(next:D){await task(async()=>{
        const purpose=importPurpose;
        const project=preserveImportedWorkspace(withConfiguration(next));
        if(!mayDiscard())return;
        if(purpose==='reference'){await startAnalysis(project,'Imported project');return;}
        openSnapshot({project});
        Notice('Imported inputs applied. Review the project before calculating.');
    });}
    async function closeProject(){await task(async()=>{
        if(!mayDiscard())return;
        requestGeneration.current++;resizeGeneration.current++;if(timer.current)clearTimeout(timer.current);PendingSize(false);
        SaveState('');
        pendingSave.current=false;projectReturnTrail.current=[];
        ProjectActive(false);if(projectTemplate.current)P(freshProject(projectTemplate.current));Result(undefined);Selected({});Dirty(false);Tab('Overview');Problems([]);Err('');Notice('');
        window.scrollTo({top:0,behavior:'smooth'});
    });}
    async function newProject(){await task(async()=>{
        const before=revision.current,generation=++requestGeneration.current;
        const response=await fetch('/defaults.json');if(!response.ok)throw new Error('The new-project template could not be loaded.');const defaults=await response.json() as D;
        if(before!==revision.current||generation!==requestGeneration.current)throw new Error('The project changed while a new study was being prepared. Your edits are preserved; try again.');
        if(!mayDiscard())return;
        openSnapshot({project:freshProject(defaults)});Tab('Project guide');Notice('New project ready.');
    });}
    function saveSnapshot(){
        if(!projectActive||busy||pendingSize||saving.current)return;
        SaveName(String(p!.settings.name||''));
        saveDialog.current?.showModal();
    }
    async function confirmSave(){
        const label=saveName.trim();
        if(!projectActive||!saveDialog.current?.open||!label||busy||pendingSize||saving.current)return;
        saving.current=true;
        saveDialog.current?.close();
        try{
            await task(async()=>{
                const before=revision.current,sizing=resizeGeneration.current,original=p!;
                const project={...original,settings:{...original.settings,name:label}};
                try{
                    await library('save',{...makeSnapshot(project,result,selected,currentUI),id:crypto.randomUUID(),label,date:new Date().toISOString()});
                }catch{
                    throw new Error('The project could not be saved in this browser. Download the project or free up space and try again.');
                }
                if(before===revision.current&&sizing===resizeGeneration.current&&latestProject.current===original){
                    latestProject.current=project;P(project);
                    pendingSave.current=false;SaveState('Saved in this browser');
                }
                Notice('Saved “'+label+'” in this browser.');
                if(tab==='My projects')await refreshSavedProjects();
            });
        }finally{saving.current=false;}
    }
    async function importJSON(file?:File,asReference=false){if(!file)return;await task(async()=>{
        const before=revision.current,generation=++requestGeneration.current;
        const data=JSON.parse(await file.text()),project=data.project||data;
        if(before!==revision.current||generation!==requestGeneration.current)throw new Error('The current project changed while the file was being read. Open the file again to apply it.');
        if(project.version!==2)throw new Error('Choose an Engreen project or run JSON. Use the Excel importer for spreadsheet inputs.');
        const raw=data.results?{project,result:data}:data.project?data:{project:data};
        restoreSnapshot(raw);
        if(!mayDiscard())return;
        if(asReference){await startAnalysis(withConfiguration(project),file.name);return;}
        openSnapshot(raw);
    });}
    async function startAnalysis(reference:D=p!,source='Current base case'){
        const canUseResult=result&&resultFreshness(reference,result,selected).fresh;
        const independent=canUseResult?promoteSelectedScenario(result!,result!.results[scenario]?.name||result!.results[0].name,reference.settings.name):structuredClone(reference);delete independent.analysis_workspace;
        if(reference.financial_analysis)independent.financial_analysis=structuredClone(reference.financial_analysis);
        if(canUseResult&&reference.boq_document)independent.boq_document=structuredClone(reference.boq_document);
        if(canUseResult)independent.scenarios.push(...structuredClone(reference.scenarios.filter((item:D)=>![true,1,'TRUE','True','Yes'].includes(item.enabled))));
        const missing=allIssues(independent,spec!,formSections);
        if(missing.length){change(independent);Result(undefined);Selected({});Tab('Review');showIssues(missing);Notice('Complete this reference project first. Then open Scenarios & sensitivity to create its working copy.');return;}
        resizeGeneration.current++;if(timer.current)clearTimeout(timer.current);change(beginAnalysis(independent,source,{optimizationSource:reference}));Result(undefined);Selected({});Tab('Scenarios');SensitivityTarget('');
        Notice('Scenario workspace created from '+(independent.settings.name||'your project')+'. The workspace includes a copy of the reference inputs.');
    }
    async function returnToReference(){await task(async()=>{
        const reference=p!.analysis_workspace?.reference_project;if(!reference)return;
        if(!mayDiscard())return;
        resizeGeneration.current++;if(timer.current)clearTimeout(timer.current);change(structuredClone(reference));Result(undefined);Selected({});Scenario(0);Tab('Overview');Notice('Returned to the reference project. Use Save as to keep a separate copy.');
    });}
    async function adoptSolution(name:string,warning?:D){await task(async()=>{
        if(!resultFreshness(p!,result!,selected).fresh)throw new Error('Recalculate the current inputs and sizes before choosing a base case.');
        if(!mayDiscard())return;
        const next=promoteSelectedScenario(result!,name);
        if(latestProject.current?.financial_analysis)next.financial_analysis=structuredClone(latestProject.current.financial_analysis);
        if(p!.boq_document)next.boq_document=structuredClone(p!.boq_document);
        if(warning){
            next.settings=applyAlternative(next.settings,warning.key,warning.proposed,warning.start_year||1);
            next.sources.push({kind:'Dispatch order changed',previous:warning.current,proposed:warning.proposed,first_year:warning.first_year,start_year:warning.start_year||1});
        }
        const before=revision.current;
        const calculation=prepareInputs({...next,settings:{...next.settings,inputs_reviewed:true}});
        const out=await engine('run',{dispatch_limit:100000,project:calculation});
        if(before!==revision.current)throw new Error('The study changed while this solution was being prepared. Your edits are preserved; choose it again.');
        change(next);const bound=bindRunResult(out,next);Result(bound);Selected(selectedFromResult(bound));Dirty(false);PendingSize(false);Confirmed(true);Scenario(0);Offset(0);TablePage(0);Tab('Dashboard');
        Notice('The selected solution is now the base project. Use Save as to keep this base project.');
    });}

    function replayPayload(entry:D,year:number){
        return dispatchPayload(result!.project,entry,year,result!.dispatch_window);
    }
    async function loadDispatch(entry:D,year:number){
        const original=result!;
        await task(async()=>{
            const slice=await engine('dispatch_year',replayPayload(entry,year));
            if(latestResult.current!==original)return;
            Result({...original,dispatch_window:{...original.dispatch_window,scenario:entry.name,year},results:original.results.map((e:D)=>({...e,result:{...e.result,dispatch:e.name===entry.name?slice.dispatch:[]}}))});
            Offset(0);TablePage(0);
        });
    }
    function exportCash(){return exportAnnual('finance')}
    async function exportGlobal(){
        if(!result)return;
        const entry=result.results[scenario]||result.results[0];
        await task(async()=>{
            const data=await engine('global_report',globalPayload(result.project,entry));
            download(exportName(p!,'Global results', 'xlsx',entry.name),data,'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
        });
    }
    async function exportPareto(){
        if(!result||!p||busy||pendingSize||dirty||!freshness.fresh)return;
        const entry=result.results[scenario]||result.results[0];
        const generation=requestGeneration.current;
        await task(async()=>{
            let archiveLabel='';
            const check=()=>{if(generation!==requestGeneration.current)throw new Error('Export cancelled.');};
            const files=paretoFiles(p,result.project,entry,(action,payload)=>{
                check();
                return engine(action,{...payload,archiveLabel});
            },label=>{check();archiveLabel=label;});
            const archive=await paretoArchive(files);
            check();
            download(exportName(p,'Pareto results','zip',entry.name),archive,'application/zip');
        });
    }
    async function exportAnnual(kind:ReportKind){
        if(!result)return;
        const entry=result.results[scenario]||result.results[0];
        await task(async()=>{
            const run=kind==='combined'?combinedRun(p!,result.project,entry):
                {...compactRun(result.project,entry),financial_kpis:selectedKpis(p!)};
            const out=kind==='finance'?await engine('cash_flow_export',{run}):await engine('annual_report',{run,kind});
            download(exportName(p!,filenames[kind],'xlsx',entry.name),workbookBytes(out),'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
        });
    }
    async function exportArchive(){
        if(!result?.dispatch_window)return;
        const entry=result.results[scenario]||result.results[0];
        await task(async()=>{
            try{
                const run=combinedRun(p!,result.project,entry);
                const summary=await engine('annual_report',{run,kind:'combined'});
                const date=new Date();
                const archive=await dispatchArchive(entry.result.annual,workbookBytes(summary),async(year,i,total)=>{
                    Notice('Preparing dispatch workbook '+i+' of '+total+' · year '+year);
                    return workbookBytes(await engine('dispatch_export',replayPayload(entry,year)));
                },{project:p!,scenario:entry.name,date});
                download(exportName(p!,'Annual and dispatch','zip',entry.name,date),archive,'application/zip');
            }finally{Notice('')}
        });
    }
    async function exportResults() { await task(async () => { const out = await engine('export', runForDownload(result!,p!)); download(exportName(p!,'Results','xlsx',runScope(result!)), Uint8Array.from(atob(out.xlsx), c => c.charCodeAt(0)), 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'); }); }
    async function exportDispatch() {
        if(!result)return;
        const entry=result.results[scenario]||result.results[0];
        await task(async()=>{
            const out=await engine('dispatch_export',result.dispatch_window?replayPayload(entry,result.dispatch_window.year):{result:{version:result.version,project:{settings:result.project?.settings},results:[{name:entry.name,inputs:{settings:(entry.inputs||result.project).settings},result:{dispatch:entry.result.dispatch}}]},scenario:entry.name});
            download(exportName(p!,result.dispatch_window?'Dispatch year '+result.dispatch_window.year:'Dispatch','xlsx',entry.name),Uint8Array.from(atob(out.xlsx),c=>c.charCodeAt(0)),'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
            Notice('Dispatch Excel downloaded: numeric columns, units, filters and print layout. The Guide sheet explains each field.');
        });
    }
    function openBudget(){
        const entry=result?.results[scenario]||result?.results[0];
        const index=isAnalysis(p!)?Math.max(0,p!.scenarios.findIndex((item:D)=>item.name===(entry?.budget_parent||entry?.case?.name||entry?.name))):0;
        navigate(isAnalysis(p!)?'Scenarios':'Project');FocusPath(`scenarios.${index}.budget_mode`);
    }
    function openBau(){navigate(p!.settings.use_bau?'BAU':'Project');FocusPath(p!.settings.use_bau?'':'settings.use_bau');}
    async function openCode(name: string) { CodeFile(name); try {
        const r = await fetch('/' + name);
        if (!r.ok)
            throw new Error('Code file unavailable.');
        Code(await r.text());
    }
    catch (e) {
        Err(String(e));
    } }
    function group(name:string,only=''){
        const all=(Object.values(spec!.groups) as any[][]).flat();
        const unifiedReserve=name==='Supply'&&hasProjectReserveComponents(p!);
        const visibleInput=(key:string)=>!['diesel_charge_battery','diesel_charge_target'].includes(key)&&relevantSetting(p!,key)&&!['dispatch_order','outage_dispatch_order','distribution_loss'].includes(key)&&!(name==='Energy prices'&&['display_currency','fx_rate','fx_date','fx_source'].includes(key))&&!(unifiedReserve&&['reserve','startup_hours','reserve_design_enforced','reserve_extra_power_kW','reserve_coverage_pct'].includes(key))&&!(name==='Grid & outages'&&key==='grid_mode')&&!(name==='Energy prices'&&key==='prices');
        const renderSection=([title,fields]:[string,string[]])=><section className="inputgroup" key={title}><h2>{title}</h2><div className="formgrid">{fields.map(key=>all.find(row=>row[0]===key)).filter(row=>row&&visibleInput(row[0])).map(row=>{
            const [key,,rawLabel,type,rawHelp,options]=row,display=settingDisplay(key,type,inputCurrency(p!,'settings.'+key));
            const label=key==='limit_priority_unserved'?'Limit unserved critical energy (ENS)':key==='priority_unserved_pct'?'Maximum unserved critical energy':rawLabel;
            const help=key==='limit_priority_unserved'||key==='priority_unserved_pct'?'Optional constraint, OFF by default. Critical demand is already part of the total load profile, not additional load. When disabled, any critical ENS is reported and financially penalized but does not itself make the design infeasible. Enable only if you want to set your own maximum percentage (0% means no critical ENS allowed). Other explicitly enabled technical constraints remain independent.':rawHelp;
            if(key==='elite'&&p!.settings.objective==='Multi-objective')return null;
            if(key==='step')return <div className="field" key={key}><label htmlFor={fieldId('settings.step')}>Interval duration <span className="required">*</span></label><select id={fieldId('settings.step')} aria-label="Interval duration" value={p!.settings.step??''} onChange={event=>{setting('step',Number(event.target.value));if(p!.profiles.length)Notice('Interval duration changed. Existing dates and load values are retained. Check their spacing before running; changing this setting does not resample the data.');}}><option value="" disabled>Choose an interval duration</option><option value={.25}>15 minutes</option><option value={.5}>30 minutes</option><option value={1}>60 minutes</option></select><small>An imported calendar can set this automatically. A full non-leap year has 35,040, 17,520 or 8,760 intervals respectively.</small></div>;
            if(key==='objective')return p!.settings.study==='Optimize'?<ObjectiveSelection key={key} project={p!} onChange={objectiveChange} disabled={busy} onBau={openBau}/>:null;
            if(['limit_unserved','limit_priority_unserved','diesel_charge_battery','reserve_design_enforced'].includes(key))return <div className="field" key={key}><div className="field-heading"><label className="toggle" htmlFor={fieldId('settings.'+key)}><input aria-label={label} id={fieldId('settings.'+key)} type="checkbox" checked={operatingValue(p!.settings,key)===true} onChange={e=>setting(key,e.target.checked)}/>{label}</label><InfoPopover title={label}>{help}</InfoPopover></div></div>;
            const inputType=type==='bool'?'bool':type==='date'?'date':options?'text':['text','ISO code','choice'].includes(type)?'text':'number';
            const text=preliminary(p!)&&key==='grant_other'?'Upfront grant on Other initial costs and items assigned to Project. Each component grant covers its base cost and the items assigned to it. This reduces net initial investment without reducing gross costs or budgets.':preliminary(p!)&&key==='community_contribution'?'Additional upfront funding in the cost currency. Net initial investment = gross estimated CAPEX minus all grants minus this contribution. Total funding cannot exceed the investment.':key==='startup_hours'?'Actual delay: '+(Number(p!.settings.startup_hours||0)*60).toLocaleString('en-GB',{maximumFractionDigits:3})+' minutes. The interval is split at the exact end of startup; no rounding to the time step. Load and PV power are constant within each input interval.':key==='base_currency'?'All cash flows and budgets are compared in this calculation currency. Inputs use it unless you assign another currency to a category in Prices & funding. Changing this code does not rewrite existing amounts.':help;
            const visibleOptions=key==='search_method'&&p!.settings.objective==='Multi-objective'?options.filter((option:string)=>option!=='Fast search'):options;
            return <Field disabled={type.includes('currency')&&!/^[A-Z]{3}$/.test(p!.settings.base_currency||'')} {...mark('settings.'+key)} key={key} label={key==='rte'?'BESS round-trip efficiency':key==='base_currency'?'Calculation currency':label} value={displayed(operatingValue(p!.settings,key),display.scale)} change={(value:any)=>setting(key,stored(value,display.scale))} type={inputType} unit={display.unit} help={settingHelp(key,text,p!)} options={visibleOptions||(type==='bool'?[true,false]:undefined)}/>;
        })}</div></section>;
        const sections=formSections[name].filter(([title]:[string,string[]])=>only?title===only:!(name==='Project'&&title==='Calculation currency')).filter(([,fields]:[string,string[]])=>fields.some(visibleInput));
        // Each technical field occurs once. Validation links can open its details
        // ancestor automatically, even when Basic view is selected.
        const splitSections=(items:[string,string[]][])=>{
            const partition=(fold:boolean)=>items.map(([title,fields])=>[title,fields.filter(k=>visibleInput(k)&&isTechnicalInput(k,inputView.view)===fold)] as [string,string[]]).filter(([,fields])=>fields.length);
            const extra=partition(true),keys=extra.flatMap(([,fields])=>fields);
            return <>{partition(false).map(renderSection)}{keys.length>0&&<TechnicalSettings
              key={name} count={keys.length} missing={keys.some(k=>!isFoldedInput(p!.settings,k,inputView.view))}>
              {extra.map(renderSection)}
            </TechnicalSettings>}</>;
        };
        if(name==='PVGIS'){
            const solar=solarInputStatus(p!),inputs=sections.filter(([title]:[string,string[]])=>title==='Solar input'),retrieval=sections.filter(([title]:[string,string[]])=>title!=='Solar input');
            const retrieve=<>{splitSections(retrieval)}<button className="primary" onClick={pvgis} disabled={busy}>Retrieve and apply PVGIS production</button></>;
            return <section id={fieldId('pvgis-production')} tabIndex={-1}><h2>Solar production</h2>
              <SolarProfileInput project={p!} busy={busy} callWorker={engine} download={download}
                savedProjects={async()=>(await library('list')).sort((a:D,b:D)=>(Date.parse(b.date)||0)-(Date.parse(a.date)||0))}
                onApply={next=>{change(next);Err('');Notice('Solar profile applied. Load and operating assumptions are unchanged.');}}>
                <HelpNote title="Match the original load calendar">Solar data must represent the same dates and interval starts as the load. Relabelling an October-to-September load series as January-to-December without reordering changes its seasonal pairing with PV. After correcting dates, supply a matching production series or retrieve it from PVGIS.</HelpNote>{solar.complete?<><p className="notice"><b>Supplied solar series ready.</b> {solar.intervals.toLocaleString('en-GB')} intervals use {solar.mode==='AC factor'?'AC production factors':'irradiance and the selected performance ratio'}. {solar.fromPVGIS?'PVGIS provenance is retained.':'The imported source is retained; PVGIS is optional.'} You can continue using these values.</p>{solar.mode==='Irradiance'?inputs.map(renderSection):<details><summary>Review supplied solar input type</summary>{inputs.map(renderSection)}</details>}<details><summary>Replace this series with PVGIS production</summary><p>Retrieving production replaces the current solar series for the load calendar. The downloaded AC series already includes the selected system losses.</p>{retrieve}</details></>:<><p>Retrieve a series for the load calendar below, or use one of the offline options above.</p>{inputs.map(renderSection)}{retrieve}</>}
              </SolarProfileInput>
            </section>;
        }
        return <>{name==='Energy prices'&&p!.settings.system!=='Off-grid'&&<label className="toggle"><input type="checkbox" checked={p!.settings.prices==='Constant'} onChange={event=>setting('prices',event.target.checked?'Constant':'Profile')}/>Use constant energy prices</label>}{name==='Grid & outages'&&<><label className="toggle"><input type="checkbox" checked={p!.settings.grid_mode==='Always available'} onChange={event=>setting('grid_mode',event.target.checked?'Always available':'')}/>Grid always available (no blackouts)</label>{p!.settings.grid_mode!=='Always available'&&<Field {...mark('settings.grid_mode')} label="Blackout input" value={p!.settings.grid_mode} options={['Random','Profile']} help="Random generates outages from the hours and period you enter. Profile uses your availability calendar." change={(value:string)=>setting('grid_mode',value)}/>}</>}{splitSections(sections)}{name==='Energy prices'&&componentGrants()}{name==='Energy prices'&&<CurrencySetup project={p!} onChange={change} disabled={busy} onFetchReportingRate={fx}/>}{name==='Grid & outages'&&p!.settings.grid_mode==='Random'&&!isAnalysis(p!)&&<Field {...mark('scenarios.0.outage_hours')} label="Blackout hours per period" value={p!.scenarios[0].outage_hours} unit="hours" help="Applies to the base case. Each scenario can change this later." change={(value:number)=>scenarioEdit(0,'outage_hours',value)}/>}{name==='Grid & outages'&&scenarioProfileFields(p!).includes('grid_available')&&<ProfileSeries scope="grid" project={p!} change={change} callWorker={engine} busy={busy} page={inputPage} onPage={InputPage} problems={problems} onMessage={Notice}/>} {name==='Energy prices'&&scenarioProfileFields(p!).includes('grid_price')&&<ProfileSeries scope="prices" project={p!} change={change} callWorker={engine} busy={busy} page={inputPage} onPage={InputPage} problems={problems} onMessage={Notice}/>}</>;
    }
    function budgetPriority(){
        const {study, objective, budget_policy} = p!.settings;
        if(study!=='Optimize')return null;
        const constrained=p!.scenarios.some((row:D)=>row.enabled && ['Shared','Separate'].includes(row.budget_mode));
        const options=objective==='Multi-objective'?['Best objective']:['Best objective','Use available budget'];
        // A validation issue can expose an incompatible setting on older saved studies.
        if((!constrained || objective==='Multi-objective') && !problems.some(x=>x.path==='settings.budget_policy'))return null;
        return <div className="formgrid"><Field {...mark('settings.budget_policy')}
          label="How to use the budget" value={budget_policy||'Best objective'} options={options}
          disabled={busy} change={(value:string)=>setting('budget_policy',value)} help={<BudgetPolicyHelp/>}/></div>;
    }
    function renderAnnualFields(fields:string[]){
        if(!p||!spec)return null;
        return <div className="annualfields">{fields.filter(k=>yearEnabled(p,k)&&!(k.startsWith('diesel_')&&!potential(p,'diesel'))&&(k!=='revenue_multiplier'||featureEnabled(p,'demand_categories')&&p.settings.revenue_mode==='Retail and export')).map(k=>{if(k==='component_factors')return <ComponentFactors key={k} project={p} busy={busy} change={change}/>;const custom=annualCustom(k), label=k==='discount'?'WACC / discount rate':k==='grid_factor'?'Grid purchase multiplier':k==='export_factor'?'Export price multiplier':k==='unserved_factor'?'Unserved energy cost multiplier':k==='revenue_multiplier'?'Sales tariff multiplier':k === 'capacity_revenue' ? 'Additional annual revenue' : spec.year_columns[yearKeys.indexOf(k)], help = k==='revenue_multiplier'?'Multiplies the base sales tariff for this year only. It leaves connection fees, grid costs and inflation unchanged.': k === 'profile' ? 'Use the same supplied profile every year, or select a different profile for specific years.' : k === 'discount' ? 'Annual discount rate in percent. A constant value still compounds over the economic horizon.' : k.endsWith('_factor') ? 'Multiplier relative to the base input: 1 = unchanged; 1.10 = 10% above the base value.' : k.endsWith('_share') ? 'Percentage of total demand allocated to this category. The three shares must sum to 100%.' : k === 'diesel_yield' ? 'Electrical kWh produced per litre of diesel.' : k === 'capacity_revenue' ? 'Annual payment in '+(inputCurrency(p,'years.*.capacity_revenue')||'the selected revenue currency')+', separate from electricity sales. Enter only confirmed payments.' : k==='diesel_price'?'Price in '+(inputCurrency(p,'years.*.diesel_price')||'the chosen input currency')+' per litre. Change the fuel currency in Prices & funding.':'Same value in every economic year unless custom values are enabled.'; return <div className="annualitem" key={k}><div className="annualhead"><h3>{label}</h3>{(advancedFinance(p)||custom)&&<label className="toggle"><input aria-label={'Set values by year: ' + label} type="checkbox" checked={custom} onChange={e => annualMode(k, e.target.checked)}/>Set values by year</label>}</div>{!custom ? <Field unit={annualUnit(k,inputCurrency(p,'years.*.'+k)||'Choose calculation currency')} disabled={annualUnit(k,'currency').includes('currency')&&!/^[A-Z]{3}$/.test(p.settings.base_currency||'')} {...mark('years.all.' + k)} label={label + ' — all years'} type={k === 'profile' ? 'text' : 'number'} value={k==='revenue_multiplier'&&p.years[0][k]===undefined?1:p.years[0][k]} help={help} change={(v: any) => annualValue(k, v)}/> : <><p className="customnote">Custom annual values. Switching this off will apply the Year 1 value to all years.</p><div className="yearvalues">{p.years.map((y: D, i: number) => <Field unit={annualUnit(k,inputCurrency(p,'years.*.'+k)||'Choose calculation currency')} disabled={annualUnit(k,'currency').includes('currency')&&!/^[A-Z]{3}$/.test(p.settings.base_currency||'')} {...mark('years.' + i + '.' + k)} key={i} label={'Year ' + y.year + ' ' + label} type={k === 'profile' ? 'text' : 'number'} value={k==='revenue_multiplier'&&y[k]===undefined?1:y[k]} change={(v: any) => annualValue(k, v, i)}/>)}</div></>}</div>; })}</div>;
    }
    function budgetFields(index:number){
        const item=p!.scenarios[index],context=resolveScenarioInputs(p!,item);
        return <BudgetInputs item={item} index={index} currency={inputCurrency(context,'scenarios.*.total_budget')} study={context.settings.study} hasPV={componentSelected(context,'pv')} hasBESS={componentSelected(context,'battery')} disabled={busy} problems={problems} onChange={(key,value)=>scenarioEdit(index,key,value)} onCurrency={()=>{navigate('Project');FocusPath('settings.base_currency');}}/>;
    }
    function componentGrants(){
        const basis:D={pv:'PV modules, supporting structure, solar equipment and PV spare parts (BoQ 21, 22, 23, 75)',battery:'Battery management and storage energy (BoQ 24, 25)',power:'Separate PCS / battery power equipment (BoQ 30)',diesel:'Diesel generator (BoQ 28)',grid:'Distribution planning, network and last-mile connections (BoQ subtotals 46, 60, 70)'};
        const grantName:D={pv:'Solar PV',battery:'BESS storage',power:'PCS / battery power',diesel:'Diesel generator',grid:'Distribution network and connections'};
        if(preliminary(p!)){for(const k of keys)basis[k]='Base cost plus active items assigned to this component';grantName.grid='Grid connection and distribution';}
        return <section className="inputgroup"><h2>Grants by component</h2><HelpNote title="Grants by component" label="Cost bases and funding example">Enter a separate upfront grant percentage for each included component. For example, 30% on a PV cost of 10,000 {p!.settings.base_currency||'cost-currency units'} provides 3,000 toward the initial investment. Enter 0 for no grant.</HelpNote><div className="tablewrap"><table><thead><tr><th>Component</th><th>Grant %</th><th>Gross cost covered</th></tr></thead><tbody>{keys.filter(k=>k==='grid'?(preliminary(p!)?distributionCostIncluded(p!):featureEnabled(p!,'distribution')):componentSelected(p!,k)).map(k=><tr key={k}><th>{grantName[k]}</th><td><input id={fieldId('components.'+k+'.grant')} aria-label={grantName[k]+' grant %'} aria-invalid={problems.some(x=>x.path==='components.'+k+'.grant')} type="number" min="0" max="100" step="any" value={p!.components[k].grant??''} onChange={event=>change({...p!,components:{...p!.components,[k]:{...p!.components[k],grant:event.target.value===''?null:Number(event.target.value)}}})}/></td><td className="wrap">{basis[k]}</td></tr>)}</tbody></table></div><HelpNote title="How grants affect costs and budgets" label="How funding changes the investment">Component grants and the grant on remaining project costs use separate cost bases. Net initial investment = gross CAPEX minus all grants minus the community contribution. Grants do not reduce gross equipment prices, O&M bases or investment-budget consumption. BAU is a baseline with its own initial CAPEX; these are grants for the proposed project.</HelpNote></section>;
    }
    function lifecycleTable(scope:string){return <><h3>{scope==='components'?'Project components':'Baseline components'}</h3><HelpNote title="Operating and lifecycle costs">Percentages refer to gross component costs. O&amp;M is an annual cost. Replacement cost is incurred in the selected economic year; a zero replacement year means no planned replacement. Residual value is recognized at the end of the economic horizon.</HelpNote><div className="tablewrap"><table><thead><tr><th>Component</th>{['O&M % / year','Replacement year','Replacement %','Residual %'].map(label=><th key={label}>{label}{label==='Size step'&&<InfoPopover title="Size step">Allowed sizes are minimum + n × step. For minimum 0, maximum 5 and step 2, the model tests 0, 2 and 4; it never rounds above the maximum. C-rate derives PCS power from each allowed BESS energy size. Budgets further restrict affordable combinations.</InfoPopover>}{label==='Maximum'&&<InfoPopover title="Technical maximum">Enter the maximum physical capacity in the component unit, not a monetary budget. Spending limits are entered separately. This maximum applies to every search. When reference sizes are retained, an optimized maximum limits NEW additional capacity; the installed total also includes retained reference equipment.</InfoPopover>}</th>)}</tr></thead><tbody>{keys.filter(key=>componentSelected(p!,key,scope)).map(key=><tr key={key}><th>{labels[key]}</th>{['om','replacement_year','replacement_pct','residual'].map(field=><td key={field}><input id={fieldId(`${scope}.${key}.${field}`)} aria-label={`${scope==='components'?'Project':'BAU'} ${labels[key]} ${field}`} aria-invalid={problems.some(x=>x.path===`${scope}.${key}.${field}`)} type="number" min="0" step="any" value={p![scope][key][field]??''} onChange={e=>change({...p!,[scope]:{...p![scope],[key]:{...p![scope][key],[field]:e.target.value===''?null:Number(e.target.value)}}})}/></td>)}</tr>)}</tbody></table></div></>;}

    if (!p || !spec)
        return <main>{err?<><h1>Engreen could not load</h1><p role="alert">{err}</p><p>Your saved projects have not been opened or replaced.</p></>:'Loading Engreen…'}</main>;
    if(tab==='Project guide'&&projectActive)return <ProjectGuide busy={busy} notice={notice} error={err} onHome={closeProject} onContinue={()=>navigate('Project')}/>;
    const rawChosen=result?.results[scenario]||result?.results[0],chosen=rawChosen?reportingEntry(rawChosen,rawChosen.inputs?.settings||result?.project?.settings):undefined,r=chosen?.result,resolved=chosen?.inputs||result?.project,currency=resolved?.settings.base_currency||p.settings.base_currency;
    const kpis=selectedKpis(p);
    const headlineKpis=tab==='Business Plan'?kpis.filter(k=>!['irr','npv','payback','lcoe','capex','net_capex'].includes(k)):kpis;
    const benefit=chosen&&kpis.includes('npv')?incrementalNpv(chosen):null;
    const visibleNavigation=navigation.map(group=>({...group,items:group.items.filter(name=>pages(p).includes(name))})).filter(group=>group.items.length);
    const inResults=resultPages.includes(tab);
    const hasFrontier=!!chosen?.search?.pareto?.points?.some((point:D)=>point.feasible!==false);
    const resultLanding=hasFrontier?'Pareto':'Dashboard';
    const resultKey=tab==='BoQ'?'Business Plan':tab==='Warnings'||tab==='Executive Summary'?'Dashboard':tab;
    const displayedSizes=r?.total_sizes||r?.sizes||{};
    const annualProfiles=annualCoverage.length>0&&annualCoverage.every(row=>row.ok);
    const loadProfileFields=scenarioProfileFields(p).filter(key=>loadColumns.includes(key));
    const browsingProjects=['My projects','Open project'].includes(tab),showProject=projectActive&&!browsingProjects;
    const returnTab=projectReturnTrail.current.at(-1)||'Overview';
    const backLabel='Back to '+(returnTab==='Overview'?(projectActive?'project overview':'home'):(pageNames[returnTab]||returnTab).toLowerCase());
    return <div className="app"><aside>
      <a className="brand" href="#" aria-disabled={busy} onClick={event=>{event.preventDefault();if(busy)return;if(projectActive)closeProject();else navigate('Overview');}}><span className="logo"><img src="/engreen-reference.png" alt="Engreen logo"/></span><b>Engreen</b><small>ENERGY STUDIO</small></a>
      <div className="workspace-label">{projectActive?(isAnalysis(p)?'Scenario workspace':'Base project'):'Welcome'}</div>
      <button className={!projectActive&&tab==='Overview'?'active':''} disabled={busy} onClick={()=>projectActive?closeProject():navigate('Overview')}>Home</button>
      {projectActive&&<>
        <button className={tab==='Overview'?'active':''} onClick={()=>navigate('Overview')}>Project overview</button>
        {boqWorkbookEnabled(p)&&<button aria-haspopup="dialog" disabled={busy||pendingSize} onClick={openBoq}>BoQ workbook</button>}
        {visibleNavigation.map(group=><details className="navsection" key={group.title} open={group.items.includes(tab)}><summary>{group.title}</summary>{group.items.map(name=><button key={name} className={tab===name?'active':''} onClick={()=>navigate(name)}>{pageNames[name]||name}</button>)}</details>)}
        {result&&<button type="button" className={inResults?'active':''} disabled={busy||pendingSize} onClick={()=>navigate(resultLanding)}>Results</button>}
        <div className="analysis-nav"><span>Explore a configured project</span><button className={tab==='Scenarios'?'active':''} onClick={()=>navigate('Scenarios')}>Scenarios & sensitivity</button>{isAnalysis(p)&&<button className={tab==='Shared inputs'?'active':''} onClick={()=>navigate('Shared inputs')}>Shared inputs & profiles</button>}{isAnalysis(p)&&<button className={tab==='Compare'?'active':''} onClick={()=>navigate('Compare')}>Compare results</button>}</div>
      </>}
      <details className="navsection" open={!projectActive||['Open project','My projects','About the tool','Code & methodology'].includes(tab)}><summary>Projects & help</summary>
        <button disabled={busy} className={tab==='My projects'?'active':''} onClick={()=>openSavedProjects()}>Open saved project</button>
        <button disabled={busy} className={tab==='Open project'?'active':''} onClick={()=>openProjectFile()}>Import a project file</button>
        {['About the tool','Code & methodology'].map(name=><button key={name} className={tab===name?'active':''} onClick={()=>{navigate(name);if(name==='Code & methodology')openCode(codeFile);}}>{name}</button>)}
      </details>
    </aside><main>{!(tab==='Overview'&&!projectActive)&&<header><div>
      <span className="eyebrow">Engreen{showProject?' / '+p.settings.system.toUpperCase():' / ENERGY STUDIO'}</span>
      <h1>{tab==='Overview'&&!projectActive?'Start your energy study':pageNames[tab]||tab}</h1>
      {showProject?<><p>{p.settings.name||'New project'} · {p.settings.life} economic years · {p.profiles.length.toLocaleString('en-GB')} profile intervals</p><span className={'save-state'+(saveState.includes('could not')?' save-error':'')} role="status">{saveState}</span></>:<p>{tab==='My projects'?'Choose the project you want to open.':tab==='Open project'?'Bring an Engreen project or compatible Excel inputs.':'Build, calculate and compare an energy system.'}</p>}
    </div>{showProject&&<div className="actions"><button disabled={busy||pendingSize} onClick={saveSnapshot} aria-haspopup="dialog">Save as…</button><button onClick={()=>download(exportName(p,'Project','json'),JSON.stringify(makeSnapshot(p,freshness.fresh&&!pendingSize?result:undefined,selected,currentUI)))}>Download project</button><button className="primary" onClick={()=>navigate('Review')} disabled={busy||pendingSize}>Review & run</button></div>}</header>}
 {showProject&&(p.update_history||[]).filter((update:D)=>update.pending).map((update:D)=><section className="card update-notice" role="status" key={update.id}><h2>{update.title}</h2><p>{update.message}</p><div className="tablewrap"><table><thead><tr><th>Setting or rule</th><th>Before</th><th>After update</th></tr></thead><tbody>{update.changes.map((item:D,i:number)=><tr key={i}><th>{item.label}</th><td>{String(item.before)}</td><td>{String(item.after)}</td></tr>)}</tbody></table></div><p>The stored version is unchanged. Use Save as to keep the updated project in this browser or Download project for a portable copy.</p><div className="actions"><button onClick={()=>navigate(update.page||'Supply')}>{update.reviewLabel||'Review operating rules'}</button><button onClick={()=>change(acknowledgeUpdate(p,update.id))}>I have read these changes</button></div></section>)}
 {projectActive&&<dialog ref={saveDialog} className="saved-projects-dialog" aria-labelledby="save-project-title">
   <form onSubmit={event=>{event.preventDefault();void confirmSave();}}>
     <h2 id="save-project-title">Save project as</h2>
     <p>Create one copy in this browser. Existing versions stay unchanged.</p>
     <label className="field"><span>Project name</span><input autoFocus required autoComplete="off" value={saveName} onChange={event=>SaveName(event.target.value)} onFocus={event=>event.currentTarget.select()}/></label>
     <div className="saved-projects-buttons">
       <button type="button" onClick={()=>saveDialog.current?.close()}>Cancel</button>
       <button type="submit" className="primary" disabled={!saveName.trim()||busy||pendingSize}>Save</button>
     </div>
   </form>
 </dialog>}
 {showProject&&isAnalysis(p)&&<div className="reference-strip"><span>Reference: <b>{p.analysis_workspace.reference_name}</b></span><button disabled={busy} onClick={returnToReference}>Open reference project</button></div>}

 {showProject&&pages(p).includes(tab)&&!!formSections[tab]&&<InputViewSwitch {...inputView}/>}
 {showProject&&(pages(p).includes(tab)||tab==='Overview'||tab==='Compare')&&<StudyJourney project={p} currentPage={tab} pages={pages(p)} hasResults={!!result} onOpen={page=>navigate(page==='Dashboard'?resultLanding:page)} disabled={busy||pendingSize}/>}
 {showProject&&!inResults&&<ProfileCoverage project={p} compact={!['Load profiles', 'Review'].includes(tab)}/>}
 {visibleProblems.length > 0 && <section id="missing-inputs" className="missingpanel" role="alert" tabIndex={-1}><div className="scenariohead"><h2>Complete these inputs to continue</h2><button onClick={() => Problems([])}>Close list</button></div><p>{visibleProblems.length} input {visibleProblems.length === 1 ? 'check needs' : 'checks need'} attention. Nothing has been filled automatically.</p>{visibleProblems.slice(0, 12).map((item, i) => <div className="missingrow" key={item.path + i}><div><b>{item.label}</b><p>{item.message}</p></div><div className="actions"><button onClick={() => jump(item)}>Go to field</button>{approvedDefaults[item.path] && blank(p.settings[item.path.split('.')[1]]) && <button className="primary" onClick={() => acceptDefault(item)}>Use default: {approvedDefaults[item.path].label}</button>}</div></div>)}{visibleProblems.length > 12 && <p>Showing the first 12. Correct these, then Continue to check again.</p>}</section>}
 {showProject&&!inResults&&tab!=='Supply'&&!isAnalysis(p)&&<OperatingAlerts project={p} busy={busy} change={change} onOpen={()=>navigate('Supply')}/>}
 {showProject&&dirty&&result&&!busy&&!problems.length&&<DependencyReview project={p} schema={spec} sections={formSections} onReview={showIssues}/>}
 {showProject&&<LinkedChanges issues={linked} busy={busy} onUpdate={issue=>{if(issue.kind==='pvgis')pvgis();else fx();}} onKeep={issue=>{change(retainLinkedChange(p,issue));Notice('Previous values retained as an explicit assumption. The effect is recorded with this project.');}} onOpen={issue=>navigate(issue.page)}/>}
 {['Years','Energy prices','Investment costs','BoQ rates','Operating costs','Annual adjustments','BAU'].includes(tab)&&!/^[A-Z]{3}$/.test(p.settings.base_currency||'')&&<section className="card" role="alert"><h2>Choose the calculation currency first</h2><p>{currencyCodeHint} This is the common currency for comparing costs, revenues and the BAU. In Prices & funding you can assign different input currencies and choose the currency of the results.</p><button onClick={()=>{navigate('Project');FocusPath('settings.base_currency');}}>Choose cost currency</button></section>}
 {err && <div className="error" role="alert">{err}<button onClick={() => Err('')}>Dismiss</button></div>}{notice && <div className="notice" role="status">{notice}</div>}{showProject && dirty && result && <div className="warning">{freshness.message}</div>}
 {projectActive&&boqOpen&&boqWorkbookEnabled(p)&&<BoqWorkspace project={p} change={editBoq} busy={busy||pendingSize} entry={freshness.fresh&&!pendingSize?rawChosen:undefined}
   returnLabel={pageNames[tab]||tab} onReturn={()=>setBoqOpen(false)} saveState={saveState}
   />}
 {tab==='Financial KPIs'&&<FinancialKpis project={p} change={editKpis} disabled={!!(busy||pendingSize)} open={navigate} returnTo={kpiReturn==='Review'||result?kpiReturn:undefined}/>}
 {tab === 'Review' && <section className="card reviewcard"><span className="eyebrow">BEFORE YOU RUN</span><h2>Review your study</h2><p>Check the study scope and assumptions below. Run the input checks before confirming this study.</p><div className="reviewgrid">{[['Study', p.settings.study], ['Energy calculation',estimatesActive(p)?'Simulated years 1–5 and '+p.settings.life+(p.settings.life===7?' · estimated year 6':' · estimated years 6–'+(p.settings.life-1)):'Every year simulated'], ['Included components', keys.filter(k => k !== 'power' && componentSelected(p, k)).map(k => labels[k]).join(', ')], ['System', p.settings.system], ['Objective', p.settings.study==='Simulate'?'Simulate known capacities':p.settings.objective + (['Max NPV','Max IRR'].includes(p.settings.objective)?(p.settings.use_bau?' versus BAU':' · BAU required'):'')], ['Economic horizon', p.settings.life + ' years'], ['Time step', blank(p.settings.step)?'Not set':Number(p.settings.step)*60+' min'], ['Demand', p.profiles.length + ' profile intervals'], ['Profile treatment', p.settings.period_mode], ['State between years', operatingValue(p.settings,'annual_state_mode')], ['Blackout calendar', p.settings.system==='Off-grid'?'Off-grid · no grid supply':p.settings.grid_mode==='Profile'?'Supplied calendar, shared by BAU and candidates':p.settings.grid_mode==='Random'?'Generated once per scenario and year, shared by BAU and candidates':'No blackouts'], ['Scenarios', p.scenarios.filter((c: D) => c.enabled).length]].map(([k, v]) => <div key={String(k)}><span>{k}</span><b>{v}</b></div>)}</div><KpiReview project={p} onEdit={openKpis} disabled={!!(busy||pendingSize)}/><ReviewInputs project={p} onOpen={navigate}/><h3>Defaults you explicitly accepted</h3>{!(p.accepted_defaults || []).length ? <p>None. No suggested technical default has been accepted.</p> : <ul>{p.accepted_defaults.map((d: D) => <li key={d.path}>{approvedDefaults[d.path]?.name || d.path.split('.')[1]}: {approvedDefaults[d.path]?.label || String(d.value)}{p.settings[d.path.split('.')[1]] !== d.value ? ' · subsequently edited' : ''}</li>)}</ul>}<p>Other visible operating settings must also be reviewed. Prices, capacities, budgets, demand and location are never inferred. A complete annual profile is reused according to Annual assumptions; Annualize sample scales annual totals explicitly.</p><RunEstimate project={p}/><div className="actions"><button className="primary" disabled={busy} onClick={validateReview}>Check all inputs</button><span className={validated ? 'success' : ''}>{validated ? 'Input checks passed' : 'Final check required'}</span></div><label className="toggle"><input type="checkbox" checked={p.settings.inputs_reviewed} disabled={!validated} onChange={e => setting('inputs_reviewed', e.target.checked)}/>I have reviewed all inputs, operating rules and costs.</label><button className="primary runfinal" onClick={run} disabled={busy || !validated || !p.settings.inputs_reviewed}>{p.settings.study === 'Optimize' ? 'Optimize sizes' : 'Simulate my sizes'}</button><p>After the run you can change any selected capacity and resimulate the energy and financial results.</p></section>}
 {tab==='Overview'&&!projectActive&&<Welcome busy={busy} onNew={newProject} onOpen={()=>openSavedProjects()} onImport={()=>openProjectFile()}/>}
 {tab==='Overview'&&projectActive&&<><section className="card overviewintro"><span className="eyebrow">{isAnalysis(p)?'EXPLORE YOUR REFERENCE PROJECT':'BUILD YOUR BASE CASE'}</span><h2>{isAnalysis(p)?'Change assumptions. Compare the outcomes.':'Your energy study, from demand to results.'}</h2><p>{isAnalysis(p)?'Create explicit variations of the reference project, then compare energy, investment and economics.':'Configure and calculate your project here. Start with known capacities or find suitable sizes, then review Energy, Business Plan and BoQ together.'}</p><div className="actions"><button className="primary" onClick={()=>navigate(isAnalysis(p)?'Scenarios':'Project')}>{isAnalysis(p)?'Set up scenarios':'Continue base project'}</button><button onClick={()=>openSavedProjects()}>Open a saved project</button><button disabled={busy} onClick={newProject}>Start a new project</button>{!isAnalysis(p)&&<button onClick={()=>navigate('Scenarios')}>Explore scenarios after the base case</button>}</div><div className="overviewstatus"><span><b>{p.profiles.length.toLocaleString('en-GB')}</b> profile intervals</span><span><b>{p.settings.life}</b> economic years</span><span><b>{p.settings.study==='Simulate'?'Known sizes':'Optimization'}</b></span><span><b>{result?(dirty?'Recalculation needed':'Results available'):'No run yet'}</b></span></div>{result&&<div className="actions"><button className="primary" onClick={()=>navigate(resultLanding)}>{hasFrontier?'Choose a Pareto design':'Open results overview'}</button></div>}</section>{!isAnalysis(p)&&<SystemOverview project={p} onOpen={(page,path)=>{navigate(page);if(path)FocusPath(path);}}/>}<div className="categorycards">{visibleNavigation.map(group=><section className="card" key={group.title}><h2>{group.title}</h2><p>{group.description}</p><div className="categorylinks">{group.items.map(name=><button key={name} onClick={()=>navigate(name)}>{pageNames[name]||name}</button>)}</div></section>)}</div></>}
 {tab==='Shared inputs'&&isAnalysis(p)&&<section className="card"><h2>Shared inputs & profiles</h2><p>Add the time-series data or supporting values needed by your scenarios here. The workspace keeps the original reference inputs separate. Use a scenario variable when a value should differ for one case.</p><div className="categorylinks">{Array.from(new Set(['Project','Load profiles',...p.scenarios.filter((item:D)=>item.enabled).flatMap((item:D)=>basePages(resolveScenarioInputs(p,item),false))])).filter(name=>!['Review','Scenarios','GA','Components'].includes(name)).map(name=><button key={name} onClick={()=>navigate(name)}>{pageNames[name]||name}</button>)}</div><p>Profile columns include the requirements of every enabled scenario. To compare a new demand profile, add it under a different name and select that name in the scenario's annual profile variable.</p><button className="primary" onClick={()=>navigate('Scenarios')}>Return to scenarios</button></section>}
 {tab==='Open project'&&<><section className="card">
   <div className="actions"><button disabled={busy} onClick={backFromProjects}>{backLabel}</button><button disabled={busy} onClick={()=>openSavedProjects(importPurpose)}>Choose a saved project</button></div>
   <span className="eyebrow">{importPurpose==='reference'?'IMPORT A REFERENCE':'IMPORT PROJECT INPUTS'}</span>
   <h2>{importPurpose==='reference'?'Import a reference project':'Open a project file or reuse Excel inputs'}</h2>
   <p>A project file restores its configuration, components and profiles. A profile file supplies time-series data only. The Excel preview explains what will be imported before you apply it.</p>
   <label className="button primary">Open project or run JSON<input disabled={busy} type="file" accept=".json" onChange={event=>{const file=event.target.files?.[0];event.target.value='';importJSON(file,importPurpose==='reference');}}/></label>
   <p>An Excel file is optional. You can also start a new project and enter its inputs on the site.</p>
 </section><ProfileImport project={p} onChange={applyImportedProject} callWorker={engine} busy={busy} onMessage={Notice}/></>}

 {tab === 'Project' && <section className="card">{group('Project','Calculation currency')}<HelpNote title="Calculation, input and results currencies">Choose one common currency for comparing project and BAU cash flows. In Prices & funding you can assign different input currencies to purchases and revenues, enter their exchange rates, and select the currency of the results. Changing the currency keeps your existing amounts. Review them and the exchange rates after a change.</HelpNote></section>}
 {tab==='Project'&&<AnalysisChoice project={p} busy={!!(busy||pendingSize)} change={editFinance}/>}
 {tab==='Project'&&<AnnualDemandPathway project={p} change={change} busy={busy} onProfiles={()=>navigate('Load profiles')} onYears={()=>{YearGroup('Demand and users');navigate('Years')}}/>}

 {tab==='Project'&&<section className="card">
   <InvestmentMode project={p} change={change} busy={busy}/>
   <h2>Optional procurement BoQ Excel</h2>
   <label className="toggle"><input type="checkbox" aria-label="Create a separate BoQ Excel" checked={boqWorkbookEnabled(p)} disabled={busy||pendingSize} onChange={event=>editBoq(event.target.checked)}/>I want to prepare a separate BoQ Excel workbook</label>
   {boqWorkbookEnabled(p)&&<><p>Enter quantities and prices here. In Investment costs, enter prices manually or use Retrieve from BoQ to copy them once.</p>
   <button type="button" aria-haspopup="dialog" disabled={busy||pendingSize} onClick={openBoq}>{p.boq_document?'Continue BoQ workbook':'Open BoQ workbook'}</button></>}

 </section>}
 {tab === 'Project' && <SystemSetup project={p} change={change} busy={busy}/>}
 {tab === 'Project' && <section className="card">
   <h2>How would you like to size the system?</h2>
   <div className="studychoices">
     <button aria-pressed={p.settings.study === 'Simulate'} onClick={() => setting('study', 'Simulate')}><b>Use my sizes</b><span>Simulate the capacities you enter.</span></button>
     <button aria-pressed={p.settings.study === 'Optimize'} onClick={() => setting('study', 'Optimize')}><b>Optimize sizes</b><span>Find a design within your component ranges.</span></button>
   </div>
   {!isAnalysis(p)&&<div className="inputgroup">
     {budgetFields(0)}
     {budgetPriority()}
   </div>}
   <button onClick={() => navigate('Components')}>Set component sizes</button>
 </section>}
 {tab==='Investment costs'&&<CapexEditor project={p} change={change} busy={busy||pendingSize} invalidPaths={invalidPaths}
   onOpenBoq={boqWorkbookEnabled(p)?openBoq:undefined}/>}

 {tab==='GA'&&<SearchGuide project={p} change={change} busy={busy}/>}
 {tab==='Supply'&&<ServiceOptions project={p} busy={busy} change={change}/>}
 {tab==='Supply'&&<AutonomySetup project={p} busy={busy} change={change}/>}
 {tab==='Supply'&&<ChargingSetup project={p} busy={busy} change={change}/>}
 {tab==='Supply'&&<DispatchSetup project={p} busy={busy} change={change}/>}
 {tab==='Supply'&&<DistributionLosses project={p} busy={busy} change={change}/>}
 {tab==='Supply'&&<ReserveSetup project={p} busy={busy} onLosses={()=>FocusPath(featureEnabled(p,'distribution_losses')?'settings.distribution_loss':'feature.distribution_losses')} onChange={patch=>change({...p,settings:{...p.settings,...patch}})} onCriticalLoads={()=>FocusPath('settings.priority_mode')}/>}
 {formSections[tab] && tab!=='Investment costs' && <section className="card">{group(tab)}</section>}
 {tab==='Grid & outages'&&p.settings.grid_mode==='Profile'&&<section className="card"><h2>One supplied blackout calendar</h2><p>The interval availability values are used unchanged for BAU, the project and every candidate. When an annual profile is reused, the same calendar is reused with it. No random calendar is regenerated in Profile mode.</p></section>}
 {tab === 'Load profiles' && <>{p.settings.growth_enabled===true&&<GrandTotalSetup project={p} busy={busy} engine={engine} onUsers={()=>{YearGroup('Demand and users');navigate('Years');FocusPath('demand_plan')}} change={next=>{change(next);InputPage(0);ProfileEditorOpen(false);Notice(next.grand_total?'Annual profiles linked. Review demand after year 5 and add connected users if needed.':'All profiles retained. Annual assignments can now be edited separately.')}}/>}
 <section className="card" id={fieldId('profiles')} tabIndex={-1}><h2>{p.settings.growth_enabled&&p.grand_total?'Individual profiles and other inputs':'Bring your total demand profile'}</h2><div className="actions"><button onClick={()=>{YearGroup('Demand and users');navigate('Years')}}>{p.settings.growth_enabled?'Set up growth and connected users':'Set up connected users'}</button></div><HelpNote title="Load timestamps and demand">Timestamp at the start of each interval, in local standard time. Supply average kW or interval kWh. Each annual row selects a profile ID. User counts do not create or scale demand.</HelpNote><ProfileImport scope="load" project={p} onChange={change} callWorker={engine} busy={busy} onMessage={Notice}/><details><summary>Download a blank Excel template (optional)</summary><p>This downloads an empty workbook to fill in Excel. It does not add or change a profile in this project.</p><div className="formgrid"><Field label="Template start date" type="datetime-local" value={templateDate} change={TemplateDate}/><Field label="Template intervals" value={templateCount} change={TemplateCount}/><label className="field"><span>Template interval duration</span><select aria-label="Template interval duration" value={templateStep??p.settings.step??1} onChange={event=>TemplateStep(Number(event.target.value))}><option value={.25}>15 minutes</option><option value={.5}>30 minutes</option><option value={1}>60 minutes</option></select></label></div><div className="actions"><button disabled={busy} onClick={()=>TemplateCount(24/(templateStep??p.settings.step??1))}>One day</button><button disabled={busy} onClick={()=>{const start=new Date(templateDate+'Z'),end=new Date(start);end.setUTCFullYear(end.getUTCFullYear()+1);if(Number.isNaN(start.getTime())){Err('Choose a valid template start date.');return;}TemplateCount(Math.round((end.getTime()-start.getTime())/3600000/(templateStep??p.settings.step??1)));}}>One full year</button><button disabled={busy} onClick={()=>task(async()=>{const d=await engine('template',{start:templateDate,rows:templateCount,step:templateStep??p.settings.step??1});download('Engreen_Profile_Template.xlsx',Uint8Array.from(atob(d.xlsx),c=>c.charCodeAt(0)),'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');})}>Download blank Excel template</button></div></details></section><ConstantLoad project={p} change={change} busy={busy} onMessage={Notice}/><ProfileSummary project={p} edit={()=>ProfileEditorOpen(true)} restore={restoreProfile} busy={busy}/><ProfileRepeat project={p} busy={busy} apply={repeatProfile} restore={restoreProfile}/><ManualProfileEntry project={p} busy={busy} onChange={change} onCreated={firstRow=>{InputPage(Math.floor(firstRow/100));ProfileEditorOpen(true);}} onNotice={Notice}/>{p.profiles.length>0&&(!annualProfiles||profileEditorOpen)&&<><section className="card"><h2>Edit your load profiles</h2>{annualProfiles&&<button onClick={()=>ProfileEditorOpen(false)}>Close load editor</button>}<HelpNote title="Load power and interval energy" label="How to enter demand values">Fill either average power (kW) or interval energy (kWh). If both are filled they must agree: kWh = kW × time step in hours. Blank required values stop the run.</HelpNote><div className="actions"><button disabled={!inputPage} onClick={() => InputPage(inputPage - 1)}>Previous input rows</button><button disabled={(inputPage + 1) * 100 >= p.profiles.length} onClick={() => InputPage(inputPage + 1)}>Next input rows</button></div><p>Rows {p.profiles.length ? inputPage * 100 + 1 : 0}–{Math.min((inputPage + 1) * 100, p.profiles.length)} of {p.profiles.length}</p><div className="tablewrap"><table><thead><tr>{loadProfileFields.map(k => <th key={k}>{k}</th>)}</tr></thead><tbody>{p.profiles.slice(inputPage * 100, (inputPage + 1) * 100).map((r: D, i: number) => <tr key={inputPage * 100 + i}>{loadProfileFields.map(k => <td key={k}><input id={fieldId(`profiles.${inputPage * 100 + i}.${k}`)} aria-invalid={invalidPaths.has(`profiles.${inputPage * 100 + i}.${k}`)} aria-label={`Input row ${inputPage * 100 + i + 1} ${k}`} type={['profile', 'timestamp'].includes(k) ? 'text' : 'number'} step="any" value={r[k] ?? ''} onChange={e => { const next = { ...p, profiles: [...p.profiles] }; next.profiles[inputPage * 100 + i] = { ...r, [k]: ['profile', 'timestamp'].includes(k) ? e.target.value : e.target.value === '' ? null : Number(e.target.value) }; change(next); }}/></td>)}</tr>)}</tbody></table></div></section></>}</>}
 {tab==='BAU'&&<BauConfiguration project={p} change={change} busy={busy} onProject={()=>navigate('Components')}><section className="card"><Field id={fieldId('bau_initial_capex')} {...mark('bau_initial_capex')} disabled={!/^[A-Z]{3}$/.test(p.settings.base_currency||'')} label="Future baseline investment" value={p.bau_initial_capex} unit={inputCurrency(p,'bau_initial_capex')} help="Enter 0 for equipment already paid for. Historical purchases are excluded." change={(value:number)=>change({...p,bau_initial_capex:value})}/></section><ExistingAssets project={p} change={change}/></BauConfiguration>}
 {tab==='Load profiles'&&<LoadCalendar project={p} change={change} busy={busy}/>}
 {tab==='GA'&&<section className="card"><div className="heading-with-info"><h2>Search resolution</h2><InfoPopover title="Search resolution">{settingHelp('search_method','',p)}</InfoPopover></div><HelpNote title="Choosing the search resolution" label="How search methods and size steps work">Genetic algorithm uses population, generations and a hard simulation cap. The earlier hybrid Fast search remains available. Both use the size steps from Component sizes. Complete search checks every grid combination; its limit is {COMPLETE_LIMIT.toLocaleString('en-GB')} combinations per solution. Both methods test the budget boundary and use exact investment costs to reject unaffordable designs before dispatch simulation.</HelpNote><p>Technical grid before budget pruning: <b>{gridSummary(p).count?.toLocaleString('en-GB')??'Complete the component ranges and size steps'}</b> combinations. Each simulation covers {p.settings.life} economic years and all supplied intervals. You can cancel a long calculation and retain your inputs.</p>{gridSummary(p).count!==null&&gridSummary(p).count!>COMPLETE_LIMIT&&<p className="warning">This technical grid is large. Genetic algorithm and Fast search can sample it without testing every combination. Complete search is limited to 100,000 combinations per search after budget pruning.</p>}<button onClick={()=>navigate('Components')}>Review component size steps</button></section>}
 {tab==='Supply'&&potential(p,'battery')&&p.settings.rte>0&&p.settings.rte<.5&&<div className="warning">BESS round-trip efficiency is currently {money(p.settings.rte*100,3)}%. This is below 50%. Check the value: enter 95 in the percent field if you intend 95%. Your saved value has not been changed.</div>}
 {tab === 'Years' && <section className="card">
 <h2>{p.settings.growth_enabled?'Demand growth and customers':'Demand and customers'}</h2>
 <p><b>Active input pathway:</b> {annualPathDescription(p)}{p.settings.study==='Optimize'&&p.settings.optimization_precision!=='Detailed'?' Screening uses year '+sizingReferenceYear(p)+'.':''}</p>
 <p>Configure annual demand profiles and customer categories here. Enter energy prices, investment costs and operating costs in the following sections.</p>
 {p.settings.growth_enabled&&p.grand_total?<GrandTotalSummary project={p} change={change} busy={busy} onEdit={()=>{navigate('Load profiles');FocusPath('grand_total')}}/>:<GrowthPlan project={p} change={change} busy={busy}/>}
 <GrowthAfterFive project={p} change={change} busy={busy}/>
 <DemandCategories project={p} change={change} busy={busy}>{p.settings.growth_enabled===true&&<ForecastImport project={p} change={change} busy={busy} engine={engine}/>}</DemandCategories>
 <OperatingYear project={p} change={change} busy={busy}/>
 </section>}
 {tab==='Annual adjustments'&&<section className="card finance-panel">
  <h2>Financial inputs</h2>
  {renderAnnualFields(['discount','diesel_price','diesel_yield','capacity_revenue'])}
  {advancedFinance(p)&&<>
    <h2>Advanced financial settings</h2>
    <details className="fin-module"><summary>Annual multipliers &amp; escalation</summary>
      <p>These adjustments affect the simulation and sizing. Each factor multiplies the base input for that year. Use 1 for no change or 1.05 for a 5% increase.</p>
      {renderAnnualFields(['grid_factor','export_factor','revenue_multiplier','unserved_factor','component_factors'])}
    </details>
    <FinanceModules project={p} busy={!!(busy||pendingSize)} change={editFinance}/>
  </>}
 </section>}

 {tab==='Components'&&<section className="card"><h2>Component capacities</h2>
  <ExistingAssets project={p} change={change} sizes onEditBau={()=>{navigate('BAU');FocusPath('bau-configuration-title');}}/>
  {p.settings.study==='Optimize'&&<HelpNote title="Component search grid" label="How capacities are explored">Choose a minimum, technical maximum and size step for each optimized component. Allowed sizes are minimum + n × step, up to the maximum. Budget limits further reduce this grid.</HelpNote>}
  <p>Enter sizes for the equipment included in this project. Prices, grants, maintenance and replacements are collected in Costs &amp; funding.</p>
  {componentSelected(p,'pv')&&<div className="formgrid">
    <Field {...mark('settings.pv_inverter_kw')} required={false} label="Fixed PV inverter power (optional)" unit="kW AC"
      value={p.settings.pv_inverter_kw} change={(v:number|null)=>setting('pv_inverter_kw',v)}
      help="Enter the total AC rating of the inverters for new PV. At each interval, output above this limit is clipped before serving loads or charging the battery. Existing PV and the battery PCS stay independent."/>
    <p>Leave blank for no additional limit. {p.settings.study==='Optimize'?'The optimizer can vary panel capacity in kWp while the inverter stays fixed.':'The limit applies to new PV only.'} For example, a 100 kW inverter delivers at most 100 kW from 130 kWp of panels.</p>
  </div>}
  {potential(p,'battery')&&usesProjectCRate(p)&&<Field {...mark('settings.c_rate')} label="Battery C-rate" value={p.settings.c_rate} change={(value:number)=>setting('c_rate',value)} unit="1/h" help="BESS power (kW) = BESS capacity (kWh) × C-rate. This rate stays fixed during each optimization. A 200 kWh battery at 0.5 C has 100 kW of power. It also applies when you edit selected capacities."/>}
  <div className="tablewrap"><table><thead><tr><th>Component</th>{(p.settings.study==='Simulate'?['Fixed size']:['Fixed size','Minimum','Maximum','Size step','Optimize']).map(label=><th key={label}>{label}{label==='Size step'&&<InfoPopover title="Size step">Allowed sizes are minimum + n × step. For minimum 0, maximum 5 and step 2, the model tests 0, 2 and 4; it never rounds above the maximum. C-rate derives PCS power from each allowed BESS energy size. Budgets further restrict affordable combinations.</InfoPopover>}{label==='Maximum'&&<InfoPopover title="Technical maximum">Enter the maximum physical capacity in the component unit, not a monetary budget. Spending limits are entered separately. This maximum applies to every search. When reference sizes are retained, an optimized maximum limits NEW additional capacity; the installed total also includes retained reference equipment.</InfoPopover>}</th>)}</tr></thead><tbody>
   {keys.filter(key=>componentSelected(p,key)).map(key=>key==='power'?<tr key={key}><th>Battery power / PCS<small>kW · automatically calculated</small></th><td colSpan={p.settings.study==='Simulate'?1:5}><b>{batteryPowerText(p)}</b><small style={{display:'block'}}>Power follows the selected BESS capacity and C-rate.</small></td></tr>:<tr key={key}><th>{key==='pv'&&keepReference(p)&&optimizedAddition(p,key)?'New solar PV':labels[key]}<small>{componentUnit(key,'fixed')}{keepReference(p)?optimizedAddition(p,key)?' · additional optimized size':' · fixed final total':''}</small></th>
    {(p.settings.study==='Simulate'?['fixed']:['fixed','min','max','size_step','optimize']).map(field=><td key={field}>{field==='size_step'?<input id={fieldId('settings.'+key+'_size_step')} aria-label={labels[key]+' size step'} aria-invalid={problems.some(x=>x.path==='settings.'+key+'_size_step')} type="number" min="0" step="any" value={p.settings[key+'_size_step']??1} disabled={!p.components[key].optimize} onChange={event=>setting(key+'_size_step',event.target.value===''?null:Number(event.target.value))}/>:field==='optimize'?<input id={fieldId('components.'+key+'.optimize')} aria-label={labels[key]+' optimize'} type="checkbox" checked={p.components[key].optimize} onChange={e=>change({...p,components:{...p.components,[key]:{...p.components[key],optimize:e.target.checked}}})}/>:<input id={fieldId('components.'+key+'.'+field)} aria-label={labels[key]+' '+field} aria-invalid={problems.some(x=>x.path==='components.'+key+'.'+field)} type="number" min="0" step="any" value={p.components[key][field]??''} disabled={field!=='fixed'&&!p.components[key].optimize} onChange={e=>change({...p,components:{...p.components,[key]:{...p.components[key],[field]:e.target.value===''?null:Number(e.target.value)}}})}/>}</td>)}
   </tr>)}
  </tbody></table></div>
 </section>}


 {tab==='Operating costs'&&<section className="card"><div className="annualhead"><h2>Component lifecycle costs</h2>{advancedFinance(p)&&<button type="button" disabled={busy} onClick={()=>{YearGroup('Financial assumptions');navigate('Annual adjustments');FocusPath('component-factors')}}>Yearly O&amp;M and replacement adjustments</button>}</div>{lifecycleTable('components')}{p.settings.use_bau&&<ExistingAssets project={p} change={change} costs/>}</section>}

 {tab==='Scenarios'&&!isAnalysis(p)&&<section className="card analysis-start"><span className="eyebrow">AFTER YOUR BASE CASE</span><h2>Choose a reference project</h2><p>Create scenarios from a configured project. The workspace includes the reference profiles, components and costs. Use Save as first if you also want a separate copy of the base project.</p><div className="studychoices"><button disabled={busy||!p.profiles.length||!p.settings.name} onClick={()=>task(async()=>startAnalysis(p))}><b>Use this base project</b><span>{p.settings.name||'Complete your base project first'}</span></button><button onClick={()=>openSavedProjects('reference')}><b>Open a reference project</b><span>Choose a saved project or import a compatible project file.</span></button></div><button onClick={()=>navigate('Review')}>Review the base case</button></section>}
 {tab==='Scenarios'&&isAnalysis(p)&&<>
 <section className="card"><span className="eyebrow">SCENARIO WORKSPACE</span><h2>{p.analysis_workspace.reference_name}</h2><p>Each case starts from the reference inputs. Use Open reference project to return to those inputs.</p>
 <p>Use <strong>Save as</strong> to keep this study and its scenarios together. Changes are kept in memory until you save.</p>
 <h3>What should the scenarios test?</h3><div className="studychoices">
 <button disabled={busy} aria-pressed={p.settings.study==='Simulate'} onClick={()=>{change(setAnalysisMode(p,'Simulate'));Notice('Scenarios will simulate the reference sizes and any explicit size changes you add.');}}><b>Simulate reference sizes</b><span>Keep the chosen design and change only the assumptions or capacities entered in each scenario.</span></button>
 <button disabled={busy} aria-pressed={p.settings.study==='Optimize'} onClick={()=>{change(setAnalysisMode(p,'Optimize'));Notice('Set the components and size ranges to optimize. Each case will be optimized separately.');}}><b>Optimize each case</b><span>Find sizes independently for the reference case and each alternative, within explicit ranges.</span></button></div>
 {p.settings.study==='Optimize'&&<div className="notice"><p>Original optimization ranges are restored when available. No new size ranges are assumed. Select the components to optimize and complete any missing minimum and maximum sizes.</p><div className="actions"><button onClick={()=>navigate('Components')}>Set optimization size ranges</button><button onClick={()=>navigate('GA')}>Optimization settings</button></div></div>}
 {budgetPriority()}
 <div className="actions"><button className="primary" onClick={()=>{const used=new Set(p.scenarios.map((c:D)=>c.name));let number=p.scenarios.length;while(used.has('Scenario '+number))number++;change({...p,scenarios:[...p.scenarios,{...structuredClone(p.scenarios[0]),name:'Scenario '+number,enabled:true,run_without_budget:false}]});}}>Add a scenario</button><button onClick={()=>navigate('Shared inputs')}>Shared inputs & profiles</button><button onClick={()=>navigate('Compare')}>Compare calculated results</button><button disabled={busy} onClick={returnToReference}>Return to reference project</button></div></section>
 {p.scenarios.map((item:D,index:number)=>{const resolvedCase=resolveScenarioInputs(p,item),caseVariables=scenarioVariables(index);return <section className="card" key={index}>
 <div className="scenariohead"><h2>{index===0?'Reference case':item.name}</h2>{index>0&&<div className="actions"><label className="toggle"><input type="checkbox" checked={item.enabled} onChange={e=>scenarioEdit(index,'enabled',e.target.checked)}/>Include in calculation</label><button onClick={()=>{change({...p,scenarios:p.scenarios.filter((_:D,i:number)=>i!==index)});SensitivityBase(0);}}>Remove scenario</button></div>}</div>
 {index===0
   ? <p>{item.name} uses the reference assumptions and {p.settings.study==='Optimize'?'is optimized within the common size ranges':'the selected reference sizes'}.{usesRandomOutages(resolvedCase)&&' '+item.outage_hours+' blackout hours per '+resolvedCase.settings.outage_period+' period.'}</p>
   : <Field {...mark(`scenarios.${index}.name`)} label="Scenario name" type="text" value={item.name} change={(value:string)=>scenarioEdit(index,'name',value)}/>}
 <details className="scenario-budget">
   <summary>Budget · {budgetLabel(item,inputCurrency(resolvedCase,'scenarios.*.total_budget'))}</summary>
   {budgetFields(index)}
 </details>
 {index>0&&<>
 {usesRandomOutages(resolvedCase)&&<><Field {...mark(`scenarios.${index}.outage_hours`)} label="Blackout hours per period" value={item.outage_hours} unit="hours" help={'Per '+resolvedCase.settings.outage_period+' period. Enter 0 explicitly for no blackouts; blank is incomplete.'} change={(value:number)=>scenarioEdit(index,'outage_hours',value)}/>{item.outage_hours===0&&<p className="notice">0 blackout hours: this scenario has no grid outages.</p>}</>}
 <h3>Changes from the reference</h3>{!(item.changes||[]).length&&<p>This scenario currently uses the same inputs as the reference.</p>}
 {(item.changes||[]).map((entry:D,j:number)=>{const variable=caseVariables.find(x=>x.target===entry.target.replace(/^years\.\d+\./,'years.*.'));return <div className="scenariochange" key={j}>{inactiveInvestmentTarget(p,entry.target)&&<p>This saved cost assumption is retained for the other investment method and is not used in this calculation.</p>}
 {variableSelect(entry.target,(target:string)=>{const changes=structuredClone(item.changes),chosen=caseVariables.find(v=>v.target===target)!;changes[j]={target,value:chosen.base};scenarioEdit(index,'changes',changes);},`Scenario ${index} variable ${j+1}`,index)}
 {entry.target.startsWith('years.')&&<Field label="Apply to" value={entry.target.split('.')[1]} options={['*',...p.years.map((y:D)=>String(y.year))]} help="* means all years." change={(value:string)=>scenarioChange(index,j,'target','years.'+value+'.'+entry.target.split('.')[2])}/>}
 <Field {...mark(`scenarios.${index}.changes.${j}.value`)} label={`Scenario ${index} value ${j+1}`} unit={variable?.unit||''} type={variable?.type||'number'} value={displayed(entry.value,variable?.scale||1)} options={variable?.options||(variable?.type==='bool'?[true,false]:undefined)} help={'Reference: '+String(displayed(variable?.reference,variable?.scale||1)??'not set')+' '+(variable?.unit||'')} change={(value:any)=>scenarioChange(index,j,'value',stored(value,variable?.scale||1))}/>
 <button onClick={()=>scenarioEdit(index,'changes',item.changes.filter((_:D,n:number)=>n!==j))}>Remove change</button></div>;})}
 <button onClick={()=>{const unused=caseVariables.filter(variable=>!item.changes.some((entry:D)=>entry.target===variable.target));const variable=unused.find(x=>x.target.startsWith('components.')&&x.target.endsWith('.fixed'))||unused[0];if(variable)scenarioEdit(index,'changes',[...(item.changes||[]),{target:variable.target,value:variable.base}]);}}>Add variable change</button>
 <p>Available inputs follow this scenario's choices. After changing a mode, add its dependent values here. <button onClick={()=>navigate('Shared inputs')}>Add or review shared profiles and supporting inputs</button></p></>}
 </section>;})}
 <section className="card"><h2>Sensitivity analysis</h2><p>Choose one variable and its values. A separate, editable scenario will be created for each value.</p><div className="formgrid"><Field label="Sensitivity name" type="text" value={sensitivityName} change={SensitivityName}/><label className="field"><span>Start from</span><select aria-label="Start from scenario" value={sensitivityBase} onChange={e=>{SensitivityBase(Number(e.target.value));SensitivityTarget('');}}>{p.scenarios.map((item:D,i:number)=><option key={i} value={i}>{item.name}</option>)}</select></label>{variableSelect(sensitivityTarget,SensitivityTarget,'Sensitivity variable')}{sensitivityTarget!=='load-only'&&<Field label="Values separated by semicolons" type="text" unit={scenarioVariables().find(x=>x.target===sensitivityTarget)?.unit||''} value={sensitivityValues} help="Example: 80; 120; 160. Use a decimal point or decimal comma within each value." change={SensitivityValues}/>}</div>
 {sensitivityTarget==='years.*.profile'&&<p>Enter existing profile names above or <button type="button" onClick={()=>SensitivityTarget('load-only')}>Import load only</button> to keep the other inputs.</p>}
 {sensitivityTarget==='load-only'?<ProfileImport key={sensitivityBase} scope="load" project={p} loadOnly={{
    index:sensitivityBase,name:sensitivityName,preview:loadOnlyScenario,
    profiles:[...new Set<string>(resolveScenarioInputs(p,p.scenarios[sensitivityBase]||p.scenarios[0]).years.map((year:D)=>String(year.profile)))]
 }} busy={busy} callWorker={engine} onMessage={Notice} onChange={next=>{
    // A copy of the exact calendar and PV values changes the linked row count.
    // Keep outstanding user decisions separate from this calendar extension.
    const copyIssue=linkedChanges(next).find(issue=>issue.kind==='pvgis');
    const pending=linked.some(issue=>issue.kind==='pvgis'&&issue.status==='pending');
    change(copyIssue&&!pending?retainLinkedChange(next,copyIssue):next);
 }}/>: 
 <button className="primary" disabled={!sensitivityTarget||!sensitivityValues.trim()} onClick={()=>{try{const variable=scenarioVariables().find(x=>x.target===sensitivityTarget);if(!variable)throw new Error('Choose an available variable.');const values=sensitivityInputs(sensitivityValues,variable),source=p.scenarios[sensitivityBase],used=new Set(p.scenarios.map((c:D)=>c.name));const cases=values.map(value=>{const stem=sensitivityName+' · '+String(displayed(value,variable.scale||1))+' '+(variable.unit||'');let name=stem,n=2;while(used.has(name))name=stem+' ('+n+++')';used.add(name);const next=scenarioWithChanges(p,source,[...(source.changes||[]).filter((entry:D)=>entry.target!==sensitivityTarget),{target:sensitivityTarget,value}]);return {...next,enabled:true,name,run_without_budget:false};});change({...p,scenarios:[...p.scenarios,...cases]});Notice(`Created ${cases.length} scenarios. Review the changes, then calculate.`);}catch(error){Err(String(error));}}}>Generate sensitivity scenarios</button>}</section>
 <div className="actions"><button className="primary" onClick={()=>navigate('Financial KPIs')}>Choose financial KPIs</button></div></>}
 {tab==='Compare'&&isAnalysis(p)&&result&&<SensitivityResults result={result} kpis={kpis} variables={scenarioVariables(0)} stale={dirty||pendingSize||!freshness.fresh}/>}
 {tab==='Compare'&&result&&(needsDetailedYears(result)?<p>Open a scenario to download all annual results, its energy, financial or investment workbook and available dispatch.</p>:<div className="actions"><button disabled={busy||pendingSize||dirty} onClick={exportResults}>Export Excel comparison</button></div>)}
 {tab==='Compare'&&<BudgetComparison result={result} stale={dirty} onBau={openBau} onInspect={inspectScenario}/>}
 {tab==='Compare'&&<ScenarioComparison result={result} stale={dirty} busy={busy||pendingSize} onBau={openBau} onInspect={inspectScenario} onAdopt={adoptSolution}/>}

 {tab === 'BoQ rates' && <BoqGuide project={p} items={spec.boq_items} change={change} busy={busy} onOpen={navigate} focusPath={focusPath} onPreliminary={()=>{setting('investment_mode','Preliminary component costs');navigate('Investment costs')}}/>}
 {inResults && <>{!result||!chosen ? <div className="empty"><h2>No results yet</h2><p>Review your data and run a simulation or optimization.</p></div> : <>
   {result.results.length>1&&<div className="result-scenario">
     <Field label="Scenario" disabled={busy||pendingSize} value={chosen.name} options={result.results.map((x:D)=>x.name)} change={(v:string)=>inspectScenario(result.results.findIndex((x:D)=>x.name===v))}/>
     <button type="button" disabled={busy||pendingSize} onClick={()=>navigate('Compare')}>{isAnalysis(p)?'Compare scenarios':'Compare budget solutions'}</button>
   </div>}
   {tab==='Pareto'?<>
     <ParetoResults key={chosen.name} entry={chosen} currency={currency} busy={busy||pendingSize} stale={dirty||!freshness.fresh} onSelect={choosePareto}/>
     <div className="actions">
       <button type="button" disabled={busy||pendingSize} onClick={()=>navigate('Dashboard')}>View existing result</button>
       {hasFrontier&&<button type="button" disabled={busy||pendingSize||dirty||!freshness.fresh} onClick={exportPareto}>Download all Pareto designs (.zip)</button>}
     </div>
   </>:pendingSize&&tab!=='Energy'?<section className="card" role="status">Calculating dispatch and cash flows for your selection…</section>:<>
     <div className="result-switcher">
       <div className="result-design">
         <div aria-label="Calculated capacities">
           {keys.filter(k=>Number(displayedSizes[k])>0).map(k=><span key={k}>{({pv:'PV',battery:'BESS',power:'PCS',diesel:'Diesel',grid:'Grid limit'} as D)[k]} <b>{money(displayedSizes[k],3)} {k==='pv'?'kWp':k==='battery'?'kWh':'kW'}</b></span>)}
           {resolved.settings.pv_inverter_kw>0&&r.new_sizes?.pv>0&&<span>PV inverter <b>{money(resolved.settings.pv_inverter_kw,3)} kW AC</b></span>}
         </div>
         {hasFrontier&&<button type="button" disabled={busy||pendingSize} onClick={()=>navigate('Pareto')}>Change Pareto solution</button>}
       </div>
       <nav aria-label="Results" className="result-sections">
         {Object.entries(resultTabs).map(([route,label])=><button type="button" key={route} disabled={busy||pendingSize} aria-current={resultKey===route?'page':undefined} onClick={()=>navigate(route)}>{label}</button>)}
       </nav>
     </div>
     {tab==='Dashboard'&&<SizingBasis project={resolved} entry={chosen}/>}
     {tab==='Export'&&<section className="card result-downloads">
       {hasFinancialStatement(p)&&<p>The combined annual workbook includes a Financial Statement snapshot from Economics. Save the project JSON to keep the assumptions.</p>}
       <ReportMenu result={result} entry={rawChosen} boqEnabled={boqWorkbookEnabled(p)} busy={busy||pendingSize||dirty||!freshness.fresh} onGlobal={exportGlobal} onPareto={exportPareto} onAnnual={exportAnnual} onDetails={exportResults} onArchive={exportArchive} onBoq={openBoq}/>
       <div className="actions">
         <button disabled={busy||pendingSize||dirty||!freshness.fresh} title={freshness.fresh?undefined:'Recalculate before downloading the run.'} onClick={() => download(exportName(p,'Run','json',runScope(result)), JSON.stringify(runForDownload(result,p)))}>Download run JSON</button>
         <button type="button" disabled={busy||pendingSize} onClick={()=>download(exportName(p,'Project','json'),JSON.stringify(makeSnapshot(p,freshness.fresh?result:undefined,selected,currentUI)))}>Download project JSON</button>
       </div>
     </section>}
     {(chosen.case.entered_changes || chosen.case.changes || []).length > 0 && <details><summary>Inputs changed in this scenario</summary><ul>{(chosen.case.entered_changes || chosen.case.changes || []).map((ch: D, i: number) => <li key={i}>{scenarioVariables().find(v => v.target === ch.target.replace(/^years\.\d+\./, 'years.*.'))?.label || ch.target}: <b>{String(ch.value)}</b>{ch.target.startsWith('years.') ? ' · year ' + ch.target.split('.')[1] : ''}</li>)}</ul></details>}{!r.within_budget && <div className="error">Selected design exceeds this scenario’s budget. Simulation is shown, but this is not a budget-compliant design.</div>}{chosen.search?.error&&<div className="error">{chosen.search.error}</div>}{r.reserve_shortfall_kWh>0&&<div className="warning">The selected battery has {money(r.reserve_shortfall_kWh,2)} kWh less usable storage than the configured reserve requires. Increase battery capacity or review the reserve.</div>}{!r.feasible&&(r.continuity_violation??r.violation)>1e-6&&<div className="warning">The selected design does not meet the configured continuity targets. Unserved energy is shown explicitly.</div>}

 {tab==='Warnings'&&<StudyWarnings entry={chosen} sources={chosen.inputs?.sources||result.project.sources||[]} busy={busy||dirty||pendingSize} currency={currency} onApply={w=>adoptSolution(chosen.name,w)} onKeep={id=>{markUnsaved();Result({...result,results:result.results.map((entry:D)=>entry.name!==chosen.name?entry:{...entry,warning_decisions:{...entry.warning_decisions,[id]:true}})});}}/>}
 {tab==='Executive Summary'&&<><div className="actions"><button type="button" disabled={busy||pendingSize} onClick={openKpis}>Edit financial KPIs</button></div><ExecutiveSummary kpis={kpis} key={chosen.name} entry={chosen} currency={currency} stale={!!(dirty||busy||pendingSize)}/></>}
 {['Dashboard','Business Plan'].includes(tab)&&(tab==='Business Plan'&&!headlineKpis.length?<div className="actions"><button type="button" disabled={busy||!!pendingSize} onClick={openKpis}>Edit financial KPIs</button></div>:<KpiCards key={chosen.name} entry={chosen} currency={currency} kpis={headlineKpis} stale={!!(dirty||pendingSize)} disabled={!!(busy||pendingSize)} onEdit={openKpis}/> )}
 {tab==='Dashboard'&&<section className="card"><div className="actions"><button type="button" className="primary" onClick={()=>navigate('Executive Summary')}>Executive Summary</button><button onClick={()=>navigate('Warnings')}>Warnings · {warningCount(chosen)}</button><button onClick={()=>navigate('Business Plan')}>Cash flow and payback</button>{!preliminary(resolved||p)&&<button type="button" onClick={()=>navigate('BoQ')}>Bill of quantities</button>}<button disabled={busy||dirty||pendingSize} onClick={exportCash}>Download cash flow Excel</button></div>{r.sizing_year&&<p>Service reference · Year {r.sizing_year.year} · {r.sizing_year.profile} · {money(r.sizing_year.load,0)} kWh demand · {money(r.sizing_year.unserved,1)} kWh unmet. The energy limits apply to this year and the entire horizon.</p>}{r.service&&<p><strong>{r.service.failed} of {r.service.periods}</strong> periods missed the minimum service target.</p>}{r.discounted_pbp!=null&&<p>Discounted payback vs BAU · Year <b>{r.discounted_pbp}</b></p>}</section>}
 {tab==='Dashboard'&&chosen.search?.pareto&&!hasFrontier&&<ParetoResults entry={chosen} currency={currency} busy={busy||pendingSize} stale={dirty||!freshness.fresh} onSelect={choosePareto}/>}
 {tab==='Dashboard'&&r.autonomy&&<AutonomyResult data={r.autonomy} stale={dirty||!!pendingSize||!freshness.fresh}/>}
 {tab==='Dashboard'&&<ResultsDashboard kpis={kpis} entry={chosen} currency={currency} stale={dirty&&!pendingSize} onEnergy={()=>navigate('Energy')} onFinance={()=>navigate('Business Plan')} onBudget={openBudget} onBau={openBau}/>}
 {tab==='Dashboard'&&<RunAudit entry={chosen} stale={!!(dirty||busy||pendingSize)}/>}
 {tab === 'Energy' && <>
   <EnergyFlowOverview key={chosen.name} entry={chosen} stale={dirty||pendingSize}/>
   <InstalledSizes result={r}/>
 {resolved.settings.pv_inverter_kw>0&&r.new_sizes?.pv>0&&<section className="card">
   <h2>New PV and inverter</h2>
   <div className="metrics">
     <div><span>New panels</span><strong>{money(r.new_sizes.pv,2)} kWp</strong></div>
     <div><span>Fixed inverter</span><strong>{money(resolved.settings.pv_inverter_kw,2)} kW AC</strong></div>
     <div><span>DC/AC ratio</span><strong>{money(r.new_sizes.pv/resolved.settings.pv_inverter_kw,2)}</strong></div>
     <div><span>Inverter clipping · year 1</span><strong>{money(r.annual[0].pv_clipping,1)} kWh</strong></div>
   </div>
   <p>Clipping is energy lost above the inverter limit. Curtailed PV is available AC energy that could not be used, stored or exported.</p>
   <button type="button" disabled={busy} onClick={()=>{navigate('Components');FocusPath('settings.pv_inverter_kw')}}>Edit inverter power</button>
 </section>}
 <section className="card"><h2>Are these the sizes you want to use?</h2><HelpNote title="Changing selected capacities" label="How manual size changes affect results">Change any Selected size. The tool reruns fixed-size dispatch and updates Energy, Business Plan and the selected investment estimate. Suggested sizes remain visible. Battery power updates automatically as selected capacity × C-rate. Change the C-rate in Component sizes before running a new study.</HelpNote>{resolved.settings.study==='Optimize'&&<p>{chosen.search?.error?'No design within the budget exists at the entered minimum and fixed capacities.':chosen.manual_override?'These capacities were manually selected.':chosen.search?.complete?'Every combination on the chosen grid was checked.':`These are the best sizes found by ${chosen.search?.method||resolved.settings.search_method||'the selected search method'}; not every grid combination was checked.`} {chosen.search?.evaluations??0} designs simulated. {chosen.budget_variant==='without'&&'Technical limits and size steps still apply.'}</p>}<div className="tablewrap"><table><thead><tr><th>Component</th><th>Suggested size</th><th>Selected size</th><th>Unit</th></tr></thead><tbody>{keys.filter(k => componentSelected(resolved, k)).map(k => <tr key={k}><th>{labels[k]}</th><td>{money((chosen.suggested_sizes || r.sizes)[k])}</td><td>{k==='power'?<span aria-label={'Selected ' + labels[k]}>{linkedPowerText(Object.hasOwn(selected[chosen.name]||{},'battery')?selected[chosen.name].battery:r.sizes.battery,resolved.settings.c_rate)} · from C-rate</span>:<input aria-label={'Selected ' + labels[k]} disabled={(busy&&!pendingSize) || !['current','sizes-changed'].includes(freshness.reason) || (k === 'grid' && resolved.settings.system === 'Off-grid')} type="number" min="0" step="any" value={Object.hasOwn(selected[chosen.name]||{},k)?(selected[chosen.name][k]??''):r.sizes[k]} onChange={e => resize(chosen.name, k, e.target.value === '' ? null : Number(e.target.value))}/>}</td><td>{k === 'pv' ? 'kWp' : k === 'battery' ? 'kWh' : 'kW'}</td></tr>)}</tbody></table></div><button className="primary" disabled={pendingSize || busy || dirty} onClick={() => adoptSolution(chosen.name)}>Use selected solution as base project</button></section><div className="metrics"><div><span>Load served</span><strong>{money(r.served_pct, 2)}%</strong></div><div><span>Unserved energy · horizon</span><strong>{money(r.unserved, 1)} kWh</strong></div>{benefit!=null&&<div><span>Economic NPV vs BAU · full horizon</span><strong>{(benefit>0?'+':'')+money(benefit,0)+' '+currency}</strong><button onClick={()=>navigate('Business Plan')}>View financial details</button></div>}</div> {(componentSelected(resolved,'battery')||chosen.bau&&componentSelected(resolved,'battery','bau_components'))&&<section className="card">
 <h2>BESS charging by source · kWh</h2>
 <div className="tablewrap"><table><thead><tr><th>Year</th><th>System</th><th>PV</th><th>Grid</th><th>Diesel</th><th>Total before losses</th></tr></thead>
 <tbody>{r.annual.map((a:D,i:number)=>[
   ...(chosen.bau?.annual?.[i]&&componentSelected(resolved,'battery','bau_components')?[{label:'BAU',row:chosen.bau.annual[i]}]:[]),
   ...(componentSelected(resolved,'battery')?[{label:'Project',row:a}]:[])
 ].map(({label,row})=><tr key={label+a.year}><th>{row.year}{row.estimated?' (estimate)':''}</th><th>{label}</th>
 {['pv_charge','grid_to_battery','diesel_to_battery','charge'].map(k=><td key={k}>{money(row[k]??0,1)}</td>)}</tr>))}</tbody></table></div>
 </section>}{result.dispatch_window&&<section className="card"><h2>Dispatch by year</h2><p>The annual report includes every year. This study loads one simulated year at a time to reduce memory use. Download it below or open Export for the ZIP of all simulated years.</p><label>Show year <select value={r.dispatch.length?result.dispatch_window.year:''} disabled={busy} onChange={e=>loadDispatch(rawChosen,Number(e.target.value))}><option disabled value="">Choose year</option>{r.annual.filter((a:D)=>!a.estimated).map((a:D)=><option key={a.year} value={a.year}>Year {a.year} · {a.profile}</option>)}</select></label></section>}
 {r.dispatch.length>0&&<section className="card"><h2>Dispatch charts</h2>{!result.dispatch_window&&r.annual.some((a:D)=>a.estimated)&&<label>Start chart at simulated year <select value={chartRows[0]?.year||''} onChange={e=>Offset(Math.max(0,r.dispatch.findIndex((d:D)=>d.year===Number(e.target.value))))}>{r.annual.filter((a:D)=>!a.estimated).map((a:D)=><option key={a.year} value={a.year}>Year {a.year}</option>)}</select> Charts stop before any gap in the simulated years.</label>}<div className="formgrid"><Field label="Chart title" type="text" value={chartTitle} change={ChartTitle}/><Field label="First interval" value={offset + 1} change={(v: number) => Offset(Math.max(0, Math.min(r.dispatch.length - 1, v - 1)))}/><Field label="Intervals shown" value={windowSize} change={(v: number) => WindowSize(Math.max(1, Math.min(r.dispatch.length, Number(v)||1)))}/></div><DispatchPlots entry={chosen} project={resolved} rows={chartRows} title={chartTitle} currency={currency} series={series} setSeries={Series}/></section>}{featureEnabled(resolved,'demand_categories')&&<DemandResults entry={chosen}/>}<ServiceSummary result={r}/>{r.dispatch.length>0&&<section className="card"><h2>{result.dispatch_window?"Dispatch · year "+result.dispatch_window.year:"All simulated intervals"}</h2>{!result.dispatch_window&&<p>For reading or printing in Excel, download the formatted workbook. It contains one Dispatch sheet per simulated year, supporting detail sheets and a field guide. Values retain their full precision and display two decimals.</p>}<HelpNote title="Reading dispatch results">Powers are averages over the input interval. Startup and service are calculated in sequence, so a row can contain discharge followed by recharge. Total diesel includes energy sent to BESS. The columns below show actual startup duration, remaining delay, priority energy not served and diesel-to-BESS power.</HelpNote><div className="actions"><button className="primary" disabled={busy||pendingSize||dirty} onClick={exportDispatch}>Download dispatch Excel (.xlsx)</button><button disabled={busy||pendingSize||dirty} onClick={() => download(exportName(p,'Dispatch '+(result.dispatch_window?'year '+result.dispatch_window.year+' ':'')+currency,'csv',chosen.name), csv(reportingDispatchRows(chosen)), 'text/csv')}>CSV for data processing ({currency})</button><button disabled={!tablePage} onClick={() => TablePage(tablePage - 1)}>Previous 100</button><button disabled={(tablePage + 1) * 100 >= r.dispatch.length} onClick={() => TablePage(tablePage + 1)}>Next 100</button></div><p>Intervals {tablePage * 100 + 1}–{Math.min(r.dispatch.length, (tablePage + 1) * 100)} of {r.dispatch.length}</p><div className="tablewrap"><table><thead><tr>{Object.keys(r.dispatch[0]).map(k => <th key={k}>{['grid_price','export_price'].includes(k)?k+' ('+currency+'/kWh)':k}</th>)}</tr></thead><tbody>{r.dispatch.slice(tablePage * 100, (tablePage + 1) * 100).map((d: D, i: number) => <tr key={i} className={d.unserved > 1e-7 ? 'unserved' : ''}>{Object.entries(d).map(([key,value]) => <td key={key}>{typeof value === 'number' ? money(reportingDispatchValue(chosen,key,value), 3) : String(value)}</td>)}</tr>)}</tbody></table></div></section>}</>}
 {tab === 'Business Plan' && <>
 <FinanceResults project={p} entry={chosen} currency={currency} stale={!!(busy||pendingSize||dirty)} onEdit={isAnalysis(p)?undefined:()=>navigate('Annual adjustments')}/>
 <details className="card kpi-ledger"><summary>Investment and comparison with BAU · calculation details</summary>
 <CashFlowComparison kpis={kpis} entry={chosen} currency={currency} onBau={openBau}/>{preliminary(resolved)&&<CapexBreakdown boq={r.boq} currency={currency} entry={chosen}/>}<section className="card"><h2>Investment and funding</h2><p>Cost basis: {investmentLabel(resolved)}. NPV uses the whole project. The production LCOE includes only the PV and battery system.</p><div className="tablewrap"><table><tbody>{[[preliminary(resolved)?'Gross preliminary CAPEX':'Gross BoQ CAPEX', r.boq.gross], ['Grants', r.boq.grants], ['Community contribution', resolved.settings.community_contribution], ['Net initial investment', r.boq.equity], ['Absolute project NPV', r.financial.npv], ...(chosen.bau ? [['Absolute BAU NPV', chosen.bau.financial.npv]] : [])].map(([k, v]) => <tr key={String(k)}><th>{k}</th><td>{money(v)} {currency}</td></tr>)}</tbody></table></div></section></details>
 <CashStatement onGlobal={exportGlobal} kpis={kpis} entry={chosen} currency={currency} disabled={busy||pendingSize||dirty} onExport={exportCash}/>
 <details className="card kpi-ledger"><summary>Discounted cash flow and formulas</summary><section className="card"><Plot rows={[{ year: 0, npv: -r.boq.equity }, ...r.financial.years.map((y: D, i: number) => ({ year: y.year, npv: -r.boq.equity + r.financial.years.slice(0, i + 1).reduce((a: number, b: D) => a + b.discounted_cash, 0) }))]} title="Project cumulative discounted cash flow · absolute" unit={currency} x="year" series={[{ key: 'npv', label: 'Project', color: '#069a8e' }]}/><HelpNote title="NPV and LCOE equations" label="Financial formulas and terms"><p>NPV versus BAU = −(net investment of project − net investment of BAU) + Σ (project flowₜ − BAU flowₜ) × DFₜ. DFₜ = DFₜ₋₁ / (1 + rₜ), starting from DF₀ = 1.</p><p>The BAU is simulated first with the same demand, economic years and blackout calendar. A positive NPV versus BAU means the project improves the modeled economic outcome. Each case also has an absolute discounted value, shown only as a reconciliation detail.</p><p>PV + BESS LCOE = (gross direct PV, battery and PCS investment + discounted direct maintenance and replacements − discounted residual value) ÷ discounted PV generation after curtailment.</p><p>Solar energy entering storage is counted once, at production. Grid and diesel costs, grants, distribution, sales and unserved-energy penalties are excluded. Retained equipment contributes its future direct costs. DF is the discount factor, r the annual discount rate, and t the economic year. Net initial investment is gross CAPEX minus grants and contributions. Annual cash flow includes revenues, OPEX, unserved-energy cost, replacements and residual value. The annual workbook links the cash flows. IRRs are snapshots of the simulation.</p></HelpNote></section></details></>}
 {tab === 'BoQ' && preliminary(resolved||p)&&<section className="card"><h2>{investmentLabel(resolved||p)}</h2><p>See the component costs and any added CAPEX items in the Business Plan.</p><button onClick={()=>navigate('Business Plan')}>Open Business Plan</button></section>}
 {tab === 'BoQ' && !preliminary(resolved||p)&&<section className="card"><h2>Bill of quantities</h2><p>Selected sizes feed quantities. ADV item and tax bases are preserved. Containers are explicit; spare meters use the meter rate. Amounts are shown in {currency}. Input currencies and exchange-rate assumptions are recorded in the Excel report.</p><div className="tablewrap"><table><thead><tr><th>Item</th><th>Description</th><th>Quantity</th><th>Unit</th><th>Rate / base</th><th>Total ({currency})</th></tr></thead><tbody>{[...spec.boq_items, ...[87, 88, 89, 90].map((row, i) => ({ row, code: 'D.1.' + (i + 2), label: ['Logistics', 'Import duties', 'VAT', 'EPC mark-up'][i], unit: 'fraction' }))].map((x: D) => <tr key={x.row}><td>{x.code}</td><td className="wrap">{x.label}</td><td>{money(r.boq.quantities[x.row], 3)}</td><td>{x.unit}</td><td>{money(r.boq.rates[x.row])}</td><td>{money(r.boq.totals[x.row])}</td></tr>)}<tr className="total"><th colSpan={5}>TOTAL</th><td>{money(r.boq.gross)}</td></tr></tbody></table></div><HelpNote title="BoQ tax and subtotal bases">Logistics, duties and VAT use selected ADV subtotal bases, not a blanket percentage of the grand total. EPC retains the ADV basis excluding logistics. The Excel report shows all bases as formulas.</HelpNote></section>}
 </>}</>}</>}
 {tab === 'About the tool' && <article className="card"><h2>From demand to a design you can explain.</h2><p>Engreen compares PV, battery, diesel and grid configurations using supplied load profiles, explicit operating rules and discrete size steps with Genetic algorithm, Fast search or Complete search. Multi-objective studies compare a Pareto frontier for two or three explicit goals.</p><div className="steps"><div><b>Define</b><p>Users, profiles, assumptions, costs and objective.</p></div><div><b>Size</b><p>Explore capacities within stated limits and budgets.</p></div><div><b>Review</b><p>Accept or override any suggested capacity.</p></div><div><b>Explain</b><p>Inspect dispatch, financial equations and BoQ.</p></div></div><h3>Site first, Excel when you need it</h3><p>Configure every input on this site. Profiles can be entered, pasted or imported. Use your own sizes or optimize within ranges, then change any selected capacity and resimulate. Export Excel only when you want the complete input, formula and result record.</p><h3>No hidden AI decisions</h3><p>No generative AI is used during import, optimization, simulation or financial calculations. Randomness has an explicit seed. PVGIS and ECB are external data sources requested by the user. Missing information is never silently invented.</p><h3>Limits</h3><p>Genetic algorithm and Fast search do not prove global optimality. Complete search checks the chosen discrete grid, subject to its stated combination limit. Multi-objective NSGA-II returns trade-offs among evaluated feasible designs; a complete frontier is claimed only when the full allowed grid has been checked. Interval-based dispatch cannot certify sub-second electrical continuity. Annual category shares allocate demand; they are not independently measured category profiles. Sample annualization does not replace a chronological full-year reliability study.</p><p>Your project stays in this browser or in exported files. PVGIS receives only location and PV settings; ECB receives no load data.</p><a href="https://joint-research-centre.ec.europa.eu/photovoltaic-geographical-information-system-pvgis/using-pvgis-5/api-non-interactive-service_en" target="_blank" rel="noreferrer">Official PVGIS API</a> · <a href="https://www.ecb.europa.eu/stats/policy_and_exchange_rates/euro_reference_exchange_rates/html/index.en.html" target="_blank" rel="noreferrer">ECB reference rates</a></article>}
 {tab === 'Code & methodology' && <section className="card"><h2>Read the calculation, not just its answer</h2><p><b>model.py:</b> input checks, dispatch, detailed BoQ, cash flows and genetic algorithm. <b>run_audit.py</b> checks energy and financial balances and calculates the cost of the next size step. <b>investment.py / investment_options.json:</b> base costs, additional CAPEX items and the choice of investment method. <b>system_config.py / system_options.json:</b> included components and optional inputs. <b>project_io.py:</b> imports, PVGIS alignment and ECB conversion. <b>reports.py:</b> native Excel equations and editable charts. The site and the standalone Excel support the same study activities with their own calculation and data connections. The downloaded site report records the equations used in this run.</p><div className="actions">{['model.py', 'sizing_search.py', 'run_audit.py', 'pareto.py', 'dispatch_report.py', 'existing_assets.py', 'existing_options.json', 'search_options.json', 'investment.py', 'investment_options.json', 'system_config.py', 'system_options.json', 'project_io.py', 'reports.py', 'README_EN.md'].map(n => <button key={n} onClick={() => openCode(n)}>{n}</button>)}<a className="button" href={'/' + codeFile} download>Download selected file</a></div><pre className="source">{code}</pre></section>}
 {tab==='My projects'&&<SavedProjectManager onManage={manageSavedProjects} items={saved} status={savedStatus} error={savedError} busy={busy||pendingSize} currentName={projectActive?(p.settings.name||'Unnamed project'):''} purpose={importPurpose} backLabel={backLabel} onOpen={openSavedProject} onBack={backFromProjects} onImport={()=>openProjectFile(importPurpose)} onRefresh={refreshSavedProjects} onSave={saveSnapshot}/>}

 <CalculationProgress busy={busy} progress={calculationProgress} logs={logs} onCancel={cancel}/>
 {projectActive&&pages(p).includes(tab) && <nav className="wizardfooter" aria-label="Page controls"><button disabled={busy} onClick={()=>navigate(pages(p)[pages(p).indexOf(tab)-1]||'Overview')}>{pages(p).indexOf(tab)===0?'Back to project overview':'Back'}</button><div><b>{pageNames[tab] || tab}</b><span>{tab === 'Review' ? 'Check and confirm your study above' : 'Next: ' + (pageNames[pages(p)[pages(p).indexOf(tab) + 1]] || pages(p)[pages(p).indexOf(tab) + 1])}</span></div>{tab !== 'Review' && <button className="primary" disabled={busy} onClick={continueStep}>Continue to {pageNames[pages(p)[pages(p).indexOf(tab)+1]]||pages(p)[pages(p).indexOf(tab)+1]}</button>}</nav>}
 <footer>Engreen · Explicit assumptions, traceable results.</footer></main></div>;
}
