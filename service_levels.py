"""Time-based service tests and like-for-like comparisons of dispatch rules."""
from datetime import datetime, timedelta
from math import fsum


DEFAULTS = dict(
    service_enabled=False, service_period='Weekly', service_unit='Hours',
    service_min=0., service_scope='Total', pv_degradation_pct=0., diesel_min_start_pct=0.,
    compare_dispatch=True, growth_enabled=False, estimate_energy=False,
    service_aggregation='Each period', pv_loss_allocation='End points',
)
PERIOD_MAX_HOURS = dict(Daily=24, Weekly=168, Monthly=744, Annual=8784)
EPSILON = 1e-8


def validate(s, numeric, truth):
    """Normalize only supplied options, preserving legacy project metadata."""
    for key in ('service_enabled', 'compare_dispatch', 'growth_enabled', 'estimate_energy'):
        if key in s:
            s[key] = truth(s[key])
    if 'pv_degradation_pct' in s:
        s['pv_degradation_pct'] = numeric(s['pv_degradation_pct'], 'Annual PV degradation (%)', 0, 100)
    if 'diesel_min_start_pct' in s:
        s['diesel_min_start_pct'] = numeric(s['diesel_min_start_pct'], 'Minimum diesel start load (%)', 0, 100)
    if s.get('pv_loss_allocation', DEFAULTS['pv_loss_allocation']) not in ('Year 5 shares', 'End points'):
        raise ValueError('Choose Year 5 shares or End points for annual PV loss allocation.')
    if s.get('bau_dispatch_order') is not None:
        if sorted(str(s['bau_dispatch_order']).replace(' ', '').split(',')) != ['battery','diesel','grid']:
            raise ValueError('BAU dispatch order must contain battery, grid and diesel exactly once.')
    if s.get('bau_outage_dispatch_order') is not None:
        if s['bau_outage_dispatch_order'] not in ['Battery, then Diesel','Diesel, then Battery']:
            raise ValueError('Choose a valid BAU outage dispatch order.')
    if s.get('dispatch_change_year') not in (None, ''):
        year = numeric(s['dispatch_change_year'], 'Dispatch change year', 2, int(s['life']))
        if year != int(year):
            raise ValueError('Dispatch change year must be a whole year.')
        s['dispatch_change_year'] = int(year)
        # Freeze unchanged priorities as well. Comparing the initial order later
        # must leave the scheduled strategy and the BAU untouched.
        for key in ('dispatch_order', 'outage_dispatch_order'):
            if s.get('later_'+key) in (None, ''):
                s['later_'+key] = s[key]
        if sorted(str(s['later_dispatch_order']).replace(' ', '').split(',')) != ['battery','diesel','grid']:
            raise ValueError('Later dispatch order must contain battery, grid and diesel exactly once.')
        if s['later_outage_dispatch_order'] not in ['Battery, then Diesel','Diesel, then Battery']:
            raise ValueError('Choose a valid later outage dispatch order.')
    if not s.get('service_enabled'):
        return
    for key, choices in [('service_period', PERIOD_MAX_HOURS), ('service_unit', ['Hours','Percent']),
                         ('service_scope', ['Total','Priority']), ('service_aggregation', ['Each period','Average'])]:
        if s.get(key, DEFAULTS[key]) not in choices:
            raise ValueError(f'{key}: choose one of {list(choices)}.')
    if s.get('service_scope') == 'Priority' and s['priority_mode'] == 'None':
        raise ValueError('Define priority loads before requesting minimum priority service hours.')
    maximum = 100 if s.get('service_unit') == 'Percent' else PERIOD_MAX_HOURS[s.get('service_period','Weekly')]
    s['service_min'] = numeric(s.get('service_min'), 'Minimum level of service', 0, maximum)


