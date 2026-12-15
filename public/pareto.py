"""Constrained Pareto sizing: exhaustive grids and elitist NSGA-II.

NSGA-II uses nondomination rank, normalized crowding distance and parent-plus-
offspring environmental selection (Deb et al., IEEE TEC 6(2), 2002). A separate
archive contains the nondominated, distinct objective vectors of all evaluated
designs. The displayed starting point does not influence Pareto selection.
"""
import bisect
import itertools
import math
import random
import irr

from progress import sizes_text

DEFAULT_OBJECTIVES=['Max NPV','Max load served']
OBJECTIVES={
    'Max NPV':dict(key='npv_vs_bau',label='NPV versus BAU',direction='max',unit='currency'),
    'Max IRR':dict(key='irr_vs_bau_pct',label='IRR versus BAU · including unserved-energy value',direction='max',unit='%'),
    'Min LCOE':dict(key='lcoe_net',label='LCOE · PV + BESS',direction='min',unit='currency/kWh'),
    'Max load served':dict(key='served_pct',label='Load served · economic horizon',direction='max',unit='%'),
    'Min CO2':dict(key='emissions_kg',label='Operational CO2 · economic horizon',direction='min',unit='kg CO2'),
}
REPRESENTATIVE_RULE='Starting point nearest the normalized ideal among the displayed points. Equal scales are used only to choose the initial view; this is not a recommendation or a unique optimum.'


def enabled(settings):return settings.get('objective')=='Multi-objective'


def requires_bau(settings):
    return settings.get('objective') in ['Max NPV','Max IRR'] or enabled(settings) and any(goal in ['Max NPV','Max IRR'] for goal in settings.get('pareto_objectives',DEFAULT_OBJECTIVES))


def validate(p):
    s=p['settings']
    if not enabled(s):return
    s.setdefault('pareto_objectives',list(DEFAULT_OBJECTIVES))
    if s['study']!='Optimize':return
    goals=s['pareto_objectives']
    if not isinstance(goals,list) or not 2<=len(goals)<=3 or any(not isinstance(goal,str) or goal not in OBJECTIVES for goal in goals) or len(set(goals))!=len(goals):
        raise ValueError('Multi-objective optimization requires 2 or 3 distinct objectives: Max NPV, Max IRR, Min LCOE, Max load served or Min CO2.')
    if s['search_method'] not in ['Genetic algorithm','Complete search']:
        raise ValueError('Multi-objective optimization supports Genetic algorithm (NSGA-II) or Complete search. Fast search is not available in this mode.')
    if 'Min CO2' in goals and p.get('configuration') is not None and p['configuration'].get('emissions') is not True:
        raise ValueError('Min CO2 requires Emissions assessment to be enabled and explicit emission factors for the included energy sources.')
    if s['budget_policy']!='Best objective' and any(c.get('enabled') in [True,1,'TRUE','True','Yes'] and c['budget_mode']!='None' for c in p['scenarios']):
        raise ValueError('Multi-objective optimization treats the budget as a hard spending limit. Choose Best objective; Use available budget is not a Pareto objective.')


def definitions(p):
    currency=p['settings']['base_currency']
    return [dict(name=name,**{**OBJECTIVES[name],'unit':OBJECTIVES[name]['unit'].replace('currency',currency)}) for name in p['settings']['pareto_objectives']]


def finite(value):return not isinstance(value,bool) and isinstance(value,(int,float)) and math.isfinite(value)


def metrics(result,bau):
    financial=result['financial'];baseline=bau.get('financial') if bau else None
    project_npv=financial.get('npv');reference_npv=baseline.get('npv') if baseline else None
    flows=financial.get('years',[])
    return dict(npv_vs_bau=project_npv-reference_npv if finite(project_npv) and finite(reference_npv) else None,
        irr_vs_bau_pct=100*result['irr'] if baseline and irr.eligible(result) else None,
        financial_irr_vs_bau_pct=100*result['financial_irr'] if baseline and result.get('financial_irr_status')=='OK_UNIQUE' and finite(result.get('financial_irr')) else None,
        lcoe_net=financial.get('lcoe_net') if finite(financial.get('lcoe_net')) else None,
        served_pct=result['served_pct'] if finite(result.get('served_pct')) else None,
        unserved_kwh=result['unserved'],
        emissions_kg=sum(row['emissions'] for row in flows) if flows and all(finite(row.get('emissions')) for row in flows) else None)


