"""Independent off-grid duration test. No fuel replenishment or midnight SOC reset."""
from datetime import datetime
import math
from statistics import median

import demand
import system_config

EPS = 1e-9


def enabled(p):
    return p['settings']['system']=='Off-grid' and (p.get('autonomy') or {}).get('enabled') is True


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

    target=number('minimum', .01, 8760, 'minimum hours')
    limit=number('duration',target,8760,'test duration in hours')
    year=number('year',1,len(p['years']),'project year')
    if int(year)!=year:
        raise ValueError('System autonomy: select a whole project year.')
    y=p['years'][int(year)-1]
    offset=number('start',0,1440-dt*60,'start minute')
    if offset % (dt*60):
        raise ValueError('System autonomy: start time must match the simulation time step.')
    mode,scope=c.get('day'),c.get('scope')
    if mode not in ('Typical','Specific','Worst') or scope not in ('Total','Priority'):
        raise ValueError('System autonomy: choose a reference day and load scope.')
    critical=scope=='Priority'
    if critical and s['priority_mode']=='None':
        raise ValueError('System autonomy: enable critical loads or select total load.')
    soc=number('soc',round(100*(1-s['dod']),10),100,'initial SOC (%)') if system_config.selected(p,'battery') else 0
    tank=fill=0
    if system_config.selected(p,'diesel'):
        tank=number('tank',0,1e12,'tank capacity (L)')
        fill=number('fill',0,100,'initial fuel (%)')
    profile=y['profile']
    by_date={}
    count=round(24/dt)
    factor=demand.demand_factor(s,year)*(1+s['load_margin']/100)*(1+s['distribution_loss'])
    solar=(1-s.get('pv_degradation_pct',0)/100)**(year-1)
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
    return dict(year=int(year),profile=profile,day=mode,scope=scope,minimum=target,duration=limit,
                start=int(offset),soc=soc,tank=tank,fill=fill,fuel=tank*fill/100,
                fuel_yield=y['diesel_yield'],days=days,typical_basis='PV' if use_pv else 'Load')


def _trial(s, z, pv_kw, plan, day, horizon, retained_kw=0.):
    inverter=s.get('pv_inverter_kw')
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
            protected=reserve if ((running and s.get('reserve_design_enforced')) or
                                   (not starting and not running and gen>0 and fuel>EPS)) else floor
            available=pcs if soc>protected+EPS else 0.
            if running and s['battery_running_scope']=='Disabled':
                available=0.
            if running and s['battery_running_scope']=='Priority load only':
                available=min(available,max(0.,priority-pv))
            diesel=0.
            if running and not battery_first:
                diesel=min(gen,deficit)
            discharge=min(available,deficit-diesel)
            if running and battery_first:
                diesel=min(gen,deficit-discharge)
            if load-pv-diesel-discharge>EPS:
                return stop('Load unmet during generator startup' if starting else
                            'Fuel exhausted and insufficient PV or battery output' if gen and fuel<=EPS else
                            'Insufficient available power or stored energy')
            charge=min(pcs,max(0.,pv-load)) if soc<cap-EPS else 0.
            target=cap if s['diesel_charge_target']=='Full battery' else reserve
            extra=0.
            if running and s['diesel_charge_battery'] and discharge<=EPS and soc<target-EPS:
                extra=min(max(0.,gen-diesel),max(0.,pcs-charge),
                          max(0.,(target-soc)/(left*eff)-charge))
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


def evaluate(p,resolved,groups):
    plan=p.get('_autonomy_plan') or prepare(p,groups)
    z=resolved['total']
    s=p['settings']
    retained=resolved['retained']['pv'] if s.get('existing_pv_blackout_project') else 0.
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

