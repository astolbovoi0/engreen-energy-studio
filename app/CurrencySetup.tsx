'use client';
import {useId,useState} from 'react';
import {currencyGroups,currencyIssues} from './currency-inputs';
import './currency-setup.css';
type D=Record<string,any>;
const idFor=(path:string)=>'input-'+path.replaceAll('.','-');

export default function CurrencySetup({project,onChange,disabled=false,onFetchReportingRate}:{project:D;onChange:(project:D)=>void;disabled?:boolean;onFetchReportingRate?:()=>void}) {
  const s=project.settings,base=s.base_currency||'',target=String(s.display_currency||''),config=project.currency_inputs||{},groups=config.groups||{};
  const [expanded,setExpanded]=useState(()=>Object.keys(groups).length>0),listId=useId();
  const ready=/^[A-Z]{3}$/.test(base);
  const foreign=[...new Set(Object.values(groups).map(value=>String(value).trim().toUpperCase()).filter(value=>value&&value!==base))];
  const issues=currencyIssues(project);
  const reverse=config.rates?.[target],canReverse=target!==base&&reverse?.base===base&&typeof reverse?.rate==='number'&&Number.isFinite(reverse.rate)&&reverse.rate>0&&reverse.date&&reverse.source;
  function setting(key:string,value:any){const next={...s,[key]:value};if(key==='display_currency'&&value===base){next.fx_rate=1;next.fx_date='';next.fx_source='Same currency';}onChange({...project,settings:next});}
  function sourceCurrency(group:string,value:string){const next={...groups};if(!value||value===base)delete next[group];else next[group]=value;onChange({...project,currency_inputs:{...config,groups:next}});}
  function rate(currency:string,key:string,value:any){const old=config.rates?.[currency]||{},next={...old,[key]:value,...(key==='rate'?{base}: {})};onChange({...project,currency_inputs:{...config,rates:{...config.rates,[currency]:next}}});}
  function currencyInput(value:string,onInput:(value:string)=>void,label:string,id?:string){return <input id={id} type="text" inputMode="text" maxLength={3} list={listId} value={value} aria-label={label} autoCapitalize="characters" spellCheck={false} onChange={event=>onInput(event.target.value.toUpperCase().replace(/[^A-Z]/g,''))}/>;}
  return <section className="card currency-setup" aria-label="Currencies and exchange rates">
    <h3>Currencies and exchange rates</h3>
    <p>Calculation currency: <b>{base||'Choose it in Project setup'}</b>. All project and BAU cash flows, investment budgets and returns are compared in this currency.</p>
    <datalist id={listId}>{['EUR','USD','GBP','ZAR','XOF','XAF','KES','TZS','UGX','NGN','GHS','MZN','RWF','MAD','CHF'].map(currency=><option key={currency} value={currency}/>)}</datalist>
    <fieldset disabled={disabled||!ready}>
      <div className="currency-report">
        <div className="field"><label htmlFor={idFor('settings.display_currency')}>Show economic results in</label>{currencyInput(target,value=>setting('display_currency',value),'Results currency',idFor('settings.display_currency'))}<small>Dashboard, financial comparisons and Excel output.</small></div>
        {target&&target!==base&&<><div className="field"><label htmlFor={idFor('settings.fx_rate')}>1 {base} = how many {target}?</label><input id={idFor('settings.fx_rate')} aria-label="Reporting exchange rate" type="number" min="0" step="any" value={s.fx_rate??''} onChange={event=>setting('fx_rate',event.target.value===''?null:Number(event.target.value))}/></div><div className="field"><label htmlFor={idFor('settings.fx_date')}>Reporting rate date</label><input id={idFor('settings.fx_date')} type="date" value={s.fx_date??''} onChange={event=>setting('fx_date',event.target.value)}/></div><div className="field"><label htmlFor={idFor('settings.fx_source')}>Reporting rate source</label><input id={idFor('settings.fx_source')} value={s.fx_source??''} placeholder="Provider or manual planning assumption" onChange={event=>setting('fx_source',event.target.value)}/></div></>}
      </div>
      {target&&target!==base&&onFetchReportingRate&&<button type="button" onClick={onFetchReportingRate}>Get ECB reporting rate</button>}
      {canReverse&&<div className="currency-reuse"><button type="button" onClick={()=>onChange({...project,settings:{...s,fx_rate:1/reverse.rate,fx_date:reverse.date,fx_source:`Inverse of ${target} input rate · ${reverse.source}`}})}>Use inverse of {target} input rate</button><small>Reuses your recorded rate and date, so the input and reporting conversions use the same assumption.</small>{typeof s.fx_rate==='number'&&s.fx_rate>0&&Math.abs(reverse.rate*s.fx_rate-1)>1e-6&&<p className="notice">The two entered rates are not reciprocal. At these rates, 1,000 {target} of input cost is reported as {new Intl.NumberFormat('en-GB',{maximumFractionDigits:2}).format(1000*reverse.rate*s.fx_rate)} {target}. Reuse the inverse rate above to keep the same exchange-rate assumption.</p>}</div>}
      <p className="currency-note">Changing the results currency scales monetary amounts only. Energy, installed capacities, IRR and percentages are unchanged. The fixed rates below apply to the whole study; future exchange-rate movements are not forecast.</p>
      <details open={expanded} onToggle={event=>setExpanded(event.currentTarget.open)}><summary>My purchases or revenues use different currencies</summary>
        <p>Choose the currency in which you enter each category. For example, enter the PV supplier quote in EUR and the electricity revenue in the local currency. Conversion happens once when the calculation starts.</p>
        <p className="notice">Currency selections label the numbers you enter; they do not rewrite existing amounts. When changing a category or the calculation currency, review its amounts and exchange rates before running.</p>
        <div className="tablewrap"><table><thead><tr><th>Amounts entered</th><th>Input currency</th><th>Includes</th></tr></thead><tbody>{currencyGroups.map(group=><tr key={group.key}><th scope="row">{group.label}</th><td>{currencyInput(groups[group.key]||base,value=>sourceCurrency(group.key,value),group.label+' currency',idFor('currency_inputs.groups.'+group.key))}</td><td>{group.help}</td></tr>)}</tbody></table></div>
        {foreign.length>0&&<div className="currency-rate-grid">{foreign.map(currency=>{const value=config.rates?.[currency]||{};return <section className="currency-rate" key={currency}><h4>{currency} to {base}</h4><div className="field"><label htmlFor={idFor('currency_inputs.rates.'+currency+'.rate')}>1 {currency} = how many {base}?</label><input id={idFor('currency_inputs.rates.'+currency+'.rate')} type="number" min="0" step="any" value={value.rate??''} onChange={event=>rate(currency,'rate',event.target.value===''?null:Number(event.target.value))}/></div><div className="field"><label htmlFor={idFor('currency_inputs.rates.'+currency+'.date')}>Rate date</label><input id={idFor('currency_inputs.rates.'+currency+'.date')} type="date" value={value.date??''} onChange={event=>rate(currency,'date',event.target.value)}/></div><div className="field"><label htmlFor={idFor('currency_inputs.rates.'+currency+'.source')}>Source or planning assumption</label><input id={idFor('currency_inputs.rates.'+currency+'.source')} value={value.source??''} placeholder="Supplier quote, central bank, manual assumption…" onChange={event=>rate(currency,'source',event.target.value)}/></div>{value.base&&value.base!==base&&<p className="warning">This saved rate was for {currency} to {value.base}. Enter the rate for {base}.</p>}{typeof value.rate==='number'&&value.rate>0&&value.base===base&&<p className="currency-example">1,000 {currency} entered = {new Intl.NumberFormat('en-GB',{maximumFractionDigits:2}).format(1000*value.rate)} {base} in the calculation.</p>}</section>;})}</div>}
        {issues.length>0&&<div className="warning" role="status"><b>Complete the exchange-rate assumptions before calculating.</b><ul>{issues.map((issue,index)=><li key={index}>{issue.message}</li>)}</ul></div>}
      </details>
    </fieldset>
  </section>;
}
