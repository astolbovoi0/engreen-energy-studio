/** Annual, post-simulation finance for the selected design in its reporting currency. */
export interface FinanceItem {
  kind:'cost'|'revenue';
  label:string;
  amount:number;
  escalationPct:number;
  start:number;
  end:number;
}

export interface FinanceOptions {
  extraCostsEnabled:boolean;
  extraRevenueEnabled:boolean;
  items:FinanceItem[];
  debtEnabled:boolean;
  debtPct:number;
  interestPct:number;
  tenor:number;
  grace:number;
  feePct:number;
  repayment:'annuity'|'linear'|'sculpted';
  targetDscr:number;
  equityDiscountPct:number|null;
  taxEnabled:boolean;
  taxPct:number;
  depreciationYears:number;
  lossCarryforward:boolean;
  workingCapitalEnabled:boolean;
  receivableDays:number;
  payableDays:number;
  constructionEnabled:boolean;
  constructionYears:number;
  constructionShares:number[];
  dsraEnabled:boolean;
  dsraMonths:number;
  maintenanceReserveEnabled:boolean;
  reserveYears:number;
}

export const financeDefaults:FinanceOptions = {
  extraCostsEnabled:false,extraRevenueEnabled:false,items:[],
  debtEnabled:false, debtPct:70, interestPct:5, tenor:15, grace:0, feePct:1,
  repayment:'annuity', targetDscr:1.2, equityDiscountPct:null,
  taxEnabled:false, taxPct:0, depreciationYears:20, lossCarryforward:false,
  workingCapitalEnabled:false, receivableDays:30, payableDays:30,
  constructionEnabled:false, constructionYears:1, constructionShares:[100],
  dsraEnabled:false, dsraMonths:6, maintenanceReserveEnabled:false, reserveYears:3,
};

export interface FinanceRow {
  /** Period 0 is the first spend. Year 0 is commissioning. Operating years start at 1. */
  period:number;
  year:number;
  operating:boolean;
  extraRevenue:number;
  extraCosts:number;
  revenue:number;
  opex:number;
  ebitda:number;
  depreciation:number;
  ebit:number;
  disposalGain:number;
  interest:number;
  ebt:number;
  tax:number;
  netIncome:number;
  projectTax:number;
  workingCapital:number;
  changeInWorkingCapital:number;
  capex:number;
  replacement:number;
  residual:number;
  cashFlow:number;
  projectCashFlow:number;
  cfads:number;
  openingDebt:number;
  drawdown:number;
  constructionInterest:number;
  principal:number;
  debtService:number;
  closingDebt:number;
  fee:number;
  dsra:number;
  dsraChange:number;
  maintenanceReserve:number;
  maintenanceChange:number;
  equityCashFlow:number;
  dscr:number|null;
  discountFactor:number;
  equityDiscountFactor:number;
}

export interface FinanceResult {
  errors:string[];
  notices:string[];
  incremental:boolean;
  rows:FinanceRow[];
  netCapex:number;
  debt:number;
  equity:number;
  fee:number;
  constructionInterest:number;
  initialDsra:number;
  projectNpv:number|null;
  equityNpv:number|null;
  projectIrr:number|null;
  equityIrr:number|null;
  minDscr:number|null;
  avgDscr:number|null;
  covenantMet:boolean|null;
}

type Data = Record<string,any>;
const finite = (n:unknown):n is number => typeof n==='number' && Number.isFinite(n);
const within = (n:number,min:number,max:number) => finite(n) && n>=min && n<=max;
const integer = (n:number,min:number,max:number) => Number.isInteger(n) && within(n,min,max);
const sum = (values:number[]) => values.reduce((a,b)=>a+b,0);

