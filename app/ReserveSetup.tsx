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
  onLosses?: () => void;
  busy?: boolean;
};
const finite = (value: any) => value !== null && value !== undefined && String(value).trim() !== '' && typeof value !== 'boolean' && Number.isFinite(Number(value));
const number = (value: number) => value.toLocaleString('en-GB', {maximumFractionDigits: 6});

export default function ReserveSetup({project, onChange, onCriticalLoads, onLosses, busy = false}: Props) {
  if (!hasProjectReserveComponents(project)) return null;
  const s = project.settings;
  const enforced = operatingValue(s, 'reserve_design_enforced') === true;
  const required = enforced||s.reserve!==0 ? criticalReserveRequirement(project) : null;
  const reserveValid = finite(s.reserve) && Number(s.reserve) >= 0;
  const deficit = required && reserveValid ? Math.max(0, required.reserve - Number(s.reserve)) : null;
  const sufficient = deficit !== null && deficit <= 1e-6;
  const noCriticalChoice = !['All', 'Profile'].includes(s.priority_mode);

  function amount(key: string, label: string, unit: string, help: string, scale = 1, max = Infinity) {
    const raw = operatingValue(s, key);
    const valid = finite(raw) && Number(raw) >= 0 && Number(raw) <= max;
    const value = finite(raw) ? Number(raw) * scale : '';
    const id = fieldId('settings.' + key);
    return <div className={'field' + (!valid ? ' invalid' : '')} key={key}>
      <div className="field-heading"><label htmlFor={id}>{label}</label><InfoPopover title={label}>{help}</InfoPopover><small>{unit}</small></div>
      <input id={id} aria-label={label} aria-required="true" aria-invalid={!valid} aria-describedby={!valid ? id + '-error' : undefined} type="number" min="0" max={max===Infinity?undefined:max*scale} step="any" value={value} disabled={busy} onChange={event => onChange({[key]: event.target.value === '' ? null : Number(event.target.value) / scale})}/>
      {!valid && <small className="reserve-setup-error" id={id + '-error'}>{max===100?'Enter a percentage from 0 to 100.':'Enter zero or a positive number.'}</small>}
    </div>;
  }

  if(!enforced && s.reserve===0)return <section className="card reserve-setup" id={fieldId('settings.reserve_design_enforced')} tabIndex={-1}>
    <h2>Diesel startup</h2>
    <div className="formgrid">{amount('startup_hours','Diesel startup delay','minutes','Delay before the generator can supply demand. The optional battery reserve is independent of this delay.',60)}</div>
    <label className="toggle"><input type="checkbox" disabled={busy} checked={false} onChange={()=>onChange({reserve_design_enforced:true,reserve:s.saved_flexza_reserve_kWh??0})}/>Enable the FLEXZA blackout reserve</label>
    <p>No extra energy is held back for startup. The battery still respects its technical minimum state of charge.</p>
  </section>;
  return <section className="card reserve-setup" aria-labelledby="reserve-setup-title">
    <div className="heading-with-info"><h2 id="reserve-setup-title">Battery reserve during diesel startup</h2><InfoPopover title="How the reserve is calculated">
      <p>Design critical power = PERCENTILE.INC(critical-load interval powers, coverage % ÷ 100). Required BESS output power = design critical power + extra conservative power. Minimum stored reserve (kWh) = required power × diesel startup minutes ÷ 60 ÷ battery discharge efficiency. Both startup requirements are zero when the delay is zero.</p>
      <p>This follows sheet 04 cells G19, G23:G25. Excel uses linear interpolation at rank (n − 1) × probability in the sorted samples. At 100% it selects the maximum; at 0% the minimum. The probability is not a fraction of peak power. With finite samples and ties, the actual percentage of hours below the threshold may differ from the selected percentile.</p>
      <p>{s.growth_enabled?'Reserve sizing uses the mature profile assigned to year '+Math.min(project.years.length,5)+'.':'Reserve sizing includes each distinct profile assigned to an operating year once.'} Every interval counts, including times with zero critical demand or an available grid. Equal 15, 30 or 60 minute intervals have equal time weights. Divide input kWh by interval hours, then apply load margin and distribution losses. The peak is the largest interval average. Discharge efficiency is the square root of round-trip efficiency.</p>
      <p>This conservative sizing calculation assumes zero PV. Available PV can still supply demand in the dispatch. The selected reserve is stored energy above the technical minimum SOC; changing a requirement never increases your entered reserve automatically.</p>
    </InfoPopover></div>
    <button type="button" disabled={busy} onClick={()=>onChange({reserve_design_enforced:false,saved_flexza_reserve_kWh:s.reserve??0,reserve:0})}>Turn off the FLEXZA reserve</button>
    <p>Enter the reserve you want to maintain and compare it with the energy needed while the diesel starts.</p>
    {s.growth_enabled&&<p className="reserve-setup-note">Reserve sizing uses year {Math.min(project.years.length,5)} ({project.years[Math.min(project.years.length,5)-1]?.profile}). The simulation checks critical demand and available reserve in each operating year.</p>}

    <div className={'reserve-setup-policy' + (!enforced ? ' reserve-setup-policy-legacy' : '')} id={fieldId('settings.reserve_design_enforced')} tabIndex={-1}>
      {enforced ? <><p><b>Excel reserve checks are active.</b> Each design must satisfy the selected reserve, BESS capacity and output power, and have the reserve available at the start of every blackout.</p>
        <p>During generator startup the battery can use the stored reserve. Once diesel is available, the reserve is protected again, including when <b>Battery, then Diesel</b> is selected: only energy above the reserve can be discharged. With diesel charging enabled, remaining generator capacity can restore energy used during startup. The next blackout must begin with the reserve restored or the design is <b>infeasible</b>.</p>
        {!s.diesel_charge_battery&&<p role="alert">Diesel charging is disabled. After startup, the system must restore reserve through another enabled charging source before the next outage; otherwise the reserve-onset check fails.</p>}
        {!s.limit_priority_unserved&&s.priority_mode!=='None'&&<p>The reserve sizing check is separate from the optional maximum critical-energy-unserved limit, which is currently <b>off</b>. Activate that limit separately if you require an explicit 0% critical ENS criterion across the study.</p>}
      </> : <>
        <p><b>This project keeps its previous reserve rule.</b> The calculated requirement below is advisory. The extra Excel checks on design power, BESS power and reserve at blackout onset are not enforced.</p>
        <button type="button" disabled={busy} onClick={() => onChange({reserve_design_enforced: true})}>Apply Excel reserve checks</button>
        <p className="reserve-setup-note">This enables the checks and keeps your entered values. A design that fails a check will be reported as infeasible.</p>
      </>}
    </div>

    <div className="formgrid">
      {amount('reserve_coverage_pct', 'Critical-load time coverage', '% of intervals (percentile)', 'Excel G19 probability × 100. At 100%, sizing uses the full peak at the system bus. For example, with 10, 10, 10, 10 and 100 kW, the 80th percentile is 28 kW. Older projects without this setting use 100%.', 1, 100)}
      {amount('startup_hours', 'Diesel startup delay', 'minutes', 'Time between a diesel start request and diesel availability. Fractions of an input interval are allowed; 5 minutes is 1/12 hour. The existing diesel start trigger remains in the operating rules.', 60)}
      {amount('reserve_extra_power_kW', 'Extra conservative power', 'kW', 'Optional power allowance added to the selected critical-load percentile for reserve sizing. Enter 0 for no extra margin. This does not add consumption to your load profile.')}
      {amount('reserve', 'Reserve to maintain', 'kWh', 'Stored energy kept above the technical minimum SOC. Enter your chosen reserve, as in the Excel input. It is not replaced by the calculated minimum.')}
    </div>

    {required ? <>
      <div className="reserve-setup-calculation">
        <div className="reserve-setup-source"><span>{s.priority_mode === 'All' ? 'All demand counts as critical load.' : 'Critical demand comes from the priority-load profile.'}</span><button type="button" onClick={onCriticalLoads}>Review critical loads</button></div>
        <dl className="reserve-peak-breakdown" aria-label="Critical peak calculation">
          <div><dt>Profile peak</dt><dd>{number(required.rawPeak)} kW</dd></div>
          <div><dt>Load margin</dt><dd>{number(required.marginPct)}%</dd></div>
          <div><dt>Distribution losses</dt><dd>{required.distributionEnabled ? number(required.lossPct)+'%' : 'Off (0%)'}</dd>{onLosses&&<dd><button type="button" className="reserve-loss-edit" disabled={busy} onClick={onLosses}>{required.distributionEnabled?'Edit losses':'Add losses'}</button></dd>}</div>
          <div><dt>Peak at the system bus</dt><dd>{number(required.peak)} kW</dd></div>
        </dl>
        <p className="reserve-setup-note">{required.coverage===100
          ? 'At 100% coverage, sizing uses the full peak at the system bus.'
          : 'Time coverage selects a percentile of the critical demand at the system bus. The profile peak stays the same when you change coverage.'}</p>
        <dl className="reserve-setup-values">
          <div><dt>Minimum required reserve</dt><dd>{number(required.reserve)} <span>kWh</span></dd></div>
          <div><dt>Minimum BESS output power</dt><dd>{number(required.power)} <span>kW</span></dd></div>
        </dl>
        {finite(s.c_rate)&&Number(s.c_rate)>0&&<p>At {number(Number(s.c_rate))} C, this power requirement corresponds to at least <b>{number(required.power/Number(s.c_rate))} kWh</b> of total BESS capacity. Reserve energy and service constraints may require a larger battery.</p>}
        <p>Design critical power at percentile {number(required.coverage)}%: <b>{number(required.design)} kW</b>. Actual time below design power plus extra margin: <b>{number(required.observedCoverage)}%</b> ({number(required.coveredHours)} of {number(required.totalHours)} hours).</p>
        <p className="reserve-setup-note">Calculated from the selected percentile, the extra power allowance and {number(required.minutes)} minutes of startup. PV contribution in this sizing check: 0 kW. A lower percentile can leave high-demand intervals above the sizing threshold. Dispatch, SOC, startup chronology and your unserved-energy limits still apply independently.</p>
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
