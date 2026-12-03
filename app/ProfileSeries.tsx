'use client';
import {useMemo} from 'react';
import ProfileImport from './ProfileImport';
import {fieldId,type Issue} from './workflow';
import {scenarioProfileFields} from './scenario-workspace';
import {inputCurrency} from './currency-inputs';
type D=Record<string,any>;
export default function ProfileSeries({scope,project,change,callWorker,busy,page,onPage,problems,onMessage}:{scope:'grid'|'prices',project:D,change:(p:D)=>void,callWorker:(type:string,payload:D,file?:ArrayBuffer)=>Promise<any>,busy:boolean,page:number,onPage:(n:number)=>void,problems:Issue[],onMessage:(text:string)=>void}){
  const fields=useMemo(()=>scope==='grid'?['grid_available']:['grid_price','export_price'].filter(key=>scenarioProfileFields(project).includes(key)),[scope,project]);
  const invalidPaths=useMemo(()=>new Set(problems.map(issue=>issue.path)),[problems]);
  const labels:D={grid_available:'Grid available (1 = available, 0 = blackout)',grid_price:`Purchase price (${inputCurrency(project,'profiles.grid_price')}/kWh)`,export_price:`Export price (${inputCurrency(project,'profiles.export_price')}/kWh)`};
  return <section id={fieldId(scope+'-series')} tabIndex={-1}>
    <h3>{scope==='grid'?'Grid availability calendar':'Energy price calendar'}</h3>
    <p>{scope==='grid'?'Supply grid availability for the load intervals: 0 during blackouts and 1 when the grid is available.':'Supply interval prices using the same dates and profile names as the load. Enter source amounts in the currency shown in each column; the financial calculation converts them using your project exchange rates.'}</p>
    <ProfileImport scope={scope} project={project} onChange={change} callWorker={callWorker} busy={busy} onMessage={onMessage}/>
    {project.profiles.length>0&&<details><summary>{scope==='grid'?'View or edit grid availability':'View or edit interval prices'}</summary>
      <div className="actions"><button disabled={!page} onClick={()=>onPage(page-1)}>Previous 100</button><button disabled={(page+1)*100>=project.profiles.length} onClick={()=>onPage(page+1)}>Next 100</button></div>
      <div className="tablewrap"><table><thead><tr><th>Profile</th><th>Timestamp</th>{fields.map(key=><th key={key}>{labels[key]}</th>)}</tr></thead><tbody>{project.profiles.slice(page*100,(page+1)*100).map((row:D,i:number)=><tr key={page*100+i}><td>{row.profile}</td><td>{row.timestamp}</td>{fields.map(key=><td key={key}><input id={fieldId(`profiles.${page*100+i}.${key}`)} aria-label={`Input row ${page*100+i+1} ${key}`} aria-invalid={invalidPaths.has(`profiles.${page*100+i}.${key}`)} type="number" min="0" max={scope==='grid'?1:undefined} step={scope==='grid'?1:'any'} value={row[key]??''} disabled={busy} onChange={event=>{const profiles=[...project.profiles];profiles[page*100+i]={...row,[key]:event.target.value===''?null:Number(event.target.value)};change({...project,profiles});}}/></td>)}</tr>)}</tbody></table></div>
    </details>}
  </section>;
}