def limits(start, period):
    """Profile timestamps are local standard time with no DST shifts."""
    day = start.replace(hour=0,minute=0,second=0,microsecond=0)
    if period == 'Daily':
        return day, day + timedelta(days=1), day.date().isoformat()
    if period == 'Weekly':
        monday = day - timedelta(days=day.weekday())
        year, week, _ = day.isocalendar()
        return monday, monday + timedelta(days=7), f'{year}-W{week:02d}'
    if period == 'Monthly':
        first = day.replace(day=1)
        return first, (first + timedelta(days=31)).replace(day=1), day.strftime('%Y-%m')
    first = day.replace(month=1,day=1)
    return first, first.replace(year=first.year+1), str(day.year)


def _totals(aggregation, demand, served, required, period_shortfall):
    """Apply the minimum to either every period or pooled hours, not mean percentages."""
    shortfall = required - served if aggregation == 'Average' else period_shortfall
    return dict(aggregation=aggregation, demand_h=demand, served_h=served, required_h=required,
                coverage_pct=100*served/demand if demand>EPSILON else None,
                period_shortfall_h=period_shortfall, shortfall_h=shortfall if shortfall>EPSILON else 0.)


def summary(s, windows, detail):
    worst = max(windows, key=lambda row: (row['shortfall_h'], -row['coverage_pct']), default=None)
    missed = [row for row in windows if row['shortfall_h'] > EPSILON]
    aggregate = s.get('service_aggregation', DEFAULTS['service_aggregation'])
    totals = _totals(aggregate, fsum(row['demand_h'] for row in windows),
                     fsum(row['served_h'] for row in windows), fsum(row['required_h'] for row in windows),
                     fsum(row['shortfall_h'] for row in missed))
    return dict(period=s['service_period'], unit=s['service_unit'], minimum=s['service_min'],
                scope=s['service_scope'], periods=len(windows), failed=len(missed), worst=worst,
                estimated_years=0, violations=missed if detail else [], **totals)


def estimated_service(settings, annual_row, first, last):
    """Use annual hours only. Never invent weekly observations for an estimated year."""
    start=first['service']
    if settings.get('service_aggregation', start.get('aggregation'))!='Average':
        raise ValueError('Simulate every year to verify each individual service period.')
    if start['unit']=='Percent':
        required=annual_row['demand_hours']*start['minimum']/100
    else:
        weight=(annual_row['year']-first['year'])/(last['year']-first['year'])
        required=start['required_h']+(last['service']['required_h']-start['required_h'])*weight
    return dict(period=start['period'], unit=start['unit'], minimum=start['minimum'], scope=start['scope'],
                periods=0, failed=0, worst=None, estimated_years=1, violations=[],
                **_totals('Average',annual_row['demand_hours'],annual_row['service_hours'],required,0.))


class ServiceClock:
    """Accumulate exact intrastep durations in local calendar periods.

    Step lengths are regular, so date arithmetic is required only at a period
    boundary. A diesel startup or a row can straddle midnight. Demand-free time
    never earns credit. Percentages use demand hours. A fixed hours target is
    prorated by the recorded part of a calendar period, never by the load.
    """
    def __init__(self, s, year, rows):
        self.settings = s
        self.year = year
        self.duration = len(rows)*s['step']
        self.start = datetime.fromisoformat(rows[0]['timestamp'])
        self.windows = []
        self.next_period(self.start)

    def next_period(self, timestamp):
        first, self.end, self.label = limits(timestamp, self.settings['service_period'])
        self.length = (self.end - first).total_seconds()/3600
        self.until = (self.end - self.start).total_seconds()/3600
        self.observed = min(self.duration, self.until) - max(0, self.until-self.length)
        self.demand = self.served = 0.

    def add(self, begin, duration, complete):
        finish = begin + duration
        while finish > self.until + 1e-12:
            if begin < self.until:
                self.demand += self.until - begin
                if complete:
                    self.served += self.until - begin
            begin = max(begin, self.until)
            self.close_period()
            self.next_period(self.end)
        self.demand += finish - begin
        if complete:
            self.served += finish - begin

    def close_period(self):
        if self.demand <= EPSILON:
            return
        s = self.settings
        target = s['service_min']*(self.demand/100 if s['service_unit'] == 'Percent'
                                   else self.observed/self.length)
        shortfall = target - self.served
        self.windows.append(dict(year=self.year, period=self.label, demand_h=self.demand,
            served_h=self.served, required_h=target, shortfall_h=shortfall if shortfall>EPSILON else 0.,
            coverage_pct=100*self.served/self.demand, partial=self.observed<self.length-EPSILON,
            observed_h=self.observed, period_h=self.length))

    def finish(self, detail):
        self.close_period()
        return summary(self.settings, self.windows, detail)


