"""Discrete sizing with exact budget pruning and reproducible search.

The grid is minimum + n * size_step, never above the technical maximum.
Cost bounds use the same monotone non-negative investment calculation as results.
"""
import heapq,itertools,json,math,random
import pareto,irr
from investment import budget_amount
from pathlib import Path
from progress import sizes_text

DEFAULTS=json.loads(Path(__file__).with_name('search_options.json').read_text(encoding='utf-8'))
COMPLETE_LIMIT=100000

class BudgetInfeasible(ValueError):pass

def active_keys(p,keys):
    s=p['settings']
    return [k for k in keys if p['components'][k]['optimize'] and k!='power' and not(k=='grid' and s['system']=='Off-grid')]

def validate(p,keys):
    s=p['settings']
    for k,v in DEFAULTS.items():s.setdefault(k,v)
    pareto.validate(p)
    if s['study']!='Optimize':return
    if s.get('optimization_precision','Quick') not in ('Quick','Standard','Detailed'):
        raise ValueError('Choose Quick, Standard or Detailed optimization precision.')
    if s['search_method'] not in ['Genetic algorithm','Fast search','Complete search']:raise ValueError('Choose Genetic algorithm, Fast search or Complete search.')
    if s['budget_policy'] not in ['Best objective','Use available budget']:raise ValueError('Choose how the budget is used.')
    if s['search_method']=='Fast search':
        v=s['fast_evaluations']
        if isinstance(v,bool) or not isinstance(v,(int,float)) or not math.isfinite(v) or v<4 or v!=int(v):raise ValueError('Fast search evaluations must be a whole number of at least 4.')
    elif s['search_method']=='Genetic algorithm':
        for key,minimum in [('ga_max_evaluations',4),('ga_stall_generations',0)]:
            v=s[key]
            if isinstance(v,bool) or not isinstance(v,(int,float)) or not math.isfinite(v) or v<minimum or v!=int(v):raise ValueError(key+' must be a whole number of at least '+str(minimum)+'.')
    for k in active_keys(p,keys):
        v=s[k+'_size_step']
        if isinstance(v,bool) or not isinstance(v,(int,float)) or not math.isfinite(v) or v<=0:raise ValueError(k+' size step must be positive.')

def validate_ga_limit(p,keys):
    """Call after typed input validation. The unbudgeted run uses the whole grid."""
    s=p['settings']
    if s['search_method']!='Genetic algorithm' or 'optimization_precision' not in s:return
    cap=s['ga_max_evaluations']
    if cap>s['population']:return
    count=1
    for key in active_keys(p,keys):
        c=p['components'][key]
        count*=1+math.floor((c['max']-c['min'])/s[key+'_size_step']+1e-10)
    if count>cap:
        raise ValueError('The initial genetic population would exhaust the simulation limit. '
                         'Increase the limit above the population or reduce the population.')


def plan(p,case,keys,base,cost,budget_ok):
    s=p['settings'];axes=[]
    for k in active_keys(p,keys):
        c=p['components'][k];step=s[k+'_size_step'];span=(c['max']-c['min'])/step
        axes.append(dict(key=k,min=c['min'],technical_max=c['max'],step=step,last=max(0,math.floor(span+1e-10))))
    if not axes:raise ValueError('Mark at least one component Optimize, or choose Simulate.')
    def design(g):
        z=dict(base)
        for a,n in zip(axes,g):z[a['key']]=a['min']+n*a['step']
        z['power']=z['battery']*s['c_rate']
        return z
    zero=(0,)*len(axes)
    if not budget_ok(cost(design(zero)),case):raise BudgetInfeasible('The minimum and fixed capacities already exceed the budget. Reduce them or increase the budget. The comparison without a budget is still calculated.')
    technical_count=math.prod(a['last']+1 for a in axes)
    if case['budget_mode']!='None':
        for j,a in enumerate(axes):
            lo,hi=0,a['last']
            while lo<hi:
                mid=(lo+hi+1)//2;g=list(zero);g[j]=mid
                if budget_ok(cost(design(g)),case):lo=mid
                else:hi=mid-1
            a['last']=lo
    for a in axes:a['effective_max']=a['min']+a['last']*a['step'];a['values']=a['last']+1
    return axes,design,dict(axes=axes,technical_combinations=technical_count,combinations=math.prod(a['values'] for a in axes),grid_rule='minimum + n × step; values above the maximum are excluded')

