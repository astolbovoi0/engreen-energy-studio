'use client';
import {reportingEntry} from './currency-inputs';
import InfoPopover from './InfoPopover';
import InvestmentReturns from './InvestmentReturns';
import EnergyFlowOverview from './EnergyFlowOverview';
import {annualComparisons, budgetSummary, finiteNumber, incrementalNpv, unservedValueContribution, type ComparisonRow} from './financial-comparison';
import './results-dashboard.css';

type D = Record<string, any>;
type Props = {
  entry: D;
  currency: string;
  stale: boolean;
  kpis?: string[];
  onEnergy: () => void;
  onFinance: () => void;
  onBudget: () => void;
  onBau: () => void;
};

const fmt = (value: unknown, digits = 0) => {
  const number = finiteNumber(value);
  return number === null ? '—' : new Intl.NumberFormat('en-GB', {maximumFractionDigits: digits}).format(number);
};
const signed = (value: unknown, digits = 0) => {
  const number = finiteNumber(value);
  return number === null ? '—' : (number > 0 ? '+' : '') + fmt(number, digits);
};

function ComparisonTable({rows, currency, label, withBau = true}: {rows: ComparisonRow[]; currency: string; label: string; withBau?: boolean}) {
  return <div className="tablewrap rd-comparison-table"><table aria-label={label}>
    <thead><tr><th>Indicator</th>{withBau && <th>BAU</th>}<th>Project</th>{withBau && <th>Difference<small>Project − BAU</small></th>}</tr></thead>
    <tbody>{rows.map(row => <tr key={row.key} className={row.emphasis ? 'total' : undefined}>
      <th scope="row">{row.label}<small>{row.unit === 'currency' ? currency : row.unit}</small></th>
      {withBau && <td>{fmt(row.bau, row.unit === '%' ? 2 : 0)}</td>}
      <td>{fmt(row.project, row.unit === '%' ? 2 : 0)}</td>
      {withBau && <td>{signed(row.difference, row.unit === '%' ? 2 : 0)}{row.unit === '%' && row.difference !== null ? ' pp' : ''}</td>}
    </tr>)}</tbody>
  </table></div>;
}

