"""One scenario, all economic years. No interval arrays or profile table required."""
import io

import openpyxl
from openpyxl.styles import Alignment
from openpyxl.utils import get_column_letter as col
from openpyxl.workbook.properties import CalcProperties

import cash_flow_report as cf
import currency_inputs
import reports


def energy_sheet(book,run,side):
    result=run[side]
    annual=result['annual']
    life=len(annual)
    title='BAU Energy' if side=='bau' else 'Energy'
    sheet=cf.Schedule(book.create_sheet(title),life,cf.first_year(run),title+' · annual results')
    sheet.note('Scenario · '+str(run['name'])+'  |  '+str(run['inputs']['settings'].get('name') or 'Engreen Energy Studio'))
    shares=cf.year_five_shares(run)
    cf.energy_basis(sheet,annual,shares)
    sheet.note('Annual totals only. Use the dispatch export for interval data from simulated years. '
               'Blue numbers are saved results. Percentage rows are calculated from the annual totals.')
    if any(a['factor']!=1 for a in annual):
        sheet.note('Energy and operating totals are scaled to one year. Demand and fully served hours refer to the profile period.')
    sizes=result.get('total_sizes') or result['sizes']
    sheet.note('Installed capacity  ·  '+'   /   '.join(
        f'{label} {sizes[key]:,.2f} {unit}' for key,label,unit in
        [('pv','PV','kWp'),('battery','BESS','kWh'),('power','PCS','kW'),('diesel','Diesel','kW'),('grid','Grid','kW')]))
    settings=run['inputs']['settings']
    if settings.get('service_enabled') and settings.get('service_scope')=='Priority':
        sheet.note('The time-based service rows refer to priority demand. The share of energy served covers total demand.')
    if side=='result' and settings.get('dispatch_change_year'):
        sheet.note(f"From year {settings['dispatch_change_year']}  ·  Grid available — {settings['later_dispatch_order']}"
                   f"   /   Generator running during outage — {settings['later_outage_dispatch_order']}")
    # Profile names are user text, even when the first character is "=".
    line=sheet.row('profile','Load profile','',fmt='General')
    for year,a in enumerate(annual,1):
        cell=sheet.ws.cell(line,year+4)
        cell.value=str(a['profile'])
        cell.data_type='s'
        cell.alignment=Alignment(horizontal='right',shrink_to_fit=True)

    def physical(key,label,unit='kWh',fmt=cf.MONEY,total=False):
        def value(year):
            if annual[year-1].get('estimated'):
                return sheet.interpolate(key,year)
            return annual[year-1].get(key)
        sheet.row(key,label,unit,value,fmt=fmt,source=True,total=total)

    def fraction(key,label,top,bottom):
        def value(year):
            a,b=sheet.ref(top,year),sheet.ref(bottom,year)
            return f'=IF({b}=0,"n.a.",{a}/{b})'
        sheet.row(key,label,'%',value,fmt=cf.RATE,total=True)

    physical('sample_hours','Profile period','h')
    physical('factor','Annualization factor','×',cf.FACTOR)
    physical('pv_factor','PV output factor','%',cf.RATE)
    if 'demand_factor' in annual[-1]:
        physical('demand_factor','Demand factor after year 5','×',cf.FACTOR)
    sheet.band('Demand and service')
    physical('load','Demand',total=True)
    physical('served','Delivered energy',total=True)
    physical('unserved','Energy not served')
    fraction('energy_pct','Share of demand served','served','load')
    physical('demand_hours','Hours with demand in profile period','h')
    physical('service_hours','Fully served hours in profile period','h')
    fraction('service_pct','Time fully served','service_hours','demand_hours')
    physical('priority','Priority demand')
    physical('priority_unserved','Priority energy not served')
    physical('distribution_losses','Distribution losses')
    if annual[0].get('service'):
        sample=annual[0]['service']
        unit='%' if sample['unit']=='Percent' else 'h'
        rule=sample.get('aggregation','Each period')
        sheet.note(f"Minimum service  ·  {sample['minimum']:g} {unit}   /   {sample['period']}   /   {sample['scope']} load   /   {rule}")
        if rule=='Average':
            sheet.note('The target applies to the sum of hours across the study. Period misses are advisory. Only simulated years have period counts.')
            sheet.row('required_h','Required service hours','h',lambda n:annual[n-1]['service']['required_h'],source=True)
            def pooled_gap(n):
                if n!=life:return None
                served=f'SUM({sheet.ref("service_hours",1)}:{sheet.ref("service_hours",life)})'
                required=f'SUM({sheet.ref("required_h",1)}:{sheet.ref("required_h",life)})'
                return f'=MAX(0,{required}-{served})'
            sheet.row('pooled_gap','Service deficit over entire study','h',pooled_gap,total=True)
        for key,label,unit in [('periods','Periods assessed','periods'),('failed','Periods below target','periods'),
                               ('period_shortfall_h','Sum of individual period deficits','h')]:
            def measured(n):
                row=annual[n-1]
                if row.get('estimated'):return None
                return row['service'].get(key,row['service']['shortfall_h'])
            sheet.row(key,label,unit,measured,source=True)
    sheet.band('Generation, grid and storage')
    for key,label in [
        ('pv','PV generation'),('pv_charge','PV to battery'),('curtail','Curtailed PV'),
        ('grid','Grid purchases'),('export','Grid exports'),('diesel','Diesel generation'),
        ('diesel_to_load','Diesel to load'),('diesel_to_battery','Diesel to battery'),
        ('charge','Battery charge'),('discharge','Battery discharge'),
        ('starting_soc','Opening stored energy'),('ending_soc','Closing stored energy')]:
        physical(key,label)
    if 'pv_clipping' in annual[0]:
        physical('pv_clipping','New PV inverter clipping (before dispatch)')
        sheet.note(f"Fixed inverter for new PV · {settings['pv_inverter_kw']:g} kW AC. PV generation is shown after clipping.")
    if 'grid_to_battery' in annual[0]:
        physical('grid_to_battery','Grid to battery (included in purchases)')
    cf.supply_split(sheet, run, side)
    sheet.row('diesel_yield','Diesel electrical yield','kWh/L',
              lambda n:run['inputs']['years'][n-1]['diesel_yield'],fmt=cf.FACTOR,source=True)
    sheet.row('fuel','Fuel consumption','L',lambda n:f'={sheet.ref("diesel",n)}/{sheet.ref("diesel_yield",n)}')
    if settings['grid_emissions'] or settings['diesel_emissions'] or run['inputs'].get('configuration',{}).get('emissions'):
        for key,label,unit in [('grid_emissions','Grid emission factor','kgCO₂/kWh'),
                               ('diesel_emissions','Diesel emission factor','kgCO₂/L')]:
            sheet.row(key,label,unit,lambda n:settings[key] if n==1 else '='+sheet.ref(key,1),
                      fmt=cf.FACTOR,source=True)
        sheet.row('emissions','Operating emissions','kgCO₂',lambda n:
                  f'={sheet.ref("grid",n)}*{sheet.ref("grid_emissions",n)}+{sheet.ref("fuel",n)}*{sheet.ref("diesel_emissions",n)}',total=True)
        sheet.note('Operating emissions include grid purchases and fuel. A zero factor excludes that source from the calculation.')
    sheet.band('Outages and generator operation')
    physical('blackout_h','Grid unavailable','h')
    physical('diesel_start_events','Generator starts','starts')
    physical('diesel_startup_h','Generator start-up time','h')
    physical('diesel_running_h','Generator running time','h')
    physical('startup_priority_unserved','Unserved priority load at start-up')
    physical('startup_nonpriority_unserved','Other unserved load at start-up')
    physical('max_outage_start_reserve_shortfall_kWh','Largest reserve gap at outage onset')
    sheet.finish()
    return sheet


