import './saved-projects.css';

type D=Record<string,any>;
export type Management={
  selecting:boolean;
  selected:D[];
  toggle:(item:D)=>void;
  start:()=>void;
  cancel:()=>void;
  requestDelete:(items:D[])=>void;
  status:import('react').ReactNode;
};
export type Props={
  management?:Management;
  items:D[];
  status:'idle'|'loading'|'ready'|'error';
  error:string;
  busy:boolean;
  currentName:string;
  purpose:'project'|'reference';
  backLabel:string;
  onOpen:(item:D)=>void;
  onBack:()=>void;
  onImport:()=>void;
  onRefresh:()=>void;
  onSave:()=>void;
};

export function savedName(item:D){
  return item.label||item.project?.settings?.name||'Unnamed project';
}
export function savedDate(item:D){
  const date=new Date(item.date||item.saved_at||'');
  return Number.isFinite(date.getTime())?date.toLocaleString('en-GB',{day:'numeric',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit',second:'2-digit'}):'Save date unavailable';
}

export default function SavedProjects({management,items,status,error,busy,currentName,purpose,backLabel,onOpen,onBack,onImport,onRefresh,onSave}:Props){
  const loading=status==='idle'||status==='loading';
  const empty=status==='ready'&&items.length===0;
  const hasCurrent=Boolean(currentName.trim());
  const manage=purpose==='project'?management:undefined;
  const canSelect=items.filter(item=>!(hasCurrent&&item.id==='__draft__')).length>1;
  return <section className="card saved-projects" aria-labelledby="saved-projects-heading">
    {!empty&&<div className="saved-projects-back"><button type="button" disabled={busy} onClick={onBack}>{backLabel||'Back'}</button></div>}
    <span className="eyebrow">{purpose==='reference'?'CHOOSE A REFERENCE':'YOUR SAVED WORK'}</span>
    <h2 id="saved-projects-heading">{purpose==='reference'?'Choose a reference project':'Open a saved project'}</h2>
    <p className="saved-projects-description">These projects and versions are saved in this browser. Open one to continue, or import a project file saved on your computer.</p>
    {hasCurrent&&<p className="saved-projects-current">Current project: <strong>{currentName}</strong>. Going back keeps it open.</p>}

    {manage?.status}
    {loading&&<div className="saved-projects-state" role="status" aria-live="polite"><h3>Loading saved projects…</h3><p>Your available projects will appear here.</p></div>}

    {status==='error'&&<div className="saved-projects-state saved-projects-error" role="alert"><h3>Saved projects could not be loaded</h3><p>{error||'Browser storage is currently unavailable. Try again or go back.'}</p><button type="button" className="primary" disabled={busy} onClick={onRefresh}>Try again</button></div>}

    {empty&&<div className="saved-projects-state saved-projects-empty" role="status"><h3>No saved projects yet</h3><p>No projects or autosaved drafts are available in this browser. Go back to choose how to start, or import an existing project file.</p><div className="actions"><button type="button" className="primary" disabled={busy} onClick={onBack}>{backLabel||'Back'}</button><button type="button" disabled={busy} onClick={onImport}>Import a project file</button></div></div>}

    {status==='ready'&&items.length>0&&<><div className="saved-projects-toolbar"><p className="saved-projects-count" role="status">{items.length} {items.length===1?'saved project or draft':'saved projects and drafts'} available · most recent first</p>
      {manage&&canSelect&&(manage.selecting?<div className="saved-projects-buttons">
        <button type="button" disabled={busy} onClick={manage.cancel}>Cancel</button>
        <button type="button" className="saved-projects-danger" disabled={busy||!manage.selected.length} onClick={()=>manage.requestDelete(manage.selected)}>Delete selected ({manage.selected.length})</button>
      </div>:<button type="button" disabled={busy} onClick={manage.start}>Select multiple</button>)}
    </div><ul className="saved-projects-list" aria-label="Available saved projects">{items.map(item=>{
      const name=savedName(item);
      const draft=item.id==='__draft__';
      const action=purpose==='reference'?'Open as reference':'Open project';
      const locked=draft&&hasCurrent;
      const selected=manage?.selected.includes(item);
      const title=name+' · '+savedDate(item);
      return <li className={'saved-projects-item'+(selected?' is-selected':'')} key={item.id}>
        {manage?.selecting&&<input type="checkbox" aria-label={'Select '+(draft?'draft ':'version ')+title} checked={!!selected}
          disabled={busy||locked} onChange={()=>manage.toggle(item)}/>}
        <div className="saved-projects-details">
          <h3>{name}</h3>
          {draft&&<span className="saved-projects-draft">Latest autosaved draft</span>}
          <p>{item.project?.analysis_workspace?.enabled===true?'Scenario study':'Base project'}<span aria-hidden="true"> · </span><span>{savedDate(item)}</span></p>
          {draft&&<p className="saved-projects-draft-help">{locked&&manage?'To delete the active draft, go Home first and choose Open saved project.':'Your most recent working copy. It opens only when you choose it.'}</p>}
        </div>
        {!manage?.selecting&&<div className="saved-projects-buttons">
          <button type="button" className="primary" aria-label={`${action}: ${name}${draft?' · latest autosaved draft':''}`} disabled={busy} onClick={()=>onOpen(item)}>{action}</button>
          {manage&&<button type="button" className="saved-projects-delete" disabled={busy||locked}
            aria-label={'Delete '+(draft?'draft ':'version ')+title} onClick={()=>manage.requestDelete([item])}>Delete</button>}
        </div>}
      </li>;
    })}</ul></>}

    {!empty&&<div className="saved-projects-other"><h3>Other ways to continue</h3><div className="actions"><button type="button" disabled={busy} onClick={onImport}>Import a project file</button>{hasCurrent&&<button type="button" disabled={busy} onClick={onSave}>Save current project</button>}{status==='ready'&&<button type="button" disabled={busy} onClick={onRefresh}>Refresh list</button>}</div>{hasCurrent&&<p>Save current project keeps a named version alongside its automatic draft.</p>}</div>}
    {empty&&hasCurrent&&<div className="saved-projects-other"><p>You can also keep a named version of <strong>{currentName}</strong>.</p><button type="button" disabled={busy} onClick={onSave}>Save current project</button></div>}
  </section>;
}
