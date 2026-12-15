import {isAnalysis} from './study-workspace';
import './study-journey.css';

type D=Record<string,any>;
export type StudyStage={id:string;label:string;pages:string[]};
type Props={
  project:D;
  currentPage:string;
  pages:string[];
  hasResults:boolean;
  onOpen:(page:string)=>void;
  disabled?:boolean;
};

const pageLabels:Record<string,string>={
  Project:'Project setup',Years:'Annual assumptions',Supply:'Operating rules',Components:'Component sizes',
  BAU:'Baseline (BAU)',PVGIS:'Solar production','BoQ inputs':'Infrastructure & taxes',
  'Energy prices':'Prices & funding','BoQ rates':'Bill of quantities','Operating costs':'Operation & lifecycle costs','Annual adjustments':'Yearly financial adjustments',
  GA:'Optimization settings',Scenarios:'Scenarios & sensitivity',Review:'Review & run',
  Dashboard:'Results overview',Compare:'Compare results'
};
const resultPages=new Set(['Dashboard','Executive Summary','Compare','Warnings','Energy','Business Plan','BoQ']);
const label=(page:string)=>pageLabels[page]||page;

export function studyJourneyStages(project:D,pages:string[],hasResults:boolean):StudyStage[]{
  const available=[...new Set(pages)].filter(page=>!resultPages.has(page));
  const definitions:StudyStage[]=isAnalysis(project)?[
    {id:'scenarios',label:'Scenarios',pages:['Scenarios']},
    {id:'search',label:'Sizes & search',pages:['Components','GA']},
    {id:'review',label:'Review',pages:['Financial KPIs','Review']}
  ]:[
    {id:'project',label:'Project',pages:['Project']},
    {id:'load',label:'Load',pages:['Load profiles','Years']},
    {id:'system',label:'System & operation',pages:['Components','PVGIS','Supply','Grid & outages','BAU']},
    {id:'costs',label:'Costs',pages:['Energy prices','Investment costs','BoQ inputs','BoQ rates','Operating costs','Annual adjustments']},
    {id:'review',label:available.includes('GA')?'Search & review':'Review & run',pages:['Scenarios','GA','Financial KPIs','Review']}
  ];
  const known=new Set(definitions.flatMap(stage=>stage.pages));
  // Keep future setup pages reachable without creating an extra stage or
  // assuming they are required. The supplied route list remains authoritative.
  definitions.find(stage=>stage.id==='review')!.pages.push(...available.filter(page=>!known.has(page)));
  const stages=definitions.map(stage=>({...stage,pages:available.filter(page=>stage.pages.includes(page))})).filter(stage=>stage.pages.length>0);
  if(hasResults)stages.push({id:'results',label:'Results',pages:['Dashboard']});
  return stages;
}

export default function StudyJourney({project,currentPage,pages,hasResults,onOpen,disabled=false}:Props){
  const stages=studyJourneyStages(project,pages,hasResults);
  if(!stages.length)return null;
  const current=stages.find(stage=>stage.pages.includes(currentPage)||stage.id==='results'&&resultPages.has(currentPage));
  const position=pages.indexOf(currentPage),next=position>=0?pages[position+1]:undefined;
  const inResults=current?.id==='results';
  return <section className="study-journey" aria-label="Guided study setup">
    <div className="study-journey-heading">
      <div><span className="study-journey-kicker">{isAnalysis(project)?'SCENARIO STUDY':'GUIDED SETUP'}</span><h2>{current?label(currentPage):'Your study, step by step'}</h2></div>
      {position>=0&&<span className="study-journey-position">Section {position+1} of {pages.length}</span>}
    </div>
    <nav aria-label="Study stages"><ol className="study-journey-stages">{stages.map(stage=>{
      const active=stage===current;
      const destination=active?currentPage:stage.pages[0];
      return <li key={stage.id}><button type="button" className={active?'study-journey-step is-current':'study-journey-step'} aria-current={active?'step':undefined} aria-label={`Open ${stage.label}: ${label(destination)}`} disabled={disabled} onClick={()=>{if(destination!==currentPage)onOpen(destination);}}>
        <span className="study-journey-label">{stage.label}</span>
        <span className="study-journey-detail">{stage.id==='results'?'View results':`${stage.pages.length} ${stage.pages.length===1?'section':'sections'}`}</span>
      </button></li>;
    })}</ol></nav>
    <div className="study-journey-guidance">
      <p className="study-journey-next">{inResults?'Explore your energy and financial results in the results sections.':next?<><strong>Next:</strong> {label(next)}</>:position>=0?(pages.includes('Review')?'Check your inputs and run the study from Review & run.':'Choose a section above to review your inputs.'):pages.length?<><strong>Start:</strong> {label(pages[0])}</>:'Open the results overview to explore your study.'}</p>
      {!inResults&&<p className="study-journey-help"><span className="required">*</span> Required for your choices. Move freely between sections; the final check lists anything still missing.</p>}
    </div>
  </section>;
}
