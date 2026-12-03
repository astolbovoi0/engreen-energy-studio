'use client';
import InfoPopover from './InfoPopover';
import {criticalReserveRequirement, operatingValue} from './operating-assumptions';
import {hasProjectReserveComponents} from './system-options';
import {fieldId} from './workflow';
import './reserve-setup.css';

type D = Record<string, any>;
type Props = {
  project: D;
  onChange: (patch: D) => void;
  onCriticalLoads: () => void;
  busy?: boolean;
};
const finite = (value: any) => value !== null && value !== undefined && String(value).trim() !== '' && typeof value !== 'boolean' && Number.isFinite(Number(value));
const number = (value: number) => value.toLocaleString('en-GB', {maximumFractionDigits: 6});

export default function ReserveSetup({project, onChange, onCriticalLoads, busy = false}: Props) {
  if (!hasProjectReserveComponents(project)) return null;
  const s = project.settings;
  const enforced = operatingValue(s, 'reserve_design_enforced') === true;
  const required = criticalReserveRequirement(project);
  const reserveValid = finite(s.reserve) && Number(s.reserve) >= 0;
  const deficit = required && reserveValid ? Math.max(0, required.reserve - Number(s.reserve)) : null;
  const sufficient = deficit !== null && deficit <= 1e-6;
  const noCriticalChoice = !['All', 'Profile'].includes(s.priority_mode);

  function amount(key: string, label: string, unit: string, help: string, scale = 1) {
    const raw = operatingValue(s, key);
    const valid = finite(raw) && Number(raw) >= 0;
    const value = finite(raw) ? Number(raw) * scale : '';
    const id = fieldId('settings.' + key);
    return <div className={'field' + (!valid ? ' invalid' : '')} key={key}>
      <div className="field-heading"><label htmlFor={id}>{label}</label><InfoPopover title={label}>{help}</InfoPopover><small>{unit}</small></div>
      <input id={id} aria-label={label} aria-required="true" aria-invalid={!valid} aria-describedby={!valid ? id + '-error' : undefined} type="number" min="0" step="any" value={value} disabled={busy} onChange={event => onChange({[key]: event.target.value === '' ? null : Number(event.target.value) / scale})}/>
      {!valid && <small className="reserve-setup-error" id={id + '-error'}>Enter zero or a positive number.</small>}
    </div>;
  }

  return <section className="card reserve-setup" aria-labelledby="reserve-setup-title">
    <div className="heading-with-info"><h2 id="reserve-setup-title">Battery reserve during diesel startup</h2><InfoPopover title="How the reserve is calculated">
      <p>Minimum stored reserve (kWh) = (peak critical demand + extra conservative power) × diesel startup minutes ÷ 60 ÷ battery discharge efficiency. Minimum BESS output power (kW) = peak critical demand + extra power. Both startup requirements are zero when the delay is zero.</p>
      <p>The peak is taken from the load profiles selected by the economic years, including the project load margin and distribution losses. With hourly profiles it is the maximum hourly average, not an instantaneous measured peak. Discharge efficiency is the square root of the BESS round-trip efficiency.</p>
      <p>This conservative sizing calculation assumes zero PV. Available PV can still supply demand in the dispatch. The selected reserve is stored energy above the technical minimum SOC; changing a requirement never increases your entered reserve automatically.</p>
    </InfoPopover></div>
    <p>Enter the reserve you want to maintain and compare it with the energy needed while the diesel starts.</p>

    <div className={'reserve-setup-policy' + (!enforced ? ' reserve-setup-policy-legacy' : '')} id={fieldId('settings.reserve_design_enforced')} tabIndex={-1}>
      {enforced ? <p><b>Excel reserve checks are active.</b> Each design must satisfy the selected reserve, BESS capacity and output power, and have the reserve available at the start of every blackout.</p> : <>
        <p><b>This project keeps its previous reserve rule.</b> The calculated requirement below is advisory. The extra Excel checks on critical peak, BESS power and reserve at blackout onset are not enforced.</p>
        <button type="button" disabled={busy} onClick={() => onChange({reserve_design_enforced: true})}>Apply Excel reserve checks</button>
        <p className="reserve-setup-note">This enables the checks and keeps your entered values. A design that fails a check will be reported as infeasible.</p>
      </>}
    </div>

    <div className="formgrid">
      {amount('startup_hours', 'Diesel startup delay', 'minutes', 'Time between a diesel start request and diesel availability. Fractions of an input interval are allowed; 5 minutes is 1/12 hour. The existing diesel start trigger remains in the operating rules.', 60)}
      {amount('reserve_extra_power_kW', 'Extra conservative power', 'kW', 'Optional power allowance added to the critical-load peak for reserve sizing. Enter 0 for no extra margin. This does not add consumption to your load profile.')}
      {amount('reserve', 'Reserve to maintain', 'kWh', 'Stored energy kept above the technical minimum SOC. Enter your chosen reserve, as in the Excel input. It is not replaced by the calculated minimum.')}
    </div>

    {required ? <>
      <div className="reserve-setup-calculation">
        <div className="reserve-setup-source"><span>{s.priority_mode === 'All' ? 'Critical demand: all load is selected.' : 'Critical demand: supplied priority-load profile.'} Peak at the system bus: <b>{number(required.peak)} kW</b>.</span><button type="button" onClick={onCriticalLoads}>Review critical loads</button></div>
        <dl className="reserve-setup-values">
          <div><dt>Minimum required reserve</dt><dd>{number(required.reserve)} <span>kWh</span></dd></div>
          <div><dt>Minimum BESS output power</dt><dd>{number(required.power)} <span>kW</span></dd></div>
        </dl>
        <p className="reserve-setup-note">Calculated from the critical peak, the extra power allowance and {number(required.minutes)} minutes of startup. PV contribution in this sizing check: 0 kW.</p>
      </div>
      <div className={'reserve-setup-status' + (sufficient ? ' reserve-setup-status-ok' : '')} role="status" aria-live="polite">
        {!reserveValid ? <b>Enter the reserve to maintain to check its energy adequacy.</b> : sufficient ? <><b>Sufficient energy for the calculated startup requirement.</b><span>Selected reserve: {number(Number(s.reserve))} kWh. Energy above the minimum: {number(Math.max(0, Number(s.reserve) - required.reserve))} kWh.</span></> : <><b>Increase the reserve by {number(deficit!)} kWh to meet the energy requirement.</b><span>Selected reserve: {number(Number(s.reserve))} kWh. Your entered value is kept unchanged.</span></>}
      </div>
      <p className="reserve-setup-note">This is an energy sizing comparison. Simulation also checks installed BESS capacity and power, actual reserve availability, and critical demand left unserved{enforced ? '.' : '; the extra Excel checks become binding only after you apply them.'}</p>
    </> : <div className="reserve-setup-missing">
      <p><b>{noCriticalChoice ? 'Define critical loads to calculate the reserve requirement.' : 'Complete the inputs to calculate the reserve requirement.'}</b> {noCriticalChoice ? 'Choose the critical-load profile or explicitly select all load as critical.' : 'Check the selected critical-load profiles, startup delay, battery efficiency, load margin and distribution losses. Missing critical demand is not assumed to be zero.'}</p>
      <button type="button" onClick={onCriticalLoads}>{noCriticalChoice ? 'Define critical loads' : 'Review critical loads'}</button>
    </div>}
  </section>;
}
