'use client';

import {useLayoutEffect,useRef,useState} from 'react';
import BoqDocument from './BoqDocument';
import {exportName} from './export-name';
import {boqSizes,hydrateBoq,withBoqSizes} from './boq-project';
import type {BoqDraft} from './boq-document';

type Data=Record<string,any>;
type Props={
  project:Data;entry?:Data;busy:boolean;change:(draft:BoqDraft)=>void;
  returnLabel:string;onReturn:()=>void;saveState:string;
  onLink?:(mode:'extras'|'full')=>void;
};

export default function BoqWorkspace({project,entry,busy,change,returnLabel,onReturn,saveState,onLink}:Props){
  const dialog=useRef<HTMLDialogElement>(null);
  // Keep the originating view mounted, including local form state and scroll
  // position. Close before unmount so the browser restores the opener's focus.
  useLayoutEffect(()=>{
    const box=dialog.current!;
    box.showModal();
    return ()=>box.close();
  },[]);
  const draft=hydrateBoq(project.boq_document,project);
  const [saving,setSaving]=useState(false);
  const [problem,setProblem]=useState('');
  const [downloaded,setDownloaded]=useState(false);
  const [copied,setCopied]=useState(false);
  const sizes=boqSizes(project,entry);
  const format=new Intl.NumberFormat('en-GB',{maximumFractionDigits:3});
  const quantities=[[21,'PV','kW'],[25,'BESS','kWh'],[28,'Generator','kVA']] as const;
  const label=quantities.filter(([row])=>row in sizes)
    .map(([row,kind,unit])=>kind+' '+format.format(sizes[row])+' '+unit).join(' · ');
  const edit=(next:BoqDraft)=>{setProblem('');setDownloaded(false);setCopied(false);change(next)};
  async function download(){
    if(saving||busy)return;
    setProblem('');
    setDownloaded(false);
    setSaving(true);
    try{
      const [{boqExcel},response]=await Promise.all([import('./boq-excel'),fetch('/BoQ_template.xlsx')]);
      if(!response.ok)throw new Error('BoQ template unavailable');
      const bytes=boqExcel(draft,new Uint8Array(await response.arrayBuffer()));
      const url=URL.createObjectURL(new Blob([new Uint8Array(bytes)],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}));
      const a=document.createElement('a');
      a.href=url;
      a.download=exportName(project,'BoQ '+(draft.title===project.settings.name?'':draft.title),'xlsx');
      (dialog.current??document.body).appendChild(a);
      a.click();
      a.remove();
      setDownloaded(true);
      setTimeout(()=>URL.revokeObjectURL(url),60000);
    }catch{
      setProblem('Could not generate the Excel workbook. Check your connection and try the download again. Your entries are still here.');
    }finally{
      setSaving(false);
    }
  }
  return <dialog ref={dialog} className="boq-workspace" aria-labelledby="boq-workbook-title"
    onCancel={event=>{event.preventDefault();onReturn()}}>
    <div className="bw-head">
      <div>
        <h2 id="boq-workbook-title">BoQ workbook</h2>
        <span role="status">{downloaded?'Excel download started. ':''}{saveState}</span>
      </div>
      <button type="button" onClick={onReturn}>Back to {returnLabel}</button>
    </div>
    <div className="bw-scroll">
      <BoqDocument draft={draft} change={edit} busy={busy||saving} onDownload={download} mode={project.boq_link} onLink={onLink}
        returnLabel={returnLabel} onReturn={onReturn}
        sourceLabel={(copied?'Sizes copied · ':entry?'Selected result · ':'Project inputs · ')+label}
        onFillSizes={label?()=>{edit(withBoqSizes(draft,sizes));setCopied(true)}:undefined}/>
      {problem&&<div className="warning" role="alert">{problem}</div>}
    </div>
  </dialog>;
}