export default function ResultsDashboard({entry, currency, stale, onEnergy, onFinance, onBudget, onBau, kpis}: Props) {
  entry=reportingEntry(entry);currency=entry._reporting_currency||currency;
  const r = entry.result || {}, settings = entry.inputs?.settings || {};
  const npv = incrementalNpv(entry), valuation = unservedValueContribution(entry), comparison = annualComparisons(entry);
  // Explicit choices have a shared KPI panel above the dashboard. Keep the
  // calculations and their audit trail separate from these headline values.
  const legacy = kpis === undefined;
  const compare = legacy || npv !== null;
  const budget = budgetSummary(entry), years = r.financial?.years?.length ?? settings.life;
  const costOfUnserved = finiteNumber(settings.unserved_cost);
  const assets = [
    ['pv', 'Solar PV', 'kWp'], ['battery', 'Battery storage', 'kWh'],
    ['power', 'Battery inverter', 'kW'], ['diesel', 'Diesel generator', 'kW'], ['grid', 'Grid import limit', 'kW'],
  ].map(([key, label, unit]) => ({key, label, unit, total: finiteNumber(r.total_sizes?.[key] ?? r.sizes?.[key]), added: finiteNumber(r.new_sizes?.[key] ?? r.sizes?.[key]), retained: finiteNumber(r.retained_sizes?.[key]) ?? 0})).filter(asset => asset.total !== null && asset.total > 0);
  const financialRows = comparison.financial.filter(row => ['grid_cost', 'diesel_cost', 'om', 'unserved_cost', 'cash'].includes(row.key) || (row.project !== null && row.project !== 0) || (row.bau !== null && row.bau !== 0));
  const energyRows = comparison.energy.filter(row => ['load', 'served_pct', 'unserved'].includes(row.key) || (row.project !== null && row.project !== 0) || (row.bau !== null && row.bau !== 0));
  const priorityUnserved = (r.annual || []).reduce((total: number, year: D) => total + Math.max(0, Number(year.priority_unserved) || 0), 0);
  const onsetShortfall = Math.max(0, Number(r.constraint_violations?.reserve_at_blackout_start_shortfall_kWh) || 0);
  const optimization = settings.study === 'Optimize' || !!entry.search?.method;
  const unavailableIrr = settings.objective === 'Max IRR' && (r.irr_status !== 'OK_UNIQUE' || !entry.manual_override && entry.search?.objective_status === 'NO_FEASIBLE_UNIQUE_IRR');
  const frontier = entry.search?.pareto;
  const selectedPareto = frontier?.selected_id != null && frontier.points?.some((point: D) => String(point.id) === String(frontier.selected_id));
  const frontierMethod = entry.search?.algorithm || settings.search_method || 'Pareto search';
  const reconciliation = npv !== null && (legacy || !stale && kpis.includes('npv')) && (
    <details className="rd-reconciliation"><summary>See how the NPV difference is obtained</summary><dl><div><dt>Project NPV · absolute</dt><dd>{fmt(r.financial?.npv, 2)} {currency}</dd></div><div><dt>BAU NPV · absolute</dt><dd>{fmt(entry.bau?.financial?.npv, 2)} {currency}</dd></div><div className="rd-reconciliation-total"><dt>Project − BAU</dt><dd>{signed(npv, 2)} {currency}</dd></div>{valuation !== null && <div><dt>Difference excluding unserved energy valuation</dt><dd>{signed(npv - valuation, 2)} {currency}</dd></div>}</dl><p>The two absolute values explain the comparison. They are not separate investment benefits.</p></details>
  );
  const economicDetail = <section className="card">
    <div className="rd-card-heading"><h3>Economic operation</h3><button onClick={onFinance}>All years</button></div>
    <ComparisonTable rows={financialRows} currency={currency} withBau={compare} label={compare ? 'First-year BAU and project financial comparison' : 'First-year project financials'}/>
    <p className="rd-small">The net annual economic flow includes unserved energy valuation. Initial investment is recorded separately in year zero.</p>
  </section>;
  return <div className="results-dashboard" aria-label="Results overview">
    <div className="rd-heading"><div><span className="eyebrow">YOUR STUDY AT A GLANCE</span><h2>Results overview</h2><p>{entry.name || 'Selected solution'}{years ? ` · ${years}-year study` : ''} · {currency}</p></div><div className="actions"><button onClick={onEnergy}>Energy details</button><button onClick={onFinance}>Financial details</button></div></div>
    {stale && <p className="warning" role="status">These results belong to the previous inputs. Recalculate to update this comparison.</p>}
    {r.feasible === false && <p className="warning" role="status"><b>Infeasible design: one or more service or battery reserve targets are not met.</b> These sizes are diagnostic, not a valid solution for the enabled constraints.</p>}
    {onsetShortfall > 1e-6 && <p className="warning" role="alert"><b>Blackout reserve unavailable:</b> the battery starts at least one outage up to {fmt(onsetShortfall, 3)} kWh below the required reserve. This violates the technical reserve check even if installed battery power and capacity are sufficient. Review diesel charging and running battery priority.</p>}
    {priorityUnserved > 1e-6 && <p className="warning" role="alert"><b>Critical load not fully served:</b> {fmt(priorityUnserved, 3)} kWh of priority demand is unserved across the economic life. {settings.limit_priority_unserved ? 'The configured critical ENS limit must also be satisfied.' : 'The optional explicit critical ENS limit is currently switched off.'} Check the startup dispatch and the SOC at each outage onset.</p>}
    {unavailableIrr && <p className="warning" role="status"><b>No feasible solution with a unique investment IRR was found.</b> This is a diagnostic design. Review the investment flows and service or reserve constraints before using it as a decision.</p>}
    <div className="rd-top-grid">
      {legacy && <section className="card rd-benefit">
        <div className="heading-with-info"><h3>NPV versus BAU</h3><InfoPopover title="NPV versus BAU: formula and terms">
          <p>The BAU (business as usual) is simulated first: it represents continuing without the proposed investment. The project is then simulated with the same demand, reporting horizon and blackout calendar.</p>
          <p className="rd-formula">NPV versus BAU = NPV(project) − NPV(BAU)</p>
          <p className="rd-formula">= −(I₀,project − I₀,BAU) + Σₜ [(CFₜ,project − CFₜ,BAU) × DFₜ]</p>
          <p><b>I₀</b> is gross initial investment less initial grants and community contributions. <b>CFₜ</b> is annual revenue less grid purchases, diesel fuel, operation and maintenance, monetized unserved energy and replacements, plus residual value. <b>DFₜ</b> is the cumulative discount factor: the product of 1 ÷ (1 + rⱼ) for years 1 through t, with each discount rate rⱼ expressed as a decimal.</p>
          <p>A positive result means the proposed project improves the modelled economic outcome relative to BAU. The investment budget is a spending limit; it is not an extra cost in this formula.</p>
          <p>Monetized unserved energy is included in this model's NPV. It is an assigned economic value and is not necessarily a cash payment.</p>
        </InfoPopover></div>
        {npv === null ? <div className="rd-missing-bau"><strong>Set the BAU to calculate the benefit</strong><p>An absolute project value does not establish the advantage over continuing with the existing system.</p><button className="primary" onClick={onBau}>Configure BAU</button></div> : <>
          <div className={'rd-main-value ' + (npv > 0 ? 'rd-positive' : npv < 0 ? 'rd-negative' : '')}>{signed(npv)}<span>{currency}</span></div>
          <p className="rd-benefit-caption">{npv > 0 ? 'Economic improvement compared with continuing under BAU.' : npv < 0 ? 'Economic reduction compared with continuing under BAU.' : 'The model gives the same discounted economic value as BAU.'}</p>
          <div className="rd-valuation"><b>Includes the value assigned to unserved energy</b><span>{valuation === null ? 'Open the financial details to inspect this assumption.' : `${signed(valuation)} ${currency} of the NPV difference comes from the change in monetized unserved energy.`}{costOfUnserved === null ? '' : ` Base value: ${fmt(costOfUnserved, 4)} ${currency}/kWh, with the configured annual factors.`}</span></div>
          {reconciliation}
          <button onClick={onFinance}>Explore the financial comparison</button>
        </>}
      </section>}
      <section className="card rd-budget">
        <div className="rd-card-heading"><h3>Investment budget</h3><button onClick={onBudget}>{budget.mode === 'None' ? 'Set budget' : 'Edit budget'}</button></div>
        {budget.mode === 'None' ? <><strong className="rd-no-budget">No investment limit set</strong><p>This result was calculated without a spending limit. Set a budget to constrain optimization or check a fixed design.</p></> : <>
          {budget.referenceOnly && <p className="rd-budget-reference"><b>Solution calculated without the budget limit.</b> The values below compare it with the original budget.</p>}
          <dl>
            <div><dt>Gross CAPEX</dt><dd>{fmt(budget.grossInvestment,2)} {currency}</dd></div>
            <div><dt>Outside the budget</dt><dd>{fmt(budget.outsideInvestment,2)} {currency}</dd></div>
            {budget.limits.length>1 && <div><dt>Counted across both limits</dt><dd>{fmt(budget.countedInvestment,2)} {currency}</dd></div>}
          </dl>
          <div className="rd-budget-limits">{budget.limits.map(limit => <div key={limit.label} className="rd-budget-limit">
            {budget.mode === 'Separate' && <h4>{limit.label}</h4>}
            <dl>
              <div><dt>Counted against budget</dt><dd>{fmt(limit.investment,2)} {currency}</dd></div>
              <div><dt>Budget limit</dt><dd>{fmt(limit.limit,2)} {currency}</dd></div>
              <div className={limit.within === false ? 'rd-over-budget' : 'rd-budget-balance'}>
                <dt>{limit.within === false ? 'Over budget' : 'Remaining budget'}</dt>
                <dd>{fmt(limit.remaining === null ? null : Math.abs(limit.remaining),2)} {currency}</dd>
              </div>
            </dl>
            {limit.within === null && <p>The limit or investment amount is unavailable.</p>}
          </div>)}</div>
          <p className="rd-small">{budget.mode === 'Separate' && 'Only selected PV and BESS + PCS costs count against their respective limits. '}Costs outside the budget still enter the financial results. Grants and contributions do not reduce the amount checked.</p>
        </>}
        {assets.filter(asset=>asset.key==='pv'&&asset.retained>0&&asset.added!==null&&asset.total!==null).map(asset=><p key={asset.key} className="rd-small"><b>PV installed: {fmt(asset.retained,2)} kWp retained from BAU + {fmt(asset.added,2)} kWp new = {fmt(asset.total,2)} kWp total.</b> {budget.mode === 'Separate' ? 'Only the new capacity is priced against the PV investment limit.' : 'Only new capacity incurs an initial PV purchase cost.'}</p>)}
      </section>
    </div>
    {!legacy && reconciliation}
    {legacy && <><div className="rd-funding-grid" aria-label="Investment and funding">
      <button className="rd-stat" onClick={onFinance}><span>Gross project investment</span><strong>{fmt(r.boq?.gross)} <small>{currency}</small></strong><span>Initial CAPEX before funding</span></button>
      <button className="rd-stat" onClick={onFinance}><span>Initial grants</span><strong>{fmt(r.boq?.grants)} <small>{currency}</small></strong><span>{Number(settings.community_contribution) > 0 ? `Plus ${fmt(settings.community_contribution)} ${currency} community contribution` : 'Funding deducted from initial CAPEX'}</span></button>
      <button className="rd-stat rd-stat-net" onClick={onFinance}><span>Net initial investment</span><strong>{fmt(r.boq?.equity)} <small>{currency}</small></strong><span>CAPEX less grants and contributions</span></button>
    </div>
    <InvestmentReturns entry={entry}/></>}
    <EnergyFlowOverview entry={entry} onEnergy={onEnergy} stale={stale}/>
    <div className="rd-annual-heading">
      <h3>{comparison.year === null ? 'Annual comparison' : `Year ${comparison.year} · ${compare ? 'BAU and project' : 'Project'}`}</h3>
      {compare && <p>Differences are project minus BAU. Percentage differences are percentage points.</p>}
    </div>
    {legacy && npv === null && <p className="notice">Only project figures are available. Configure and simulate the BAU to fill in the reference and difference columns.</p>}
    <div className="rd-comparison-grid">
      {legacy && economicDetail}
      <section className="card"><div className="rd-card-heading"><h3>Energy and service</h3><button onClick={onEnergy}>Dispatch and energy</button></div><ComparisonTable rows={energyRows} currency={currency} withBau={compare} label={compare ? 'First-year BAU and project energy comparison' : 'First-year project energy'}/><p className="rd-small">Energy quantities cover the displayed economic year.</p></section>
    </div>
    {!legacy && !stale && kpis.length>0 && <details className="rd-operation">
      <summary>Inspect operating costs and cash flows{comparison.year == null ? '' : ' · Year '+comparison.year}</summary>
      {economicDetail}
    </details>}
    {!!assets.length && <section className="card rd-system"><div className="rd-card-heading"><h3>Installed system</h3><button onClick={onEnergy}>Inspect operation</button></div><div className="rd-assets">{assets.map(asset => <div key={asset.key}><span>{asset.label}</span><strong>{fmt(asset.total, 2)} <small>{asset.unit}</small></strong><span>{fmt(asset.retained, 2)} retained + {fmt(asset.added, 2)} new</span></div>)}</div><p className="rd-small">Dispatch uses total installed capacity. New equipment investment uses only the new capacity.</p></section>}
    {optimization && (frontier ? <p className="rd-search-note"><b>{selectedPareto ? 'Selected Pareto design' : entry.manual_override ? 'Manually adjusted design outside the saved frontier' : 'Representative Pareto design'}</b>. Original search: {frontierMethod}{finiteNumber(frontier.evaluations) !== null ? ` · ${fmt(frontier.evaluations)} evaluated designs` : ''}{finiteNumber(frontier.new_evaluations) !== null ? ` · ${fmt(frontier.new_evaluations)} new simulations` : ''}{finiteNumber(frontier.reused_evaluations) !== null ? ` · ${fmt(frontier.reused_evaluations)} reused evaluations` : ''}. {frontier.exact ? 'All allowed grid combinations were checked in that search.' : 'The saved frontier covers evaluated designs; unevaluated designs may improve it.'} {entry.manual_override ? 'The current detailed results were recalculated at fixed sizes; the saved Pareto search was not rerun.' : 'The detailed results show one starting point; open the frontier to compare alternative trade-offs.'}</p> : <p className="rd-search-note"><b>{unavailableIrr ? 'Diagnostic design · no eligible IRR optimum' : entry.manual_override ? 'Manually adjusted solution' : entry.search?.complete ? 'Complete search on the selected size grid' : 'Best solution found'}</b>{entry.search?.method ? ` · ${entry.search.method}` : ''}{finiteNumber(entry.search?.evaluations) !== null ? ` · ${fmt(entry.search.evaluations)} evaluated designs` : ''}. {entry.search?.stop_reason || (!entry.search?.complete && !entry.manual_override ? 'This does not guarantee a global optimum.' : '')}</p>)}
  </div>;
}
