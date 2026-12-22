'use client';
import type {ReactNode} from 'react';
import {advancedFinance,customFactors,pickFinanceMode} from './finance-mode';
import {financeDefaults,financeIssues,type FinanceOptions} from './project-finance';
import {financialStatement,hasFinancialStatement} from './statement-export';
import './finance-panel.css';

type D=Record<string,any>;
type Props={project:D;busy:boolean;change:(project:D)=>void};
const currencyFormat=new Intl.NumberFormat('en-GB',{maximumFractionDigits:2});
const fmt=(v:number|null,unit='')=>v===null||!Number.isFinite(v)?'—':currencyFormat.format(unit==='%'?v*100:v)+unit;

export function AnalysisChoice({project,busy,change}:Props){
  const advanced=advancedFinance(project);
  return <section className="card finance-panel">
    <h2>Financial analysis</h2>
    <div className="studychoices" role="group" aria-label="Financial analysis">
      {(['basic','advanced'] as const).map(mode=>{
        const active=advanced===(mode==='advanced');
        return <button type="button" key={mode} disabled={busy} aria-pressed={active}
          onClick={()=>{if(!active)change(pickFinanceMode(project,mode));}}>
          <b>{mode==='basic'?'Basic':'Advanced'}</b>
          <span>{mode==='basic'?'Costs, prices, discount rate and investment returns.':'Choose yearly adjustments, financing, taxes and other optional assumptions.'}</span>
        </button>;
      })}
    </div>
    {customFactors(project)&&<p>{advanced?'This project has custom annual factors. Basic uses base values and keeps your schedules for later.':'Saved annual adjustments are paused. Switch to Advanced to use them again.'}</p>}
  </section>;
}

type NumProps={label:string;value:number|null;onValue:(n:number|null)=>void;min?:number;max?:number;whole?:boolean;hint?:string};
function Num({label,value,onValue,min=0,max,whole,hint}:NumProps){
  return <label className="field"><span>{label}</span>
    <input type="number" step={whole?1:'any'} min={min} max={max} value={value??''}
      onChange={event=>onValue(event.target.value===''?null:event.target.valueAsNumber)}/>
    {hint&&<small>{hint}</small>}</label>;
}

