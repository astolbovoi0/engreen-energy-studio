"""Connected users and sales. The load profile is already the whole community."""
import math
import system_config

LEGACY=[('Households','households','hh'),('Businesses','businesses','business'),('Anchor loads','anchors','anchor')]

def active(p):
    return bool(p.get('demand_plan') and system_config.enabled(p,'demand_categories'))

def value(row,key,i):
    values=row.get(key) or [0]
    return values[min(i,len(values)-1)]

def amount(v,label,count=False):
    if isinstance(v,bool) or not isinstance(v,(float,int)) or not math.isfinite(v) or v<0 or count and int(v)!=v:
        raise ValueError(f'{label} needs a non-negative '+('whole number.' if count else 'number.'))
    return v

def demand_factor(settings,year):
    """Compound on the fifth-year profile without changing user counts or prices."""
    if year<=5 or not settings.get('growth_enabled'):return 1.
    return (1+settings.get('post_growth_pct',0.)/100)**(year-5)


def prepare(p):
    years=p['years'];s=p['settings']
    if 'operation_year' in s and (not 1900<=amount(s['operation_year'],'Start year',True)<=9900):
        raise ValueError('Choose the first operating year between 1900 and 9900.')
    for i,y in enumerate(years,1):
        amount(y.get('revenue_multiplier',1),f'Year {i} retail tariff multiplier')
    if not active(p):return
    plan=p['demand_plan'];rows=plan.get('categories');n=min(5,len(years)) if s.get('growth_enabled') else len(years)
    if plan.get('basis') not in ('Users','kWh','Percent') or not rows:raise ValueError('Add at least one demand category and choose a valid input type.')
    counts=plan['basis']=='Users'
    if counts and s['revenue_mode']=='Retail and export':
        raise ValueError('Retail sales require annual kWh or percentage shares for each category. Connections alone cannot determine consumption.')
    names=set()
    for row in rows:
        name=str(row.get('name') or '').strip()
        if not name or name.startswith('=') or name.casefold() in names:raise ValueError('Use unique, non-empty category names.')
        names.add(name.casefold())
        amount(row.get('opening_users',0),name+' existing connections',True)
        for key in ['users','energy','tariff','fee']:
            if counts and key!='users':continue
            if key in ('tariff','fee') and s['revenue_mode']!='Retail and export':continue
            series=row.get(key)
            if not isinstance(series,list) or not 1<=len(series)<=(n if key in ('energy','users') else len(years)):
                raise ValueError(f'Check annual values for {name} · {key}.')
            for j,v in enumerate(series,1):amount(v,f'{name} · {key} · year {j}',key=='users')
    for i,y in enumerate(years):
        if not counts:
            total=sum(value(row,'energy',i) for row in rows)
            if total<=0 or (plan['basis']=='Percent' and abs(total-100)>1e-6):raise ValueError(f'Year {i+1}: enter positive annual kWh or shares totalling 100%.')
            for row in rows:
                if value(row,'energy',i)>0 and not value(row,'users',i):raise ValueError(f'Year {i+1}: {row["name"]} has consumption but no users.')
        # Clear only the old three-group inputs in resolved scenarios.
        for _,count,key in LEGACY:
            y[count]=y[key+'_share']=y[key+'_tariff']=y[key+'_fee']=0

def sales(p,y,served):
    if not system_config.enabled(p,'demand_categories'):return []
    i=int(y['year'])-1;retail=p['settings']['revenue_mode']=='Retail and export'
    mult=y.get('revenue_multiplier',1);out=[]
    def add(name,users,prior,share,price,fee):
        new=max(0,users-prior);sold=None if share is None else served*share/100
        price=price or 0;fee=fee or 0;effective=price*mult if retail else 0
        out.append(dict(name=name,users=users,opening_users=prior,new_users=new,share=share,served=sold,
                        tariff=price,effective_tariff=effective,fee=fee,retail=sold*effective if retail else 0,connection_fees=new*fee if retail else 0))
    if active(p):
        rows=p['demand_plan']['categories'];counts=p['demand_plan']['basis']=='Users'
        if not counts:total=sum(value(row,'energy',i) for row in rows)
        for row in rows:
            prior=value(row,'users',i-1) if i else row.get('opening_users',0)
            if counts:
                add(row['name'],value(row,'users',i),prior,None,0,0)
            else:
                add(row['name'],value(row,'users',i),prior,value(row,'energy',i)/total*100,value(row,'tariff',i),value(row,'fee',i))
    else:
        for name,count,key in LEGACY:
            add(name,y[count],p['years'][i-1][count] if i else 0,y[key+'_share'],y[key+'_tariff'],y[key+'_fee'])
    return out