def compact_result(result):
    """Keep the shared search cache small; detailed dispatch is rerun once selected."""
    return {**{k:result[k] for k in ['sizes','total_sizes','new_sizes','npv','unserved','feasible','violation','pareto_metrics']},
        'boq':{k:result['boq'][k] for k in ['gross','equity','assets']},
        **{key:result.get(key) for key in ['irr','irr_status','irr_basis','irr_scope','financial_irr','financial_irr_status']}}


def point(result,goals,keys):
    m=result['pareto_metrics'];values={goal['key']:m.get(goal['key']) for goal in goals}
    valid=all(finite(value) for value in values.values())
    return dict(sizes=dict(result['sizes']),total_sizes=dict(result['total_sizes']),new_sizes=dict(result['new_sizes']),
        metrics=dict(m),values=values,feasible=bool(result['feasible']),violation=result['violation'],
        irr_status=result.get('irr_status'),financial_irr_status=result.get('financial_irr_status'),
        gross_capex=result['boq']['gross'],net_capex=result['boq']['equity'],
        _valid=valid,_vector=tuple((1 if goal['direction']=='min' else -1)*values[goal['key']] for goal in goals) if valid else (),
        _tie=(result['boq']['gross'],tuple(result['sizes'][key] for key in keys)),
        _npv=result['npv'],_unserved=result['unserved'])


def quality(candidate):
    return (0 if candidate['_valid'] else 1,0 if candidate['feasible'] else 1,0 if candidate['feasible'] else candidate['violation'])


def dominates(a,b):
    """Constraint domination; infeasible designs cannot displace feasible ones."""
    qa,qb=quality(a),quality(b)
    if qa!=qb:return qa<qb
    if not a['_valid']:return False
    av,bv=a['_vector'],b['_vector']
    return all(x<=y for x,y in zip(av,bv)) and any(x<y for x,y in zip(av,bv))


def nondominated_sort(population):
    dominated=[[] for _ in population];counts=[0]*len(population);front=[]
    for i,a in enumerate(population):
        for j in range(i+1,len(population)):
            b=population[j]
            if dominates(a,b):dominated[i].append(j);counts[j]+=1
            elif dominates(b,a):dominated[j].append(i);counts[i]+=1
        if counts[i]==0:front.append(i)
    fronts=[]
    while front:
        fronts.append(front);following=[]
        for i in front:
            for j in dominated[i]:
                counts[j]-=1
                if counts[j]==0:following.append(j)
        front=following
    return fronts


def crowding(population,front):
    distances={i:0. for i in front}
    if not front or not population[front[0]]['_valid']:return distances
    for axis in range(len(population[front[0]]['_vector'])):
        ordered=sorted(front,key=lambda i:(population[i]['_vector'][axis],population[i]['_tie']))
        low=population[ordered[0]]['_vector'][axis];high=population[ordered[-1]]['_vector'][axis]
        if high==low:continue
        distances[ordered[0]]=distances[ordered[-1]]=math.inf
        for previous,current,following in zip(ordered,ordered[1:],ordered[2:]):
            distances[current]+=(population[following]['_vector'][axis]-population[previous]['_vector'][axis])/(high-low)
    return distances


def rank_and_crowding(population):
    rank={};distance={}
    for order,front in enumerate(nondominated_sort(population)):
        rank.update({i:order for i in front});distance.update(crowding(population,front))
    return rank,distance


def environmental_selection(population,size):
    selected=[]
    for front in nondominated_sort(population):
        distances=crowding(population,front)
        ordered=sorted(front,key=lambda i:(-distances[i],population[i]['_tie']))
        selected.extend(ordered[:size-len(selected)])
        if len(selected)==size:break
    return [population[i] for i in selected]


def frontier(candidates):
    """Exact first constrained front for 2–3 objectives in O(n log n).

    Equivalent objective vectors use one deterministic design, without dropping
    any distinct trade-off. This also keeps constant-objective grids compact.
    """
    valid=[candidate for candidate in candidates if candidate['_valid']]
    if not valid:return []
    admissible=min(quality(candidate) for candidate in valid)
    unique={}
    for candidate in valid:
        if quality(candidate)!=admissible:continue
        vector=candidate['_vector'];previous=unique.get(vector)
        if previous is None or candidate['_tie']<previous['_tie']:unique[vector]=candidate
    ordered=[unique[vector] for vector in sorted(unique)]
    if len(ordered[0]['_vector'])==2:
        result=[];lowest=math.inf
        for candidate in ordered:
            value=candidate['_vector'][1]
            if value<lowest:result.append(candidate);lowest=value
        return result
    # Prefix minimum on the second coordinate: any earlier point with no
    # greater second and third coordinate dominates the current 3-D vector.
    ys=sorted({candidate['_vector'][1] for candidate in ordered});tree=[math.inf]*(len(ys)+1);result=[]
    for candidate in ordered:
        _,y,z=candidate['_vector'];index=bisect.bisect_left(ys,y)+1;i=index;lowest=math.inf
        while i>0:lowest=min(lowest,tree[i]);i-=i&-i
        if lowest>z:result.append(candidate)
        i=index
        while i<len(tree):tree[i]=min(tree[i],z);i+=i&-i
    return result


