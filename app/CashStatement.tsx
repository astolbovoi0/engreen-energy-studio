'use client';
import {useEffect, useRef, useState} from 'react';
import {ArrowLeft, ArrowRight, Download} from 'lucide-react';
import {finiteNumber, incrementalNpv} from './financial-comparison';
import './cash-statement.css';

type D = Record<string, any>;
type Props = {entry: D; currency: string; kpis?: string[]; disabled: boolean; onGlobal?: () => void; onExport: () => void};
type Amount = number | null;
type Line = {label: string; amounts: Amount[]; unit?: string; places?: number; total?: boolean};

const formats = [0,1,2,3,4,5].map(places => new Intl.NumberFormat('en-GB', {
  minimumFractionDigits: places, maximumFractionDigits: places,
}));
const show = (value: Amount, places = 2) => value == null || !Number.isFinite(value) ? '—' : formats[places].format(Math.abs(value) < .5 * 10**(-places) ? 0 : value);
const cash = (y: D) => y.cash + y.unserved_cost;
function cumulative(amounts: number[]) {
  let balance = 0;
  return amounts.map(amount => (balance += amount));
}

export default function CashStatement({entry, currency, disabled, onExport, onGlobal, kpis}: Props) {
  const scroll = useRef<HTMLDivElement>(null);
  const [showGroups, setShowGroups] = useState(true);
  const [edges, setEdges] = useState({earlier:false, later:false});
  useEffect(() => {
    const box = scroll.current;
    if (!box) return;
    function measure() {
      if (!box) return;
      const earlier = box.scrollLeft > 1, later = box.scrollLeft + box.clientWidth < box.scrollWidth - 1;
      setEdges(prev => prev.earlier === earlier && prev.later === later ? prev : {earlier, later});
    }
    const observer = new ResizeObserver(measure);
    observer.observe(box);
    if (box.firstElementChild) observer.observe(box.firstElementChild);
    box.addEventListener('scroll',measure,{passive:true});
    return () => {
      observer.disconnect();
      box.removeEventListener('scroll',measure);
    };
  },[]);
  const {result, bau} = entry;
  const {financial: finance} = result;
  const years: D[] = finance.years;
  const estimates = new Set<number>((result.annual ?? []).filter((row:D) => row.estimated).map((row:D) => Number(row.year)));
  const settings = entry.inputs?.settings ?? {};
  const opYear = finiteNumber(settings.operation_year) ?? finiteNumber(result.dispatch?.[0]?.timestamp?.slice(0,4));
  const groups: D[] = years[0]?.categories ?? [];
  const retail = settings.revenue_mode === 'Retail and export';
  const npv = incrementalNpv(entry);
  const showPayback = kpis === undefined || (npv !== null && kpis.includes('payback'));
  const showNpv = kpis === undefined || (npv !== null && kpis.includes('npv'));
  const annual = (label: string, read: (y: D, i: number) => Amount, options: Partial<Line> = {}): Line =>
    ({label, amounts: [null, ...years.map(read)], ...options});
  const capital = (label: string, amount: number, total = false): Line =>
    ({label, amounts: [amount, ...years.map(() => null)], total});
  const scope = settings.service_enabled && settings.service_scope === 'Priority' ? 'priority' : 'total';
  const discount = [1, ...years.map(y => y.factor)];
  const y0 = -finance.net_capex;
  const financialFlow = [y0, ...years.map(cash)];
  const grossFlow = [-finance.gross_capex, ...financialFlow.slice(1)];
  const assetKeys=['pv','battery','power','diesel','grid'];
  const labels=['Solar PV','Battery','PCS','Generator','Grid'];
  const costs=assetKeys.map(key=>Number(result.boq.assets?.[key]??0));
  const other=finance.gross_capex-costs.reduce((sum,c)=>sum+c,0);
  const sales: Line[] = [capital('Component investment',finance.gross_capex-other),capital('Other project costs',other),capital('Total CAPEX',finance.gross_capex,true)];
  if (retail && groups.length && showGroups) {
    groups.forEach((g,i) => sales.push(annual('Electricity tariff · '+g.name, y => y.categories[i].effective_tariff, {unit: currency+'/kWh',places: 4})));
    groups.forEach((g,i) => sales.push(annual('Connection fee · '+g.name, y => y.categories[i].connection_fees)));
    groups.forEach((g,i) => sales.push(annual('Electricity sales · '+g.name, y => y.categories[i].retail)));
  } else if (retail || years.some(y => y.retail || y.connection_fees)) {
    sales.push(annual('Connection fees', y => y.connection_fees), annual('Retail electricity sales', y => y.retail));
  }
  sales.push(annual('Revenue from grid exports', y => y.export_revenue));
  if (groups.length) sales.push(annual('Active connections', y => y.categories.reduce((sum: number, g: D) => sum + g.users, 0), {unit: 'users', places: 0}));
  sales.push(
    annual('Fully served hours · '+scope+' load', (_,i) => result.annual?.[i]?.service_pct, {unit: '%'}),
    annual('Share of energy served', (_,i) => {
      const a = result.annual?.[i];
      return a?.load ? 100 * a.served / a.load : null;
    }, {unit: '%'}),
    annual('Total revenues before capacity payment', y => y.revenue - y.capacity_revenue, {total: true}),
    annual('Capacity or additional annual payment', y => y.capacity_revenue),
    ...(kpis?.includes('revenue') ? [annual('Total revenue including capacity payments', y=>y.revenue, {total: true})] : []),
    annual('Grid purchases',y=>y.grid_cost),
    annual('Diesel fuel',y=>y.diesel_cost),
    annual('Maintenance',y=>y.om),
    annual('OPEX', y => y.opex),
    annual('Unserved energy value',y=>y.unserved_cost),
    annual('Total costs including unserved energy',y=>y.opex+y.unserved_cost,{total:true}),
    annual('EBITDA', y => y.revenue - y.opex, {total: true}),
  );
  if(kpis?.includes('savings') && npv !== null) {
    const byYear = new Map<number,D>(bau.financial.years.map((row:D)=>[Number(row.year), row]));
    sales.push(annual('Operating cost savings vs BAU', y => {
      const current = finiteNumber(y.opex), base = finiteNumber(byYear.get(Number(y.year))?.opex);
      return current === null || base === null ? null : base - current;
    }));
  }
  const investment: Line[] = [
    capital('Total CAPEX',-finance.gross_capex),
    capital('Grant',result.boq.grants),
    capital('Community contribution',settings.community_contribution),
    capital('Net investment',y0,true),
    annual('Replacement costs', y => y.replacement),
    annual('Residual value', y => y.residual),
    {label: 'Subsidized cash flow', amounts: financialFlow, total: true},
    {label: 'Full CAPEX cash flow', amounts: grossFlow, total: true},
    {label: 'Cumulative cash flow with support', amounts: cumulative(financialFlow), total: true},
    {label: 'Cumulative cash flow without support', amounts: cumulative(grossFlow), total: true},
    annual('WACC / discount rate', y => y.discount, {unit: '%'}),
    {label: 'Discount factor', amounts: discount, unit: '×', places: 5},
  ];

  const comparison: Line[] = [];
  const recovered = result.discounted_pbp;
  const payback = npv === null ? 'Requires a BAU simulation'
    : result.discounted_pbp_status === 'NO_INCREMENTAL_INVESTMENT' ? 'No extra initial outlay'
    : result.discounted_pbp_status === 'NOT_REACHED' ? 'Not reached in the study period'
    : recovered != null ? 'End of year '+recovered+(opYear ? ' ('+(opYear+recovered-1)+')' : '')
    : 'Rerun to calculate';
  if (npv !== null) {
    const reference = [-bau.financial.net_capex, ...bau.financial.years.map(cash)];
    const incremental = financialFlow.map((amount,i) => amount-reference[i]);
    const discounted = incremental.map((amount,i) => amount*discount[i]);
    const economic = [incremental[0], ...years.map((y,i) => y.discounted_cash-bau.financial.years[i].discounted_cash)];
    comparison.push(
      {label:'BAU financial cash flow',amounts:reference},
      {label:'Incremental financial cash flow',amounts:incremental,total:true},
      {label:'Discounted incremental cash flow',amounts:discounted},
      {label:'Cumulative discounted cash flow',amounts:cumulative(discounted),total:true},
      annual('BAU unserved energy value',(_,i) => bau.financial.years[i].unserved_cost),
      annual('Project unserved energy value',y => y.unserved_cost),
      {label:'Incremental economic flow',amounts:[incremental[0], ...years.map((y,i) => y.cash-bau.financial.years[i].cash)]},
      {label:'Discounted economic flow',amounts:economic},
      {label:'Economic NPV to date',amounts:cumulative(economic),total:true},
    );
  }
  const basis = npv!==null ? 'vs BAU' : 'project';
  const economicFlows = [y0+(bau?.financial?.net_capex??0),...years.map((y,i)=>y.cash-(bau?.financial?.years?.[i]?.cash??0))];
  const discountedFlows=economicFlows.map((v,i)=>v*discount[i]);
  function recovery(flows:number[]){
    let sum=flows[0];
    if(sum>=0)return '0';
    for(let i=1;i<flows.length;i++){
      if(sum+flows[i]>=0)return show(i-1-sum/flows[i])+' years';
      sum+=flows[i];
    }
    return 'Not reached';
  }
  const include=(key:string)=>!kpis||kpis.includes(key);
  const useful=years.reduce((sum,y,i)=>sum+((result.annual?.[i]?.pv??0)-(result.annual?.[i]?.curtail??0))*y.factor,0);
  const bauEnergy=years.reduce((sum,y,i)=>sum+(bau?.annual?.[i]?.served??0)*y.factor,0);
  const bauCosts=(bau?.financial?.net_capex??0)-(bau?.financial?.years??[]).reduce((sum:number,y:D)=>sum+cash(y)*y.factor,0);
  const operating:Line[]=[
    annual('Grid energy',(_,i)=>result.annual?.[i]?.grid,{unit:'kWh'}),
    annual('Diesel generation',(_,i)=>result.annual?.[i]?.diesel,{unit:'kWh'}),
    annual('Fuel used',y=>y.fuel_litres,{unit:'L'}),
    annual('Fuel price',(_,i)=>entry.inputs?.years?.[i]?.diesel_price,{unit:currency+'/L',places:4}),
    annual('Useful solar generation',(_,i)=>result.annual?.[i]?result.annual[i].pv-result.annual[i].curtail:null,{unit:'kWh'}),
    annual('Unserved energy',(_,i)=>result.annual?.[i]?.unserved,{unit:'kWh'}),
  ];
  function block(title: string, lines: Line[]) {
    return <tbody>
      <tr className="cs-band"><th scope="rowgroup">{title}<small>Operating year</small></th>
        {[0,...years.map(y => y.year)].map(n => <th scope="col" key={n}>
          {opYear ? opYear+n-1 : 'Year '+n}{opYear && <small>{n}</small>}{estimates.has(n) && <small>Estimated energy</small>}
        </th>)}
      </tr>
      {lines.map(row => <tr key={row.label} className={row.total ? 'cs-total' : undefined}>
        <th scope="row">{row.label}<small>{row.unit ?? currency}</small></th>
        {row.amounts.map((amount,i) => <td key={i} className={amount != null && amount < 0 ? 'cs-negative' : undefined}>
          {amount == null && (i===0 || row.amounts[0]!=null) ? '' : show(amount,row.places)}
        </td>)}
      </tr>)}
    </tbody>;
  }
  function move(direction: number) {
    const box = scroll.current;
    if (!box) return;
    const width = box.querySelector('th')?.offsetWidth ?? 0;
    box.scrollBy({left: direction * Math.max(96,box.clientWidth-width-24)});
  }
  return <section className="card cash-statement" aria-label="Annual cash flow statement">
    <div className="cs-head">
      <div><h2>Cash flow statement</h2><p>{entry.name} · {currency} · {years.length} operating {years.length === 1 ? 'year' : 'years'}</p></div>
      {onGlobal&&<button type="button" className="primary" disabled={disabled} onClick={onGlobal}><Download size={17}/>Global results · FlexZA</button>}
      <button type="button" disabled={disabled} onClick={onExport}><Download size={17}/>Export cash flows to Excel</button>
    </div>
    {kpis === undefined && <div className="cs-summary">
      <div><span>Discounted payback vs BAU</span><strong>{payback}</strong></div>
      <div><span>Economic NPV vs BAU</span><strong>{npv === null ? 'Requires a BAU simulation' : show(npv)+' '+currency}</strong></div>
    </div>}
    {showPayback && result.discounted_pbp_reversal_year != null && <p className="warning">After payback the discounted balance turns negative again in year {result.discounted_pbp_reversal_year}. Check replacement costs and the yearly operating margin.</p>}
    <p>Year 0 records the initial investment.{showPayback && ' Payback is the first year-end when discounted cash savings and additional revenue recover the extra investment over BAU.'}{showNpv && ' Economic NPV also includes the value of unserved energy.'}</p>
    {estimates.size>0 && <p>Columns marked “Estimated energy” use interpolated energy totals. Each year uses its own prices, costs and discount rate.</p>}
    <div className="cs-layout">
    <aside className="cs-costs" aria-label="Investment details and economic indicators">
      <h3>Investment · {currency}</h3>
      {costs.map((v,i)=>v!==0&&<div key={i}><span>{labels[i]}</span><b>{show(v)}</b></div>)}
      {other!==0&&<div><span>Other project costs</span><b>{show(other)}</b></div>}
      <div><span>Gross CAPEX</span><b>{show(finance.gross_capex)}</b></div>
      <div><span>Net investment</span><b>{show(finance.net_capex)}</b></div>
      <h3>Maintenance and replacements</h3>
      <div><span>Year 1 O&amp;M</span><b>{show(years[0]?.om)}</b></div>
      {years.filter(y=>y.replacement>0).map(y=><div key={y.year}><span>Replacement · year {y.year}</span><b>{show(y.replacement)}</b></div>)}
      {include('irr')&&npv!==null&&<><h3>Economic IRR vs BAU</h3>
        <div><span>Initial difference</span><b>{show(economicFlows[0])}</b></div>
        <div><span>Rate of return</span><b>{result.irr==null?'—':show(result.irr*100)+'%'}</b></div></>}
      {include('npv')&&<><h3>Economic NPV · {basis}</h3>
        <div><span>Study period</span><b>{years.length} years</b></div>
        <div><span>Discounted value</span><b>{show(npv??finance.npv)} {currency}</b></div></>}
      {include('payback')&&npv!==null&&<><h3>Economic payback vs BAU</h3>
        <div><span>Simple</span><b>{recovery(economicFlows)}</b></div>
        <div><span>Discounted</span><b>{recovery(discountedFlows)}</b></div>
        <small>First recovery, interpolated within the year. Includes the assigned value of unserved energy.</small>
        <div><span>Financial payback</span><b>{payback}</b></div></>}
      {include('lcoe')&&finance.lcoe_net!=null&&useful>0&&<><h3>PV + BESS LCOE</h3>
        <div><span>Discounted costs</span><b>{show(useful*finance.lcoe_net)}</b></div>
        <div><span>Discounted energy</span><b>{show(useful)} kWh</b></div>
        <div><span>Unit cost</span><b>{show(finance.lcoe_net,5)} {currency}/kWh</b></div></>}
      {bau&&bauEnergy>0&&<><h3>BAU supply cost</h3>
        <div><span>Discounted net costs</span><b>{show(bauCosts)}</b></div>
        <div><span>Discounted demand served</span><b>{show(bauEnergy)} kWh</b></div>
        <div><span>Unit cost</span><b>{show(bauCosts/bauEnergy,5)} {currency}/kWh</b></div></>}
    </aside>
    <div className="cs-ledger">
    <div className="cs-controls">
      {retail && groups.length>0 && <label className="toggle"><input type="checkbox" checked={showGroups} onChange={e=>setShowGroups(e.target.checked)}/>Show sales and fees by category</label>}
      {(edges.earlier || edges.later) && <div><button type="button" disabled={!edges.earlier} onClick={()=>move(-1)} aria-label="Show earlier years"><ArrowLeft size={16}/>Earlier</button>
        <button type="button" disabled={!edges.later} onClick={()=>move(1)} aria-label="Show later years">Later<ArrowRight size={16}/></button></div>}
    </div>
    <div ref={scroll} className="tablewrap cs-table" tabIndex={0} role="region" aria-label="Cash flows by year">
      <table aria-label="Cash flow statement by operating year">
        {block('Revenue and costs', sales)}
        {block('Investment and cash flow', investment)}
        {comparison.length>0 && block('Project minus BAU', comparison)}
        {block('Operating data and prices',operating)}
      </table>
    </div>
    </div></div>
    <p className="cs-note">The Excel file links annual cash flows to prices, users, grants and operating costs. Change those inputs in Excel to check the calculations. Rerun in Engreen to update dispatch and service hours.</p>
  </section>;
}
