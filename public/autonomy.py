"""Isolated outage tests. Neither the virtual day nor its fuel enter annual totals."""
from datetime import datetime
import math
from statistics import median

import demand
import system_config

EPS = 1e-9


def enabled(p):
    c=p.get('autonomy') or {}
    # Old projects could retain inactive off-grid inputs after switching to grid.
    return c.get('enabled') is True and (c.get('day')=='Average' or p['settings']['system']=='Off-grid')


def _average_slots(rows, dt, critical, factor, solar, clipping):
    """Keep local clock slots, including 15/30 min steps, across the full profile."""
    bins=[[] for _ in range(round(24/dt))]
    for row in rows:
        t=datetime.fromisoformat(row['timestamp'])
        minute=t.hour*60+t.minute
        if t.second or t.microsecond or minute%(dt*60):
            raise ValueError('System autonomy: use profile intervals aligned to midnight.')
        bins[round(minute/(dt*60))].append(row)
    if not all(bins):
        raise ValueError('System autonomy: provide at least 24 hours covering all times of day.')
    slots=[]
    for group in bins:
        load=sum(r['priority' if critical else 'load_kW'] for r in group)*factor/len(group)
        priority=sum(r['priority'] for r in group)*factor/len(group)
        factors=[r['factor']*solar for r in group]
        # Clipping is nonlinear. Apply it to each observation for the candidate
        # before averaging. Linear production only needs a single mean per slot.
        slots.append((load,priority,math.fsum(factors)/len(group),factors if clipping else None))
    if not any(row[0]>EPS for row in slots):
        raise ValueError('System autonomy: the selected load is zero throughout the reference profile.')
    return slots


def prepare(p, groups):
    """Build the selected design-year test once, before any sizing projections."""
    if not enabled(p):
        return None
    s, c = p['settings'], p['autonomy']
    dt = s['step']

    def number(key, low, high, label):
        v=c.get(key)
        if type(v) not in (int,float) or not math.isfinite(v) or not low<=v<=high:
            raise ValueError(f'System autonomy: {label} must be between {low:g} and {high:g}.')
        return v

    mode,scope=c.get('day'),c.get('scope')
    average=mode=='Average'
    target=number('minimum',0 if average else .01,24 if average else 8760,'minimum hours')
    limit=24 if average else number('duration',target,8760,'test duration in hours')
    year=number('year',1,len(p['years']),'project year')
    if int(year)!=year:
        raise ValueError('System autonomy: select a whole project year.')
    y=p['years'][int(year)-1]
    if average and s.get('growth_enabled') and s.get('estimate_energy') and 5<year<len(p['years']):
        raise ValueError('System autonomy: select a year with simulated dispatch, not an estimated year.')
    offset=0 if average else number('start',0,1440-dt*60,'start minute')
    if offset % (dt*60):
        raise ValueError('System autonomy: start time must match the simulation time step.')
    if mode not in ('Average','Typical','Specific','Worst') or scope not in ('Total','Priority'):
        raise ValueError('System autonomy: choose a reference day and load scope.')
    critical=scope=='Priority'
    if critical and s['priority_mode']=='None':
        raise ValueError('System autonomy: enable critical loads or select total load.')
    soc=number('soc',round(100*(1-s['dod']),10),100,'initial SOC (%)') if not average and system_config.selected(p,'battery') else 0
    tank=fill=0
    include_diesel=system_config.selected(p,'diesel') and c.get('include_diesel',True)
    if type(include_diesel) is not bool:
        raise ValueError('System autonomy: choose whether to include the diesel generator.')
    if include_diesel:
        tank=number('tank',0,1e12,'tank capacity (L)')
        fill=number('fill',0,100,'initial fuel (%)')
    profile=y['profile']
    by_date={}
    count=round(24/dt)
    factor=demand.demand_factor(s,year)*(1+s['load_margin']/100)*(1+s['distribution_loss'])
    solar=(1-s.get('pv_degradation_pct',0)/100)**(year-1)
    common=dict(year=int(year),profile=profile,day=mode,scope=scope,minimum=target,duration=limit,
                start=int(offset),soc=soc,tank=tank,fill=fill,fuel=tank*fill/100,
                fuel_yield=y['diesel_yield'],include_diesel=include_diesel)
    if average:
        slots=_average_slots(groups[profile],dt,critical,factor,solar,s.get('pv_inverter_kw') is not None)
        return dict(**common,slots=slots,days_considered=len(groups[profile])/count)
    for row in groups[profile]:
        t=datetime.fromisoformat(row['timestamp'])
        date=t.date().isoformat()
        if mode=='Specific' and date!=c.get('date'):
            continue
        if t.second or t.microsecond or (t.hour*60+t.minute)%(dt*60):
            raise ValueError('System autonomy: use profile intervals aligned to midnight.')
        load=(row['priority'] if critical else row['load_kW'])*factor
        by_date.setdefault(date,[]).append((load,row['priority']*factor,row['factor']*solar))
    days=[(k,v) for k,v in by_date.items() if len(v)==count]
    if not days:
        raise ValueError('System autonomy: select a complete calendar day in the chosen profile.')
    use_pv=system_config.selected(p,'pv') and any(v[2]>0 for _,day in days for v in day)
    if mode=='Typical':
        index=2 if use_pv else 0
        totals=[sum(v[index] for v in day) for _,day in days]
        mid=median(totals)
        days=[days[min(range(len(days)),key=lambda i:abs(totals[i]-mid))]]
    if not any(v[0]>EPS for _,day in days for v in day):
        raise ValueError('System autonomy: the selected load is zero throughout the reference day. Choose a different day or load scope.')
    return dict(**common,days=days,typical_basis='PV' if use_pv else 'Load')


