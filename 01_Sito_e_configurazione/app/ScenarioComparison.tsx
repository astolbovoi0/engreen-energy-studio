'use client';
import {reportingResult} from './currency-inputs';
import {checks} from './sizing-search';
import {finiteNumber, incrementalNpv} from './financial-comparison';

type D = Record<string, any>;
const fmt = (value: unknown, digits = 1) => {
  const number = finiteNumber(value);
  return number === null ? 'Not available' : new Intl.NumberFormat('en-GB', {maximumFractionDigits: digits}).format(number);
};

export default function ScenarioComparison({result, stale, busy, onInspect, onAdopt, onBau}: {
  result?: D;
  stale: boolean;
  busy: boolean;
  onInspect: (index: number) => void;
  onAdopt: (name: string) => void;
  onBau?: () => void;
}) {
  result=reportingResult(result);
  if (!result?.results?.length) return <section className="card"><h2>Compare your scenarios</h2><p>Choose a reference project, add the changes you want to investigate, then calculate. The reference and every scenario will appear together here.</p></section>;
  const base = result.results[0], currency = result.project.settings.base_currency;
  const baseNpv = incrementalNpv(base);
  const missingBau = result.results.some((entry: D) => incrementalNpv(entry) === null);
  const hasPareto = result.results.some((entry: D) => !!entry.search?.pareto);
  return <section className="card scenario-comparison">
    <h2>Scenario comparison</h2>
    <p>Changes are relative to <b>{base.name}</b>. Each scenario uses the same reporting horizon. Its NPV is the project value minus its simulated BAU value; the NPV change compares that benefit with the reference scenario.</p>
    <p>NPV includes the assigned economic value of unserved energy. Open a solution for its BAU reconciliation, energy results and investment estimate.</p>
    {hasPareto && <p className="notice"><b>This is a comparison between the displayed points.</b> Open each Pareto frontier to compare all trade-offs. These designs are not unique optima; choosing another point can change the comparison.</p>}
    {missingBau && <div className="notice"><p>NPV versus BAU is not available for a case without a simulated BAU reference. Its NPV change is also unavailable when either case lacks that comparison.</p>{onBau && <button onClick={onBau}>Configure BAU</button>}</div>}
    {stale && <p className="warning">These are results from the previous inputs. Recalculate to compare your latest changes.</p>}
    <div className="tablewrap"><table>
      <thead><tr><th>Scenario</th><th>Gross investment<small>{currency}</small></th><th>NPV versus BAU<small>{currency} · horizon</small></th><th>NPV change vs reference<small>{currency}</small></th><th>Load served<small>%</small></th><th>Unserved energy<small>kWh · horizon</small></th><th>Checks</th><th>Actions</th></tr></thead>
      <tbody>{result.results.map((entry: D, index: number) => {
        const r = entry.result, npv = incrementalNpv(entry);
        const delta = npv === null || baseNpv === null ? null : npv - baseNpv;
        return <tr key={entry.name}>
          <th>{entry.name}{index === 0 && <small>Reference</small>}</th>
          <td>{fmt(r.boq.gross, 0)}</td><td>{fmt(npv, 0)}</td><td>{fmt(delta, 0)}</td><td>{fmt(r.served_pct, 2)}</td><td>{fmt(r.unserved)}</td>
          <td>{checks(entry)}</td>
          <td><div className="actions"><button onClick={() => onInspect(index)}>{entry.search?.pareto ? 'Open Pareto frontier' : 'Inspect'}</button><button disabled={stale || busy} onClick={() => onAdopt(entry.name)}>Use as new base</button></div></td>
        </tr>;
      })}</tbody>
    </table></div>
  </section>;
}
