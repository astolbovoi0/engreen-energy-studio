"""Auditable cash flows for a saved scenario, shared by both Excel downloads.

The compact workbook uses annual dispatch totals. The complete project workbook
instead follows its native energy and Business Plan formulas. In either case
the statement only uses arithmetic, cell references, SUM, IF and MAX.
"""
import re
from functools import lru_cache

from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.utils import get_column_letter as col

import existing_assets
import system_config

MONEY = '#,##0.00;[Red]-#,##0.00;0.00'
PRICE = '#,##0.0000;[Red]-#,##0.0000;0.0000'
RATE = '0.00%;[Red]-0.00%;0.00%'
COUNT = '#,##0;[Red]-#,##0;0'
FACTOR = '0.0000'
NAVY = '20497D'
BAND = PatternFill('solid', fgColor=NAVY)
LINE = Side(style='thin', color='152B41')
HAIR = Side(style='thin', color='E0E6EC')
ROW_BORDER = Border(bottom=HAIR, right=HAIR)
TOTAL_BORDER = Border(top=LINE, bottom=LINE, right=HAIR)
LABEL = Alignment(horizontal='left', vertical='center', wrap_text=True)
CENTER = Alignment(horizontal='center', vertical='center')
AMOUNT = Alignment(horizontal='right', vertical='center')
ASSETS = {'pv':'PV', 'battery':'BESS', 'power':'PCS', 'diesel':'Diesel', 'grid':'Grid'}
LEGACY = [('Households','households','hh'), ('Businesses','businesses','business'), ('Anchor loads','anchors','anchor')]


@lru_cache(maxsize=16)
def _font(color='101B29', bold=False):
    return Font(name='Calibri', size=10, color=color, bold=bold)


