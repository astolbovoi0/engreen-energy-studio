'use client';
import {useMemo,useState,type ReactNode} from 'react';
import {fieldId} from './workflow';
import {inputCurrency} from './currency-inputs';
import {featureEnabled,withConfiguration} from './system-options';
import InfoPopover from './InfoPopover';
import {annualDemandPath,sizingReferenceYear} from './simulation-pathways';
import {annualDemandIssues,assignProfile,atYear,categoryHasValues,changeAllocation,demandYears,
  chooseAnnualDemandPath,duplicateProfile,editableDemandPlan,editCategory,emptyCategory,growthChangeWouldReplaceData,hasEditableRows,interpolateComposition,
  pastedDemand,profileMetrics,type CategoryKey,type DemandCategory,type DemandPlan} from './demand-plan';
import './demand-plan.css';

type D = Record<string,any>;
type Props = {project:D,change:(p:D)=>void,busy?:boolean,children?:ReactNode};
const number=(n:number)=>n.toLocaleString('en-GB',{maximumFractionDigits:2});
const parse=(value:string)=>value===''?null:Number(value);
const series=(n:number)=>Array.from({length:n},(_,i)=>i);
const labels:Record<CategoryKey,string>={users:'Connected users',energy:'Energy allocation',tariff:'Base tariffs',fee:'Connection fees'};

function useMetrics(project:D){
  return useMemo(()=>profileMetrics(project),[project.profiles,project.settings.step,project.settings.period_mode,project.settings.priority_mode]);
}
type CopyOptions={source:string;index:number;name:string;percent:string};

