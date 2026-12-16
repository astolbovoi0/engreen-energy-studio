"""PV and storage production cost, distinct from system NPC and financial NPV."""
import existing_assets
import system_config

SOLAR = ('pv', 'battery', 'power')


def factored(year, field, amounts, retained=()):
    """Price (component, amount) pairs. Zero overrides the common factor."""
    common = year[field]
    if any(field+'_'+key in year for key, _ in amounts) or any(field+'_'+key in year for key, _ in retained):
        return sum(amount * year.get(field+'_'+key, common)
                   for group in (amounts, retained) for key, amount in group)
    # Preserve the aggregation order for projects with shared factors.
    total = sum(amount for _, amount in amounts)
    for _, amount in retained:
        total += amount
    return total * common


def calculate(p, z, annual, boq, rows, baseline, old_basis, *, breakdown=None):
    """Discount useful solar generation at the PV bus exactly once.

    Count direct demand, exports and energy sent to the battery when generated.
    Neither imports, diesel generation nor subsequent discharges add solar kWh.
    Only newly purchased equipment enters at year zero. Retained assets bear
    future costs and residual credits in proportion to their retained capacity.
    The BAU opening amount is unallocated and cannot be attributed to PV.
    """
    energy = sum((year['pv'] - year['curtail']) * flow['factor']
                 for year, flow in zip(annual, rows))
    if energy <= 1e-9 and breakdown is None:
        return None
    s = p['settings']
    assets = boq['assets']
    components = p['bau_components' if baseline else 'components']
    independent = baseline and existing_assets.independent(p)
    split = existing_assets.resolve(p, z, baseline)
    reference = existing_assets.reference(p)
    retained = {}
    for key in SOLAR:
        if independent and system_config.selected(p, key, 'bau_components'):
            retained[key] = 1.
        elif not baseline and split['retained'][key] > 0 and reference[key] > 0:
            retained[key] = split['retained'][key] / reference[key]
    basis = sum(assets[k] for k in SOLAR)
    cost = 0. if baseline else basis
    split_repairs = None
    if independent:
        direct_om = []
    elif s['om_mode'] == 'Component percentages':
        direct_om = [(k, assets[k] * components[k]['om'] / 100) for k in SOLAR]
    else:
        # Payroll and billing are shared or commercial costs. Only monitoring
        # and repairs attributable to PV / BESS are direct production costs.
        pv = split['total']['pv']
        monitoring = s['monitoring_fixed'] if pv < s['monitoring_threshold'] else pv * s['monitoring_per_kw']
        direct_om = [('pv', monitoring + basis * s['repairs_pct'] / 100)]
        split_repairs = [('pv', monitoring)] + [(k, assets[k] * s['repairs_pct'] / 100) for k in SOLAR]
    for y, flow in zip(p['years'], rows):
        n = y['year']
        maintenance = direct_om
        if split_repairs and any('om_factor_'+k in y for k in SOLAR):
            maintenance = split_repairs
        renewals, old_om, old_renewals = [], [], []
        residual = 0.
        if not independent:
            for k in SOLAR:
                c = components[k]
                if c['replacement_year'] == n:
                    renewals.append((k, assets[k] * c['replacement_pct'] / 100))
                if n == s['life']:
                    residual += assets[k] * c['residual'] / 100
        for key, fraction in retained.items():
            upkeep, replacement, credit = existing_assets.lifecycle(p, key, n, old_basis)
            old_om.append((key, upkeep * fraction))
            old_renewals.append((key, replacement * fraction))
            residual += credit * fraction
        om = factored(y, 'om_factor', maintenance, old_om)
        renewal = factored(y, 'replacement_factor', renewals, old_renewals)
        if breakdown is not None:
            breakdown.append((om, renewal, residual))
        cost += (om + renewal - residual) * flow['factor']
    return cost / energy if energy > 1e-9 else None

