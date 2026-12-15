'use client';
import {useId} from 'react';
import InfoPopover from './InfoPopover';
import {fieldId} from './workflow';
import './pareto-results.css';

type D = Record<string, any>;
export type ObjectiveName = 'Max NPV' | 'Max IRR' | 'Min LCOE' | 'Max load served' | 'Min CO2';
export type ObjectivePatch = {objective: ObjectiveName | 'Multi-objective'; pareto_objectives: ObjectiveName[]};
export const PARETO_OBJECTIVES: {name: ObjectiveName; label: string; detail: string}[] = [
  {name: 'Max NPV', label: 'Maximize NPV versus BAU', detail: 'Economic benefit over the reference system'},
  {name: 'Max IRR', label: 'Maximize IRR versus BAU', detail: 'Annual return on incremental economic flows, including unserved-energy value'},
  {name: 'Min LCOE', label: 'Minimize PV + BESS LCOE', detail: 'Direct cost per useful solar kWh'},
  {name: 'Max load served', label: 'Maximize load served', detail: 'Share of demand supplied over the evaluated period'},
  {name: 'Min CO2', label: 'Minimize operating CO₂', detail: 'Grid and diesel emissions over the evaluated period'},
];

export function ObjectiveFormula({name}: {name: ObjectiveName}) {
  if (name === 'Max NPV') return <>
    <p><b>Maximize NPV(project) − NPV(BAU).</b></p>
    <p className="po-formula">−(I₀,project − I₀,BAU) + Σₜ [(CFₜ,project − CFₜ,BAU) × DFₜ]</p>
    <p>I₀ is gross initial CAPEX less grants and community contributions. CF is annual revenue less grid purchases, diesel fuel, O&amp;M, monetized unserved energy and replacements, plus residual value. DF₀ = 1 and DFₜ = DFₜ₋₁ ÷ (1 + rₜ), with each annual discount rate expressed as a decimal.</p>
    <p>The BAU is simulated first with the same demand, years and blackout calendar. A positive value is an economic improvement over BAU. It can include the assigned value of avoided unserved energy, so it is not solely cash savings.</p>
  </>;
  if (name === 'Max IRR') return <>
    <p><b>Maximize the unique annual IRR of project minus BAU.</b></p>
    <p className="po-formula">0 = −(I₀,project − I₀,BAU) + Σₜ [(CFₜ,project − CFₜ,BAU) ÷ (1 + IRR)ᵗ]</p>
    <p>I₀ is initial investment after grants and contributions. CF is the annual economic flow: revenue less grid purchases, diesel fuel, O&amp;M, monetized unserved energy and replacements, plus residual value. The BAU uses the same demand, years and blackout calendar.</p>
    <p>IRR is the constant annual rate that makes this incremental NPV zero. It is solved from the undiscounted annual flows; the project's entered discount rate is used for NPV, not as the IRR itself.</p>
    <p>This objective includes the assigned economic value of unserved energy. Results also show a separate financial IRR excluding that valuation. Higher IRR does not necessarily mean greater total NPV.</p>
    <p>A zero or positive initial incremental flow, no valid root, multiple roots or an ambiguous numerical root makes IRR unavailable for ranking. These cases are shown explicitly and are never treated as 0%. Service, reserve and budget constraints still apply.</p>
  </>;
  if (name === 'Min LCOE') return <>
    <p><b>Minimize the production cost of PV + BESS.</b></p>
    <p className="po-formula">[PV + battery + PCS gross investment + Σₜ (direct O&amp;Mₜ + replacementsₜ − residualₜ) × DFₜ] ÷ Σₜ [(PV generationₜ − curtailmentₜ) × DFₜ]</p>
    <p>DF is the cumulative discount factor. Only solar and storage costs are included. Energy used directly, exported or sent to storage is counted once, when produced. Battery discharge is never counted again.</p>
    <p>Grid purchases, diesel, grants, distribution and sales are excluded. With zero usable PV output this objective is undefined.</p>
  </>;
  if (name === 'Max load served') return <>
    <p><b>Maximize the share of total demand served.</b></p>
    <p className="po-formula">100 × Σₜ served kWhₜ ÷ Σₜ demanded kWhₜ</p>
    <p>Quick uses the reference year for ranking. Standard and Detailed rank verified designs over the full economic horizon. The result is a percentage of energy demand, not the percentage of intervals without an outage.</p>
    <p>For a fixed demand this is equivalent to minimizing unserved kWh. Total-service, priority-service and battery-reserve constraints remain separate requirements.</p>
  </>;
  return <>
    <p><b>Minimize cumulative operating CO₂.</b></p>
    <p className="po-formula">Σₜ [grid importsₜ × EFgrid + diesel litresₜ × EFdiesel]</p>
    <p>Grid imports are in kWh and EFgrid is kg CO₂/kWh. Diesel consumption is in litres and EFdiesel is kg CO₂/litre. Fuel includes electricity used to charge the battery. The result is undiscounted kg CO₂ across the full economic horizon.</p>
    <p>This includes operating emissions only. Manufacturing, construction and embodied emissions are outside the calculation. An emission factor of zero disables that contribution; it does not establish that the source is carbon-free.</p>
  </>;
}