export function GrowthPlan({project:p,change,busy}:Props){
  const metrics=useMetrics(p),names=[...metrics.keys()];
  const [copy,setCopy]=useState<CopyOptions|null>(null);
  const [problem,setProblem]=useState(''),[message,setMessage]=useState('');
  const enabled=Boolean(p.settings.growth_enabled),n=demandYears(p),pathway=annualDemandPath(p),sizingYear=sizingReferenceYear(p);
  const separate=enabled||(p.annual_custom_fields||[]).includes('profile')||p.years.some((y:D)=>y.profile!==p.years[0]?.profile);
  const preview=copy&&metrics.get(copy.source),factor=1+Number(copy?.percent)/100;
  const previewReady=copy&&copy.percent!==''&&factor>0&&preview?.valid&&Number.isFinite(preview.energy*factor);
  function apply(next:D){
    setProblem('');setCopy(null);setMessage('');change(next);
  }
  function toggle(enabled:boolean){
    if(enabled&&growthChangeWouldReplaceData(p)&&!window.confirm('Some values after year 5 differ. Replace later profile assignments, user counts and energy allocations with year 5? All source profiles and tariffs will be kept.'))return;
    if(!enabled&&(p.grand_total||p.years.some((y:D)=>y.profile!==p.years[0]?.profile))&&!window.confirm('Switch to a repeated annual load profile? The five-year link and different annual assignments will be cleared. Source profiles and prices are preserved.'))return;
    apply(chooseAnnualDemandPath(p,enabled?'growth':'repeated'));
  }
  function custom(selected:boolean){
    const fields=new Set<string>(p.annual_custom_fields||[]);
    if(selected)fields.add('profile');
    else{
      if(p.years.some((y:D)=>y.profile!==p.years[0].profile)&&!window.confirm('Use the year 1 profile for every year? All source profiles will be kept.'))return;
      fields.delete('profile');
    }
    apply({...(selected?p:assignProfile(p,null,p.years[0].profile)),annual_custom_fields:[...fields]});
  }
  function choose(i:number){
    const previous=String(p.years[Math.max(0,i-1)]?.profile||'');
    let name='Year '+(i+1),suffix=2;
    while(names.includes(name))name='Year '+(i+1)+' copy '+suffix++;
    setCopy({source:metrics.has(previous)?previous:names[0],index:i,name,percent:'0'});
    setMessage('');setProblem('');
  }
  function duplicate(){
    if(!copy||!copy.percent)return;
    try{
      apply(duplicateProfile(p,copy.source,copy.index,copy.name,Number(copy.percent)));
      setMessage(copy.name.trim()+' is assigned to year '+(copy.index+1)+(enabled&&copy.index===4&&p.years.length>5?' and all later years.':'.'));
    }catch(e){setProblem((e as Error).message);}
  }
  function profileInput(i:number){
    const current=String(p.years[i].profile||''),valid=metrics.has(current);
    return <select id={fieldId(separate?'years.'+i+'.profile':'years.all.profile')} disabled={busy} value={valid?current:''}
      aria-label={separate?'Year '+(i+1)+' load profile':'Load profile for all years'} onChange={e=>apply(assignProfile(p,separate?i:null,e.target.value))}>
      {!valid&&<option disabled value="">Choose a supplied profile</option>}
      {names.map(name=><option value={name} key={name}>{name}</option>)}
    </select>;
  }
  const copyForm=copy&&<div className="growth-copy">
    <h3>Copy a profile for year {copy.index+1}</h3>
    <div className="formgrid">
      <label className="field"><span>Copy from</span><select value={copy.source} onChange={e=>setCopy({...copy,source:e.target.value})}>{names.map(name=><option key={name}>{name}</option>)}</select></label>
      <label className="field"><span>Demand growth (%)</span><input type="number" step="any" value={copy.percent} onChange={e=>setCopy({...copy,percent:e.target.value})}/></label>
      <label className="field"><span>New profile name</span><input type="text" value={copy.name} onChange={e=>setCopy({...copy,name:e.target.value})}/></label>
    </div>
    {previewReady?<p role="status"><b>× {factor.toLocaleString('en-GB',{maximumFractionDigits:8})}</b> on demand and priority demand. The copy has <b>{number(preview.energy*factor)} kWh/year</b> and a <b>{number(preview.peak*factor)} kW</b> peak.</p>:
      <p className="warning">{!preview?.valid?'Check the source demand and interval duration before copying.':'Enter a percentage above −100%. Use 0 for an identical copy.'}</p>}
    <p>The new profile keeps the source dates, solar data, grid availability and prices. You can edit it independently in Load profiles.</p>
    {problem&&<p className="warning" role="alert">{problem}</p>}
    <div className="actions"><button className="primary" type="button" disabled={busy||!previewReady||!copy.name.trim()} onClick={duplicate}>Create and assign copy</button>
    <button type="button" onClick={()=>setCopy(null)}>Cancel</button></div>
  </div>;
  return <section className="demand-plan growth-plan" aria-label="Annual load profiles" id={fieldId('growth_plan')} tabIndex={-1}>
    <div className="heading-with-info"><h3>Annual load profiles</h3>
      <InfoPopover title="Annual load profiles">The plant is installed in full before the first operating year. With one repeating profile, sizing uses year 1. Five-year growth or distinct annual assignments use the representative year 5 (or the final available year). The final dispatch and cash flows use the actual conditions of every economic year. Energy and peak below exclude load margins and grid losses.</InfoPopover>
    </div>
    {p.years.length>1&&<label className="toggle"><input type="checkbox" checked={enabled} disabled={busy} onChange={e=>toggle(e.target.checked)}/>Use the five-year demand-growth pathway (years 1–{Math.min(p.years.length,5)})</label>}
    {enabled?<p>Year {n} is the sizing reference.{p.years.length>n?' From year '+(n+1)+' onward, its profile is the basis for annual growth. The consumer mix repeats.':''} Sizing uses only this year's dispatch. The final simulation applies each year's prices at fixed capacities. Choose profiles from Load profiles or duplicate a previous year and adjust its demand.</p>:
      <>{p.years.length>1&&<label className="toggle"><input type="checkbox" checked={separate} disabled={busy} onChange={e=>custom(e.target.checked)}/>Choose a separate profile for each year</label>}
      <p className="demand-note">{pathway==='repeated'?'One supplied annual profile is reused. Sizing uses year 1; each economic year is physically simulated.':'Distinct annual profiles are used without growth interpolation. Sizing uses representative year '+sizingYear+'; every annual profile is simulated in its assigned year.'}</p></>}
    {!names.length?<p>Import or enter a load profile first.</p>:
      <div className="tablewrap"><table>
        <thead><tr><th>Year</th><th>Load profile</th><th>kWh/year</th><th>Peak kW</th>{separate&&<th>New profile</th>}</tr></thead>
        <tbody>{series(separate?n:1).map(i=>{
          const m=metrics.get(String(p.years[i].profile));
          const designation=pathway!=='repeated'&&i===sizingYear-1;
          return <GrowthRow key={i} active={designation} year={separate?String(i+1):'All years'} profile={profileInput(i)}
            energy={m?.valid?number(m.energy):'—'} peak={m?.valid?number(m.peak):'—'}
            duplicate={separate?<button type="button" disabled={busy} aria-label={'Duplicate a profile for year '+(i+1)} aria-expanded={copy?.index===i} onClick={()=>copy?.index===i?setCopy(null):choose(i)}>Duplicate</button>:null}
            form={copy?.index===i?copyForm:null}/>;
        })}</tbody>
      </table></div>}
    {p.settings.period_mode==='Annualize sample'&&names.length>0&&<p className="demand-note">Annual energy scales the sample to 8,760 hours. Peak is the largest supplied interval.</p>}
    {message&&<p className="success" role="status">{message}</p>}
  </section>;
}