def link_pcs_quantity(ws,run,energy_ref,power_ref):
    """Keep compact cost reports on the same C-rate relation as sizing."""
    retained=run['result'].get('retained_sizes') or {}
    start=ws.max_row+3
    ws.cell(start,3,'Battery power basis')
    assumptions=[('Battery C-rate (1/h)',run['inputs']['settings']['c_rate']),
                 ('Retained battery capacity (kWh)',retained.get('battery',0)),
                 ('Retained PCS power (kW)',retained.get('power',0))]
    for i,(label,value) in enumerate(assumptions,start+1):
        ws.cell(i,3,label)
        ws.cell(i,5,value).number_format=cf.PRICE
        ws.cell(i,5).font=cf._font('1359BA' if i==start+1 else '101B29')
    ws[power_ref]=f'=MAX(0,({energy_ref}+E{start+2})*E{start+1}-E{start+3})'
    ws[power_ref].font=cf._font('101B29')
    ws[power_ref].number_format=cf.MONEY
    ws[power_ref].comment=openpyxl.comments.Comment('New PCS power follows new plus retained battery capacity at the C-rate, less retained PCS power. Change battery kWh or C-rate.','Engreen')


def preliminary_sheet(ws,run):
    """Only the component amounts are known for preliminary designs."""
    currency=run['inputs']['settings']['base_currency']
    items=run['result']['boq']['items']
    ws['B1']='Engreen  |  '+reports.cost_method_label(run['inputs'],'Component estimate')+' · '+str(run['name'])
    ws['B1'].font=cf._font(cf.NAVY,True)
    ws.merge_cells('B1:G1')
    ws['B2']='Preliminary costs include installation and taxes. No detailed quantities were entered.'
    ws.merge_cells('B2:G2')
    ws.row_dimensions[1].height=26
    for j,label in enumerate(['#','Installed cost','Unit','Quantity','Unit price',f'Total ({currency})'],2):
        c=ws.cell(8,j,label)
        c.fill=cf.BAND
        c.font=cf._font('FFFFFF',True)
    ws.row_dimensions[8].height=24
    assets={}
    base_cells={}
    for i,item in enumerate(items,9):
        unit=item['unit'].split('/')[-1] if '/' in item['unit'] else 'lot'
        for j,v in enumerate([i-8,item['label'],unit,item['quantity'],item['rate'],f'=E{i}*F{i}'],2):
            c=ws.cell(i,j,v)
            c.border=cf.ROW_BORDER
            c.font=cf._font('1359BA' if j in (5,6) else '101B29')
            if j>=5:
                c.number_format=cf.PRICE if j==6 else cf.MONEY
        ws.row_dimensions[i].height=21
        base_cells[item['component']]=(f'E{i}',f'F{i}',f'G{i}')
        if item['component']!='other':
            assets[item['component']]=f"'BoQ'!G{i}"
    last=9+len(items)
    ws[f'C{last}']='Gross initial CAPEX'
    ws[f'G{last}']=f'=SUM(G9:G{last-1})'
    for c in ws[last][1:7]:
        c.font=cf._font('FFFFFF',True)
        c.fill=cf.BAND
    ws[f'G{last}'].number_format=cf.MONEY
    ws.row_dimensions[last].height=24
    budget={}
    if run['result']['boq'].get('capex_lines'):
        reports.write_capex_inputs(ws.parent,run['inputs'])
        ws['B2']='Edit rates and budget inclusion on CAPEX lines. All active costs remain in gross CAPEX.'
        ws['F8']='Base unit price'
        ws['G8']=f'Gross ({currency})'
        ws.column_dimensions['B'].width=14
        ws.column_dimensions['D'].width=17
        ws.column_dimensions['H'].width=20
        reports.write_capex_detail(ws,last+2,run['inputs']['capex_lines'],base_cells,run['inputs']['settings'].get('pv_inverter_kw'))
        budget=reports.capex_budget_refs(ws,last+2,base_cells)
    link_pcs_quantity(ws,run,base_cells['battery'][0],base_cells['power'][0])
    return dict(gross=f"'BoQ'!G{last}",assets=assets,**budget)


