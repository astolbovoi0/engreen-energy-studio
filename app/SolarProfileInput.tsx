'use client';
import {useEffect, useMemo, useRef, useState, type ReactNode} from 'react';
import {applySolarProfile, readSolarProject} from './solar-profile';
import {pastedSolarRows, solarTemplate} from './solar-manual';

type D = Record<string,any>;
const labels = {
  pv_capacity_factor:'AC factor (kW/kWp, 0 to 1)',
  pv_power_kW:'Average AC power (kW)',
  irradiance_W_m2:'Irradiance (W/m²)'
};
type Field = keyof typeof labels;
type Source = 'PVGIS'|'Import or paste'|'Reuse a project';
type Table = {name:string; data:ArrayBuffer; info:D};
type Sample = {name:string; rows:D[]; field:Field; pr?:number; sourceStep?:number; location?:string};
type Props = {
  project:D; busy:boolean; children:ReactNode;
  callWorker:(action:string,payload:D,file?:ArrayBuffer)=>Promise<any>;
  savedProjects:()=>Promise<D[]>;
  onApply:(project:D)=>void;
  download:(name:string,body:string,type:string)=>void;
};
const fields=Object.keys(labels) as Field[];
const message=(error:unknown)=>String((error as Error)?.message||error).split('\n').filter(Boolean).at(-1)||'Check the solar data.';