/** Ignore inactive settings so disabling a module also removes all its requirements. */
export function financeIssues(options:Partial<FinanceOptions>, life:number):string[] {
  const o = {...financeDefaults,...options};
  const errors:string[] = [];
  if (!integer(life,1,100)) errors.push('Enter an operating life of 1 to 100 whole years.');
  for (const kind of ['cost','revenue'] as const) {
    if (!(kind==='cost' ? o.extraCostsEnabled : o.extraRevenueEnabled)) continue;
    const items=Array.isArray(o.items) ? o.items.filter(item=>item?.kind===kind) : [];
    if (!items.length) errors.push('Add an annual '+kind+' item or disable the section.');
    items.forEach((v,i)=>{
      const prefix='Additional '+kind+' '+(i+1)+': ';
      if (typeof v.label!=='string' || !v.label.trim()) errors.push(prefix+'enter a label.');
      if (!finite(v.amount) || v.amount<0) errors.push(prefix+'enter a non-negative amount.');
      if (!finite(v.escalationPct) || v.escalationPct<=-100) errors.push(prefix+'enter escalation above −100%.');
      if (!integer(v.start,1,life) || !integer(v.end,v.start,life)) errors.push(prefix+'check start and end years against the operating life.');
    });
  }
  if (o.debtEnabled) {
    if (!within(o.debtPct,0,100) || o.debtPct===0) errors.push('Set the debt share above 0% and up to 100%, or disable debt financing.');
    if (!within(o.interestPct,0,100)) errors.push('Enter an annual loan rate from 0% to 100%.');
    if (!integer(o.tenor,1,life)) errors.push('Loan duration must be in whole years within the operating life.');
    if (!integer(o.grace,0,o.tenor-1)) errors.push('Principal grace must be a whole number of years shorter than the loan duration.');
    if (!within(o.feePct,0,100)) errors.push('Enter a loan fee from 0% to 100%.');
    if (!['annuity','linear','sculpted'].includes(o.repayment)) errors.push('Select a repayment method.');
    if (!finite(o.targetDscr) || o.targetDscr<=0) errors.push('Set a positive DSCR target.');
    if (o.equityDiscountPct!==null && (!finite(o.equityDiscountPct) || o.equityDiscountPct<=-100))
      errors.push('Enter an equity discount rate above −100% or leave it blank to use the project rate.');
    if (o.dsraEnabled && !integer(o.dsraMonths,1,12)) errors.push('Set aside between 1 and 12 whole months of debt service.');
  }
  if (o.taxEnabled) {
    if (!within(o.taxPct,0,100)) errors.push('Enter a tax rate from 0% to 100%.');
    if (!integer(o.depreciationYears,1,100)) errors.push('Enter a depreciation life of 1 to 100 whole years.');
  }
  if (o.workingCapitalEnabled && ![o.receivableDays,o.payableDays].every(d=>finite(d) && d>=0))
    errors.push('Enter non-negative payment periods for both receivables and payables.');
  if (o.constructionEnabled) {
    if (!integer(o.constructionYears,1,10)) errors.push('Enter a construction period of 1 to 10 whole years.');
    const shares=o.constructionShares;
    if (!Array.isArray(shares) || shares.length!==o.constructionYears || !Array.from(shares).every(x=>within(x,0,100))
      || Math.abs(sum(shares)-100)>1e-6) errors.push('Enter one spending share per construction year, totalling 100%.');
  }
  if (o.maintenanceReserveEnabled && !integer(o.reserveYears,1,100))
    errors.push('Enter 1 to 100 whole years of maintenance reserve funding.');
  return errors;
}

/**
 * Same convention as the simulation: return a rate only for a unique, simple IRR.
 * The polynomial is in x = 1/(1+IRR). Its derivative partitions x > 0 into
 * monotone intervals. Evaluate in log(x) and reverse the polynomial above 1
 * to avoid overflow on long schedules. No arbitrary choice of a solver seed.
 */
