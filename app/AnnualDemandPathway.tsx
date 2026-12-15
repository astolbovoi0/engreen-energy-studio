'use client';
import {fieldId} from './workflow';
import {annualDemandPath,estimatesActive,sizingReferenceYear} from './simulation-pathways';
import {chooseAnnualDemandPath,growthChangeWouldReplaceData} from './demand-plan';
import './demand-plan.css';
import './study-basis.css';

type D=Record<string,any>;
type Props={project:D,change:(p:D)=>void,busy?:boolean,onProfiles:()=>void,onYears:()=>void};
export default function AnnualDemandPathway({project:p,change,busy,onProfiles,onYears}:Props){
  const path=annualDemandPath(p),life=Number(p.settings.life)||p.years.length;
  const different=p.years.some((year:D)=>year.profile!==p.years[0]?.profile);
  const designYear=sizingReferenceYear(p);
  const select=(mode:'repeated'|'growth')=>{
    if(path===mode&&(mode==='growth'||!p.grand_total))return;
    if(mode==='repeated'&&(different||p.grand_total)&&
      !window.confirm('Switch to one load profile for every economic year? This removes the five-year import link and previous profile assignments. All original source profiles, prices and other yearly assumptions are kept.'))return;
    if(mode==='growth'&&growthChangeWouldReplaceData(p)&&
      !window.confirm('Use the Year 5 profile as the source for later-year demand? This replaces later profile assignments and growth-related user allocations. Source profiles and prices remain available.'))return;
    change(chooseAnnualDemandPath(p,mode));
  };
  return <section className="card annual-path-choice" id={fieldId('annual_pathway')} tabIndex={-1} aria-label="Annual load input choices">
    <h2>{life===1?'Annual load profile':'Which annual load data do you have?'}</h2>
    {life>1&&<>
      <p>Choose the demand data for your project’s {life}-year economic life.</p>
      <div className="studychoices" role="group" aria-label="Annual load profile pathway">
        <button type="button" disabled={busy} aria-pressed={path==='repeated'} onClick={()=>select('repeated')}>
          <b>One annual profile, repeated</b>
          <span>Use the same load for every year. One full year typically has 8,760 hourly values.</span>
        </button>
        <button type="button" disabled={busy} aria-pressed={path==='growth'} onClick={()=>select('growth')}>
          <b>{life>=5?'Up to five years of demand growth':'Demand growth over '+life+' years'}</b>
          <span>{life>=5?'Supply years 1 and 5. Missing profiles for years 2–4 can be interpolated.':'Supply a separate load profile for each year.'}</span>
        </button>
      </div>
    </>}
    <div role="note" className="model-assumption">
      <strong>Model assumption</strong>
      <p>{path==='custom'?'The model keeps your existing annual profile assignments. ':''}
        {life>1&&p.settings.study==='Optimize'&&(p.settings.optimization_precision==='Detailed'?<>The optimizer compares each candidate over the project schedule. </>:p.settings.optimization_precision==='Standard'?<>The optimizer screens designs on year {designYear} and checks leading and nearby sizes over the project schedule. </>:<>The optimizer sizes the system using year {designYear}. </>)}
        {path==='growth'&&life>5&&<>After year 5, demand follows the year 5 profile with any additional growth you enter. </>}
        {estimatesActive(p)?<>The model simulates years 1–5 and {life}. It estimates {life===7?'year 6':'years 6–'+(life-1)} from years 5 and {life}. Cash flows are calculated each year.</>:
          life===1?'The model simulates one operating year.':<>The model simulates all {life} years individually, including any PV degradation and each year’s costs.</>}
      </p>
    </div>
    <div className="actions">
      <button type="button" disabled={busy} onClick={onProfiles}>{path==='growth'&&life>1?'Enter load profiles for years 1–'+designYear:'Open load profiles'}</button>
      {path==='custom'&&<button type="button" disabled={busy} onClick={onYears}>Review existing yearly profiles</button>}
    </div>
  </section>;
}