export default function SolarProfileInput({project,busy,callWorker,savedProjects,onApply,download,children}:Props){
  const [mode,setMode]=useState<Source>('PVGIS');
  const [manual,setManual]=useState<'file'|'paste'>('file');
  const [field,setField]=useState<Field>('pv_capacity_factor');
  const [rating,setRating]=useState('');
  const [ratio,setRatio]=useState('');
  const [paste,setPaste]=useState('');
  const [table,setTable]=useState<Table>();
  const [mapping,setMapping]=useState<D>({});
  const [dates,setDates]=useState('iso');
  const [decimal,setDecimal]=useState('dot');
  const [saved,setSaved]=useState<D[]>([]);
  const [chosen,setChosen]=useState('');
  const [sample,setSample]=useState<Sample>();
  const [sourceProfile,setSourceProfile]=useState('');
  const [yearless,setYearless]=useState(false);
  const [error,setError]=useState('');
  const [reading,setReading]=useState(false);
  const sequence=useRef(0);
  useEffect(()=>()=>{sequence.current++;},[]);
  const disabled=busy||reading;
  const rows:D[]=project.profiles||[];
  const times=useMemo(()=>{
    const stamps=Array.from(new Set(rows.map(r=>String(r.timestamp)))).sort();
    return {start:stamps[0],end:stamps.at(-1),count:stamps.length};
  },[rows]);
  function reset(){
    setError('');setSample(undefined);setSourceProfile('');setYearless(false);
  }
  async function read(fn:()=>Promise<()=>void>){
    const id=++sequence.current;
    reset();setReading(true);
    try{
      const done=await fn();
      if(id===sequence.current)done();
    }catch(e){if(id===sequence.current)setError(message(e));}
    finally{if(id===sequence.current)setReading(false);}
  }
  function select(next:Source){
    if(mode===next)return;
    reset();setMode(next);setChosen('');setSaved([]);
    if(next==='Reuse a project')void read(async()=>{
      const list=await savedProjects();
      return ()=>setSaved(list);
    });
  }
  function reuse(raw:D,name:string){
    const old=readSolarProject(raw),s=old.settings;
    const location=[s.latitude!=null&&s.longitude!=null?'Location '+s.latitude+', '+s.longitude:'',
      s.tilt!=null?'Tilt '+s.tilt+'°':'',s.azimuth!=null?'Azimuth '+s.azimuth+'°':'',
      s.utc_offset!=null?'UTC offset '+s.utc_offset:''].filter(Boolean).join(' · ');
    setSample({name,rows:old.profiles,sourceStep:s.step,location,
      field:s.pv_mode==='Irradiance'?'irradiance_W_m2':'pv_capacity_factor',pr:s.pv_pr});
  }
  function inspect(file:File|Table,sheet?:string){
    setTable(undefined);
    void read(async()=>{
      const data='data' in file?file.data:await file.arrayBuffer();
      const info=await callWorker('inspect_import',{name:file.name,as_profile:true,sheet},data.slice(0));
      return ()=>{
        const m=info.mapping||{},found=fields.filter(f=>m[f]!=null);
        const detected=found.length===1?found[0]:field;
        setField(detected);
        setMapping({timestamp:m.timestamp,profile:m.profile,value:m[detected]});
        setDecimal(info.decimal||'dot');
        setTable({name:file.name,data,info});
      };
    });
  }
  function preview(){
    void read(async()=>{
      if(manual==='paste'){
        const data=pastedSolarRows(project,paste,field);
        return ()=>setSample({name:'Pasted solar profile',field,rows:data,sourceStep:project.settings.step});
      }
      if(!table)throw new Error('Choose a solar file first.');
      const options={scope:'solar',intent:'profiles',sheet:table.info.sheet,header_row:table.info.header_row,
        delimiter:table.info.delimiter||'auto',profile_name:'Base',date_format:dates,decimal,
        mapping:{timestamp:mapping.timestamp,profile:mapping.profile,[field]:mapping.value}};
      const data=await callWorker('parse_import',{name:table.name,options},table.data.slice(0));
      return ()=>setSample({name:table.name,field,rows:data.profiles,sourceStep:data.summary.inferred_step});
    });
  }
  const names=useMemo(()=>Array.from(new Set(sample?.rows.map(r=>String(r.profile??'Base')))),[sample]);
  const result=useMemo(()=>{
    if(!sample)return;
    try{
      const source=sourceProfile?sample.rows.filter(r=>String(r.profile??'Base')===sourceProfile):sample.rows;
      const next=applySolarProfile(project,source,{
        name:sample.name+(sourceProfile?' · '+sourceProfile:''),field:sample.field,
        referenceKWp:rating===''?undefined:Number(rating),sourceStep:sample.sourceStep,
        matchYearless:yearless,pr:mode==='Reuse a project'?sample.pr:ratio===''?undefined:Number(ratio)/100
      });
      const irradiance=sample.field==='irradiance_W_m2';
      const key=irradiance?'irradiance_W_m2':'pv_capacity_factor';
      const peak=next.profiles.reduce((n:number,r:D)=>Math.max(n,Number(r[key])),0);
      return {next,peak,unit:irradiance?'W/m²':'kW/kWp'};
    }catch(e){return {error:message(e)};}
  },[project,sample,yearless,sourceProfile,ratio,rating,mode]);

  const column=(key:string,label:string)=><label className="field">{label}
    <select disabled={disabled} value={mapping[key]??''} onChange={e=>{
      reset();setMapping({...mapping,[key]:e.target.value===''?undefined:Number(e.target.value)});
    }}>
      <option value="">{key==='profile'?'One curve for all profiles':'Choose a column'}</option>
      {table?.info.headers.map((v:string,i:number)=><option key={i} value={i}>{i+1}. {v||'Unnamed column'}</option>)}
    </select></label>;

  return <div className="solar-entry">
    <div className="actions" role="group" aria-label="Solar data source">
      {(['PVGIS','Import or paste','Reuse a project'] as Source[]).map(k=>
        <button type="button" key={k} className={mode===k?'primary':''} aria-pressed={mode===k}
          disabled={disabled} onClick={()=>select(k)}>{k}</button>)}
    </div>
    {mode==='PVGIS'?children:!rows.length?<p>Import your load calendar first.</p>:<>
      {mode==='Reuse a project'?<>
        <p>Copy just the solar profile from a saved project or an Engreen JSON. Check the site, orientation and time zone before applying it.</p>
        <div className="formgrid">
          {saved.length>0&&<label className="field">Saved in this browser
            <select disabled={disabled} value={chosen} onChange={e=>{
              reset();setChosen(e.target.value);
              const item=saved.find(r=>r.id===e.target.value);
              if(item)try{reuse(item,item.label||item.project?.settings?.name||'Saved project');}catch(error){setError(message(error));}
            }}>
              <option value="">Choose a project</option>
              {saved.map(r=><option key={r.id} value={r.id}>{r.label||r.project?.settings?.name} · {r.date?new Date(r.date).toLocaleString('en-GB'):''}</option>)}
            </select>
          </label>}
          <label className="button">Open project or run JSON<input type="file" accept=".json" disabled={disabled} onChange={e=>{
            const file=e.target.files?.[0];e.target.value='';
            if(!file)return;
            setChosen('');
            void read(async()=>{
              const data=JSON.parse(await file.text());
              return ()=>reuse(data,file.name);
            });
          }}/></label>
        </div>
      </>:<>
        <div className="formgrid">
          <label className="field">Input method<select disabled={disabled} value={manual} onChange={e=>{
            reset();setManual(e.target.value as 'file'|'paste');
          }}><option value="file">Excel or CSV with dates</option><option value="paste">Paste one column</option></select></label>
          <label className="field">Solar values<select disabled={disabled} value={field} onChange={e=>{
            reset();const f=e.target.value as Field;setField(f);
            if(table?.info.mapping?.[f]!=null)setMapping({...mapping,value:table.info.mapping[f]});
          }}>{fields.map(f=><option key={f} value={f}>{labels[f]}</option>)}</select></label>
          {field==='pv_power_kW'&&<label className="field">Reference PV capacity (kWp)
            <input disabled={disabled} type="number" min="0" step="any" value={rating} onChange={e=>setRating(e.target.value)}/></label>}
          {field==='irradiance_W_m2'&&<label className="field">Performance ratio (%)
            <input disabled={disabled} type="number" min="0" max="100" step="any" value={ratio} onChange={e=>setRatio(e.target.value)}/></label>}
        </div>
        {field==='pv_power_kW'&&<p>Power is divided by the reference kWp so each candidate can use its own PV size.</p>}
        {manual==='file'?<>
          <p>Use a header row and one reading per local interval. The template includes the dates from your load calendar.</p>
          <div className="actions">
            <label className="button">Choose solar file<input type="file" accept=".xlsx,.csv,.tsv" disabled={disabled} onChange={e=>{
              const file=e.target.files?.[0];e.target.value='';if(file)inspect(file);
            }}/></label>
            <button type="button" disabled={disabled} onClick={()=>{
              try{download('Engreen_solar_profile.csv',solarTemplate(project,field),'text/csv;charset=utf-8');}
              catch(e){setError(message(e));}
            }}>Download solar template</button>
          </div>
          {table&&<>
            <p>{table.name} · {table.info.source_rows.toLocaleString('en-GB')} rows</p>
            <div className="formgrid">
              {table.info.sheets.length>1&&<label className="field">Worksheet<select disabled={disabled} value={table.info.sheet} onChange={e=>inspect(table,e.target.value)}>
                {table.info.sheets.map((v:string)=><option key={v}>{v}</option>)}</select></label>}
              {column('timestamp','Interval start')}{column('value','Solar column')}{column('profile','Profile name (optional)')}
              <label className="field">Date format<select disabled={disabled} value={dates} onChange={e=>{reset();setDates(e.target.value);}}>
                <option value="iso">YYYY-MM-DD or Excel dates</option><option value="dmy">DD/MM/YYYY</option>
                <option value="mdy">MM/DD/YYYY</option><option value="excel">Excel serial number</option></select></label>
              <label className="field">Decimal separator<select disabled={disabled} value={decimal} onChange={e=>{reset();setDecimal(e.target.value);}}>
                <option value="dot">Point</option><option value="comma">Comma</option></select></label>
            </div>
          </>}
        </>:<label className="field">Paste {times.count.toLocaleString('en-GB')} readings, one per line without headers. Start at {times.start} and end at {times.end} in {project.settings.step*60}-minute steps.
          <textarea disabled={disabled} rows={6} value={paste} onChange={e=>{reset();setPaste(e.target.value);}}/>
        </label>}
        <button type="button" disabled={disabled||(manual==='file'?!table:!paste.trim())} onClick={preview}>Preview solar profile</button>
      </>}
      {reading&&<p role="status">Reading solar data…</p>}
      {error&&<p className="warning" role="alert">{error}</p>}
      {sample&&<>
        <p><b>{sample.name}</b> · {labels[sample.field]}{sample.location&&' · '+sample.location}</p>
        {names.length>1&&<label className="field">Source profile<select disabled={disabled} value={sourceProfile} onChange={e=>setSourceProfile(e.target.value)}>
          <option value="">Match all profile names</option>{names.map(n=><option key={n}>{n}</option>)}</select></label>}
        {(manual!=='paste'||mode==='Reuse a project')&&<label className="toggle"><input type="checkbox" disabled={disabled} checked={yearless} onChange={e=>setYearless(e.target.checked)}/>
          Use a different calendar year, matching month, day and local time</label>}
        {result?.error&&<p className="warning" role="alert">{result.error}</p>}
        {result?.next&&<>
          <p className="notice">{rows.length.toLocaleString('en-GB')} intervals matched · Peak {result.peak.toLocaleString('en-GB',{maximumFractionDigits:4})} {result.unit}.
            {' '}Only solar data will be replaced. Demand, grid availability and prices stay unchanged.</p>
          {result.peak===0&&<p className="warning">All values are zero. Check the selected column before applying.</p>}
          <button type="button" className="primary" disabled={disabled} onClick={()=>{
            onApply(result.next);reset();setMode('PVGIS');setTable(undefined);setSaved([]);setPaste('');
          }}>Apply solar profile</button>
        </>}
      </>}
    </>}
  </div>;
}
