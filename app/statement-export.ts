import {reportingEntry} from './currency-inputs.ts';
import {advancedFinance} from './finance-mode.ts';
import {financeDefaults,projectFinance,type FinanceOptions,type FinanceRow} from './project-finance.ts';

type D=Record<string,any>;
type Row=FinanceRow&{assetValue:number;netAssets:number;bookEquity:number;funding:number;check:number};
type Amount=number|null;
type Line=[Exclude<keyof Row,'operating'>,string,('total'|'ratio')?];
const flags=['debtEnabled','taxEnabled','workingCapitalEnabled','maintenanceReserveEnabled','extraCostsEnabled','extraRevenueEnabled','constructionEnabled'] as const;

export function hasFinancialStatement(project:D){
  return advancedFinance(project)&&flags.some(k=>project.financial_analysis?.options?.[k]);
}

/** One selection of rows and one calculation for Economics and the annual workbook. */
export function financialStatement(project:D,entry:D,currency:string){
  const o:FinanceOptions={...financeDefaults,...project.financial_analysis?.options};
  const result=projectFinance(entry,o);
  const debt=result.debt>0;
  let assetValue=0,bookEquity=0;
  // Retain zero unrestricted cash. Negative equity cash flows are contributions,
  // positive ones distributions. Fees reduce equity at the initial draw.
  const rows:Row[]=result.rows.map(row=>{
    assetValue+=row.capex+row.replacement-row.depreciation+row.disposalGain-row.residual;
    bookEquity+=row.netIncome-row.fee-row.equityCashFlow;
    const netAssets=assetValue+row.workingCapital+row.maintenanceReserve+row.dsra;
    const funding=bookEquity+row.closingDebt;
    return {...row,assetValue,bookEquity,netAssets,funding,check:netAssets-funding};
  });
  const capital=o.workingCapitalEnabled;
  const reserve=o.maintenanceReserveEnabled;
  const tax=o.taxEnabled;
  const kpis:{label:string;value:Amount;unit:string}[]=[];
  function stat(label:string,value:Amount,unit=''){kpis.push({label,value,unit});}
  stat('Project NPV',result.projectNpv);
  stat('Project IRR',result.projectIrr,'%');
  if(debt){
    stat('Equity NPV',result.equityNpv);
    stat('Equity IRR',result.equityIrr,'%');
    stat('Minimum DSCR',result.minDscr,'×');
    stat('Target DSCR',o.targetDscr,'×');
  }
  const sections:{name:string;note:string;lines:{label:string;total:boolean;unit:string;values:Amount[]}[]}[]=[];
  function statement(name:string,lines:(Line|false)[],note:string){
    sections.push({name,note,lines:lines.filter((line):line is Line=>!!line).map(([key,label,style])=>({
      label,total:style==='total',unit:style==='ratio'?'×':'',values:rows.map(r=>r[key]),
    }))});
  }
  statement('Income statement',[
    ['revenue','Revenue'],o.extraRevenueEnabled&&['extraRevenue','Of which additional revenue'],
    ['opex','Operating costs'],o.extraCostsEnabled&&['extraCosts','Of which additional costs'],
    ['ebitda','EBITDA','total'],tax&&['depreciation','Depreciation'],tax&&['ebit','EBIT','total'],
    tax&&['disposalGain','Gain on disposal'],debt&&['interest','Interest'],
    tax&&['ebt','Profit before tax'],tax&&['tax','Income tax'],tax&&['netIncome','Net income','total']
  ],result.incremental?'Avoided grid and fuel purchases appear as lower operating costs.':'Revenue includes applicable energy sales and fees.');
  statement('Project cash flow',[
    ['ebitda','EBITDA'],['capex','Net investment'],['replacement','Replacements'],['residual','Residual value'],
    ['cashFlow','Operating and investment cash flow','total'],tax&&['projectTax','Tax before financing'],
    capital&&['workingCapital','Working capital'],capital&&['changeInWorkingCapital','Change in working capital'],
    reserve&&['maintenanceChange','Change in maintenance reserve'],
    ['projectCashFlow','Project cash flow','total']
  ],'Project returns use the project discount rate before financing. Year 0 is commissioning.');
  if(debt){
    const average=result.avgDscr===null?'-':result.avgDscr.toLocaleString('en-GB',{maximumFractionDigits:2})+'×';
    statement('Debt schedule & coverage',[
      ['openingDebt','Opening loan'],['drawdown','Drawdown'],['interest','Interest'],['principal','Principal'],
      ['closingDebt','Closing loan','total'],['cfads','Cash available for debt service'],['debtService','Debt service'],
      ['dscr','DSCR','ratio'],o.dsraEnabled&&['dsra','Debt service reserve']
    ],'DSCR is the cash available for debt service divided by interest and principal due in each operating year. Average DSCR '+average+'.');
    statement('Equity cash flow',[
      ['cashFlow','Operating and investment cash flow'],tax&&['tax','Tax after interest'],
      capital&&['changeInWorkingCapital','Change in working capital'],reserve&&['maintenanceChange','Change in maintenance reserve'],
      ['drawdown','Drawdown'],['fee','Upfront fee'],['interest','Interest'],['principal','Principal'],
      o.dsraEnabled&&['dsraChange','Change in debt service reserve'],['equityCashFlow','Equity cash flow','total']
    ],'Negative values in the equity cash flow are injections. Positive values are available for distribution.');
  }
  if(tax)statement('Balance sheet · net funding',[
    ['assetValue','Net fixed assets'],capital&&['workingCapital','Net working capital'],
    reserve&&['maintenanceReserve','Maintenance reserve'],debt&&o.dsraEnabled&&['dsra','Debt service reserve'],
    ['netAssets','Net invested capital','total'],debt&&['closingDebt','Debt'],['bookEquity','Equity'],
    ['funding','Total funding','total'],['check','Balance difference']
  ],'All surplus cash is distributed and deficits are funded by equity. The balance difference should be zero.');
  const scope=result.incremental?'Additional cash flows compared with BAU':'Project cash flows';
  return {
    currency,errors:result.errors,notices:result.notices,kpis,sections,
    description:scope+' · '+currency+' · '+(tax?'After tax':'Before tax')+'. Net cash only. The value of unserved energy is excluded. Costs are shown as positive amounts and subtracted once.',
    periods:rows.map(r=>({year:r.year,label:r.year>=0?'Year '+r.year:'Build '+(r.period+1)})),
  };
}

/** Entry is the raw candidate in calculation currency. No dispatch arrays enter the payload. */
export function statementForExport(project:D,entry:D){
  if(!hasFinancialStatement(project))return undefined;
  const view=reportingEntry(entry,entry.inputs?.settings??project.settings);
  const statement=financialStatement(project,view,view.inputs?.settings?.base_currency??project.settings.base_currency);
  if(statement.errors.length)throw new Error(statement.errors.join(' '));
  return statement;
}
