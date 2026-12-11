'use client';

import {useState} from 'react';
import BoqDocument from './BoqDocument';
import {boqSizes,hydrateBoq,withBoqSizes} from './boq-project';
import type {BoqDraft} from './boq-document';

type Data=Record<string,any>;
type Props={project:Data;entry?:Data;busy:boolean;change:(draft:BoqDraft)=>void};

export default function BoqWorkspace({project,entry,busy,change}:Props){
  const draft=hydrateBoq(project.boq_document,project);
  const [saving,setSaving]=useState(false);
  const [problem,setProblem]=useState('');
  const [copied,setCopied]=useState(false);
  const sizes=boqSizes(project,entry);
  const format=new Intl.NumberFormat('en-GB',{maximumFractionDigits:3});
  const quantities=[[21,'PV','kW'],[25,'BESS','kWh'],[28,'Generator','kVA']] as const;
  const label=quantities.filter(([row])=>row in sizes)
    .map(([row,kind,unit])=>kind+' '+format.format(sizes[row])+' '+unit).join(' · ');
  const edit=(next:BoqDraft)=>{setProblem('');setCopied(false);change(next)};
  async function download(){
    if(saving||busy)return;
    setProblem('');
    setSaving(true);
    try{
      const [{boqExcel},response]=await Promise.all([import('./boq-excel'),fetch('/BoQ_template.xlsx')]);
      if(!response.ok)throw new Error('BoQ template unavailable');
      const bytes=boqExcel(draft,new Uint8Array(await response.arrayBuffer()));
      const url=URL.createObjectURL(new Blob([new Uint8Array(bytes)],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}));
      const a=document.createElement('a');
      a.href=url;
      a.download='Engreen_BoQ_'+draft.title.trim().replace(/[^\p{L}\p{N}._-]+/gu,'_').slice(0,90)+'.xlsx';
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(()=>URL.revokeObjectURL(url),60000);
    }catch{
      setProblem('Could not generate the Excel workbook. Check your connection and try the download again. Your entries are still here.');
    }finally{
      setSaving(false);
    }
  }
  return <>
    <BoqDocument draft={draft} change={edit} busy={busy||saving} onDownload={download}
      sourceLabel={(copied?'Sizes copied · ':entry?'Selected result · ':'Project inputs · ')+label}
      onFillSizes={label?()=>{edit(withBoqSizes(draft,sizes));setCopied(true)}:undefined}/>
    {problem&&<div className="warning" role="alert">{problem}</div>}
  </>;
}
