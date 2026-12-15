'use client';
import {useEffect, useRef} from 'react';
import {ChartNoAxesCombined, ClipboardList, Calculator, SunMedium} from 'lucide-react';
import './project-guide.css';

type Props={busy:boolean;onContinue:()=>void;onHome:()=>void;notice:string;error:string};

export default function ProjectGuide({busy,onContinue,onHome,notice,error}:Props){
  const title=useRef<HTMLHeadingElement>(null);
  useEffect(()=>{
    window.scrollTo({top:0});
    title.current?.focus({preventScroll:true});
  },[]);
  return <main className="project-guide" aria-labelledby="guide-title">
    <div className="guide-top">
      <button className="guide-brand" type="button" onClick={onHome} disabled={busy} aria-label="Return to home">
        <img src="/favicon.svg" alt=""/>Engreen Energy Studio
      </button>
      <button type="button" disabled={busy} onClick={onContinue}>Skip guide</button>
    </div>
    {error&&<p className="error" role="alert">{error}</p>}
    {notice&&notice!=='New project ready.'&&<p role="status">{notice}</p>}
    <h1 id="guide-title" ref={title} tabIndex={-1}>Plan your energy study</h1>
    <p className="guide-lead">Start with a base case. You can compare scenarios once you have results.</p>
    <div className="guide-topics">
      <section>
        <ChartNoAxesCombined aria-hidden size={24}/>
        <div><h2>Choose your load profile</h2>
          <p>Reuse one year of demand or model growth using up to five annual profiles. The project lifetime determines how many years of costs and cash flows you see.</p>
          <p className="guide-detail"><strong>For example</strong>, one year of hourly data can support a 20-year study.</p>
        </div>
      </section>
      <section>
        <SunMedium aria-hidden size={24}/>
        <div><h2>Simulate or optimize</h2>
          <p><strong>Simulate</strong> if you know the equipment sizes. <strong>Optimize</strong> to compare sizes within your limits and budget.</p>
          <p className="guide-detail">Quick ranks designs on a reference year. Standard checks leading and nearby sizes over the project life. Detailed uses the full schedule for every candidate.</p>
        </div>
      </section>
      <section>
        <Calculator aria-hidden size={24}/>
        <div><h2>Choose your cost detail</h2>
          <p><strong>Preliminary costs</strong> use installed unit prices, such as cost per kWp of PV or per kWh of battery capacity.</p>
          <p><strong>Detailed BoQ</strong> builds the investment from quantities, unit rates and applicable taxes. Your chosen estimate feeds the budget check and financial results.</p>
        </div>
      </section>
      <section>
        <ClipboardList aria-hidden size={24}/>
        <div><h2>Prepare a purchasing list if needed</h2>
          <p>The optional procurement workbook is a separate Excel bill of quantities (BoQ). Its prices stay separate from the model.</p>
          <p className="guide-detail">You can return to the same project screen after editing or downloading the workbook.</p>
        </div>
      </section>
    </div>
    <div className="guide-end">
      <p>In Project setup, notes marked <strong>Model assumption</strong> explain what the tool calculates automatically.</p>
      <button className="primary" type="button" disabled={busy} onClick={onContinue}>Continue to project setup</button>
    </div>
  </main>;
}
