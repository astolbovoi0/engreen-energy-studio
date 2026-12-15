import InfoPopover from './InfoPopover';
import {ObjectiveFormula} from './ObjectiveSelection';
import {investmentReturns, incrementalNpv} from './financial-comparison';
import './investment-returns.css';

type D = Record<string, any>;
export default function InvestmentReturns({entry, kpis}: {entry: D; kpis?: string[]}) {
  const returns = investmentReturns(entry);
  const format = (value: number | null) => value === null ? 'Not available' : new Intl.NumberFormat('en-GB', {maximumFractionDigits: 2}).format(value) + '%';
  const result = entry.result || {};
  const paybackStatus = result.discounted_pbp_status;
  const paybackYear = result.discounted_pbp;
  const hasBau = incrementalNpv(entry) !== null;
  const show = (key: string) => kpis === undefined || (hasBau && kpis.includes(key));
  if (!['irr', 'financial_irr', 'payback'].some(show)) return null;
  const payback = !hasBau ? 'BAU required'
    : paybackStatus === 'NO_INCREMENTAL_INVESTMENT' ? 'No extra outlay'
    : paybackStatus === 'NOT_REACHED' ? 'Not reached'
    : paybackStatus === 'RECOVERED' && Number.isInteger(paybackYear) && paybackYear > 0 ? 'Year ' + paybackYear
    : 'Recalculate';
  const paybackExplanation = !hasBau ? 'Simulate the BAU to compare the investment cash flows.'
    : paybackStatus === 'NO_INCREMENTAL_INVESTMENT' ? 'No additional initial cash investment versus BAU.'
    : paybackStatus === 'NOT_REACHED' ? 'Discounted cash flows do not recover the extra outlay within the study horizon.'
    : paybackStatus === 'RECOVERED' ? 'First year-end when discounted incremental cash flow recovers the extra outlay.'
    : 'This saved result predates the payback calculation. Rerun the study.';
  return <section className="card investment-returns" aria-label="Annual returns versus BAU">
    <div className="heading-with-info"><h3>Annual return versus BAU</h3>{(show('irr')||show('financial_irr')) && <InfoPopover title="IRR versus BAU: formula, scope and undefined cases"><ObjectiveFormula name="Max IRR"/></InfoPopover>}</div>
    <div className="ir-grid">
      {show('irr') && <div><h4>Economic IRR · optimization objective</h4><strong>{format(returns.economic.value)}</strong><p>Includes the configured value of unserved energy.</p><span className={returns.economic.value === null ? 'ir-unavailable' : 'ir-status'}>{returns.economic.explanation}</span></div>}
      {show('financial_irr') && <div><h4>Financial IRR · excluding unserved-energy value</h4><strong>{format(returns.financial.value)}</strong><p>Uses revenues and actual modeled investment and operating costs.</p><span className={returns.financial.value === null ? 'ir-unavailable' : 'ir-status'}>{returns.financial.explanation}</span></div>}
      {show('payback') && <div><h4>Discounted PBP · versus BAU</h4><strong>{payback}</strong><p>{paybackExplanation}</p><span className={hasBau && paybackStatus === 'RECOVERED' ? 'ir-status' : 'ir-unavailable'}>Financial cash flows only; excludes monetized unserved energy.{Number.isInteger(result.discounted_pbp_reversal_year) && result.discounted_pbp_reversal_year > 0 ? ' The balance becomes negative again in year ' + result.discounted_pbp_reversal_year + '.' : ''}</span></div>}
    </div>
    {kpis === undefined && <p className="ir-context">Both IRRs and discounted PBP compare project with BAU, including year-zero net investment. Economic IRR includes assigned unserved-energy value; financial IRR and discounted PBP use cash flows only. A larger IRR can accompany a smaller NPV.</p>}
  </section>;
}