/** Apply onChange as one settings patch, so mode and its selected goals stay together. */
export default function ObjectiveSelection({project, onChange, disabled = false, onBau}: {
  project: D;
  onChange: (patch: ObjectivePatch) => void;
  disabled?: boolean;
  onBau?: () => void;
}) {
  const id = useId(), settings = project.settings || {}, multi = settings.objective === 'Multi-objective';
  const names = new Set(PARETO_OBJECTIVES.map(option => option.name));
  const selected: ObjectiveName[] = Array.isArray(settings.pareto_objectives) ? [...new Set<ObjectiveName>(settings.pareto_objectives.filter((name: ObjectiveName) => names.has(name)))] : [];
  const single: ObjectiveName = settings.objective === 'Max load served' ? 'Max load served' : settings.objective === 'Max IRR' ? 'Max IRR' : 'Max NPV';
  const needsBau = multi ? selected.some(name => name === 'Max NPV' || name === 'Max IRR') : single !== 'Max load served';
  const validCount = selected.length >= 2 && selected.length <= 3;
  function setMode(nextMulti: boolean) {
    const defaults: ObjectiveName[] = settings.use_bau ? [single === 'Max IRR' ? 'Max IRR' : 'Max NPV', 'Max load served'] : ['Min LCOE', 'Max load served'];
    onChange({objective: nextMulti ? 'Multi-objective' : selected.includes('Max IRR') ? 'Max IRR' : selected.includes('Max NPV') ? 'Max NPV' : 'Max load served', pareto_objectives: nextMulti && !validCount ? defaults : selected});
  }
  return <div className="objective-selection" id={fieldId('settings.objective')} tabIndex={-1}>
    <fieldset disabled={disabled} className="po-mode"><legend>What should the optimization find?</legend>
      <label className={!multi ? 'po-mode-active' : ''}><input type="radio" name={id + '-mode'} checked={!multi} onChange={() => setMode(false)}/><span><b>One main objective</b><small>Choose the preferred design for one goal.</small></span></label>
      <label className={multi ? 'po-mode-active' : ''}><input type="radio" name={id + '-mode'} checked={multi} onChange={() => setMode(true)}/><span><b>Compare trade-offs</b><small>Explore a Pareto frontier for two or three goals.</small></span></label>
    </fieldset>
    {multi ? <>
      <p id={id + '-instructions'}>Select two or three objectives. The search returns alternative designs that trade one goal against another; you choose the compromise to simulate in detail.</p>
      <fieldset disabled={disabled} className="po-goals" id={fieldId('settings.pareto_objectives')} tabIndex={-1} aria-describedby={id + '-instructions'} aria-invalid={!validCount}><legend>Objectives to compare · {selected.length} selected</legend>
        {PARETO_OBJECTIVES.map(option => <div className={'po-goal ' + (selected.includes(option.name) ? 'po-goal-active' : '')} key={option.name}>
          <label><input type="checkbox" checked={selected.includes(option.name)} disabled={!selected.includes(option.name) && selected.length >= 3} onChange={event => onChange({objective: 'Multi-objective', pareto_objectives: event.target.checked ? [...selected, option.name] : selected.filter(name => name !== option.name)})}/><span><b>{option.label}</b><small>{option.detail}</small></span></label>
          <InfoPopover title={option.label + ': formula and terms'}><ObjectiveFormula name={option.name}/></InfoPopover>
        </div>)}
      </fieldset>
      {!validCount && <p className="warning" role="status">Choose two or three objectives before calculating.</p>}
      <p className="po-explanation">There is no single best design for every goal. A design belongs to the frontier when no other feasible evaluated design is at least as good in all selected goals and strictly better in one. No weighted sum or hidden preference chooses your final design.</p>
    </> : <div className="field"><div className="field-heading"><label htmlFor={id + '-single'}>Main objective</label><InfoPopover title="Objective formula and terms"><ObjectiveFormula name={single}/></InfoPopover></div><select id={id + '-single'} disabled={disabled} value={single} onChange={event => onChange({objective: event.target.value as ObjectiveName, pareto_objectives: selected})}><option value="Max NPV">Maximize NPV versus BAU</option><option value="Max IRR">Maximize IRR versus BAU</option><option value="Max load served">Maximize load served</option></select></div>}
    {needsBau && !settings.use_bau && <div className="notice"><p>NPV and IRR need a simulated BAU reference. Configure the system you would continue using without the proposed investment.</p>{onBau && <button type="button" disabled={disabled} onClick={onBau}>Configure BAU</button>}</div>}
    {multi && selected.includes('Min CO2') && !(Number(settings.grid_emissions) > 0 || Number(settings.diesel_emissions) > 0) && <p className="notice">Both operating emission factors are zero. Review them before using CO₂ to compare designs; zero factors give this objective no distinction between designs.</p>}
    <p className="po-explanation">Service and reserve constraints apply to every objective. Budget limits apply to the selected initial costs before grants. All active costs enter the financial results.</p>
  </div>;
}