function annualIrr(flows:number[]):number|null {
  if (!(flows[0]<0) || !flows.some(x=>x>0)) return null;
  function roots(values:number[]):number[] {
    while (values.length && values[0]===0) values.shift();
    while (values.length && values[values.length-1]===0) values.pop();
    const nonzero=values.filter(x=>x!==0);
    const changes=nonzero.filter((x,i)=>i>0 && (x>0)!==(nonzero[i-1]>0)).length;
    if (!changes) return [];
    const scale=Math.max(...values.map(Math.abs));
    const c=values.map(x=>x/scale);
    const derivative=c.slice(1).map((x,i)=>x*(i+1));
    const limits=[-710,...(changes>1 ? roots(derivative) : []),710];
    function evaluate(logX:number) {
      const factor=Math.exp(-Math.abs(logX));
      let value=0, magnitude=0;
      for (let i=0;i<c.length;i++) {
        const x=c[logX>0 ? i : c.length-1-i];
        value=value*factor+x;
        magnitude=magnitude*factor+Math.abs(x);
      }
      return value/magnitude;
    }
    const found:number[]=[];
    for (let i=1;i<limits.length;i++) {
      let a=limits[i-1], b=limits[i];
      const left=evaluate(a), right=evaluate(b);
      // Tangencies and unresolved very close roots cannot support a headline IRR.
      if (Math.abs(right)<1e-11) found.push(b);
      if (Math.abs(left)<1e-11 || Math.abs(right)<1e-11 || (left>0)===(right>0)) continue;
      for (let n=0;n<75;n++) {
        const m=(a+b)/2;
        if ((evaluate(m)>0)===(left>0)) a=m;
        else b=m;
      }
      found.push((a+b)/2);
    }
    return found;
  }
  const solutions=roots([...flows]);
  if (solutions.length!==1) return null;
  const root=solutions[0], rate=Math.expm1(-root);
  if (!finite(rate) || rate<=-1) return null;
  const terms=flows.map((v,t)=>v*Math.exp(root*(root>0 ? t-flows.length+1 : t)));
  const slope=sum(terms.map((v,t)=>v*t));
  if (Math.abs(slope)<=1e-9*sum(terms.map(Math.abs))) return null;
  return rate;
}

function taxSchedule(o:FinanceOptions) {
  let losses=0;
  return (income:number) => {
    if (!o.taxEnabled) return 0;
    const taxable=income-losses;
    losses=o.lossCarryforward ? Math.max(0,-taxable) : 0;
    return Math.max(taxable,0)*o.taxPct/100;
  };
}

/** Each future replacement is prefunded evenly, starting no earlier than commissioning. */
function reserveTargets(replacements:number[], years:number):number[] {
  const targets=replacements.map(()=>0);
  replacements.forEach((amount,due)=>{
    const start=Math.max(0,due-years);
    for (let t=start;t<due;t++) targets[t]+=Math.max(0,amount)*(t-start+1)/(due-start);
  });
  return targets;
}

function validSchedule(financial:Data, life:number) {
  if (!finite(financial?.net_capex) || !Array.isArray(financial.years) || financial.years.length!==life) return false;
  return Array.from(financial.years as Data[]).every((r,t)=>r?.year===t+1 && finite(r.factor) && r.factor>0 &&
    [r.revenue,r.opex,r.replacement,r.residual].every(finite));
}

/**
 * Positive cost rows are subtracted once. Against BAU every operating amount
 * and the funded net investment are incremental. ENS is a non-cash valuation.
 * The schedule never re-runs dispatch or changes the optimizer's objective.
 */