def preview(path):
    from project_io import _load_import_workbook
    wb,_=_load_import_workbook(path,data_only=True,read_only=True,keep_links=False)
    try:
        if 'Output for BusPlan' not in wb.sheetnames:raise ValueError('Expected the Output for BusPlan sheet. For another layout, paste the categories and years instead.')
        data=[None]+list(wb['Output for BusPlan'].iter_rows(min_row=1,max_row=98,max_col=21,values_only=True))
        calendar=list(data[41][7:12])
        if list(data[42][7:12])!=list(range(1,6)) or not all(isinstance(v,(int,float)) and 1900<=v<=9900 and int(v)==v and v==calendar[0]+i for i,v in enumerate(calendar)):
            raise ValueError('Check the five annual headings in H41:L42. Recalculate and save in Excel first.')
        cats=[];warnings=[]
        for r in range(44,70):
            name=str(data[r][2] or '').strip()
            if name!=str(data[r+28][2] or '').strip() or name.startswith('='):raise ValueError(f'Check the matching categories at C{r} and C{r+28}.')
            if not name and not any(v is not None for v in data[r][7:12]+data[r+28][7:12]):continue
            users=[amount(v,f'{name} · users Y{i}',True) for i,v in enumerate(data[r+28][7:12],1)]
            raw=list(data[r][7:12])
            if raw[0]==raw[-1]==0 and not any(users):raw=[0 if v in (None,'') else v for v in raw]
            kwh=[amount(v,f'{name} · kWh Y{i}') for i,v in enumerate(raw,1)]
            if not any(users+kwh):continue
            if not name or any(c['name'].casefold()==name.casefold() for c in cats):raise ValueError('Check category names in column C.')
            for i,(u,e) in enumerate(zip(users,kwh),1):
                if bool(u)!=bool(e):warnings.append(f'Year {i} · {name}: {u:g} connected, {e:,.2f} kWh. Check both values.')
            cats.append(dict(name=name,opening_users=0,users=users,energy=kwh,tariff=[None],fee=[0]))
        def total(key,row):
            values=[sum(c[key][i] for c in cats) for i in range(5)]
            if not all(math.isclose(a,amount(b,'Row '+str(row)),abs_tol=0.01) for a,b in zip(values,data[row][7:12])):
                raise ValueError(f'The category totals differ from row {row}. Check the workbook before importing.')
            return values
        counts=total('users',98);energy=total('energy',70);sizing=data[33][20]
        if isinstance(sizing,(float,int)) and abs(sizing-counts[-1])>.0001:
            warnings.insert(0,f'Year 5: {counts[-1]:g} connections in L98, but {sizing:g} in sizing (U33). Reconcile the two forecasts before sizing.')
        if all(math.isclose(c['energy'][i],c['energy'][0]+i*(c['energy'][4]-c['energy'][0])/4,abs_tol=.001) for c in cats for i in range(1,4)):
            warnings.append('Years 2–4 match a straight line between years 1 and 5. These annual totals do not specify hourly demand.')
        return dict(calendar=calendar,counts=counts,energy=energy,plan=dict(basis='kWh',categories=cats),warnings=warnings)
    finally:wb.close()

OPTIONS=('pv_degradation_pct','operation_year','growth_enabled','service_enabled','service_period','service_unit','service_min','service_scope','compare_dispatch','bau_dispatch_order','bau_outage_dispatch_order','post_growth_pct',
         'estimate_energy','dispatch_change_year','later_dispatch_order','later_outage_dispatch_order','diesel_min_start_pct',
         'service_aggregation','pv_loss_allocation','pv_inverter_kw')
GROWTH_ROW=2+OPTIONS.index('post_growth_pct')
DIESEL_START_ROW=2+OPTIONS.index('diesel_min_start_pct')

