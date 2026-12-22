'use client';
import InfoPopover,{HelpNote} from './InfoPopover';
import {useEffect, useMemo, useRef, useState} from 'react';
import {mergeImportedProfiles, profileImportPlan, type ImportMode} from './profile-import';
import {scopedColumns,columnImportPlan,mergeProfileColumns,type ProfileScope} from './profile-inputs';
import {scenarioProfileFields} from './scenario-workspace';
import {inputCurrency} from './currency-inputs';
import {loadOnlyScenario,resolveScenarioInputs} from './system-options';
import './profile-import.css';

type D = Record<string, any>;
type Source = {name:string; data:ArrayBuffer};
type Props = {project:D; onChange:(project:D)=>void; callWorker:(type:string,payload:D,file?:ArrayBuffer)=>Promise<any>; busy:boolean; onMessage?:(message:string)=>void;scope?:ProfileScope|'all';loadOnly?:{index:number;name:string}};
const allFields = [
  ['profile','Profile name'],['timestamp','Interval start'],['load_kW','Average load (kW)'],['load_kWh','Interval energy (kWh)'],
  ['pv_capacity_factor','PV AC factor (0–1)'],['irradiance_W_m2','Irradiance (W/m²)'],['grid_available','Grid available (0 or 1)'],
  ['grid_price','Grid purchase price / kWh'],['export_price','Export price / kWh'],['priority_load_kW','Priority load (kW)']
];
const valueText = (value:any) => value == null || value === '' ? '—' : typeof value === 'object' ? JSON.stringify(value) : String(value);
const count = (value:number) => value.toLocaleString('en-GB');
const supported = (value:any):value is number => typeof value === 'number' && [.25,.5,1].includes(value);
const importErrorMessage = (value:string) => {
  if (!value.includes('Traceback')) return value;
  if (value.includes('is not a valid print titles definition')) return 'The workbook contains invalid print settings. Its load values have not been imported.';
  const messages = [...value.matchAll(/^(?:[\w.]*Error|Exception):\s*(.+)$/gm)];
  return messages.at(-1)?.[1] || 'The file could not be read. Check the selected format and table layout, or paste the profile table.';
};

