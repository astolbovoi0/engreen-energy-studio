"""Workbook/CSV transport, official PVGIS and ECB requests. No inferred demand."""
import base64, copy, csv, hashlib, io, json, math, re, urllib.request, urllib.parse, zipfile, xml.etree.ElementTree as ET
from pathlib import Path
from datetime import datetime,timedelta,timezone
import openpyxl
from model import CHARGE_FIELDS,YEAR_KEYS,KEYS,COMPONENT_FACTOR_KEYS,truth,numeric

# Column names are suggestions only: the import preview shows every mapping.
IMPORT_ALIASES={
    'profile':['profile','profile id','profile name','profilo','nome profilo'],
    'timestamp':['timestamp','datetime','date time','date/time','date','data','data ora','data/ora','data e ora'],
    'load_kW':['load_kw','load kw','demand kw','power kw','average power kw','carico kw','potenza kw'],
    'load_kWh':['load_kwh','load kwh','demand kwh','energy kwh','carico kwh','energia kwh','consumo kwh'],
    'pv_capacity_factor':['pv_capacity_factor','pv capacity factor','pv factor','fattore fv','pv ac factor','pv ac factor 0-1','pv kw/kwp','kw/kwp'],
    'irradiance_W_m2':['irradiance_w_m2','irradiance w m2','irradiance w/m2','irradianza w/m2','irradiance w/m²','irradianza w/m²'],
    'pv_power_kW':['pv_power_kw','pv kw','pv ac power kw','pv production kw','potenza fv kw','produzione fv kw'],
    'grid_available':['grid_available','grid available','grid availability','rete disponibile'],
    'grid_price':['grid_price','grid price','grid_price_eur_per_kwh','purchase price','prezzo acquisto'],
    'export_price':['export_price','export price','export_price_eur_per_kwh','selling price','prezzo vendita'],
    'priority_load_kW':['priority_load_kw','priority load kw','critical load kw','carico prioritario kw'],
}

PROFILE_FIELDS=['profile','timestamp','load_kW','load_kWh','pv_capacity_factor','irradiance_W_m2','grid_available','grid_price','export_price','priority_load_kW']
COMP_FIELDS=['key','fixed','min','max','optimize','om','grant','replacement_year','replacement_pct','residual']
CAPEX_FIELDS=['label','component','basis','quantity','rate','enabled','id','include_in_budget','boq_row','boq_basis']
CASE_FIELDS=['enabled','name','budget_mode','pv_budget','bess_budget','total_budget','outage_hours']

# A:W are positional legacy fields, X:Z are used by demand.write_study.
# Only explicit component entries belong in the input JSON. The blue Excel
# links follow the common factor for that year, even if it is edited later.
FACTOR_TITLE='Component multipliers'
FACTOR_COLUMNS={key:col for col,key in enumerate(COMPONENT_FACTOR_KEYS,27)}
def factor_label(key):
    measure,asset=key.rsplit('_',1)
    label={'pv':'PV','battery':'BESS energy','power':'BESS power (PCS)','diesel':'Diesel','grid':'Grid'}[asset]
    return label+(' · O&M factor' if measure=='om_factor' else ' · replacement factor')

def factor_base(key,row):
    return ('U' if key.startswith('om_') else 'V')+str(row)

def read_years(ws):
    detailed=ws['AA5'].value==FACTOR_TITLE
    if detailed and any(ws.cell(6,col).value!=factor_label(key) for key,col in FACTOR_COLUMNS.items()):
        raise ValueError('Years sheet has unrecognized component multipliers. Restore the column headings and order in AA:AJ.')
    years=[]
    for cells in ws.iter_rows(min_row=7,max_col=len(YEAR_KEYS)):
        if cells[0].value is None:continue
        year={k:c.value for k,c in zip(YEAR_KEYS,cells)}
        if detailed:
            for key,col in FACTOR_COLUMNS.items():
                cell=ws.cell(cells[0].row,col)
                if cell.value in (None,'','='+factor_base(key,cell.row)):continue
                year[key]=numeric(cell.value,'Years!'+cell.coordinate+' '+factor_label(key))
        years.append(year)
    return years

# Project diesel settings already have dedicated workbook cells.
CHARGING_KEYS=tuple(k for k in CHARGE_FIELDS if k not in ('diesel_charge_battery','diesel_charge_target'))+tuple(
    'bau_'+k for k in CHARGE_FIELDS)

def schema():return json.loads(Path(__file__).with_name('schema.json').read_text(encoding='utf-8'))
def new_project():
    spec=schema();s={row[0]:row[1] for rows in spec['groups'].values() for row in rows}
    c={k:dict(zip(COMP_FIELDS,[k,0,0,0,k in ['pv','battery'],0,0,0,0,0])) for k in KEYS}
    years=[dict(zip(YEAR_KEYS,[i,'Base',0,0,0,0,0,0,5,1,1,0,3.3,0,0,0,0,0,0,0,1,1,1])) for i in range(1,s['life']+1)]
    return dict(version=2,settings=s,components=c,bau_components={k:{**v,'optimize':False} for k,v in c.items()},bau_initial_capex=0,years=years,boq_rates={str(x['row']):x['rate'] for x in spec['boq_items']},profiles=[],sources=[],scenarios=[dict(zip(CASE_FIELDS,[True,'Base','None',0,0,0,0]))])

def normalize_bess_power(p):
    """The workbook stores derived project kW. Preserve legacy inputs for review."""
    settings=p['settings'];power=p['components']['power']
    if settings.get('power_mode') not in ('C-rate','Independent'):raise ValueError('Project battery power must use C-rate.')
    if settings.get('power_mode')=='Independent':
        p['bess_power_legacy']=dict(power_mode='Independent',c_rate=settings.get('c_rate'),
            power=copy.deepcopy(power),bau_power_mode=settings.get('bau_power_mode','Follow project'),source='Excel import')
        settings['c_rate']=None
        if settings.get('bau_power_mode','Follow project')=='Follow project':settings['bau_power_mode']='Independent'
        p.setdefault('sources',[]).append(dict(kind='Battery power sizing',message='Project power now follows battery capacity and C-rate. Enter a C-rate before recalculating. Previous independent power inputs are retained for review.'))
    settings['power_mode']='C-rate';power['optimize']=False
    rate=settings.get('c_rate')
    for field in ('fixed','min','max'):
        # Formula cache values are unnecessary for these known derived fields.
        if isinstance(power.get(field),str) and power[field].startswith('='):
            energy=p['components']['battery'].get(field)
            power[field]=energy*rate if all(isinstance(v,(int,float)) and not isinstance(v,bool) and math.isfinite(v) for v in (energy,rate)) else None
    inactive={'settings.power_mode','settings.power_size_step',*(f'components.power.{field}' for field in ('fixed','min','max','optimize'))}
    for scenario in p.get('scenarios',[]):
        changes=scenario.get('changes',[]);removed=[c for c in changes if c.get('target') in inactive]
        if removed:
            scenario.setdefault('entered_changes',[]).extend(copy.deepcopy(removed))
            scenario['changes']=[c for c in changes if c.get('target') not in inactive]
    return p


