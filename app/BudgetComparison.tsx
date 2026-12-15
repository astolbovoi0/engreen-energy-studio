'use client';
import {reportingResult} from './currency-inputs';
import InfoPopover, {HelpNote} from './InfoPopover';
import {BudgetPolicyHelp} from './help-content';
import {pairedRuns, checks} from './sizing-search';
import {budgetSummary, finiteNumber, incrementalNpv} from './financial-comparison';

type D = Record<string, any>;
const fmt = (value: unknown, digits = 2) => {
  const number = finiteNumber(value);
  return number === null ? 'Not available' : new Intl.NumberFormat('en-GB', {maximumFractionDigits: digits}).format(number);
};

export default function BudgetComparison({result, stale, onInspect, onBau}: {
  result?: D;
  stale: boolean;
  onInspect: (index: number) => void;
  onBau?: () => void;
}) {
  result=reportingResult(result);
  const pairs = pairedRuns(result);
  if (!pairs.length) return null;
  const currency = result!.project.settings.base_currency;
  return <>{pairs.map(({source, within, without}) => {
    const a = within.result, b = without.result, caseInfo = within.budget_reference || within.case;
    const budgetA = budgetSummary(within);
    const budgetB = budgetSummary({...without,budget_reference:caseInfo});
    const hasPareto = !!(within.search?.pareto || without.search?.pareto);
    const aNpv = incrementalNpv(within), bNpv = incrementalNpv(without);
    const npvChange = aNpv === null || bNpv === null ? null : bNpv - aNpv;
    const sum = (r: D, key: string) => r.annual.reduce((value: number, year: D) => value + Number(year[key] || 0), 0);
    const capacityRows: any[] = ['pv', 'battery', 'power', 'diesel', 'grid'].flatMap(key => {
      const name = ({pv: 'PV', battery: 'BESS', power: 'PCS', diesel: 'Diesel', grid: 'Grid limit'} as D)[key];
      const unit = key === 'pv' ? 'kWp' : key === 'battery' ? 'kWh' : 'kW';
      const aTotal = a.total_sizes?.[key] ?? a.sizes[key], bTotal = b.total_sizes?.[key] ?? b.sizes[key];
      if (!(aTotal > 0 || bTotal > 0)) return [];
      return [[`${name} total · ${unit}`, aTotal, bTotal], [`${name} new · ${unit}`, a.new_sizes?.[key] ?? a.sizes[key], b.new_sizes?.[key] ?? b.sizes[key]], [`${name} reference retained · ${unit}`, a.retained_sizes?.[key] ?? 0, b.retained_sizes?.[key] ?? 0]];
    });
    const rows: any[] = [
      ...capacityRows,
      ['Gross investment · ' + currency, a.boq.gross, b.boq.gross],
      ['Outside the budget · ' + currency, budgetA.outsideInvestment, budgetB.outsideInvestment],
      ['Counted against budget · ' + currency, budgetA.countedInvestment, budgetB.countedInvestment],
      ...budgetA.limits.flatMap(limit => {
        const other = budgetB.limits.find(x => x.label === limit.label);
        const separate = budgetA.mode === 'Separate';
        return [
          ...(separate ? [[limit.label + ' counted · ' + currency, limit.investment, other?.investment]] : []),
          [(separate ? limit.label + ' balance' : 'Budget balance') + ' · ' + currency, limit.remaining, other?.remaining],
        ];
      }),
      ['Grants · ' + currency, a.boq.grants, b.boq.grants],
      ['Net initial investment · ' + currency, a.boq.equity, b.boq.equity],
      ['NPV versus BAU · ' + currency, aNpv, bNpv],
      ['LCOE · PV + BESS · ' + currency + '/kWh', a.financial.lcoe_basis==='PV+BESS'?a.financial.lcoe_gross:null, b.financial.lcoe_basis==='PV+BESS'?b.financial.lcoe_gross:null, 4],
      ['Load served · %', a.served_pct, b.served_pct],
      ['Unserved energy · kWh, horizon', a.unserved, b.unserved],
      ['Grid purchases · kWh, horizon', sum(a, 'grid'), sum(b, 'grid')],
      ['Diesel generation · kWh, horizon', sum(a, 'diesel'), sum(b, 'diesel')],
    ];
    return <section className="card" key={source}>
      <h2>Budget comparison · {source}</h2>
      <p>{budgetA.limits.map(limit => <b key={limit.label}>{limit.label} limit · {fmt(limit.limit)} {currency}. </b>)}Both columns show the selected costs before funding against the original limits. A negative balance shows how much the design exceeds a limit. Costs outside the budget remain in gross CAPEX.</p>
      <div className="help-note"><span>Budget policy: <b>{within.search?.budget_policy || within.inputs.settings.budget_policy}</b></span><InfoPopover title="How budget policies change the objective"><BudgetPolicyHelp/></InfoPopover></div>
      <HelpNote title="Comparing the two solutions" label="What changes between the two searches">Both searches use the same objective, time series, blackout calendar, grants, technical limits and size steps. The second solution removes the spending limit. Both solutions are evaluated against the original budget for comparison. The displayed differences are without-budget minus within-budget. NPV is always project minus simulated BAU, including the assigned economic value of unserved energy. A solution that fails a service or reserve requirement remains explicitly flagged.</HelpNote>
      {hasPareto && <p className="notice"><b>This is a comparison between the displayed points.</b> Open each Pareto frontier to compare all trade-offs with and without the budget. These designs are not unique optima; choosing another point can change the differences below.</p>}
      {npvChange === null && <div className="notice"><p>NPV versus BAU is not available without a simulated BAU reference for each solution. The NPV change between the two solutions is unavailable until both comparisons exist.</p>{onBau && <button onClick={onBau}>Configure BAU</button>}</div>}
      {stale && <p className="warning">These results belong to previous inputs. Recalculate before using this comparison.</p>}
      <div className="tablewrap"><table>
        <thead><tr><th>Indicator</th><th>{a.within_budget ? 'Within budget' : 'No solution within budget'}</th><th>Without budget limit</th></tr></thead>
        <tbody>
          {rows.map(([label, x, y, digits]) => <tr key={label}><th>{label}</th><td>{fmt(x, digits ?? 2)}</td><td>{fmt(y, digits ?? 2)}</td></tr>)}
          <tr><th>Service, reserve and budget checks</th><td>{checks(within)}</td><td>{checks(without)}</td></tr>
          <tr><th>Meets the original budget?</th><td>{a.within_reference_budget ? 'Yes' : 'No'}</td><td>{b.within_reference_budget ? 'Yes' : 'No'}</td></tr>
          <tr><th>Search</th>{[within, without].map(entry => <td key={entry.name}>{entry.search?.pareto ? 'Displayed point · saved Pareto search' : entry.manual_override ? 'Manual selected sizes' : entry.search?.complete ? 'Complete on the chosen grid' : 'Best sampled · ' + (entry.search?.method || 'search')}</td>)}</tr>
          <tr><th>Inspect this solution</th>{[within, without].map(entry => <td key={entry.name}><button onClick={() => onInspect(result!.results.findIndex((r: D) => r.name === entry.name))}>{entry.search?.pareto ? 'Open Pareto frontier' : 'Open solution'}</button></td>)}</tr>
        </tbody>
      </table></div>
      <p><b>Difference without the budget limit:</b> gross investment {fmt(b.boq.gross - a.boq.gross)} {currency}; net investment {fmt(b.boq.equity - a.boq.equity)} {currency}; NPV versus BAU {fmt(npvChange)}{npvChange === null ? '' : ` ${currency}`}; unserved energy {fmt(b.unserved - a.unserved)} kWh over the horizon.</p>
      {(!a.feasible || !b.feasible) && <p className="warning">One or both solutions fail a service or reserve target. A larger NPV or full budget use does not make an infeasible design acceptable.</p>}
    </section>;
  })}</>;
}
