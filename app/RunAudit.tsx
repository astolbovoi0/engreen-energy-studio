'use client';
import './run-audit.css';

type Data = Record<string, any>;
type Metric = {year: number | null; error: number; allowed: number; unit: string; failed: boolean};
type Side = {years: number; estimated: number; metrics: Record<string, Metric>};
type Step = {key: 'pv'|'battery'; current: number; maximum: number; step: number; target?: number;
  power_change?: number; delta_gross?: number; remaining?: number; delta_limit?: number;
  shortfall?: number; status: 'maximum'|'over'|'fits'|'unbounded'};
type Audit = {currency: string; budget_mode: string; sides: Record<string, Side>; steps: Step[];
  status: 'ok'|'warning'|'incomplete'};

const labels: Record<string, string> = {
  demand: 'Demand vs served and unmet energy', bus: 'Energy entering and leaving the AC bus',
  loss: 'Distribution losses', diesel: 'Generator output split', charging: 'Charging sources',
  storage: 'Battery energy change', load: 'Total demand over the study', ens: 'Total unmet energy',
  capex: 'Initial investment', gross: 'Gross CAPEX in the cash flow',
  equity: 'Initial funding requirement', net: 'Net CAPEX in the cash flow',
  revenue: 'Total annual revenue', opex: 'Operating costs', ens_cost: 'Unserved energy valuation', cash: 'Net cash flow',
  discounted: 'Discounted cash flow', npv: 'Absolute NPV', score: 'NPV shown in results',
};
const failed = (metric: Metric) => metric.failed || metric.error > metric.allowed;
const number = (v: number | undefined, digits = 4) => v == null || !Number.isFinite(v) ? '—' :
  (v !== 0 && Math.abs(v) < 10 ** -digits ? v.toExponential(2) : v.toLocaleString('en-GB',{maximumFractionDigits: digits}));

function NextStep({row, currency, shared}: {row: Step; currency: string; shared: boolean}) {
  const battery = row.key === 'battery', unit = battery ? 'kWh' : 'kWp';
  const price = (amount?: number) => number(amount, 2) + ' ' + currency;
  const remaining = row.remaining, alreadyOver = remaining != null && remaining < -1e-7;
  const limitName = shared ? 'shared limit' : battery ? 'battery and inverter limit' : 'solar limit';
  return <article>
    <h4>{battery ? 'Battery' : 'Solar PV'} · {number(row.current)} {unit} new</h4>
    {row.status === 'maximum' ? <p>The next {number(row.step)} {unit} step would exceed the technical maximum of {number(row.maximum)} {unit}. Review the size range or step to test another option.</p> : <>
      <p>Moving to <strong>{number(row.target)} {unit}</strong>{battery && <> (+{number(row.power_change)} kW of total inverter capacity)</>} adds <strong>{price(row.delta_gross)}</strong> to gross investment.</p>
      {row.status !== 'unbounded' && <>
        <p>{price(row.delta_limit)} counts toward the {limitName}. {alreadyOver ?
          <>The current design is already {price(-remaining)} over that limit.</> :
          <>The current balance is {price(row.remaining == null ? undefined : Math.max(0, row.remaining))}.</>}</p>
        <strong>{row.status === 'over' ? price(row.shortfall) + (alreadyOver ?
          ' above the limit after this step' : ' more needed for this step') :
          'This step fits the ' + limitName + '.'}</strong>
      </>}
    </>}
  </article>;
}

function Detail({side, name}: {side: Side; name: string}) {
  const rows = Object.entries(side.metrics).sort((a,b) => Number(failed(b[1])) - Number(failed(a[1])));
  return <div className="audit-detail">
    <h4>{name} · {side.years} {side.years === 1 ? 'year' : 'years'}</h4>
    {side.estimated > 0 && <p>{side.estimated} years use estimated annual totals. Battery state checks apply only to the {side.years - side.estimated} years with simulated dispatch.</p>}
    <div className="tablewrap"><table aria-label={name + ' balance checks'}>
      <thead><tr><th>Balance</th><th>Year</th><th>Difference</th><th>Tolerance</th><th>Result</th></tr></thead>
      <tbody>{rows.map(([key, m]) => <tr key={key} className={failed(m) ? 'audit-error' : ''}>
        <th scope="row">{labels[key] || key}</th><td>{m.year ?? 'Study'}</td>
        <td>{number(m.error, 6)} {m.unit}</td><td>{number(m.allowed, 6)} {m.unit}</td>
        <td>{failed(m) ? 'Review' : 'Within tolerance'}</td>
      </tr>)}</tbody>
    </table></div>
  </div>;
}

export default function RunAudit({entry, stale}: {entry: Data; stale: boolean}) {
  const audit = entry.result?.audit as Audit | undefined;
  if (stale) return <p className="notice">Recalculate to check the balances for the current inputs.</p>;
  if (!audit || !['ok','warning'].includes(audit.status) || !audit.sides?.project ||
      (entry.bau && !audit.sides?.bau) || !Array.isArray(audit.steps) ||
      Object.values(audit.sides).some(side => !side?.metrics?.bus || !side.metrics.npv ||
        !Object.values(side.metrics).every(m => m && Number.isFinite(m.error) && Number.isFinite(m.allowed)))) {
    return <p className="notice" role="status">Balance checks unavailable. Run the study again to reconcile annual energy and financial results.</p>;
  }
  const alert = audit.status === 'warning' || Object.values(audit.sides).some(side =>
    Object.values(side.metrics).some(failed));
  const hasBAU = !!audit.sides.bau;
  return <section className="card run-audit" aria-label="Calculation checks">
    <h3>Energy and financial checks</h3>
    {alert ? <p className="warning" role="alert">Some balances exceed tolerance. Review the flagged years and cash flows before using these results.</p> :
      <p className="audit-ok">{hasBAU ? 'Project and BAU balances' : 'Project balances'} are within tolerance. These checks cover arithmetic consistency.</p>}
    <details open={alert || undefined}><summary>Inspect the annual balances</summary>
      <p>Each row shows the largest absolute difference across years, prioritising any failed check. The AC bus includes distribution losses, exports, charging and curtailment. The NPV check rebuilds cash flows with annual discount rates{hasBAU ? ' and subtracts BAU for the final comparison' : ''}.</p>
      <p>Amounts use the calculation currency ({audit.currency}). Tolerances start at 0.000001 kWh or 0.005 {audit.currency}, plus a small allowance for rounding at scale.</p>
      <Detail name="Project" side={audit.sides.project}/>
      {hasBAU && <Detail name="BAU" side={audit.sides.bau}/>}
    </details>
    {audit.steps?.length > 0 && <>
      <h3>Cost of the next size</h3>
      {entry.budget_variant === 'without' && <p className="notice">This design was selected without a budget limit. Figures below use the original budget for comparison.</p>}
      <div className="audit-steps">{audit.steps.map(row => <NextStep key={row.key} row={row} currency={audit.currency} shared={audit.budget_mode === 'Shared'}/>)}</div>
      <p>Each check changes one new capacity at a time and keeps existing assets. Prices use the project cost model before grants. To compare service and returns, simulate the larger design.</p>
    </>}
  </section>;
}
