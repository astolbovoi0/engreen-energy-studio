type D = Record<string, any>;

/** Missing values must not become zero in a financial comparison. */
export function finiteNumber(value: unknown): number | null {
  if (value === null || value === undefined || value === '' || typeof value === 'boolean') return null;
  if (typeof value !== 'number' && typeof value !== 'string') return null;
  if (typeof value === 'string' && !value.trim()) return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

/** The investment benefit is available only for an explicitly simulated BAU. */
export function incrementalNpv(entry?: D): number | null {
  if (entry?.result?.npv_basis !== 'Versus BAU') return null;
  const project = finiteNumber(entry.result.financial?.npv);
  const bau = finiteNumber(entry.bau?.financial?.npv);
  return project === null || bau === null ? null : project - bau;
}

function discountedUnservedCost(financial?: D): number | null {
  if (!Array.isArray(financial?.years) || !financial.years.length) return null;
  let total = 0;
  for (const year of financial.years) {
    const cost = finiteNumber(year.unserved_cost), factor = finiteNumber(year.factor);
    if (cost === null || factor === null) return null;
    total += cost * factor;
  }
  return total;
}

/** Positive values mean that reduced unserved energy increases the model's NPV. */
export function unservedValueContribution(entry?: D): number | null {
  if (incrementalNpv(entry) === null) return null;
  const project = discountedUnservedCost(entry?.result?.financial);
  const bau = discountedUnservedCost(entry?.bau?.financial);
  return project === null || bau === null ? null : bau - project;
}

export type ComparisonRow = {
  key: string;
  label: string;
  unit: 'currency' | 'kWh' | '%';
  bau: number | null;
  project: number | null;
  difference: number | null;
  emphasis?: boolean;
};

const firstYear = (rows?: D[]) => Array.isArray(rows) ? rows.find(row => finiteNumber(row.year) !== null)?.year : undefined;
const yearRow = (rows: D[] | undefined, year: unknown): D | undefined => Array.isArray(rows) ? rows.find(row => String(row.year) === String(year)) : undefined;
const subtract = (a: number | null, b: number | null) => a === null || b === null ? null : a - b;

/** Match by economic year, never by row position or by totals with different horizons. */
export function annualComparisons(entry?: D): {year: number | null; financial: ComparisonRow[]; energy: ComparisonRow[]} {
  const result = entry?.result || {};
  const year = firstYear(result.financial?.years) ?? firstYear(result.annual);
  const comparable = incrementalNpv(entry) !== null;
  const projectFinancial = yearRow(result.financial?.years, year);
  const bauFinancial = comparable ? yearRow(entry?.bau?.financial?.years, year) : undefined;
  const projectEnergy = yearRow(result.annual, year);
  const bauEnergy = comparable ? yearRow(entry?.bau?.annual, year) : undefined;
  function row(key: string, label: string, unit: ComparisonRow['unit'], projectSource?: D, bauSource?: D, emphasis = false): ComparisonRow {
    const project = finiteNumber(projectSource?.[key]), bau = finiteNumber(bauSource?.[key]);
    return {key, label, unit, bau, project, difference: subtract(project, bau), emphasis};
  }
  const financial = [
    ['grid_cost', 'Grid purchases'],
    ['diesel_cost', 'Diesel fuel'],
    ['om', 'Operation & maintenance'],
    ['unserved_cost', 'Unserved energy valuation'],
    ['revenue', 'Total revenue'],
    ['replacement', 'Replacements'],
    ['residual', 'Residual value'],
    ['cash', 'Net annual economic flow'],
  ].map(([key, label]) => row(key, label, 'currency', projectFinancial, bauFinancial, key === 'cash'));
  const servedPct = (source?: D) => {
    const load = finiteNumber(source?.load), served = finiteNumber(source?.served);
    return load !== null && load > 0 && served !== null ? 100 * served / load : null;
  };
  const projectPct = servedPct(projectEnergy), bauPct = servedPct(bauEnergy);
  const energy: ComparisonRow[] = [
    row('load', 'Load demand', 'kWh', projectEnergy, bauEnergy),
    {key: 'served_pct', label: 'Load served', unit: '%', bau: bauPct, project: projectPct, difference: subtract(projectPct, bauPct), emphasis: true},
    ...[['unserved', 'Unserved energy'], ['grid', 'Grid imports'], ['diesel', 'Diesel generation'], ['pv', 'PV production']].map(([key, label]) => row(key, label, 'kWh', projectEnergy, bauEnergy)),
  ];
  return {year: finiteNumber(year), financial, energy};
}

export type BudgetLimit = {
  label: string;
  limit: number | null;
  investment: number | null;
  remaining: number | null;
  within: boolean | null;
};
export type BudgetSummary = {
  mode: 'None' | 'Shared' | 'Separate';
  referenceOnly: boolean;
  grossInvestment: number | null;
  countedInvestment: number | null;
  outsideInvestment: number | null;
  limits: BudgetLimit[];
};

/** Budget status describes an actual limit; an unconstrained run is never labelled within budget. */
export function budgetSummary(entry?: D): BudgetSummary {
  const actual = entry?.case || {}, reference = entry?.budget_reference;
  const useReference = reference && ['Shared', 'Separate'].includes(reference.budget_mode);
  const source = useReference ? reference : actual;
  const mode: BudgetSummary['mode'] = ['Shared', 'Separate'].includes(source.budget_mode) ? source.budget_mode : 'None';
  const referenceOnly = mode !== 'None' && (entry?.budget_variant === 'without' || actual.budget_mode === 'None');
  const boq = entry?.result?.boq || {};
  const grossInvestment = finiteNumber(boq.gross);
  // The engine compares prices in calculation currency. Scale the same
  // numerical tolerance for an already converted results view.
  const tolerance = 1e-7 * (finiteNumber(entry?._reporting_factor) ?? 1);
  function limit(label: string, maximum: unknown, spent: unknown): BudgetLimit {
    const cap = finiteNumber(maximum), investment = finiteNumber(spent);
    const balance = subtract(cap, investment);
    const remaining = balance !== null && Math.abs(balance) <= tolerance ? 0 : balance;
    return {label, limit: cap, investment, remaining, within: remaining === null ? null : remaining >= 0};
  }
  let limits: BudgetLimit[] = [];
  // Older saved runs counted every applicable cost. Preserve that meaning
  // only when the explicit budget amounts are absent, never for a zero.
  if (mode === 'Shared') limits = [limit('Project budget', source.total_budget,
    Object.hasOwn(boq,'budget_gross') ? boq.budget_gross : grossInvestment)];
  if (mode === 'Separate') {
    const assets = (Object.hasOwn(boq,'budget_assets') ? boq.budget_assets : boq.assets) || {};
    const membership = entry?.inputs?.configuration?.components;
    const battery = finiteNumber(assets.battery), power = finiteNumber(assets.power);
    if (membership?.pv !== false) limits.push(limit('Solar PV', source.pv_budget, assets.pv));
    if (membership?.battery !== false) limits.push(limit('BESS + PCS', source.bess_budget, battery === null || power === null ? null : battery + power));
  }
  const countedInvestment = limits.length && limits.every(l => l.investment !== null)
    ? limits.reduce((sum,l) => sum + l.investment!,0) : null;
  const outside = subtract(grossInvestment,countedInvestment);
  const outsideInvestment = outside !== null && Math.abs(outside) <= tolerance ? 0 : outside;
  return {mode, referenceOnly, grossInvestment, countedInvestment, outsideInvestment, limits};
}


export type ReturnMetric = {value: number | null; status: string; explanation: string};
/** Use the certified incremental return; an undefined rate is never a zero. */
export function investmentReturns(entry?: D): {economic: ReturnMetric; financial: ReturnMetric} {
  const result = entry?.result || {};
  const explanations: Record<string, string> = {
    OK_UNIQUE: 'A unique annual return was found for the incremental investment.',
    NO_BAU_REFERENCE: 'A simulated BAU reference is required to calculate this return.',
    NOT_CALCULATED: 'This saved result predates the incremental IRR calculation. Recalculate to obtain the return.',
    ZERO_INITIAL_INVESTMENT: 'The initial incremental investment is zero; IRR cannot rank this design.',
    NO_INITIAL_OUTFLOW: 'There is no initial incremental cash outflow; IRR cannot rank this design.',
    NO_SIGN_CHANGE: 'The incremental flows do not change sign, so no investment IRR is available.',
    NO_ROOT: 'No valid annual IRR root was found for these incremental flows.',
    MULTIPLE_ROOTS: 'The incremental flows have more than one IRR. No single rate is used for ranking.',
    AMBIGUOUS_NUMERICAL: 'The numerical root is ambiguous. No rate is used for ranking.',
    AMBIGUOUS_REPEATED_OR_CLOSE_ROOTS: 'Repeated or closely spaced roots make the IRR ambiguous.',
    INVALID_CASH_FLOW: 'The incremental cash-flow series is incomplete or invalid.',
  };
  function metric(key: 'irr' | 'financial_irr'): ReturnMetric {
    let status = result[key + '_status'] || (entry?.bau || entry?.bau_ref ? 'NOT_CALCULATED' : 'NO_BAU_REFERENCE');
    if (result.irr_basis !== 'Versus BAU' && status !== 'NOT_CALCULATED') status = 'NO_BAU_REFERENCE';
    const raw = finiteNumber(result[key]);
    if (status === 'OK_UNIQUE' && raw === null) status = 'INVALID_CASH_FLOW';
    return {value: status === 'OK_UNIQUE' && raw !== null ? raw * 100 : null, status, explanation: explanations[status] || 'This return is not available for ranking.'};
  }
  return {economic: metric('irr'), financial: metric('financial_irr')};
}