function GrowthRow({active,year,profile,energy,peak,duplicate,form}:{active:boolean,year:string,profile:ReactNode,energy:string,peak:string,duplicate:ReactNode,form:ReactNode}){
  return <>
    <tr className={active?'growth-reference':''}><th scope="row">{year}{active&&<small>Sizing year</small>}</th>
      <td>{profile}</td><td>{energy}</td><td>{peak}</td>{duplicate&&<td>{duplicate}</td>}</tr>
    {form&&<tr><td className="copy-container" colSpan={5}>{form}</td></tr>}
  </>;
}

function PasteDemand({plan,field,years,apply,busy}:{plan:DemandPlan,field:CategoryKey,years:number,apply:(next:DemandPlan)=>void,busy?:boolean}){
  const [text,setText]=useState('');
  let preview:ReturnType<typeof pastedDemand>|undefined,problem='';
  if(text.trim()){
    try{preview=pastedDemand(plan,field,text,years);}
    catch(e){problem=(e as Error).message;}
  }
  return <details className="demand-paste"><summary>Paste {labels[field].toLowerCase()} from Excel</summary>
    <p>Copy the category name followed by values for years 1 to {years}. Paste one category per row. Omit totals and thousands separators. Use 0 for none.</p>
    <textarea aria-label={'Paste '+labels[field].toLowerCase()} value={text} onChange={event=>setText(event.target.value)} disabled={busy}
      placeholder={['Category',...series(Math.min(5,years)).map(i=>'Year '+(i+1))].join('\t')}/>
    {problem&&<p role="alert" className="warning">{problem}</p>}
    {preview&&<div className="demand-preview" role="status"><b>{preview.matches.length} matching categories · {preview.added.length} new · {preview.columns} years</b>
      {preview.matches.length>0&&<p>Replace {labels[field].toLowerCase()} for {preview.matches.join(', ')} in the pasted years. Other values stay in place.</p>}
      {preview.added.length>0&&<p>Add {preview.added.join(', ')}. Check their remaining fields below.</p>}
      {preview.columns<years&&<p>Later years keep any explicit entries. Otherwise the last value repeats.</p>}
    </div>}
    <div className="actions"><button type="button" className="primary" disabled={!preview||busy} onClick={()=>{if(preview){apply(preview.next);setText('');}}}>Apply pasted values</button>
      {text&&<button type="button" onClick={()=>setText('')}>Clear preview</button>}</div>
  </details>;
}