def _trial(s, z, pv_kw, plan, day, horizon, retained_kw=0.):
    inverter=s.get('pv_inverter_kw')
    average=plan['day']=='Average'
    pv_charge=not average or s.get('pv_charge_enabled',True) in (True,1,'TRUE','True','Yes')
    sources=str(s.get('charge_order') or 'pv,grid,diesel').split(',')
    diesel_first=average and z['battery']>0 and sources.index('diesel')<sources.index('pv')
    # Start with the generator off. Use the same outage trigger, power limits,
    # charge target and priority as the ordinary dispatch. Split intervals at
    # startup, SOC thresholds and fuel exhaustion to measure first loss of load.
    dt=s['step']
    cap,pcs,gen=z['battery'],z['power'],z['diesel']
    eff=math.sqrt(s['rte'])
    soc=cap*plan['soc']/100
    floor=cap*(1-s['dod'])
    reserve=min(cap,floor+s['reserve'])
    fuel=plan['fuel'] if gen>0 else 0.
    yield_=plan['fuel_yield']
    scheduled=s.get('dispatch_change_year') and plan['year']>=s['dispatch_change_year']
    order=(s.get('later_outage_dispatch_order') if scheduled else None) or s['outage_dispatch_order']
    battery_first=order=='Battery, then Diesel'
    ready=False
    delay=elapsed=0.
    pos=round(plan['start']/(60*dt))

    def stop(reason):
        return dict(hours=elapsed,fuel_used_l=(plan['fuel']-fuel if gen>0 else 0.),
                    fuel_left_l=fuel,end_soc_pct=100*soc/cap if cap else None,reason=reason)

    while elapsed<horizon-EPS:
        load,priority,factor=day[pos%len(day)]
        pos+=1
        if average:
            pv=factor  # Candidate-specific mean AC power, already clipped.
        else:
            pv=factor*(pv_kw+retained_kw) if inverter is None else min(factor*pv_kw,inverter)+factor*retained_kw
        deficit=max(0.,load-pv)
        left=min(dt,horizon-elapsed)
        if gen>0 and fuel>EPS and not ready and delay<=EPS:
            can_cover=deficit<=pcs+EPS and deficit*dt<=max(0.,soc-reserve)*eff+EPS
            if (deficit+EPS>=gen*s.get('diesel_min_start_pct',0)/100 and
                    (s['diesel_start_trigger']=='At outage start' or not can_cover)):
                delay=s['startup_hours']
                ready=delay<=EPS
        while left>EPS:
            starting=delay>EPS
            running=ready and fuel>EPS
            if starting and s['startup_load_scope']=='Priority load only' and load>priority+EPS:
                return stop('Noncritical load shed during generator startup')
            # The synthetic blackout can spend the stored reserve. The technical
            # DoD floor and the selected generator support rules still apply.
            protected=reserve if not average and ((running and s.get('reserve_design_enforced')) or
                                   (not starting and not running and gen>0 and fuel>EPS)) else floor
            available=pcs if soc>protected+EPS else 0.
            if running and s['battery_running_scope']=='Disabled':
                available=0.
            if running and s['battery_running_scope']=='Priority load only':
                available=min(available,max(0.,priority-pv))
            diesel=0.
            if running and not battery_first:
                diesel=min(gen,deficit)
                if average and s['battery_running_scope']=='Priority load only':
                    available=min(available,max(0.,priority-pv-diesel))
            discharge=min(available,deficit-diesel)
            if running and battery_first:
                diesel=min(gen,deficit-discharge)
            if load-pv-diesel-discharge>EPS:
                return stop('Load unmet during generator startup' if starting else
                            'Fuel exhausted and insufficient PV or battery output' if gen and fuel<=EPS else
                            'Insufficient available power or stored energy')
            charge=min(pcs,max(0.,pv-load)) if pv_charge and soc<cap-EPS else 0.
            target=cap if s['diesel_charge_target']=='Full battery' else reserve
            extra=0.
            if running and s['diesel_charge_battery'] in (True,1,'TRUE','True','Yes') and discharge<=EPS and soc<target-EPS:
                used=0. if diesel_first else charge
                extra=min(max(0.,gen-diesel),max(0.,pcs-used),
                          max(0.,(target-soc)/(left*eff)-used))
                if diesel_first:
                    charge=min(charge,pcs-extra,max(0.,(cap-soc)/(left*eff)-extra))
            flow=(charge+extra)*eff-discharge/eff
            burn=(diesel+extra)/yield_
            span=min(left,delay) if starting else left
            if burn>0:
                span=min(span,fuel/burn)
            if flow<0:
                span=min(span,(soc-protected)/(-flow))
            if flow>0:
                span=min(span,(cap-soc)/flow)
            if span<=0:
                raise ValueError('System autonomy: invalid energy transition.')
            soc=max(floor,min(cap,soc+span*flow))
            fuel=max(0.,fuel-span*burn)
            if starting:
                delay=max(0.,delay-span)
                ready=delay<=EPS
            elapsed+=span
            left-=span
    return stop('Test duration reached')


