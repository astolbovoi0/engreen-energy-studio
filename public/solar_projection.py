"""Post-process mature-year totals. No hourly values are manufactured."""
from model import interpolate_annual


def project_annual(settings, year, first, last, sizes):
    """Y5 supplies determine the additional grid and generator energy.

    First interpolate PV output, battery operation, demand, losses and
    unused/sold energy. The bus balance then sets the amount actually needed
    from the other primary sources. Algebraically this is the interpolation
    of the sum of the two anchor supplies. Their individual slopes depend on
    the *year 5* split, not the last year's dispatch. Never add discharge a
    second time or assign more diesel to the battery than was generated.
    """
    row = interpolate_annual(year, first, last, settings)
    total = row['grid'] + row['diesel']
    start = first['grid'] + first['diesel']
    end = last['grid'] + last['diesel']
    if start > 0:
        share = first['grid'] / start
        row['allocation_basis'] = first['year']
    elif end > 0:
        share = last['grid'] / end
        row['allocation_basis'] = last['year']
    else:
        share = 0.
        row['allocation_basis'] = None
    # Clip at annual physical energy bounds. Both anchors meet these limits,
    # so the interpolated total always fits the combined feasible range.
    hours = row['sample_hours'] * row['factor']
    offline = min(hours, max(0., row['blackout_h']))
    online = hours - offline
    grid_max = sizes['grid'] * online
    # During outages the generator is unavailable both before a start command
    # and throughout startup. Its running hours exclude grid-connected time.
    # Older annual records only tracked the duration of grid outages.
    ready = min(offline, max(0., row.get('diesel_running_h', offline)))
    diesel_max = sizes['diesel'] * (ready + (online if settings['diesel_mode']=='Dispatchable' else 0.))
    grid = max(row.get('grid_to_battery',0.), total - diesel_max, min(total * share, grid_max, total - row['diesel_to_battery']))
    row['grid'] = min(grid, max(0.,total - row['diesel_to_battery']))
    row['diesel'] = max(0., total - row['grid'])
    row['diesel_to_load'] = max(0., row['diesel'] - row['diesel_to_battery'])
    row['allocation_limited'] = abs(row['grid'] - total * share) > 1e-6
    price_year = first if first['grid'] > 0 else last
    if price_year['grid'] > 0:
        price = price_year['base_grid_cost'] / price_year['grid']
        row['base_grid_cost'] = row['grid'] * price
    else:
        row['base_grid_cost'] = 0.
    row['grid_cost'] = row['base_grid_cost'] * year['grid_factor']
    return row
