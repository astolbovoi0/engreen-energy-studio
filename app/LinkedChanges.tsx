'use client';
import type {LinkedChange} from './project-state';
import './linked-changes.css';

function display(value:any):string {
  if(value===null||value===undefined||value==='')return 'Not set';
  if(typeof value==='object'&&'intervals' in value)return `${value.intervals.toLocaleString('en-GB')} intervals · ${value.step} h · ${value.start||'no start'} to ${value.end||'no end'}`;
  return String(value);
}

export default function LinkedChanges({issues,busy=false,onUpdate,onKeep,onOpen}:{
  issues:LinkedChange[];busy?:boolean;onUpdate:(issue:LinkedChange)=>void;
  onKeep:(issue:LinkedChange)=>void;onOpen?:(issue:LinkedChange)=>void;
}){
  if(!issues.length)return null;
  return <section className="linkedchanges" aria-label="Linked input changes">
    {issues.map(issue=><article key={issue.id} className={'linkedchange '+issue.status} role={issue.status==='pending'?'alert':'status'}>
      <h2>{issue.title}</h2>
      {issue.status==='pending'?<p>A related input has changed. Choose whether to update the linked data or explicitly retain the earlier values.</p>:<p>You chose to keep the earlier values for the changes below. This assumption is saved with the project.</p>}
      <div className="tablewrap"><table><thead><tr><th>Changed input</th><th>Data originally prepared for</th><th>Current project</th></tr></thead><tbody>{issue.changes.map(change=><tr key={change.key}><th>{change.label}</th><td>{display(change.before)}</td><td>{display(change.after)}</td></tr>)}</tbody></table></div>
      <p className="linkedeffect"><strong>Effect on the calculation:</strong> {issue.effect}</p>
      <div className="actions"><button className="primary" disabled={busy} onClick={()=>onUpdate(issue)}>{issue.updateLabel}</button>{issue.status==='pending'&&<button disabled={busy} onClick={()=>onKeep(issue)}>{issue.keepLabel}</button>}{onOpen&&<button disabled={busy} onClick={()=>onOpen(issue)}>Review related inputs</button>}</div>
    </article>)}
  </section>;
}
