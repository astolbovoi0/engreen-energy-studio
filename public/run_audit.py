"""Reconcile final outputs independently from search scores and dispatch windows."""
import math
from investment import budget_amount


def _side(p, result, baseline):
    s = p['settings']
    b, f, annual = result['boq'], result['financial'], result['annual']
    if not annual or len(annual) != len(f['years']) or len(annual) != len(p['years']):
        raise ValueError('Incomplete time series')
    metrics = {}
    currency = s['base_currency']

    def compare(key, recorded, expected, year=None, unit='kWh'):
        if not math.isfinite(recorded) or not math.isfinite(expected):
            raise ValueError('Non-finite result')
        error = abs(recorded - expected)
        allowed = (1e-6 if unit == 'kWh' else .005) + 1e-10 * max(abs(recorded), abs(expected))
        # Keep a failed check even if a larger absolute difference was within
        # tolerance in a much larger year. Never cancel across years or sides.
        failed = error > allowed
        previous = metrics.get(key)
        if not previous or (failed, error) > (previous['failed'], previous['error']):
            metrics[key] = dict(year=year, error=error, allowed=allowed, unit=unit, failed=failed)

    gross = b['gross']
    if baseline:
        expected_gross = float(p.get('bau_initial_capex', 0))
        investment = expected_gross
    else:
        if 'items' in b:
            expected_gross = math.fsum(row['cost'] for row in b['items'] + b['capex_lines'])
        else:
            expected_gross = math.fsum(b['totals'][n] for n in (17,29,38,46,60,70,78,83,91))
        investment = expected_gross - b['grants'] - s['community_contribution']
    compare('capex', gross, expected_gross, unit=currency)
    compare('gross', f['gross_capex'], expected_gross, unit=currency)
    compare('equity', b['equity'], investment, unit=currency)
    compare('net', f['net_capex'], investment, unit=currency)
    installed = result.get('total_sizes') or result['sizes']
    efficiency = math.sqrt(s['rte'])
    df, discounted, estimated = 1., [], 0
    for y, a, row in zip(p['years'], annual, f['years']):
        n = y['year']
        if n != a['year'] or n != row['year']:
            raise ValueError('Mismatched economic years')
        compare('demand', a['load'], a['served'] + a['unserved'], n)
        compare('bus', a['pv'] + a['grid'] + a['diesel'] + a['discharge'],
                a['served'] + a['distribution_losses'] + a['charge'] + a['curtail'] + a['export'], n)
        compare('loss', a['distribution_losses'], a['served'] * s['distribution_loss'], n)
        if installed['diesel'] or a['diesel'] or a['diesel_to_battery'] or a['diesel_to_load']:
            compare('diesel', a['diesel'], a['diesel_to_battery'] + a['diesel_to_load'], n)
        if installed['battery'] or a['charge'] or a['pv_charge'] or a['diesel_to_battery']:
            compare('charging', a['charge'], a['pv_charge'] + a['diesel_to_battery'] + a.get('grid_to_battery',0), n)
        if a.get('estimated'):
            estimated += 1
        elif installed['battery'] > 0:
            # Opening and closing states describe the physical period. Undo
            # annualisation of the AC flows before testing the change in SOC.
            change = (a['charge'] * efficiency - a['discharge'] / efficiency) / a['factor']
            compare('storage', a['ending_soc'], a['starting_soc'] + change, n)
        revenue = row['retail'] + row['connection_fees'] + a['export_revenue'] + y['capacity_revenue']
        opex = a['grid_cost'] + a['diesel'] / y['diesel_yield'] * y['diesel_price'] + row['om']
        ens = a['unserved'] * s['unserved_cost'] * y['unserved_factor']
        cash = revenue - opex - ens - row['replacement'] + row['residual']
        df /= 1 + y['discount'] / 100
        discounted.append(cash * df)
        compare('revenue', row['revenue'], revenue, n, currency)
        compare('opex', row['opex'], opex, n, currency)
        compare('ens_cost', row['unserved_cost'], ens, n, currency)
        compare('cash', row['cash'], cash, n, currency)
        compare('discounted', row['discounted_cash'], discounted[-1], n, currency)
    npv = math.fsum(discounted) - investment
    compare('npv', f['npv'], npv, unit=currency)
    if not baseline:
        compare('load', result['load'], math.fsum(a['load'] for a in annual))
        compare('ens', result['unserved'], math.fsum(a['unserved'] for a in annual))
    return dict(years=len(annual), estimated=estimated, metrics=metrics), npv


def _steps(p, result, case, boq):
    s, z = p['settings'], result['sizes']
    if s['study'] != 'Optimize':
        return []
    steps = []
    for key in ('pv', 'battery'):
        axis = p['components'][key]
        if not axis['optimize']:
            continue
        step = s[key + '_size_step']
        # A manually picked design can be between two points on this grid.
        index = max(0, math.floor((z[key] - axis['min']) / step + 1e-10) + 1)
        candidate = axis['min'] + index * step
        row = dict(key=key, current=z[key], step=step, maximum=axis['max'])
        steps.append(row)
        if candidate > axis['max'] + 1e-10 * step:
            row['status'] = 'maximum'
            continue
        next_sizes = {**z, key: candidate}
        next_sizes['power'] = next_sizes['battery'] * s['c_rate']
        other, current = boq(p, next_sizes), result['boq']
        row.update(target=candidate, delta_gross=other['gross'] - current['gross'])
        if key == 'battery':
            row['power_change'] = (candidate - z[key]) * s['c_rate']
        if case['budget_mode'] == 'None':
            row['status'] = 'unbounded'
            continue
        if case['budget_mode'] == 'Shared':
            limit = case['total_budget']
            before, after = budget_amount(current), budget_amount(other)
        else:
            limit = case['pv_budget' if key == 'pv' else 'bess_budget']
            before, after = budget_amount(current, key), budget_amount(other, key)
        row.update(limit=limit, remaining=limit - before, delta_limit=after - before,
                   shortfall=max(0., after - limit),
                   status='over' if after > limit + 1e-7 else 'fits')
    return steps


def check(p, result, bau, case, boq):
    """Run once per final solution. A missing comparison never earns a pass."""
    audit = dict(status='incomplete', currency=p['settings']['base_currency'],
                 budget_mode=case['budget_mode'], steps=[], sides={})
    try:
        if bool(p['settings']['use_bau']) != bool(bau):
            raise ValueError('Missing reference')
        sides = audit['sides']
        sides['project'], npv = _side(p, result, False)
        if bau:
            sides['bau'], reference = _side(p, bau, True)
            npv -= reference
        error = abs(npv - result['npv'])
        if not math.isfinite(error):
            raise ValueError('Invalid comparison')
        allowed = .005 + 1e-10 * max(abs(result['npv']), abs(npv))
        sides['project']['metrics']['score'] = dict(year=None, error=error, allowed=allowed,
                                                       unit=audit['currency'], failed=error > allowed)
        audit['steps'] = _steps(p, result, case, boq)
        audit['status'] = 'warning' if any(m['failed'] for side in sides.values()
                                            for m in side['metrics'].values()) else 'ok'
    except (ArithmeticError, KeyError, TypeError, ValueError):
        # A failed reconciliation must not erase the underlying simulation.
        audit['status'] = 'incomplete'
    return audit