export function projectFinance(entry:Data, options:Partial<FinanceOptions>={}):FinanceResult {
  const o={...financeDefaults,...options};
  const project=entry?.result?.financial, baseline=entry?.bau?.financial;
  const incremental=!!entry?.bau || entry?.inputs?.settings?.use_bau===true;
  const life=project?.years?.length;
  const errors=financeIssues(options,life);
  const invalid=(message?:string):FinanceResult=>({
    errors:message ? [...errors,message] : errors,notices:[],incremental,rows:[],
    netCapex:0,debt:0,equity:0,fee:0,constructionInterest:0,initialDsra:0,
    projectNpv:null,equityNpv:null,projectIrr:null,equityIrr:null,minDscr:null,avgDscr:null,covenantMet:null,
  });
  if (!validSchedule(project,life)) return invalid('Recalculate the design to obtain a complete annual cash flow.');
  if (incremental && (!validSchedule(baseline,life) || baseline.years.some((r:Data,i:number)=>
    Math.abs(r.factor-project.years[i].factor)>1e-10*Math.max(r.factor,project.years[i].factor))))
    return invalid('Recalculate the baseline and project with matching years and discount factors.');
  if (errors.length) return invalid();

  const notices:string[]=[];
  const netCapex=project.net_capex-(baseline?.net_capex??0);
  const basis=Math.max(netCapex,0);
  const debt=o.debtEnabled ? basis*o.debtPct/100 : 0;
  if (o.debtEnabled && !debt) notices.push('No positive net investment to finance for this design. No loan was drawn.');
  const rate=debt ? o.interestPct/100 : 0;
  const fee=debt ? debt*o.feePct/100 : 0;
  const n=debt ? o.tenor-o.grace : 1;
  const annuity=rate ? debt*rate/(-Math.expm1(-n*Math.log1p(rate))) : debt/n;
  const build=o.constructionEnabled ? o.constructionYears : 0;
  const spending=build ? o.constructionShares : [100];
  const initialFactor=project.years[0].factor;
  const operatingFactor=Math.pow(initialFactor,build);
  const equityRate=o.debtEnabled ? o.equityDiscountPct : null;
  const years:Data[]=project.years;
  const delta=(i:number,key:string):number=>i<0 ? 0 : years[i][key]-(baseline?.years[i][key]??0);
  const extra=(year:number,kind:FinanceItem['kind']):number=>{
    if (!(kind==='cost' ? o.extraCostsEnabled : o.extraRevenueEnabled)) return 0;
    // Amounts are entered in calculation currency at their own first active year.
    return sum(o.items.filter(v=>v?.kind===kind && year>=v.start && year<=v.end)
      .map(v=>v.amount*Math.pow(1+v.escalationPct/100,year-v.start)))*(entry._reporting_factor??1);
  };
  const replacements=[0,...years.map((_,i)=>delta(i,'replacement'))];
  const maintenance=o.maintenanceReserveEnabled ? reserveTargets(replacements,o.reserveYears) : [];
  const projectTaxes=taxSchedule(o), equityTaxes=taxSchedule(o);
  const rows:FinanceRow[]=[];
  let closingDebt=0, workingCapital=0, maintenanceReserve=0, bookValue=basis;
  let constructionInterest=0;
  for (let period=0;period<=build+life;period++) {
    const year=period-build, operating=year>0, i=year-1;
    const discountFactor=operating ? operatingFactor*years[i].factor : Math.pow(initialFactor,period);
    const equityDiscountFactor=equityRate===null ? discountFactor : Math.pow(1+equityRate/100,-period);
    const extraRevenue=extra(year,'revenue'), extraCosts=extra(year,'cost');
    const revenue=delta(i,'revenue')+extraRevenue, opex=delta(i,'opex')+extraCosts, ebitda=revenue-opex;
    const replacement=delta(i,'replacement'), residual=delta(i,'residual');
    const share=(spending[period]??0)/100;
    const capex=netCapex*share, drawdown=debt*share, openingDebt=closingDebt;
    const interest=openingDebt*rate;
    if (!operating) constructionInterest+=interest;
    const upfront=period===0 ? fee : 0;

    // Tax book: net investment at commissioning, replacement cohorts from the
    // following year, and disposal proceeds less remaining book value at exit.
    let depreciation=0, disposalGain=0;
    if (operating && o.taxEnabled) {
      const start=Math.max(1,year-o.depreciationYears);
      const additions=sum(replacements.slice(start,year).map(x=>Math.max(0,x)));
      const depreciable=(year<=o.depreciationYears ? basis : 0)+additions;
      depreciation=Math.min(bookValue,depreciable/o.depreciationYears);
      bookValue=Math.max(0,bookValue-depreciation)+Math.max(replacement,0);
      if (year===life) disposalGain=residual-bookValue;
    }
    const ebit=ebitda-depreciation;
    const ebt=ebit+disposalGain-interest;
    const projectTax=operating ? projectTaxes(ebit+disposalGain) : 0;
    const tax=operating ? equityTaxes(ebt) : 0;
    const netIncome=ebt-tax;
    const wc=operating && year<life && o.workingCapitalEnabled ?
      (revenue*o.receivableDays-opex*o.payableDays)/365 : 0;
    const changeInWorkingCapital=wc-workingCapital;
    workingCapital=wc;
    const reserve=maintenance[year]??0;
    const maintenanceChange=reserve-maintenanceReserve;
    maintenanceReserve=reserve;
    const cashFlow=ebitda-replacement+residual-capex;
    const projectCashFlow=cashFlow-projectTax-changeInWorkingCapital-maintenanceChange;
    const cfads=operating ? cashFlow-tax-changeInWorkingCapital-maintenanceChange : 0;
    let principal=0;
    if (debt>0 && year>o.grace && year<=o.tenor) {
      const payment=o.repayment==='linear' ? debt/n :
        (o.repayment==='sculpted' ? cfads/o.targetDscr : annuity)-interest;
      principal=year===o.tenor ? openingDebt : Math.min(openingDebt,Math.max(0,payment));
    }
    closingDebt=openingDebt+drawdown-principal;
    const debtService=operating ? interest+principal : 0;
    const dscr=debtService>0 ? cfads/debtService : null;
    rows.push({
      period,year,operating,extraRevenue,extraCosts,revenue,opex,ebitda,depreciation,ebit,disposalGain,interest,ebt,tax,netIncome,
      projectTax,workingCapital,changeInWorkingCapital,capex,replacement,residual,cashFlow,projectCashFlow,cfads,
      openingDebt,drawdown,constructionInterest:operating ? 0 : interest,principal,debtService,closingDebt,
      fee:upfront,dsra:0,dsraChange:0,maintenanceReserve,maintenanceChange,dscr,discountFactor,equityDiscountFactor,
      equityCashFlow:cashFlow-tax-changeInWorkingCapital-maintenanceChange+drawdown-interest-principal-upfront,
    });
  }

  // The debt reserve is funded after service. It must not inflate CFADS or DSCR.
  if (debt && o.dsraEnabled) {
    for (let i=build;i<rows.length;i++) {
      const row=rows[i];
      row.dsra=(rows[i+1]?.debtService??0)*o.dsraMonths/12;
      row.dsraChange=row.dsra-(rows[i-1]?.dsra??0);
      row.equityCashFlow-=row.dsraChange;
    }
  }
  const ratios=rows.map(r=>r.dscr).filter(finite);
  const minDscr=ratios.length ? Math.min(...ratios) : null;
  const avgDscr=ratios.length ? sum(ratios)/ratios.length : null;
  const covenantMet=minDscr===null ? null : minDscr+1e-10>=o.targetDscr;
  if (covenantMet===false) notices.push('Debt service coverage falls below the target in at least one year.');
  const projectNpv=sum(rows.map(r=>r.projectCashFlow*r.discountFactor));
  const equityNpv=sum(rows.map(r=>r.equityCashFlow*r.equityDiscountFactor));
  if (![projectNpv,equityNpv].every(finite) ||
      rows.some(r=>Object.values(r).some(v=>typeof v==='number' && !finite(v))))
    return invalid('The selected assumptions exceed the numeric range. Review cash flows and discount rates.');
  return {
    errors,notices,incremental,rows,netCapex,debt,equity:netCapex-debt,fee,constructionInterest,initialDsra:rows[build].dsra,
    projectNpv,equityNpv,projectIrr:annualIrr(rows.map(r=>r.projectCashFlow)),
    equityIrr:annualIrr(rows.map(r=>r.equityCashFlow)),minDscr,avgDscr,covenantMet,
  };
}
