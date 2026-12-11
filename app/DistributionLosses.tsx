'use client';

import {distributionLossesEnabled} from './operating-assumptions';
import {withConfiguration} from './system-options';
import {fieldId} from './workflow';
import './distribution-losses.css';

type Project=Record<string,any>;
type Props={project:Project; change:(project:Project)=>void; busy?:boolean};

export default function DistributionLosses({project,change,busy=false}:Props){
  const enabled=distributionLossesEnabled(project);
  const raw=project.settings.distribution_loss;
  const percent=typeof raw==='number'&&Number.isFinite(raw)?Number((100*raw).toPrecision(14)):null;
  const valid=percent!==null&&percent>=0&&percent<=100;
  const id=fieldId('settings.distribution_loss');
  const switchId=fieldId('feature.distribution_losses');

  function toggle(value:boolean){
    const p=withConfiguration(project);
    change({...p,configuration:{...p.configuration,distribution_losses:value}});
  }
  function setRate(value:string){
    change({...project,settings:{...project.settings,distribution_loss:value===''?null:Number(value)/100}});
  }
  return <section className="card distribution-losses" aria-labelledby="distribution-loss-title">
    <h2 id="distribution-loss-title">Distribution losses</h2>
    <div className="loss-controls">
      <div>
        <label className="toggle" htmlFor={switchId}>
          <input type="checkbox" id={switchId} checked={enabled} disabled={busy}
            aria-describedby={id+'-effect'} onChange={event=>toggle(event.target.checked)}/>
          Include distribution losses
        </label>
        <p id={id+'-effect'} aria-live="polite">{enabled
          ? valid ? `For every 100 kW of demand after the load margin, the system must supply ${Number((100+percent).toFixed(10))} kW.` : 'Enter the loss percentage to calculate demand at the system bus.'
          : <>No distribution losses are applied (0%).{valid&&percent>0&&<> Enabling losses will restore {percent}%.</>}</>}</p>
      </div>
      {enabled&&<div className={'field'+(valid?'':' invalid')}>
        <div className="field-heading"><label htmlFor={id}>Distribution loss rate</label><small>%</small></div>
        <input id={id} aria-label="Distribution loss rate" type="number" min="0" max="100" step="any"
          aria-required="true" aria-invalid={!valid} disabled={busy} value={percent??''}
          aria-describedby={id+(valid?'-effect':'-error')} onChange={event=>setRate(event.target.value)}/>
        {!valid&&<small className="loss-error" id={id+'-error'}>Enter a percentage from 0 to 100.</small>}
      </div>}
    </div>
    <p className="loss-help">This rate applies to total and critical demand in both the project and the baseline (BAU). Leave it off if your profile already includes distribution losses. Network costs are separate.</p>
  </section>;
}
