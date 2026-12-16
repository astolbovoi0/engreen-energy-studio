'use client';
import {preliminary,linkedBoq,selectCostSource} from './investment';
type D=Record<string,any>;

// Keep saved estimates intact until the owner switches to manual entry.
export default function InvestmentMode({project,change,busy=false}:{project:D;change:(p:D)=>void;busy?:boolean}){
  if(preliminary(project)&&!linkedBoq(project))return null;
  return <div className="model-assumption">
    <p>{linkedBoq(project)?'This saved project still updates CAPEX from the workbook.':'This saved project uses detailed project rates.'} Switch to manual prices to enter costs or copy the workbook once in Investment costs.</p>
    <button type="button" disabled={busy} onClick={()=>change({...selectCostSource(project,'standalone'),boq_requested:!!project.boq_document||!!project.boq_requested})}>Switch to manual prices</button>
  </div>;
}