export default function ProfileImport({project,onChange,callWorker,busy,onMessage,scope='all',loadOnly}:Props) {
  const fields=allFields.filter(([key])=>!loadOnly||key!=='priority_load_kW').filter(([key])=>scopedColumns[scope==='all'?'load':scope].includes(key)).filter(([key])=>scope!=='prices'||key!=='export_price'||scenarioProfileFields(project).includes(key));
  const series=scope==='grid'||scope==='prices';
  const mappingForScope=(mapping:D)=>Object.fromEntries(Object.entries(mapping).filter(([key])=>fields.some(([field])=>field===key)));
  const valueFields=(mapping:D)=>fields.filter(([key])=>!['profile','timestamp'].includes(key)&&mapping[key]!=null).map(([key])=>key);
  const [entryMode, EntryMode] = useState<'file'|'paste'>('file'), [paste, Paste] = useState('');
  const [source, Source] = useState<Source|null>(null), [inspection, Inspection] = useState<D|null>(null), [parsed, Parsed] = useState<D|null>(null);
  const [options, Options] = useState<D>({delimiter:'auto',profile_name:'Base',mapping:{},decimal:'dot',date_format:'iso'});
  const [tableDirty, TableDirty] = useState(false), [working, Working] = useState(false), [error, ErrorText] = useState('');
  const [mode, Mode] = useState<ImportMode>('add'), [step, Step] = useState<number|null>(null), [confirmed, Confirmed] = useState(false), [projectConfirmed, ProjectConfirmed] = useState(false);
  const [selected,SelectProfile]=useState('');
  const base=loadOnly&&project.scenarios[loadOnly.index]?resolveScenarioInputs(project,project.scenarios[loadOnly.index]):null;
  const ids=[...new Set<string>((base?.years||[]).map((y:D)=>String(y.profile)))];
  const previewLoad=useMemo(()=>{
    if(!loadOnly||!parsed)return null;
    try{return {data:loadOnlyScenario(project,loadOnly.index,loadOnly.name,parsed,selected)};}
    catch(cause){return {error:(cause as Error).message};}
  },[project,loadOnly?.index,loadOnly?.name,parsed,selected]);
  const generation = useRef(0);
  useEffect(() => () => {generation.current += 1;}, []);
  const disabled = busy || working;

  function invalidate() {Parsed(null); Confirmed(false); ErrorText('');}
  function changeOption(key:string, value:any, sourceChange=false) {
    Options(current => ({...current,[key]:value})); invalidate();
    if (sourceChange) TableDirty(true);
  }
  function acceptPreview(result:D){
    Parsed(result);Step(supported(result.summary.inferred_step)?result.summary.inferred_step:supported(project.settings.step)?project.settings.step:null);
    if(!loadOnly&&scope==='load'&&!columnImportPlan(project,result,valueFields(result.source.mapping),result.summary.inferred_step??project.settings.step).error)Mode('update-values');
  }
  async function inspect(next:Source, config:D={}) {
    const request = ++generation.current;
    Working(true); ErrorText(''); Parsed(null); Inspection(null); Confirmed(false); ProjectConfirmed(false); Source(next);
    try {
      const result = await callWorker('inspect_import',{name:next.name,...config,...(scope!=='all'?{as_profile:true}:{})},next.data.slice(0));
      if (request !== generation.current) return;
      Inspection(result); TableDirty(false); Mode(series?'update-values':'add');
      const detected={delimiter:result.delimiter || 'auto', sheet:result.sheet, header_row:result.header_row, mapping:mappingForScope(result.mapping || {}), decimal:result.decimal || 'dot', date_format:result.date_format || 'iso', profile_name:project.profiles?.[0]?.profile||'Base', as_profile:scope!=='all'||config.as_profile || false};
      Options(detected);
      // Recognized tables go straight to a reviewable preview. Mapping is still editable.
      const mapped=detected.mapping;
      const recognized=mapped.timestamp!=null&&(scope==='grid'?mapped.grid_available!=null:scope==='prices'?mapped.grid_price!=null||mapped.export_price!=null:mapped.load_kW!=null||mapped.load_kWh!=null);
      if(result.kind==='profiles'&&recognized){
        try{
          const preview=await callWorker('parse_import',{name:next.name,options:{...detected,scope,intent:'profiles'}},next.data.slice(0));
          if(request!==generation.current)return;
          acceptPreview(preview);
        }catch(cause){if(request===generation.current)ErrorText('Check the detected columns and formats below. '+String((cause as Error).message||cause));}
      }
    } catch (cause) {if (request === generation.current) ErrorText(String((cause as Error).message || cause));}
    finally {if (request === generation.current) Working(false);}
  }
  async function chooseFile(file:File|undefined) {
    if (!file) return;
    try {await inspect({name:file.name,data:await file.arrayBuffer()});}
    catch (cause) {ErrorText(String((cause as Error).message || cause));}
  }
  async function preview() {
    if (!source) return;
    const request = ++generation.current;
    Working(true); ErrorText(''); Parsed(null); Confirmed(false);
    try {
      const result = await callWorker('parse_import',{name:source.name, options:{...options,mapping:mappingForScope(options.mapping||{}),scope,intent:'profiles'}},source.data.slice(0));
      if (request !== generation.current) return;
      acceptPreview(result);
    } catch (cause) {if (request === generation.current) ErrorText(String((cause as Error).message || cause));}
    finally {if (request === generation.current) Working(false);}
  }
  function clear() {generation.current += 1; Source(null); Inspection(null); Parsed(null); ErrorText(''); Confirmed(false); ProjectConfirmed(false); TableDirty(false);}
  function applyProfiles() {
    if (!parsed || (mode!=='add'&&!confirmed) || step === null) return;
    try {
      const next = series||mode==='update-values'?mergeProfileColumns(project,parsed,valueFields(parsed.source.mapping),step,scope):mergeImportedProfiles(project,parsed,mode,step);
      onChange(next); onMessage?.(`${series||mode==='update-values'?'Updated':'Imported'} ${count(parsed.profiles.length)} intervals in ${parsed.summary.profiles.length} profile(s). Review the supplied values before running.`); clear();
    } catch (cause) {ErrorText(String((cause as Error).message || cause));}
  }
  function applyProject() {
    if (!inspection?.project || !projectConfirmed) return;
    const next = structuredClone(inspection.project);
    if (next.reference_import) next.reference_import = {...next.reference_import,acknowledged:true,acknowledged_at:new Date().toISOString()};
    next.settings.inputs_reviewed = false;
    onChange(next); onMessage?.(`Imported project inputs from ${source?.name}. ${inspection.summary.intervals ? 'Review the imported inputs before running.' : 'The workbook has no demand rows; add a profile before running.'}`); clear();
  }
  const plan = useMemo(()=>parsed ? series||mode==='update-values'?columnImportPlan(project,parsed,valueFields(parsed.source.mapping),step):profileImportPlan(project,parsed,mode,step) : null,[project,parsed,mode,step,scope]);
  const columnSelect = ([key,label]:string[]) => <label className="field" key={key}><span>{label}</span><select aria-label={`Import column for ${label}`} disabled={disabled} value={options.mapping?.[key] ?? ''} onChange={event => changeOption('mapping',{...options.mapping,[key]:event.target.value === '' ? null : Number(event.target.value)})}><option value="">Not supplied</option>{inspection?.headers.map((header:string,index:number) => <option key={index} value={index}>{index+1}. {header || '(unnamed column)'}</option>)}</select></label>;

  return <section className="card profileimport" aria-label="Import profiles or a project workbook">
    <span className="eyebrow">FILE OR COPIED TABLE</span><h2>{loadOnly?'Load only':scope==='grid'?'Import grid availability':scope==='prices'?'Import interval prices':scope==='load'?'Import load data':'Import with a preview'}</h2>
    {loadOnly&&<><p>Upload one demand curve with the same timestamps as <b>{project.scenarios[loadOnly.index]?.name}</b>. Only kW or kWh is replaced. Solar production inputs, priority load, tariffs, outage settings, equipment and budget are copied. The starting scenario stays unchanged.</p>
     {ids.length>1&&<label className="field">Apply the curve to<select value={selected} onChange={ev=>SelectProfile(ev.target.value)}>
      <option value="">All years (requires matching calendars)</option>
      {ids.map(id=><option key={id} value={id}>Years using {id}</option>)}
     </select></label>}</>}
    <p>{series?'Import a CSV or Excel table with dates matching your load calendar. Only the values for this section are updated.':scope==='load'?'Upload the load profile you already created in Excel, import a CSV, or paste its table. Your file supplies both dates and consumption; you do not need to create empty rows.':'Use a CSV, an Excel profile, or paste a table with headers. Review the detected columns and time step, then decide which profiles to keep. An Engreen project workbook opens as a separate project preview.'}</p>
    {scope==='load'&&<p className="profileimport-start-note">15, 30 and 60 minute intervals are supported. Supply average power in kW or energy in kWh for each interval. You will see a preview before any project data changes.</p>}
    <div className="profileimport-tabs" role="group" aria-label="Import source">
      <button type="button" aria-pressed={entryMode==='file'} disabled={disabled} onClick={()=>{if(entryMode!=='file')clear();EntryMode('file');}}>Choose a file</button>
      <button type="button" aria-pressed={entryMode==='paste'} disabled={disabled} onClick={()=>{if(entryMode!=='paste')clear();EntryMode('paste');}}>Paste a table</button>
    </div>
    {entryMode==='file' ? <label className="field profileimport-file"><span>Excel, CSV or tab-separated file</span><input type="file" accept=".xlsx,.csv,.tsv,.txt" disabled={disabled} onChange={event=>{void chooseFile(event.target.files?.[0]);event.target.value='';}}/></label> : <div className="profileimport-paste"><label className="field"><span>Table including its header row</span><textarea aria-label="Table to import" rows={5} value={paste} disabled={disabled} onChange={event=>{Paste(event.target.value);clear();}} placeholder={'timestamp;load_kW\n2027-01-01 00:00;1,5\n2027-01-01 01:00;2,0'}/></label><button type="button" disabled={disabled||!paste.trim()} onClick={()=>void inspect({name:'Pasted table.csv',data:new TextEncoder().encode(paste).buffer as ArrayBuffer})}>Inspect pasted table</button></div>}
    {working && <p role="status">Reading and checking the supplied table…</p>}
    {error && <div className="profileimport-error" role="alert"><p>{importErrorMessage(error)}</p>{importErrorMessage(error)!==error&&<details><summary>Technical details</summary><pre>{error}</pre></details>}</div>}
    {inspection?.warnings?.map((warning:string)=><p className="profileimport-warning" key={warning}>{warning}</p>)}

    {loadOnly&&inspection?.kind==='project'&&<p role="alert">Choose a table of load values with timestamps.</p>}
    {!loadOnly&&inspection?.kind==='project' && <div className="profileimport-preview">
      <h3>Full project workbook detected</h3>
      <p><b>{source?.name}</b> · {inspection.project_format}. Applying this replaces the current project inputs, including its profiles.</p>
      <div className="profileimport-stats"><span><b>{valueText(inspection.summary.name)}</b>Project</span><span><b>{count(inspection.summary.intervals)}</b>Supplied intervals</span><span><b>{inspection.summary.years}</b>Economic years</span><span><b>{inspection.summary.scenarios}</b>Enabled scenarios</span></div>
      <p>{inspection.summary.profiles} supplied profile(s). Declared time step: {inspection.summary.step==null?'not supplied':`${inspection.summary.step*60} minutes`}. Imported results are not generated automatically.</p>
      {inspection.compatibility?.length>0 && <div className="profileimport-compatibility"><h4>What carries across, and what needs review</h4><p>The site and the workbook use their own calculation conventions. Original values and source cells are retained with the imported project.</p>{inspection.compatibility.map((item:D,index:number)=><div className={item.severity==='review'?'profileimport-warning':'profileimport-note'} key={item.code||index}><b>{item.severity==='review'?'Review required':'Import note'}</b><p>{item.message}</p><small>{item.cells?.join(', ')}</small></div>)}</div>}
      {inspection.mappings?.length>0 && <details><summary>View {inspection.mappings.length} source values and their destination</summary><div className="profileimport-scroll"><table><thead><tr><th>Source cell</th><th>Source setting</th><th>Original value</th><th>Site destination</th><th>Site value</th><th>Mapping note</th></tr></thead><tbody>{inspection.mappings.map((item:D,index:number)=><tr key={index}><td>{item.cell}</td><td>{item.key}</td><td>{valueText(item.value)}</td><td>{item.target || 'Retained in source record'}</td><td>{valueText(item.mapped_value)}</td><td>{item.note}</td></tr>)}</tbody></table></div></details>}
      <label className="toggle"><input type="checkbox" checked={projectConfirmed} disabled={disabled} onChange={event=>ProjectConfirmed(event.target.checked)}/><span>I have reviewed this preview and want to replace the current project inputs. Any listed settings that need review will remain incomplete until I enter them.</span></label>
      <div className="actions"><button type="button" className="primary" disabled={disabled||!projectConfirmed} onClick={applyProject}>Import project inputs</button><button type="button" disabled={disabled} onClick={()=>source&&void inspect(source,{sheet:inspection.profile_sheet||'Profiles',as_profile:true})}>Use only the profile sheet</button><button type="button" disabled={disabled} onClick={clear}>Cancel preview</button></div>
    </div>}

    {inspection?.kind==='profiles' && <div className="profileimport-preview">
      <p><b>{source?.name}</b> · {count(inspection.source_rows)} rows below the header. Blank values remain blank.</p>
      <details className="profileimport-mapping" open={!parsed}><summary>{parsed?'Review detected columns and file format':'Choose the source columns and file format'}</summary>
      <div className="formgrid">
        {inspection.sheets.length>0 && <label className="field"><span>Worksheet</span><select aria-label="Import worksheet" disabled={disabled} value={options.sheet} onChange={event=>changeOption('sheet',event.target.value,true)}>{inspection.sheets.map((sheet:string)=><option key={sheet}>{sheet}</option>)}</select></label>}
        <label className="field"><span>Header row</span><input aria-label="Import header row" type="number" min={1} step={1} disabled={disabled} value={options.header_row??''} onChange={event=>changeOption('header_row',event.target.value===''?null:Number(event.target.value),true)}/></label>
        {inspection.sheets.length===0 && <label className="field"><span>Column separator</span><select aria-label="Import column separator" disabled={disabled} value={options.delimiter} onChange={event=>changeOption('delimiter',event.target.value,true)}><option value="auto">Detect automatically</option><option value="comma">Comma</option><option value="semicolon">Semicolon</option><option value="tab">Tab</option></select></label>}
      </div>
      {tableDirty && <div className="profileimport-note"><p>Refresh the preview to use the selected worksheet, separator or header row.</p><button type="button" disabled={disabled} onClick={()=>source&&void inspect(source,{sheet:options.sheet,delimiter:options.delimiter,header_row:options.header_row,as_profile:true})}>Refresh table preview</button></div>}
      {!tableDirty && <>
        <div className="profileimport-scroll"><table><caption>First {inspection.preview.length} source rows</caption><thead><tr>{inspection.headers.map((header:string,index:number)=><th key={index}>{index+1}. {header||'(unnamed)'}</th>)}</tr></thead><tbody>{inspection.preview.map((row:any[],index:number)=><tr key={index}>{inspection.headers.map((_:string,col:number)=><td key={col}>{valueText(row[col])}</td>)}</tr>)}</tbody></table></div>
        <h3>Match columns and number formats</h3><p>{scope==='grid'?'Map the date and grid availability: 0 during a blackout, 1 when available.':scope==='prices'?`Map dates and purchase prices in ${inputCurrency(project,'profiles.grid_price')}${fields.some(([key])=>key==='export_price')?`, export prices in ${inputCurrency(project,'profiles.export_price')}`:''}. Source amounts are kept in those currencies.`:'Supply average power in kW, energy per interval in kWh, or both. For 15-minute data, 4 kW corresponds to 1 kWh in each interval.'}</p>
        <div className="formgrid">{fields.slice(0,4).map(columnSelect)}<div className="field"><span>Profile name for rows without one<InfoPopover title="Profile name for rows without one">Used only when a source row has no profile name.</InfoPopover></span><input aria-label="Imported profile name" value={options.profile_name} disabled={disabled} onChange={event=>changeOption('profile_name',event.target.value)}/></div><div className="field"><span>Decimal separator<InfoPopover title="Decimal separator">Check the detected suggestion against the source values.</InfoPopover></span><select aria-label="Import decimal separator" value={options.decimal} disabled={disabled} onChange={event=>changeOption('decimal',event.target.value)}><option value="dot">Point: 1.25</option><option value="comma">Comma: 1,25</option></select></div><div className="field"><span>Date format<InfoPopover title="Date format">Local standard time. No timezone conversion is applied.</InfoPopover></span><select aria-label="Import date format" value={options.date_format} disabled={disabled} onChange={event=>changeOption('date_format',event.target.value)}><option value="iso">ISO: 2027-12-31 23:00</option><option value="dmy">Day/month/year: 31/12/2027 23:00</option><option value="mdy">Month/day/year: 12/31/2027 23:00</option><option value="excel">Excel serial date</option></select></div></div>
        {fields.length>4&&<details open={fields.slice(4).some(([key])=>options.mapping?.[key]!=null)}><summary>{scope==='load'?'Priority-load column (optional)':'Additional profile columns (optional)'}</summary><div className="formgrid">{fields.slice(4).map(columnSelect)}</div></details>}
        <div className="actions"><button type="button" disabled={disabled} onClick={()=>void preview()}>Check these columns</button><button type="button" disabled={disabled} onClick={clear}>Cancel preview</button></div>
      </>}
      </details>

      {parsed && plan && <div className="profileimport-mapped">
        <h3>Review the profile before applying</h3>
        <div className="profileimport-scroll"><table><caption>Mapped profiles</caption><thead><tr><th>Profile</th><th>Intervals</th><th>First start</th><th>Last start</th><th>Detected step</th>{!series&&<th>Blank demand rows</th>}</tr></thead><tbody>{parsed.summary.profiles.map((item:D)=><tr key={item.name}><td>{item.name}</td><td>{count(item.rows)}</td><td>{valueText(item.first)}</td><td>{valueText(item.last)}</td><td>{item.step==null?'Not inferred':`${item.step*60} minutes`}</td>{!series&&<td>{item.load_missing}</td>}</tr>)}</tbody></table></div>
        {parsed.summary.warnings.map((warning:string)=><p className="profileimport-warning" key={warning}>{warning}</p>)}
        {parsed.summary.skipped_empty_rows>0 && <p>{count(parsed.summary.skipped_empty_rows)} completely empty rows were omitted. No demand value was filled.</p>}
        <details><summary>Check the first mapped values</summary><div className="profileimport-scroll"><table><thead><tr>{fields.filter(([key])=>key==='profile'||options.mapping?.[key]!=null).map(([key,label])=><th key={key}>{label}</th>)}</tr></thead><tbody>{parsed.profiles.slice(0,8).map((row:D,index:number)=><tr key={index}>{fields.filter(([key])=>key==='profile'||options.mapping?.[key]!=null).map(([key])=><td key={key}>{valueText(row[key])}</td>)}</tr>)}</tbody></table></div></details>
        {loadOnly?<>{previewLoad?.error&&<p role="alert" className="profileimport-error">{previewLoad.error}</p>}
          {previewLoad?.data&&<p><b>{previewLoad.data.name}</b> · {count(previewLoad.data.intervals)} matching intervals · {count(previewLoad.data.total)} kWh in the imported curve · {previewLoad.data.years} project years affected</p>}
          <div className="actions"><button type="button" className="primary" disabled={disabled||!previewLoad?.data} onClick={()=>{
            if(!previewLoad?.data)return;
            try{onChange(previewLoad.data.next);onMessage?.('Created '+previewLoad.data.name+'. Review the scenario and run the comparison.');clear();}
            catch(cause){ErrorText((cause as Error).message);}
          }}>Create load-only scenario</button><button type="button" disabled={disabled} onClick={clear}>Cancel import</button></div>
        </>:<>
        <div className="formgrid"><div className="field"><span>Project time step<InfoPopover title="Project time step">{parsed.summary.inferred_step!=null?`Source timestamps indicate ${parsed.summary.inferred_step*60} minutes.`:'The source does not contain enough consecutive timestamps to infer a step. Confirm it from your data.'} No resampling is performed.</InfoPopover></span><select aria-label="Confirmed import time step" value={step??''} disabled={disabled} onChange={event=>{Step(event.target.value===''?null:Number(event.target.value));Confirmed(false);}}><option value="" disabled>Choose the interval duration</option><option value={.25}>15 minutes</option><option value={.5}>30 minutes</option><option value={1}>60 minutes</option></select></div><div className="field"><span>How to import<InfoPopover title="How to import">{mode==='update-values'?'Updates the selected value columns on matching dates.':mode==='add'?'Keeps existing profiles. New profiles must have different names.':mode==='replace-matching'?'Replaces every row of the incoming profile names. Other profiles stay.':'Removes all existing profile rows and uses this table.'}</InfoPopover></span><select aria-label="Profile import choice" value={mode} disabled={disabled} onChange={event=>{Mode(event.target.value as ImportMode);Confirmed(false);}}>{!series&&<><option value="add">Add new profiles</option><option value="replace-matching">Replace profiles with matching names</option><option value="replace-all">Replace all profiles</option></>}{scope!=='all'&&<option value="update-values">Update values on the existing calendar</option>}</select></div></div>
        <div className="profileimport-stats"><span><b>{count(parsed.profiles.length)}</b>Incoming intervals</span><span><b>{count(plan.removedRows)}</b>Existing intervals removed</span><span><b>{count(plan.resultingRows)}</b>Resulting intervals</span><span><b>{plan.resultingProfiles}</b>Resulting profiles</span></div>
        {step!=null && <p>The imported rows cover {count(parsed.profiles.length*step)} profile-hours at {step*60} minutes per interval. Coverage is checked for each profile after import.</p>}
        {plan.stepChanged && step!=null && <p className="profileimport-warning">This changes the project time step from {valueText(project.settings.step==null?null:project.settings.step*60)} to {step*60} minutes.</p>}
        {plan.replacedNames.length>0 && <p>Profiles replaced: <b>{plan.replacedNames.join(', ')}</b>. Any saved repetition pattern for these profiles is removed.</p>}
        {plan.missingYearProfiles.length>0 && <p className="profileimport-warning">Annual assumptions still refer to absent profiles: {plan.missingYearProfiles.join(', ')}. Choose an available profile for those years before running.</p>}
        {plan.error && <p className="profileimport-error" role="alert">{plan.error}</p>}
        {mode!=='add'&&<label className="toggle"><input type="checkbox" checked={confirmed} disabled={disabled||Boolean(plan.error)} onChange={event=>Confirmed(event.target.checked)}/><span>I confirm the {mode==='update-values'?'update of the selected value columns':mode==='replace-matching'?'replacement of matching profiles':'replacement of all profiles'} shown above. Existing values in those rows will be replaced.</span></label>}
        {mode==='add'&&<p>Your existing profiles will be kept. The table shown above is added as a new profile.</p>}
        <div className="actions"><button type="button" className="primary" disabled={disabled||(mode!=='add'&&!confirmed)||Boolean(plan.error)} onClick={applyProfiles}>{mode==='update-values'?'Update values on this calendar':mode==='replace-matching'?'Replace matching profiles':mode==='replace-all'?'Replace all profiles':`Add ${parsed.summary.profiles.length===1?'this profile':`${parsed.summary.profiles.length} profiles`}`}</button><button type="button" disabled={disabled} onClick={clear}>Cancel import</button></div>
        </>}
      </div>}
    </div>}
  </section>;
}
