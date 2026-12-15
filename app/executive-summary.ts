import {exportName} from './export-name.ts';
import {reportingEntry} from './currency-inputs.ts';
import {energyFlowSummary} from './energy-flow.ts';
import {kpiValues} from './financial-kpis.ts';
import {budgetSummary, finiteNumber as num, incrementalNpv, investmentReturns, unservedValueContribution} from './financial-comparison.ts';

type D = Record<string, any>;
const componentLabels = [
  ['pv', 'Solar PV', 'kWp'], ['battery', 'Battery', 'kWh'], ['power', 'Battery inverter', 'kW'],
  ['diesel', 'Generator', 'kW'], ['grid', 'Grid import limit', 'kW'],
];
function yearOf(rows: D[] | undefined, year: number | null): D | undefined {
  return year === null || !Array.isArray(rows) ? undefined : rows.find(row=>num(row?.year)===year);
}

export function printName(project: string, scenario: string, year: number | null, now = new Date()) {
  // The print destination supplies the PDF extension.
  return exportName({settings:{name:project}},year?'Summary_Y'+year:'Summary','pdf',scenario,now).slice(0,-4);
}

function selectionBasis(entry: D) {
  const settings = entry.inputs?.settings||{}, search = entry.search||{}, result = entry.result||{};
  if (search.error) return 'The search could not identify an eligible design. Review the investment limits and the minimum sizes before using these figures.';
  if (entry.manual_override) return 'This study evaluates the selected sizes directly. An earlier search may have used different sizes.';
  if (settings.study !== 'Optimize' && !search.method) return 'The simulation uses the specified equipment sizes. No size search was performed.';
  const precision = search.optimization_precision || settings.optimization_precision || 'Quick';
  const full = num(search.full_horizon_designs), year = num(search.sizing_year ?? result.sizing_year?.year);
  const oneYear = (result.financial?.years?.length ?? settings.life) === 1;
  const scope = oneYear || precision === 'Detailed'
    ? 'Each candidate was assessed over the project life.'
    : precision === 'Standard'
      ? 'After an initial screen, the model compared '+(full === null ? 'selected designs' : full.toLocaleString('en-GB')+' design'+(full === 1 ? '' : 's'))+' over the project life.'
      : 'The search projected '+(year ? 'year '+year : 'a representative year')+' over the project life. The reported values use the final project schedule.';
  const priority = search.budget_policy === 'Use available budget' ? 'Budget use took priority over the objective. ' : '';
  const goal = settings.objective;
  const target = goal === 'Multi-objective'
    ? 'This design represents a trade-off among '+(Array.isArray(settings.pareto_objectives) ? settings.pareto_objectives.join(' and ') : 'the selected objectives')+'.'
    : goal === 'Max load served' ? 'The search prioritised serving demand, then lower lifetime costs.'
    : goal === 'Max IRR' ? 'The search targeted the highest eligible economic IRR.'
    : goal === 'Max NPV' ? 'The search targeted the highest NPV relative to business as usual.'
    : 'The search used the selected project objective.';
  const screened = precision==='Standard' && !oneYear;
  const count = screened ? num(search.screening_designs ?? search.evaluated_designs) : num(search.evaluated_designs ?? search.evaluations);
  return [priority+target, precision+' precision'+(count===null?'':' · '+count.toLocaleString('en-GB')+(screened?' screened':' evaluated'))+'.',scope,
    search.verification_changed_sizes ? 'Lifetime checks changed the initial selection.' : '',
    search.complete && (oneYear || precision!=='Quick') ? 'The complete permitted grid was checked.' : 'Other sizes may improve the result.'].join(' ');
}

/** Always compare like economic years. Work only with stored, annualized totals,
 * never with a dispatch preview or by multiplying a single year across the life. */
