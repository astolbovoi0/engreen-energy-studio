'use client';
import {fieldId} from './workflow';
import {annualDemandPath,canEstimateYears,estimatesActive} from './simulation-pathways';
import {chooseAnnualDemandPath,growthChangeWouldReplaceData} from './demand-plan';
import './demand-plan.css';

type D=Record<string,any>;
type Props={project:D,change:(p:D)=>void,busy?:boolean,onProfiles:()=>void,onYears:()=>void};
export default function AnnualDemandPathway({project:p,change,busy,onProfiles,onYears}:Props){
  const path=annualDemandPath(p),life=Number(p.settings.life)||p.years.length;
  const different=p.years.some((year:D)=>year.profile!==p.years[0]?.profile);
  const select=(mode:'repeated'|'growth')=>{
    if(path===mode&&(mode==='growth'||!p.grand_total))return;
    if(mode==='repeated'&&(different||p.grand_total)&&
      !window.confirm('Switch to one load profile for every economic year? This removes the five-year import link and previous profile assignments. All original source profiles, prices and other yearly assumptions are kept.'))return;
    if(mode==='growth'&&growthChangeWouldReplaceData(p)&&
      !window.confirm('Use the Year 5 profile as the source for later-year demand? This replaces later profile assignments and growth-related user allocations. Source profiles and prices remain available.'))return;
    change(chooseAnnualDemandPath(p,mode));
  };
  return <section className="card annual-path-choice" id={fieldId('annual_pathway')} tabIndex={-1} aria-label="Annual load input choices">
    <h2>Which annual load data do you have?</h2>
    <p>Choose how many <strong>full-year load profiles</strong> you want to supply. This does not change the project's <strong>{life}-year economic life</strong>. Each economic year still has its own costs and cash flows.</p>
    <div className="studychoices" role="group" aria-label="Annual load profile pathway">
      <button type="button" disabled={busy} aria-pressed={path==='repeated'} onClick={()=>select('repeated')}>
        <b>One annual profile, repeated</b>
        <span>Enter one complete annual load profile (e.g. 8,760 hourly values). Reuse it for all {life} economic years. No demand growth or intermediate-year estimates. For optimization, sizing uses year 1.</span>
      </button>
      <button type="button" disabled={busy} aria-pressed={path==='growth'} onClick={()=>select('growth')}>
        <b>Up to five years of demand growth</b>
        <span>{life>=5?'Supply full load profiles for years 1 and 5, optionally 2–4. Missing years 2–4 are interpolated.':'Supply separate annual profiles for each available operating year.'} For optimization, sizing uses year {Math.min(5,life)}.</span>
      </button>
    </div>
    {path==='repeated'&&<p className="demand-path-help"><b>Selected: one repeated input year.</b> Only the load profile repeats. PV degradation, operating conditions and yearly financial assumptions remain individual. {life>6?'The years 6–'+(life-1)+' estimate option will not appear.':'There is no intermediate-year estimation setting for this horizon.'}</p>}
    {path==='growth'&&<p className="demand-path-help"><b>Selected: five-year demand growth.</b> Year {Math.min(5,life)} is the design reference. After it, demand repeats unless you set further growth. {canEstimateYears(p)?estimatesActive(p)?'Intermediate years are currently estimated; switch this off in Operating rules to simulate each year.':'Optional: in Operating rules, you can estimate years 6–'+(life-1)+' instead of simulating each year.':'Every operating year is simulated.'}</p>}
    {path==='custom'&&<p className="demand-path-help"><b>Custom annual profile assignments.</b> Your saved project uses different profiles without the five-year growth model. They remain unchanged until you explicitly select a guided pathway above.</p>}
    <div className="actions">
      <button type="button" disabled={busy} onClick={onProfiles}>{path==='growth'?'Enter load profiles for years 1–5':'Open load profiles'}</button>
      {path==='custom'&&<button type="button" disabled={busy} onClick={onYears}>Review existing yearly profiles</button>}
    </div>
  </section>;
}