def utilization(b,case):
    if case['budget_mode']=='Shared':return budget_amount(b)/case['total_budget'] if case['total_budget']>0 else 0.
    ratios=[budget_amount(b,'pv')/case['pv_budget']] if case['pv_budget']>0 else []
    if case['bess_budget']>0:ratios.append(budget_amount(b,'battery')/case['bess_budget'])
    return sum(ratios)/len(ratios) if ratios else 0.

def ranking(p,result,case):
    # Service and reserve constraints take precedence; undefined IRRs never win
    # against an otherwise admissible design with a unique, even negative IRR.
    r=result;s=p['settings'];rank=(0 if r['feasible'] else 1,0 if r['feasible'] else r['violation'])
    if s['objective']=='Max IRR':rank+=(0 if irr.eligible(r) else 1,)
    if case['budget_mode']!='None' and s['budget_policy']=='Use available budget':rank+=(-utilization(r['boq'],case),)
    if s['objective']=='Max IRR':return rank+(-r['irr'] if irr.eligible(r) else 0.,-r['npv'])
    return rank+((r['unserved'],r['financial']['npc']) if s['objective']=='Max load served' else (-r['npv'],))

def progress_summary(result):
    return {**{key:result[key] for key in ['npv','unserved','feasible','sizes']},
        'irr':result.get('irr'),'irr_status':result.get('irr_status')}