def read_workbook(path):
    w,import_warnings=_load_import_workbook(path,data_only=False);p=new_project()
    p['model_revision']=w['Methodology']['B45'].value or 'legacy'
    if 'System setup' in w.sheetnames:
        config={'version':1,'components':{},'bau_components':{}}
        for label,value,scope,key,_ in w['System setup'].iter_rows(min_row=5,max_col=5,values_only=True):
            if not key:continue
            if scope in ['components','bau_components']:config[scope][key]=truth(value)
            elif scope=='feature':config[key]=truth(value)
        p['configuration']=config
    seen_settings=set()
    for name in schema()['groups']:
        if name not in w.sheetnames:continue
        for row in w[name].iter_rows(min_row=7,max_col=6):
            key=row[5].value
            if key:p['settings'][key]=row[1].value;seen_settings.add(key)
    if 'CAPEX lines' in w.sheetnames:
        costs=w['CAPEX lines']
        if costs['A1'].value not in ('Engreen CAPEX lines v1','Engreen CAPEX lines v2'):
            raise ValueError('Unrecognized CAPEX lines sheet. Use the exported column layout.')
        p['capex_lines']=[]
        fields=CAPEX_FIELDS if costs['A1'].value.endswith('v2') else CAPEX_FIELDS[:7]
        for i,values in enumerate(costs.iter_rows(min_row=5,max_col=len(fields),values_only=True),5):
            if all(v is None for v in values):continue
            line=dict(zip(fields,values))
            line['enabled']=truth(line['enabled'])
            if line.pop('include_in_budget',None) not in (None,'Yes (default)'):
                line['include_in_budget']=truth(values[7])
            if line.get('boq_row') is None:line.pop('boq_row',None)
            elif type(line['boq_row']) is not int or line['boq_row']<1:
                raise ValueError(f'CAPEX lines I{i}: invalid source row.')
            basis=line.pop('boq_basis',None)
            if basis is not None:
                try:parts=json.loads(basis)
                except (TypeError,ValueError):parts=None
                if not isinstance(parts,list) or not all((type(part) is int and part>0) or part in (*KEYS,'other') for part in parts):
                    raise ValueError(f'CAPEX lines J{i}: invalid percentage basis. Restore the exported row references.')
                line['boq_basis']=parts
            p['capex_lines'].append(line)
    if 'Objective selection' in w.sheetnames:
        selection=w['Objective selection']
        if selection['A1'].value!='Engreen objective selection v1':raise ValueError('The objective selection format is not recognized. Choose two or three objectives on the site before rerunning.')
        goals=[row[1] for row in selection.iter_rows(min_row=5,max_col=2,values_only=True) if row[1] not in (None,'')]
        allowed=['Max NPV','Max IRR','Min LCOE','Max load served','Min CO2']
        if any(goal not in allowed for goal in goals):raise ValueError('Objective selection contains an unknown objective. Choose only the listed objectives.')
        if len(set(goals))!=len(goals):raise ValueError('Objective selection contains duplicates. Choose two or three distinct objectives.')
        if p['settings'].get('objective')=='Multi-objective' and len(goals) not in [2,3]:raise ValueError('Multi-objective selection needs two or three distinct objectives. Complete the Objective selection sheet before importing.')
        if len(goals)>3:raise ValueError('Objective selection accepts at most three objectives.')
        p['settings']['pareto_objectives']=goals
    elif p['settings'].get('objective')=='Multi-objective':
        raise ValueError('Multi-objective selection is missing. Add the Objective selection sheet with two or three objectives, or choose a single objective before importing; no objective pair has been assumed.')
    for sheet,key in [('Components','components'),('BAU','bau_components')]:
        p[key]={}
        for row in w[sheet].iter_rows(min_row=7,max_row=11,max_col=10):
            a=[c.value for c in row];p[key][a[0]]=dict(zip(COMP_FIELDS,a))
    if 'retain_bau_sizes' not in seen_settings:p['settings']['retain_bau_sizes']=p['settings'].get('retain_bau_pv',False) is True
    p['bau_initial_capex']=w['BAU']['B15'].value
    p['years']=read_years(w['Years'])
    import demand
    demand.read_study(w,p)
    cases=w['Scenarios']
    has_comparison=cases['H6'].value=='Run without budget'
    p['scenarios']=[]
    for row in cases.iter_rows(min_row=7,max_col=8,values_only=True):
        if row[0] is None:continue
        case=dict(zip(CASE_FIELDS,row))
        if has_comparison and row[7] not in (None,'') and truth(row[7]):
            case['run_without_budget']=True
        p['scenarios'].append(case)
    if 'Scenario changes' in w.sheetnames:
        for row in w['Scenario changes'].iter_rows(min_row=2,max_col=3,values_only=True):
            if row[0] is None:continue
            case=next((c for c in p['scenarios'] if c['name']==row[0]),None)
            if case is None:raise ValueError('Scenario changes contains an unknown scenario: '+str(row[0]))
            value=row[2]
            if row[1]=='settings.pareto_objectives':
                try:value=json.loads(value)
                except (ValueError,TypeError):raise ValueError('Scenario changes has an invalid Pareto objective selection; it must contain a JSON list of two or three objective names.')
                if not isinstance(value,list) or len(value) not in [2,3] or any(not isinstance(goal,str) or goal not in ['Max NPV','Max IRR','Min LCOE','Max load served','Min CO2'] for goal in value) or len(set(value))!=len(value):raise ValueError('Scenario changes needs two or three distinct, recognized Pareto objectives.')
            case.setdefault('changes',[]).append(dict(target=row[1],value=value))
    p['boq_rates']={str(w['BoQ rates'].cell(i,1).value):w['BoQ rates'].cell(i,5).value for i in range(7,w['BoQ rates'].max_row+1) if w['BoQ rates'].cell(i,1).value is not None}
    for k in ['75','76']:p['boq_rates'][k]=p['boq_rates']['21' if k=='75' else '65']
    p['profiles']=[];gap=False
    if w['Methodology']['B42'].value:
        try:p['sources']=json.loads(w['Methodology']['B42'].value)
        except (ValueError,TypeError):raise ValueError('Saved source metadata is invalid; do not edit Methodology B42.')
    if 'Import metadata' in w.sheetnames:
        metadata=w['Import metadata'];chunks={}
        if metadata['A1'].value!='Engreen input metadata v1':raise ValueError('The saved import metadata format is not recognized.')
        for key,part,fragment in metadata.iter_rows(min_row=5,max_col=3,values_only=True):
            if key is None and part is None and fragment is None:continue
            if key not in ['sources','reference_import','currency_conversion_audit','grand_total','financial_kpis','boq_budget','boq_snapshot','charging'] or not isinstance(part,int) or part<1 or not isinstance(fragment,str):raise ValueError('Saved import metadata is incomplete. Do not edit the Import metadata sheet.')
            group=chunks.setdefault(key,{})
            if part in group:raise ValueError('Saved import metadata has duplicate parts.')
            group[part]=fragment
        for key,parts in chunks.items():
            if sorted(parts)!=list(range(1,len(parts)+1)):raise ValueError('Saved import metadata has a missing part.')
            try:p[key]=json.loads(''.join(parts[i] for i in sorted(parts)))
            except (ValueError,TypeError):raise ValueError('Saved import metadata is invalid. Do not edit the Import metadata sheet.')
    if 'charging' in p:
        opts=p.pop('charging')
        if not isinstance(opts,dict) or not set(opts).issubset(CHARGING_KEYS):
            raise ValueError('Invalid charging strategy in Import metadata.')
        p['settings'].update(opts)
    if 'boq_snapshot' in p and p['boq_snapshot'] not in ('full','extras'):
        raise ValueError('Invalid BoQ pricing method in Import metadata.')
    if 'boq_budget' in p and not (isinstance(p['boq_budget'],dict) and all(isinstance(v,bool) for v in p['boq_budget'].values())):
        raise ValueError('Invalid BoQ budget selections in Import metadata.')
    if 'financial_kpis' in p and not (isinstance(p['financial_kpis'],list) and all(isinstance(k,str) for k in p['financial_kpis'])):
        raise ValueError('Saved financial indicators must be a list of names.')
    if not isinstance(p['sources'],list):raise ValueError('Saved sources must be a list.')
    if import_warnings:p['sources'].append(dict(kind='Workbook print settings',warnings=import_warnings))
    choices=next((x for x in p['sources'] if x.get('kind')=='Input choices'),{})
    p['accepted_defaults']=choices.get('accepted_defaults',[])
    if 'Profile patterns' in w.sheetnames:
        patterns={}
        for vals in w['Profile patterns'].iter_rows(min_row=3,max_col=len(PROFILE_FIELDS)+1,values_only=True):
            if vals[0] is None:continue
            entry=patterns.setdefault(str(vals[0]),dict(profile=str(vals[0]),rows=[],period_mode_before=vals[-1]))
            entry['rows'].append(dict(zip(PROFILE_FIELDS,vals[:-1])))
        p['profile_patterns']=list(patterns.values())
    for row in w['Profiles'].iter_rows(min_row=7,max_col=len(PROFILE_FIELDS)):
        vals=[c.value for c in row]
        if all(v in (None,'') for v in vals):
            if p['profiles']:gap=True
            continue
        if gap:raise ValueError(f'Profiles row {row[0].row}: blank row inside data; no compression of gaps.')
        p['profiles'].append({**dict(zip(PROFILE_FIELDS,vals)),'_row':row[0].row})
    w.close()
    return normalize_bess_power(p)

def import_profile(path,name='profile.xlsx'):
    if name.lower().endswith('.csv'):
        raw=Path(path).read_text(encoding='utf-8-sig')
        try:dialect=csv.Sniffer().sniff(raw[:5000],delimiters=',;\t')
        except csv.Error:dialect=csv.excel  # A single load column has no delimiter.
        rows=list(csv.reader(io.StringIO(raw),dialect))
    else:
        w,_=_load_import_workbook(path,data_only=True,read_only=True);sheet=w['Profiles'] if 'Profiles' in w.sheetnames else w['Time_series'] if 'Time_series' in w.sheetnames else w.active;rows=list(sheet.values);w.close()
    header=None;result=[]
    for ri,row in enumerate(rows,1):
        if header is None:
            labels=[str(v).strip() if v is not None else '' for v in row]
            if 'load_kW' in labels or 'load_kWh' in labels:header={k:i for i,k in enumerate(labels) if k};continue
        elif any(v not in (None,'') for v in row):
            r={k:row[i] if i<len(row) else None for k,i in header.items() if k in PROFILE_FIELDS}
            for k in PROFILE_FIELDS:
                if k not in ['profile','timestamp'] and r.get(k) not in (None,''):r[k]=numeric(r[k],f'Row {ri} {k}')
            r['profile']=str(r.get('profile') or 'Base')
            if isinstance(r.get('timestamp'),datetime):r['timestamp']=r['timestamp'].isoformat(sep=' ')
            result.append(r)
    if not result:raise ValueError('No rows found under load_kW or load_kWh headers.')
    return result