export function DemandCategories({project:p,change,busy,children}:Props){
  const metrics=useMetrics(p);
  const [view,setView]=useState<CategoryKey>('users');
  const [custom,setCustom]=useState<Partial<Record<CategoryKey,boolean>>>({});
  const [problem,setProblem]=useState('');
  const active=featureEnabled(p,'demand_categories');
  const retail=p.settings.revenue_mode==='Retail and export';
  const malformed=p.demand_plan&&!hasEditableRows(p.demand_plan);
  const plan=editableDemandPlan(malformed?{...p,demand_plan:undefined}:p),rows=plan.categories;
  const countsOnly=plan.basis==='Users';
  const field=countsOnly||(!retail&&(view==='tariff'||view==='fee'))?'users':view;
  const n=demandYears(p),lifetime=p.years.length;
  const prices=field==='tariff'||field==='fee';
  const years=prices?lifetime:n;
  const amountCurrency=inputCurrency(p,'years.*.hh_tariff');
  const currencyReady=/^[A-Z]{3}$/.test(amountCurrency)&&/^[A-Z]{3}$/.test(p.settings.base_currency);
  const designGrowth=p.settings.growth_enabled&&!prices;
  const distinct=rows.some(row=>row[field].some(v=>v!==row[field][0]));
  const annual=years>1&&(Boolean(designGrowth)||distinct||custom[field]===true);
  const columns=series(annual?years:1);
  const annualEnergy=series(n).map(i=>{
    const m=metrics.get(String(p.years[i].profile));
    return m?.valid?m.energy:null;
  });
  const total=(key:CategoryKey,i:number)=>rows.reduce((sum,row)=>sum+Number(atYear(row[key],i)),0);
  const existing=rows.reduce((sum,row)=>sum+Number(row.opening_users??0),0);
  const changes=series(n).map(i=>rows.reduce((s,row)=>s+Math.max(0,Number(atYear(row.users,i))-Number(i===0?row.opening_users??0:atYear(row.users,i-1))),0));
  const issues=annualDemandIssues({...p,demand_plan:plan});
  const review:CategoryKey=retail&&/tariff( value)?\.$/.test(issues[0])?'tariff':retail&&/fee( value)?\.$/.test(issues[0])?'fee':
    /energy|shares/i.test(issues[0])&&!/no connected users/.test(issues[0])?'energy':'users';
  const mismatch=plan.basis==='kWh'?annualEnergy.findIndex((kwh,i)=>kwh!==null&&total('energy',i)>0&&Math.abs(kwh-total('energy',i))>1e-6*Math.max(kwh,1)):-1;
  const unit=field==='energy'?(plan.basis==='Percent'?'%':'kWh/year'):field==='users'?'users':(amountCurrency||'currency')+'/'+(field==='tariff'?'kWh':'new user');
  const categoryLabel=(row:DemandCategory,j:number)=>row.name.trim()||'Category '+(j+1);

  function apply(next:DemandPlan,settings:D={}){
    setProblem('');
    change({...p,demand_plan:next,settings:{...p.settings,...settings,inputs_reviewed:false}});
  }
  function toggle(active:boolean){
    setView('users');
    change({...p,...(active&&!p.demand_plan?{demand_plan:plan}:{}),configuration:{...(p.configuration||withConfiguration(p).configuration),demand_categories:active},settings:{...p.settings,inputs_reviewed:false,...(!active?{revenue_mode:'Export only'}:{})}});
  }
  function update(j:number,patch:Partial<DemandCategory>){
    const categories=rows.slice();
    categories[j]={...categories[j],...patch};
    apply({...plan,categories});
  }
  function add(){
    let n=rows.length+1;
    while(rows.some(row=>row.name.trim().toLowerCase()==='category '+n))n++;
    apply({...plan,categories:[...rows,emptyCategory('Category '+n)]});
  }
  function remove(j:number){
    if(categoryHasValues(rows[j])&&!window.confirm('Remove '+categoryLabel(rows[j],j)+' and all its annual values? The supplied load profiles will stay unchanged.'))return;
    apply({...plan,categories:rows.filter((_,i)=>i!==j)});
  }
  function annualMode(enabled:boolean){
    if(!enabled&&distinct&&!window.confirm('Replace every year of '+labels[field].toLowerCase()+' with the year 1 values?'))return;
    setCustom({...custom,[field]:enabled});
    if(!enabled)apply({...plan,categories:rows.map(row=>({...row,[field]:[row[field][0]]}))});
  }
  function allocation(enabled:boolean,settings:D={}){
    const basis=enabled?(countsOnly?plan.saved_basis??'Percent':plan.basis):'Users';
    setView(enabled&&countsOnly?'energy':'users');
    apply(changeAllocation(plan,basis,annualEnergy),settings);
  }
  function basisChange(next:DemandPlan['basis']){
    if(plan.basis===next)return;
    if(rows.some(row=>row.energy.some(Boolean))&&!window.confirm(next==='kWh'?'Convert the entered shares to kWh using each input profile’s energy?':'Replace the entered kWh with their relative shares in each year?'))return;
    try{apply(changeAllocation(plan,next,annualEnergy));}catch(e){setProblem((e as Error).message);}
  }
  if(!active)return <section className="demand-plan demand-inactive" id={fieldId('demand_plan')} tabIndex={-1}>
    <div><h3>Demand categories</h3><p>Track active connections by customer type. Energy allocation and retail prices are optional.</p></div>
    <button type="button" disabled={busy} onClick={()=>toggle(true)}>{p.demand_plan?'Restore demand categories':'Add demand categories'}</button>
  </section>;
  if(malformed)return <section className="demand-plan" id={fieldId('demand_plan')} tabIndex={-1}>
    <h3>Demand categories</h3>
    <p className="warning" role="alert">The saved category table is incomplete. Reopen a valid project or replace the table before editing it.</p>
    <div className="actions">
      <button type="button" disabled={busy} onClick={()=>{if(window.confirm('Replace the incomplete table with the available annual inputs?'))apply(plan);}}>Replace incomplete table</button>
      <button type="button" disabled={busy} onClick={()=>toggle(false)}>Exclude categories and retail sales</button>
    </div>
  </section>;
  return <section className="demand-plan" id={fieldId('demand_plan')} tabIndex={-1} aria-label="Demand categories">
    <div className="heading-with-info">
      <h3>Demand categories</h3>
      <InfoPopover title="Demand categories">Use any customer types, such as households, health centres or workshops. The imported profile supplies the entire load. Counts describe active connections. Annual energy weights divide the actual energy served among categories, including in the BAU.</InfoPopover>
    </div>
    <p>Enter the active connections for each customer type, including those already connected. Counts never change the Grand Total load profile.</p>
    {p.settings.growth_enabled&&lifetime>n&&<p className="demand-note">Year {n} {countsOnly?'counts repeat':'counts and energy allocation repeat'} for years {n+1}–{lifetime}.</p>}
    <label className="toggle"><input type="checkbox" checked={retail} disabled={busy}
      onChange={e=>allocation(e.target.checked||(!countsOnly&&rows.some(row=>row.energy.some(Boolean))),{revenue_mode:e.target.checked?'Retail and export':'Export only'})}/>
      Include electricity sales and connection fees</label>
    {!retail&&<label className="toggle"><input type="checkbox" checked={!countsOnly} disabled={busy}
      onChange={e=>allocation(e.target.checked)}/>Allocate energy by customer type</label>}
    {countsOnly&&!retail&&<p className="demand-note">Counts only. No energy shares, tariffs or fees required. Any existing allocations and prices are kept for later.</p>}
    {countsOnly&&retail&&<button type="button" disabled={busy} onClick={()=>allocation(true)}>Set up energy allocation</button>}
    {children}
    {!countsOnly&&<div className="actions" role="group" aria-label="Demand values">
      {(['users','energy',...(retail?['tariff','fee']:[])] as CategoryKey[]).map(k=>
        <button key={k} type="button" aria-pressed={field===k} onClick={()=>{setView(k);setProblem('');}}>{labels[k]}</button>)}
    </div>}
    {field==='users'&&<p className="demand-note">Opening is the number connected before year 1. Leave it at 0 for a new site. Only increases count as new connections.</p>}
    {field==='energy'&&<>
      <div className="demand-controls"><label className="field"><span>Allocate energy using</span>
        <select disabled={busy} value={plan.basis} onChange={e=>basisChange(e.target.value as DemandPlan['basis'])}>
          <option value="Percent">Share of demand (%)</option>
          <option value="kWh">Annual consumption (kWh)</option>
        </select></label></div>
      <p className="demand-note">{plan.basis==='Percent'?'Each column must add up to 100%.':'Each category’s kWh divided by the column total gives its share.'} The model applies those shares to the actual kWh served.</p>
    </>}
    {field==='tariff'&&<p className="demand-note">The annual revenue multiplier applies once to each base tariff. A value of 0 means free electricity for that category.</p>}
    {field==='fee'&&<p className="demand-note">One payment per new connection in the year it is added. Use 0 for no charge.</p>}
    {prices&&!currencyReady&&<p className="warning" role="alert">Choose the project currency before entering prices.</p>}
    {!designGrowth&&years>1&&<label className="toggle"><input type="checkbox" checked={annual} disabled={busy} onChange={e=>annualMode(e.target.checked)}/>Set {labels[field].toLowerCase()} by year</label>}
    {(!prices||currencyReady)&&<PasteDemand key={field+plan.basis+years} plan={plan} field={field} years={years} apply={next=>{if(next.categories.some(row=>row[field].length>1))setCustom({...custom,[field]:true});apply(next);}} busy={busy}/>}
    {annual&&!prices&&years>=3&&years<=5&&<CompositionPreview key={field+plan.basis+years} plan={plan} field={field} years={years} unit={unit} busy={busy} apply={apply}/>}
    {problem&&<p className="warning" role="alert">{problem}</p>}
    <div className="tablewrap demand-matrix">
      <table aria-label={labels[field]}>
        <thead><tr>
          <th scope="col">Customer type</th>
          {field==='users'&&<th scope="col">Opening<small>before year 1</small></th>}
          {columns.map(i=><th scope="col" key={i}>{annual||years===1?'Year '+(i+1):'All years'}<small>{unit}</small></th>)}
          <th scope="col">Edit</th>
        </tr></thead>
        <tbody>{rows.map((row,j)=><tr key={j}>
          <th scope="row"><input type="text" aria-label={'Category '+(j+1)+' name'} disabled={busy} value={row.name} onChange={e=>update(j,{name:e.target.value})}/></th>
          {field==='users'&&<td><input type="number" aria-label={categoryLabel(row,j)+' opening users'} min={0} step={1} disabled={busy}
            value={row.opening_users===undefined?0:row.opening_users??''} onChange={e=>update(j,{opening_users:parse(e.target.value)})}/></td>}
          {columns.map(i=><td key={i}><input type="number" min={0} step={field==='users'?1:'any'}
            aria-label={categoryLabel(row,j)+' '+labels[field].toLowerCase()+(annual||years===1?' year '+(i+1):' all years')}
            disabled={busy||prices&&!currencyReady} value={atYear(row[field],i)??''}
            onChange={e=>apply(editCategory(plan,j,field,annual?i:null,parse(e.target.value),years))}/></td>)}
          <td><button type="button" disabled={busy||rows.length<2} aria-label={'Remove '+categoryLabel(row,j)} onClick={()=>remove(j)}>Remove</button></td>
        </tr>)}</tbody>
        {!prices&&<tfoot>
          <tr className="total"><th scope="row">Total {unit}</th>
            {field==='users'&&<td>{number(existing)}</td>}
            {columns.map(i=><td key={i}>{number(total(field,i))}</td>)}<td/></tr>
          {field==='users'&&<tr><th scope="row">{annual?'New connections':'New in year 1'}</th><td>—</td>
            {columns.map(i=><td key={i}>{number(changes[i])}</td>)}<td/></tr>}
          {field==='energy'&&plan.basis==='kWh'&&annual&&<tr><th scope="row">Profile kWh/year</th>
            {columns.map(i=><td key={i}>{annualEnergy[i]===null?'—':number(annualEnergy[i])}</td>)}<td/></tr>}
        </tfoot>}
      </table>
    </div>
    <div className="actions">
      <button type="button" disabled={busy} onClick={add}>Add category</button>
      {!countsOnly&&rows.length===1&&rows[0].energy.every(x=>x===0)&&<button type="button" disabled={busy} onClick={()=>apply({basis:'Percent',categories:[{...rows[0],energy:[100]}]})}>Allocate 100% to this category</button>}
      {!countsOnly&&rows.length>1&&!rows.some(categoryHasValues)&&<button type="button" disabled={busy} onClick={()=>apply({basis:'Percent',categories:[{...emptyCategory('All customers'),energy:[100]}]})}>Use a single category at 100%</button>}
      <button type="button" className="demand-hide" disabled={busy} onClick={()=>toggle(false)}>Exclude categories and retail sales</button>
    </div>
    {mismatch>=0&&<p className="warning" role="status">Year {mismatch+1} categories total {number(total('energy',mismatch))} kWh. The profile supplies {number(annualEnergy[mismatch]!)} kWh. The model uses relative shares to divide the kWh actually served.</p>}
    {issues.length>0&&<p className="warning" role="alert">{issues[0]}{issues.length>1?' Check the other years too.':''}{' '}
      {!countsOnly&&review!==field&&<button type="button" onClick={()=>setView(review)}>Review {labels[review].toLowerCase()}</button>}</p>}
  </section>;
}