def search(p,case,keys,base,cost,budget_ok,evaluate,log=print,seeds=None,progress=None,known=None,screening=False):
    s=p['settings']
    if pareto.enabled(s):return pareto.search(p,case,keys,base,cost,budget_ok,evaluate,log,seeds,progress,plan,COMPLETE_LIMIT,known,screening)
    if progress:progress.emit('stage','Building the discrete size grid and checking affordable ranges.',phase='Preparing search')
    axes,design,info=plan(p,case,keys,base,cost,budget_ok);dims=len(axes);last=tuple(a['last'] for a in axes)
    rng=random.Random(int(s['seed'])) if s['search_method']!='Complete search' else None
    memo={};rejected=0;history=[];best=None;best_rank=None;scanned=0;search_stage='Preparing candidates'
    limit=int(s['ga_max_evaluations']) if s['search_method']=='Genetic algorithm' else int(s['fast_evaluations']) if s['search_method']=='Fast search' else info['combinations']
    stop_reason='All grid combinations checked';last_generation=0
    if s['search_method']=='Complete search' and info['combinations']>COMPLETE_LIMIT:raise ValueError(f'Complete search has {info["combinations"]:,} combinations after budget pruning. Use larger size steps or Fast search. The complete-search limit is {COMPLETE_LIMIT:,} combinations per solution.')
    if progress:progress.emit('search_plan',f'{s["search_method"]}: {info["technical_combinations"]:,} technical combinations; {info["combinations"]:,} remain after budget range checks.',phase='Searching component sizes',method=s['search_method'],combinations=info['combinations'],evaluation_limit=limit,evaluations=0,scanned=0,rejected=0,search_stage=search_stage)
    def ev(g):
        nonlocal rejected,best,best_rank
        g=tuple(g)
        if g in memo:return memo[g]
        if len(memo)>=limit:return None
        b=cost(design(g))
        if not budget_ok(b,case) or b['equity'] < -1e-7:rejected+=1;return None
        z=design(g)
        if progress:progress.emit('candidate',f'Testing design {len(memo)+1}: {sizes_text(z)}. Gross investment {b["gross"]:,.2f} {s["base_currency"]}.',candidate_sizes=z,candidate_number=len(memo)+1,candidate_cost=b['gross'],evaluations=len(memo),scanned=scanned,rejected=rejected,year=0,year_total=0,search_stage=search_stage)
        r=evaluate(z);rank=ranking(p,r,case);memo[g]=(rank,r)
        improved=best_rank is None or rank<best_rank
        if improved:best_rank=rank;best=r
        if progress:
            summary=progress_summary(best)
            value=(f'IRR versus BAU {100*r["irr"]:.4f}%' if irr.eligible(r) else 'IRR undefined ('+str(r.get('irr_status'))+')') if s['objective']=='Max IRR' else f'NPV {r["npv"]:,.2f} {s["base_currency"]}'
            progress.emit('candidate_result',f'Design {len(memo)} evaluated: {value}; unserved {r["unserved"]:,.3f} kWh; '+('configured targets met.' if r['feasible'] else 'service or reserve target not met.')+(' New best design.' if improved else ''),objective=s['objective'],evaluations=len(memo),scanned=scanned,rejected=rejected,best=summary,year=0,year_total=0)
        return memo[g]
    def report(generation):
        row=dict(generation=generation,evaluations=len(memo),npv=best['npv'] if best else None,unserved=best['unserved'] if best else None)
        if s['objective']=='Max IRR':row.update(irr=best.get('irr') if best else None,irr_status=best.get('irr_status') if best else None)
        history.append(row)
        objective=(f'best IRR {100*best["irr"]:.4f}%' if best and irr.eligible(best) else 'IRR undefined') if s['objective']=='Max IRR' else (f'best NPV {best["npv"]:.2f}' if best else '')
        log(f'{s["search_method"]}: {len(memo)} simulated designs; {objective}; unserved {best["unserved"]:.3f} kWh' if best else 'No funded design found yet.')
    def repair(g):
        # Move along the discrete ray towards minima until the exact budget fits.
        g=tuple(max(0,min(a['last'],int(v))) for a,v in zip(axes,g))
        if budget_ok(cost(design(g)),case):return g
        lo,hi=0,max(g)
        while lo<hi:
            mid=(lo+hi+1)//2;q=tuple(v*mid//max(g) for v in g)
            if budget_ok(cost(design(q)),case):lo=mid
            else:hi=mid-1
        return tuple(v*lo//max(g) for v in g)
    initial=[]
    for z in seeds or []:
        # Include both neighbours when a seed comes from another size grid.
        initial.append(repair(tuple(round((z[a['key']]-a['min'])/a['step']) for a in axes)))
    initial += [repair(last),(0,)*dims,repair(tuple(n//2 for n in last))]
    # Demand-scale candidates prevent a large technical maximum from hiding
    # useful small capacities in the unbudgeted comparison. They are proposals,
    # never inferred constraints or replacements for the entered size limits.
    peak=max((r['load_kW'] for r in p['profiles']),default=0)*(1+s['load_margin']/100)*(1+s['distribution_loss'])
    solar=max((r.get('factor',0) for r in p['profiles']),default=0)
    battery=max(s['reserve']/s['dod'] if s['dod'] else 0,peak/s['c_rate'])
    useful=dict(pv=peak/solar if solar else 0,battery=battery,power=peak,diesel=peak,grid=peak)
    for scale in [.5,1,2]:initial.append(repair(tuple(round((useful[a['key']]*scale-a['min'])/a['step']) for a in axes)))
    initial += [repair(tuple(last[i] if i==j else 0 for i in range(dims))) for j in range(dims)]
    initial += [repair(g) for g in itertools.product(*[(0,n) if n else (0,) for n in last])]
    if s['search_method']=='Complete search':
        search_stage='Checking every grid combination'
        # Use the grid itself to pace progress, as in exhaustive Pareto search.
        interval=max(100,math.ceil(info['combinations']/20))
        for n,g in enumerate(itertools.product(*(range(a['values']) for a in axes)),1):
            scanned=n-1;ev(g);scanned=n
            if progress and (n%100==0 or n==info['combinations']):progress.emit('scan',f'{n:,} of {info["combinations"]:,} grid combinations checked; {len(memo):,} designs evaluated; {rejected:,} rejected before simulation.',scanned=scanned,evaluations=len(memo),rejected=rejected,search_stage=search_stage)
            if n%interval==0 and n<info['combinations']:report(n)
        report(info['combinations']);complete=True
    elif s['search_method']=='Genetic algorithm':
        n=min(int(s['population']),info['combinations'],limit)
        pop=list(dict.fromkeys(initial))[:n]
        attempts=0
        while len(pop)<n and attempts<max(100,n*30):
            g=repair(tuple(rng.randint(0,a['last']) for a in axes));attempts+=1
            if g not in pop:pop.append(g)
        search_stage='Initial genetic population'
        for g in pop:ev(g)
        report(0);stalled=0;stop_reason='Generation limit reached'
        for generation in range(1,int(s['generations'])+1):
            if len(memo)>=limit:stop_reason='Simulation limit reached';break
            if len(memo)>=info['combinations']:stop_reason='All grid combinations checked';break
            previous_rank=best_rank
            pop=[g for g in pop if g in memo];pop.sort(key=lambda g:memo[g][0])
            if not pop:break
            nxt=pop[:min(int(s['elite']),len(pop))];attempts=0
            search_stage=f'Genetic generation {generation} of {int(s["generations"])}'
            if progress:progress.emit('search_stage',search_stage,search_stage=search_stage,generation=generation,generation_total=int(s['generations']),stalled_generations=stalled)
            while len(nxt)<n and attempts<max(100,n*30) and len(memo)<limit:
                parents=[min(rng.sample(pop,min(int(s['tournament']),len(pop))),key=lambda g:memo[g][0]) for _ in range(2)]
                child=[]
                for j,(x,y) in enumerate(zip(*parents)):
                    v=x if rng.random()<.5 else y
                    if rng.random()<s['mutation']:
                        radius=max(1,math.ceil((last[j]+1)/(4+generation)))
                        v=rng.randint(0,last[j]) if rng.random()<.5 else v+rng.randint(-radius,radius)
                    child.append(v)
                q=repair(child);attempts+=1
                if q not in nxt and ev(q) is not None:nxt.append(q)
            pop=nxt;last_generation=generation;report(generation)
            stalled=0 if best_rank<previous_rank else stalled+1
            if s['ga_stall_generations']>0 and stalled>=s['ga_stall_generations']:stop_reason='Stopped after generations without improvement';break
            if attempts>=max(100,n*30) and len(nxt)<=int(s['elite']):stop_reason='No new distinct population found';break
        if len(memo)>=limit:stop_reason='Simulation limit reached'
        if len(memo)>=info['combinations']:stop_reason='All grid combinations checked'
        complete=len(memo)==info['combinations']
    else:
        n=min(int(s['population']),info['combinations'],limit)
        # Leave simulations for coarse-to-fine refinement instead of spending
        # the whole allowance on a large initial population.
        initial_limit=min(n,max(4,limit//3))
        pop=list(dict.fromkeys(initial))[:initial_limit]
        attempts=0
        while len(pop)<initial_limit and attempts<max(100,n*20):
            g=repair(tuple(round(math.exp(rng.random()*math.log(a['last']+1))-1) if rng.random()<.5 else rng.randint(0,a['last']) for a in axes));attempts+=1
            if g not in pop:pop.append(g)
        search_stage='Testing initial and budget-boundary candidates'
        # Boundary candidates and the paired solution are always considered first.
        for g in pop:ev(g)
        def best_grid():return min(memo,key=lambda g:memo[g][0]) if memo else None
        # Halve the best design together, then bisect each coordinate. A trial
        # replaces the incumbent only if its actual simulated rank improves;
        # no monotonic dispatch or NPV assumption discards the remaining grid.
        search_stage='Coarse-to-fine refinement'
        if progress:progress.emit('search_stage','Refining the best designs from coarse sizes to the chosen size steps.',search_stage=search_stage)
        g=best_grid()
        while g is not None and len(memo)<limit:
            q=repair(tuple(v//2 for v in g))
            trial=ev(q)
            if trial is None or trial[0]>=memo[g][0]:break
            g=q
        for j in range(dims):
            g=best_grid()
            if g is None:break
            lo,hi=0,g[j]
            while lo<hi and len(memo)<limit:
                mid=(lo+hi)//2;q=list(best_grid());q[j]=mid;q=repair(q);trial=ev(q)
                # Compare with the incumbent captured before this trial.
                if trial is not None and trial[0]<memo[g][0]:hi=mid;g=best_grid()
                else:lo=mid+1
        # Refinement is part of initialization. Record only generations that
        # run and include their final evaluations, even when the cap is hit.
        pop=sorted(memo,key=lambda g:memo[g][0])[:n]
        report(0);stop_reason='Generation limit reached'
        for generation in range(1,int(s['generations'])+1):
            if len(memo)>=limit or len(memo)>=info['combinations'] or not pop:break
            search_stage=f'Generation {generation} of {int(s["generations"])}'
            if progress:progress.emit('search_stage',f'Combining promising designs and testing nearby size steps: generation {generation}/{int(s["generations"])}.',search_stage=search_stage)
            nxt=pop[:min(int(s['elite']),len(pop))]
            for g in pop[:max(1,min(3,len(pop)))]:
                for j in range(dims):
                    for delta in [-1,1]:
                        q=list(g);q[j]+=delta;q=repair(q)
                        if q not in memo:ev(q);nxt.append(q)
            attempts=0
            while len(nxt)<n and attempts<max(100,n*20) and len(memo)<limit:
                parents=[min(rng.sample(pop,min(int(s['tournament']),len(pop))),key=lambda g:memo[g][0]) for _ in range(2)]
                child=[]
                for j,(x,y) in enumerate(zip(*parents)):
                    alpha=rng.random();v=round(alpha*x+(1-alpha)*y)
                    if rng.random()<s['mutation']:
                        radius=max(1,math.ceil((max(x,y)+1)/(2+generation/4)))
                        v=rng.randint(0,last[j]) if rng.random()<.15 else v+rng.randint(-radius,radius)
                    child.append(v)
                q=repair(child);attempts+=1
                if q not in nxt:ev(q);nxt.append(q)
            last_generation=generation;report(generation)
            if set(nxt).issubset(pop) and attempts>=max(100,n*20):
                stop_reason='No new distinct population found';break
            pop=sorted((g for g in dict.fromkeys(nxt) if g in memo),key=lambda g:memo[g][0])
        complete=len(memo)==info['combinations']
        if complete:stop_reason='All grid combinations checked'
        elif len(memo)>=limit:stop_reason='Simulation limit reached'
        elif not pop:stop_reason='No admissible population found'
    if best is None:raise ValueError('No sampled design has a valid non-negative net investment. Check grants, community contribution and size limits.')
    info.update(method=s['search_method'],evaluations=len(memo),budget_rejections=rejected,complete=complete,evaluation_limit=limit,generations_completed=last_generation,stop_reason=stop_reason,budget_policy=s['budget_policy'] if case['budget_mode']!='None' else 'Best objective',status='Targets met' if best['feasible'] else 'No design meeting every service and reserve target was found')
    if s['objective']=='Max IRR':irr_status(info,[result for _,result in memo.values()])
    if progress and not screening:progress.emit('search_complete',f'Search finished: {len(memo):,} designs evaluated. '+(stop_reason+'. ' if s['search_method']=='Genetic algorithm' else '')+('All grid combinations checked.' if complete else 'Best sampled design selected; this is not a proof of a global optimum.')+(' '+info['status'] if s['objective']=='Max IRR' and not info['eligible_designs'] else ''),phase='Search finished',objective=s['objective'],stop_reason=stop_reason,evaluations=len(memo),scanned=info['combinations'] if complete else scanned,rejected=rejected,best=progress_summary(best))
    return best['sizes'],history,info


def irr_status(info,results):
    eligible_count=sum(result['feasible'] and irr.eligible(result) for result in results)
    info.update(objective='Max IRR',objective_status='OK_UNIQUE' if eligible_count else 'NO_FEASIBLE_UNIQUE_IRR',
        eligible_designs=eligible_count,undefined_objectives_count=sum(not irr.eligible(result) for result in results))
    if not eligible_count:info['status']='No feasible design with a unique incremental IRR was found; the displayed design is diagnostic.'


def verify_horizon(p,case,keys,base,cost,budget_ok,info,screened,evaluate,known,seeds,progress):
    """Re-rank a bounded shortlist and adjacent grid points with lifetime results.

    The shortlist and the full evaluations have independent caches. A projected
    objective vector is never mixed into the verified frontier. Coordinates are
    integer step indices so neighbours cannot drift off-grid through rounding.
    """
    s=p['settings']
    multi=pareto.enabled(s)
    axes,design,_=plan(p,case,keys,base,cost,budget_ok)
    def genome(z):
        return tuple(round((z[axis['key']]-axis['min'])/axis['step']) for axis in axes)

    if multi:
        goals=pareto.definitions(p)
        shortlist=pareto.shortlist(info['pareto'],24)
        # When the screen has a small or empty front, include alternatives.
        # A dominated / undefined vector can become valid over the project life.
        if len(shortlist)<24:
            def priority(result):
                point=pareto.point(result,goals,keys)
                return pareto.quality(point),point['_vector'],point['_tie']
            for row in heapq.nsmallest(24,screened,key=priority):
                if row['sizes'] not in shortlist:shortlist.append(row['sizes'])
                if len(shortlist)==24:break
    else:
        shortlist=[r['sizes'] for r in heapq.nsmallest(8,screened,key=lambda r:ranking(p,r,case))]

    # A profitable representative year can hide a lifetime loss. Keep the
    # cheapest admissible screened reference even when it ranks far behind.
    cheapest=min(screened,key=lambda r:r['boq']['gross'])['sizes']
    if cheapest not in shortlist:shortlist.append(cheapest)
    checked={}
    reused=0
    def check(g,stage):
        nonlocal reused
        if g in checked or any(v<0 or v>axis['last'] for v,axis in zip(g,axes)):return
        z=design(g)
        investment=cost(z)
        if not budget_ok(investment,case) or investment['equity'] < -1e-7:return
        if known(z):reused+=1
        if progress:
            progress.emit('candidate',f'{stage}: checking {sizes_text(z)} over {s["life"]} years.',
                candidate_number=len(checked)+1,candidate_sizes=z,candidate_cost=investment['gross'],
                phase='Full-horizon verification',search_stage=stage,year=0,year_total=0)
        checked[g]=evaluate(z)
    def leaders():
        if not multi:
            return [min(checked.values(),key=lambda r:ranking(p,r,case))['sizes']]
        candidates=[pareto.point(result,goals,keys) for result in checked.values()]
        front=pareto.frontier(candidates)
        data=pareto.front_payload(p,candidates,front,info['complete'])
        data.update(new_evaluations=len(checked)-reused,reused_evaluations=reused)
        info.update(pareto=data,status=data['status'])
        return pareto.anchors(data) or [min(candidates,key=lambda c:(pareto.quality(c),c['_tie']))['sizes']]

    if progress:
        progress.emit('stage',f'Screened {len(screened):,} designs. Comparing the shortlist and adjacent sizes on the project schedule.',
                      phase='Full-horizon verification',best=None,pareto_count=0)
    for z in shortlist:check(genome(z),'Shortlist')
    # Carry over already verified designs from the paired solution at no cost.
    # A previously selected budgeted design is still a valid alternative when
    # removing the ceiling, even if its screening score no longer ranks highly.
    for z in seeds or []:
        if known(z):check(genome(z),'Paired designs')
    initial=len(checked)
    rounds=0
    for step in range(1,4):
        before=len(checked)
        for z in leaders():
            origin=genome(z)
            for i in range(len(axes)):
                for delta in (-1,1):
                    neighbour=list(origin)
                    neighbour[i]+=delta
                    check(tuple(neighbour),f'Adjacent sizes · round {step}/3')
        if len(checked)==before:break
        rounds=step
    info.update(full_horizon_designs=len(checked),full_horizon_reused=reused,shortlist_designs=initial,
                neighbour_designs=len(checked)-initial,neighbour_rounds=rounds,
                complete=len(checked)==info['combinations'] or (info['screening_complete'] and len(checked)==len(screened)))
    selected=checked[genome(leaders()[0])]
    info['screening_stop_reason']=info['stop_reason']
    info['stop_reason']=('All admissible designs checked over the project life.' if info['complete']
                         else 'Lifetime verification covered a subset of designs. Better alternatives may exist.')
    if not multi:
        info['status']='Targets met' if selected['feasible'] else 'No verified design met every service and reserve target'
        if s['objective']=='Max IRR':irr_status(info,checked.values())
    if progress:
        coverage='All admissible grid designs checked.' if info['complete'] else 'Results cover the verified subset of designs.'
        progress.emit('search_complete',f'{len(checked)} full-horizon designs checked. '+coverage,
                      phase='Verification finished',search_stage='Verification finished',
                      stop_reason=info['stop_reason'],evaluations=info['evaluations'],
                      scanned=info['combinations'] if info['screening_complete'] else len(screened),
                      pareto_count=len(info['pareto']['points']) if multi else 0,best=progress_summary(selected))
    return selected