def detailed_sheet(ws,run):
    """Reuse the full workbook's line items, subtotals, tax bases and asset split."""
    p,r=run['inputs'],run['result']
    settings=p['settings']
    labels={item[0]:item[2] for group in reports.schema()['groups'].values() for item in group}
    new_sizes=r.get('new_sizes') or r['sizes']
    inputs=[(key,label,new_sizes[key]) for key,label in [
        ('pv','New PV (kWp)'),('battery','New battery (kWh)'),('power','New PCS (kW)'),('diesel','New diesel (kW)')]]
    for key in ('diesel_pf','container_units','fence_length','mv_poles','poles','mv_line','main_line',
                'branch_line','stepup','stepdown','connections','streetlight_spacing','shs','pv_spares',
                'meter_spares','shipping_capacity','logistics','duties','vat','epc'):
        inputs.append((key,labels[key],settings[key]))
    if settings.get('pv_inverter_kw') is not None:
        inputs.append(('pv_inverter_kw','New PV inverter (kW AC)',settings['pv_inverter_kw']))
    ws['B1']='Engreen  |  BoQ · '+str(run['name'])
    ws['C2']='Blue cells contain editable unit prices and assumptions. Quantity inputs start on row 97. Tax rates apply to the cost bases in column F.'
    ws['B96']='Quantity and tax assumptions  ·  New equipment only'
    ws.merge_cells('B96:G96')
    ws['B96'].font=cf._font('FFFFFF',True)
    ws['B96'].fill=cf.BAND
    ws.row_dimensions[96].height=24
    refs={'name':'D4','fx_rate':'1'}
    for i,(key,label,number) in enumerate(inputs,97):
        ws.cell(i,3,label)
        ws.cell(i,4,'%' if key in ('pv_spares','meter_spares','logistics','duties','vat','epc') else '')
        cell=ws.cell(i,5,number)
        cell.font=cf._font('1359BA')
        cell.number_format=cf.PRICE
        cell.border=cf.ROW_BORDER
        refs[key]=cell.coordinate
    rates={int(k):v for k,v in r['boq']['rates'].items()}
    costs=reports.write_boq(ws,1,p,refs,refs,rates=rates)
    link_pcs_quantity(ws,run,refs['battery'],refs['power'])
    ws['D4']=str(settings.get('name') or run['name'])
    ws['D4'].data_type='s'
    # Currency conversion has already been applied to every editable unit price.
    ws.column_dimensions['H'].hidden=True
    ws['F6']='Currency'
    ws['G6']=settings['base_currency']
    ws['C93']='Gross initial CAPEX'
    for i in range(15,91):
        c=ws.cell(i,6)
        if c.data_type=='n' and c.value is not None:
            c.font=cf._font('1359BA')
            c.number_format=cf.PRICE
    return costs


