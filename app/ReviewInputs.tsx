import {useEffect,useState,useRef,type ReactNode} from 'react';
import {reviewRows,type InputView} from './review-inputs';
import {isAnalysis} from './study-workspace';
import './review-inputs.css';
type D=Record<string,any>;
const storageKey='engreen.input.view.v1';
export function useInputView(){
  const [view,setView]=useState<InputView>('Basic');
  useEffect(()=>{try{if(localStorage.getItem(storageKey)==='Advanced')setView('Advanced');}catch{/* Session only. */}},[]);
  function choose(mode:InputView){
    setView(mode);
    try{localStorage.setItem(storageKey,mode);}catch{/* Session only. */}
  }
  return {view,choose};
}
export function InputViewSwitch({view,choose}:{view:InputView; choose:(mode:InputView)=>void}){
  return <div className="view-switch" role="group" aria-label="Input detail">
    <span>Technical fields</span>
    {(['Basic','Advanced'] as const).map(mode=><button type="button" aria-pressed={mode===view} key={mode} onClick={()=>choose(mode)}>{mode==='Basic'?'Grouped':'Expanded'}</button>)}
    <small>{view==='Basic'?'Technical settings are grouped under expandable headings.':'All applicable technical fields are shown.'} Switching views keeps every value.</small>
  </div>;
}
export function ReviewInputs({project,onOpen}:{project:D;onOpen:(name:string)=>void}){
  const cases=project.scenarios.filter((c:D)=>[true,1,'Yes','True','TRUE'].includes(c.enabled));
  return <section className="assumptions-review">
    <h3>Assumptions by scenario</h3>
    <p>These are the values used for this run, including settings folded in Basic view. Select a row to review its inputs.</p>
    {cases.length===0&&<p>No scenarios enabled.</p>}
    {cases.map((c:D,i:number)=><details key={i} open={cases.length===1||undefined}>
      <summary>{c.name||'Scenario '+(i+1)}</summary>
      <div className="assumptions-grid">{reviewRows(project,c).map(([label,value,page])=>
        <button type="button" key={label} onClick={()=>onOpen(isAnalysis(project)&&!['GA','Components'].includes(page)?'Scenarios':page)}>
          <span>{label}</span><strong>{value}</strong><span aria-hidden="true">›</span>
        </button>)}</div>
    </details>)}
  </section>;
}

// Keep inputs mounted in their group when a user blanks or retypes a value.
// An empty technical input opens its group and filling it never removes focus.
export function TechnicalSettings({count,missing,children}:{count:number;missing:boolean;children:ReactNode}){
  const element=useRef<HTMLDetailsElement>(null);
  useEffect(()=>{if(missing&&element.current)element.current.open=true;},[missing]);
  return <details className="technical-panel" ref={element}>
    <summary>Technical settings · {count} {count===1?'field':'fields'}</summary>
    {children}
  </details>;
}
