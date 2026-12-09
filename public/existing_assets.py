"""Resolve reference equipment, additional optimized sizes and fixed final sizes."""
import json
from pathlib import Path
import system_config
DEFAULTS=json.loads(Path(__file__).with_name('existing_options.json').read_text(encoding='utf-8'))
KEYS=['pv','battery','power','diesel','grid']

def independent(p):return p['settings'].get('bau_cost_mode')=='Independent amounts'

def enabled(p):
    return p['settings']['use_bau'] and p['settings'].get('retain_bau_sizes',p['settings'].get('retain_bau_pv',False)) is True

def power_mode(p,scope='components'):
    mode=p['settings'].get('bau_power_mode','Follow project') if scope=='bau_components' else 'Follow project'
    return p['settings']['power_mode'] if mode=='Follow project' else mode

def c_rate(p,scope='components'):
    s=p['settings']
    return s.get('bau_c_rate',.5) if scope=='bau_components' and s.get('bau_power_mode','Follow project')=='C-rate' else s['c_rate']

def reference(p):
    z={k:p['bau_components'][k]['fixed'] if system_config.selected(p,k,'bau_components') else 0. for k in KEYS}
    if power_mode(p,'bau_components')=='C-rate':z['power']=z['battery']*c_rate(p,'bau_components')
    return z

def optimized(p,key):
    return p['settings']['study']=='Optimize' and p['components'][key]['optimize'] and not(key=='power' and p['settings']['power_mode']=='C-rate')

def resolve(p,z,baseline=False):
    if baseline:return dict(total=dict(z),new={k:0. for k in KEYS},retained=dict(z))
    ref=reference(p) if enabled(p) else {k:0. for k in KEYS};total={};new={};retained={}
    for key in KEYS:
        if key=='power' and p['settings']['power_mode']=='C-rate':continue
        if not system_config.selected(p,key):
            total[key]=0.
        else:total[key]=ref[key]+z[key] if enabled(p) and optimized(p,key) else z[key]
        retained[key]=min(ref[key],total[key]);new[key]=max(0,total[key]-retained[key])
    if p['settings']['power_mode']=='C-rate':
        total['power']=total['battery']*p['settings']['c_rate']
        retained['power']=min(ref['power'],total['power'])
        new['power']=max(0,total['power']-retained['power'])
    return dict(total=total,new=new,retained=retained)

def retained_pv(p,z=None):
    if z is None:z={k:p['components'][k]['fixed'] for k in KEYS}
    return resolve(p,z)['retained']['pv']

def cost_capacity(p,key,amount):
    """Quantity required for cost validation; unknown values remain unknown."""
    if not enabled(p):return amount
    if amount is None:return None
    derived=key=='power' and p['settings']['power_mode']=='C-rate'
    additional=optimized(p,'battery' if derived else key)
    if additional and not derived:return amount
    raw=0.
    if system_config.selected(p,key,'bau_components'):
        ref_derived=key=='power' and power_mode(p,'bau_components')=='C-rate'
        raw=p['bau_components']['battery' if ref_derived else key]['fixed']
        if raw is None:return None
        if ref_derived:
            rate=c_rate(p,'bau_components')
            if rate is None or rate=='' or isinstance(rate,bool):return None
            raw*=rate
    if derived and additional and system_config.selected(p,'battery','bau_components'):
        battery=p['bau_components']['battery']['fixed']
        if battery is None:return None
        amount+=battery*p['settings']['c_rate']
    return max(0,amount-raw)

def zero_basis(p):
    gross=p.get('bau_initial_capex',0)
    return dict(assets={k:0. for k in KEYS},gross=gross,equity=gross,grants=0,quantities={},rates={},totals={})

def lifecycle(p,key,year,basis):
    c=p['bau_components'][key];s=p['settings']
    if independent(p):
        return (s['bau_om_'+key],s['bau_replacement_'+key] if c['replacement_year']==year else 0.,s['bau_residual_'+key] if year==s['life'] else 0.)
    asset=basis['assets'][key]
    return (asset*c['om']/100,asset*c['replacement_pct']/100 if c['replacement_year']==year else 0.,asset*c['residual']/100 if year==s['life'] else 0.)