def representative(front):
    if not front:return None
    low=[min(point['_vector'][j] for point in front) for j in range(len(front[0]['_vector']))]
    high=[max(point['_vector'][j] for point in front) for j in range(len(low))]
    def distance(point):return sum(((value-a)/(b-a))**2 if b>a else 0 for value,a,b in zip(point['_vector'],low,high))
    return min(front,key=lambda point:(distance(point),point['_tie']))


def summary(candidate):
    value=candidate['metrics'].get('irr_vs_bau_pct')
    return dict(npv=candidate['_npv'],irr=value/100 if finite(value) else None,irr_status=candidate.get('irr_status'),unserved=candidate['_unserved'],feasible=candidate['feasible'],sizes=candidate['sizes'])


def payload(p,front,exact,status,evaluations,undefined_count=0):
    start=representative(front);points=[];representative_id=None
    for i,candidate in enumerate(front,1):
        item={key:value for key,value in candidate.items() if not key.startswith('_')};item['id']='pareto-'+str(i)
        points.append(item)
        if candidate is start:representative_id=item['id']
    return dict(objectives=definitions(p),points=points,exact=exact,representative_id=representative_id,
        representative_rule=REPRESENTATIVE_RULE,status=status,horizon_years=p['settings']['life'],evaluations=evaluations,
        undefined_objectives_count=undefined_count,equivalent_vectors='One deterministic design is shown per distinct objective vector.')


def front_payload(p,candidates,front,complete):
    """Report only metrics evaluated on the basis used to build this front."""
    if not front:
        details=[]
        if 'Min LCOE' in p['settings']['pareto_objectives']:details.append('LCOE requires positive PV generation after curtailment.')
        if 'Max IRR' in p['settings']['pareto_objectives']:details.append('IRR requires a negative initial incremental investment and one unambiguous real return; undefined or multiple roots are excluded.')
        status='No evaluated design has defined values for every selected objective. '+' '.join(details)
    elif front[0]['feasible']:status='Feasible Pareto trade-offs'
    else:status='No design meets every service and reserve target; shown trade-offs have the smallest remaining violation.'
    undefined_count=sum(not candidate['_valid'] for candidate in candidates)
    return payload(p,front,complete,status,len(candidates),undefined_count)


def anchors(data):
    """Include the displayed compromise and the best point for each goal."""
    points=data['points']
    if not points:return []
    start=next(row for row in points if row['id']==data['representative_id'])
    selected=[start]
    for goal in data['objectives']:
        sign=1 if goal['direction']=='min' else -1
        extreme=min(points,key=lambda row:sign*row['values'][goal['key']])
        if extreme not in selected:selected.append(extreme)
    return [point['sizes'] for point in selected]


def shortlist(data,limit):
    """Stratify the ordered frontier; never truncate it to its first points."""
    points=data['points']
    if len(points)<=limit:return [row['sizes'] for row in points]
    selected=anchors(data)
    for i in range(limit):
        sizes=points[round(i*(len(points)-1)/(limit-1))]['sizes']
        if sizes not in selected:selected.append(sizes)
        if len(selected)==limit:break
    return selected


