'use client';
import {useEffect,useState} from 'react';
import {allIssues,type Issue} from './workflow';
type D=Record<string,any>;

// A previously calculated project can acquire new requirements after edits.
// Run a single review after typing settles, not a full scan on each keystroke.
export default function DependencyReview({project,schema,sections,onReview}:{project:D,schema:D,sections:D,onReview:(issues:Issue[])=>void}){
 const [active,setActive]=useState<{source:D,items:Issue[]}>();
 const [later,defer]=useState('');
 useEffect(()=>{
  const timer=setTimeout(()=>{
   const items=allIssues(project,schema,sections).filter(x=>!['settings.estimate_energy','settings.dispatch_change_year'].includes(x.path)||x.scenarioIndex!==undefined);
   setActive({source:project,items});
  },700);
  return ()=>clearTimeout(timer);
 },[project,schema,sections]);
 if(active?.source!==project||!active.items.length)return null;
 const {items}=active;
 const signature=items.map(x=>x.path+'|'+x.scenarioIndex).join(',');
 if(signature===later)return null;
 const labels=Array.from(new Set(items.map(x=>x.label)));
 return <section className="card dispatch-alert" role="status">
  <h3>Review inputs after your changes</h3>
  <p>{labels.slice(0,3).join(' · ')}{labels.length>3?' and '+(labels.length-3)+' more':''}</p>
  <p>{items[0].message} Your existing results still reflect the previous inputs. Resolve the outstanding checks before recalculating.</p>
  <div className="actions"><button onClick={()=>onReview(items)}>Review affected fields</button><button onClick={()=>defer(signature)}>Keep editing</button></div>
 </section>
}