def _configure(ws, life, summary=False):
    ws.freeze_panes = 'E3'
    ws.sheet_view.showGridLines = False
    ws.sheet_view.zoomScale = 85
    ws.sheet_properties.pageSetUpPr.fitToPage = True
    ws.sheet_properties.tabColor = NAVY if summary else '5F8397'
    ws.page_setup.orientation = 'landscape'
    ws.page_setup.paperSize = ws.PAPERSIZE_A3
    ws.page_setup.fitToWidth = max(1, (life + 19) // 20)
    ws.page_setup.fitToHeight = 0
    ws.page_margins.left = ws.page_margins.right = .22
    ws.page_margins.top = ws.page_margins.bottom = .45
    ws.oddFooter.left.text = 'Engreen Energy Studio  •  &A'
    ws.oddFooter.right.text = '&P / &N'
    ws.print_title_cols = 'A:C'
    ws.print_title_rows = '1:2'


class Schedule:
    """One named, horizontal row per business quantity, with D as year zero."""

    def __init__(self, ws, life, calendar, heading, summary=False):
        self.ws, self.life, self.summary = ws, life, summary
        self.end = col(life + 4)
        self.calendar = calendar.calendar if isinstance(calendar, Schedule) else calendar
        self.line = 0
        self.rows = {}
        _configure(ws, life, summary)
        ws.column_dimensions['A'].width = 2
        ws.column_dimensions['B'].width = 45
        ws.column_dimensions['C'].width = 13
        for c in range(4, life + 5):
            ws.column_dimensions[col(c)].width = 17
        self.band(heading, calendar)

    def band(self, label, calendar=None):
        for line, caption in enumerate([label, 'Operating year']):
            self.line += 1
            r = self.line
            for j in range(2, self.life+5):
                cell = self.ws.cell(r, j)
                cell.font = _font('FFFFFF', True)
                cell.fill = BAND
                cell.alignment = LABEL if j == 2 else CENTER
                if j == 2:
                    cell.value = caption
                elif j >= 4 and (line or self.calendar):
                    if r > 2:
                        cell.value = f'={col(j)}{line+1}'
                    elif line == 1:
                        cell.value = j - 4
                    elif isinstance(calendar, Schedule):
                        cell.value = f"='{calendar.ws.title}'!{col(j)}1"
                    elif calendar:
                        cell.value = calendar - 1 if j == 4 else f'={col(j-1)}1+1'
            self.ws.row_dimensions[r].height = 18

    def note(self, message):
        self.line += 1
        r = self.line
        end = min(12, self.life+4)
        self.ws.merge_cells(start_row=r, start_column=2, end_row=r, end_column=end)
        c = self.ws.cell(r,2,message)
        c.font = _font('37566E')
        c.alignment = Alignment(wrap_text=True, vertical='center')
        self.ws.row_dimensions[r].height = 16 * max(2, len(message)//(50+12*(end-3))+1)

    def ref(self, key, year=0, external=False):
        prefix = f"'{self.ws.title}'!" if external else ''
        return f'{prefix}{col(4 + year)}{self.rows[key]}'

    def link(self, key, year=0):
        return self.ref(key, year, True)

    def interpolate(self,key,year):
        """The same two operating years used by model.interpolate_annual."""
        start,end=self.ref(key,5),self.ref(key,self.life)
        return f'={start}+({end}-{start})*({col(year+4)}2-I2)/({self.end}2-I2)'

    def row(self, key, label, unit, values=None, *, zero=None, fmt=MONEY, total=False, source=False):
        self.line += 1
        r = self.line
        self.rows[key] = r
        self.ws.row_dimensions[r].height = 15 * max(1, (len(label)+39)//40)
        data = [label, unit, zero] + ([values(y) for y in range(1,self.life+1)] if values else [None]*self.life)
        for j,v in enumerate(data, 2):
            cell = self.ws.cell(r,j,v)
            if j < 4 and isinstance(v,str):
                cell.data_type = 's'
            color = '101B29'
            if j >= 4 and not self.summary:
                if cell.data_type == 'f' and '!' in str(v):
                    color = '087153'
                elif cell.data_type != 'f' and source:
                    color = '1359BA'
            cell.font = _font(color, total)
            cell.alignment = LABEL if j==2 else CENTER if j==3 else AMOUNT
            cell.border = TOTAL_BORDER if total else ROW_BORDER
            if j >= 4:
                cell.number_format = fmt
        return r

    def finish(self):
        self.ws.print_area = f'B1:{self.end}{self.ws.max_row}'
        if self.summary and self.ws.max_row <= 70:
            self.ws.page_setup.fitToHeight = 1


def _categories(run):
    """Use resolved customer rows, including legacy projects without saved rows."""
    p = run['inputs']
    if not system_config.enabled(p,'demand_categories'):
        return []
    data = []
    for y, f in zip(p['years'], run['result']['financial']['years']):
        groups = f.get('categories')
        if groups is None:
            groups = [dict(name=name,users=y[count], share=y[key+'_share'],
                           tariff=y[key+'_tariff'],fee=y[key+'_fee']) for name,count,key in LEGACY]
        data.append(groups)
    if not data or not data[0]:
        return []
    if any([g['name'] for g in row] != [g['name'] for g in data[0]] for row in data):
        raise ValueError('The saved list of demand categories changes between years. Rerun the scenario before exporting.')
    return list(zip(*data))


def _component_factors(years, base):
    return any(base+'_'+key in year for year in years for key in ASSETS)


def _inputs(t, run, groups, links, fix, refs):
    p = run['inputs']
    settings, years = p['settings'],p['years']
    currency = settings['base_currency']
    t.note('Blue amounts are inputs. Green formulas link to source cells. Annual price multipliers apply once to base prices. Sales tariffs are independent of inflation.')
    def annual(key, label, unit, letter, fmt=FACTOR, percent=False):
        def value(n):
            addr = refs[n-1].get(key) if refs else None
            if links and (addr or letter):
                addr = addr or f'Years!{letter}{n+6}'
                return fix('='+addr+('/100' if percent else ''))
            v = years[n-1].get(key,1)
            return v/100 if percent else v
        t.row(key,label,unit,value,fmt=fmt,source=True)

    annual('discount','WACC / discount rate','%','I',RATE,True)
    if settings.get('growth_enabled') and settings.get('post_growth_pct') and len(years)>5:
        t.row('demand_factor','Demand factor after year 5','×',
              lambda n: fix(f'=Years!Z{n+6}') if links else run['result']['annual'][n-1].get('demand_factor',1),fmt=FACTOR)
        t.note('Demand growth from year 6 is already included in simulated demand and energy served. Active connections and unit prices remain separate.')
    retail = settings['revenue_mode']=='Retail and export'
    if retail:
        annual('revenue_multiplier','Sales tariff multiplier','×','X')
    annual('capacity_revenue','Capacity or other annual payment',currency,'T',MONEY)
    if not links:
        annual('grid_factor','Grid purchase price multiplier','×','J')
        annual('export_factor','Export price multiplier','×','K')
        annual('diesel_price','Fuel price',currency+'/L','L',PRICE)
        annual('diesel_yield','Diesel electrical yield','kWh/L','M')
        annual('om_factor','O&M multiplier','×','U')
        annual('replacement_factor','Replacement cost multiplier','×','V')
        annual('unserved_factor','Unserved energy value multiplier','×','W')
        t.row('ens_price','Base value of unserved energy',currency+'/kWh',zero=settings['unserved_cost'],fmt=PRICE,source=True)
        t.row('unserved_rate','Unit value of unserved energy',currency+'/kWh',
              lambda n: f'={t.ref("ens_price")}*{t.ref("unserved_factor",n)}',fmt=PRICE)
        for base, label in [('om_factor','O&M'), ('replacement_factor','Replacement')]:
            if not _component_factors(years,base):
                continue
            t.band(label+' multipliers by component')
            t.note('Blue values set the multiplier for this component and year. Formula cells follow the common multiplier above. Zero removes the cost for that year.')
            for key, name in ASSETS.items():
                field=base+'_'+key
                t.row(field,name+' · '+label+' multiplier','×',
                      lambda n: years[n-1].get(field,'='+t.ref(base,n)),fmt=FACTOR,source=True)
    plan = p.get('demand_plan') or {}
    counts = plan.get('basis')=='Users'
    weighted = groups and not refs and plan.get('basis')=='kWh'
    if weighted:
        t.band('Annual demand by category')
        for i,group in enumerate(groups):
            amounts = plan['categories'][i]['energy']
            t.row(('allocation',i),group[0]['name'],'kWh',
                  lambda n: amounts[n-1] if n<=len(amounts) else '='+t.ref(('allocation',i),len(amounts)),source=True)
        last = len(groups)-1
        t.row('demand_total','Demand used to calculate shares','kWh',
              lambda n:f'=SUM({t.ref(("allocation",0),n)}:{t.ref(("allocation",last),n)})',total=True)
        t.note('These kWh set the proportions used to split delivered energy. The physical demand comes from the simulated profile.')
    for i,group in enumerate(groups):
        name = group[0]['name']
        t.band('Connections' if counts else 'Users and pricing')
        def values(key):
            def value(n):
                if refs:
                    addr = refs[n-1]['categories'][i].get(key)
                elif links and i<3 and not p.get('demand_plan'):
                    addr = f'Years!{col(dict(users=3,share=6,tariff=14,fee=17)[key]+i)}{n+6}'
                else:
                    addr = None
                if addr:
                    return fix('='+addr+('/100' if key=='share' else ''))
                if key=='share' and weighted:
                    return f'={t.ref(("allocation",i),n)}/{t.ref("demand_total",n)}'
                if plan:
                    series = plan['categories'][i].get('energy' if key=='share' else key,[])
                    if series and n>len(series):
                        return '='+t.ref((key,i),len(series))
                v = group[n-1][key]
                return v/100 if key=='share' else v
            return value
        opening = p['demand_plan']['categories'][i].get('opening_users',0) if p.get('demand_plan') else 0
        if refs and refs[0]['categories'][i].get('opening_users'):
            opening = fix('='+refs[0]['categories'][i]['opening_users'])
        t.row(('users',i),name+' · active users','users',values('users'),zero=opening,fmt=COUNT,source=True)
        t.row(('new',i),'New connections','users',
              lambda n: f'=MAX(0,{t.ref(("users",i),n)}-{t.ref(("users",i),n-1)})',fmt=COUNT)
        if counts:continue
        t.row(('share',i),'Share of delivered energy','%',values('share'),fmt=RATE,source=True)
        if not retail:
            continue
        t.row(('tariff',i),'Base tariff',currency+'/kWh',values('tariff'),fmt=PRICE,source=True)
        t.row(('price',i),'Sales tariff',currency+'/kWh',
              lambda n: f'={t.ref(("tariff",i),n)}*{t.ref("revenue_multiplier",n)}',fmt=PRICE,total=True)
        t.row(('fee',i),'Fee per new connection',currency,values('fee'),source=True)
        t.row(('fees',i),'New connection revenue',currency,
              lambda n:f'={t.ref(("new",i),n)}*{t.ref(("fee",i),n)}',total=True)
    if groups and counts:
        t.note('Connections describe the customer mix. Demand comes from the total load profile. Energy by category is unknown.')
    elif groups:
        t.note('Users are active connections. Where enabled, fees apply to positive increases only. Delivered kWh follow the energy shares. Changing headcounts here never multiplies the imported load.')


def _capital(ws, run, investment=None):
    """Show the asset cost base, support and lifecycle schedules without nested IFs."""
    p = run['inputs']
    s, r, bau = p['settings'], run['result'],run.get('bau')
    _configure(ws, 1)
    ws.freeze_panes = 'C4'
    ws.print_title_cols = 'A:B'
    ws.print_title_rows = '1:2'
    ws.column_dimensions['A'].width = 2
    ws.column_dimensions['B'].width = 38
    for j in range(3,14):
        ws.column_dimensions[col(j)].width = 18
    def line(i, cells, header=False, total=False):
        ws.row_dimensions[i].height = 29 if header else 17
        for j,v in enumerate(cells,2):
            cell = ws.cell(i,j,v)
            color = 'FFFFFF' if header else '1359BA' if isinstance(v,(int,float)) and j>2 else '101B29'
            cell.font = _font(color,header or total)
            if header:
                cell.fill=BAND
            elif j>2:
                cell.number_format=MONEY
            cell.alignment=Alignment(wrap_text=header, vertical='center')
            cell.border=Border(bottom=LINE if total else HAIR)
    def link(a):
        return f"'{ws.title}'!{a}"
    money = s['base_currency']
    line(1,[f'Capital and operating costs ({money})'], True)
    line(2,['New assets','CAPEX','Grant %','Grant','O&M %','Annual O&M','Replacement year','Replacement %',
            'Replacement cost','Residual %','Residual value'],True)
    for i,(key,name) in enumerate(ASSETS.items(),3):
        q = p['components'][key]
        line(i,[name, r['boq']['assets'][key],q['grant']/100,f'=C{i}*D{i}',q['om']/100,f'=C{i}*F{i}',
                q['replacement_year'],q['replacement_pct']/100,f'=C{i}*I{i}',q['residual']/100,f'=C{i}*K{i}'])
        for letter in 'DFIK':
            ws[letter+str(i)].number_format=RATE
        ws['H'+str(i)].number_format=COUNT
    line(8,['Other CAPEX',r['boq']['gross']-sum(r['boq']['assets'].values()),s['grant_other']/100,'=C8*D8'])
    ws['D8'].number_format=RATE
    if investment:
        for i,key in enumerate(ASSETS,3):
            ws[f'C{i}']='='+investment['assets'][key]
        ws['C8']='='+investment['gross']+'-SUM(C3:C7)'
        for i in range(3,9):
            ws[f'C{i}'].font=_font('087153')
    line(9,['Total','=SUM(C3:C8)',None,'=SUM(E3:E8)',None,'=SUM(G3:G7)',None,None,None,None,'=SUM(L3:L7)'],total=True)
    line(10,['Community contribution',s['community_contribution']])
    if bau:
        line(11,['BAU initial investment',bau['financial']['gross_capex']])
        line(13,['Existing assets','Cost basis','O&M %','Annual O&M','Replacement year','Replacement %',
                 'Replacement cost','Residual %','Residual value','Retained share','Retained O&M','Retained residual'],True)
        explicit = existing_assets.independent(p)
        for i,(key,name) in enumerate(ASSETS.items(),14):
            c=p['bau_components'][key]
            retained = r['retained_sizes'][key]/bau['sizes'][key] if bau['sizes'][key] else 0
            included = system_config.selected(p,key,'bau_components')
            def amount(part):
                return s['bau_'+part+'_'+key] if included else 0
            if explicit:
                values = [None,None,amount('om'),c['replacement_year'],None,amount('replacement'),None,amount('residual')]
            else:
                values = [bau['boq']['assets'][key],c['om']/100,f'=C{i}*D{i}',c['replacement_year'],
                          c['replacement_pct']/100,f'=C{i}*G{i}',c['residual']/100,f'=C{i}*I{i}']
            line(i,[name]+values+[retained, f'=E{i}*K{i}', f'=J{i}*K{i}'])
            for letter in 'DGIK':
                ws[letter+str(i)].number_format=RATE
            ws['F'+str(i)].number_format=COUNT
        line(19,['Existing asset totals',None,None,'=SUM(E14:E18)',None,None,None,None,'=SUM(J14:J18)',
                 None,'=SUM(L14:L18)','=SUM(M14:M18)'],total=True)
    if s['om_mode']!='Component percentages':
        line(21,['Operating staff','Headcount','Annual pay','Staff costs'],True)
        for i,(name,count,price) in enumerate([('Security','watchmen','watchman_salary'),
                                               ('Technicians','technicians','technician_salary'),
                                               ('Line crews','linemen','lineman_salary')],22):
            line(i,[name,s[count],s[price],f'=C{i}*D{i}'])
            ws[f'C{i}'].number_format=COUNT
        line(25,['Total payroll',None,None,'=SUM(E22:E24)'],total=True)
        line(27,['Other operating costs','Project','BAU'],True)
        line(28,['PV capacity (kWp)',r['total_sizes']['pv'],bau['sizes']['pv'] if bau else None])
        line(29,['Monitoring threshold (kWp)',s['monitoring_threshold']])
        line(30,['Fixed monitoring',s['monitoring_fixed']])
        line(31,['Monitoring per kWp',s['monitoring_per_kw']])
        line(32,['Monitoring cost','=IF(C28<C29,C30,C28*C31)','=IF(D28<C29,C30,D28*C31)' if bau else None])
        line(33,['Repairs as share of CAPEX',s['repairs_pct']/100])
        line(34,['Repairs cost','=C9*C33','=C11*C33' if bau else None])
        line(35,['Billing as share of retail sales',s['billing_pct']/100])
        line(36,['Payroll, monitoring and repairs','=E25+C32+C34','=E25+D32+D34' if bau else None],total=True)
        ws['C33'].number_format=ws['C35'].number_format=RATE
    line(38,['PV + BESS including PCS','Project','BAU' if bau else ''],True)
    line(39,['New investment','=SUM(C3:C5)',0 if bau else None])
    itemized=s['om_mode']!='Component percentages'
    # An unallocated opening BAU investment cannot be attributed to solar.
    line(40,['Direct O&M before retention','=C32+C39*C33' if itemized else '=SUM(G3:G5)',
             ('=D32+SUM(C14:C16)*C33' if itemized and not explicit else '=SUM(E14:E16)') if bau else None])
    line(41,['Retained O&M','=SUM(L14:L16)' if bau and existing_assets.enabled(p) else 0])
    line(42,['Annual O&M before indexation','=C40+C41','=D40' if bau else None],total=True)
    line(43,['Residual value','=SUM(L3:L5)+SUM(M14:M16)' if bau and existing_assets.enabled(p) else '=SUM(L3:L5)',
             '=SUM(J14:J16)' if bau else None],total=True)
    if itemized and _component_factors(p['years'],'om_factor'):
        # The opening BAU amount can be less than the value of the assets.
        # Allocate repairs up to gross CAPEX and keep any excess CAPEX shared.
        use_bau=bau and not explicit
        line(44,['Repairs allocation','Project','BAU' if use_bau else ''],True)
        line(45,['Allocated asset basis','=SUM(C3:C7)','=SUM(C14:C18)' if use_bau else None])
        line(46,['Unallocated CAPEX','=MAX(0,C9-C45)','=MAX(0,C11-D45)' if use_bau else None])
        line(47,['Share of asset basis for repairs','=IF(C45>C9,C9/C45,1)','=IF(D45>C11,C11/D45,1)' if use_bau else None])
        line(48,['Repairs on unallocated CAPEX','=C46*C33','=D46*C33' if use_bau else None])
        ws['C47'].number_format=ws['D47'].number_format=RATE
    ws.print_area=f'B1:M{ws.max_row}'
    return link


def _component_total(d, side, group, n, solar=False):
    # PV, BESS and PCS occupy the first three rows of each component block.
    start=d.ref((side,group,'pv'),n)
    end=d.ref((side,group,'power' if solar else 'grid'),n)
    return f'SUM({start}:{end})'


def _component_om(d,t,assets,side,money,itemized,retained):
    """Create the annual O&M breakdown and return direct solar O&M for LCOE."""
    baseline=side=='bau'
    column='D' if baseline else 'C'
    def ref(key,n):
        return d.ref((side,key),n)
    def row(key,label,values,**kw):
        d.row((side,key),label,money,values,**kw)
    def total(group,n,solar=False):
        return _component_total(d,side,group,n,solar)
    def block(group,label,basis):
        for i,(key,name) in enumerate(ASSETS.items()):
            cost=basis(i)
            d.row((side,group,key),name+' · '+label,money,
                  lambda n: '='+cost+'*'+t.link('om_factor_'+key,n))
    if not itemized:
        def base(i):
            direct=assets('E'+str(i+14) if baseline else 'G'+str(i+3))
            return '('+direct+'+'+assets('L'+str(i+14))+')' if retained else direct
        block('maintenance','O&M',base)
        row('om','Operations and maintenance',lambda n:'='+total('maintenance',n),total=True)
        return lambda n:'='+total('maintenance',n,True)

    block('repairs','repairs on asset basis',lambda i:assets('C'+str(i+(14 if baseline else 3)))+'*'+assets('C33'))
    row('allocated_repairs','Repairs allocated to components',
        lambda n:'='+total('repairs',n)+'*'+assets(column+'47'))
    row('monitoring','PV monitoring',lambda n:'='+assets(column+'32')+'*'+t.link('om_factor_pv',n))
    row('shared','Payroll, billing and other repairs',lambda n:
        '=('+assets('E25')+'+'+ref('billing',n)+'+'+assets(column+'48')+')*'+t.link('om_factor',n))
    if retained:
        block('retained','retained O&M',lambda i:assets('L'+str(i+14)))
    def maintenance(n,solar=False):
        # Solar production costs use the full direct asset basis even if the
        # unallocated opening BAU investment is zero.
        terms=[ref('monitoring',n)]
        if solar:
            terms.append(total('repairs',n,True))
        else:
            terms.extend([ref('allocated_repairs',n),ref('shared',n)])
        if retained:
            terms.append(total('retained',n,solar))
        return '='+'+'.join(terms)
    row('om','Operations and maintenance',maintenance,total=True)
    return lambda n:maintenance(n,True)


def _lifecycle(d, t, run, assets, side):
    """Calculate scheduled costs and apply each effective annual factor once."""
    p=run['inputs']
    s, bau = p['settings'], bool(run.get('bau'))
    money = s['base_currency']
    baseline = side == 'bau'
    explicit = baseline and existing_assets.independent(p)
    retained = not baseline and bau and existing_assets.enabled(p)
    first, last = None,None
    def replacement(label, year, amount, fraction=None):
        nonlocal first,last
        cost = assets(amount) + ('*'+assets(fraction) if fraction else '')
        last = d.row((side,label),label,money, lambda n: f'=IF({col(n+4)}2={assets(year)},{cost},0)')
        if first is None:
            first=last
    if not baseline:
        for i,name in enumerate(ASSETS.values(),3):
            replacement('New '+name+' replacement','H'+str(i),'J'+str(i))
    if baseline or retained:
        for i,name in enumerate(ASSETS.values(),14):
            replacement('Existing '+name+' replacement','F'+str(i),'H'+str(i),None if baseline else 'K'+str(i))
    d.row((side,'replacement_base'),'Replacement costs before multiplier',money,
          lambda n: f'=SUM({col(n+4)}{first}:{col(n+4)}{last})')
    if _component_factors(p['years'],'replacement_factor'):
        for key,name in ASSETS.items():
            def indexed(n):
                amounts=[]
                if not baseline:
                    amounts.append(d.ref((side,'New '+name+' replacement'),n))
                if baseline or retained:
                    amounts.append(d.ref((side,'Existing '+name+' replacement'),n))
                return '=('+'+'.join(amounts)+')*'+t.link('replacement_factor_'+key,n)
            d.row((side,'renewal',key),name+' · replacement after multiplier',money,indexed)
        annual_replacement=lambda n:'='+_component_total(d,side,'renewal',n)
    else:
        annual_replacement=lambda n:f'={d.ref((side,"replacement_base"),n)}*{t.link("replacement_factor",n)}'
    d.row((side,'replacement'),'Replacement costs',money,annual_replacement,total=True)
    residual = assets('J19' if baseline else 'L9')
    if retained:
        residual+='+'+assets('M19')
    d.row((side,'residual'),'Residual value',money,lambda n: '='+residual if n==d.life else 0)
    if explicit or s['om_mode']=='Component percentages':
        fixed = assets('E19' if baseline else 'G9')
    else:
        fixed = assets('D36' if baseline else 'C36')
        d.row((side,'billing'),'Billing costs',money,lambda n:f'={d.ref((side,"retail"),n)}*{assets("C35")}')
    if retained:
        fixed+='+'+assets('L19')
    d.row((side,'fixed'),'O&M before billing and multiplier',money,lambda n:'='+fixed)
    if _component_factors(p['years'],'om_factor'):
        return _component_om(d,t,assets,side,money,(side,'billing') in d.rows,retained)
    def om(n):
        base=d.ref((side,'fixed'),n)
        if (side,'billing') in d.rows:
            base='('+base+'+'+d.ref((side,'billing'),n)+')'
        return '='+base+'*'+t.link('om_factor',n)
    d.row((side,'om'),'Operations and maintenance',money,om,total=True)


def _details(d, t, run, groups, side, assets, links, energy=None):
    baseline=side=='bau'
    s=run['inputs']['settings']
    money=s['base_currency']
    result=run[side]
    annual=result['annual']
    retail=s['revenue_mode']=='Retail and export'
    if baseline:
        d.band('BAU operations')
    if links:
        # The map points to the NPV in H6 of each scenario's Business Plan block.
        key='bau_absolute_npv' if baseline else 'absolute_npv'
        offset=int(re.search(r'H(\d+)$',links[key]).group(1))-6
        def bp(row,n=0):
            return f"='Business Plan'!{col(n+4)}{offset+row}"
    def R(key,n):
        return d.ref((side,key),n)
    def row(key,name,values=None,unit=money,**options):
        return d.row((side,key),name,unit,values,**options)
    def quantity(key,name,unit='kWh',bp_row=None):
        def value(n):
            if energy:
                return '='+energy.link(key,n)
            if annual[n-1].get('estimated'):
                return d.interpolate((side,key),n)
            return bp(bp_row,n) if links and bp_row else annual[n-1].get(key)
        row(key,name,value,unit,source=True)
    def total(key,name,keys,unit=money):
        if keys:
            row(key,name,lambda n:f'=SUM({R(keys[0],n)}:{R(keys[-1],n)})',unit,total=True)
        else:
            row(key,name,lambda n:0,unit,total=True)

    row('gross','Initial CAPEX',zero=bp(26) if links else '='+assets('C11' if baseline else 'C9'))
    row('grant','Grant',zero=bp(27) if links else 0 if baseline else '='+assets('E9'))
    row('contribution','Community contribution',zero=bp(28) if links else 0 if baseline else '='+assets('C10'))
    quantity('load','Demand',bp_row=52)
    quantity('served','Delivered energy',bp_row=74)
    row('unserved','Energy not served',lambda n:f'=MAX(0,{R("load",n)}-{R("served",n)})','kWh')
    quantity('demand_hours','Hours with demand in simulated period','h')
    quantity('service_hours','Fully served hours in simulated period','h')
    row('service','Time fully served',lambda n:f'=IF({R("demand_hours",n)}=0,"n.a.",{R("service_hours",n)}/{R("demand_hours",n)})','%',fmt=RATE)
    row('energy','Share of demand served',lambda n:f'=IF({R("load",n)}=0,"n.a.",{R("served",n)}/{R("load",n)})','%',fmt=RATE)
    if groups:
        for i,g in enumerate(groups):
            row(('users',i),'Active · '+g[0]['name'],lambda n:'='+t.link(('users',i),n),'users',fmt=COUNT)
        total('users','Active users',[('users',i) for i in range(len(groups))],'users')
    if groups and (run['inputs'].get('demand_plan') or {}).get('basis')!='Users':
        for i,g in enumerate(groups):
            row(('kwh',i),'Delivered · '+g[0]['name'],lambda n:f'={R("served",n)}*{t.link(("share",i),n)}','kWh')
        total('allocated','Allocated energy',[('kwh',i) for i in range(len(groups))],'kWh')
        row('difference','Delivered less allocated energy',lambda n:f'={R("served",n)}-{R("allocated",n)}','kWh')
    if retail:
        for i,g in enumerate(groups):
            row(('sale',i),'Sales · '+g[0]['name'],lambda n:f'={R(("kwh",i),n)}*{t.link(("price",i),n)}')
    total('retail','Electricity sales to users',[('sale',i) for i in range(len(groups))] if retail else [])
    if retail:
        for i,g in enumerate(groups):
            row(('fee',i),'Fees · '+g[0]['name'],lambda n:f'={t.link(("fees",i),n)}')
    total('fees','Connection fees',[('fee',i) for i in range(len(groups))] if retail else [])
    if links:
        for key,name,i in [('exports','Grid export revenue',50),('grid_cost','Grid purchases',71),('diesel_cost','Diesel fuel',72),
                           ('om','Operations and maintenance',73),('replacement','Replacement costs',61),('residual','Residual value',62),
                           ('ens','Unserved energy valuation',58)]:
            row(key,name,lambda n:bp(i,n))
    else:
        for key,label,source,amount,price,factor,target in [
                ('grid','Grid purchases','base_grid_cost','grid_cost','buy_price','grid_factor','grid_cost'),
                ('export','Grid exports','base_export_revenue','export_revenue','sell_price','export_factor','exports')]:
            quantity(key,label)
            def base_rate(n):
                a=annual[n-1]
                if key=='grid' and a.get('estimated') and year_five_shares(run):
                    return f'=IF({R("grid",5)}>0,{R("grid_price",5)},{R("grid_price",d.life)})'
                if s['prices']=='Constant':
                    return s[price]
                if not a[key]:
                    return 0.
                if source in a:
                    return a[source]/a[key]
                # Older saved runs only retained the final price.
                m=run['inputs']['years'][n-1][factor]
                return a[amount]/m/a[key] if m else 0.
            row(key+'_price',label+' · weighted base rate',base_rate,money+'/kWh',fmt=PRICE,source=True)
            row(key+'_applied',label+' · applied rate',lambda n:f'={R(key+"_price",n)}*{t.link(factor,n)}',money+'/kWh',fmt=PRICE)
            row(target,label+' · annual amount',lambda n:f'={R(key,n)}*{R(key+"_applied",n)}')
        quantity('diesel','Diesel generation')
        if not energy:
            supply_split(d, run, side, financial=True)
        row('litres','Fuel consumption',lambda n:f'={R("diesel",n)}/{t.link("diesel_yield",n)}','L')
        row('diesel_cost','Fuel expenditure',lambda n:f'={R("litres",n)}*{t.link("diesel_price",n)}')
        row('ens','Unserved energy valuation',lambda n:f'={R("unserved",n)}*{t.link("unserved_rate",n)}')
        solar_om=_lifecycle(d,t,run,assets,side)
    # The LCOE denominator stays at the PV production boundary. Storage
    # discharge (including diesel-charged energy) must never be added again.
    quantity('pv','PV generation',bp_row=88)
    quantity('curtail','Curtailed PV',bp_row=89)
    row('solar_kwh','PV generation after curtailment',lambda n:f'={R("pv",n)}-{R("curtail",n)}','kWh')
    if links:
        row('solar_capex','New PV, BESS and PCS investment',zero=bp(87))
        for key,label,i in [('solar_om','Direct PV + BESS O&M',90),('solar_renew','PV + BESS replacements',91),
                            ('solar_credit','PV + BESS residual',92)]:
            row(key,label,lambda n:bp(i,n))
    else:
        solar_column='D' if baseline else 'C'
        row('solar_capex','New PV, BESS and PCS investment',zero='='+assets(solar_column+'39'))
        retained=not baseline and run.get('bau') and existing_assets.enabled(run['inputs'])
        residual=assets(solar_column+'43')
        row('solar_om','Direct PV + BESS O&M',solar_om or (lambda n:'='+assets(solar_column+'42')+'*'+t.link('om_factor',n)))
        labels=[]
        for existing in [False,True]:
            if (existing and (baseline or retained)) or (not existing and not baseline):
                labels.extend(('Existing ' if existing else 'New ')+name+' replacement'
                              for name in ('PV','BESS','PCS'))
        def renew(n):
            if (side,'renewal','pv') in d.rows:
                return '='+_component_total(d,side,'renewal',n,True)
            terms='+'.join(R(label,n) for label in labels)
            return '=(' + terms + ')*'+t.link('replacement_factor',n)
        row('solar_renew','PV + BESS replacements',renew)
        row('solar_credit','PV + BESS residual',lambda n:'='+residual if n==d.life else 0)
    row('revenue','Total revenues including capacity',lambda n:
        f'={R("retail",n)}+{R("fees",n)}+{R("exports",n)}+{t.link("capacity_revenue",n)}',total=True)
    row('opex','Total OPEX',lambda n:f'={R("grid_cost",n)}+{R("diesel_cost",n)}+{R("om",n)}',total=True)
    row('cash','Financial cash flow',lambda n:
        f'={R("revenue",n)}-{R("opex",n)}-{R("replacement",n)}+{R("residual",n)}',
        zero=f'=-{R("gross",0)}+{R("grant",0)}+{R("contribution",0)}',total=True)
    row('economic','Economic flow including unserved energy value',lambda n:f'={R("cash",n)}-{R("ens",n)}',
        zero='='+R('cash',0),total=True)
    row('saved','Economic flow at simulation',lambda n:result['financial']['years'][n-1]['cash'],
        zero=-result['financial']['net_capex'])
    row('delta','Difference from saved flow',lambda n:f'={R("economic",n)}-{R("saved",n)}',
        zero=f'={R("economic",0)}-{R("saved",0)}')


def _discounted_metrics(d,statement,run,side):
    """Trace lifecycle costs, energy and absolute NPV independently for each system."""
    name='BAU' if side=='bau' else 'Project'
    money=run['inputs']['settings']['base_currency']
    d.band(name+' · discounted results')
    def ref(key,n=0):
        return d.ref((side,key),n)
    def total(key):
        return f'SUM({ref(key)}:{ref(key,d.life)})'
    def row(key,label,*args,**kwargs):
        return d.row((side,key),name+' · '+label,*args,**kwargs)
    row('cost','Operating and capital costs',money,
        lambda n:f'={ref("opex",n)}+{ref("replacement",n)}-{ref("residual",n)}')
    for key,label,unit in [('cost','Discounted costs',money),('served','Discounted energy','kWh'),
                           ('economic','Discounted economic flow',money)]:
        row('pv_'+key,label,unit,
            lambda n:f'={ref(key,n)}*{statement.link("discount",n)}',
            zero='='+ref(key) if key=='economic' else None)
    row('abs_npv','Absolute economic NPV',money,zero='='+total('pv_economic'),total=True)
    row('energy_total','Total discounted energy','kWh',zero='='+total('pv_served'))
    row('npc_gross','NPC before support',money,zero=f'={ref("gross")}+{total("pv_cost")}')
    row('npc','NPC after support',money,zero=f'={ref("npc_gross")}-{ref("grant")}-{ref("contribution")}',total=True)
    row('solar_cost','Direct PV + BESS cost',money,
        lambda n:f'={ref("solar_om",n)}+{ref("solar_renew",n)}-{ref("solar_credit",n)}',
        zero='='+ref('solar_capex'))
    row('disc_solar_cost','Discounted PV + BESS cost',money,
        lambda n:f'={ref("solar_cost",n)}*{statement.link("discount",n)}',zero='='+ref('solar_capex'))
    row('disc_solar_kwh','Discounted useful PV','kWh',
        lambda n:f'={ref("solar_kwh",n)}*{statement.link("discount",n)}')
    kwh=total('disc_solar_kwh')
    row('solar_lcoe','LCOE · PV + BESS',money+'/kWh',
        zero=f'=IF({kwh}<=1E-9,"n.a.",{total("disc_solar_cost")}/{kwh})',fmt=PRICE,total=True)
    d.note('Gross PV, battery and PCS costs only. Annual PV generation after curtailment includes energy used for charging once. '
           'Existing equipment contributes future costs and residual credits. Itemised O&M includes PV monitoring and attributable repairs only.')


def _statement(cf, t, d, run, groups):
    """The two blue bands mirror the investment and income blocks of the reference."""
    r=cf.ref
    s=run['inputs']['settings']
    money=s['base_currency']
    retail=s['revenue_mode']=='Retail and export'
    def project(key,n=0):
        return '='+d.link(('result',key),n)
    def row(key,name,values=None,unit=money,**options):
        return cf.row(key,name,unit,values,**options)
    def cumulative(key,name,flow):
        row(key,name,lambda n:f'={r(key,n-1)}+{r(flow,n)}',zero='='+r(flow),total=True)
    row('capex','CAPEX',zero=project('gross'))
    row('total','Total CAPEX',zero='='+r('capex'),total=True)
    if groups and retail:
        for i,g in enumerate(groups):
            row(('price',i),'Electricity tariff · '+g[0]['name'],lambda n:'='+t.link(('price',i),n),money+'/kWh',fmt=PRICE)
        for i,g in enumerate(groups):
            row(('fees',i),'Connection fee · '+g[0]['name'],lambda n:'='+t.link(('fees',i),n))
        for i,g in enumerate(groups):
            row(('sales',i),'Electricity sales · '+g[0]['name'],lambda n:f'={d.link(("result",("kwh",i)),n)}*{r(("price",i),n)}')
    row('export','Revenue from grid exports',lambda n:project('exports',n))
    if groups:
        row('users','Active connections',lambda n:'='+d.link(('result','users'),n),'users',fmt=COUNT)
    scope = 'priority' if s.get('service_enabled') and s.get('service_scope')=='Priority' else 'total'
    row('service','Fully served hours · '+scope+' load',lambda n:project('service',n),'%',fmt=RATE)
    row('energy','Share of energy served',lambda n:project('energy',n),'%',fmt=RATE)
    if groups and retail:
        row('sales','Total revenues before capacity payment',lambda n:f'=SUM({r(("fees",0),n)}:{r("export",n)})',total=True)
    else:
        row('sales','Total revenues before capacity payment',lambda n:'='+r('export',n),total=True)
    row('capacity','Capacity or additional annual payment',lambda n:'='+t.link('capacity_revenue',n))
    row('opex','OPEX',lambda n:project('opex',n))
    row('ebitda','EBITDA',lambda n:f'={r("sales",n)}+{r("capacity",n)}-{r("opex",n)}',total=True)
    cf.band('Investment and cash flow')
    row('investment','Total CAPEX',zero='=-'+r('total'))
    row('grant','Grant',zero=project('grant'))
    row('community','Community contribution',zero=project('contribution'))
    row('net','Net investment',zero=f'=SUM({r("investment")}:{r("community")})',total=True)
    row('replacement','Replacement costs',lambda n:project('replacement',n))
    row('residual','Residual value',lambda n:project('residual',n))
    row('financial','Subsidized cash flow',lambda n:f'={r("ebitda",n)}-{r("replacement",n)}+{r("residual",n)}',
        zero='='+r('net'),total=True)
    row('full','Full CAPEX cash flow',lambda n:'='+r('financial',n),zero='='+r('investment'),total=True)
    cumulative('sub_total','Cumulative cash flow with support','financial')
    cumulative('unsub_total','Cumulative cash flow without support','full')
    row('wacc','WACC / discount rate',lambda n:'='+t.link('discount',n),'%',fmt=RATE)
    row('discount','Discount factor',lambda n:f'={r("discount",n-1)}/(1+{r("wacc",n)})','×',zero=1,fmt=FACTOR)
    if not run.get('bau'):
        cf.note('A BAU simulation is required to calculate incremental NPV and discounted payback.')
        return
    cf.band('Project minus BAU')
    row('bau','BAU financial cash flow',lambda n:'='+d.link(('bau','cash'),n),zero='='+d.link(('bau','cash')))
    row('incremental','Incremental financial cash flow',lambda n:f'={r("financial",n)}-{r("bau",n)}',
        zero=f'={r("financial")}-{r("bau")}',total=True)
    row('discounted','Discounted incremental cash flow',lambda n:f'={r("incremental",n)}*{r("discount",n)}',
        zero='='+r('incremental'))
    cumulative('cumulative','Cumulative discounted cash flow','discounted')
    row('repaid','Years with investment recovered',lambda n:f'=IF({r("cumulative",n)}>=0,{col(n+4)}2,0)','year',fmt='0;[Red]-0;"–"')
    row('first','First recovery year to date',lambda n:f'=IF({r("first",n-1)}=0,{r("repaid",n)},{r("first",n-1)})',
        'year',zero=f'=IF({r("incremental")}>=0,"No outlay",0)',fmt='0;[Red]-0;"–"')
    last=r('first',cf.life)
    row('payback','Discounted payback vs BAU',unit='years',zero=f'=IF({last}=0,"Not reached",{last})',total=True,fmt=COUNT)
    row('below','Year-end with a negative balance',lambda n:f'=IF({r("cumulative",n)}<0,{col(n+4)}2,0)','year',fmt='0;[Red]-0;"–"')
    row('after','Negative balance after payback',lambda n:f'=IF({r("first",n)}=0,0,{r("below",n)})','year',fmt='0;[Red]-0;"–"')
    row('reversal','First reversal after payback',lambda n:f'=IF({r("reversal",n-1)}=0,{r("after",n)},{r("reversal",n-1)})',
        'year',zero=f'=IF({r("incremental")}>=0,"n.a.",0)',fmt='0;[Red]-0;"–"')
    row('avoided','BAU unserved energy value',lambda n:'='+d.link(('bau','ens'),n))
    row('ens','Project unserved energy value',lambda n:project('ens',n))
    row('economic','Incremental economic flow',lambda n:f'={r("incremental",n)}+{r("avoided",n)}-{r("ens",n)}',
        zero='='+r('incremental'))
    row('present','Discounted economic flow',lambda n:f'={r("economic",n)}*{r("discount",n)}',zero='='+r('economic'))
    row('npv','Economic NPV vs BAU',zero=f'=SUM({r("present")}:{r("present",cf.life)})',total=True)
    row('financial_npv','Financial NPV vs BAU',zero='='+r('cumulative',cf.life),total=True)
    row('snapshot','NPV at simulation',zero=run['result']['npv'])
    row('difference','Difference from saved NPV',zero=f'={r("npv")}-{r("snapshot")}')
    for key,label in [('irr','Economic IRR vs BAU at simulation'),('financial_irr','Financial IRR vs BAU at simulation')]:
        saved=run['result'].get(key) if run['result'].get(key+'_status')=='OK_UNIQUE' else None
        row(key,label,unit='%',zero=saved if saved is not None else 'n.a.',fmt=RATE)
    cf.note('IRRs are saved simulation values. Engreen reports an IRR only when it identifies a unique rate. Rerun the study to update these two values after edits.')
    cf.note('Discounted payback uses cash only and reports the first year-end with a non-negative cumulative balance. Economic NPV also includes the assigned value of unserved energy.')


def first_year(run):
    p=run['inputs']
    calendar=p['settings'].get('operation_year')
    records=run['result'].get('dispatch') or p.get('profiles')
    if not calendar and records:
        stamp=str(records[0]['timestamp'])[:4]
        if stamp.isdigit():
            calendar=int(stamp)
    return int(calendar) if calendar else None


def year_five_shares(run):
    return run['inputs']['settings'].get('pv_loss_allocation') == 'Year 5 shares'


def supply_split(sheet, run, side, *, financial=False):
    """Use the same anchor totals and fleet shares in the energy and finance exports."""
    annual=run[side]['annual']
    if not year_five_shares(run) or not any(a.get('estimated') for a in annual):
        return
    def key(name):
        return (side,name) if financial else name
    def ref(name,n):
        return sheet.ref(key(name),n)
    def total(n):
        if annual[n-1].get('estimated'):
            return sheet.interpolate(key('supply'),n)
        return f'={ref("grid",n)}+{ref("diesel",n)}'
    def fraction(n):
        a=annual[n-1]
        if not a.get('estimated'):
            return f'=IF({ref("supply",n)}=0,0,{ref("grid",n)}/{ref("supply",n)})'
        if a.get('allocation_limited'):
            # Capacity and charging limits depend on simulated equipment and availability.
            return a['grid']/(a['grid']+a['diesel'])
        return f'=IF({ref("supply",5)}>0,{ref("grid_share",5)},{ref("grid_share",sheet.life)})'
    sheet.row(key('supply'),'Grid + diesel supply','kWh',total)
    sheet.row(key('grid_share'),'Grid share of supply','%',fraction,fmt=RATE,source=True)
    if any(a.get('allocation_limited') for a in annual):
        sheet.note('Blue grid shares in estimated years reflect available capacity and battery charging limits. '
                   'Rerun the simulation after changing these constraints.')
    def update(name,n,formula):
        cell=sheet.ws[ref(name,n)]
        cell.value=formula
        cell.font=_font('101B29')
    for n,a in enumerate(annual,1):
        if not a.get('estimated'):
            continue
        update('grid',n,f'={ref("supply",n)}*{ref("grid_share",n)}')
        update('diesel',n,f'=MAX(0,{ref("supply",n)}-{ref("grid",n)})')
        if not financial:
            update('diesel_to_load',n,f'=MAX(0,{ref("diesel",n)}-{ref("diesel_to_battery",n)})')


def energy_basis(schedule, annual, shares=False):
    schedule.row('basis','Annual energy basis','',lambda n:
                 'Estimated' if annual[n-1].get('estimated') else 'Simulated',fmt='General',total=True)
    if any(a.get('estimated') for a in annual):
        method=(f'PV is interpolated from year 5 to {len(annual)}. Grid and diesel split the remaining supply in year 5 proportions (final year if zero), within capacity. '
                if shares else f'Estimated years use linear interpolation of annual energy between years 5 and {len(annual)}. ')
        schedule.note(method+'Only simulated years have interval data. Prices and financial assumptions apply year by year.')


def add_cash_flow(workbook,run,*,links=None,index=1,fix=lambda f:f,category_refs=None,energy=None,investment=None,kpi_schedules=None):
    """Add one scenario, already converted to the display currency if needed."""
    p=run['inputs']
    s=p['settings']
    life=len(p['years'])
    calendar=first_year(run)
    suffix='' if index==1 else f' {index}'
    main=Schedule(workbook.create_sheet('Cash Flow'+suffix),life,calendar,'Cash flow · '+s['base_currency'],True)
    t=Schedule(workbook.create_sheet('CF Inputs'+suffix),life,main,'Annual inputs')
    d=Schedule(workbook.create_sheet('CF Detail'+suffix),life,main,'Project operations')
    groups=_categories(run)
    main.note('Scenario · '+str(run['name'])+'  |  '+str(s.get('name') or 'Engreen Energy Studio'))
    if any(a.get('estimated') for a in run['result']['annual']):
        energy_basis(main,run['result']['annual'],year_five_shares(run))
    if links:
        if s.get('operation_year') and 'Operating life' in workbook.sheetnames:
            main.ws['D1']="='Operating life'!B3-1"
        assets=None
        d.note('Inputs and annual operating results link to the project sheets. Service hours are from the saved run. Rerun the study in Engreen to update service hours after technical changes.')
    else:
        assets=_capital(workbook.create_sheet('CF Assets'),run,investment)
        d.note('Annual energy and service hours follow the saved study. Price changes update the financial results. Rerun Engreen to recalculate dispatch after changing equipment or priorities.')
    _inputs(t,run,groups,links,fix,category_refs)
    for side in ('result','bau'):
        if run.get(side):
            _details(d,t,run,groups,side,assets,links,(energy or {}).get(side))
    _statement(main,t,d,run,groups)
    for side in ('result','bau'):
        if run.get(side):
            _discounted_metrics(d,main,run,side)
    for annual in (energy or {}).values():
        for year in range(1,life+1):
            cell=annual.ws[annual.ref('diesel_yield',year)]
            cell.value='='+t.link('diesel_yield',year)
            cell.font=_font('087153')
    for sheet in (main,t,d):
        sheet.finish()
    if kpi_schedules is not None:
        # Retain row addresses and small presentation flags only. In a long
        # multi-scenario run, each resolved inputs object can hold a large profile.
        r=run['result']
        info=dict(name=run['name'],currency=s['base_currency'],
                  has_bau=bool(run.get('bau')) and r.get('npv_basis')=='Versus BAU',
                  has_pv=(r.get('total_sizes') or r['sizes']).get('pv',0)>0 or r['financial'].get('lcoe_net') is not None,
                  estimated=[a.get('estimated',False) for a in r['annual']])
        kpi_schedules.append((info,main,d))
    return main.ws


# Keep the selector separate from the calculation model. These are presentation
# keys; all formulas point to the existing, reporting-currency schedules.
_KPI_LABELS = {
    'capex': 'Gross CAPEX', 'grants': 'Grants', 'net_capex': 'Net initial investment',
    'npv': 'Economic NPV vs BAU', 'financial_npv': 'Financial NPV vs BAU',
    'irr': 'Economic IRR vs BAU', 'financial_irr': 'Financial IRR vs BAU',
    'payback': 'Discounted payback vs BAU', 'lcoe': 'LCOE · PV + BESS',
    'revenue': 'Total revenue', 'opex': 'OPEX', 'ebitda': 'EBITDA',
    'savings': 'OPEX savings vs BAU',
}
_ANNUAL_KPIS = {'revenue', 'opex', 'ebitda', 'savings'}
_BAU_KPIS = {'npv', 'financial_npv', 'irr', 'financial_irr', 'payback', 'savings'}


def financial_kpis(run):
    """Missing means legacy output. An explicit empty selection suppresses KPIs."""
    keys = run.get('financial_kpis', (run.get('project') or {}).get('financial_kpis'))
    if not isinstance(keys, list):
        return None
    return list(dict.fromkeys(k for k in keys if isinstance(k, str) and k in _KPI_LABELS))


def write_financial_kpis(book, keys, schedules, maps=None):
    """Create one cover sheet, referencing each scenario's own annual ledgers."""
    if keys is None or not schedules:
        return
    sections = []
    for index, (info, cf, detail) in enumerate(schedules):
        active = [k for k in keys if (info['has_bau'] or k not in _BAU_KPIS)
                  and (k != 'lcoe' or info['has_pv'])]
        # Keep dependencies and input data intact. Only hide standalone headline
        # metrics, never the annual cash-flow ledger or optimization diagnostics.
        for key in ('npv', 'financial_npv', 'irr', 'financial_irr', 'payback', 'snapshot', 'difference'):
            owner = 'npv' if key in ('snapshot', 'difference') else key
            if key in cf.rows and owner not in active:
                cf.ws.row_dimensions[cf.rows[key]].hidden = True
        links = maps[index] if maps else {}
        for key in ('irr', 'financial_irr'):
            if links and key not in active:
                at = links[key+'_vs_bau'].split('!')[1]
                ws = book['Investment returns']
                ws.row_dimensions[ws[at].row].hidden = True
        if active:
            sections.append((info, cf, detail, links, active))
    if not sections:
        return

    ws = book.create_sheet('Financial KPIs', 0)
    book.active = ws
    for other in book.worksheets:
        other.sheet_view.tabSelected = other is ws
    if book.views:
        book.views[0].firstSheet = 0
    life = max((cf.life for _, cf, _, _, active in sections if _ANNUAL_KPIS.intersection(active)), default=0)
    last = max(6, 3 + life)
    _configure(ws, life, True)
    ws.freeze_panes = 'D3'
    ws.sheet_properties.tabColor = '08786C'
    if len(sections)==1:
        ws.page_setup.fitToHeight = 1
    ws.page_setup.paperSize = ws.PAPERSIZE_A4 if life <= 6 else ws.PAPERSIZE_A3
    for j in range(1, last+1):
        ws.column_dimensions[col(j)].width = {1:2, 2:37, 3:15}.get(j, 21)

    def label(row, column, value, *, fill=None, bold=False, fmt=None):
        c = ws.cell(row, column, value)
        c.font = _font('FFFFFF' if fill else '162F48', bold)
        c.alignment = AMOUNT if fmt else (CENTER if column > 2 else LABEL)
        c.border = ROW_BORDER
        if fill:
            c.fill = fill
        if fmt:
            c.number_format = fmt.replace('[Red]', '')
        ws.row_dimensions[row].height = 23
        return c

    def banner(row, value, fill=BAND):
        ws.merge_cells(start_row=row, start_column=2, end_row=row, end_column=min(last, 10))
        c = label(row, 2, value, fill=fill, bold=True)
        c.data_type = 's'
        return c

    banner(1, 'ENGREEN   /   Financial KPIs').font = Font(name='Calibri',size=15,bold=True,color='FFFFFF')
    ws.row_dimensions[1].height = 30
    banner(2, 'Selected indicators only. Full calculations remain in the supporting sheets.', None)
    accent = PatternFill('solid', fgColor='08675E')
    line = 4
    for info, cf, detail, links, active in sections:
        money = info['currency']
        period = '1 operating year' if cf.life==1 else f'{cf.life} operating years'
        banner(line, f"{info['name']}   ·   {period}   ·   {money}", accent)
        ws.row_dimensions[line].height = 30
        line += 1
        metrics = [k for k in active if k not in _ANNUAL_KPIS]
        annual = [k for k in active if k in _ANNUAL_KPIS]
        if metrics:
            for j, caption in enumerate(['Investment and returns','Unit','Value'], 2):
                label(line, j, caption, fill=BAND, bold=True)
            line += 1
            for key in metrics:
                unit, fmt = money, MONEY
                if key == 'lcoe':
                    ref = detail.link(('result', 'solar_lcoe'))
                    unit, fmt = money+'/kWh', PRICE
                elif key in ('irr','financial_irr'):
                    ref = links.get(key+'_vs_bau') or cf.link(key)
                    unit, fmt = '%', RATE
                elif key == 'net_capex':
                    ref = '-'+cf.link('net')
                else:
                    ref = cf.link('grant' if key=='grants' else key)
                    if key == 'payback':
                        unit, fmt = 'years', COUNT
                label(line, 2, _KPI_LABELS[key])
                label(line, 3, unit)
                label(line, 4, '='+ref, fmt=fmt, bold=True)
                line += 1
        if annual:
            label(line, 2, 'Annual operations', fill=BAND, bold=True)
            label(line, 3, 'Unit', fill=BAND, bold=True)
            for n in range(1, cf.life+1):
                estimated = info['estimated'][n-1]
                label(line, n+3, f'Year {n}'+(' · est.' if estimated else ''), fill=BAND, bold=True)
            line += 1
            for key in annual:
                label(line, 2, _KPI_LABELS[key])
                label(line, 3, money)
                for n in range(1, cf.life+1):
                    if key == 'revenue':
                        ref = cf.link('sales', n)+'+'+cf.link('capacity', n)
                    elif key == 'savings':
                        ref = detail.link(('bau','opex'),n)+'-'+cf.link('opex',n)
                    else:
                        ref = cf.link(key,n)
                    label(line,n+3,'='+ref,fmt=MONEY,bold=key=='ebitda')
                line += 1
        if 'irr' in active or 'financial_irr' in active:
            banner(line,'IRR uses the saved simulation. Rerun after edits. An unavailable or ambiguous return is shown as n.a.',None)
            ws.row_dimensions[line].height=32
            line += 1
        line += 1
    ws.print_area = f'B1:{col(last)}{line-2}'


def export_cash_flow(run):
    """Standalone XLSX. Only the compact annual data are needed, even for a 15-minute study."""
    from annual_reports import export
    return export(run,'finance')


def add_design_dashboard(workbook, run, kpi_schedules, energy):
    """One Pareto design. Link the summary to its own ledgers and optional statement."""
    from openpyxl.chart import LineChart, Reference

    info, cash, detail = kpi_schedules[0]
    cur = info['currency']
    bau = info['has_bau']
    result = run['result']
    statement = run.get('finance_statement')
    active = financial_kpis(run)
    keys = list(_KPI_LABELS) if active is None else active
    navy = '1F4E78'
    band = PatternFill('solid', fgColor=navy)
    pale = PatternFill('solid', fgColor='EAF2F8')
    ws = workbook.create_sheet('Dashboard', 0)
    workbook.active = ws
    for sheet in workbook.worksheets:
        sheet.sheet_view.tabSelected = sheet is ws
        # Keep negative amounts legible in monochrome across all candidate ledgers.
        if sheet.title == 'Service periods':
            continue
        for row in sheet.iter_rows():
            for value in row:
                if '[Red]' in value.number_format:
                    value.number_format = value.number_format.replace('[Red]', '')
    _configure(ws, 1, True)
    ws.freeze_panes = 'A3'
    ws.sheet_properties.tabColor = navy
    ws.page_setup.fitToHeight = 1 if cash.life <= 30 else 0
    ws.sheet_view.zoomScale = 80
    for j, width in enumerate((31, 18, 15, 17, 26, 19, 14, 3, 26, 17, 14), 1):
        ws.column_dimensions[col(j)].width = width

    def cell(row, column, value, fmt=None, header=False):
        c = ws.cell(row, column, value)
        c.font = _font('FFFFFF' if header else '000000', header or bool(fmt))
        c.alignment = AMOUNT if fmt else LABEL
        c.border = ROW_BORDER
        if header:
            c.fill = band
        if fmt:
            c.number_format = fmt.replace('[Red]', '')
        ws.row_dimensions[row].height = 20
        return c

    def banner(row, message, title=False):
        ws.merge_cells(start_row=row, start_column=1, end_row=row, end_column=11)
        c = cell(row, 1, message, header=title)
        c.data_type = 's'
        if title:
            c.font = Font(name='Calibri', size=16, bold=True, color='FFFFFF')
        else:
            c.fill = pale
        ws.row_dimensions[row].height = 31 if title else 24

    def group(column, title, rows):
        for i, label in enumerate([title, 'Value', 'Unit'], column):
            cell(3, i, label, header=True)
        for n, (label, value, unit, fmt) in enumerate(rows, 4):
            cell(n, column, label)
            cell(n, column+1, value if value is not None else 'n.a.', fmt)
            cell(n, column+2, unit)

    banner(1, f"Dashboard    |    {run['design_code']}    |    {info['name']}", True)
    scope = 'Returns compared with BAU.' if bau else 'Project only.'
    duration = '1 operating year' if cash.life == 1 else f'{cash.life} operating years'
    banner(2, f"{duration}    |    {cur}    |    {scope} "
           "Economic returns include the value of unserved energy. Cash flows exclude it.")
    metrics = []
    for key in keys:
        if key in _ANNUAL_KPIS or (key in _BAU_KPIS and not bau) or (key == 'lcoe' and not info['has_pv']):
            continue
        if key == 'lcoe':
            ref, unit, fmt = detail.link(('result', 'solar_lcoe')), cur+'/kWh', PRICE
        elif key == 'net_capex':
            ref, unit, fmt = '-'+cash.link('net'), cur, MONEY
        elif key in ('irr', 'financial_irr'):
            ref, unit, fmt = cash.link(key), '%', RATE
        elif key == 'payback':
            ref, unit, fmt = cash.link(key), 'years', COUNT
        else:
            ref, unit, fmt = cash.link('grant' if key == 'grants' else key), cur, MONEY
        metrics.append((_KPI_LABELS[key], '='+ref, unit, fmt))
    yearly = energy['result']
    first_year = [(label, '='+yearly.link(key, 1), unit, fmt) for label, key, unit, fmt in [
        ('Demand', 'load', 'kWh', MONEY), ('Delivered energy', 'served', 'kWh', MONEY),
        ('PV generation', 'pv', 'kWh', MONEY), ('PV to battery', 'pv_charge', 'kWh', MONEY),
        ('Curtailment', 'curtail', 'kWh', MONEY), ('Energy served', 'energy_pct', '%', RATE)]]
    if metrics:
        group(1, 'Sizing KPIs' if statement else 'Project KPIs', metrics)
    else:
        group(1, 'Study basis', [
            ('Project life', cash.life, 'years', COUNT),
            ('Currency', cur, '', 'General'),
            ('Cash flow basis', 'Project vs BAU' if bau else 'Project', '', 'General')])

    periods = [{'year': n} for n in range(cash.life+1)]
    debt = False
    if statement:
        periods = statement['periods']
        statement_ws = workbook['Financial Statement']
        # A section may have the same title as its subtotal. The latter comes last.
        lines = {c.value: c.row for c in statement_ws['B'] if c.value}

        def link(label, index=0):
            return f"='Financial Statement'!{col(index+4)}{lines[label]}"

        debt = 'DSCR' in lines
        middle = []
        for kpi in statement['kpis']:
            label, unit = kpi['label'], kpi['unit']
            fmt = RATE if unit == '%' else '0.00' if unit else MONEY
            middle.append((label, link(label) if kpi['value'] is not None else None, unit or cur, fmt))
        if debt:
            dscr = next(line['values'] for section in statement['sections']
                        for line in section['lines'] if line['label'] == 'DSCR')
            valid = [(v, p['year']) for v, p in zip(dscr, periods) if v is not None]
            if valid:
                middle.append(('Lowest coverage', min(valid)[1], 'year', COUNT))
        group(5, 'Advanced finance', middle)
    else:
        group(5, 'Energy in year 1', first_year)

    sizes = result.get('total_sizes') or result['sizes']
    checks = [(label, sizes.get(key), unit, MONEY) for key, label, unit in [
        ('pv', 'Installed PV', 'kWp'), ('battery', 'Battery', 'kWh'), ('power', 'Battery PCS', 'kW'),
        ('diesel', 'Generator', 'kW'), ('grid', 'Grid limit', 'kW')]]
    checks.append(('Design constraints', 'Met' if result['feasible'] else 'Review', '', 'General'))
    checks.append(('Simulated years', cash.life-sum(info['estimated']), 'years', COUNT))
    if debt and valid and 'Target DSCR' in lines:
        checks.append(('DSCR covenant', f'=IF({link("Minimum DSCR")[1:]}<{link("Target DSCR")[1:]},"Below target","Met")', '', 'General'))
    group(9, 'Design and checks', checks)

    header = max(14, 6+len(metrics))
    basis = 'Financial Statement snapshot' if statement else 'Cash Flow'
    comparison = 'project minus BAU' if bau else 'project only'
    banner(header-1, f"Annual results    |    Project energy delivered. Monetary flows in {cur}, "
           f"{comparison}, before financing. Figures from the {basis}.")
    labels = ['Period', 'Delivered (MWh)', 'Revenue', 'EBITDA', 'Project cash flow', 'Cumulative cash', 'DSCR' if debt else 'Energy basis']
    for j, label in enumerate(labels, 1):
        cell(header, j, label, header=True)
    ws.row_dimensions[header].height = 29
    for index, period in enumerate(periods):
        year, row = period['year'], header+1+index
        cell(row, 1, year, '0" (estimated)"' if debt and year > 0 and info['estimated'][year-1] else '0')
        if year > 0:
            cell(row, 2, '='+yearly.link('served', year)+'/1000', MONEY)
            if not debt:
                cell(row, 7, '='+yearly.link('basis', year))
        if statement:
            revenue, margin, flow = (link(k, index) for k in ('Revenue', 'EBITDA', 'Project cash flow'))
            if debt and dscr[index] is not None:
                cell(row, 7, link('DSCR', index), '0.00"×"')
        else:
            revenue = '='+detail.link(('result', 'revenue'), year)
            margin = '='+cash.link('ebitda', year)
            if bau:
                revenue += '-'+detail.link(('bau', 'revenue'), year)
                margin += '-'+detail.link(('bau', 'revenue'), year)+'+'+detail.link(('bau', 'opex'), year)
            flow = '='+cash.link('incremental' if bau else 'financial', year)
        if year > 0:
            cell(row, 3, revenue, MONEY)
            cell(row, 4, margin, MONEY)
        cell(row, 5, flow, MONEY)
        cell(row, 6, f'=SUM(E{header+1}:E{row})', MONEY)
    chart = LineChart()
    chart.title = f'Cumulative cash flow ({cur})'
    chart.legend = None
    chart.width, chart.height = 10.4, 7.5
    chart.x_axis.title = 'Year'
    chart.y_axis.numFmt = '#,##0'
    last = header+len(periods)
    chart.add_data(Reference(ws, min_col=6, min_row=header+1, max_row=last))
    chart.set_categories(Reference(ws, min_col=1, min_row=header+1, max_row=last))
    chart.series[0].graphicalProperties.line.solidFill = navy
    ws.add_chart(chart, 'I'+str(header))
    ws.print_area = 'A1:K'+str(max(last, header+12))