def _hourly_starts(s, z, pv_kw, retained_kw, plan, mean_soc_kwh):
    """Run independent outages from 00:00 through 23:00, each at most 24 h."""
    cap=z['battery']
    if cap and mean_soc_kwh is None:
        raise ValueError('System autonomy: reference year SOC is unavailable. Recalculate the dispatch.')
    soc=min(100.,100*mean_soc_kwh/cap) if cap else 0.
    inverter=s.get('pv_inverter_kw')
    day=[]
    for load,priority,factor,samples in plan['slots']:
        generation=(math.fsum(min(v*pv_kw,inverter) for v in samples)/len(samples)
                    if samples is not None else factor*pv_kw)
        day.append((load,priority,generation+factor*retained_kw))
    settings={k:v for k,v in plan.items() if k!='slots'}
    settings.update(soc=soc,include_diesel=bool(z['diesel']),fuel=plan['fuel'] if z['diesel'] else 0.)
    trials=[]
    for hour in range(24):
        start=60*hour
        trial=_trial(s,z,pv_kw,dict(settings,start=start),day,24)
        reached=trial['hours']>=24-EPS
        if reached:
            trial['hours']=24.
        trials.append(dict(**trial,start=start,lower_bound=reached))
    worst=min(trials,key=lambda t:t['hours'])
    gap=max(0.,plan['minimum']-worst['hours'])
    return {**settings,**worst,'soc':soc if cap else None,'trials':trials,
            'min_h':worst['hours'],'mean_h':math.fsum(t['hours'] for t in trials)/24,
            'shortfall_h':gap,'passed':gap<=EPS}


def evaluate(p,resolved,groups,*,plan=None,mean_soc_kwh=None):
    plan=plan or p.get('_autonomy_plan') or prepare(p,groups)
    z=resolved['total']
    if not plan['include_diesel']:
        z={**z,'diesel':0.}
    s=p['settings']
    retained=resolved['retained']['pv'] if s.get('existing_pv_blackout_project') else 0.
    if plan['day']=='Average':
        return _hourly_starts(s,z,resolved['new']['pv'],retained,plan,mean_soc_kwh)
    worst=None
    for date,day in plan['days']:
        horizon=plan['duration'] if worst is None else worst['hours']
        trial=_trial(s,z,resolved['new']['pv'],plan,day,horizon,retained)
        if worst is None or trial['hours']<worst['hours']-EPS:
            worst={**trial,'date':date}
        if worst['hours']<=EPS:
            break
    gap=max(0.,plan['minimum']-worst['hours'])
    return {**{k:v for k,v in plan.items() if k!='days'},**worst,
            'fuel':plan['fuel'] if z['diesel'] else 0.,
            'soc':plan['soc'] if z['battery'] else None,
            'days_considered':len(plan['days']),'shortfall_h':gap,'passed':gap<=EPS,
            'lower_bound':worst['hours']>=plan['duration']-EPS}