def write_study(w,p,header):
    from openpyxl.styles import PatternFill
    from openpyxl.utils import get_column_letter
    from openpyxl.worksheet.datavalidation import DataValidation
    years=w['Years'];years['X6']='Retail tariff multiplier';years.column_dimensions['X'].width=26
    for i,y in enumerate(p['years'],7):years.cell(i,24,y.get('revenue_multiplier',1))
    years['Y6']='PV output factor';years.column_dimensions['Y'].width=22
    for i in range(7,7+len(p['years'])):years.cell(i,25,1 if i==7 else f"=Y{i-1}*(1-'Operating life'!$B$2/100)")
    years['Z6']='Demand factor';years.column_dimensions['Z'].width=22
    for i in range(7,7+len(p['years'])):
        factor=1 if i<=11 or not p['settings'].get('growth_enabled') else f"=Z{i-1}*(1+'Operating life'!$B${GROWTH_ROW}/100)"
        years.cell(i,26,factor).number_format='0.0000'
    if p['settings'].get('estimate_energy') and len(p['years'])>6:
        last=6+len(p['years'])
        years[f'Y{last}']=f"=Y11*(1-'Operating life'!$B$2/100)^{last-11}"
        if p['settings'].get('growth_enabled'):
            years[f'Z{last}']=f"=Z11*(1+'Operating life'!$B${GROWTH_ROW}/100)^{last-11}"
        for i in range(12,last):
            for col in ('Y','Z'):
                years[f'{col}{i}']=f'={col}$11+({col}${last}-{col}$11)*{i-11}/{last-11}'
    ws=w.create_sheet('Operating life')
    header(ws,1,['Study setting','Value','Notes'])
    for j,k in enumerate(OPTIONS,2):
        ws.cell(j,1,k);ws.cell(j,2,p['settings'].get(k,0 if j==2 else None))
    for key,default,alternative,note in [
        ('service_aggregation','Each period','Average','Average pools hours. Blank checks each period. Rerun after changes.'),
        ('pv_loss_allocation','End points','Year 5 shares','Blank uses end point interpolation. Rerun after changes.')]:
        row=2+OPTIONS.index(key)
        value_cell=ws.cell(row,2)
        value_cell.fill=PatternFill('solid',fgColor='DCEAF7')
        ws.cell(row,3,note)
        choice=DataValidation(type='list',formula1=f'"{default},{alternative}"',allow_blank=True)
        choice.showErrorMessage=True
        choice.error=f'Choose {default} or {alternative}.'
        ws.add_data_validation(choice)
        choice.add(value_cell)
    ws['C2']='Annual PV loss in %. Year 1 starts at 100%.'
    ws['C3']='Year 1 for reporting only.'
    ws['C4']='Use year 5 as the demand profile for later years. Rerun after changing this mode.'
    ws.cell(GROWTH_ROW,3,'Annual demand growth (%) from year 6. Blank means 0%. Connections and tariffs stay independent.')
    ws.cell(DIESEL_START_ROW,3,'Minimum start load (% of diesel kW). Blank or 0 disables. Running units may continue below this threshold.')
    minimum=ws.cell(DIESEL_START_ROW,2)
    minimum.fill=PatternFill('solid',fgColor='DCEAF7')
    check=DataValidation(type='decimal',operator='between',formula1=0,formula2=100,allow_blank=True)
    check.showErrorMessage=True
    check.error='Enter a percentage from 0 to 100.'
    ws.add_data_validation(check)
    check.add(minimum)
    ws.cell(2+OPTIONS.index('pv_inverter_kw'),3,'Fixed inverter kW AC for new PV only. Leave blank for no additional limit.')
    ws.cell(2+OPTIONS.index('estimate_energy'),3,'TRUE simulates years 1–5 and the final year. Other years are estimated.')
    ws.cell(2+OPTIONS.index('dispatch_change_year'),3,'First year using the later project priorities. Leave blank to keep the initial order throughout.')
    ws.cell(2+OPTIONS.index('later_dispatch_order'),3,'Example: battery,grid,diesel. BAU priorities are independent.')
    ws.cell(2+OPTIONS.index('later_outage_dispatch_order'),3,'Battery, then Diesel or Diesel, then Battery. Rerun after changes.')
    ws['C5']='Recalculate in Engreen after changing a service constraint.'
    ws.column_dimensions['A'].width=32;ws.column_dimensions['B'].width=30;ws.column_dimensions['C'].width=70
    if not active(p):return None
    plan=p['demand_plan'];cats=plan['categories'];refs=[]
    counts=plan['basis']=='Users'
    t=w.create_sheet('Demand');t.freeze_panes='C5';t['A1']='Demand allocation';t['B1']=plan['basis']
    t['A2']='Annual energy allocates delivered kWh. Edit the load profiles to change dispatch.'
    header(t,4,['Year','Category','Connected','Energy input','Share (%)','Base tariff','Fee per new user','Opening users','New users','Weighted price','Fees'])
    for i in range(1,12):t.column_dimensions[get_column_letter(i)].width=36 if i==2 else 19
    if counts:
        t['A2']='Active connections only. Demand comes from the total load profile. Energy by category is unknown.'
        if plan.get('saved_basis') in ('kWh','Percent'):t['D1']=plan['saved_basis']
        for letter in 'DEFGJK':t.column_dimensions[letter].hidden=True
    for i,y in enumerate(p['years']):
        start=5+i*(len(cats)+1);end=start+len(cats);links=[]
        for j,cat in enumerate(cats):
            r=start+j;prev=r-len(cats)-1
            t.cell(r,1,i+1);t.cell(r,2,cat['name'])
            for k,c in [('users',3),('energy',4),('tariff',6),('fee',7)]:
                if counts and k!='users':
                    # Keep inactive numeric inputs for a future switch back to allocation.
                    if not isinstance(cat.get(k),list) or not cat[k]:continue
                    if i<len(cat[k]) and cat[k][i] is not None and not isinstance(cat[k][i],(float,int)):continue
                if i==0 and not cat.get(k):t.cell(r,c,0)
                elif i<len(cat.get(k,[])):
                    t.cell(r,c,value(cat,k,i)).fill=PatternFill('solid',fgColor='DCEAF7')
                else:t.cell(r,c,f'={get_column_letter(c)}{prev}')
            if not counts:
                t.cell(r,5,f'=D{r}/D{end}*100' if plan['basis']=='kWh' else f'=D{r}')
                t.cell(r,10,f'=E{r}*F{r}/100');t.cell(r,11,f'=I{r}*G{r}')
            t.cell(r,8,f'=C{prev}' if i else cat.get('opening_users',0))
            t.cell(r,9,f'=MAX(0,C{r}-H{r})')
            links.append({k:f'Demand!{col}{r}' for k,col in [('users','C'),('share','E'),('tariff','F'),('fee','G'),('opening_users','H')]})
        t.cell(end,2,'Total')
        for c in ([3,9] if counts else [3,4,5,9,10,11]):
            letter=get_column_letter(c);t.cell(end,c,f'=SUM({letter}{start}:{letter}{end-1})')
        refs.append(dict(categories=links,revenue_multiplier=f'Years!X{i+7}',row=end))
    for row in t.iter_rows(min_row=5,min_col=3):
        for cell in row:
            cell.number_format='#,##0' if cell.column in (3,8,9) else '#,##0.0000'
    return refs

