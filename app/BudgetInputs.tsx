'use client';
import InfoPopover from './InfoPopover';
import {fieldId} from './workflow';
import './budget-inputs.css';

type D = Record<string, any>;
type Props = {
  item: D;
  index: number;
  currency: string;
  study: string;
  hasPV: boolean;
  hasBESS: boolean;
  disabled?: boolean;
  problems?: {path: string; message: string}[];
  onChange: (key: string, value: any) => void;
  onCurrency: () => void;
};

export function budgetLabel(item: D | undefined, currency = ''): string {
  if (!item || item.budget_mode === 'None' || !item.budget_mode) return 'No investment limit set';
  const amount = (value: any) => value == null || value === '' ? 'amount needed' : new Intl.NumberFormat('en-GB', {maximumFractionDigits: 2}).format(Number(value)) + (currency ? ' ' + currency : '');
  return item.budget_mode === 'Shared' ? 'Total limit: ' + amount(item.total_budget) : 'Separate PV and BESS + PCS limits';
}

export function BudgetRunOption({item, index, study, disabled, onChange}: Pick<Props, 'item'|'index'|'study'|'disabled'|'onChange'>) {
  if (study !== 'Optimize' || !['Shared','Separate'].includes(item.budget_mode)) return null;
  const id = fieldId('scenarios.'+index+'.run_without_budget');
  return <div className="budget-input-heading">
    <label className="toggle" htmlFor={id}>
      <input id={id} type="checkbox" checked={item.run_without_budget===true} disabled={disabled}
        onChange={event=>onChange('run_without_budget',event.target.checked)}/>
      Also run without budget
    </label>
    <InfoPopover title="Optional budget comparison"><p>Run a second optimization with the same loads, blackout calendar and technical limits. Only the spending cap is removed. Leave this off to run just the budgeted design.</p></InfoPopover>
  </div>;
}

export default function BudgetInputs({item, index, currency, study, hasPV, hasBESS, disabled, problems = [], onChange, onCurrency}: Props) {
  const enabled = ['Shared', 'Separate'].includes(item.budget_mode);
  const prefix = `scenarios.${index}.`;
  const validCurrency = /^[A-Z]{3}$/.test(currency || '');
  const modeId = fieldId(prefix + 'budget_mode');
  function amount(key: string, label: string) {
    const issue = problems.find(problem => problem.path === prefix + key);
    const id = fieldId(prefix + key);
    return <div className={'field' + (issue ? ' invalid' : '')} key={key}>
      <div className="field-heading"><label htmlFor={id}>{label}<span className="required">*</span></label><small>{currency || 'Choose currency'}</small></div>
      <input id={id} aria-label={label} aria-required="true" aria-invalid={!!issue} aria-describedby={issue ? id + '-error' : undefined} type="number" min="0" step="any" value={item[key] ?? ''} disabled={disabled || !validCurrency} onChange={event => onChange(key, event.target.value === '' ? null : Number(event.target.value))}/>
      {issue && <small id={id + '-error'} className="budget-input-error">{issue.message}</small>}
    </div>;
  }
  return <div className="budget-inputs">
    <div className="budget-input-heading"><label className="toggle" htmlFor={modeId}><input id={modeId} type="checkbox" checked={enabled} disabled={disabled} onChange={event => onChange('budget_mode', event.target.checked ? 'Shared' : 'None')}/>Set an investment budget</label><InfoPopover title="What the budget limits"><p>A total budget covers base costs and the items you choose to count. Separate limits apply only to the items assigned to PV or BESS and its power converter (PCS). Project-wide costs stay outside both separate limits.</p><p>For example, if you budget 100,000 for equipment and pay 5,000 for engineering separately, clear “Include in budget” for engineering. An equipment purchase of 95,000 leaves 5,000 available. The project still costs 100,000 before funding.</p><p>Grants and community contributions reduce the net investment. Operating costs and future replacements are calculated separately.</p></InfoPopover></div>
    {!enabled ? <p className="budget-input-status"><b>No investment limit set.</b> The study still includes the investment and operating costs you enter. Enable this option to set a maximum spend.</p> : <>
      <fieldset className="budget-mode-choices" disabled={disabled}><legend>Apply the limit to</legend>
        <label><input type="radio" name={modeId + '-type'} value="Shared" checked={item.budget_mode === 'Shared'} onChange={() => onChange('budget_mode', 'Shared')}/><span><b>Total project budget</b><small>One limit for initial costs included in the budget.</small></span></label>
        <label><input type="radio" name={modeId + '-type'} value="Separate" checked={item.budget_mode === 'Separate'} onChange={() => onChange('budget_mode', 'Separate')}/><span><b>Separate PV and BESS budgets</b><small>Independent limits for PV and for BESS + PCS.</small></span></label>
      </fieldset>
      {!validCurrency && <p className="budget-input-status">Choose the cost currency before entering an amount. <button type="button" onClick={onCurrency}>Choose cost currency</button></p>}
      <div className="formgrid">{item.budget_mode === 'Shared' ? amount('total_budget', 'Total investment budget') : <>{hasPV && amount('pv_budget', 'PV investment budget')}{hasBESS && amount('bess_budget', 'BESS + PCS investment budget')}</>}</div>
      <BudgetRunOption item={item} index={index} study={study} disabled={disabled} onChange={onChange}/>
      {item.budget_mode === 'Separate' && !hasPV && !hasBESS && <p className="warning">This system has no PV or BESS to constrain. Choose Total project budget to limit its initial investment.</p>}
      <p className="budget-input-status"><b>Limits apply before grants and contributions.</b> {item.budget_mode === 'Separate' && 'Project-wide items stay outside both limits. '}Clearing “Include in budget” keeps the cost in CAPEX and the financial results. {study === 'Optimize' ? 'The optimizer checks the budget at each size.' : 'Simulation keeps your chosen capacities and reports whether they exceed the budget.'}</p>
    </>}
  </div>;
}
