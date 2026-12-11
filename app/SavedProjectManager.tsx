'use client';
import {useEffect,useRef,useState} from 'react';
import SavedProjects,{savedDate,savedName,type Props} from './SavedProjects';

type D=Record<string,any>;
type ManagerProps=Props&{onManage:(action:'delete'|'restore',items:D[])=>Promise<D[]>};

export default function SavedProjectManager(props:ManagerProps){
  const {items,busy,onManage}=props;
  const [selecting,selectingMode]=useState(false);
  const [selected,setSelected]=useState<D[]>([]);
  const [pending,setPending]=useState<D[]>([]);
  const [undo,setUndo]=useState<D[]>([]);
  const [error,setError]=useState('');
  const [message,setMessage]=useState('');
  const dialog=useRef<HTMLDialogElement>(null);
  const statusBox=useRef<HTMLDivElement>(null);
  const changing=useRef(false);
  function clearSelection(){selectingMode(false);setSelected([])}
  // Never apply the previous selection to a newly fetched list or a newer draft.
  useEffect(()=>{clearSelection();setPending([])},[items,props.purpose]);
  useEffect(()=>{
    const box=dialog.current;
    if(pending.length&&!box?.open)box?.showModal();
    else if(!pending.length&&box?.open)box.close();
  },[pending]);
  useEffect(()=>{
    if((message||error)&&!pending.length){
      statusBox.current?.focus({preventScroll:true});
      statusBox.current?.scrollIntoView({block:'nearest'});
    }
  },[message,error,pending.length]);
  function toggle(item:D){
    setSelected(last=>last.includes(item)?last.filter(other=>other!==item):[...last,item]);
  }
  function cancel(){
    if(!changing.current){setError('');setPending([])}
  }
  async function commit(action:'delete'|'restore'){
    const records=action==='delete'?pending:undo;
    if(busy||changing.current||!records.length)return;
    changing.current=true;
    setError('');
    try{
      const deleted=await onManage(action,records);
      setUndo(action==='delete'?deleted:[]);
      setPending([]);
      clearSelection();
      const subject=records.length===1?'“'+savedName(records[0])+'”':records.length+' saved entries';
      setMessage(subject+(action==='delete'?' deleted.':' restored.'));
    }catch(e){
      const detail=e instanceof Error?e.message:'Check browser storage and try again.';
      setError((action==='delete'?'Nothing was deleted. ':'Could not restore the selection. ')+detail);
      if(action==='delete'){setPending([]);clearSelection()}
    }finally{changing.current=false}
  }
  const single=pending.length===1;
  const what=single?(pending[0].id==='__draft__'?'draft':'version'):pending.length+' entries';
  const status=<div className="saved-projects-feedback" ref={statusBox} tabIndex={-1}>
    {error&&<p role="alert">{error}</p>}
    {message&&<div className="saved-projects-result">
      <span role="status">{message} {undo.length>0&&'You can undo this until you leave this list or delete another entry.'}</span>
      {undo.length>0&&<button type="button" disabled={busy} onClick={()=>commit('restore')}>Undo</button>}
    </div>}
  </div>;
  return <>
    <SavedProjects {...props} management={{
      selecting,selected,toggle,cancel:clearSelection,start:()=>selectingMode(true),status,
      requestDelete:records=>{setError('');setPending(records)}
    }}/>
    <dialog ref={dialog} className="saved-projects-dialog" aria-labelledby="delete-saved-title"
      aria-describedby="delete-saved-description" onCancel={e=>{e.preventDefault();cancel()}}>
      {pending.length>0&&<>
        <h2 id="delete-saved-title">Delete {single?'this '+what:what}?</h2>
        <ul>{pending.map(record=><li key={record.id}><strong>{savedName(record)}</strong>
          <span>{record.id==='__draft__'?'Autosaved draft':'Saved version'} · {savedDate(record)}</span>
        </li>)}</ul>
        <p id="delete-saved-description">This removes only the selected {single?'entry':'entries'} from this browser. Other versions and downloaded files stay intact.</p>
        {undo.length>0&&<p>You will no longer be able to undo the previous deletion.</p>}
        <div className="saved-projects-buttons">
          <button type="button" disabled={busy} onClick={cancel}>Cancel</button>
          <button type="button" disabled={busy} className="saved-projects-danger" onClick={()=>commit('delete')}>Delete {what}</button>
        </div>
      </>}
    </dialog>
  </>;
}