def read_study(w,p):
    if w['Years']['X6'].value=='Retail tariff multiplier':
        for i,y in enumerate(p['years'],7):
            v=w['Years'].cell(i,24).value
            if v!=1:y['revenue_multiplier']=v
    if 'Operating life' in w:
        for key,v in w['Operating life'].iter_rows(min_row=2,max_col=2,values_only=True):
            if key in OPTIONS and v is not None:p['settings'][key]=v
    if 'Demand' not in w or w['Demand']['A1'].value!='Demand allocation':return
    t=w['Demand'];cats={};plan=dict(basis=t['B1'].value,categories=[])
    if plan['basis']=='Users' and t['D1'].value in ('kWh','Percent'):plan['saved_basis']=t['D1'].value
    for cells in t.iter_rows(min_row=5,max_col=8):
        row=[cell.value for cell in cells]
        year,name=row[:2]
        if not year:continue
        if year==1:
            cats[name]=dict(name=name,opening_users=row[7],users=[],energy=[],tariff=[],fee=[])
            plan['categories'].append(cats[name])
        if name not in cats:raise ValueError('Check the category names in the Demand sheet.')
        for key,c in [('users',2),('energy',3),('tariff',5),('fee',6)]:
            v=row[c];values=cats[name][key]
            if plan['basis']=='Users' and key!='users' and v is None and not cells[c].fill.patternType:continue
            if isinstance(v,str) and v.startswith('='):continue
            while len(values)<year-1:values.append(values[-1] if values else None)
            values.append(v)
    if plan['basis']=='Users':
        for cat in plan['categories']:
            for key in ('energy','tariff','fee'):
                if not cat[key]:del cat[key]
    p['demand_plan']=plan
