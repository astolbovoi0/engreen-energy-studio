'use client';
import {reportingEntry} from './currency-inputs';
import {useId, useState} from 'react';
import InfoPopover from './InfoPopover';
import {finiteNumber, incrementalNpv, investmentReturns} from './financial-comparison';
import './pareto-results.css';

type D = Record<string, any>;
export type ParetoPoint = {
  id: string;
  sizes: Record<string, number>;
  total_sizes?: Record<string, number>;
  new_sizes?: Record<string, number>;
  metrics: Record<string, number | null>;
  values: Record<string, number | null>;
  feasible: boolean;
  violation?: number;
  gross_capex: number;
  net_capex: number;
};
type Objective = {name?: string; key: string; label: string; direction: string; unit: string};
const sizeKeys = ['pv', 'battery', 'power', 'diesel', 'grid'];
const fmt = (value: unknown, digits = 2) => {
  const number = finiteNumber(value);
  return number === null ? 'Not available' : new Intl.NumberFormat('en-GB', {maximumFractionDigits: digits}).format(number);
};
const digits = (key: string) => key === 'lcoe_net' ? 4 : key === 'irr_vs_bau_pct' ? 2 : key === 'served_pct' ? 3 : key === 'npv_vs_bau' ? 0 : 1;
const pointValue = (point: ParetoPoint, key: string) => finiteNumber(point.values?.[key] ?? point.metrics?.[key]);
const sameSizes = (a?: D, b?: D) => !!a && !!b && sizeKeys.every(key => finiteNumber(a[key]) !== null && finiteNumber(a[key]) === finiteNumber(b[key]));
const direction = (objective: Objective) => objective.direction === 'max' ? 'higher is better' : 'lower is better';
const unitFor = (objective: Objective, currency: string) => (objective.unit || '').replace('currency', currency);

function currentMetrics(entry: D): Record<string, number | null> {
  const r = entry.result || {}, years = r.financial?.years;
  const emissions = Array.isArray(years) && years.length && years.every((year: D) => finiteNumber(year.emissions) !== null) ? years.reduce((sum: number, year: D) => sum + Number(year.emissions), 0) : null;
  return {irr_vs_bau_pct: investmentReturns(entry).economic.value, npv_vs_bau: incrementalNpv(entry), lcoe_net: finiteNumber(r.financial?.lcoe_net), served_pct: finiteNumber(r.served_pct), emissions_kg: emissions, unserved_kwh: finiteNumber(r.unserved)};
}

/** One click previews search estimates; double-click triggers the complete
 * physical rerun and opens its Energy + financial results via onOpen.
 * Never mutate the selected project from a single click.
 */
