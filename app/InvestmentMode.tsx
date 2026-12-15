'use client';
import {preliminary,selectCostSource,type CostSource} from './investment';
type D=Record<string,any>;
export default function InvestmentMode({project,change,busy=false}:{project:D;change:(p:D)=>void;busy?:boolean}){
  const source:CostSource=preliminary(project)?project.boq_link||'standalone':'detailed';
  const full=source==='full'||source==='detailed';
  const choose=(method:CostSource)=>{if(!busy&&source!==method)change(selectCostSource(project,method));};
  return <section className="card investment-method">
    <h2>How should we calculate your investment?</h2>
    <p>Choose where the model gets its prices. Your entries stay saved when you switch methods.</p>
    <div className="studychoices" role="group" aria-label="Investment estimate">
      <button type="button" aria-pressed={source==='standalone'} disabled={busy} onClick={()=>choose('standalone')}>
        <b>Standalone BoQ</b>
        <span>Use your installed prices per component and any manual extras. An optional purchasing workbook stays separate.</span>
      </button>
      <button type="button" aria-pressed={source==='extras'} disabled={busy} onClick={()=>choose('extras')}>
        <b>Import additional costs</b>
        <span>Keep installed component prices. Link engineering, site works, shipping, taxes and other extras from your workbook.</span>
      </button>
      <button type="button" aria-pressed={full} disabled={busy} onClick={()=>{if(!full)choose(project.boq_document||source==='extras'||!Object.values(project.boq_rates).some(rate=>Number(rate)>0)?'full':'detailed')}}>
        <b>Full BoQ</b>
        <span>Build CAPEX from individual unit prices, quantities and fees. The model sets preliminary base prices aside.</span>
      </button>
    </div>
    {full&&<fieldset className="cost-source" disabled={busy}>
      <legend>Where are the unit prices?</legend>
      <label><input type="radio" name="boq-source" checked={source==='full'} onChange={()=>choose('full')}/>BoQ workbook · use the purchasing list in this project</label>
      <label><input type="radio" name="boq-source" checked={source==='detailed'} onChange={()=>choose('detailed')}/>Detailed BoQ · enter prices in Bill of quantities, including a separate PCS rate</label>
    </fieldset>}
    <div className="model-assumption" aria-live="polite">
      <strong>{source==='standalone'?'Preliminary component costs':source==='extras'?'Component prices plus linked extras':source==='full'?'Workbook unit prices':'Detailed project rates'}</strong>
      <p>{source==='standalone'?'Enter costs under Investment costs. You can run the study without a workbook.':
        source==='extras'?'Workbook prices for PV, battery, generator and network equipment are skipped to avoid charging twice. Check the linked items under Investment costs and clear Use for extras already in your quotes.':
        source==='full'?'Enter PV module, mounting and inverter prices per kWp and battery prices per kWh in A.2. Include the PCS in the battery price or add a manual PCS cost per kW in Investment costs.':
        'Use the Bill of quantities screen under Costs & funding. Network inputs and tax settings determine which items appear. A separate purchasing workbook has no effect on these prices.'}</p>
      <p>At 500 per kWp, 100 kWp of new PV costs 50,000 and 150 kWp costs 75,000. The optimizer repeats this calculation for each size. A fixed engineering fee stays the same.</p>
    </div>
    {source==='full'&&project.configuration?.components?.diesel&&<label>Generator power factor · kW per kVA
      <input type="number" disabled={busy} min="0" max="1" step="any" value={project.settings.diesel_pf??''}
        onChange={e=>change({...project,settings:{...project.settings,diesel_pf:e.target.value===''?null:Number(e.target.value)}})}/>
    </label>}
  </section>;
}