def search(p,case,keys,base,cost,budget_ok,evaluate,log,seeds,progress,plan,complete_limit,known=None,screening=False):
    s=p['settings'];goals=definitions(p);method=s['search_method'];algorithm='NSGA-II' if method=='Genetic algorithm' else 'Exhaustive Pareto search'
    if progress:progress.emit('stage','Building the size grid and budget constraints for the Pareto search.',phase='Preparing Pareto search',algorithm=algorithm,pareto_count=0)
    axes,design,info=plan(p,case,keys,base,cost,budget_ok);dims=len(axes);last=tuple(axis['last'] for axis in axes)
    if method=='Complete search' and info['combinations']>complete_limit:
        raise ValueError(f'Complete Pareto search has {info["combinations"]:,} combinations after budget pruning. Use larger size steps or Genetic algorithm. The complete-search limit is {complete_limit:,} combinations per solution.')
    limit=int(s['ga_max_evaluations']) if method=='Genetic algorithm' else info['combinations']
    rng=random.Random(int(s['seed'])) if method=='Genetic algorithm' else None;memo={};rejected=set();scanned=0;history=[];last_generation=0;current_front=[];current_start=None;new_evaluations=0;reused_evaluations=0
    if progress:progress.emit('search_plan',f'{algorithm}: {info["combinations"]:,} grid combinations after budget range checks.',phase='Searching Pareto trade-offs',method=method,algorithm=algorithm,combinations=info['combinations'],evaluation_limit=limit,evaluations=0,scanned=0,rejected=0,pareto_count=0)
    def ev(genome):
        nonlocal new_evaluations,reused_evaluations
        genome=tuple(genome)
        if genome in memo:return memo[genome]
        if genome in rejected:return None
        sizes=design(genome);cached=bool(known and known(sizes))
        if not cached and new_evaluations>=limit:return None
        investment=cost(sizes)
        if not budget_ok(investment,case) or investment['equity'] < -1e-7:rejected.add(genome);return None
        if progress:progress.emit('candidate',f'Testing Pareto design {len(memo)+1}: {sizes_text(sizes)}.',candidate_sizes=sizes,candidate_number=len(memo)+1,candidate_cost=investment['gross'],evaluations=new_evaluations,scanned=scanned,rejected=len(rejected),year=0,year_total=0)
        candidate=point(evaluate(sizes),goals,keys);candidate['_genome']=genome;memo[genome]=candidate
        if cached:reused_evaluations+=1
        else:new_evaluations+=1
        if progress:progress.emit('candidate_result',f'Design {len(memo)} evaluated for the selected Pareto objectives; '+('service and reserve checks met.' if candidate['feasible'] else 'service or reserve target not met.'),evaluations=new_evaluations,evaluated_designs=len(memo),reused_evaluations=reused_evaluations,scanned=scanned,rejected=len(rejected),year=0,year_total=0)
        return candidate
    def report(generation):
        nonlocal current_front,current_start
        current_front=frontier(memo.values());current_start=representative(current_front)
        history.append(dict(generation=generation,evaluations=new_evaluations,evaluated_designs=len(memo),reused_evaluations=reused_evaluations,pareto_count=len(current_front),npv=current_start['_npv'] if current_start else None,unserved=current_start['_unserved'] if current_start else None))
        log(f'{algorithm}: {len(memo)} evaluated designs; {len(current_front)} distinct Pareto trade-offs. No unique best design is selected.')
        if progress:progress.emit('pareto_update',f'{len(current_front)} distinct Pareto trade-offs among {len(memo)} evaluated designs.',pareto_count=len(current_front),evaluations=new_evaluations,evaluated_designs=len(memo),reused_evaluations=reused_evaluations,scanned=scanned,best=summary(current_start) if current_start else None,year=0,year_total=0)
        return tuple((quality(candidate),candidate['_vector']) for candidate in current_front)
    def repair(genome):
        genome=tuple(max(0,min(axis['last'],int(value))) for axis,value in zip(axes,genome))
        if budget_ok(cost(design(genome)),case):return genome
        lo,hi=0,max(genome)
        while lo<hi:
            mid=(lo+hi+1)//2;candidate=tuple(value*mid//max(genome) for value in genome)
            if budget_ok(cost(design(candidate)),case):lo=mid
            else:hi=mid-1
        return tuple(value*lo//max(genome) for value in genome)
    stop_reason='All grid combinations checked'
    if method=='Complete search':
        interval=max(100,math.ceil(info['combinations']/20))
        for number,genome in enumerate(itertools.product(*(range(axis['values']) for axis in axes)),1):
            scanned=number-1;ev(genome);scanned=number
            if number%interval==0:report(number)
        report(info['combinations']);complete=True
    else:
        population_size=min(int(s['population']),info['combinations'],limit)
        initial=[repair(tuple(round((sizes[axis['key']]-axis['min'])/axis['step']) for axis in axes)) for sizes in seeds or []]
        seed_genomes=list(dict.fromkeys(initial));initial=[]
        initial += [repair(last),(0,)*dims,repair(tuple(value//2 for value in last))]
        peak=max((row['load_kW'] for row in p['profiles']),default=0)*(1+s['load_margin']/100)*(1+s['distribution_loss'])
        solar=max((row.get('factor',0) for row in p['profiles']),default=0)
        battery=max(s['reserve']/s['dod'] if s['dod'] else 0,peak/s['c_rate'] if s['power_mode']=='C-rate' else peak*max(s['startup_hours'],1))
        useful=dict(pv=peak/solar if solar else 0,battery=battery,power=peak,diesel=peak,grid=peak)
        for scale in [.5,1,2]:initial.append(repair(tuple(round((useful[axis['key']]*scale-axis['min'])/axis['step']) for axis in axes)))
        initial += [repair(tuple(last[i] if i==j else 0 for i in range(dims))) for j in range(dims)]
        initial += [repair(genome) for genome in itertools.product(*[(0,value) if value else (0,) for value in last])]
        initial=list(dict.fromkeys(initial))[:population_size]
        attempts=0
        while len(initial)<population_size and attempts<max(100,population_size*30):
            genome=repair(tuple(rng.randint(0,axis['last']) for axis in axes));attempts+=1
            if genome not in initial:initial.append(genome)
        for genome in dict.fromkeys(seed_genomes+initial):ev(genome)
        population=environmental_selection(list(memo.values()),population_size)
        signature=report(0);stalled=0;stop_reason='Generation limit reached'
        for generation in range(1,int(s['generations'])+1):
            if new_evaluations>=limit:stop_reason='Simulation limit reached';break
            if len(memo)+len(rejected)>=info['combinations']:stop_reason='All grid combinations checked';break
            if not population:break
            ranks,distances=rank_and_crowding(population);offspring=[];offspring_genomes=set();attempts=0
            if progress:progress.emit('search_stage',f'NSGA-II generation {generation}/{int(s["generations"])}: nondomination rank and crowding.',search_stage='NSGA-II parent and offspring selection',generation=generation,generation_total=int(s['generations']),stalled_generations=stalled)
            def parent():
                tournament=rng.sample(range(len(population)),min(int(s['tournament']),len(population)))
                best=min((ranks[i],-distances[i]) for i in tournament)
                return population[rng.choice([i for i in tournament if (ranks[i],-distances[i])==best])]['_genome']
            while len(offspring)<population_size and attempts<max(100,population_size*30) and new_evaluations<limit:
                a,b=parent(),parent();child=[]
                for j,(x,y) in enumerate(zip(a,b)):
                    value=x if rng.random()<.5 else y
                    if rng.random()<s['mutation']:
                        radius=max(1,math.ceil((last[j]+1)/(4+generation)))
                        value=rng.randint(0,last[j]) if rng.random()<.5 else value+rng.randint(-radius,radius)
                    child.append(value)
                genome=repair(child);attempts+=1
                if genome in offspring_genomes:continue
                candidate=ev(genome)
                if candidate is not None:offspring.append(candidate);offspring_genomes.add(genome)
            combined={candidate['_genome']:candidate for candidate in population+offspring}
            population=environmental_selection(list(combined.values()),population_size)
            last_generation=generation;updated=report(generation);stalled=stalled+1 if updated==signature else 0;signature=updated
            if s['ga_stall_generations']>0 and stalled>=s['ga_stall_generations']:stop_reason='Stopped after generations without a change in the Pareto front';break
            if not offspring:stop_reason='No admissible offspring found';break
        if new_evaluations>=limit:stop_reason='Simulation limit reached'
        complete=len(memo)+len(rejected)==info['combinations']
        if complete:stop_reason='All grid combinations checked'
    if not memo:raise ValueError('No evaluated Pareto design has a valid non-negative net investment. Check grants, community contribution and size limits.')
    data=front_payload(p,memo.values(),current_front,complete)
    status=data['status']
    data.update(new_evaluations=new_evaluations,reused_evaluations=reused_evaluations)
    # An empty front retains a diagnostic simulation, never a fake zero LCOE.
    chosen=current_start or min(memo.values(),key=lambda candidate:(quality(candidate),candidate['_tie']))
    info.update(method=method,algorithm=algorithm,evaluations=new_evaluations,evaluated_designs=len(memo),reused_evaluations=reused_evaluations,budget_rejections=len(rejected),complete=complete,evaluation_limit=limit,
        generations_completed=last_generation,stop_reason=stop_reason,budget_policy='Hard budget constraint',status=status,pareto=data,
        elitism='Parent plus offspring environmental selection; a fixed elite count is not used.')
    if progress and not screening:progress.emit('search_complete',f'Pareto search finished: {len(current_front)} trade-offs. '+('Every grid combination was checked.' if complete else 'The front is approximate and covers evaluated designs; global completeness is not guaranteed.'),phase='Pareto search finished',stop_reason=stop_reason,evaluations=new_evaluations,evaluated_designs=len(memo),reused_evaluations=reused_evaluations,scanned=info['combinations'] if complete else scanned,rejected=len(rejected),pareto_count=len(current_front),best=summary(chosen))
    return chosen['sizes'],history,info
