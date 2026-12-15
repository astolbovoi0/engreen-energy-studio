import {reportingEntry} from './currency-inputs';
import {incrementalNpv, finiteNumber} from './financial-comparison';
import InvestmentReturns from './InvestmentReturns';

type D = Record<string, any>;
const number = (value: number | null, digits = 2) => value === null ? '—' : new Intl.NumberFormat('en-GB', {maximumFractionDigits: digits}).format(value);
const difference = (project: unknown, bau: unknown) => {
  const p = finiteNumber(project), b = finiteNumber(bau);
  return p === null || b === null ? null : p - b;
};

export default function CashFlowComparison({entry, currency, onBau, kpis}: {entry: D; currency: string; kpis?: string[]; onBau: () => void}) {
  entry=reportingEntry(entry);currency=entry._reporting_currency||currency;
  if (incrementalNpv(entry) === null) return kpis !== undefined ? null : <section className="card"><h2>Cash flows versus BAU</h2><p>A simulated BAU is needed to evaluate the investment benefit. The project costs below are still available.</p><button onClick={onBau}>Configure BAU</button></section>;
  const project = entry.result, bau = entry.bau;
  const estimates = new Set<number>((project.annual ?? []).filter((row:D) => row.estimated).map((row:D) => Number(row.year)));
  const projectInitial = finiteNumber(project.boq?.equity), bauInitial = finiteNumber(bau.boq?.equity);
  const initial = projectInitial === null || bauInitial === null ? null : bauInitial - projectInitial;
  let cumulative: number | null = initial;
  const rows: {year: number; bau: number | null; project: number | null; difference: number | null; factor: number | null; discounted: number | null; cumulative: number | null}[] = [{year: 0, bau: bauInitial === null ? null : -bauInitial, project: projectInitial === null ? null : -projectInitial, difference: initial, factor: 1, discounted: initial, cumulative}];
  for (const year of project.financial.years) {
    const baseline = bau.financial.years.find((item: D) => String(item.year) === String(year.year));
    const discounted = difference(year.discounted_cash, baseline?.discounted_cash);
    cumulative = cumulative === null || discounted === null ? null : cumulative + discounted;
    rows.push({year: year.year, bau: finiteNumber(baseline?.cash), project: finiteNumber(year.cash), difference: difference(year.cash, baseline?.cash), factor: finiteNumber(year.factor), discounted, cumulative});
  }
  return <>{kpis === undefined && <InvestmentReturns entry={entry}/>}<section className="card"><h2>Cash flows versus BAU</h2><p>All amounts in {currency}. Year 0 includes net initial investment. Each following row compares the same economic year. The final cumulative difference reconciles with NPV versus BAU.</p>
    {estimates.size>0 && <p>In years marked “Estimated energy”, both the project and BAU use interpolated energy totals with that year’s financial assumptions.</p>}
    <div className="tablewrap"><table><thead><tr><th>Economic year</th><th>BAU flow</th><th>Project flow</th><th>Difference<br/>Project − BAU</th><th>Discount factor</th><th>Discounted difference</th><th>Cumulative NPV<br/>versus BAU</th></tr></thead><tbody>{rows.map((row, index) => <tr key={row.year} className={index === rows.length - 1 ? 'total' : ''}><th>{row.year === 0 ? '0 · Initial investment' : row.year}{estimates.has(row.year) && <small> · Estimated energy</small>}</th><td>{number(row.bau)}</td><td>{number(row.project)}</td><td>{number(row.difference)}</td><td>{number(row.factor, 5)}</td><td>{number(row.discounted)}</td><td>{number(row.cumulative)}</td></tr>)}</tbody></table></div><p className="rd-small">These modeled economic flows include the configured value of unserved energy. That value is an economic assumption and is not necessarily a cash payment. {(kpis === undefined || kpis.includes('npv')) && 'The results overview identifies its contribution to the incremental NPV.'}</p></section></>;
}