def boq_sheet(book,run,audit):
    ws=book.create_sheet('BoQ')
    cf._configure(ws,1)
    ws.page_setup.orientation='portrait'
    ws.page_setup.paperSize=ws.PAPERSIZE_A4
    ws.print_title_rows='1:9'
    ws.print_title_cols='A:B'
    ws.freeze_panes='E10'
    for letter,width in zip('ABCDEFG',[2,11,58,13,17,20,22]):
        ws.column_dimensions[letter].width=width
    if run['result']['boq'].get('items'):
        costs=preliminary_sheet(ws,run)
        ws.print_title_rows='1:8'
        ws.freeze_panes='E9'
    else:
        costs=detailed_sheet(ws,run)
        ws.unmerge_cells('B5:H5')
        ws['B5']=None
    ws['C5']='Gross initial CAPEX'
    ws['G5']='='+costs['gross'].split('!')[1]
    ws['G5'].number_format=cf.MONEY
    ws['G5'].font=cf._font('087153',True)
    ws['C5'].font=cf._font(cf.NAVY,True)
    ws.row_dimensions[5].height=22
    if audit:
        ws['C7']=f"1 {audit['calculation_currency']} = {audit['reporting_rate']:.8g} {audit['reporting_currency']}"
    limits=reports.budget_limits(costs,run.get('budget_reference') or run.get('case') or {'budget_mode':'None'})
    if limits:
        start=ws.max_row+2
        label='Original budget (comparison only)' if run.get('budget_variant')=='without' else 'Budget before funding'
        reports.header(ws,start,['','',label,'','Limit','Counted','Remaining'])
        for i,(scope,spent,limit) in enumerate(limits,start+1):
            ws.cell(i,3,scope)
            for col,value in enumerate([limit,'='+spent,f'=E{i}-F{i}'],5):
                ws.cell(i,col,value).number_format=cf.MONEY
        ws.cell(i+1,3,'Outside the budget')
        ws.cell(i+1,7,'=G5-('+reports.budget_sum(limits)+')').number_format=cf.MONEY
    last_col='I' if ws.max_column>=9 else 'H' if ws.max_column>=8 and not ws.column_dimensions['H'].hidden else 'G'
    ws.print_area=f'B1:{last_col}{ws.max_row}'
    return costs