function CompositionPreview({plan,field,years,unit,busy,apply}:{
  plan:DemandPlan,field:'users'|'energy',years:number,unit:string,busy?:boolean,apply:(next:DemandPlan)=>void
}){
  const [open,setOpen]=useState(false);
  const target=years===3?'year 2':'years 2–'+(years-1);
  if(!open)return <div className="composition-preview">
    <p>Have values for years 1 and {years}? Enter both in the table and preview a straight line between them.</p>
    <button type="button" disabled={busy} onClick={()=>setOpen(true)}>Preview interpolation for {target}</button>
  </div>;
  let preview:DemandPlan;
  try{preview=interpolateComposition(plan,field,years);}
  catch(e){return <div className="composition-preview"><p className="warning" role="alert">{(e as Error).message}</p>
    <button type="button" onClick={()=>setOpen(false)}>Cancel</button></div>;}
  const columns=series(years);
  const changed=preview.categories.some((row,j)=>columns.some(i=>atYear(row[field],i)!==atYear(plan.categories[j][field],i)));
  const format=(value:number|null)=>value===null?'—':value.toLocaleString('en-GB',{maximumFractionDigits:6});
  return <div className="composition-preview" aria-label="Interpolation preview" role="region">
    <strong>{labels[field]} · {unit}</strong>
    <p>{field==='users'?'Counts round to the nearest whole user.':'The model keeps fractional values.'} {changed?'Applying replaces only the highlighted values for '+target+'.':'These values already follow a straight line.'} All other inputs stay unchanged.</p>
    <div className="tablewrap demand-matrix">
      <table aria-label="Proposed yearly values">
        <thead><tr><th scope="col">Customer type</th>{columns.map(i=><th scope="col" key={i}>Year {i+1}</th>)}</tr></thead>
        <tbody>{preview.categories.map((row,j)=><tr key={j}>
          <th scope="row">{row.name}</th>
          {columns.map(i=>{
            const current=atYear(plan.categories[j][field],i),next=atYear(row[field],i);
            return <td key={i}>{current===next?format(next):<mark><del>{format(current)}</del> → {format(next)}</mark>}</td>;
          })}
        </tr>)}</tbody>
        <tfoot><tr className="total"><th scope="row">Total {unit}</th>
          {columns.map(i=><td key={i}>{format(preview.categories.reduce((sum,row)=>sum+Number(atYear(row[field],i)),0))}</td>)}
        </tr></tfoot>
      </table>
    </div>
    <div className="actions">
      <button type="button" className="primary" disabled={busy||!changed} onClick={()=>{apply(preview);setOpen(false);}}>Apply {labels[field].toLowerCase()} for {target}</button>
      <button type="button" onClick={()=>setOpen(false)}>Cancel</button>
    </div>
  </div>;
}
