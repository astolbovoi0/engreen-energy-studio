'use client';
import InfoPopover from './InfoPopover';
import {fieldId} from './workflow';
import './budget-inputs.css';
import './budget-setup.css';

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
  const modeIssue = problems.find(problem => problem.path === prefix + 'budget_mode');
  function option(value: string, title: string, hint: string) {
    const checked = item.budget_mode === value;
    return <label>
      <input id={checked || (!enabled && value === 'None') ? modeId : undefined}
        type="radio" name={modeId + '-type'} value={value} checked={checked}
        onChange={() => onChange('budget_mode', value)}/>
      <span><b>{title}</b><small>{hint}</small></span>
    </label>;
  }
  return <div className="budget-inputs">
    <div className="budget-input-heading">
      <h3 id={modeId + '-label'}>Investment budget</h3>
      <InfoPopover title="What the budget limits"><p>Limits apply to initial costs before grants and contributions. Clear “Include in budget” for any cost paid separately, such as engineering. It stays in the financial results.</p><p>Separate limits cover PV and BESS including its power converter. Project-wide costs stay outside both limits.</p></InfoPopover>
    </div>
    <fieldset className="budget-mode-choices budget-setup" disabled={disabled}
      aria-labelledby={modeId + '-label'} aria-invalid={!!modeIssue}
      aria-describedby={modeIssue ? modeId + '-error' : undefined}>
      {option('None', 'No budget', 'Include all costs without a spending limit.')}
      {option('Shared', 'Total project budget', 'Set one limit for the project.')}
      {option('Separate', 'Separate PV and BESS budgets', 'Set individual limits for PV and BESS + PCS.')}
    </fieldset>
    {modeIssue && <p className="budget-input-error" id={modeId + '-error'}>{modeIssue.message}</p>}
    {enabled && <>
      {!validCurrency && <p className="budget-input-status">Choose the cost currency before entering an amount. <button type="button" onClick={onCurrency}>Choose cost currency</button></p>}
      <div className="formgrid">{item.budget_mode === 'Shared' ? amount('total_budget', 'Total investment budget') : <>{hasPV && amount('pv_budget', 'PV investment budget')}{hasBESS && amount('bess_budget', 'BESS + PCS investment budget')}</>}</div>
      <BudgetRunOption item={item} index={index} study={study} disabled={disabled} onChange={onChange}/>
      {item.budget_mode === 'Separate' && !hasPV && !hasBESS && <p className="warning">This system has no PV or BESS to constrain. Choose Total project budget to limit its initial investment.</p>}
      <p className="budget-input-status">{study === 'Optimize' ? 'Limits apply before grants and contributions.' : 'Simulation keeps your chosen capacities and reports whether the investment exceeds the limit.'}</p>
    </>}
  </div>;
}