def financial_statement_sheet(book,run):
    """Write the displayed Economics snapshot. Its amounts are already in reporting currency."""
    data=run['finance_statement']
    currency=run['inputs']['settings']['base_currency']
    periods=data['periods']
    life=len(run['result']['financial']['years'])
    build=len(periods)-life-1
    if (data.get('errors') or currency!=data['currency'] or build<0
            or [p['year'] for p in periods]!=list(range(-build,life+1))):
        raise ValueError('Recalculate the financial statement with matching currency and years.')
    ws=book.create_sheet('Financial Statement')
    cf._configure(ws,len(periods),True)
    ws.freeze_panes='D3'
    ws.sheet_properties.tabColor='1F4E78'
    last=len(periods)+3
    for j,width in enumerate([2,44,12]+[18]*len(periods),1):
        ws.column_dimensions[col(j)].width=width
    navy=openpyxl.styles.PatternFill('solid',fgColor='1F4E78')
    tint=openpyxl.styles.PatternFill('solid',fgColor='EAF2F8')
    formats={'%':'0.00%','×':'0.00','':'#,##0.00','year':'0'}

    def note(message,title=False):
        i=1 if title else ws.max_row+1
        end=min(12,last)
        ws.merge_cells(start_row=i,start_column=2,end_row=i,end_column=end)
        cell=ws.cell(i,2,message)
        cell.data_type='s'
        cell.alignment=cf.LABEL
        cell.font=cf._font('FFFFFF' if title else '223F54',title)
        if title:cell.fill=navy
        ws.row_dimensions[i].height=(23 if title else 16)*(len(message)//(40+12*(end-2))+1)

    def band(label,unit,values):
        i=ws.max_row+1
        ws.row_dimensions[i].height=8
        i+=1
        for j,value in enumerate([label,unit,*values],2):
            c=ws.cell(i,j,value)
            if isinstance(value,str):c.data_type='s'
            c.font=cf._font('FFFFFF',True)
            c.fill=navy
            c.alignment=cf.LABEL if j==2 else cf.CENTER
        ws.row_dimensions[i].height=23

    def amounts(label,unit,values,total):
        i=ws.max_row+1
        for j,value in enumerate([label,unit or currency,*values],2):
            cell=ws.cell(i,j,value)
            if isinstance(value,str):cell.data_type='s'
            if j>=4:cell.number_format=formats[unit]
            cell.font=cf._font('000000',total)
            cell.border=cf.TOTAL_BORDER if total else cf.ROW_BORDER
            cell.alignment=cf.LABEL if j==2 else cf.CENTER if j==3 else cf.AMOUNT
            if total:cell.fill=tint
        ws.row_dimensions[i].height=20 if total else 18

    note('Financial Statement  |  '+'  |  '.join(str(v) for v in (run.get('design_code'),run['name']) if v),True)
    note(data['description'])
    note('Snapshot from Economics at export. Editing other sheets does not update these figures.')
    for message in data['notices']:note(message)
    band('Investment returns','Unit',['Value'])
    for metric in data['kpis']:
        amounts(metric['label'],metric['unit'],[metric['value']],False)
    calendar=cf.first_year(run)
    for section in data['sections']:
        band(section['name'],'Unit',[period['label'] for period in periods])
        if calendar:
            amounts('Calendar year','year',[calendar-1+period['year'] for period in periods],False)
        for line in section['lines']:
            if len(line['values'])!=len(periods):
                raise ValueError('The financial statement is missing an annual value.')
            amounts(line['label'],line['unit'],line['values'],line['total'])
        note(section['note'])
    ws.print_area=f'B1:{col(last)}{ws.max_row}'


def export(run,kind):
    if kind not in ('energy','boq','combined','finance'):
        raise ValueError('Choose an energy, BoQ, financial or combined annual report.')
    if not run.get('inputs') or not run.get('result',{}).get('financial'):
        raise ValueError('Run the selected scenario before exporting cash flows.')
    # Preserve saved results, avoid currency conversion of the same inputs twice.
    wrapper={'project':{'settings':dict(run['inputs']['settings'])},'results':[run]}
    report=currency_inputs.report_result(wrapper) if kind!='energy' else wrapper
    run=report['results'][0]
    audit=report.get('_reporting_currency_audit')
    workbook=openpyxl.Workbook()
    workbook.remove(workbook.active)
    workbook.calculation=CalcProperties(calcMode='auto',fullCalcOnLoad=True,forceFullCalc=True)
    energy={}
    if kind in ('energy','combined'):
        for side in ('result','bau'):
            if run.get(side):
                energy[side]=energy_sheet(workbook,run,side)
        reports.service_periods_sheet(workbook,run)
    show_costs=kind in ('boq','combined') or (kind=='finance' and run['result']['boq'].get('capex_lines'))
    costs=boq_sheet(workbook,run,audit) if show_costs else None
    if kind in ('finance','combined'):
        kpi_schedules=[]
        cash_flow=cf.add_cash_flow(workbook,run,energy=energy,investment=costs,kpi_schedules=kpi_schedules)
        if kind=='finance':workbook.active=cash_flow
        if audit:
            ws=workbook['CF Inputs']
            ws.append([None,'Calculation currency',audit['calculation_currency']])
            ws.append([None,'Display currency',audit['reporting_currency']])
            ws.append([None,'Display units per calculation unit',audit['reporting_rate']])
            ws.print_area=f'B1:{col(ws.max_column)}{ws.max_row}'
        cf.write_financial_kpis(workbook,cf.financial_kpis(run),kpi_schedules)
        if kind=='combined' and run.get('finance_statement'):
            financial_statement_sheet(workbook,run)
        if kind=='combined' and run.get('design_code'):
            cf.add_design_dashboard(workbook,run,kpi_schedules,energy)
    stream=io.BytesIO()
    workbook.save(stream)
    return stream.getvalue()