def repeat_profile(project,profile,mode,start=None,days=None,columns='Load only',annualize=False):
    """Expand an explicit whole-day pattern chronologically; never scale power.
    The original pattern remains separate from the expanded Profiles input.
    """
    p=copy.deepcopy(project);s=p['settings'];dt=numeric(s['step'],'Time step')
    if dt not in [.25,.5,1]:raise ValueError('Choose a 15, 30 or 60 minute time step first.')
    saved=next((x for x in p.get('profile_patterns',[]) if x['profile']==profile),None)
    source=copy.deepcopy(saved['rows'] if saved else [r for r in p['profiles'] if r['profile']==profile])
    if not source:raise ValueError('Select an existing profile to repeat.')
    pattern_days=len(source)*dt/24
    if not pattern_days.is_integer() or not 1<=pattern_days<=366:raise ValueError('The pattern must contain complete days: 24 hourly, 48 half-hourly or 96 quarter-hourly rows per day.')
    supplied_times=[r.get('timestamp') not in (None,'') for r in source]
    if any(supplied_times) and not all(supplied_times):raise ValueError('Some source timestamps are missing. Complete all timestamps, or leave all blank and enter an output start date.')
    previous=None
    for i,r in enumerate(source,1):
        kw=r.get('load_kW');energy=r.get('load_kWh')
        if kw in (None,'') and energy in (None,''):raise ValueError(f'Pattern row {i}: supply load_kW or load_kWh. Missing demand is never generated.')
        if kw not in (None,''):kw=numeric(kw,f'Pattern row {i} load kW')
        if energy not in (None,''):energy=numeric(energy,f'Pattern row {i} load kWh')
        if kw not in (None,'') and energy not in (None,'') and not math.isclose(kw*dt,energy,rel_tol=1e-7,abs_tol=1e-7):raise ValueError(f'Pattern row {i}: kW and kWh disagree.')
        if all(supplied_times):
            try:t=datetime.fromisoformat(str(r['timestamp']))
            except ValueError:raise ValueError(f'Pattern row {i}: invalid timestamp.')
            if t.tzinfo:raise ValueError('Use local standard time without timezone offsets.')
            if previous and t-previous!=timedelta(hours=dt):raise ValueError(f'Pattern row {i}: duplicate timestamp or gap. Repair the pattern before repeating it.')
            previous=t
    start=start or source[0].get('timestamp')
    try:first=datetime.fromisoformat(str(start))
    except ValueError:raise ValueError('Enter an output start date and time. No date is assumed.')
    if first.tzinfo:raise ValueError('Use a local start time without a timezone suffix.')
    try:anniversary=first.replace(year=first.year+1)
    except ValueError:anniversary=None
    if mode=='Full year':
        if anniversary is None:raise ValueError('Choose a start date other than 29 February for a full-year profile.')
        end=anniversary;duration=(end-first).total_seconds()/86400
    elif mode=='Custom days':
        duration=numeric(days,'Days to generate',1,366)
        if duration!=int(duration):raise ValueError('Days to generate must be a whole number.')
        end=first+timedelta(days=duration)
        if end!=anniversary and not truth(annualize):raise ValueError('Confirm annualization for a custom period, or choose One full year. The annual Business Plan needs an explicit annual basis.')
    else:raise ValueError('Choose One full year or Custom number of days.')
    if columns not in ['Load only','All columns']:raise ValueError('Choose which columns to repeat.')
    count=round(duration*24/dt);keep=PROFILE_FIELDS if columns=='All columns' else ['profile','load_kW','load_kWh','priority_load_kW']
    expanded=[]
    for i in range(count):
        r={k:source[i%len(source)].get(k) for k in keep};r.update(profile=profile,timestamp=(first+timedelta(hours=i*dt)).isoformat(sep=' '));expanded.append(r)
    p['profiles']=[r for r in p['profiles'] if r['profile']!=profile]+expanded
    p['profile_patterns']=[x for x in p.get('profile_patterns',[]) if x['profile']!=profile]+[dict(profile=profile,rows=source,period_mode_before=saved['period_mode_before'] if saved else s['period_mode'])]
    s['period_mode']='Full year' if end==anniversary else 'Annualize sample';s['inputs_reviewed']=False
    record=dict(kind='Profile repetition',profile=profile,source_rows=len(source),source_days=int(pattern_days),output_rows=count,output_days=int(duration),start=first.isoformat(sep=' '),end_exclusive=end.isoformat(sep=' '),columns=columns,full_cycles=count//len(source),tail_rows=count%len(source),annualization_factor=1 if end==anniversary else 8760/(duration*24),method='Consecutive timestamps; source row = output index modulo source row count. Interval kW/kWh are copied, never multiplied. SOC carries across all intervals.',created_at=datetime.now(timezone.utc).isoformat())
    p['sources']=[x for x in p.get('sources',[]) if not (x.get('kind')=='Profile repetition' and x.get('profile')==profile)]+[record]
    return dict(project=p,summary=record)

def restore_pattern(project,profile):
    p=copy.deepcopy(project);saved=next((x for x in p.get('profile_patterns',[]) if x['profile']==profile),None)
    if not saved:raise ValueError('No saved pattern exists for this profile.')
    p['profiles']=[r for r in p['profiles'] if r['profile']!=profile]+copy.deepcopy(saved['rows'])
    p['settings']['period_mode']=saved['period_mode_before'];p['settings']['inputs_reviewed']=False
    p['profile_patterns']=[x for x in p['profile_patterns'] if x['profile']!=profile]
    p['sources']=[x for x in p.get('sources',[]) if not (x.get('kind')=='Profile repetition' and x.get('profile')==profile)]
    return p

def pvgis_url(s):
    q=dict(outputformat='json',pvcalculation=1,peakpower=1,pvtechchoice='crystSi',mountingplace='free',trackingtype=0,usehorizon=1,lat=numeric(s['latitude'],'Latitude',-90,90),lon=numeric(s['longitude'],'Longitude',-180,180),angle=numeric(s['tilt'],'Tilt',0,90),aspect=numeric(s['azimuth'],'Azimuth',-180,180),loss=numeric(s['loss'],'Loss',0,100),startyear=int(s['weather_year']),endyear=int(s['weather_year']),raddatabase=s['database'])
    return 'https://re.jrc.ec.europa.eu/api/v5_3/seriescalc?'+urllib.parse.urlencode(q)

def fetch_json(url):
    req=urllib.request.Request(url,headers={'User-Agent':'Engreen/2.0','Accept':'application/json'})
    with urllib.request.urlopen(req,timeout=60) as r:return json.load(r)

def apply_pvgis(p,data,source):
    s=p['settings'];offset=numeric(s['utc_offset'],'UTC offset',-12,14)
    if offset*4!=round(offset*4):raise ValueError('UTC offset must be in 15-minute increments.')
    hourly=data.get('outputs',{}).get('hourly',[])
    if not hourly:raise ValueError('PVGIS returned no hourly production.')
    points={}
    for row in hourly:
        t=datetime.strptime(row['time'],'%Y%m%d:%H%M').replace(minute=0)+timedelta(hours=offset)
        key=(t.month,t.day,t.hour,t.minute)
        if key in points:raise ValueError('Duplicate local PVGIS timestamps.')
        points[key]=numeric(row['P'],'PVGIS P')/1000
    # Assign mean hourly AC production as piecewise constant, preserving energy.
    # Quarter-hour offset timezones are supported by lookup of containing UTC hour.
    utcpoints={datetime.strptime(x['time'],'%Y%m%d:%H%M').replace(minute=0).strftime('%m-%d %H'):numeric(x['P'],'PVGIS P')/1000 for x in hourly}
    fills=0
    for row in p['profiles']:
        t=row['timestamp'] if isinstance(row['timestamp'],datetime) else datetime.fromisoformat(str(row['timestamp']));utc=t-timedelta(hours=offset)
        end=utc+timedelta(hours=s['step']);energy=0.0
        while utc<end:
            hour=utc.replace(minute=0,second=0,microsecond=0);key=hour.strftime('%m-%d %H')
            if key not in utcpoints and hour.month==2 and hour.day==29 and s['leap_day']=='Use 28 February':key=hour.replace(day=28).strftime('%m-%d %H');fills+=1
            if key not in utcpoints:raise ValueError(f'PVGIS has no matching hour for {t}. No silent filling.')
            stop=min(end,hour+timedelta(hours=1));energy+=utcpoints[key]*(stop-utc).total_seconds()/3600;utc=stop
        row['pv_capacity_factor']=energy/s['step']
    s['pv_mode']='AC factor';p.setdefault('sources',[]).append(dict(kind='PVGIS',source=source,retrieved_at=datetime.now(timezone.utc).isoformat(),parameters={k:s[k] for k in ['latitude','longitude','tilt','azimuth','loss','weather_year','database','utc_offset','leap_day']},alignment='UTC to local standard; month/day/hour; interval-overlap weighted hourly AC mean; no second PR',leap_fills=fills))
    return p

def parse_ecb(xml,base,target):
    root=ET.fromstring(xml);rates={'EUR':1.0};date=None
    for e in root.iter():
        if 'time' in e.attrib:date=e.attrib['time']
        if 'currency' in e.attrib:rates[e.attrib['currency']]=float(e.attrib['rate'])
    if base not in rates or target not in rates:raise ValueError('Currency is not available in the ECB reference feed. Enter a rate and source explicitly.')
    return dict(rate=rates[target]/rates[base],date=date,source='https://www.ecb.europa.eu/stats/eurofxref/eurofxref-daily.xml',base=base,target=target)

def fetch_fx(base,target):
    url='https://www.ecb.europa.eu/stats/eurofxref/eurofxref-daily.xml'
    with urllib.request.urlopen(url,timeout=30) as r:return parse_ecb(r.read(),base,target)


def _import_bytes(path):
    if hasattr(path,'read'):
        path.seek(0)
        return path.read()
    return Path(path).read_bytes()


def _load_import_workbook(path,**options):
    """Ignore unreadable built-in print metadata in memory; preserve every data cell.

    Some Excel files contain #N/A print titles that abort openpyxl before it reads
    any sheet. Only these two print-only names are eligible for removal. Business
    names, worksheet XML, formulas and cached values are never filtered here.
    """
    from openpyxl.worksheet.print_settings import PrintTitles,PrintArea
    raw=_import_bytes(path);warnings=[]
    with zipfile.ZipFile(io.BytesIO(raw)) as archive:
        root=ET.fromstring(archive.read('xl/workbook.xml'));ns={'m':'http://schemas.openxmlformats.org/spreadsheetml/2006/main'}
        names=root.find('m:definedNames',ns);sheets=[node.attrib['name'] for node in root.findall('m:sheets/m:sheet',ns)]
        if names is not None:
            for node in list(names):
                name=node.attrib.get('name')
                if name not in ['_xlnm.Print_Titles','_xlnm.Print_Area']:continue
                value=node.text or '';invalid=False
                try:
                    parsed=(PrintTitles if name=='_xlnm.Print_Titles' else PrintArea).from_string(value)
                    if name=='_xlnm.Print_Area' and not parsed.ranges:invalid=True
                except (ValueError,TypeError):invalid=True
                if not invalid:continue
                index=node.attrib.get('localSheetId');sheet=sheets[int(index)] if index is not None and index.isdigit() and int(index)<len(sheets) else 'workbook'
                label='repeated print headings' if name=='_xlnm.Print_Titles' else 'print area'
                message=f'The {label} setting for "{sheet}" could not be read and was ignored for this import. Data cells, formulas and the original file were kept unchanged.'
                warnings.append(dict(code='ignored_print_metadata',name=name,sheet=sheet,original_value=value,message=message));names.remove(node)
        if warnings:
            buffer=io.BytesIO()
            with zipfile.ZipFile(buffer,'w') as cleaned:
                for info in archive.infolist():cleaned.writestr(info,ET.tostring(root,encoding='utf-8',xml_declaration=True) if info.filename=='xl/workbook.xml' else archive.read(info.filename))
            raw=buffer.getvalue()
    return openpyxl.load_workbook(io.BytesIO(raw),**options),warnings


def _normal_header(value):
    return re.sub(r'[^a-z0-9]+',' ',str(value or '').lower()).strip()


def _suggest_mapping(headers):
    result={}
    for field,aliases in IMPORT_ALIASES.items():
        matches=[i for i,label in enumerate(headers) if _normal_header(label) in {_normal_header(a) for a in aliases}]
        if len(matches)==1:result[field]=matches[0]
    return result


def _import_table(path,name,sheet=None,delimiter='auto'):
    raw=_import_bytes(path)
    if name.lower().endswith(('.csv','.tsv','.txt')):
        try:text=raw.decode('utf-8-sig');encoding='UTF-8'
        except UnicodeDecodeError:text=raw.decode('cp1252');encoding='Windows-1252'
        delimiters={'comma':',','semicolon':';','tab':'\t'}
        if delimiter=='auto':
            if name.lower().endswith('.tsv'):separator='\t'
            else:
                try:separator=csv.Sniffer().sniff(text[:10000],delimiters=',;\t').delimiter
                except csv.Error:separator=','
        elif delimiter in delimiters:separator=delimiters[delimiter]
        else:raise ValueError('Choose automatic, comma, semicolon or tab as the separator.')
        rows=list(csv.reader(io.StringIO(text),delimiter=separator))
        return rows,dict(sheets=[],sheet=None,format='Delimited table',encoding=encoding,delimiter={',':'comma',';':'semicolon','\t':'tab'}[separator])
    if not name.lower().endswith('.xlsx'):raise ValueError('Choose an .xlsx, .csv or .tsv file.')
    w,import_warnings=_load_import_workbook(io.BytesIO(raw),read_only=True,data_only=True)
    try:
        selected=sheet or ('Profiles' if 'Profiles' in w.sheetnames else 'Time_series' if 'Time_series' in w.sheetnames else w.active.title)
        if selected not in w.sheetnames:raise ValueError('Choose a sheet present in the uploaded workbook.')
        rows=list(w[selected].values)
        metadata=dict(sheets=w.sheetnames,sheet=selected,format='Excel table',encoding=None,delimiter=None,warnings=[item['message'] for item in import_warnings],import_warnings=import_warnings)
        required=(set(schema()['groups'])-{'Existing assets'})|{'Components','BAU','Years','Scenarios','BoQ rates','Profiles','Methodology'}
        if required.issubset(w.sheetnames):metadata['project_format']='Engreen site workbook'
        elif {'Run','Rules','Economics','Components','BAU','Profiles','Scenarios','GA'}.issubset(w.sheetnames):metadata['project_format']='Engreen Master reference'
        else:
            from reference_master import detect_reference_master
            if detect_reference_master(w):metadata.update(project_format='Microgrid GA Master',profile_sheet='01_Project_Data_Input')
        return rows,metadata
    finally:w.close()


def _import_header(rows,header_row=None):
    if header_row is not None:
        if isinstance(header_row,bool) or int(header_row)!=header_row or not 1<=int(header_row)<=len(rows):raise ValueError('Enter a header row within the uploaded table.')
        return int(header_row)
    candidates=[(len(_suggest_mapping(row)),i+1) for i,row in enumerate(rows[:50])]
    if not candidates:raise ValueError('The uploaded table is empty.')
    score,row=max(candidates,key=lambda item:(item[0],-item[1]))
    return row if score else next((i+1 for i,row in enumerate(rows) if any(v not in (None,'') for v in row)),1)


def _project_import_summary(p):
    return dict(name=p['settings'].get('name'),intervals=len(p.get('profiles',[])),profiles=len({r.get('profile') for r in p.get('profiles',[])}),years=len(p.get('years',[])),scenarios=len([c for c in p.get('scenarios',[]) if truth(c.get('enabled'))]),step=p['settings'].get('step'))


def _read_detected_project(path,name,project_format):
    if project_format=='Microgrid GA Master':
        from reference_master import parse_reference_master
        workbook,warnings=_load_import_workbook(io.BytesIO(_import_bytes(path)),read_only=True,data_only=False)
        try:
            project=parse_reference_master(workbook,name)
            if warnings:project.setdefault('import_warnings',[]).extend(warnings)
            return project
        finally:workbook.close()
    return read_reference_workbook(path,name) if project_format=='Engreen Master reference' else read_workbook(io.BytesIO(_import_bytes(path)))


def inspect_import(path,name,sheet=None,header_row=None,delimiter='auto',as_profile=False):
    rows,meta=_import_table(path,name,sheet,delimiter)
    if meta.get('project_format') and not as_profile:
        p=_read_detected_project(path,name,meta['project_format'])
        return dict(kind='project',**meta,project=p,summary=_project_import_summary(p),compatibility=p.get('reference_import',{}).get('compatibility',[]),mappings=p.get('reference_import',{}).get('provenance',[]))
    header=_import_header(rows,header_row)
    width=max([len(rows[header-1])]+[len(row) for row in rows[header:header+20]])
    headers=[str(rows[header-1][i] or '') if i<len(rows[header-1]) else '' for i in range(width)]
    preview=[list(row)+[None]*(width-len(row)) for row in rows[header:header+8]]
    mapping=_suggest_mapping(headers)
    samples=[v for row in rows[header:header+30] for v in row if isinstance(v,str)]
    # This is displayed as a suggested interpretation, never applied to the project.
    decimal='comma' if any(re.fullmatch(r'\s*[+-]?\d+,\d+\s*',v) for v in samples) else 'dot'
    return dict(kind='profiles',**meta,header_row=header,headers=headers,mapping=mapping,preview=preview,decimal=decimal,date_format='iso',source_rows=max(0,len(rows)-header))


def _import_number(value,decimal,label):
    if value in (None,''):return None
    if isinstance(value,str):
        value=value.strip()
        if not value:return None
        value=value.replace('\u00a0',' ').replace(' ','')
        if decimal=='comma':
            if not re.fullmatch(r'[+-]?(?:(?:\d+|\d{1,3}(?:\.\d{3})+)(?:,\d+)?|,\d+)(?:[eE][+-]?\d+)?',value):raise ValueError(label+': use a decimal comma, or choose decimal point.')
            value=value.replace('.','').replace(',','.')
        elif decimal=='dot':
            if not re.fullmatch(r'[+-]?(?:(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d+)?|\.\d+)(?:[eE][+-]?\d+)?',value):raise ValueError(label+': use a decimal point, or choose decimal comma.')
            value=value.replace(',','')
        else:raise ValueError('Choose decimal point or decimal comma.')
    return numeric(value,label)


def _import_timestamp(value,date_format,label):
    if value in (None,''):return None
    if isinstance(value,datetime):stamp=value
    elif isinstance(value,(int,float)) and date_format=='excel':
        from openpyxl.utils.datetime import from_excel
        stamp=from_excel(value)
        if not isinstance(stamp,datetime):raise ValueError(label+': supply a full Excel date and time, not time only.')
    else:
        raw=str(value).strip()
        if not raw:return None
        try:
            if date_format=='iso':stamp=datetime.fromisoformat(raw)
            elif date_format in ['dmy','mdy']:
                date='%d/%m/%Y' if date_format=='dmy' else '%m/%d/%Y'
                stamp=None
                for suffix in [' %H:%M:%S',' %H:%M','']:
                    try:stamp=datetime.strptime(raw.replace('-','/'),date+suffix);break
                    except ValueError:pass
                if stamp is None:raise ValueError()
            else:raise ValueError()
        except (ValueError,TypeError):raise ValueError(label+': date does not match the selected format. Choose ISO, day/month/year, month/day/year or Excel serial date.')
    if stamp.tzinfo:raise ValueError(label+': use local standard time without a timezone suffix or daylight-saving shifts.')
    return stamp.isoformat(sep=' ')


def _profile_import_summary(profiles):
    grouped={}
    for row in profiles:grouped.setdefault(row['profile'],[]).append(row)
    summaries=[];steps=set();has_missing=False;irregular=False;warnings=[]
    for name,rows in grouped.items():
        stamps=[datetime.fromisoformat(r['timestamp']) if r.get('timestamp') else None for r in rows]
        missing=sum(t is None for t in stamps);has_missing=has_missing or bool(missing)
        diffs=[(b-a).total_seconds()/3600 for a,b in zip(stamps,stamps[1:]) if a is not None and b is not None]
        unique={round(x,10) for x in diffs};steps.update(unique)
        if any(x<=0 for x in diffs):raise ValueError('Profile '+name+': timestamps must increase; duplicate or reversed intervals are present.')
        if len(unique)>1:irregular=True
        summaries.append(dict(name=name,rows=len(rows),first=rows[0].get('timestamp'),last=rows[-1].get('timestamp'),missing_timestamps=missing,step=next(iter(unique)) if len(unique)==1 else None,load_missing=sum(r.get('load_kW') is None and r.get('load_kWh') is None for r in rows)))
    inferred=next(iter(steps)) if len(steps)==1 and not irregular and not has_missing else None
    if irregular or len(steps)>1:warnings.append('Intervals are irregular or profiles use different time steps. Review the timestamps before running; no rows have been filled or resampled.')
    if has_missing:warnings.append('Some timestamps are blank. They remain blank; generate or complete them explicitly before running.')
    if any(x['load_missing'] for x in summaries):warnings.append('Some demand values are blank. They remain blank and must be completed before a run.')
    if inferred is not None and not any(math.isclose(inferred,x) for x in [.25,.5,1]):warnings.append('The detected time step is not supported by this model. Supported steps are 15, 30 and 60 minutes; no resampling has been performed.')
    return dict(rows=len(profiles),profiles=summaries,inferred_step=inferred,warnings=warnings)


def parse_import(path,name,options):
    rows,meta=_import_table(path,name,options.get('sheet'),options.get('delimiter','auto'))
    scope=options.get('scope','all')
    if options.get('intent')=='project':
        if scope=='solar':raise ValueError('Choose a solar series, not a project import.')
        if not meta.get('project_format'):raise ValueError('This file is a profile table, not a supported Engreen project workbook.')
        p=_read_detected_project(path,name,meta['project_format'])
        return dict(kind='project',project=p,summary={**_project_import_summary(p),'warnings':meta.get('warnings',[])},compatibility=p.get('reference_import',{}).get('compatibility',[]))
    header=_import_header(rows,options.get('header_row'));mapping=options.get('mapping',{});used=[];width=max(len(r) for r in rows)
    # Absolute PV power is a temporary import field. The preview converts it to a
    # specific AC factor before applying it, so legacy workbook columns stay fixed.
    scoped={'load':['load_kW','load_kWh','priority_load_kW'],'grid':['grid_available'],'prices':['grid_price','export_price'],
            'solar':['pv_capacity_factor','irradiance_W_m2','pv_power_kW']}
    if scope not in ['all',*scoped]:raise ValueError('Choose a supported profile import section.')
    if scope!='all':mapping={k:v for k,v in mapping.items() if k in ['profile','timestamp',*scoped[scope]]}
    elif 'pv_power_kW' in mapping:mapping={k:v for k,v in mapping.items() if k!='pv_power_kW'}
    for field,index in mapping.items():
        if field not in PROFILE_FIELDS and not (scope=='solar' and field=='pv_power_kW'):raise ValueError('Unknown destination field: '+str(field))
        if index is None or index=='':continue
        if isinstance(index,bool) or not isinstance(index,int) or index<0 or index>=width:raise ValueError('Choose a source column present in the table for '+field+'.')
        used.append(index)
    if len(used)!=len(set(used)):raise ValueError('Each source column can be mapped only once.')
    required=scoped[scope] if scope in ['grid','prices'] else ['load_kW','load_kWh']
    if scope=='solar':
        fields=[k for k in scoped['solar'] if mapping.get(k) not in (None,'')]
        if mapping.get('timestamp') in (None,''):raise ValueError('Map the interval start for the solar series.')
        if len(fields)!=1:raise ValueError('Map exactly one solar column for AC factor, PV power in kW or irradiance.')
        solar_field=fields[0]
    elif not any(mapping.get(k) is not None and mapping.get(k)!='' for k in required):
        raise ValueError('Map grid availability (0 or 1).' if scope=='grid' else 'Map a purchase or export price column.' if scope=='prices' else 'Map either average load in kW or interval load in kWh.')
    default_name=str(options.get('profile_name') or '').strip()
    if scope=='solar' and mapping.get('profile') in (None,'') and not default_name:default_name='Base'
    if mapping.get('profile') in (None,'') and not default_name:raise ValueError('Enter a profile name, or map the profile-name column.')
    result=[];skipped=0
    for ri,source in enumerate(rows[header:],header+1):
        selected={k:source[i] if i<len(source) else None for k,i in mapping.items() if i is not None and i!=''}
        if not any(value not in (None,'') and str(value).strip() for value in selected.values()):skipped+=1;continue
        entry={}
        for field,value in selected.items():
            label=f'Row {ri}, {field}'
            if field=='profile':entry[field]=str(value or '').strip() or default_name
            elif field=='timestamp':entry[field]=_import_timestamp(value,options.get('date_format','iso'),label)
            else:entry[field]=_import_number(value,options.get('decimal','dot'),label)
        if scope=='solar':
            if entry['timestamp'] is None:raise ValueError(f'Row {ri}: solar interval start is missing.')
            if entry[solar_field] is None:raise ValueError(f'Row {ri}: solar value is missing. Enter 0 for no production.')
            if solar_field=='pv_capacity_factor' and entry[solar_field]>1:
                raise ValueError(f'Row {ri}: PV AC factor must be between 0 and 1. For absolute power choose PV power in kW.')
        entry['profile']=entry.get('profile') or default_name
        if not entry['profile']:raise ValueError(f'Row {ri}: profile name is blank. Enter a fallback profile name.')
        result.append(entry)
    if not result and scope=='solar':raise ValueError('No solar data rows found below this header.')
    if not result:raise ValueError('No input rows found below this header. Fill the mapped demand column in the file or paste measured values.')
    summary=_profile_import_summary(result);summary['skipped_empty_rows']=skipped;summary['warnings'].extend(meta.get('warnings',[]))
    if scope in ['grid','prices','solar']:
        summary['warnings']=[w for w in summary['warnings'] if w!='Some demand values are blank. They remain blank and must be completed before a run.']
    price_currencies={}
    for field in ['grid_price','export_price']:
        index=mapping.get(field)
        if index is None or index=='' or not any(r.get(field) is not None for r in result):continue
        label=str(rows[header-1][index] or '') if index<len(rows[header-1]) else ''
        match=re.search(r'(?:^|[^a-z])(EUR|USD|GBP|ZAR|KES|UGX|TZS|GHS|NGN|XOF|XAF|MAD|ETB|EGP|RWF|AUD|CAD|CHF)(?:$|[^a-z])',label,re.I)
        if match:price_currencies[field]=match.group(1).upper()
    return dict(kind='profiles',profiles=result,summary=summary,source=dict(name=name,sheet=meta.get('sheet'),header_row=header,mapping=mapping,decimal=options.get('decimal','dot'),date_format=options.get('date_format','iso'),delimiter=meta.get('delimiter'),price_currencies=price_currencies,import_warnings=meta.get('import_warnings',[])))


def _reference_project(tables,name):
    """Import supported values; retain source cells and disclose different conventions.

    This is a data adapter, not a second numerical engine. Unrepresentable active
    inputs are left for review, never replaced by an apparently equivalent number.
    """
    import system_config
    p=new_project();s=p['settings'];provenance=[];differences=[];parameters={}
    def record(cell,key,value,target=None,note=''):
        provenance.append(dict(cell=cell,key=key,value=value,target=target,status='mapped' if target else 'preserved',note=note))
    def difference(code,message,cells,severity='review'):
        differences.append(dict(code=code,severity=severity,message=message,cells=cells))
    for sheet in ['Run','Rules','GA']:
        for number,row in enumerate(tables[sheet],1):
            if number>=7 and len(row)>5 and row[5]:parameters[str(row[5])]=dict(value=row[1],cell=f'{sheet}!B{number}')
    required=['project_name','study','time_step_h','project_lifetime_years','battery_fixed_c_rate']
    if any(key not in parameters for key in required):raise ValueError('The Engreen Master reference header is incomplete. Check the Run and Rules code-key columns.')
    direct={'project_name':'name','time_step_h':'step','project_lifetime_years':'life','buy_price':'buy_price','sell_price':'sell_price','grid_export_limit_kW':'export_limit','load_shed_penalty_eur_per_kWh':'unserved_cost','grid_emission_factor_kgCO2_per_kWh':'grid_emissions','battery_fixed_c_rate':'c_rate','initial_battery_soc_pct':'initial_soc','rule_blackout_reserve_kWh':'reserve','rule_use_battery_when_grid_available':'use_battery_grid','rule_dispatch_order_grid_available':'dispatch_order','blackout_period':'outage_period','blackout_seed':'outage_seed','ga_population_size':'population','ga_generations':'generations','ga_elite_count':'elite','ga_mutation_rate':'mutation','ga_tournament_size':'tournament','ga_seed':'seed'}
    handled=set()
    for old,new in direct.items():
        if old in parameters:
            item=parameters[old];s[new]=item['value'];handled.add(old);record(item['cell'],old,item['value'],'settings.'+new)
    choices={
        'study':('study',{'Simulate fixed sizes':'Simulate','Optimize PV and BESS':'Optimize','Optimize PV only':'Optimize','Optimize BESS only':'Optimize'}),
        'profile_use':('period_mode',{'Require full year':'Full year','Annualize period':'Annualize sample','Not confirmed':None}),
        'pv_source':('pv_mode',{'From profile':'AC factor','No PV':'No PV'}),
        'grid_source':('grid_mode',{'From profile':'Profile','Random scenarios':'Random'}),
        'price_mode':('prices',{'From profile':'Profile','Constant':'Constant'}),
        'priority_mode':('priority_mode',{'None':'None','All load':'All','From profile':'Profile'}),
        'rule_diesel_mode':('diesel_mode',{'backup_only':'Backup','dispatchable':'Dispatchable'}),
    }
    for old,(new,values) in choices.items():
        if old not in parameters:continue
        item=parameters[old];s[new]=values.get(item['value']);handled.add(old)
        record(item['cell'],old,item['value'],'settings.'+new,'Explicit option mapping; an unconfirmed choice remains blank.')
        if item['value'] not in values:difference(old,'Choose the site option corresponding to '+str(item['value'])+'.',[item['cell']])
    s.update(system='Grid connected',objective='Max NPV',use_bau=True,base_currency='EUR',display_currency='EUR',fx_rate=1,fx_date='',fx_source='Same currency',power_mode='C-rate',startup_hours=1,load_margin=0,distribution_loss=0,inputs_reviewed=False)
    record('Components!E6','currency','EUR','settings.base_currency','Currency is explicit in the reference column headings; no currency conversion.')
    record('Rules!E16','diesel_startup_hours',1,'settings.startup_hours','The reference explicitly states a fixed one-hour startup delay.')
    record('BAU!A6:J11','baseline_comparison',True,'settings.use_bau','The reference includes a fixed BAU comparison.')
    def value(key):return parameters.get(key,{}).get('value')
    diesel_emissions=value('diesel_emission_factor_kgCO2_per_kWh')
    s['diesel_emissions']=0 if diesel_emissions==0 else None
    if 'diesel_emission_factor_kgCO2_per_kWh' in parameters:
        record(parameters['diesel_emission_factor_kgCO2_per_kWh']['cell'],'diesel_emission_factor_kgCO2_per_kWh',diesel_emissions,'settings.diesel_emissions' if diesel_emissions==0 else None,'The reference is kgCO2/kWh; the site is kgCO2/litre. Only zero maps without a fuel-yield assumption.');handled.add('diesel_emission_factor_kgCO2_per_kWh')
    if diesel_emissions not in (0,None):difference('diesel_emissions_units','The reference diesel factor is kgCO2/kWh; the site requires kgCO2/litre. Enter a fuel-based factor explicitly. The source value is retained.',['Run!B25','Economics!F7:F26'])
    charge,discharge=value('battery_charge_eff'),value('battery_discharge_eff')
    if isinstance(charge,(int,float)) and isinstance(discharge,(int,float)) and math.isclose(charge,discharge):
        s['rte']=charge*discharge
        note='Equal charge/discharge efficiencies: round-trip efficiency is their product.'
    else:
        s['rte']=None;note='Separate unequal/missing efficiencies cannot be represented by one symmetric efficiency.'
        difference('battery_efficiencies','The reference uses separate charge and discharge efficiencies. Choose the symmetric round-trip efficiency for the site; the original values are preserved.',['Rules!B8','Rules!B9'])
    for key in ['battery_charge_eff','battery_discharge_eff']:
        if key in parameters:record(parameters[key]['cell'],key,value(key),'settings.rte' if s['rte'] is not None else None,note);handled.add(key)
    normal,outage=value('rule_min_soc_grid_available_pct'),value('rule_min_soc_blackout_pct')
    if isinstance(normal,(int,float)) and isinstance(outage,(int,float)) and math.isclose(normal,outage):s['dod']=1-normal/100
    else:
        s['dod']=None
        difference('battery_floors','The reference has different/missing technical minimum SOC values for grid and blackout operation. The site has one technical floor; choose it explicitly.',['Rules!B11','Rules!B12'])
    for key in ['rule_min_soc_grid_available_pct','rule_min_soc_blackout_pct']:
        if key in parameters:record(parameters[key]['cell'],key,value(key),'settings.dod' if s['dod'] is not None else None,'A common minimum SOC maps to DoD = 1 − SOC/100.');handled.add(key)
    served=value('min_served_load_pct');s['max_unserved_pct']=100-served if isinstance(served,(int,float)) else None
    if 'min_served_load_pct' in parameters:record(parameters['min_served_load_pct']['cell'],'min_served_load_pct',served,'settings.max_unserved_pct' if s['max_unserved_pct'] is not None else None,'Maximum unserved percentage = 100 − minimum served percentage.');handled.add('min_served_load_pct')
    priority=value('max_priority_unserved_pct');s['priority_unserved_pct']=priority if isinstance(priority,(int,float)) else None
    if 'max_priority_unserved_pct' in parameters:record(parameters['max_priority_unserved_pct']['cell'],'max_priority_unserved_pct',priority,'settings.priority_unserved_pct' if s['priority_unserved_pct'] is not None else None);handled.add('max_priority_unserved_pct')
    if value('max_unserved_energy_kWh') not in (None,0,'DISABLED'):
        difference('absolute_unserved_target','An absolute unserved-energy target in kWh/period has no direct site field. The site uses a percentage continuity target. Review that target; the kWh value is retained in the source record.',['Rules!B19'])
    if served=='DISABLED':difference('disabled_service_target','The reference disables its percentage continuity target. The site requires an explicit maximum unserved percentage; enter the intended threshold.',['Rules!B20'])
    if priority=='DISABLED' and s['priority_mode']!='None':difference('disabled_priority_target','The reference disables its priority-load continuity target. The site requires an explicit threshold when priority load is included.',['Rules!B21'])
    if value('include_load_shed_penalty_in_npv') is False:
        s['unserved_cost']=None
        difference('unserved_financial_policy','The reference excludes unserved-energy cost from NPV but retains its search penalty. The site applies its entered unserved-energy cost to cash flows; choose that cost explicitly.',['Run!B22','Run!B23'])
    if value('scenario_method')=='Test one design':difference('scenario_method','The reference sizes one design and reuses it. Site optimization sizes enabled scenarios independently; use fixed selected sizes to test the same design.',['Run!B9'])
    optimize=value('study');costs={};configuration={'version':1,'components':{},'bau_components':{},**{f['key']:False for f in system_config.RULES['features']}}
    for sheet,scope in [('Components','components'),('BAU','bau_components')]:
        costs[scope]={}
        for number,key in enumerate(KEYS,7):
            raw=list(tables[sheet][number-1]);raw += [None]*(10-len(raw))
            entry=p[scope][key];entry.update(fixed=raw[1],min=0,max=raw[2],optimize=scope=='components' and ((key=='pv' and optimize in ['Optimize PV and BESS','Optimize PV only']) or (key=='battery' and optimize in ['Optimize PV and BESS','Optimize BESS only'])),om=raw[5],grant=0,replacement_year=0 if str(raw[6]).upper()=='NONE' else raw[6],replacement_pct=raw[7],residual=raw[8])
            if key=='power':
                for field,col in [('fixed','B'),('max','C')]:
                    raw_value=entry[field]
                    if isinstance(raw_value,str) and raw_value.replace(' ','').upper()==f'={col}8*RULES!B7':
                        battery=p[scope]['battery'][field]
                        entry[field]=battery*s['c_rate'] if isinstance(battery,(int,float)) and isinstance(s['c_rate'],(int,float)) else None
                    elif isinstance(raw_value,str) and raw_value.startswith('='):
                        entry[field]=None;difference('power_formula_'+scope+'_'+field,'A custom battery-power formula must be reviewed. The site uses its explicit C-rate or independently entered power.',[f'{sheet}!{col}{number}'])
            costs[scope][key]=raw[4]
            for field,col,original in [('fixed','B',raw[1]),('max','C',raw[2]),('om','F',raw[5]),('replacement_year','G',raw[6]),('replacement_pct','H',raw[7]),('residual','I',raw[8])]:record(f'{sheet}!{col}{number}',key+'.'+field,original,scope+'.'+key+'.'+field,'NONE means no replacement; a standard C-rate formula is resolved explicitly.' if field in ['fixed','max','replacement_year'] else '')
            record(f'{sheet}!E{number}',key+'.unit_capex',raw[4],None,'Preserved as reference pricing. Review the corresponding site equipment prices before calculating.')
            if key in ['pv','battery','diesel']:configuration[scope][key]=bool(entry['optimize'] or any(isinstance(entry[f],(int,float)) and entry[f]>0 or isinstance(entry[f],str) and entry[f].startswith('=') for f in ['fixed','max']))
    configuration['grid_export']=s['export_limit']!=0
    configuration['emissions']=any(isinstance(v,(int,float)) and v>0 for v in [s['grid_emissions'],diesel_emissions])
    p['configuration']=configuration
    if configuration['components']['diesel'] or configuration['bau_components']['diesel']:
        s['diesel_pf']=None
        difference('diesel_equipment_pricing','The source sizes diesel in kW and gives a direct component price. Site generator prices use kVA: enter the generator power factor and the equipment price explicitly.',['Components!B10:E10','BAU!B10:E10'])
    p['boq_rates']={k:0 if k in ['75','76'] else None for k in p['boq_rates']}
    difference('capital_costs','Component unit CAPEX is retained in the source record. The site uses equipment and project cost items; enter or review those prices. No reference price has been silently substituted.',['Components!E7:E11','BAU!E7:E11'])
    baseline=[p['bau_components'][k]['fixed'] for k in KEYS];baseline_costs=[costs['bau_components'][k] for k in KEYS]
    p['bau_initial_capex']=sum(a*b for a,b in zip(baseline,baseline_costs)) if all(isinstance(x,(int,float)) for x in baseline+baseline_costs) else None
    p['years']=[]
    annual_keys=['year','discount','export_factor','grid_factor','diesel_price','diesel_yield','unserved_factor','om_factor','replacement_factor']
    for number,row in enumerate(tables['Economics'],1):
        if number<7 or not row or row[0] is None:continue
        annual=dict(zip(YEAR_KEYS,[row[0],'Base',0,0,0,0,0,0,None,1,1,None,None,0,0,0,0,0,0,0,1,1,1]))
        for col,key in enumerate(annual_keys):
            annual[key]=row[col] if col<len(row) else None
            record(f'Economics!{chr(65+col)}{number}',key,annual[key],f'years.{len(p["years"])}.{key}')
        p['years'].append(annual)
    p['scenarios']=[]
    for number,row in enumerate(tables['Scenarios'],1):
        if number<7 or not row or row[0] is None:continue
        vals=list(row)+[None]*7;case=dict(zip(CASE_FIELDS,vals[:7]));case['budget_mode']={'separate':'Separate','shared':'Shared','none':'None'}.get(str(vals[2]).lower());case['changes']=[];p['scenarios'].append(case)
        for col,key in enumerate(CASE_FIELDS):record(f'Scenarios!{chr(65+col)}{number}',key,vals[col],f'scenarios.{len(p["scenarios"])-1}.{key}')
    fields=['timestamp','load_kW','load_kWh','pv_capacity_factor','grid_available','grid_price','export_price','priority_load_kW'];p['profiles']=[]
    for number,row in enumerate(tables['Profiles'],1):
        if number<7:continue
        values=list(row[:8])+[None]*8
        if not any(v not in (None,'') for v in values[:8]):continue
        entry=dict(profile='Base')
        for field,val in zip(fields,values[:8]):entry[field]=_import_timestamp(val,'iso',f'Profiles!A{number}') if field=='timestamp' else _import_number(val,'dot',f'Profiles row {number}, {field}')
        p['profiles'].append(entry)
    if value('calendar')=='Generate':
        start=value('start_date')
        if start not in (None,'') and isinstance(s['step'],(int,float)) and s['step'] in [.25,.5,1]:
            first=datetime.fromisoformat(_import_timestamp(start,'iso','Run!B14'))
            for i,row in enumerate(p['profiles']):row['timestamp']=(first+timedelta(hours=i*s['step'])).isoformat(sep=' ')
            difference('generated_calendar','Timestamps are generated from the explicit Generate choice, start date and time step in the workbook. Demand values are unchanged.',['Run!B10','Run!B13','Run!B14'],'info')
        else:difference('missing_calendar','The reference requests generated timestamps but the start date or time step is incomplete. Complete these inputs on the site.',['Run!B10','Run!B13','Run!B14'])
    for key,item in parameters.items():
        if key not in handled:record(item['cell'],key,item['value'],None,'Preserved original assumption; see compatibility notes for different site conventions.')
    for item in provenance:
        if not item['target']:continue
        parts=item['target'].split('.');parent=p
        for key in parts[:-1]:parent=parent[int(key)] if isinstance(parent,list) else parent[key]
        key=int(parts[-1]) if isinstance(parent,list) else parts[-1]
        if isinstance(parent[key],str) and parent[key].startswith('='):
            parent[key]=None;item['status']='review';item['note']='Source formula retained; enter an explicit value for this site input.'
            difference('source_formula_'+item['cell'],'An input formula is retained as provenance, but is not evaluated by the import adapter. Enter its intended value for '+item['target']+'.',[item['cell']])
        item['mapped_value']=parent[key]
    difference('annual_dispatch','The reference annualizes a single operating period. The site runs the selected profile for each economic year and carries battery energy between years. Inputs can be reused, but numerical equivalence of the two conventions is not implied.',['Run!B11','Methodology!B10'],'info')
    difference('optimization_conventions','The reference and site have different search and budget conventions. Fixed-size studies import their capacities; review optimization bounds, budgets and objective before a new search.',['Run!B8','Run!B9','Scenarios!C6:G12'],'info')
    if not p['profiles']:difference('empty_profile','This workbook contains no supplied demand rows. The empty template is preserved; add a measured or explicitly prepared profile before running.',['Profiles!A7:H7'],'info')
    p['reference_import']=dict(format='Engreen Master reference',version=1,name=name,parameters={k:x['value'] for k,x in parameters.items()},component_unit_costs=costs,provenance=provenance,compatibility=differences,acknowledged=False)
    p['sources']=[dict(kind='Workbook import',name=name,format='Engreen Master reference',mapped_values=sum(x['status']=='mapped' for x in provenance),retained_values=sum(x['status']=='preserved' for x in provenance),values_to_review=sum(x['status']=='review' for x in provenance),compatibility_codes=[x['code'] for x in differences],details='Original cells and compatibility notes are retained in reference_import; Excel exports store these in Import metadata.')]
    p['accepted_defaults']=[]
    return p


def read_reference_workbook(path,name='Engreen_Master.xlsx'):
    raw=_import_bytes(path);w,import_warnings=_load_import_workbook(io.BytesIO(raw),read_only=True,data_only=False)
    try:
        required=['Run','Rules','GA','Components','BAU','Economics','Scenarios','Profiles']
        if not set(required).issubset(w.sheetnames):raise ValueError('The workbook is missing an Engreen Master reference sheet.')
        tables={sheet:list(w[sheet].values) for sheet in required}
        p=_reference_project(tables,name);digest=hashlib.sha256(raw).hexdigest()
        p['reference_import']['source_sha256']=digest;p['sources'][0]['source_sha256']=digest
        if import_warnings:p['reference_import']['import_warnings']=import_warnings;p['sources'][0]['import_warnings']=import_warnings
        return p
    finally:w.close()


def grand_total_preview(path):
    """Return only supplied annual series. Missing intermediate years stay unassigned."""
    from contextlib import ExitStack
    from openpyxl.utils.datetime import from_excel

    def empty(v):
        return v is None or v==''

    def timestamp(v,number):
        if type(v) in (int,float):
            try:v=from_excel(v,epoch=book.epoch)
            except (ValueError,OverflowError):v=None
        elif isinstance(v,str) and re.fullmatch(r'\d{4}-\d\d-\d\d[ T]\d\d:\d\d(?::\d\d)?',v.strip()):
            try:v=datetime.fromisoformat(v.strip())
            except ValueError:v=None
        if not isinstance(v,datetime) or v.tzinfo is not None:
            raise ValueError(f'Row {number}: enter a local Excel date and time or YYYY-MM-DD HH:MM in Timestamp.')
        return v

    with ExitStack() as stack:
        def workbook(data_only):
            try:w,_=_load_import_workbook(path,read_only=True,data_only=data_only,keep_links=False)
            except (zipfile.BadZipFile,KeyError,ET.ParseError) as e:
                raise ValueError('Choose an Excel workbook (.xlsx) containing annual Grand Total columns.') from e
            stack.callback(w.close)
            return w

        # Read actual cells, including formulas, so uncached Excel formulas cannot
        # silently turn a user-supplied intermediate year into an empty column.
        book=workbook(False)
        preferred=[s for s in book.worksheets if s.title.strip().casefold()=='grand total']
        if not preferred and 'Load profile RECAP' in book.sheetnames:
            raise ValueError('Load profile RECAP contains typical days. Supply complete annual profiles in a Grand Total sheet with Year 1 and Year 5 columns. Years 2–4 are optional.')
        for sheet in preferred or book.worksheets:
            sheet.reset_dimensions()
            rows=enumerate(sheet.iter_rows(values_only=True),1)
            header=next(((i,r) for i,r in rows if any(not empty(v) for v in r)),None)
            if header:break
        else:
            raise ValueError('The sheet is empty. Add annual demand columns headed Year 1 and Year 5.')

        header_row,labels=header
        years={}
        time_col=None
        for col,label in enumerate(labels):
            if empty(label):continue
            label=str(label).strip().lower()
            if label=='timestamp':
                if time_col is not None or years:raise ValueError('Use one optional Timestamp column before the year columns.')
                time_col=col
                continue
            match=re.fullmatch(r'(?:year|anno|y)\s*([1-5])',label)
            if not match:
                raise ValueError('Use one column per annual profile, headed Year 1 to Year 5. An optional Timestamp column may come first.')
            year=int(match[1])
            if year in years:raise ValueError(f'Year {year} appears twice. Keep one column per year.')
            years[year]=col
        if 1 not in years or 5 not in years:
            raise ValueError('Supply Year 1 and Year 5. Leave Years 2–4 blank or omit them if unavailable.')

        known=set(years.values())|{time_col}
        values=[None]*5
        count=0
        start=interval=cache=None
        cache_row=0
        for number,row in rows:
            if all(empty(v) for v in row):continue
            if number!=header_row+count+1:
                raise ValueError(f'Row {header_row+count+1} is empty. Supply every interval without gaps.')
            if count>=8784*4:
                raise ValueError('Provide a single calendar year per column at 15, 30 or 60 minute intervals.')
            if any(i not in known and not empty(v) for i,v in enumerate(row)):
                raise ValueError(f'Row {number} contains values in a column without a year heading.')
            if any(isinstance(v,str) and v.startswith('=') for v in row):
                if cache is None:
                    cached_sheet=workbook(True)[sheet.title]
                    cached_sheet.reset_dimensions()
                    cache=cached_sheet.iter_rows(values_only=True)
                while cache_row<number:
                    data=next(cache,())
                    cache_row+=1
                if any(isinstance(v,str) and v.startswith('=') and (i>=len(data) or empty(data[i])) for i,v in enumerate(row)):
                    raise ValueError(f'Row {number} contains a formula without a saved value. Recalculate and save the workbook in Excel or paste values.')
                row=data
            if time_col is not None:
                stamp=timestamp(row[time_col] if time_col<len(row) else None,number)
                if count==0:
                    start=stamp
                    if not 1900<=start.year<=9900 or start!=datetime(start.year,1,1):
                        raise ValueError('A full calendar must start on 1 January at 00:00 in local standard time.')
                elif count==1:
                    interval=stamp-start
                    if interval not in (timedelta(minutes=15),timedelta(minutes=30),timedelta(hours=1)):
                        raise ValueError('Use 15, 30 or 60 minute intervals with no duplicate timestamps.')
                elif stamp!=start+interval*count:
                    raise ValueError(f'Row {number}: expected {(start+interval*count):%Y-%m-%d %H:%M}. Check for duplicate timestamps, gaps or a time change.')
            for year,col in years.items():
                value=row[col] if col<len(row) else None
                series=values[year-1]
                if empty(value):
                    if series is None and year not in (1,5):continue
                    raise ValueError(f'Year {year}, row {number} is blank. Complete the series or omit the entire optional year.')
                if type(value) not in (int,float) or not math.isfinite(value) or value<0:
                    raise ValueError(f'Year {year}, row {number}: enter a non-negative numeric value in Excel.')
                if series is None:
                    if count:raise ValueError(f'Year {year} is missing the first interval. Fill the entire column or leave it blank.')
                    series=values[year-1]=[]
                series.append(value)
            count+=1

        if count in (24,48,96):
            raise ValueError('A typical day cannot be used here. Supply a complete annual profile for each provided year.')
        lengths={d*24*f:(d,1/f) for d in (365,366) for f in (1,2,4)}
        if count not in lengths:
            raise ValueError(f'Found {count:,} rows. Provide a complete year of 8,760 or 8,784 hours at 15, 30 or 60 minute intervals.')
        days,step=lengths[count]
        if start and (interval!=timedelta(hours=step) or start+interval*count!=datetime(start.year+1,1,1)):
            raise ValueError(f'Check the end of the {start.year} calendar and whether it includes 29 February.')
        return dict(values=values,year=start.year if start else None,step=step,days=days)
