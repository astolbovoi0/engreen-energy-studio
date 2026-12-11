'use client';
import {componentSelected,featureEnabled,featureOptions,withConfiguration} from './system-options';
import InfoPopover,{HelpNote} from './InfoPopover';
import {preliminary} from './investment';
import {fieldId} from './workflow';
import {editableDemandPlan} from './demand-plan';
import './system-setup.css';
type D=Record<string,any>;
const components=[{key:'pv',label:'Solar PV',help:'Production profile, PVGIS and solar equipment costs.'},{key:'battery',label:'Battery storage (BESS)',help:'Energy capacity, charge/discharge power, efficiencies and reserve.'},{key:'diesel',label:'Diesel generator',help:'Generator capacity, start-up delay, fuel consumption and price.'}];
export default function SystemSetup({project,change,busy=false}:{project:D,change:(p:D)=>void,busy?:boolean}){
 function select(scope:string,key:string,value:boolean){
  const n=structuredClone(withConfiguration(project));
  // Preserve the effective rate of an older project when only infrastructure changes.
  if(key==='distribution')n.configuration.distribution_losses=featureEnabled(project,'distribution_losses');
  if(scope)n.configuration[scope][key]=value;else n.configuration[key]=value;
  if(key==='demand_categories'){
   if(!value)n.settings.revenue_mode='Export only';
   else if(!n.demand_plan)n.demand_plan=editableDemandPlan(n);
   n.settings.inputs_reviewed=false;
  }
  change(n);
 }
 function choices(scope:string){return <div className="systemchoices">{components.map(x=>{const id=fieldId('choice.'+scope+'.'+x.key);return <div className={'systemchoice'+(componentSelected(project,x.key,scope)?' selected':'')} key={x.key}><input id={id} aria-label={(scope==='bau_components'?'BAU: ':'Include ')+x.label} type="checkbox" checked={componentSelected(project,x.key,scope)} disabled={busy} onChange={event=>select(scope,x.key,event.target.checked)}/><div className="choice-body"><div className="choice-title"><label htmlFor={id}><b>{x.label}</b></label><InfoPopover title={x.label}>{x.help} Including this component makes its applicable capacities, operating rules and costs available. Excluding it retains your entered values but removes it from the calculation.</InfoPopover></div></div><em>{componentSelected(project,x.key,scope)?'Included':'Not included'}</em></div>;})}</div>;}
 return <section className="card systemsetup" id={fieldId('configuration.components')} tabIndex={-1}>
  <span className="eyebrow">DEFINE YOUR ENERGY SYSTEM FIRST</span><h2>What is part of your project?</h2>
  <p>Select the components you want to include. Only their sizes, operating rules and costs will be requested. Unchecked components are excluded from the calculation.</p>
  <div className="field"><div className="field-heading"><label htmlFor="grid-connection-choice">Grid connection <b className="required">*</b></label><InfoPopover title="Grid connection">{project.settings.system==='Off-grid'?'No grid imports or exports. Select an energy source below.':'Grid supply is included. Add any other components below.'}</InfoPopover></div><select id="grid-connection-choice" aria-label="Grid connection" value={project.settings.system} disabled={busy} onChange={e=>{const n=structuredClone(project);n.settings.system=e.target.value;if(n.settings.objective!=='Multi-objective')n.settings.objective=e.target.value==='Off-grid'?'Max load served':'Max NPV';change(n);}}><option>Grid connected</option><option>Off-grid</option></select></div>
  <h3>Project components</h3>{choices('components')}
  <HelpNote title="Included components and retained inputs">You can simulate your own sizes or let the optimizer choose within the ranges you enter. Unchecking a component retains its entered values for later editing, but excludes them from the run. The project and baseline have independent component selections. Use Keep BAU sizes in the studied project in Component sizes when reference equipment remains installed. With retention enabled, optimized capacities are additions and fixed capacities are final totals.</HelpNote>
  <h3>Optional study details</h3><p>You can set distribution losses separately in Operating rules, even if you leave network costs off.</p>
  <div className="optionchoices">{featureOptions.filter(x=>(x.key!=='grid_export'||project.settings.system!=='Off-grid')&&!(preliminary(project)&&x.key==='extra_costs')).map(x=><div className="optionchoice" key={x.key}><input id={fieldId('feature.'+x.key)} type="checkbox" aria-label={x.label} checked={featureEnabled(project,x.key)} disabled={busy} onChange={e=>select('',x.key,e.target.checked)}/><div className="choice-body"><div className="choice-title"><label htmlFor={fieldId('feature.'+x.key)}><b>{x.label}</b></label><InfoPopover title={x.label}>{x.help}</InfoPopover></div></div></div>)}</div>
  {project.settings.use_bau&&<><h3>Baseline (BAU) components</h3><p>The baseline can have different equipment from the project. Its own component inputs remain available.</p>{choices('bau_components')}</>}
 </section>;
}
