import {newBoqDraft,boqSections,type BoqDraft} from './boq-document.ts';
import {keepReference,optimizedAddition} from './existing-assets.ts';
import {linkedChanges} from './project-state.ts';
import {componentSelected} from './system-options.ts';
import {pvInverterSize} from './boq-guide.ts';

type D=Record<string,any>;
const object=(value:unknown):value is D=>!!value&&typeof value==='object'&&!Array.isArray(value);
const currency=(value:unknown)=>typeof value==='string'&&/^[a-z]{3}$/i.test(value.trim())?value.trim().toUpperCase():'';
const finite=(value:unknown):value is number=>typeof value==='number'&&Number.isFinite(value);

/** A new document borrows the project header only. Its rates remain independent. */
export function initialBoq(project:D):BoqDraft {
  const draft=newBoqDraft();
  draft.enabledSections=[];
  const s=project.settings||{};
  if(typeof s.name==='string')draft.title=s.name;
  const location=s.location??project.location;
  if(typeof location==='string')draft.location=location;
  draft.base=currency(s.base_currency);
  const second=currency(s.display_currency);
  draft.second=second!==draft.base?second:'';
  // A currency edit can leave the previous quote pending confirmation.
  if(draft.base&&draft.second&&finite(s.fx_rate)&&s.fx_rate>0&&
      !(s.fx_rate===1&&s.fx_source==='Same currency')&&
      !linkedChanges(project).some(issue=>issue.kind==='fx'&&issue.status==='pending')){
    draft.fx=s.fx_rate;
  }
  return draft;
}

/** Restore only known fields. Cleared inputs and explicit zeroes are distinct. */
export function hydrateBoq(raw:unknown,project:D):BoqDraft {
  if(!object(raw))return initialBoq(project);
  // A complete saved header is independent of later project and currency edits.
  const complete=['title','location','base','second'].every(key=>typeof raw[key]==='string')&&Object.hasOwn(raw,'fx');
  const draft=complete?newBoqDraft():initialBoq(project);
  const {base,second}=draft;
  for(const key of ['title','location','base','second'] as const){
    if(typeof raw[key]==='string')draft[key]=raw[key];
  }
  // Saved drafts predating section selection keep all 47 editable lines.
  // New drafts start with nothing selected and ask only chosen sections.
  if(Array.isArray(raw.enabledSections))
    draft.enabledSections=[...new Set(raw.enabledSections.filter((id:unknown)=>typeof id==='string'&&boqSections.some(section=>section.id===id)))];
  else if(object(raw.lines))delete draft.enabledSections;
  if(base!==draft.base||second!==draft.second)draft.fx=null;
  for(const key of ['fx','spares'] as const){
    if(Object.hasOwn(raw,key))draft[key]=finite(raw[key])?raw[key]:null;
  }
  if(object(raw.lines))for(const [row,line] of Object.entries(draft.lines)){
    const saved=raw.lines[row];
    if(!object(saved))continue;
    for(const key of ['description','unit'] as const){
      if(typeof saved[key]==='string')line[key]=saved[key];
    }
    for(const key of ['qty','rate'] as const){
      if(Object.hasOwn(saved,key))line[key]=finite(saved[key])?saved[key]:null;
    }
  }
  return draft;
}

const equipmentRows={pv:[21,22,23],battery:[25],diesel:[28]};

/** Copy only purchases. Fixed sizes are installed totals, while optimized
 * sizes are additions. Never use a search bound as a selected size. */
export function boqSizes(project:D,entry?:D):Record<number,number> {
  const inputs=entry?.inputs;
  const p:D={...project,...inputs,settings:{...project.settings,...inputs?.settings}};
  const result=entry?.result||entry;
  const sizes:Record<number,number>={};
  for(const [key,rows] of Object.entries(equipmentRows)){
    if(!componentSelected(p,key))continue;
    let qty=result?.new_sizes?.[key];
    if(!result?.new_sizes){
      const component=p.components?.[key];
      if(!component)continue;
      const optimized=optimizedAddition(p,key);
      qty=result?.sizes?.[key]??(optimized?null:component.fixed);
      if(!finite(qty)||qty<0)continue;
      if(!optimized&&keepReference(p)&&componentSelected(p,key,'bau_components')){
        const retained=p.bau_components?.[key]?.fixed;
        if(!finite(retained)||retained<0)continue;
        qty=Math.max(0,qty-retained);
      }
    }
    if(!finite(qty)||qty<0)continue;
    if(key==='diesel'&&qty>0){
      const pf=p.settings.diesel_pf;
      if(!finite(pf)||pf<=0||pf>1)continue;
      qty/=pf;
    }
    if(finite(qty))for(const row of rows)sizes[row]=row===23?(pvInverterSize(p,qty)??qty):qty;
  }
  return sizes;
}

export function withBoqSizes(draft:BoqDraft,sizes:Record<number,number>):BoqDraft {
  const lines={...draft.lines};
  for(const row of Object.values(equipmentRows).flat()){
    const qty=sizes[row];
    if(finite(qty)&&qty>=0)lines[row]={...lines[row],qty};
  }
  return {...draft,lines};
}