export default function ParetoResults({entry, currency, busy, stale, onSelect, onOpen}: {
  entry: D;
  currency: string;
  busy: boolean;
  stale: boolean;
  onSelect: (point: ParetoPoint) => void;
  onOpen?: (point: ParetoPoint) => void;
}) {
  const original=entry._source_entry||entry;entry=reportingEntry(entry);currency=entry._reporting_currency||currency;
  const id = useId();
  const [axes, setAxes] = useState<[string, string]>(['', '']);
  const [preview, setPreview] = useState<{run: string; id: string} | null>(null);
  const [page, setPage] = useState(0);
  const pareto = entry.search?.pareto;
  if (!pareto) return null;
  const objectives: Objective[] = Array.isArray(pareto.objectives) ? pareto.objectives : [];
  const points: ParetoPoint[] = Array.isArray(pareto.points) ? pareto.points : [];
  const feasible = points.filter(point => point.feasible === true);
  const runKey = `${entry.name}|${pareto.representative_id}|${JSON.stringify(entry.result?.sizes)}`;
  const current = points.find(point => sameSizes(point.sizes, entry.result?.sizes));
  const outsideFrontier = pareto.selected_id === null && !current;
  const defaultPoint = outsideFrontier ? undefined : points.find(point => String(point.id) === String(pareto.selected_id ?? pareto.representative_id)) || feasible[0] || points[0];
  const chosen = points.find(point => preview?.run === runKey && String(point.id) === preview.id) || current || defaultPoint;
  const x = objectives.find(objective => objective.key === axes[0]) || objectives[0];
  const y = objectives.find(objective => objective.key === axes[1] && objective.key !== x?.key) || objectives.find(objective => objective.key !== x?.key);
  const currentValues:Record<string,number|null> = pareto.sizing_year ? Object.fromEntries(objectives.map(o=>[o.key,current?pointValue(current,o.key):null])) : currentMetrics(entry);
  const years = pareto.horizon_years ?? entry.inputs?.settings?.life;
  const currentPage = Math.min(page, Math.max(0, Math.ceil(points.length / 20) - 1));
  function inspect(point: ParetoPoint) { setPreview({run: runKey, id: String(point.id)}); }
  function sourcePoint(point: ParetoPoint):ParetoPoint {
    return original.search?.pareto?.points?.find((item:ParetoPoint)=>String(item.id)===String(point.id))||point;
  }
  function openFull(point:ParetoPoint) {
    if (!busy && !stale && point.feasible && onOpen) onOpen(sourcePoint(point));
  }
  const kpis = [
    {key:'npv_vs_bau',label:'NPV vs BAU',unit:currency,digits:0},
    {key:'irr_vs_bau_pct',label:'IRR vs BAU',unit:'%',digits:2},
    {key:'lcoe_net',label:'PV + BESS LCOE',unit:currency+'/kWh',digits:4},
    {key:'served_pct',label:'Demand served',unit:'%',digits:2},
    {key:'unserved_kwh',label:'Total unserved energy'+(pareto.sizing_year?' · sizing year':''),unit:'kWh',digits:2},
    {key:'priority_unserved_kwh',label:'Critical unserved energy'+(pareto.sizing_year?' · sizing year':''),unit:'kWh',digits:2}
  ];
  const plottable = x && y ? feasible.filter(point => pointValue(point, x.key) !== null && pointValue(point, y.key) !== null) : [];
  const stride = Math.max(1, Math.ceil(plottable.length / 1500));
  const plotted = plottable.filter((point, index) => index % stride === 0 || point === chosen || point === current);
  function domain(objective: Objective | undefined): [number, number] {
    if (!objective || !plottable.length) return [0, 1];
    let low = Infinity, high = -Infinity;
    for (const point of plottable) { const value = pointValue(point, objective.key)!; low = Math.min(low, value); high = Math.max(high, value); }
    const pad = (high - low || Math.max(Math.abs(high), 1)) * .08;
    if (objective.key === 'served_pct') {
      const lower = Math.max(0, low - pad), upper = Math.min(100, high + pad);
      return lower < upper ? [lower, upper] : [0, 100];
    }
    return [low - pad, high + pad];
  }
  const [xmin, xmax] = domain(x), [ymin, ymax] = domain(y);
  const sx = (value: number) => 105 + (value - xmin) / (xmax - xmin) * 605;
  const sy = (value: number) => 335 - (value - ymin) / (ymax - ymin) * 295;
  const sameAsCurrent = !!chosen && sameSizes(chosen.sizes, entry.result?.sizes);
  return <section className="card pareto-results">
    <div className="pr-heading"><div><span className="eyebrow">MULTI-OBJECTIVE RESULTS</span><h2>Compare design trade-offs</h2><p>{entry.name} · {years ? `${years}-year horizon` : 'Full study horizon'} · {currency}</p></div><span className={'pr-status ' + (pareto.exact && feasible.length ? 'pr-status-exact' : '')}>{pareto.exact ? feasible.length ? 'Complete frontier on the chosen grid' : 'Complete search on the chosen grid' : feasible.length ? 'Approximate frontier from evaluated designs' : 'Sampled search on the chosen grid'}</span></div>
    {pareto.sizing_year&&<p className="pr-status-note">This frontier compares year {pareto.sizing_year} designs. Each score uses that year's operating conditions repeated over the study life. Apply a point to see its full project simulation.</p>}
    <p>These alternatives balance the selected objectives. There is no single best design for every goal. <b>Click a point</b> to see its main results below. <b>Double-click</b> to recalculate the chosen configuration and open its full energy results, dispatch and financial navigation. On a touch device, use the <b>Open full results</b> button after a single tap.</p>
    {objectives.some(objective => objective.key === 'irr_vs_bau_pct') && <p className="pr-status-note">IRR uses incremental economic flows versus BAU, including the configured value of unserved energy. Only unique investment IRRs are eligible. The detailed results show the financial IRR excluding that valuation separately.</p>}
    {stale && <p className="warning" role="status">Inputs have changed since this frontier was calculated. Recalculate before applying a point.</p>}
    {outsideFrontier && <p className="notice">The currently displayed capacities are outside the saved frontier. Preview a frontier point to compare it with your current design; no frontier point is selected automatically.</p>}
    {!feasible.length && <div className="warning" role="status"><b>No feasible Pareto designs found.</b><p>{pareto.status || 'Review service and reserve requirements, budget, component ranges or search effort.'}</p>{points.length > 0 && <p>The rows below are diagnostic candidates; they do not form a feasible frontier.</p>}</div>}
    {feasible.length > 0 && <p className="pr-status-note">{fmt(feasible.length, 0)} feasible non-dominated {feasible.length === 1 ? 'design' : 'designs'}. {pareto.exact ? 'Every allowed design on the selected discrete grid was checked.' : 'Unexplored designs may improve this frontier.'} {pareto.status}</p>}
    {x && y && plottable.length > 0 && <div className="pr-chart-panel">
      <div className="pr-axes"><label>Horizontal axis<select value={x.key} onChange={event => setAxes([event.target.value, event.target.value === y.key ? x.key : y.key])}>{objectives.map(objective => <option key={objective.key} value={objective.key}>{objective.label}</option>)}</select></label><label>Vertical axis<select value={y.key} onChange={event => setAxes([event.target.value === x.key ? y.key : x.key, event.target.value])}>{objectives.map(objective => <option key={objective.key} value={objective.key}>{objective.label}</option>)}</select></label><InfoPopover title="Reading the Pareto frontier"><p>Each point is a design scored in the sizing search. The axes show its search-stage objective values; the direction beside each axis explains what improves that goal. One click previews it without changing the displayed solution; double-click recalculates the entire configuration and opens full results. You can also use Shift+Enter on a focused point.</p><p>When three goals are selected, this is a two-dimensional projection. A point that appears worse on both visible axes can still improve the third goal. The table keeps all selected metrics visible.</p><p>Complete search is exact only on the chosen capacity grid and configured constraints. A sampled frontier can be improved by an unevaluated design.</p></InfoPopover></div>
      <div className="pr-chart-scroll"><svg viewBox="0 0 760 425" className="pr-chart" role="group" aria-labelledby={id + '-title ' + id + '-desc'}>
        <title id={id + '-title'}>{`${x.label} and ${y.label}`}</title><desc id={id + '-desc'}>Click once to preview design metrics. Double-click to recalculate and open all results. Keyboard: Enter previews, Shift+Enter opens. The table below provides equivalent buttons. {x.label}: {direction(x)}. {y.label}: {direction(y)}.</desc>
        {[0, 1, 2, 3, 4].map(tick => { const vx = xmin + (xmax - xmin) * tick / 4, vy = ymin + (ymax - ymin) * tick / 4; return <g key={tick}><line x1={sx(vx)} y1="40" x2={sx(vx)} y2="335" className="pr-grid"/><line x1="105" y1={sy(vy)} x2="710" y2={sy(vy)} className="pr-grid"/><text x={sx(vx)} y="359" textAnchor="middle">{fmt(vx, digits(x.key))}</text><text x="94" y={sy(vy) + 4} textAnchor="end">{fmt(vy, digits(y.key))}</text></g>; })}
        <line x1="105" y1="335" x2="710" y2="335" className="pr-axis"/><line x1="105" y1="40" x2="105" y2="335" className="pr-axis"/>
        <text x="408" y="391" textAnchor="middle" className="pr-axis-label">{x.label} · {unitFor(x, currency)}</text><text x="408" y="414" textAnchor="middle">{direction(x)}</text>
        <text x="18" y="188" textAnchor="middle" transform="rotate(-90 18 188)" className="pr-axis-label">{y.label} · {unitFor(y, currency)}</text><text x="105" y="23">Vertical axis: {direction(y)}</text>
        {plotted.map(point => <g key={point.id} role="button" tabIndex={busy ? -1 : 0} aria-pressed={point === chosen} aria-label={`Preview design ${point.id}: ${objectives.map(objective => `${objective.label} ${fmt(pointValue(point, objective.key), digits(objective.key))} ${unitFor(objective, currency)}`).join('; ')}`} onClick={() => !busy && inspect(point)} onDoubleClick={() => openFull(point)} onKeyDown={event => { if (busy) return; if (event.key === 'Enter' && event.shiftKey) { event.preventDefault(); openFull(point); } else if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); inspect(point); } }} className={'pr-point ' + (point === chosen ? 'pr-point-preview ' : '') + (point === current ? 'pr-point-current' : '')} transform={`translate(${sx(pointValue(point, x.key)!)},${sy(pointValue(point, y.key)!)})`}><title>{`Design ${point.id}: ${x.label} ${fmt(pointValue(point, x.key), digits(x.key))}; ${y.label} ${fmt(pointValue(point, y.key), digits(y.key))}`}</title><circle r="15" className="pr-point-target"/><circle r={point === chosen ? 8 : 5.5} className="pr-point-mark"/></g>)}
      </svg></div>
      <p className="pr-legend"><span><i className="pr-dot"/>Feasible alternative</span><span><i className="pr-dot pr-dot-preview"/>Preview</span><span><i className="pr-dot pr-dot-current"/>Displayed solution</span></p>
      {objectives.length === 3 && <p className="pr-small">Two of three objectives are shown. Change either axis to inspect the third; every objective remains visible below.</p>}
      {stride > 1 && <p className="pr-small">For responsiveness, the chart displays a sample of {plotted.length} of {plottable.length} points. The table contains every design.</p>}
    </div>}
    {chosen && <div className="pr-preview" aria-live="polite">
      <div className="pr-heading"><div><h3>Quick results · design {chosen.id}</h3><p>{sameAsCurrent ? 'This design is the one currently shown in your detailed results.' : 'Search-stage estimates only. Your project and the displayed full results are unchanged until you open or apply this design.'}</p></div><div className="actions"><button type="button" className="primary" disabled={busy || stale || !chosen.feasible || !onOpen} onClick={() => openFull(chosen)}>{busy ? 'Calculating…' : sameAsCurrent ? 'Open current full results' : 'Open full results'}</button><button type="button" disabled={busy || stale || !chosen.feasible || sameAsCurrent} onClick={() => onSelect(sourcePoint(chosen))}>{sameAsCurrent ? 'Currently displayed' : 'Apply and simulate this design'}</button></div></div>
      <h4>Main indicators · search estimate</h4>
      <div className="pr-key-metrics">{kpis.map(kpi => <div key={kpi.key}><span>{kpi.label}</span><strong>{fmt(pointValue(chosen,kpi.key),kpi.digits)} <small>{kpi.unit}</small></strong></div>)}</div>
      <h4>Selected-objective trade-offs</h4>
      <div className="pr-metrics">{objectives.map(objective => { const value = pointValue(chosen, objective.key), reference = currentValues[objective.key]; const delta = value === null || reference == null ? null : value - reference; return <div key={objective.key}><span>{objective.label}</span><strong>{fmt(value, digits(objective.key))} <small>{unitFor(objective, currency)}</small></strong><span>{delta === null ? 'Change unavailable' : `${delta > 0 ? '+' : ''}${fmt(delta, digits(objective.key))} ${['served_pct', 'irr_vs_bau_pct'].includes(objective.key) ? 'percentage points' : unitFor(objective, currency)} vs displayed solution`}</span><small>{direction(objective)}</small></div>; })}</div>
      <div className="pr-investment"><span>Gross initial investment <b>{fmt(chosen.gross_capex, 0)} {currency}</b></span><span>Net initial investment <b>{fmt(chosen.net_capex, 0)} {currency}</b></span></div>
      <div className="pr-sizes">{sizeKeys.filter(key => Number(chosen.total_sizes?.[key] ?? chosen.sizes[key]) > 0).map(key => <span key={key}><b>{({pv: 'PV', battery: 'BESS', power: 'PCS', diesel: 'Diesel', grid: 'Grid limit'} as D)[key]}</b> {fmt(chosen.total_sizes?.[key] ?? chosen.sizes[key])} {key === 'pv' ? 'kWp' : key === 'battery' ? 'kWh' : 'kW'} total{finiteNumber(chosen.new_sizes?.[key]) !== null ? ` · ${fmt(chosen.new_sizes![key])} new` : ''}</span>)}</div>
      <p className="pr-small">The preview uses sizing-search scores, which may be based on a representative operating year. They are not certified full-life results. LCOE uses PV and BESS costs and discounted usable PV generation. Double-click the point or choose <b>Open full results</b> to rerun its dispatch and cash flows over the configured economic horizon; the full Energy view links to the financial report. If a KPI is unavailable in the search it is shown as Not available, never as zero.</p>
    </div>}
    {points.length > 0 && <>
      <div className="pr-heading"><h3>{feasible.length ? 'All evaluated frontier designs' : 'Diagnostic designs'}</h3><div className="actions"><button type="button" disabled={currentPage === 0} onClick={() => setPage(currentPage - 1)}>Previous 20</button><span>{currentPage * 20 + 1}–{Math.min(points.length, (currentPage + 1) * 20)} of {points.length}</span><button type="button" disabled={(currentPage + 1) * 20 >= points.length} onClick={() => setPage(currentPage + 1)}>Next 20</button></div></div>
      <div className="tablewrap"><table aria-label="Pareto design metrics for the full study horizon"><thead><tr><th>Design</th>{objectives.map(objective => <th key={objective.key}>{objective.label}<small>{unitFor(objective, currency)} · {direction(objective)}</small></th>)}<th>Gross investment<small>{currency}</small></th><th>Status</th><th>Actions</th></tr></thead><tbody>{points.slice(currentPage * 20, currentPage * 20 + 20).map(point => <tr key={point.id} className={point === chosen ? 'pr-selected-row' : undefined}><th>{point.id}{point === current && <small>Displayed solution</small>}</th>{objectives.map(objective => <td key={objective.key}>{fmt(pointValue(point, objective.key), digits(objective.key))}</td>)}<td>{fmt(point.gross_capex, 0)}</td><td>{point.feasible ? 'Feasible' : 'Requirements unmet'}</td><td><div className="actions"><button type="button" disabled={busy} aria-pressed={point === chosen} onClick={() => inspect(point)}>Preview design {point.id}</button><button type="button" disabled={busy || stale || !point.feasible || !onOpen} onClick={() => openFull(point)}>Open full results · {point.id}</button></div></td></tr>)}</tbody></table></div>
    </>}
    <details className="pr-selection-rule"><summary>How the initial displayed design was selected</summary><p>{pareto.representative_rule || 'The search returns one representative design to populate the detailed results. It does not establish a unique optimum across all objectives.'}</p><p>You can choose another frontier point. A representative is a starting point for inspection, not a preferred design for every project.</p></details>
  </section>;
}
