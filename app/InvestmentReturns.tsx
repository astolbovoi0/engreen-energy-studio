import InfoPopover from './InfoPopover';
import {ObjectiveFormula} from './ObjectiveSelection';
import {investmentReturns} from './financial-comparison';
import './investment-returns.css';

type D = Record<string, any>;
export default function InvestmentReturns({entry}: {entry: D}) {
  const returns = investmentReturns(entry);
  const format = (value: number | null) => value === null ? 'Not available' : new Intl.NumberFormat('en-GB', {maximumFractionDigits: 2}).format(value) + '%';
  return <section className="card investment-returns" aria-label="Annual returns versus BAU">
    <div className="heading-with-info"><h3>Annual return versus BAU</h3><InfoPopover title="IRR versus BAU: formula, scope and undefined cases"><ObjectiveFormula name="Max IRR"/></InfoPopover></div>
    <div className="ir-grid">
      <div><h4>Economic IRR · optimization objective</h4><strong>{format(returns.economic.value)}</strong><p>Includes the configured value of unserved energy.</p><span className={returns.economic.value === null ? 'ir-unavailable' : 'ir-status'}>{returns.economic.explanation}</span></div>
      <div><h4>Financial IRR · excluding unserved-energy value</h4><strong>{format(returns.financial.value)}</strong><p>Uses revenues and actual modeled investment and operating costs.</p><span className={returns.financial.value === null ? 'ir-unavailable' : 'ir-status'}>{returns.financial.explanation}</span></div>
    </div>
    <p className="ir-context">Both rates use the difference between project and BAU, including year-zero net investment. IRR compares annual rates; NPV compares the total discounted benefit. A larger IRR can accompany a smaller NPV.</p>
  </section>;
}