export function FinanceModules({project,busy,change}:Props){
  const life=project.years.length;
  const conf=project.financial_analysis||{};
  const o:FinanceOptions={...financeDefaults,tenor:Math.min(15,life),...conf.options};
  const patch=(delta:D)=>change({...project,financial_analysis:{mode:'advanced',options:{...o,...delta}}});
  const number=(key:keyof FinanceOptions,label:string,max?:number,whole=false,hint?:string,min=0)=>
    <Num label={label} value={o[key] as number|null} max={max} whole={whole} hint={hint} min={min} onValue={v=>patch({[key]:v})}/>;
  const enable=(key:keyof FinanceOptions,label:string)=>
    <label className="toggle"><input type="checkbox" checked={o[key]===true} onChange={e=>patch({[key]:e.target.checked})}/>{label}</label>;
  const section=(name:string,key:keyof FinanceOptions,label:string,children:ReactNode)=>
    <details className="fin-module">
      <summary>{name}<span>{o[key]===true?'On':'Off'}</span></summary>
      {enable(key,label)}
      {o[key]===true&&children}
    </details>;
  const lines=(kind:'cost'|'revenue')=>{
    const expense=kind==='cost',noun=expense?'cost':'revenue';
    const list=o.items||[];
    return section(expense?'Detailed operating costs':'Revenue & incentives',expense?'extraCostsEnabled':'extraRevenueEnabled','Add project '+noun+' items',<>
      <p>Only enter amounts outside the existing {expense?'O&M costs':'tariffs, savings and revenue'}. Escalation starts after each item’s first active year.</p>
      {list.map((line,i)=>{
        if(line.kind!==kind)return null;
        const edit=(key:string,value:string|number|null)=>patch({items:list.map((l,j)=>j===i?{...l,[key]:value}:l)});
        return <div key={i} className="fin-line">
          <div className="formgrid">
            <label className="field"><span>Item</span><input value={line.label} onChange={e=>edit('label',e.target.value)}/></label>
            <Num label={'Annual amount ('+project.settings.base_currency+')'} value={line.amount} onValue={v=>edit('amount',v)}/>
            <Num label="Escalation (% per year)" value={line.escalationPct} min={-99.99} onValue={v=>edit('escalationPct',v)}/>
            <Num label="First year" whole value={line.start} min={1} max={life} onValue={v=>edit('start',v)}/>
            <Num label="Last year" whole value={line.end} min={1} max={life} onValue={v=>edit('end',v)}/>
          </div>
          <button type="button" onClick={()=>patch({items:list.filter((_,j)=>i!==j)})}>Remove item</button>
        </div>;
      })}
      <button type="button" onClick={()=>patch({items:[...list,{kind,label:'',amount:0,escalationPct:0,start:1,end:life}]})}>Add {noun} item</button>
    </>);
  };
  const errors=financeIssues(o,life);
  return <fieldset disabled={busy} className="finance-panel fin-settings" tabIndex={-1} id="input-financial_analysis">
    <legend>Optional financial assumptions</legend>
    <p>These modules apply to the selected design in Economics. They do not change the dispatch, the budget or the Pareto ranking.</p>
    {lines('cost')}{lines('revenue')}
    {section('Debt & equity','debtEnabled','Finance part of the investment with a loan',<>
      <p>The loan covers a share of net investment after grants. With a BAU, the basis is the additional investment. Interest is paid during principal grace.</p>
      <div className="formgrid">
        {number('debtPct','Debt share (%)',100,false,o.debtPct!=null?'Equity share '+fmt((100-o.debtPct)/100,'%'):undefined)}
        {number('interestPct','Annual interest (%)',100)}
        {number('tenor','Loan term (years)',life,true,undefined,1)}
        {number('grace','Principal grace (years)',o.tenor-1,true)}
        {number('feePct','Upfront fee (% of loan)',100)}
        <label className="field"><span>Repayment</span><select value={o.repayment} onChange={e=>patch({repayment:e.target.value})}>
          <option value="annuity">Constant payment</option><option value="linear">Constant principal</option><option value="sculpted">Sculpted to target DSCR</option>
        </select></label>
        {number('targetDscr','Target DSCR (×)')}
        {number('equityDiscountPct','Equity discount rate (%)',undefined,false,'Leave blank to use the project rate.',-99.99)}
      </div>
      {o.repayment==='sculpted'&&<p>Any balance left at maturity is repaid in the last loan year. Check minimum coverage below the target.</p>}
    </>)}
    {section('Tax & depreciation','taxEnabled','Calculate income tax and straight-line depreciation',<>
      <div className="formgrid">
        {number('taxPct','Effective tax rate (%)',100,false,'Use the rate for this project.')}
        {number('depreciationYears','Depreciation period (years)',100,true,undefined,1)}
      </div>
      {enable('lossCarryforward','Carry tax losses forward')}
    </>)}
    {section('Working capital','workingCapitalEnabled','Apply collection and payment delays',<div className="formgrid">
      {number('receivableDays','Receivables (days)',365,true)}
      {number('payableDays','Payables (days)',365,true)}
    </div>)}
    {section('Construction period','constructionEnabled','Schedule investment before commissioning',<>
      <p>Spend is at the start of each construction year. Equity covers interest during construction. The shares must total 100%.</p>
      <div className="formgrid"><Num label="Construction years" min={1} max={10} whole value={o.constructionYears} onValue={v=>{
        const n=v&&v>=1&&v<=10&&Number.isInteger(v)?v:0;
        const equal=n?Math.floor(10000/n)/100:0;
        patch({constructionYears:v,constructionShares:Array.from({length:n},(_,i)=>i===n-1?Number((100-equal*(n-1)).toFixed(2)):equal)});
      }}/>
      {o.constructionShares.map((share,i)=><Num key={i} label={'Construction year '+(i+1)+' (%)'} value={share} max={100}
        onValue={v=>patch({constructionShares:o.constructionShares.map((s,j)=>i===j?v:s)})}/>)}
      </div>
    </>)}
    <details className="fin-module"><summary>Reserve accounts<span>{o.maintenanceReserveEnabled||o.debtEnabled&&o.dsraEnabled?'On':'Off'}</span></summary>
      {o.debtEnabled&&enable('dsraEnabled','Set aside upcoming debt payments')}
      {o.debtEnabled&&o.dsraEnabled&&number('dsraMonths','Debt service reserve (months)',12,true,undefined,1)}
      {enable('maintenanceReserveEnabled','Set aside funds for scheduled replacements')}
      {o.maintenanceReserveEnabled&&number('reserveYears','Years to fund each replacement',100,true,undefined,1)}
    </details>
    {errors.length>0&&<ul className="warning" role="alert">{errors.map((error,i)=><li key={i}>{error}</li>)}</ul>}
  </fieldset>;
}

export function FinanceResults({project,entry,currency,stale,onEdit}:{project:D;entry:D;currency:string;stale:boolean;onEdit?:()=>void}){
  if(!hasFinancialStatement(project))return null;
  if(stale)return <section className="card"><p>Recalculate the design before viewing the financial statements.</p></section>;
  const result=financialStatement(project,entry,currency);
  const edit=onEdit&&<button type="button" onClick={onEdit}>Edit assumptions</button>;
  if(result.errors.length)return <section className="card" role="alert">{result.errors.map((e,i)=><p key={i}>{e}</p>)}{edit}</section>;
  return <section className="card finance-panel">
    <div className="annualhead"><h2>Financial statements</h2>{edit}</div>
    <p>{result.description}</p>
    <dl className="fin-summary">
      {result.kpis.map(({label,value,unit})=><div key={label}><dt>{label}</dt><dd>{fmt(value,unit)}</dd></div>)}
    </dl>
    {result.notices.map((msg,i)=><p key={i} className="warning">{msg}</p>)}
    {result.sections.map(({name,note,lines})=><details key={name} className="fin-module">
      <summary>{name}</summary>
      <p>{note}</p>
      <div className="tablewrap" tabIndex={0} role="region" aria-label={name}>
        <table className="fin-table"><thead><tr><th scope="col">{currency}</th>{result.periods.map(r=><th key={r.year} scope="col">{r.label}</th>)}</tr></thead>
          <tbody>{lines.map(line=><tr key={line.label} className={line.total?'fin-total':''}>
            <th scope="row">{line.label}</th>
            {line.values.map((value,i)=><td key={result.periods[i].year}>{fmt(value,line.unit)}</td>)}
          </tr>)}</tbody>
        </table>
      </div>
    </details>)}
  </section>;
}