def summarize_annual(annual):
    periods = [row['service'] for row in annual]
    worst = (item['worst'] for item in periods if item['worst'])
    totals = _totals(periods[0]['aggregation'], fsum(item['demand_h'] for item in periods),
                     fsum(item['served_h'] for item in periods), fsum(item['required_h'] for item in periods),
                     fsum(item['period_shortfall_h'] for item in periods))
    return {**periods[0], **totals, 'periods':sum(item['periods'] for item in periods),
            'failed':sum(item['failed'] for item in periods),
            'estimated_years':sum(item['estimated_years'] for item in periods),
            'worst':max(worst, key=lambda row:(row['shortfall_h'], -row['coverage_pct']), default=None),
            'violations':[row for item in periods for row in item['violations']]}


def candidate_rules(settings, sizes, calendars):
    """Compare active supply options one policy at a time, at fixed capacities."""
    battery = sizes['power'] > 0 and sizes['battery'] > 0
    if settings['system'] != 'Off-grid' and any(any(year) for year in calendars.values()):
        order = settings['dispatch_order'].replace(' ','').split(',')
        enabled = dict(grid=sizes['grid'] > 0, battery=battery and settings['use_battery_grid'],
                       diesel=sizes['diesel'] > 0 and settings['diesel_mode']=='Dispatchable')
        # Grid/diesel and storage priority are distinct economic decisions.
        imports = [i for i,key in enumerate(order) if key != 'battery' and enabled[key]]
        if len(imports) == 2:
            a,b = imports
            proposed = list(order)
            proposed[a],proposed[b] = proposed[b],proposed[a]
            yield 'dispatch_order', ','.join(proposed)
        if enabled['battery'] and imports:
            active = [key for key in order if enabled[key]]
            active.remove('battery')
            active.insert(len(active) if order.index('battery') < imports[0] else 0, 'battery')
            proposed = iter(active)
            yield 'dispatch_order', ','.join(next(proposed) if enabled[key] else key for key in order)
    if battery and sizes['diesel'] > 0 and settings['battery_running_scope'] != 'Disabled':
        if any(0 in year for year in calendars.values()):
            first, second = 'Battery, then Diesel', 'Diesel, then Battery'
            yield 'outage_dispatch_order', second if settings['outage_dispatch_order']==first else first


MONEY = ('cash','opex','revenue','unserved_cost','grid_cost','diesel_cost','om')
ENERGY = ('served','diesel','grid','discharge','priority_unserved')


def comparison(current, alternative, key, before, after):
    """Compare like-for-like studies using the same annual energy method."""
    if not alternative['feasible']:
        return None
    rows = []
    for old,new,base,alt in zip(current['financial']['years'],alternative['financial']['years'],
                               current['annual'],alternative['annual']):
        row = {'year':old['year'], 'delta_service_h':alt['service_hours']-base['service_hours']}
        row.update({'delta_'+name:new[name]-old[name] for name in MONEY})
        row.update({'delta_'+name+'_kwh':alt[name]-base[name] for name in ENERGY})
        rows.append(row)
    better = [row['year'] for row in rows if row['delta_cash'] > 1e-6]
    if not better:
        return None
    totals = {field:fsum(row[field] for row in rows) for field in rows[0] if field.startswith('delta_')}
    return dict(key=key, current=before, proposed=after, first_year=better[0], better_years=better,
                delta_npv=alternative['financial']['npv']-current['financial']['npv'], years=rows, **totals)


def convert_warnings(result, factor):
    for warning in result.get('dispatch_warnings',[]):
        warning['delta_npv'] *= factor
        for row in [warning, *warning['years']]:
            for name in MONEY:
                row['delta_'+name] *= factor