export function executiveReport(raw: D, currency: string, requestedYear?: number | null, kpis?:string[]) {
  const entry = reportingEntry(raw), result = entry.result||{}, settings = entry.inputs?.settings||{};
  const config = entry.inputs?.configuration, fin = result.financial||{};
  currency = entry._reporting_currency || currency || settings.base_currency;
  const npv = incrementalNpv(entry), baseline = npv !== null ? entry.bau : undefined;
  const years = [...new Set<number>((Array.isArray(result.annual) && result.annual.length ? result.annual : fin.years || [])
    .map((row:D)=>num(row.year)).filter((year:number|null)=>year!==null))].sort((a,b)=>a-b);
  const year = requestedYear!=null && years.includes(requestedYear) ? requestedYear : (years[0]??null);
  const a = yearOf(result.annual,year), b = yearOf(baseline?.annual,year);
  const proj = yearOf(fin.years,year), bau = yearOf(baseline?.financial?.years,year);
  const flow = a ? energyFlowSummary(entry,year) : null;
  const equipment = componentLabels.map(([key,label,unit])=>({
    key, label, unit,
    bau:num(baseline?.total_sizes?.[key] ?? baseline?.sizes?.[key]),
    project:num(result.total_sizes?.[key] ?? result.sizes?.[key]),
    added:num(result.new_sizes?.[key] ?? result.sizes?.[key]),
  })).filter(asset=>(asset.project??0)>0 || (asset.bau??0)>0);
  const has = (key:string)=>equipment.some(item=>item.key===key);
  const diesel = has('diesel') || !!proj?.fuel_litres || !!bau?.fuel_litres;
  const grid = has('grid') || !!a?.grid || !!b?.grid;
  const emissions = config?.emissions === true || (!config && (settings.diesel_emissions>0 || settings.grid_emissions>0));
  const factors = [
    ...(grid ? [{label:'Grid',value:num(settings.grid_emissions),unit:'kg CO₂/kWh'}] : []),
    ...(diesel ? [{label:'Diesel',value:num(settings.diesel_emissions),unit:'kg CO₂/L'}] : []),
  ];
  const factorMissing = factors.some(f=>f.value===null || f.value<0);
  const factorZero = factors.some(f=>f.value===0);
  const showCO2 = emissions && factors.length>0;
  function change(label:string,unit:string,project:unknown,reference:unknown,digits=0) {
    const p = num(project), b = num(reference);
    return {label,unit,project:p,bau:b,saving:p===null||b===null ? null : b-p,digits};
  }
  // A saved choice also controls the PDF. Never expose an unselected
  // operating cost or OPEX saving in a second row of the energy comparison.
  const highlights = kpis===undefined ? undefined : kpiValues(entry,currency,kpis,year??1);
  const impact = [
    ...(highlights===undefined ? [change('Operating cost',currency,proj?.opex,bau?.opex)] : []),
    ...(grid ? [change('Grid imports','kWh',a?.grid,b?.grid)] : []),
    ...(diesel ? [change('Diesel fuel','L',proj?.fuel_litres,bau?.fuel_litres,1)] : []),
    ...(showCO2 ? [change('Operating emissions','kg CO₂',factorMissing ? null : proj?.emissions,factorMissing ? null : bau?.emissions,1)] : []),
    change('Unserved energy','kWh',a?.unserved,b?.unserved,2),
  ];
  const budget = budgetSummary(entry);
  const irr = investmentReturns(entry);
  const messages: string[] = [];
  if (entry.search?.error) messages.push('No valid search result. Review this design before use.');
  if (result.feasible === false) messages.push('Diagnostic design. The selected constraints are not all met.');
  if (result.within_budget === false && !budget.referenceOnly) messages.push('Investment exceeds an active budget.');
  if (result.audit?.status==='warning' || flow?.inconsistent) messages.push('Review the balance checks before using these figures.');
  else if (result.audit?.status==='incomplete') messages.push('Some balance checks are incomplete.');
  if (result.annual?.some((row:D)=>row.priority_unserved>1e-6)) messages.push('Some critical demand goes unserved during the study.');
  if (result.discounted_pbp_reversal_year) messages.push('The discounted cash balance becomes negative again in year '+result.discounted_pbp_reversal_year+'.');
  if (settings.objective==='Max IRR' && settings.study==='Optimize' && irr.economic.value===null) messages.push('No unique economic IRR is available for this design.');
  const sources = flow?.sources.filter(source=>source.value!==null && source.value>0) || [];
  const mix = flow?.busBalanced && flow.busSupply && flow.busSupply>0 && !flow.inconsistent
    ? sources.map(source=>({...source,percent:100*source.value!/flow.busSupply!})) : [];
  return {
    highlights, project:String(settings.name||'Energy study'), scenario:String(entry.name||'Project'), currency, year, years,
    life:fin.years?.length || settings.life, estimated:!!(a?.estimated||b?.estimated),
    estimatedCount:result.annual?.filter((row:D)=>row.estimated).length||0,
    budget, basis:selectionBasis(entry), messages, hasBau:!!baseline, equipment, impact, mix, flow,
    factors:showCO2 ? factors : [], factorMissing, factorZero,
    capex:num(result.boq?.gross??fin.gross_capex), net:num(result.boq?.equity??fin.net_capex),
    npv, valuation:unservedValueContribution(entry), irr,
    payback:!baseline?'BAU required':result.discounted_pbp_status==='RECOVERED' && result.discounted_pbp>0?'Year '+result.discounted_pbp:
      result.discounted_pbp_status==='NO_INCREMENTAL_INVESTMENT'?'No extra outlay':result.discounted_pbp_status==='NOT_REACHED'?'Not reached':'—',
    showLcoe:has('pv') || !!fin.lcoe_net, lcoe:num(fin.lcoe_net),
  };
}
