"""Three Excel output sheets with native formulas and editable native charts.
Generated from the same resolved inputs used by the numerical engine.
"""
import io,copy,json,re,textwrap,math
import openpyxl
import demand,cash_flow_report
from collections import Counter
from openpyxl.styles import Font,PatternFill,Alignment,Border,Side
from openpyxl.chart import LineChart,BarChart,Reference
from openpyxl.workbook.properties import CalcProperties
from openpyxl.utils import get_column_letter as L
from openpyxl.worksheet.datavalidation import DataValidation
from openpyxl.worksheet.pagebreak import Break
from model import KEYS,YEAR_KEYS,SUBTOTALS,BOQ_ASSET_ROWS
from project_io import (schema,PROFILE_FIELDS,COMP_FIELDS,CASE_FIELDS,CAPEX_FIELDS,
                        FACTOR_COLUMNS,FACTOR_TITLE,factor_label,factor_base)
import system_config,investment,sizing_search,existing_assets,currency_inputs

BLUE='DCEAF7';GREEN='DDEEDB';YELLOW='FFF1B8'
OPTIONAL_OPERATING_DEFAULTS={'initial_soc_mode':'Fixed percentage','annual_state_mode':'Continuous','reserve_design_enforced':False,'reserve_extra_power_kW':0,'reserve_coverage_pct':100,'bau_power_mode':'Follow project','bau_c_rate':.5}
def setting_value(p,key):return p['settings'].get(key,OPTIONAL_OPERATING_DEFAULTS[key]) if key in OPTIONAL_OPERATING_DEFAULTS else p['settings'][key]
def refs():return {r[0]:f"'{name}'!$B${i+7}" for name,rows in schema()['groups'].items() for i,r in enumerate(rows)}
def cell(w,r,c,v):w.cell(r,c,v)
def header(w,r,labels):
    for c,v in enumerate(labels,1):
        x=w.cell(r,c,v);x.font=Font(name='Calibri',bold=True,color='000000');x.fill=PatternFill('solid',fgColor=BLUE);x.alignment=Alignment(wrap_text=True)
    w.row_dimensions[r].height=30

def save_input_metadata(w,p):
    """Preserve import provenance without exceeding Excel's cell text limit."""
    if 'Import metadata' in w.sheetnames:del w['Import metadata']
    sources=json.dumps(p.get('sources',[]),default=str,ensure_ascii=True)
    w['Methodology']['A42']='Sources saved with run'
    metadata={}
    from project_io import CHARGING_KEYS
    charging={k:p['settings'][k] for k in CHARGING_KEYS if k in p.get('settings',{})}
    if charging:metadata['charging']=charging
    if 'financial_kpis' in p:metadata['financial_kpis']=p['financial_kpis']
    if 'boq_budget' in p:metadata['boq_budget']=p['boq_budget']
    # Reimport the editable lines as a priced snapshot. Relinking an old
    # procurement draft would overwrite changes made in this workbook.
    snapshot=p.get('boq_link',p.get('boq_snapshot'))
    if snapshot in ('full','extras'):metadata['boq_snapshot']=snapshot
    if len(sources)<=30000:w['Methodology']['B42']=sources
    else:
        w['Methodology']['B42']=json.dumps([dict(kind='Extended source record',sheet='Import metadata')])
        metadata['sources']=p.get('sources',[])
    if p.get('reference_import') is not None:metadata['reference_import']=p['reference_import']
    if p.get('grand_total') is not None:metadata['grand_total']=p['grand_total']
    if p.get('_currency_conversion',p.get('currency_conversion_audit')) is not None:metadata['currency_conversion_audit']=p.get('_currency_conversion',p.get('currency_conversion_audit'))
    if not metadata:return
    sheet=w.create_sheet('Import metadata');sheet['A1']='Engreen input metadata v1'
    sheet['A2']='Source provenance for reimport. These records do not override the editable calculation inputs. Do not edit individual JSON fragments.'
    sheet.merge_cells('A2:C2');sheet['A2'].alignment=Alignment(wrap_text=True);sheet.row_dimensions[2].height=44
    header(sheet,4,['Record','Part','JSON fragment'])
    for key,value in metadata.items():
        raw=json.dumps(value,default=str,ensure_ascii=True)
        for index,start in enumerate(range(0,len(raw),30000),1):
            sheet.append([key,index,raw[start:start+30000]])
            sheet.cell(sheet.max_row,3).data_type='s'
    for col,width in [('A',25),('B',10),('C',100)]:sheet.column_dimensions[col].width=width
    sheet.freeze_panes='C5'

def write_capex_inputs(w,p):
    """Store original lines once, including disabled drafts, for editing and reimport."""
    if 'CAPEX lines' in w.sheetnames:del w['CAPEX lines']
    lines=p.get('capex_lines')
    if not lines:return
    ws=w.create_sheet('CAPEX lines')
    ws['A1']='Engreen CAPEX lines v2'
    ws['A1'].font=Font(bold=True,color='163B58',size=14)
    ws.merge_cells('A1:J1')
    ws['A2']=('Green cells update all scenarios. Unit prices follow new capacity. Enter 5 for 5%. '
              'Choose No under Include in budget to keep the cost in gross CAPEX and cash flows but exclude it from the spending limit. '
              'Separate limits cover only PV and BESS + PCS. Change the structure or enabled status in Engreen and rerun. '
              +('BoQ rows reimport as editable prices, independent of the original workbook. Percentage bases use the references in column J.'
                if any(line.get('boq_row') for line in lines) else 'Manual percentages use the subtotal before percentage charges.'))
    ws.merge_cells('A2:J3')
    ws['A2'].alignment=Alignment(wrap_text=True,vertical='center')
    ws.row_dimensions[2].height=48
    header(ws,4,['Description','Component','Basis','Fixed quantity',f'Rate ({p["settings"]["base_currency"]} or %)','Enabled','Reference','Include in budget','BoQ row','BoQ percentage base'])
    for col,width in zip('ABCDEFGHIJ',[44,17,16,18,21,13,29,20,13,28]):ws.column_dimensions[col].width=width
    for i,line in enumerate(lines,5):
        for j,field in enumerate(CAPEX_FIELDS,1):
            value=line.get(field)
            if field=='include_in_budget':
                value=('Yes' if value else 'No') if value is not None else 'Yes (default)'
            if field=='boq_basis' and value is not None:value=json.dumps(value,separators=(',',':'))
            cell=ws.cell(i,j,value)
            if isinstance(value,str):cell.data_type='s'
            if field=='include_in_budget' and line.get('enabled'):cell.fill=PatternFill('solid',fgColor=GREEN)
            if field in ('quantity','rate'):
                cell.number_format=';;;' if field=='quantity' and line.get('basis')!='fixed' else '#,##0.00####'
                if line.get('enabled') and (field=='rate' or line.get('basis')=='fixed'):
                    cell.fill=PatternFill('solid',fgColor=GREEN)
        ws.cell(i,1).alignment=Alignment(wrap_text=True,vertical='center')
        ws.row_dimensions[i].height=30
    nonnegative=DataValidation(type='decimal',operator='greaterThanOrEqual',formula1=0,allow_blank=False)
    nonnegative.showErrorMessage=True
    nonnegative.error='Enter a non-negative quantity or rate.'
    ws.add_data_validation(nonnegative)
    nonnegative.add(f'D5:E{ws.max_row}')
    include=DataValidation(type='list',formula1='"Yes,No,Yes (default)"',allow_blank=False)
    include.showErrorMessage=True
    include.error='Choose Yes or No.'
    ws.add_data_validation(include)
    include.add(f'H5:H{ws.max_row}')
    ws.freeze_panes='B5'
    ws.sheet_view.showGridLines=False
    ws.sheet_properties.pageSetUpPr.fitToPage=True
    ws.page_setup.orientation='landscape'
    ws.page_setup.fitToWidth=1
    ws.page_setup.fitToHeight=0
    ws.print_title_rows='1:4'


def has_component_factors(p):
    return any(key in year for year in p['years'] for key in FACTOR_COLUMNS)

def write_component_factors(ws,p):
    if not has_component_factors(p):return
    ws['AA5']=FACTOR_TITLE
    ws['AA5'].font=Font(bold=True,color='163B58')
    ws['AB5']='Green values replace the annual factor. Blue cells follow columns U and V. Clear a value to use the annual factor. A zero suppresses that cost.'
    ws.merge_cells('AB5:AJ5')
    positive=DataValidation(type='decimal',operator='greaterThanOrEqual',formula1=0,allow_blank=True)
    positive.showErrorMessage=True
    positive.error='Enter a multiplier of zero or more, or clear it to use the annual factor.'
    ws.add_data_validation(positive)
    positive.add(f'AA7:AJ{6+len(p["years"])}')
    for key,col in FACTOR_COLUMNS.items():
        label=ws.cell(6,col,factor_label(key))
        label._style=copy.copy(ws['U6']._style)
        label.alignment=Alignment(wrap_text=True,vertical='center')
        ws.column_dimensions[L(col)].width=26
        for i,y in enumerate(p['years'],7):
            cell=ws.cell(i,col,y.get(key,'='+factor_base(key,i)))
            cell.fill=PatternFill('solid',fgColor=GREEN if key in y else BLUE)
            cell.number_format='0.00##'

def fill_inputs(w,p):
    write_capex_inputs(w,p)
    method=w['Methodology']
    method['A23']='LCOE · PV + BESS'
    method['B23']='[New PV, BESS and PCS CAPEX + SUM((direct O&M + replacements − residual) × DF)] / SUM((PV generation − curtailment) × DF).'
    method['C23']='Gross costs before grants. Retained assets contribute future costs only. Includes exports and PV to storage once. Excludes grid and diesel costs.'
    method['D23']='lcoe.calculate'
    method.row_dimensions[23].height=65
    # Store multiple goals as editable rows, not as an ambiguous scalar setting.
    if 'Objective selection' in w.sheetnames:del w['Objective selection']
    goals=p['settings'].get('pareto_objectives')
    if isinstance(goals,list) or p['settings'].get('objective')=='Multi-objective':
        objective_sheet=w.create_sheet('Objective selection')
        objective_sheet['A1']='Engreen objective selection v1'
        objective_sheet['A2']='Choose two or three distinct objectives when Multi-objective is selected in the project settings. This selection is preserved when the workbook is reopened on the site; rerun optimization after changes.'
        objective_sheet.merge_cells('A2:D2');objective_sheet['A2'].alignment=Alignment(wrap_text=True);objective_sheet.row_dimensions[2].height=44
        header(objective_sheet,4,['Order','Objective'])
        for index in range(3):
            objective_sheet.cell(index+5,1,index+1)
            objective_sheet.cell(index+5,2,goals[index] if isinstance(goals,list) and index<len(goals) else None)
            objective_sheet.cell(index+5,2).fill=PatternFill('solid',fgColor=GREEN)
        allowed=DataValidation(type='list',formula1='"Max NPV,Max IRR,Min LCOE,Max load served,Min CO2"',allow_blank=True)
        allowed.showErrorMessage=True;allowed.error='Choose a listed objective, with no duplicates.';objective_sheet.add_data_validation(allowed);allowed.add('B5:B7')
        for column,width in [('A',14),('B',32),('C',24),('D',24)]:objective_sheet.column_dimensions[column].width=width
        objective_sheet.freeze_panes='B5'
        objective_sheet['A9']='Min LCOE applies only to PV and battery storage. See Methodology, row 23.'
        objective_sheet.merge_cells('A9:D9')
    if 'System setup' in w.sheetnames:del w['System setup']
    if p.get('configuration'):
        setup=w.create_sheet('System setup',0);setup.cell(1,1,'Engreen | Included components and optional study details')
        setup.merge_cells('A1:E1');setup.cell(2,1,'FALSE excludes the item from sizing, dispatch and costs. Rerun after changing these selections. Inactive calculation inputs are shown as neutral values elsewhere.')
        setup.merge_cells('A2:E2');setup['A2'].alignment=Alignment(wrap_text=True);setup.row_dimensions[2].height=44
        header(setup,4,['Selection','Included','Scope','Key','Meaning'])
        for scope,label in [('components','Project'),('bau_components','BAU')]:
            for k,name in [('pv','Solar PV'),('battery','BESS'),('diesel','Diesel generator')]:setup.append([label+' · '+name,p['configuration'][scope][k],scope,k,'BAU selections apply only when the BAU comparison is enabled.' if scope=='bau_components' else 'Included equipment; prices and sizes must be entered explicitly.'])
        for f in system_config.RULES['features']:setup.append([f['label'],p['configuration'][f['key']],'feature',f['key'],f['help']])
        if 'distribution_losses' in p['configuration']:
            setup.append(['Distribution losses',p['configuration']['distribution_losses'],'feature','distribution_losses',
                          'Apply the distribution loss ratio to demand after the load margin. Network infrastructure costs are separate.'])
        choice=DataValidation(type='list',formula1='"TRUE,FALSE"',allow_blank=False);choice.showErrorMessage=True;setup.add_data_validation(choice);choice.add(f'B5:B{setup.max_row}')
        for col,width in [('A',34),('B',14),('C',24),('D',25),('E',78)]:setup.column_dimensions[col].width=width
        for row in setup.iter_rows(min_row=5):row[1].fill=PatternFill('solid',fgColor=GREEN);row[4].alignment=Alignment(wrap_text=True)
        setup.freeze_panes='C5'
    if 'Profile patterns' in w.sheetnames:del w['Profile patterns']
    if p.get('profile_patterns'):
        pattern=w.create_sheet('Profile patterns')
        pattern.cell(1,1,'Original supplied patterns. Expanded timestamps and values used by the run are in Profiles. Repetition settings are recorded in Methodology sources.')
        pattern.merge_cells('A1:K1');pattern['A1'].alignment=Alignment(wrap_text=True);pattern.row_dimensions[1].height=44
        header(pattern,2,PROFILE_FIELDS+['Prior profile treatment'])
        for saved in p['profile_patterns']:
            for row in saved['rows']:pattern.append([row.get(k) for k in PROFILE_FIELDS]+[saved['period_mode_before']])
        pattern.freeze_panes='C3'
        for i in range(1,12):pattern.column_dimensions[L(i)].width=24 if i in [2,11] else 21
    for name,width in [('Years',len(YEAR_KEYS)),('Scenarios',len(CASE_FIELDS)),('Profiles',len(PROFILE_FIELDS))]:
        for row in w[name].iter_rows(min_row=7,max_col=width):
            for x in row:x.value=None
    for name,rows in schema()['groups'].items():
        if name not in w.sheetnames:
            sheet=w.create_sheet(name);sheet.cell(1,1,name);header(sheet,6,['Input','Value','Unit','Explanation','','Key']);sheet.freeze_panes='B7'
            for col,width in [('A',42),('B',27),('C',22),('D',85),('F',40)]:sheet.column_dimensions[col].width=width
        # Append to the export only. Existing workbook coordinates are stable
        # and a legacy project without a precision field retains Quick sizing.
        if name=='GA' and p['settings'].get('optimization_precision'):
            rows=[*rows,['optimization_precision',None,'Optimization precision','choice','Quick projects a reference year. Standard checks a shortlist and its neighbours. Detailed uses the project schedule for every evaluated candidate.',['Quick','Standard','Detailed']]]
        w[name].data_validations.dataValidation=[]
        for i,row in enumerate(rows,7):
            for c,v in enumerate([row[2],setting_value(p,row[0]),row[3],row[4],None,row[0]],1):w[name].cell(i,c,v)
            w[name].cell(i,2).fill=PatternFill('solid',fgColor=GREEN)
            if len(row)>5 or row[3]=='bool':
                options=row[5] if len(row)>5 else ['TRUE','FALSE']
                dv=DataValidation(type='list',formula1='"'+','.join(str(v) for v in options)+'"',allow_blank=False);dv.showErrorMessage=True
                w[name].add_data_validation(dv);dv.add(w[name].cell(i,2))
    for name,key in [('Components','components'),('BAU','bau_components')]:
        for i,k in enumerate(KEYS,7):
            for j,f in enumerate(COMP_FIELDS,1):w[name].cell(i,j,p[key][k][f])
    # These cells are derived quantities. Component costs and lifecycle inputs
    # still belong to PCS independently of its capacity rule.
    for column in ('B','C','D'):
        out=w['Components'][column+'9']
        out.value=f'={column}8*{refs()["c_rate"]}'
        out.fill=PatternFill('solid',fgColor=BLUE)
        out.comment=openpyxl.comments.Comment('Calculated from battery energy and the project C-rate. Change the kWh or C-rate input to change power.','Engreen')
    w['Components']['E9']=False
    w['Components']['E9'].fill=PatternFill('solid',fgColor=BLUE)
    w['BAU']['B15']=p.get('bau_initial_capex',0)
    for i,y in enumerate(p['years'],7):
        for j,k in enumerate(YEAR_KEYS,1):w['Years'].cell(i,j,y[k])
    write_component_factors(w['Years'],p)
    for i,row in enumerate(p['profiles'],7):
        row['_row']=i
        for j,k in enumerate(PROFILE_FIELDS,1):w['Profiles'].cell(i,j,row.get(k))
    for i,item in enumerate(schema()['boq_items'],7):
        if item['row'] not in [75,76]:w['BoQ rates'].cell(i,5,p['boq_rates'][str(item['row'])])
    w['Scenarios']['H6']='Run without budget'
    w['Scenarios']['H6']._style=copy.copy(w['Scenarios']['G6']._style)
    w['Scenarios'].column_dimensions['H'].width=26
    for i,c in enumerate(p['scenarios'],7):
        for j,k in enumerate(CASE_FIELDS,1):w['Scenarios'].cell(i,j,c[k])
        w['Scenarios'].cell(i,8,c.get('run_without_budget') is True)
    if 'Scenario changes' in w.sheetnames:del w['Scenario changes']
    changes=[(c['name'],x['target'],x['value']) for c in p['scenarios'] for x in c.get('changes',[])]
    if changes:
        out=w.create_sheet('Scenario changes');header(out,1,['Scenario','Variable','Value'])
        for scenario,target,value in changes:out.append([scenario,target,json.dumps(value) if target=='settings.pareto_objectives' and isinstance(value,list) else value])
        for col,width in [('A',30),('B',48),('C',30)]:out.column_dimensions[col].width=width

def scenario_input_refs(ws,p,name):
    """One flat, visible resolved input record per scenario, linked by formulas."""
    mapping={};R={};start=ws.max_row+2
    ws.cell(start,1,name);header(ws,start+1,['Source sheet','Parameter','Selected value','Unit / reference'])
    row=start+2
    def add(sheet,address,label,value,unit=''):
        nonlocal row
        ws.cell(row,1,sheet);ws.cell(row,2,label);ws.cell(row,3,value);ws.cell(row,4,unit);ws.cell(row,3).fill=PatternFill('solid',fgColor=BLUE)
        ref=f"'Scenario inputs'!$C${row}";mapping[(sheet,address)]=ref;row+=1;return ref
    R['pv_degradation_pct']=add('Operating life','B2','Annual PV degradation',p['settings'].get('pv_degradation_pct',0),'%')
    if p['settings'].get('pv_inverter_kw') is not None:
        R['pv_inverter_kw']=add('Operating life',f'B{2+demand.OPTIONS.index("pv_inverter_kw")}','New PV inverter',p['settings']['pv_inverter_kw'],'kW AC')
    R['post_growth_pct']=add('Operating life',f'B{demand.GROWTH_ROW}','Annual demand growth after year 5',p['settings'].get('post_growth_pct',0),'%')
    R['diesel_min_start_pct']=add('Operating life',f'B{demand.DIESEL_START_ROW}','Minimum diesel start load',p['settings'].get('diesel_min_start_pct',0),'%')
    for key,label,default in [('service_aggregation','Service rule','Each period'),('pv_loss_allocation','Annual PV loss allocation','End points')]:
        add('Operating life',f'B{2+demand.OPTIONS.index(key)}',label,p['settings'].get(key,default),'Rerun after edits')
    for sheet,fields in schema()['groups'].items():
        for i,f in enumerate(fields,7):R[f[0]]=add(sheet,f'B{i}',f[2],setting_value(p,f[0]),f[3])
    previous=None;previous_demand=None
    detailed=has_component_factors(p)
    for i,y in enumerate(p['years'],7):
        multiplier=1 if not previous else f'={previous}*(1-{R["pv_degradation_pct"]}/100)'
        previous=add('Years',f'Y{i}',f'Year {y["year"]} · PV output factor',multiplier)
        growth=1 if y['year']<=5 or not p['settings'].get('growth_enabled') else f'={previous_demand}*(1+{R["post_growth_pct"]}/100)'
        previous_demand=add('Years',f'Z{i}',f'Year {y["year"]} · demand factor',growth)
        add('Years',f'X{i}',f'Year {y["year"]} · retail price multiplier',y.get('revenue_multiplier',1))
        for j,k in enumerate(YEAR_KEYS,1):add('Years',f'{L(j)}{i}',f'Year {y["year"]} · {k}',y[k])
        if detailed:
            for key,col in FACTOR_COLUMNS.items():
                value=y.get(key,'='+mapping[('Years',factor_base(key,i))])
                add('Years',f'{L(col)}{i}',f'Year {y["year"]} · {factor_label(key)}',value,'×')
    for sheet,key in [('Components','components'),('BAU','bau_components')]:
        for i,k in enumerate(KEYS,7):
            for j,f in enumerate(COMP_FIELDS,1):
                value=p[key][k][f]
                if sheet=='Components' and k=='power':
                    if f in ('fixed','min','max'):value='='+mapping[(sheet,f'{L(j)}8')]+'*'+R['c_rate']
                    elif f=='optimize':value=False
                add(sheet,f'{L(j)}{i}',k+' · '+f,value)
    add('BAU','B15','Initial CAPEX',p.get('bau_initial_capex',0))
    rate_refs={}
    for i,item in enumerate(schema()['boq_items'],7):rate_refs[item['row']]=add('BoQ rates',f'E{i}',item['label'],p['boq_rates'][str(item['row'])],item['unit'])
    for rowno,source in [(75,21),(76,65)]:
        address=rate_refs[rowno].split('!')[1].replace('$','');ws[address]='='+rate_refs[source]
    pattern=re.compile(r"(?:'([^']+)'|([A-Za-z][A-Za-z ]*))!(\$?[A-Z]{1,3}\$?\d+)")
    def fix(formula):
        return pattern.sub(lambda m:mapping.get((m[1] or m[2],m[3].replace('$','')),m[0]),formula)
    return R,fix

def boq_row(start,row):
    # Place the additional PCS item before the generation subtotal. Logical
    # item IDs stay unchanged, including all tax and Business Plan references.
    return start-1+{29:30,30:29}.get(row,row)

def format_boq(ws,start,p,R):
    """Use the ADV section hierarchy and seven-column quantity/cost layout."""
    at=lambda r:boq_row(start,r)
    line=Side(style='thin',color='D5E2DA')
    money='#,##0.00;[Red](#,##0.00);0.00'
    for row in ws.iter_rows(min_row=start,max_row=at(93),min_col=2,max_col=8):
        for c in row:
            c.font=Font(name='Calibri',size=11,color='000000')
            c.alignment=Alignment(vertical='center',horizontal='left' if c.column<=4 else 'right',wrap_text=c.column==3)
            if c.value is not None:
                c.border=Border(bottom=line)
                if c.column>=5:c.number_format=money
        if row[1].value is not None:
            lines=len(textwrap.wrap(str(row[1].value),width=68))
            ws.row_dimensions[row[0].row].height=max(19,15*lines+6)
    for r in [1,2]:
        first='B' if r==1 else 'C'
        ws.merge_cells(f'{first}{at(r)}:H{at(r)}')
    ws.cell(at(1),2).font=Font(name='Calibri',size=17,bold=True,color='17563F')
    ws.row_dimensions[at(1)].height=29
    ws.cell(at(2),3).alignment=Alignment(wrap_text=True,vertical='center')
    ws.row_dimensions[at(2)].height=31
    ws.cell(at(4),3,'Project:');ws.cell(at(4),4,'='+R['name'])
    ws.merge_cells(f'D{at(4)}:H{at(4)}')
    ws.cell(at(5),2,'BILL OF QUANTITIES');ws.merge_cells(f'B{at(5)}:H{at(5)}')
    ws.cell(at(5),2).font=Font(name='Calibri',size=14,bold=True,color='17563F')
    ws.row_dimensions[at(5)].height=24
    ws.cell(at(6),6,'Cross rate:');ws.cell(at(6),7,p['settings']['display_currency']+'/'+p['settings']['base_currency'])
    ws.cell(at(6),8,'='+R['fx_rate']);ws.cell(at(6),8).number_format='0.000000'
    for col,label in enumerate(['#','Description','Un','Qty.','Rate',f"Total ({p['settings']['base_currency']})",f"Total ({p['settings']['display_currency']})"],2):
        c=ws.cell(at(8),col,label);c.font=Font(name='Calibri',size=11,bold=True,color='FFFFFF')
        c.fill=PatternFill('solid',fgColor='217B63');c.alignment=Alignment(wrap_text=True,vertical='center')
        ws.merge_cells(start_row=at(8),end_row=at(9),start_column=col,end_column=col)
    ws.row_dimensions[at(8)].height=20;ws.row_dimensions[at(9)].height=15
    sections=[(11,'A','POWER PLANT'),(13,'A.1','DESIGN'),(19,'A.2','GENERATION SYSTEM'),(31,'A.3','PLANT FACILITIES'),
              (40,'B','DISTRIBUTION'),(42,'B.1','PLANNING'),(48,'B.2','DISTRIBUTION NETWORK'),(62,'B.3','LAST-MILE CONNECTIONS'),
              (72,'C','OPERATIONS'),(74,'C.1','Spare Parts'),(80,'C.2','Commissioning'),(85,'D','LOGISTICS and TAXES')]
    for r,code,label in sections:
        ws.cell(at(r),2,code);ws.cell(at(r),3,label);ws.merge_cells(f'C{at(r)}:H{at(r)}')
        for row in ws.iter_rows(min_row=at(r),max_row=at(r),min_col=2,max_col=8):
            for c in row:
                c.fill=PatternFill('solid',fgColor='DDEDE4' if '.' not in code else 'EDF5F0')
                c.font=Font(name='Calibri',size=11,bold=True,color='17563F')
        ws.row_dimensions[at(r)].height=23
    for r,label in [(17,'Design'),(29,'Generation System'),(38,'Plant Facilities'),(46,'Planning'),(60,'Distribution Network'),(70,'Last-mile connections'),(78,'Spare parts'),(83,'Commissioning'),(91,'Logistics and Taxes')]:
        ws.cell(at(r),3,'Sub-Total '+label);ws.merge_cells(f'C{at(r)}:F{at(r)}')
        for row in ws.iter_rows(min_row=at(r),max_row=at(r),min_col=2,max_col=8):
            for c in row:
                c.font=Font(name='Calibri',size=11,bold=True,italic=True,color='17563F')
                c.fill=PatternFill('solid',fgColor='F0F6F2')
        ws.row_dimensions[at(r)].height=22
    for r,code,label in [(87,'D.1.2','Logistics'),(88,'D.1.3','Import duties'),(89,'D.1.4','VAT'),(90,'D.1.5','EPC Mark-up')]:
        ws.cell(at(r),2,code);ws.cell(at(r),3,label);ws.cell(at(r),4,'%');ws.cell(at(r),5).number_format='0.0%'
    ws.merge_cells(f'C{at(93)}:F{at(93)}')
    for row in ws.iter_rows(min_row=at(93),max_row=at(93),min_col=2,max_col=8):
        for c in row:
            c.font=Font(name='Calibri',size=12,bold=True,color='FFFFFF');c.fill=PatternFill('solid',fgColor='217B63')
    ws.row_dimensions[at(93)].height=27
    if start>1:ws.row_breaks.append(Break(id=start-1))

def inverter_ref(ws,p,R,baseline=False):
    """The AC rating is a fixed input, independent of the selected DC size."""
    value=p.get('settings',{}).get('pv_inverter_kw')
    if baseline or value is None:return None
    if 'pv_inverter_kw' in R:return R['pv_inverter_kw']
    if 'Operating life' in ws.parent.sheetnames:
        return f"'Operating life'!$B${2+demand.OPTIONS.index('pv_inverter_kw')}"
    return str(float(value))


def write_boq(ws,start,p,size_refs,R,*,rates=None,baseline=False):
    """Keep canonical item IDs while presenting the reference BoQ hierarchy."""
    at=lambda r:boq_row(start,r);C=lambda col,r:f'{col}{at(r)}';cost=lambda r:f"'BoQ'!G{at(r)}";q={}
    for i,item in enumerate(schema()['boq_items'],7):
        r=item['row'];q[r]='1';ws.cell(at(r),2,item['code']);ws.cell(at(r),4,item['unit'])
        label={75:'Photovoltaic spare modules',76:'Spare smart meters'}.get(r,item['label'])
        ws.cell(at(r),3,label)
        if rates is None:
            ws.cell(at(r),6,f"='BoQ rates'!E{i}")
        else:
            rate={75:'='+C('F',21),76:'='+C('F',65)}.get(r,rates[r])
            ws.cell(at(r),6,rate)
    q.update({21:size_refs['pv'],22:C('E',21),23:C('E',21),25:size_refs['battery'],26:R['container_units'],28:f"{size_refs['diesel']}/{R['diesel_pf']}",30:size_refs['power'],34:R['fence_length'],50:R['mv_poles'],51:R['poles'],52:R['mv_line'],53:R['main_line'],54:R['branch_line'],55:R['stepup'],56:R['stepdown'],57:C('E',50),58:C('E',51),59:f"{C('E',53)}+{C('E',54)}+{C('E',52)}",64:R['connections'],65:C('E',64),67:C('E',64),68:f"{C('E',53)}/{R['streetlight_spacing']}",69:R['shs'],75:f"{C('E',21)}*{R['pv_spares']}/100",76:f"ROUND({C('E',64)}*{R['meter_spares']}/100,0)",86:f"1+ROUND({C('E',21)}/{R['shipping_capacity']},0)"})
    ac=inverter_ref(ws,p,R,baseline)
    if ac:q[23]=f'IF({C("E",21)}>0,IF({ac}>0,{ac},{C("E",21)}),0)'
    for r,formula in q.items():ws.cell(at(r),5,'='+formula);ws.cell(at(r),7,f'={C("E",r)}*{C("F",r)}');ws.cell(at(r),8,f'={C("G",r)}*{R["fx_rate"]}')
    if 'configuration' in p:ws.cell(at(24),5,f'=IF({size_refs["battery"]}>0,1,0)')
    for r,parts in SUBTOTALS.items():
        ws.cell(at(r),3,{17:'Design',29:'Generation system',38:'Plant facilities',46:'Distribution planning',60:'Distribution network',70:'Last-mile connections',78:'Spare parts',83:'Commissioning',91:'Logistics and taxes'}[r]);ws.cell(at(r),7,'='+'+'.join(C('G',x) for x in parts));ws.cell(at(r),8,f'={C("G",r)}*{R["fx_rate"]}')
    bases={87:[83,78,70,60,46,38,29,17],88:[78,65,66,67,68,37,36,29],89:[78,65,66,67,68,60,37,36,35,34,29],90:[89,88,86,83,78,70,60,46,38,29,17]}
    for r,k in [(87,'logistics'),(88,'duties'),(89,'vat'),(90,'epc')]:ws.cell(at(r),3,k.title());ws.cell(at(r),5,f'={R[k]}/100');ws.cell(at(r),6,'='+'+'.join(C('G',x) for x in bases[r]));ws.cell(at(r),7,f'={C("E",r)}*{C("F",r)}');ws.cell(at(r),8,f'={C("G",r)}*{R["fx_rate"]}')
    ws.cell(at(93),3,'TOTAL');ws.cell(at(93),7,'='+'+'.join(C('G',x) for x in SUBTOTALS));ws.cell(at(93),8,f'={C("G",93)}*{R["fx_rate"]}')
    format_boq(ws,start,p,R)
    assets={'pv':'+'.join(cost(x) for x in [21,22,23,75]),'battery':cost(24)+'+'+cost(25),'power':cost(30),'diesel':cost(28),'grid':'+'.join(cost(x) for x in [46,60,70])}
    flags=p.get('boq_budget',{})
    if not flags:return dict(gross=cost(93),assets=assets,cost=cost)
    # These amounts are derived from priced lines, including taxes on their
    # original bases. A budget choice must never change the price itself.
    ws.column_dimensions['I'].width=22
    ws.cell(at(8),9,'Budget basis ('+p['settings']['base_currency']+')')._style=copy.copy(ws.cell(at(8),7)._style)
    ws.merge_cells(start_row=at(8),end_row=at(9),start_column=9,end_column=9)
    for parts in SUBTOTALS.values():
        for r in parts:
            included=flags.get(str(r),True)
            cell=ws.cell(at(r),9,'='+C('G',r) if included else 0)
            cell.number_format='#,##0.00' if included else '"Excluded"'
    ws.cell(at(93),9,f'=SUM(I{at(15)}:I{at(90)})')._style=copy.copy(ws.cell(at(93),7)._style)
    return dict(gross=cost(93),assets=assets,cost=cost,budget_gross=f"'BoQ'!I{at(93)}",
                budget_assets={k:'+'.join(f"'BoQ'!I{at(x)}" for x in parts) for k,parts in BOQ_ASSET_ROWS.items()})

def write_capex_detail(ws,top,lines,base_cells,inverter=None):
    """Price each enabled line and link the gross component amounts to the summary.

    base_cells maps each component to (new quantity, base rate, gross cost)
    addresses on the same sheet. Separate subtotals prevent stacked percentages.
    """
    names={'pv':'PV','battery':'Battery','power':'PCS','diesel':'Diesel','grid':'Grid','other':'Project'}
    total=top+len(base_cells)+1
    header(ws,top,['','Scope','Base cost','Fixed + unit','Before %','% charges','Gross CAPEX','Budget basis'])
    header(ws,total+2,['','Scope','Additional cost','Basis','Qty or % base','Rate or %','Amount','Budget basis'])
    detail=total+3
    # Workbook bases refer to original component prices and named BoQ rows.
    # Resolve addresses after grouping rows by component, in any display order.
    sources={}
    linked_charges=[]
    for row,(key,(quantity,price,gross)) in enumerate(base_cells.items(),top+1):
        ws[f'B{row}']=names[key]
        ws[f'C{row}']=f'={quantity}*{price}'
        sources[key]=f'C{row}'
        first_item=detail
        ws[f'E{row}']=f'=C{row}+D{row}'
        ws[f'G{row}']=f'=E{row}+F{row}'
        ws[gross]=f'=G{row}'
        # Group like charges for short SUM ranges even on long input lists.
        for percent,column in [(False,'D'),(True,'F')]:
            first=detail
            for source,line in enumerate(lines,5):
                if not line['enabled'] or line['component']!=key or (line['basis']=='percent')!=percent:continue
                basis=line['basis']
                effective=quantity
                if inverter and key=='pv' and basis=='unit' and line.get('boq_row')==23:
                    effective=f'IF({quantity}>0,IF({inverter}>0,{inverter},{quantity}),0)'
                elif basis=='fixed':
                    effective=f"IF({quantity}>0,'CAPEX lines'!D{source},0)"
                elif 'boq_basis' in line:
                    linked_charges.append((detail,line['boq_basis']))
                elif percent:
                    effective=f'E{total if key=="other" else row}'
                if 'boq_row' in line:sources[line['boq_row']]=f'G{detail}'
                ws[f'B{detail}']=names[key]
                ws[f'C{detail}']=f"='CAPEX lines'!A{source}"
                ws[f'C{detail}'].alignment=Alignment(wrap_text=True,vertical='center')
                ws[f'D{detail}']=basis
                ws[f'E{detail}']='='+effective
                ws[f'F{detail}']=f"='CAPEX lines'!E{source}"
                ws[f'G{detail}']=f'=E{detail}*F{detail}'+('/100' if percent else '')
                ws[f'H{detail}']=f'''=IF('CAPEX lines'!H{source}="No",0,G{detail})'''
                ws.row_dimensions[detail].height=32
                detail+=1
            ws[f'{column}{row}']=f'=SUM(G{first}:G{detail-1})' if detail>first else 0
        ws[f'H{row}']=f'=C{row}'+(f'+SUM(H{first_item}:H{detail-1})' if detail>first_item else '')
    for row,parts in linked_charges:
        ws[f'E{row}']='='+('+'.join(sources[k] for k in parts if k in sources) or '0')
    ws[f'B{total}']='Total'
    for column in 'CDEFGH':
        ws[f'{column}{total}']=f'=SUM({column}{top+1}:{column}{total-1})'
    for cell in ws[total][1:8]:
        cell.font=Font(bold=True)
        cell.fill=PatternFill('solid',fgColor=BLUE)
    for row in ws.iter_rows(min_row=top+1,max_row=detail-1,min_col=3,max_col=8):
        for cell in row:
            if cell.data_type=='f' and (cell.column!=3 or cell.row<=total):
                cell.number_format='#,##0.00####'
    return detail


def capex_budget_refs(ws,top,base_cells):
    def ref(row):return f"'{ws.title}'!H{row}"
    return dict(budget_gross=ref(top+len(base_cells)+1),
                budget_assets={key:ref(i) for i,key in enumerate(base_cells,top+1) if key!='other'})


def budget_limits(costs,case):
    """Excel expressions for the same scopes as investment.budget_amount."""
    assets=costs.get('budget_assets',costs['assets'])
    if case['budget_mode']=='Shared':
        return [('Project',costs.get('budget_gross',costs['gross']),case['total_budget'])]
    if case['budget_mode']=='Separate':
        return [('PV',assets['pv'],case['pv_budget']),
                ('BESS + PCS',assets['battery']+'+'+assets['power'],case['bess_budget'])]
    return []


def budget_test(limits):
    tests=[f'({spent})<={limit}+1E-7' for _,spent,limit in limits]
    return tests[0] if len(tests)==1 else 'AND('+','.join(tests)+')'


def budget_sum(limits):
    return '+'.join(spent for _,spent,_ in limits)


def cost_method_label(p,default):
    if not investment.preliminary(p):return default
    mode=p.get('boq_link') or p.get('boq_snapshot')
    return {'full':'Full BoQ · unit prices','extras':'Component prices + BoQ extras'}.get(mode,default)


def write_preliminary_investment(ws,start,p,size_refs,R,baseline=False):
    """Compact native Excel investment base without fabricated BoQ quantities."""
    s=p['settings'];at=lambda n:start+n-1;ref=lambda c,n:f"'Investment'!{c}{at(n)}"
    ws.cell(at(1),1,cost_method_label(p,'Preliminary installed costs')+' — '+('BAU asset basis' if baseline else 'project'))
    ws.cell(at(2),1,'Complete component estimates. No detailed BoQ prepared. Prices include applicable installation and taxes; avoid double counting. BAU upfront CAPEX is entered separately.')
    ws.merge_cells(start_row=at(2),start_column=1,end_row=at(3),end_column=8);ws.cell(at(2),1).alignment=Alignment(wrap_text=True);ws.row_dimensions[at(2)].height=32
    header(ws,at(4),['Component / cost','Unit','Quantity','Installed unit cost',f'Gross cost ({s["base_currency"]})','Grant %',f'Grant ({s["base_currency"]})',f'Gross cost ({s["display_currency"]})'])
    assets={};logical={};base_cells={}
    for n,field in enumerate(investment.FIELDS,5):
        key=field['component'];qty='1' if key=='other' or key=='grid' and investment.included(p,'grid') else '0' if key=='grid' else size_refs[key]
        row=at(n);ws.cell(row,1,field['label']);ws.cell(row,2,field['unit'].replace('currency',s['base_currency']))
        ws.cell(row,3,'='+qty);ws.cell(row,4,f'=IF(C{row}=0,0,{R[field["key"]]})');ws.cell(row,5,f'=C{row}*D{row}')
        base_cells[key]=(f'C{row}',f'D{row}',f'E{row}')
        grant='0' if baseline else R['grant_other'] if key=='other' else f'Components!G{7+KEYS.index(key)}'
        ws.cell(row,6,'='+grant);ws.cell(row,7,f'=E{row}*F{row}/100');ws.cell(row,8,f'=E{row}*{R["fx_rate"]}')
        if key!='other':assets[key]=ref('E',n)
        logical[{'pv':21,'battery':24,'power':30,'diesel':28,'grid':46,'other':17}[key]]=ref('E',n)
    for n,label,formula in [(12,'Gross initial CAPEX',f'SUM(E{at(5)}:E{at(10)})'),(13,'Component and other-cost grants',f'SUM(G{at(5)}:G{at(10)})'),(14,'Community contribution','0' if baseline else R['community_contribution']),(15,'BAU upfront CAPEX' if baseline else 'Net project initial investment','BAU!B15' if baseline else f'E{at(12)}-E{at(13)}-E{at(14)}')]:
        ws.cell(at(n),1,label);ws.cell(at(n),5,'='+formula)
    ws.cell(at(17),1,'NPV covers all investment. PV + BESS LCOE uses gross PV, battery and PCS costs. Rerun the site after changing system structure.')
    ws.merge_cells(start_row=at(17),start_column=1,end_row=at(18),end_column=8);ws.cell(at(17),1).alignment=Alignment(wrap_text=True)
    for col,width in [('A',39),('B',20),('C',16),('D',23),('E',24),('F',14),('G',23),('H',24)]:ws.column_dimensions[col].width=width
    for row in ws.iter_rows(min_row=start,max_row=at(18),min_col=3,max_col=8):
        for cell in row:
            if cell.data_type=='f':cell.number_format='#,##0.00;[Red](#,##0.00);0.00'
    height=23
    budget={}
    active={line['id'] for line in investment.applicable_lines(p,baseline) if line['enabled']}
    if active:
        ws.cell(at(2),1).value=('Gross cost includes additional charges listed below. Edit rates and fixed quantities on CAPEX lines. '
                                'Only new equipment is priced. Avoid including the same costs in the base rates.')
        ws.cell(at(4),4).value='Base unit cost'
        ws.column_dimensions['C'].width=32
        if baseline:
            ws.cell(at(2),1).value='Existing equipment uses linked BoQ prices for lifecycle costs. BAU upfront CAPEX is entered separately.'
        # Preserve source row positions on CAPEX lines even when valuing BAU.
        lines=[line if line.get('id') in active else {**line,'enabled':False} for line in p['capex_lines']]
        height=write_capex_detail(ws,at(20),lines,base_cells,inverter_ref(ws,p,R,baseline))-start+3
        budget=capex_budget_refs(ws,at(20),base_cells)
    return dict(gross=ref('E',12),assets=assets,height=height,cost=lambda logical_row:logical.get(logical_row,'0'),**budget)



def service_periods_sheet(book,run):
    """List observed periods below target. Estimated years have no period calendar."""
    ws=book['Service periods'] if 'Service periods' in book.sheetnames else None
    row=ws.max_row if ws is not None else 3
    for side,label in [('result','Project'),('bau','BAU')]:
        source=run.get(side) or {}
        for annual in source.get('annual',[]):
            check=annual.get('service') or {}
            for period in check.get('violations',[]):
                if ws is None:
                    ws=book.create_sheet('Service periods')
                    ws.merge_cells('A1:M1')
                    ws['A1']='Periods below the target at simulation time  ·  Simulated years only. Recalculate in Engreen after changing inputs.'
                    ws['A1'].font=Font(bold=True,color='FFFFFF')
                    ws['A1'].fill=PatternFill('solid',fgColor='163B58')
                    ws.merge_cells('A2:M2')
                    ws['A2']='Average pools served and required hours across the study. A single missed period is binding only under Each period.'
                    header(ws,3,['Scenario','Case','Year','Period','Partial','Scope','Service rule','Demand h','Served h','Required h','Gap h','Service %','Study service test'])
                    for i,width in enumerate([30,13,9,18,11,12,18,14,14,14,14,14,22],1):
                        ws.column_dimensions[L(i)].width=width
                    ws.sheet_view.showGridLines=False
                    ws.freeze_panes='E4'
                    ws.print_title_rows='1:3'
                    ws.sheet_properties.pageSetUpPr.fitToPage=True
                    ws.page_setup.orientation='landscape'
                    ws.page_setup.fitToWidth=1
                    ws.page_setup.fitToHeight=0
                row+=1
                status='Reference' if side=='bau' else 'Below target' if source['service']['shortfall_h']>0 else 'Met'
                ws.append([str(run['name']),label,period['year'],period['period'],'Yes' if period['partial'] else 'No',
                           check['scope'],check.get('aggregation','Each period'),period['demand_h'],period['served_h'],
                           period['required_h'],f'=MAX(0,J{row}-I{row})',f'=I{row}/H{row}',status])
                ws.cell(row,1).data_type='s'
                for c in range(8,12):ws.cell(row,c).number_format='#,##0.00'
                ws.cell(row,12).number_format='0.00%'
    if ws is not None:
        ws.auto_filter.ref=f'A3:M{row}'
        ws.print_area=f'A1:M{row}'


def dispatch_formulas(ws,start,rows,p,size_refs,R,baseline=False,retained_refs=None):
    """Two sequential phases per input row; all original summary columns retained.

    Helper columns expose phase duration, flows and SOC so capacity edits still
    recalculate native Excel formulas, including the demand-triggered start.
    """
    dt=R['step'];eff=f'SQRT({R["rte"]})';e=size_refs['battery'];power=size_refs['power'];dg=size_refs['diesel'];grid=size_refs['grid'];pvsize=size_refs['pv']
    start_pct=R.get('diesel_min_start_pct',f"'Operating life'!$B${demand.DIESEL_START_ROW}" if 'Operating life' in ws.parent.sheetnames else str(p['settings'].get('diesel_min_start_pct',0)))
    min_start=f'{dg}*{start_pct}/100'
    counts=Counter(str(x['profile']) for x in p['profiles'])
    if baseline and p['settings'].get('bau_outage_dispatch_order'):
        R={**R,'outage_dispatch_order':'"'+p['settings']['bau_outage_dispatch_order']+'"'}
    order=(p['settings'].get('bau_dispatch_order') if baseline else None) or p['settings']['dispatch_order']
    order=order.replace(' ','').split(',');year_ranges={};previous=None;previous_year=None
    change_year=None if baseline else p['settings'].get('dispatch_change_year')
    initial_mode=R.get('initial_soc_mode','"Fixed percentage"');annual_mode=R.get('annual_state_mode','"Continuous"');design=R.get('reserve_design_enforced','FALSE')
    heads=['Year','Timestamp','Raw load kW','PV AC factor','Grid 0/1','Priority before margin kW','Grid price','Export price','Annual factor','End-user load kW','Bus demand kW','PV kW','Start SOC kWh','PV to load kW','Total charge kW','Export kW','Curtailment kW','Protected SOC kWh','Available discharge kW','Diesel available fraction','Outage intervals','Source 1 kW','Remainder 1 kW','Source 2 kW','Remainder 2 kW','Source 3 kW','Grid kW','Battery kW','Total diesel kW','Unserved end-user kW','Served end-user kW','End SOC kWh','Priority unserved kW','Load balance','PV balance','SOC balance','Household load kW','Business load kW','Anchor load kW','Grid cost','Export revenue','Diesel cost','Unserved cost','Fuel litres',
           'Diesel start command','Startup remaining at start h','Startup duration h','Running duration h','Islanded duration h','Diesel ready at end','Startup remaining at end h','Diesel to load kW','Diesel to BESS kW','PV to BESS kW','Startup priority unserved kWh','Startup nonpriority unserved kWh','Startup BESS discharge kWh']
    phase_heads=['Duration h','Connected load kW','PV to load kW','PV charge kW','Export kW','Curtailment kW','Protected SOC kWh','BESS power limit kW','Source 1 kW','Remainder 1 kW','Source 2 kW','Remainder 2 kW','Source 3 kW','Grid kW','BESS discharge kW','Diesel to load kW','Diesel charge kW','End SOC kWh','Unserved kW','Priority unserved kW']
    if demand.active(p):heads[36:39]=['See Demand sheet','','']
    header(ws,start-1,heads+['Startup / grid / island · '+x for x in phase_heads]+['Diesel service · '+x for x in phase_heads])
    from model import charging_policy,charging_settings,truth,CHARGE_FIELDS
    settings=charging_settings(p['settings'],baseline)
    independent=baseline and any('bau_'+key in p['settings'] for key in CHARGE_FIELDS)
    if independent:
        R={**R,'diesel_charge_battery':'1' if truth(settings.get('diesel_charge_battery',False)) else '0',
           'diesel_charge_target':'"Full battery"' if settings.get('diesel_charge_target')=='Full battery' else '"Blackout reserve"'}
    custom=system_config.selected(p,'battery','bau_components' if baseline else 'components') and (
        independent or settings.get('grid_charge_enabled') or settings.get('charge_order') or
        'diesel_charge_online' in settings or settings.get('pv_charge_enabled') is False)
    if custom:
        sources,limit,fraction,windows=charging_policy(settings)
        diesel_online=truth(settings.get('diesel_charge_online',bool(limit)))
        cell(ws,start-1,98,'Grid to BESS kW')
    ac=inverter_ref(ws,p,R,baseline)
    if ac:cell(ws,start-1,99,'PV inverter clipping kW')
    for r,d in enumerate(rows,start):
        year=d['year'];yr=6+year;src=d['source_row'];raw=f'IF(Profiles!C{src}<>"",Profiles!C{src},Profiles!D{src}/{dt})';factor=f'IF({R["pv_mode"]}="No PV",0,IF({R["pv_mode"]}="AC factor",Profiles!E{src},Profiles!F{src}*{R["pv_pr"]}/1000))'
        if change_year and year==change_year and year!=previous_year:
            order=p['settings']['later_dispatch_order'].replace(' ','').split(',')
            R={**R,'outage_dispatch_order':'"'+p['settings']['later_outage_dispatch_order']+'"'}
        if year>1:factor+=f'*Years!Y{yr}'
        growth=f'*Years!Z{yr}' if year>5 and p['settings'].get('growth_enabled') else ''
        sample=p['years'][year-1]['profile'];n=counts[str(sample)];af=f'IF({R["period_mode"]}="Annualize sample",8760/({n}*{dt}),1)'
        base=[year,f'=Profiles!B{src}','='+raw,'='+factor,d['grid_available'],f'=IF({R["priority_mode"]}="None",0,IF({R["priority_mode"]}="All",C{r},Profiles!J{src})){growth}',f'=IF({R["prices"]}="Constant",{R["buy_price"]},Profiles!H{src})*Years!J{yr}',f'=IF({R["prices"]}="Constant",{R["sell_price"]},Profiles!I{src})*Years!K{yr}','='+af]
        for c,v in enumerate(base,1):cell(ws,r,c,v)
        C=lambda c:f'{L(c)}{r}'
        floor=f'{e}*(1-{R["dod"]})';selected_reserve=f'IF(OR({initial_mode}="Minimum plus reserve",{design}),0,{R["reserve"]})' if baseline else R["reserve"]
        reserve=f'MIN({e},{floor}+({selected_reserve}))';initial=f'IF({initial_mode}="Minimum plus reserve",{reserve},{e}*{R["initial_soc"]}/100)'
        restart=f'{annual_mode}="Repeat initial state"' if previous and previous_year!=year else 'FALSE'
        critical=f'F{r}*(1+{R["load_margin"]}/100)*(1+{R["distribution_loss"]})'
        prevready=f'IF({restart},0,AX{previous})' if previous else '0';prevtimer=f'IF({restart},0,AY{previous})' if previous else '0';deficit=f'MAX(0,K{r}-L{r})'
        old=(retained_refs or {}).get('pv','0')
        available_pv=f'IF(OR(E{r}=1,{R["existing_pv_blackout_bau"]}),{pvsize},0)' if baseline else f'({pvsize}-IF(OR(E{r}=1,{R["existing_pv_blackout_project"]}),0,{old}))'
        f={10:f'C{r}{growth}*(1+{R["load_margin"]}/100)',11:f'J{r}*(1+{R["distribution_loss"]})',12:f'{available_pv}*D{r}',13:f'IF({restart},{initial},AF{previous})' if previous else initial,
           21:f'IF(E{r}=1,0,'+(f'IF({restart},1,U{previous}+1))' if previous else '1)'),
           45:f'IF(AND(E{r}=0,{dg}>0,{prevready}=0,{prevtimer}<=1E-12,{deficit}+1E-12>={min_start}),IF(OR({R["diesel_start_trigger"]}="At outage start",{deficit}>{power}+1E-12,{deficit}*{dt}>MAX(0,M{r}-{reserve})*{eff}+1E-12),1,0),0)',
           46:f'IF(E{r}=1,0,IF({prevtimer}>1E-12,{prevtimer},AS{r}*{R["startup_hours"]}))',
           47:f'IF(AND(E{r}=0,{dg}>0),MIN({dt},AT{r}),0)',
           48:f'IF(AND(E{r}=0,{dg}>0,OR({prevready}=1,{prevtimer}>1E-12,AS{r}=1)),MAX(0,{dt}-AU{r}),0)',
           49:f'IF(AND(E{r}=0,AU{r}=0,AV{r}=0),{dt},0)',
           50:f'IF(E{r}=1,IF(AND({R["diesel_mode"]}="Dispatchable",AZ{r}>1E-12),1,0),IF(AND({dg}>0,OR({prevready}=1,{prevtimer}>1E-12,AS{r}=1),AY{r}<=1E-12),1,0))',
           51:f'MAX(0,AT{r}-AU{r})'}
        blocks=[]
        for offset,running in [(58,False),(78,True)]:
            ref=lambda i:C(offset+i);h=ref(0);safe=f'MAX({h},1E-15)';soc=blocks[0][17] if running else f'M{r}'
            q={0:f'AV{r}' if running else f'IF(E{r}=1,{dt},AU{r}+AW{r})',
               1:f'IF({h}>1E-12,'+(f'K{r}' if running else f'IF(AND(AU{r}>0,{R["startup_load_scope"]}="Priority load only"),{critical},K{r})')+',0)',
               2:f'MIN({ref(1)},L{r})',
               3:f'IF({h}>1E-12,MIN(MAX(0,L{r}-{ref(2)}),{power},MAX(0,({e}-{soc})/{safe}/{eff})),0)',
               4:f'IF(AND({h}>1E-12,E{r}=1),MIN(MAX(0,L{r}-{ref(2)}-{ref(3)}),{R["export_limit"]}),0)',
               5:f'IF({h}>1E-12,MAX(0,L{r}-{ref(2)}-{ref(3)}-{ref(4)}),0)',
               6:f'IF({design},{reserve},{floor})' if running else f'IF(OR(E{r}=1,AND(AW{r}>0,{dg}>0)),{reserve},{floor})',
               7:f'IF(AND({h}>1E-12,{ref(3)}<=1E-12),MIN({power},MAX(0,({soc}+{ref(3)}*{h}*{eff}-{ref(6)})*{eff}/{safe})),0)'}
            residual=f'MAX(0,{ref(1)}-{ref(2)})'
            if running:
                # Sources already dispatched are credited to priority demand first.
                scope=R['battery_running_scope'];batt_first=f'IF({scope}="Disabled",0,IF({scope}="Priority load only",MIN({ref(7)},MAX(0,{critical}-{ref(2)})),{ref(7)}))'
                batt_second=f'IF({scope}="Disabled",0,IF({scope}="Priority load only",MIN({ref(7)},MAX(0,{critical}-{ref(2)}-{ref(8)})),{ref(7)}))'
                battery_first=f'{R["outage_dispatch_order"]}="Battery, then Diesel"'
                q[8]=f'MIN({residual},IF({battery_first},{batt_first},{dg}))'
                q[10]=f'MIN({ref(9)},IF({battery_first},{dg},{batt_second}))'
                q[12]='0';q[13]='0';q[14]=f'IF({battery_first},{ref(8)},{ref(10)})';q[15]=f'IF({battery_first},{ref(10)},{ref(8)})'
            else:
                # Only earlier sources count against a grid-connected start.
                diesel_request=(residual,ref(9),ref(11))[order.index('diesel')]
                diesel_limit=f'IF(AND({R["diesel_mode"]}="Dispatchable",OR({prevready}=1,{diesel_request}+1E-12>={min_start})),{dg},0)'
                limits={'battery':f'IF({R["use_battery_grid"]},{ref(7)},0)','grid':grid,'diesel':diesel_limit}
                q[8]=f'MIN({residual},IF(E{r}=1,{limits[order[0]]},{ref(7)}))'
                q[10]=f'IF(E{r}=1,MIN({ref(9)},{limits[order[1]]}),0)'
                q[12]=f'IF(E{r}=1,MIN({ref(11)},{limits[order[2]]}),0)'
                find=lambda k:ref([8,10,12][order.index(k)])
                q[13]=f'IF(E{r}=1,{find("grid")},0)';q[14]=f'IF(E{r}=1,{find("battery")},{ref(8)})';q[15]=f'IF(E{r}=1,{find("diesel")},0)'
            q[9]=f'MAX(0,{residual}-{ref(8)})';q[11]=f'MAX(0,{ref(9)}-{ref(10)})'
            q[16]=f'IF(AND({h}>1E-12,{R["diesel_charge_battery"]},{ref(11)}-{ref(12)}<=1E-9,{ref(14)}<=1E-12),MIN(MAX(0,{dg}-{ref(15)}),MAX(0,{power}-{ref(3)}),MAX(0,(IF({R["diesel_charge_target"]}="Full battery",{e},{reserve})-{soc}-{ref(3)}*{h}*{eff})/{safe}/{eff})),0)' if running else '0'
            q[17]=f'{soc}+({ref(3)}+{ref(16)})*{h}*{eff}-{ref(14)}*{h}/{eff}'
            q[18]=f'IF({h}>1E-12,MAX(0,K{r}-{ref(1)}+{ref(11)}-{ref(12)})/(1+{R["distribution_loss"]}),0)'
            q[19]=f'MAX(0,{ref(18)}-(J{r}-F{r}*(1+{R["load_margin"]}/100)))'
            if custom:
                # Calculate load dispatch independently so reordered sources
                # never create a circular reference through available SOC.
                q[7]=f'IF({h}>1E-12,MIN({power},MAX(0,({soc}-{ref(6)})*{eff}/{safe})),0)'
                enabled=limit and not running and (windows is None or int(d['timestamp'][11:13]) in windows)
                target=reserve if fraction is None else f'({e}*{fraction})'
                if enabled:
                    position=order.index('battery')
                    need=(residual,ref(9),ref(11))[position]
                    available=grid if order.index('grid')>position else '0'
                    q[7]=f'IF(E{r}=1,MIN({q[7]},MAX({need}-{available},({soc}-{target})*{eff}/{safe},0)),{q[7]})'
                if not running:f[98]='0'
                grid_charge='0' if running else C(98)
                q[3]=q[16]='0'
                taken='0'
                for source in sources:
                    if source=='pv' and truth(settings.get('pv_charge_enabled',True)):
                        col,cap,goal,active=3,f'L{r}-{ref(2)}',e,'1'
                    elif source=='grid' and enabled:
                        cap=f'{grid}-{ref(13)}'
                        if math.isfinite(limit):cap=f'MIN({limit},{cap})'
                        col,goal,active=98,target,f'E{r}=1'
                    elif source=='diesel' and (running or diesel_online):
                        col,cap=16,f'{dg}-{ref(15)}'
                        goal=f'IF({R["diesel_charge_target"]}="Full battery",{e},{reserve})'
                        active=R['diesel_charge_battery'] if running else f'AND({R["diesel_charge_battery"]},E{r}=1,{ref(15)}>1E-12)'
                    else:continue
                    expr=f'IF(AND({active},{h}>1E-12,{ref(11)}-{ref(12)}<=1E-9,{ref(14)}<=1E-12),MAX(0,MIN({cap},{power}-({taken}),({goal}-{soc})/{safe}/{eff}-({taken}))),0)'
                    if col==98:f[98]=expr
                    else:q[col]=expr
                    taken+='+'+(C(98) if col==98 else ref(col))
                q[17]=f'{soc}+({taken})*{h}*{eff}-{ref(14)}*{h}/{eff}'
                q[4]=f'IF({grid_charge}>0,0,{q[4]})'
            for i,formula in q.items():f[offset+i]=formula
            blocks.append([ref(i) for i in range(20)])
        a,b=blocks
        avg=lambda i:f'({a[i]}*{a[0]}+{b[i]}*{b[0]})/{dt}'
        f.update({14:avg(2),15:f'BB{r}+BA{r}',16:avg(4),17:avg(5),18:f'IF(E{r}=1,{reserve},{floor})',19:avg(7),20:f'IF(E{r}=1,IF({R["diesel_mode"]}="Dispatchable",1,0),AV{r}/{dt})',22:avg(8),23:avg(9),24:avg(10),25:avg(11),26:avg(12),27:avg(13),28:avg(14),29:f'AZ{r}+BA{r}',30:avg(18),31:f'J{r}-AD{r}',32:b[17],33:avg(19),
                  34:f'K{r}-N{r}-AA{r}-AB{r}-AZ{r}-AD{r}*(1+{R["distribution_loss"]})',35:f'L{r}-N{r}-BB{r}-P{r}-Q{r}',36:f'AF{r}-M{r}-O{r}*{dt}*{eff}+AB{r}*{dt}/{eff}',37:f'J{r}*Years!F{yr}/100',38:f'J{r}*Years!G{yr}/100',39:f'J{r}*Years!H{yr}/100',40:f'AA{r}*{dt}*G{r}',41:f'P{r}*{dt}*H{r}',42:f'AC{r}*{dt}/Years!M{yr}*Years!L{yr}',43:f'AD{r}*{dt}*{R["unserved_cost"]}*Years!W{yr}',44:f'AC{r}*{dt}/Years!M{yr}',
                  52:avg(15),53:avg(16),54:avg(3),55:f'{a[19]}*AU{r}',56:f'({a[18]}-{a[19]})*AU{r}',57:f'{a[14]}*AU{r}'})
        if custom:
            f[15]+='+'+C(98)
            f[27]+='+'+C(98)
            f[34]+='+'+C(98)
        if ac:
            # Column D already includes degradation. Clip new modules before
            # combining them with the retained PV that can run in this phase.
            potential=f'MAX(0,{pvsize}-{old})*D{r}'
            retained=f'IF(OR(E{r}=1,{R["existing_pv_blackout_project"]}),{old}*D{r},0)'
            f[12]=f'IF({ac}>0,MIN({ac},{potential}),{potential})+{retained}'
            f[99]=f'IF({ac}>0,MAX(0,{potential}-{ac}),0)'
        if demand.active(p):
            for c in (37,38,39):f.pop(c,None)
        for c,v in f.items():cell(ws,r,c,'='+v)
        previous=r;previous_year=year
        if year not in year_ranges:year_ranges[year]=[r,r]
        year_ranges[year][1]=r
    return year_ranges


def business_plan(ws,start,p,size_refs,R,br,yranges,baseline=False,bau_npv=None,existing_refs=None,retained_refs=None):
    o=start-1;at=lambda r:r+o;local=lambda c,r:f'{c}{at(r)}';er=lambda c,r:f"Energy!{c}{r}";s=p['settings'];comp='BAU' if baseline else 'Components'
    ws.cell(at(1),2,'Business Plan — '+('BAU' if baseline else 'project'));ws.cell(at(3),2,'SYSTEM DATA');ws.cell(at(3),6,'OUTPUTS')
    for r,k in [(4,'pv'),(5,'diesel'),(6,'battery')]:ws.cell(at(r),2,k.title());ws.cell(at(r),3,'='+size_refs[k])
    ws.cell(at(4),2,'Existing PV' if baseline else 'Total PV')
    old=(retained_refs or {}).get('pv','0') if not baseline else '0'
    ws.cell(at(7),2,'Retained existing PV kWp');ws.cell(at(7),3,'='+old)
    ws.cell(at(8),2,'New PV kWp');ws.cell(at(8),3,'=0' if baseline else f'={size_refs["pv"]}-C{at(7)}')
    rowcost={14:[17],15:[21,22,23,26,27,28],16:[24,25,30],17:[38],18:[46],19:[60],20:[70],21:[78],22:[83],23:[91]}
    for r,label in [(14,'Design'),(15,'Generation system'),(16,'Battery storage + PCS'),(17,'Plant facilities'),(18,'Distribution planning'),(19,'Distribution network'),(20,'Last-mile connections'),(21,'Spare parts'),(22,'Commissioning'),(23,'Logistics and taxes')]:ws.cell(at(r),2,label);ws.cell(at(r),4,'='+'+'.join(br['cost'](x) for x in rowcost[r]));ws.cell(at(r),3,f'=IF({local("D",26)}=0,0,{local("D",r)}/{local("D",26)})')
    if investment.preliminary(p):
        for row,label in [(14,'Other initial investment'),(15,'Installed PV and diesel'),(16,'Installed BESS and PCS'),(18,'Grid connection and distribution')]:ws.cell(at(row),2,label)
        for row in [17,19,20,21,22,23]:ws.row_dimensions[at(row)].hidden=True
    ws.cell(at(26),2,'Gross initial CAPEX');ws.cell(at(26),4,'=BAU!B15' if baseline else '='+br['gross'])
    # Store explicit asset bases for transparent grants, O&M, replacements and residual.
    for i,k in enumerate(KEYS,7):ws.cell(at(i),14,k);ws.cell(at(i),15,'='+br['assets'][k])
    assets={k:local('O',i) for i,k in enumerate(KEYS,7)}
    grant='+'.join(f'{assets[k]}*Components!G{i}/100' for i,k in enumerate(KEYS,7))+f'+({local("D",26)}-SUM({local("O",7)}:{local("O",11)}))*{R["grant_other"]}/100'
    ws.cell(at(27),2,'Grant');ws.cell(at(27),4,'=0' if baseline else '='+grant);ws.cell(at(28),2,'Community contribution');ws.cell(at(28),4,'=0' if baseline else '='+R['community_contribution']);ws.cell(at(29),2,'Total funding');ws.cell(at(29),4,f'=SUM({local("D",27)}:{local("D",28)})');ws.cell(at(31),2,'Net investment');ws.cell(at(31),4,f'={local("D",26)}-{local("D",29)}')
    labels={35:'Year',36:'Initial CAPEX',37:'Discount factor',39:'Household tariff',40:'Business tariff',41:'Anchor tariff',43:'New household connections',44:'New business connections',45:'New anchor connections',47:'Household energy sales',48:'Business energy sales',49:'Anchor energy sales',50:'Export revenue',51:'Connection fees',52:'Demand, kWh',53:'Service level',54:'Total revenues',55:'Capacity charge',56:'Operating expenditure',57:'EBITDA',58:'Unserved energy cost',61:'Replacements',62:'Residual value',66:'Cash flow, net investment',67:'Cash flow, full CAPEX',68:'Cumulative cash flow, net',69:'Cumulative cash flow, gross',71:'Grid purchases',72:'Diesel fuel',73:'O&M',74:'Served energy, kWh',75:'Discounted served energy',76:'Discounted technical costs',77:'Discounted cash flow',78:'Households',79:'Businesses',80:'Anchor loads',81:'Household energy share',82:'Business energy share',83:'Anchor energy share'}
    # The PV system has its own asset basis, independent of funding and of
    # the aggregate cost of supplying customers from all sources.
    labels.update({87:'PV + BESS · new CAPEX',88:'PV generated, kWh',89:'PV curtailed, kWh',
                   90:'PV + BESS · direct O&M',91:'PV + BESS · replacements',
                   92:'PV + BESS · residual',93:'Discounted PV + BESS cost',94:'Discounted useful PV, kWh'})
    ws.cell(at(87),4,'=0' if baseline else f'=SUM({local("O",7)}:{local("O",9)})')
    ws.cell(at(93),4,'='+local('D',87))
    for r,v in labels.items():ws.cell(at(r),2,v)
    ws.cell(at(35),4,0);ws.cell(at(36),4,'='+local('D',26));ws.cell(at(37),4,1);ws.cell(at(66),4,'=-'+local('D',31));ws.cell(at(67),4,'=-'+local('D',26));ws.cell(at(68),4,'='+local('D',66));ws.cell(at(69),4,'='+local('D',67))
    detailed=has_component_factors(p)
    for y in p['years']:
        n=y['year'];c=L(n+4);prev=L(n+3);yr=n+6;first,last=yranges[n];af=er('I',first);dt=R['step'];S=lambda col:f'SUM(Energy!{col}{first}:{col}{last})';served=f'{S("AE")}*{dt}*{af}';load=f'{S("J")}*{dt}*{af}'
        def put(r,f):ws.cell(at(r),n+4,'='+f)
        put(35,str(n));put(37,f'{local(prev,37)}/(1+Years!I{yr}/100)')
        for r,col in [(39,'N'),(40,'O'),(41,'P'),(78,'C'),(79,'D'),(80,'E'),(81,'F'),(82,'G'),(83,'H')]:put(r,f'Years!{col}{yr}')
        for r,col in [(43,'C'),(44,'D'),(45,'E')]:put(r,f'MAX(0,Years!{col}{yr}'+(f'-Years!{col}{yr-1})' if n>1 else ')'))
        for r,share,tariff in [(47,'F',39),(48,'G',40),(49,'H',41)]:put(r,f'IF({R["revenue_mode"]}="Retail and export",({served})*Years!{share}{yr}/100*{local(c,tariff)}*Years!X{yr},0)')
        put(50,f'{S("AO")}*{af}');put(51,f'IF({R["revenue_mode"]}="Retail and export",{local(c,43)}*Years!Q{yr}+{local(c,44)}*Years!R{yr}+{local(c,45)}*Years!S{yr},0)');put(52,load);put(53,f'IF({local(c,52)}=0,0,{local(c,74)}/{local(c,52)})');put(54,f'SUM({local(c,47)}:{local(c,51)})');put(55,f'Years!T{yr}');put(71,f'{S("AN")}*{af}');put(72,f'{S("AP")}*{af}')
        if demand.active(p):
            totals=5+(n-1)*(len(p['demand_plan']['categories'])+1)+len(p['demand_plan']['categories'])
            for old in (39,40,41,43,44,45,48,49,78,79,80,81,82,83):
                ws.cell(at(old),2).value=None
                ws.cell(at(old),n+4).value=None
            ws.cell(at(47),2).value='Sales · all categories'
            if p['demand_plan']['basis']=='Users':
                put(47,'0');put(51,'0')
            else:
                put(47,f'IF({R["revenue_mode"]}="Retail and export",{local(c,74)}*Demand!J{totals}*Years!X{yr},0)')
                put(51,f'IF({R["revenue_mode"]}="Retail and export",Demand!K{totals},0)')
        # Legacy schedules use the annual multiplier once on the subtotal.
        # With component entries, weight each new or retained asset separately.
        def weighted(amount,kind,key):
            if not detailed or kind=='residual':return amount
            field=kind+'_factor_'+key
            addr=f'Years!{L(FACTOR_COLUMNS[field])}{yr}'
            return f'{amount}*IF({addr}="",Years!{factor_base(field,yr)},{addr})'
        def combined(amount,column):
            return amount if detailed else f'({amount})*Years!{column}{yr}'
        def percentage_om(keys):
            return '+'.join(weighted(f'{assets[k]}*{comp}!F{i}/100','om',k) for i,k in enumerate(keys,7))
        def replacement_cost(keys):
            if baseline and existing_assets.independent(p):return '0'
            return '+'.join(weighted(f'IF({comp}!H{i}={n},{assets[k]}*{comp}!I{i}/100,0)','replacement',k) for i,k in enumerate(keys,7))
        monitoring=weighted(f'IF({size_refs["pv"]}<{R["monitoring_threshold"]},{R["monitoring_fixed"]},{size_refs["pv"]}*{R["monitoring_per_kw"]})','om','pv')
        shared=f'{R["watchmen"]}*{R["watchman_salary"]}+{R["technicians"]}*{R["technician_salary"]}+{R["linemen"]}*{R["lineman_salary"]}+SUM({local(c,47)}:{local(c,49)})*{R["billing_pct"]}/100'
        gross=local('D',26)
        if detailed:
            # A declared BAU opening value can be lower than the asset bases.
            # Scale only the allocated repairs, keeping the remainder at U.
            basis=f'SUM({local("O",7)}:{local("O",11)})'
            allocated='+'.join(weighted(assets[k],'om',k) for k in KEYS)
            repair_base=f'MAX(0,{gross}-{basis})*Years!U{yr}+IF({gross}<{basis},{gross}/{basis},1)*({allocated})'
            shared=f'({shared})*Years!U{yr}'
        else:repair_base=gross
        item_om=f'{shared}+{monitoring}+({repair_base})*{R["repairs_pct"]}/100'
        old_keys=[k for k in KEYS if system_config.selected(p,k,'bau_components')] if baseline and existing_assets.independent(p) else [k for k in KEYS if system_config.selected(p,k,'bau_components')] if not baseline and existing_assets.enabled(p) else []
        extra={kind:[] for kind in ['om','replacement','residual']}
        for key in old_keys:
            i=7+KEYS.index(key)
            base=f'BAU!B{i}' if key!='power' or existing_assets.power_mode(p,'bau_components')!='C-rate' else f'BAU!B8*{R["bau_c_rate"] if s.get("bau_power_mode")=="C-rate" else R["c_rate"]}'
            fraction='1' if baseline else f'IF(({base})>0,({(retained_refs or {})[key]})/({base}),0)'
            if existing_assets.independent(p):
                extra['om'].append(f'({R["bau_om_"+key]})*({fraction})');extra['replacement'].append(f'IF(BAU!H{i}={n},{R["bau_replacement_"+key]}*({fraction}),0)');extra['residual'].append(f'({R["bau_residual_"+key]})*({fraction})')
            else:
                asset=(existing_refs or {})[key];extra['om'].append(f'({asset})*BAU!F{i}/100*({fraction})');extra['replacement'].append(f'IF(BAU!H{i}={n},({asset})*BAU!I{i}/100*({fraction}),0)');extra['residual'].append(f'({asset})*BAU!J{i}/100*({fraction})')
        solar_keys=KEYS[:3]
        def carried(kind,keys):
            return '+'.join(weighted(x,kind,k) for k,x in zip(old_keys,extra[kind]) if k in keys) or '0'
        explicit=baseline and existing_assets.independent(p)
        solar_basis='+'.join(weighted(assets[k],'om',k) for k in solar_keys)
        repairs=f'({solar_basis})*{R["repairs_pct"]}/100'
        solar_base='0' if explicit else f'IF({R["om_mode"]}="Component percentages",{percentage_om(solar_keys)},{monitoring}+{repairs})'
        solar_salvage='0' if explicit else '+'.join(f'{assets[k]}*{comp}!J{i}/100' for i,k in enumerate(solar_keys,7))
        put(88,f'{S("L")}*{dt}*{af}')
        put(89,f'{S("Q")}*{dt}*{af}')
        put(90,combined(solar_base+'+'+carried('om',solar_keys),'U'))
        put(91,combined(replacement_cost(solar_keys)+'+'+carried('replacement',solar_keys),'V'))
        put(92,solar_salvage+'+'+carried('residual',solar_keys) if n==s['life'] else '0')
        put(93,f'({local(c,90)}+{local(c,91)}-{local(c,92)})*{local(c,37)}')
        put(94,f'({local(c,88)}-{local(c,89)})*{local(c,37)}')
        base_om='0' if explicit else f'IF({R["om_mode"]}="Component percentages",({percentage_om(KEYS)}),({item_om}))'
        put(73,combined(base_om+'+'+carried('om',KEYS),'U'))
        put(56,f'SUM({local(c,71)}:{local(c,73)})');put(57,f'{local(c,54)}+{local(c,55)}-{local(c,56)}');put(58,f'{S("AQ")}*{af}')
        put(61,combined(carried('replacement',KEYS)+'+'+replacement_cost(KEYS),'V'))
        old_res=carried('residual',KEYS)
        put(62,old_res+'+'+'+'.join(f'{assets[k]}*{comp}!J{i}/100' for i,k in enumerate(KEYS,7)) if n==s['life'] else '0');put(66,f'{local(c,57)}-{local(c,58)}-{local(c,61)}+{local(c,62)}');put(67,local(c,66));put(68,f'{local(prev,68)}+{local(c,66)}');put(69,f'{local(prev,69)}+{local(c,67)}');put(74,served);put(75,f'{local(c,74)}*{local(c,37)}');put(76,f'({local(c,56)}+{local(c,61)}-{local(c,62)})*{local(c,37)}');put(77,f'{local(c,66)}*{local(c,37)}')
    last=L(s['life']+4)
    kpis={4:('Absolute IRR full CAPEX (detail)',f'IFERROR(IRR({local("D",67)}:{local(last,67)}),"n.a.")'),5:('Absolute IRR net investment (detail)',f'IFERROR(IRR({local("D",66)}:{local(last,66)}),"n.a.")'),6:('Absolute NPV',f'-{local("D",31)}+SUM({local("E",77)}:{local(last,77)})'),8:('Cost per design connection',f'IF({R["connections"]}=0,"n.a.",{local("D",31)}/{R["connections"]})')}
    solar_output=f'SUM({local("E",94)}:{local(last,94)})'
    solar_cost=f'SUM({local("D",93)}:{local(last,93)})'
    kpis[24]=('LCOE · PV + BESS',f'IF({solar_output}<=1E-9,"n.a.",{solar_cost}/{solar_output})')
    # Keep H6 (absolute financial detail) and H7 (incremental benefit) stable for
    # linked workbooks. A missing BAU must never turn H7 into an absolute NPV.
    if not baseline:kpis[7]=('NPV versus BAU',local('H',6)+f'-{bau_npv}' if bau_npv else '""')
    for r,(label,f) in kpis.items():ws.cell(at(r),6,label);ws.cell(at(r),8,'='+f)
    if not baseline:
        ws.cell(at(6),6,'Absolute project NPV (detail)')
        for column in [6,8]:ws.cell(at(7),column).font=Font(name='Calibri',bold=True,color='087166');ws.cell(at(7),column).fill=PatternFill('solid',fgColor=GREEN)
        ws.cell(at(9),6,'Includes monetized unserved energy; this is not solely cash savings.' if bau_npv else 'BAU reference missing. Configure and simulate BAU on the site to calculate the investment benefit.')
        ws.merge_cells(start_row=at(9),start_column=6,end_row=at(11),end_column=8);ws.cell(at(9),6).alignment=Alignment(wrap_text=True,vertical='top')
    ws.cell(at(85),2,'NPV versus BAU = absolute project NPV minus absolute BAU NPV. Both include year-zero net investment and discounted annual economic flows, including monetized unserved energy.')
    ws.cell(at(86),2,'PV + BESS LCOE divides discounted direct costs by PV generation after curtailment. Charge counts once. Existing assets contribute future costs only.')
    for r in [3,13,26,31,35,54,57,66,67,74]:
        for x in ws[at(r)][:s['life']+5]:x.fill=PatternFill('solid',fgColor=BLUE);x.font=Font(bold=True,color='000000')
    chart=LineChart();chart.title='Cumulative cash flow';chart.add_data(Reference(ws,min_col=4,max_col=s['life']+4,min_row=at(68),max_row=at(69)),from_rows=True);chart.set_categories(Reference(ws,min_col=4,max_col=s['life']+4,min_row=at(35),max_row=at(35)));chart.width=23;chart.height=10;ws.add_chart(chart,f'J{at(13)}')
    return f"'Business Plan'!H{at(6)}"

def write_search_comparison(w,result,maps,budgets):
    mapping={m['name']:m for m in maps}
    pairs=[(a,next((b for b in result['results'] if b.get('budget_variant')=='without' and b.get('source_scenario')==a.get('source_scenario')),None)) for a in result['results'] if a.get('budget_variant')=='within']
    pairs=[(a,b) for a,b in pairs if b is not None]
    if pairs:
        ws=w.create_sheet('Budget comparison');ws.freeze_panes='B5'
        for c,width in [('A',46),('B',30),('C',30),('D',30)]:ws.column_dimensions[c].width=width
        row=1
        for a,b in pairs:
            if not b:continue
            ws.cell(row,1,'Budget comparison - '+a['source_scenario']);row+=1
            ws.cell(row,1,'Budget checks count selected costs before funding. All active costs remain in gross CAPEX and financial results. Negative balances indicate overspending.');ws.merge_cells(start_row=row,start_column=1,end_row=row,end_column=4);ws.cell(row,1).alignment=Alignment(wrap_text=True);ws.row_dimensions[row].height=36;row+=1
            header(ws,row,['Indicator','Within budget' if a['result']['within_budget'] else 'No solution within budget','Without budget limit','Difference without - within']);row+=1
            am,bm=mapping[a['name']],mapping[b['name']]
            def total(m,col):return f"SUM(Energy!{col}{m['annual_first']}:{col}{m['annual_last']})"
            metrics=[]
            for key,label in [('pv','PV kWp'),('battery','BESS kWh'),('power','PCS kW'),('diesel','Diesel kW'),('grid','Grid limit kW')]:
                for refkey,prefix in [('total_size_refs',''),('new_size_refs','New capacity - '),('retained_size_refs','Reference retained - ')]:metrics.append((prefix+label,am[refkey][key],bm[refkey][key]))
            for key,label in [('boq_gross','Gross investment'),('grants','Grants'),('net_investment','Net initial investment'),('objective_npv','NPV - Versus BAU'),('lcoe_gross','LCOE · PV + BESS')]:metrics.append((label,am[key],bm[key]))
            left,right=budgets[a['name']],budgets[b['name']]
            for (scope,x,limit),(_,y,_) in zip(left,right):
                metrics.append((scope+' · counted against budget',x,y))
                metrics.append((scope+' · budget remaining',f'{limit}-({x})',f'{limit}-({y})'))
            metrics.append(('Outside the budget',am['boq_gross']+'-('+budget_sum(left)+')',
                            bm['boq_gross']+'-('+budget_sum(right)+')'))
            metrics += [('Load served %',f'100*{total(am,"C")}/{total(am,"B")}',f'100*{total(bm,"C")}/{total(bm,"B")}'),('Unserved kWh - horizon',total(am,'D'),total(bm,'D')),('Grid purchases kWh - horizon',total(am,'L'),total(bm,'L')),('Diesel generation kWh - horizon',total(am,'M'),total(bm,'M'))]
            for label,x,y in metrics:
                ws.cell(row,1,label);ws.cell(row,2,'='+x);ws.cell(row,3,'='+y)
                delta=f'=C{row}-B{row}'
                if label=='NPV - Versus BAU':delta=f'=IF(OR(B{row}="",C{row}=""),"",C{row}-B{row})'
                if label.startswith('LCOE'):delta=f'=IF(OR(B{row}="n.a.",C{row}="n.a."),"n.a.",C{row}-B{row})'
                ws.cell(row,4,delta);row+=1
            if not (a.get('bau') and b.get('bau')):
                ws.cell(row,1,'NPV comparison unavailable: configure and simulate BAU for both solutions.');ws.merge_cells(start_row=row,start_column=1,end_row=row,end_column=4);ws.cell(row,1).alignment=Alignment(wrap_text=True);ws.row_dimensions[row].height=30;row+=1
            ws.cell(row,1,'Service target check');ws.cell(row,2,'='+am['service_check']);ws.cell(row,3,'='+bm['service_check']);row+=1
            ws.cell(row,1,'Reserve capacity check')
            for col,run,m in [(2,a,am),(3,b,bm)]:
                settings=run['inputs']['settings'];capacity=m.get('total_size_refs',{}).get('battery',f"Energy!C{m['size_row']+1}")
                ws.cell(row,col,f'=IF({capacity}*{m["dod_ref"]}+1E-6>={m["reserve_ref"]},"Reserve capacity met","RESERVE CAPACITY UNMET")' if settings['system']!='Off-grid' and system_config.selected(run['inputs'],'battery') else 'Not applied')
            row+=1;ws.cell(row,1,'Original budget check')
            for col,limits in [(2,left),(3,right)]:
                test=budget_test(limits)
                ws.cell(row,col,f'=IF({test},"Within original budget","Exceeds original budget")')
            row+=1
            for label,key in [('Search method','method'),('Search status','status'),('Designs simulated','evaluations'),('All grid combinations checked','complete')]:
                ws.cell(row,1,label)
                for col,run in [(2,a),(3,b)]:ws.cell(row,col,run.get('search',{}).get(key))
                row+=1
            row+=3
        for line in ws:
            for cell in line:
                if cell.data_type=='f':cell.number_format='#,##0.0000;[Red](#,##0.0000);0.0000'
        ws.page_setup.orientation='landscape';ws.page_setup.fitToWidth=1;ws.page_setup.fitToHeight=0;ws.sheet_properties.pageSetUpPr.fitToPage=True
    searches=[run for run in result['results'] if run.get('search')]
    if searches:
        ws=w.create_sheet('Sizing search');header(ws,1,['Solution','Method','Budget policy','Complete on grid','Simulated designs','Grid combinations after budget pruning','Component','Minimum','Technical maximum','Effective grid maximum','Size step','Status'])
        for run in searches:
            info=run['search']
            for a in info.get('axes') or [{}]:ws.append([run['name'],info.get('method'),info.get('budget_policy'),info.get('complete'),info.get('evaluations'),info.get('combinations'),a.get('key'),a.get('min'),a.get('technical_max'),a.get('effective_max'),a.get('step'),info.get('error') or info.get('status')])
        ws.freeze_panes='B2'
        for col in range(1,13):ws.column_dimensions[L(col)].width=30


def write_pareto_frontiers(w,result,maps):
    """Export every saved Pareto point with units and a live selected-size flag.

    Objective values are snapshots of simulated designs; Excel capacity edits do
    not pretend to run a new search. The financial/dispatch sheets remain linked.
    """
    mapping={m['name']:m for m in maps}
    for index,run in enumerate(result['results'],1):
        pareto=run.get('search',{}).get('pareto')
        if not pareto:continue
        objectives=pareto.get('objectives',[]);points=pareto.get('points',[])
        name=f'Pareto {index}'
        if name in w.sheetnames:del w[name]
        ws=w.create_sheet(name);currency=run.get('inputs',{}).get('settings',result['project']['settings']).get('base_currency','')
        horizon=pareto.get('horizon_years',run.get('inputs',{}).get('settings',result['project']['settings']).get('life'))
        notes=[
            'Engreen | Pareto frontier — '+run['name'],
            ('Complete search on the selected discrete grid.' if pareto.get('exact') else 'Sampled search; unevaluated designs may improve these results.')+f' Horizon: {horizon} years. Currency: {currency}.',
            str(pareto.get('status') or ('No feasible Pareto designs found.' if not any(point.get('feasible') for point in points) else 'Feasible non-dominated alternatives; no unique optimum across all objectives.')),
            'Objective values are saved search results. Editing capacities does not recompute this frontier; change inputs and rerun optimization on the site.',
            'Initial representative: '+str(pareto.get('representative_id') or 'None')+'. '+str(pareto.get('representative_rule') or ''),
            'Displayed solution follows the selected capacities in Energy. Selecting a different frontier design on the site reruns dispatch and finances with all its capacities together.',
            'NPV is versus simulated BAU and includes monetized unserved energy. LCOE uses direct PV + BESS costs before support and useful PV generation. Service is a share of total horizon demand. CO2 is cumulative operating emissions, without embodied emissions.',
        ]
        precision=pareto.get('optimization_precision','Quick')
        if precision in ('Standard','Detailed'):
            source='a shortlist and nearby designs after screening' if precision=='Standard' else 'all evaluated candidates'
            notes[3]=f"{precision} search. The displayed frontier uses the {horizon}-year project schedule for {source}. Applying a design reruns dispatch and finances."
        elif pareto.get('sizing_year'):
            notes[3]=f"Search uses year {pareto['sizing_year']} projected over {horizon} years. Final results simulate the selected sizes with the project’s annual assumptions. Rerun to update the frontier."
        for row,note in enumerate(notes,1):
            ws.cell(row,1,note);ws.cell(row,1).data_type='s';ws.merge_cells(start_row=row,start_column=1,end_row=row,end_column=8);ws.cell(row,1).alignment=Alignment(wrap_text=True,vertical='top');ws.row_dimensions[row].height=32 if row>1 else 28
        ws['A1'].font=Font(name='Calibri',size=15,bold=True,color='172F49')
        units=lambda objective:str(objective.get('unit','')).replace('currency',currency)
        labels=['Design','Displayed solution','Feasible','Constraint violation',f'Gross initial investment [{currency}]',f'Net initial investment [{currency}]']
        labels += [f'{o["label"]} [{units(o)}; {"maximize" if o.get("direction")=="max" else "minimize"}]' for o in objectives]
        size_labels={'pv':('PV','kWp'),'battery':('BESS','kWh'),'power':('PCS','kW'),'diesel':('Diesel','kW'),'grid':('Grid limit','kW')}
        for prefix in ['Selected sizing input','Total installed','New capacity']:
            labels += [f'{prefix} · {size_labels[key][0]} [{size_labels[key][1]}]' for key in KEYS]
        header(ws,9,labels);ws.row_dimensions[9].height=58
        selected_first=7+len(objectives);m=mapping.get(run['name'])
        for row,point in enumerate(points,10):
            values=[point.get('id'),None,bool(point.get('feasible')),point.get('violation'),point.get('gross_capex'),point.get('net_capex')]
            values += [point.get('values',{}).get(o['key'],point.get('metrics',{}).get(o['key'])) for o in objectives]
            for scope in ['sizes','total_sizes','new_sizes']:values += [point.get(scope,{}).get(key) for key in KEYS]
            for column,value in enumerate(values,1):
                ws.cell(row,column,value)
                if isinstance(value,str):ws.cell(row,column).data_type='s'
                if isinstance(value,(int,float)) and not isinstance(value,bool):ws.cell(row,column).number_format='#,##0.00;[Red](#,##0.00);0.00'
            if m:
                checks=[]
                for position,key in enumerate(KEYS):
                    selected=f'Energy!$C${m["size_row"]+position}';candidate=f'{L(selected_first+position)}{row}'
                    checks.extend([f'{selected}<={candidate}+1E-7',f'{selected}>={candidate}-1E-7'])
                ws.cell(row,2,'=IF(AND('+','.join(checks)+'),"Displayed","")')
            else:ws.cell(row,2,'Displayed' if all(point.get('sizes',{}).get(key)==run['result']['sizes'].get(key) for key in KEYS) else '')
            for column,objective in enumerate(objectives,7):
                if objective['key']=='lcoe_net':ws.cell(row,column).number_format='#,##0.0000;[Red](#,##0.0000);0.0000'
                elif objective['key']=='irr_vs_bau_pct':ws.cell(row,column).number_format='0.00'
                elif objective['key']=='served_pct':ws.cell(row,column).number_format='0.000'
        ws.auto_filter.ref=f'A9:{L(len(labels))}{max(9,ws.max_row)}';ws.freeze_panes='C10'
        for column in range(1,len(labels)+1):ws.column_dimensions[L(column)].width=21 if column>6 else 19
        ws.column_dimensions['A'].width=24
        ws.sheet_view.showGridLines=False;ws.print_title_rows='9:9';ws.page_setup.orientation='landscape';ws.page_setup.fitToWidth=1;ws.page_setup.fitToHeight=0;ws.sheet_properties.pageSetUpPr.fitToPage=True
        ws.oddFooter.left.text='Engreen · Pareto frontier';ws.oddFooter.right.text='Page &P of &N'


def write_investment_returns(w,result,maps):
    """Editable incremental flows; only a rate certified for those flows is displayed.

    Excel IRR() alone cannot establish that the investment has a unique root.
    A changed linked flow invalidates the saved certificate and requires a rerun.
    """
    if 'Investment returns' in w.sheetnames:del w['Investment returns']
    ws=w.create_sheet('Investment returns');ws.freeze_panes='D10'
    for column,width in [('A',15),('B',22),('C',22),('D',23),('E',29),('F',23),('G',26),('H',24),('I',24),('J',19)]:ws.column_dimensions[column].width=width
    mapping={m['name']:m for m in maps};row=1
    for run in result['results']:
        m=mapping[run['name']];r=run['result'];p=run.get('inputs') or result['project'];life=len(p['years'])
        start=row;first=start+9;last=first+life
        ws.cell(start,1,'Investment returns versus BAU · '+run['name']);ws.merge_cells(start_row=start,start_column=1,end_row=start,end_column=10);ws.cell(start,1).font=Font(bold=True,size=14)
        notes=[
            'Economic IRR solves 0 = incremental CF0 + sum(incremental CFt / (1 + IRR)^t). Incremental means project minus simulated BAU; CF0 includes net investment.',
            'Economic flows include monetized unserved energy. Financial flows remove that valuation: financial incremental flow = economic incremental flow + project ENS cost - BAU ENS cost.',
            'The displayed IRR is the unique root certified by the site. If any linked flow changes, the status becomes RERUN_REQUIRED; rerun the project to check root uniqueness. Missing, zero-investment and multiple-root cases are not shown as zero.',
        ]
        for offset,note in enumerate(notes,1):
            ws.cell(start+offset,1,note);ws.merge_cells(start_row=start+offset,start_column=1,end_row=start+offset,end_column=10);ws.cell(start+offset,1).alignment=Alignment(wrap_text=True);ws.row_dimensions[start+offset].height=34
        project_abs=m['absolute_npv'];bau_abs=m.get('bau_absolute_npv')
        project_flow=int(re.search(r'H(\d+)$',project_abs).group(1))+60;project_ens=project_flow-8
        bau_flow=int(re.search(r'H(\d+)$',bau_abs).group(1))+60 if bau_abs else None;bau_ens=bau_flow-8 if bau_flow else None
        header(ws,start+8,['Year','BAU economic flow','Project economic flow','Incremental economic flow','BAU ENS valuation','Project ENS valuation','Incremental financial flow','Economic flow at run','Financial flow at run','Matches saved run'])
        saved_e=r.get('incremental_cash_flows');saved_f=r.get('financial_incremental_cash_flows')
        valid_snapshots=bool(bau_abs and isinstance(saved_e,list) and isinstance(saved_f,list) and len(saved_e)==life+1 and len(saved_f)==life+1 and all(isinstance(v,(int,float)) and not isinstance(v,bool) and math.isfinite(v) for v in saved_e+saved_f))
        for year in range(life+1):
            at=first+year;col=L(year+4);ws.cell(at,1,year)
            ws.cell(at,2,f"='Business Plan'!{col}{bau_flow}" if bau_abs else '=""')
            ws.cell(at,3,f"='Business Plan'!{col}{project_flow}")
            ws.cell(at,4,f'=C{at}-B{at}' if bau_abs else '=""')
            ws.cell(at,5,f"='Business Plan'!{col}{bau_ens}" if bau_abs and year else 0 if bau_abs else '=""')
            ws.cell(at,6,f"='Business Plan'!{col}{project_ens}" if year else 0)
            ws.cell(at,7,f'=D{at}+F{at}-E{at}' if bau_abs else '=""')
            if valid_snapshots:
                ws.cell(at,8,saved_e[year]);ws.cell(at,9,saved_f[year]);ws.cell(at,10,f'=IF(AND(ABS(D{at}-H{at})<=1E-6,ABS(G{at}-I{at})<=1E-6),1,0)')
            for c in range(2,10):ws.cell(at,c).number_format='#,##0.00;[Red](#,##0.00);0.00'
        for offset,key,label,explanation in [(5,'irr','Economic IRR versus BAU','Includes the assigned value of unserved energy; this is the optimization IRR.'),(6,'financial_irr','Financial IRR versus BAU','Excludes unserved-energy valuation; revenues and modeled cash costs remain.')]:
            at=start+offset;status=r.get(key+'_status') or ('NOT_CALCULATED' if bau_abs else 'NO_BAU_REFERENCE')
            if not bau_abs or r.get('irr_basis')!='Versus BAU':status='NO_BAU_REFERENCE' if not bau_abs else 'NOT_CALCULATED'
            value=r.get(key)
            if status=='OK_UNIQUE' and (not isinstance(value,(int,float)) or isinstance(value,bool) or not math.isfinite(value)):status='INVALID_CASH_FLOW'
            if status=='OK_UNIQUE' and not valid_snapshots:status='NOT_CALCULATED'
            ws.cell(at,1,label);ws.merge_cells(start_row=at,start_column=1,end_row=at,end_column=3)
            ws.cell(at,5,f'=IF(SUM(J{first}:J{last})={life+1},"{status}","RERUN_REQUIRED")' if valid_snapshots else status)
            ws.cell(at,4,f'=IF(E{at}="OK_UNIQUE",{repr(float(value))},"n.a.")' if status=='OK_UNIQUE' else '="n.a."');ws.cell(at,4).number_format='0.00%'
            ws.cell(at,6,explanation);ws.merge_cells(start_row=at,start_column=6,end_row=at,end_column=10);ws.cell(at,6).alignment=Alignment(wrap_text=True);ws.row_dimensions[at].height=34
            ws.cell(at,4).fill=PatternFill('solid',fgColor=BLUE)
        start_bp=project_flow-65
        for offset,label,irrow in [(3,'Economic IRR versus BAU',start+5),(4,'Financial IRR versus BAU',start+6)]:
            w['Business Plan'].cell(start_bp+offset,6,label);w['Business Plan'].cell(start_bp+offset,8,f"='Investment returns'!D{irrow}");w['Business Plan'].cell(start_bp+offset,8).number_format='0.00%'
        m['irr_vs_bau']=f"'Investment returns'!D{start+5}";m['financial_irr_vs_bau']=f"'Investment returns'!D{start+6}"
        row=last+4
    ws.sheet_properties.pageSetUpPr.fitToPage=True;ws.page_setup.orientation='landscape';ws.page_setup.fitToWidth=1;ws.page_setup.fitToHeight=0


def write_currency_assumptions(w,result):
    audit=result.get('_reporting_currency_audit')
    if not audit:return
    if 'Currency assumptions' in w.sheetnames:del w['Currency assumptions']
    ws=w.create_sheet('Currency assumptions');ws['A1']='Engreen | Currency assumptions and entered amounts';ws.merge_cells('A1:H1')
    ws['A2']='All editable financial inputs and output formulas in this workbook use the reporting currency. Source amounts below are an audit record, not another charge. Fixed exchange rates apply to the full study; percentages, IRR and energy are unchanged.';ws.merge_cells('A2:H3');ws['A2'].alignment=Alignment(wrap_text=True)
    for row,(label,value) in enumerate([('Calculation currency',audit['calculation_currency']),('Workbook reporting currency',audit['reporting_currency']),('Reporting rate: 1 calculation unit = reporting units',audit['reporting_rate']),('Reporting rate date',audit['reporting_date']),('Reporting rate source',audit['reporting_source'])],5):ws.cell(row,1,label);ws.cell(row,2,value)
    header(ws,11,['Scenario / reference','Input path','Entered amount','Input currency','1 input unit = calculation units','Calculation amount','Calculation currency','Reporting amount'])
    records=[('Reference inputs',(audit.get('input_conversion') or {}).get('records',[]))]
    records.extend((run['name'],run.get('inputs',{}).get('_currency_conversion',{}).get('records',[])) for run in result['results'])
    for name,rows in records:
        for record in rows:
            value=record['converted'];reported=value*audit['reporting_rate'] if isinstance(value,(int,float)) and not isinstance(value,bool) else value
            ws.append([name,record['path'],record['entered'],record['currency'],record['rate'],value,record['calculation_currency'],reported])
    ws.freeze_panes='C12';ws.auto_filter.ref=f'A11:H{max(11,ws.max_row)}'
    for col,width in [('A',29),('B',43),('C',23),('D',16),('E',24),('F',24),('G',20),('H',24)]:ws.column_dimensions[col].width=width
    for row in ws.iter_rows(min_row=12):
        for cell in row:
            cell.alignment=Alignment(wrap_text=True,vertical='top')
            if isinstance(cell.value,(int,float)):cell.number_format='#,##0.000000;[Red](#,##0.000000);0.000000'
    ws.sheet_properties.pageSetUpPr.fitToPage=True;ws.page_setup.orientation='landscape';ws.page_setup.fitToWidth=1;ws.page_setup.fitToHeight=0;ws.print_title_rows='11:11'

def export_workbook(template,result):
    if result.get('dispatch_window') or any(a.get('estimated') for run in result['results']
            for side in ('result','bau') for a in (run.get(side) or {}).get('annual',[])):
        raise ValueError('Full interval formulas require a dispatch for every year. Use the combined annual workbook and export simulated dispatch years separately.')
    estimate=sum(len(x['result']['dispatch'])+(len(x['bau'].get('dispatch',[])) if x.get('bau') else 0) for x in result['results'])+max(100,len(result['project']['years'])+80)*len(result['results'])+100
    if estimate>1048576:raise ValueError('The formula workbook exceeds Excel’s 1,048,576 combined-row limit. Use Download dispatch Excel (.xlsx): that dedicated export splits dispatch by economic year. For the full formula workbook, export fewer scenarios or years; the complete JSON export remains available.')
    result=currency_inputs.report_result(result)
    base=system_config.apply(copy.deepcopy(result['project']));base['settings']={**sizing_search.DEFAULTS,**existing_assets.DEFAULTS,**base['settings']};p=base;w=openpyxl.load_workbook(template);fill_inputs(w,p);R=refs();energy=w['Energy'];bp=w['Business Plan'];bq=w['BoQ'];w.calculation=CalcProperties(calcId=191029,fullCalcOnLoad=True,forceFullCalc=True)
    selection=cash_flow_report.financial_kpis(result)
    if selection is not None:base['financial_kpis']=selection
    kpi_schedules=[]
    category_refs=demand.write_study(w,p,header)
    audit=None;investment_sheet=None;ipos=1
    if any(investment.preliminary({**base,**run.get('inputs',{})}) for run in result['results']):
        if 'Investment' in w.sheetnames:del w['Investment']
        investment_sheet=w.create_sheet('Investment');investment_sheet.freeze_panes='C5'
    if any(x['case'].get('changes') for x in result['results']):
        if 'Scenario inputs' in w.sheetnames:del w['Scenario inputs']
        audit=w.create_sheet('Scenario inputs');audit['A1']='Resolved assumptions — formulas for each scenario use its own values.'
        for col,width in [('A',25),('B',50),('C',30),('D',30)]:audit.column_dimensions[col].width=width
    for ws in [energy,bp,bq]:
        for merged in list(ws.merged_cells.ranges):ws.unmerge_cells(str(merged))
        ws.delete_rows(1,ws.max_row);ws.freeze_panes='B7';ws.sheet_view.showGridLines=False
        ws.column_dimensions['A'].width=12;ws.column_dimensions['B'].width=30
        for c in range(3,98):ws.column_dimensions[L(c)].width=19
    for col,width in [('A',3),('B',12),('C',72),('D',9),('E',13),('F',20),('G',22),('H',22)]:bq.column_dimensions[col].width=width
    bq.freeze_panes='E10';bq.print_title_rows='8:9'
    bq.page_setup.orientation='landscape';bq.page_setup.paperSize=bq.PAPERSIZE_A4
    bq.page_setup.fitToWidth=1;bq.page_setup.fitToHeight=0
    bq.oddFooter.left.text='Engreen';bq.oddFooter.right.text='Page &P of &N'
    energy['A1']='Engreen | Energy results';energy.merge_cells('A2:M3');energy['A2']='Optional Excel report. Edit green Selected size cells to recalculate energy, finances and the selected investment estimate. PCS power follows battery capacity and the fixed C-rate. Suggested sizes remain unchanged. Structural changes and a new optimization must be run on the site.';energy['A2'].alignment=Alignment(wrap_text=True)
    overview_height=max(100,len(p['years'])+80)
    epos=overview_height*len(result['results'])+20;bpos=1;fpos=1;result_maps=[];bau_refs={};bau_assets={};budgets={}
    for si,run in enumerate(result['results']):
        p={**copy.deepcopy(base),**copy.deepcopy(run.get('inputs',{}))};R=refs();fix=lambda f:f
        if audit is not None:R,fix=scenario_input_refs(audit,p,run['name'])
        erow_start=epos;brow_start=bpos;frow_start=fpos;investment_start=ipos
        top=si*overview_height+5;energy.cell(top,1,run['name']);header(energy,top+1,['Component','Suggested size','Selected size','Unit','Sizing interpretation','Reference retained','Total installed','New capacity priced']);z=run['result']['sizes'];sr={}
        original=run.get('suggested_sizes',z)
        for i,k in enumerate(KEYS,top+2):
            energy.cell(i,1,k);energy.cell(i,2,original[k]);energy.cell(i,3,z[k] if run['manual_override'] else f'=B{i}');energy.cell(i,4,'kWp' if k=='pv' else 'kWh' if k=='battery' else 'kW');energy.cell(i,3).fill=PatternFill('solid',fgColor=GREEN);sr[k]=f'Energy!$C${i}'
        energy.cell(top+4,3,f'={sr["battery"]}*{R["c_rate"]}')
        energy.cell(top+4,3).fill=PatternFill('solid',fgColor=BLUE)
        energy.cell(top+4,3).comment=openpyxl.comments.Comment('Power follows battery capacity times the fixed project C-rate, including manually selected sizes.','Engreen')
        if p['settings']['system']=='Off-grid':energy.cell(top+6,3,0)
        nonnegative=DataValidation(type='decimal',operator='greaterThanOrEqual',formula1=0,allow_blank=False);nonnegative.error='Enter a non-negative selected size.';nonnegative.showErrorMessage=True;nonnegative.errorStyle='stop';energy.add_data_validation(nonnegative);nonnegative.add(f'C{top+2}:C{top+3}');nonnegative.add(f'C{top+5}:C{top+6}')
        for r in range(top+2,top+7):energy.cell(r,5,f'=IF(C{r}=B{r},"Suggested size","Manual override")')
        if 'configuration' in p:
            for i,k in enumerate(KEYS,top+2):
                if not system_config.selected(p,k):
                    energy.cell(i,3,0);energy.cell(i,5,'Excluded in System setup; enable and rerun to add this component.');sr[k]='0'
        total_refs={};new_refs={};kept_refs={}
        keep=f'AND({R["use_bau"]},{R["retain_bau_sizes"]})'
        for i,key in enumerate(KEYS,top+2):
            reference_ref=f'BAU!$B${7+KEYS.index(key)}';chosen=sr[key]
            if key=='power':
                if existing_assets.power_mode(p,'bau_components')=='C-rate':reference_ref=f'BAU!$B$8*{R["bau_c_rate"] if p["settings"].get("bau_power_mode")=="C-rate" else R["c_rate"]}'
                total=f'({total_refs["battery"]})*{R["c_rate"]}';kept=f'IF({keep},MIN({reference_ref},{total}),0)';new=f'MAX(0,({total})-({kept}))'
            else:
                active=system_config.selected(p,key);additional=existing_assets.optimized(p,key)
                total='0' if not active else f'IF({keep},{reference_ref}+({chosen}),{chosen})' if additional else chosen
                kept=f'IF({keep},MIN({reference_ref},{total}),0)';new=f'MAX(0,({total})-({kept}))'
            energy.cell(i,6,'='+kept);energy.cell(i,7,'='+total);energy.cell(i,8,'='+new)
            kept_refs[key]=f'Energy!$F${i}';total_refs[key]=f'Energy!$G${i}';new_refs[key]=f'Energy!$H${i}'
            energy.cell(i,5,'Derived from battery capacity and C-rate' if key=='power' else 'Additional size when BAU retention is on' if existing_assets.optimized(p,key) else 'Fixed final installed total')
        energy.cell(top+7,1,'Retained existing PV');energy.cell(top+7,3,'='+kept_refs['pv']);energy.cell(top+7,4,'kWp')
        energy.cell(top+8,1,'Total operating PV');energy.cell(top+8,3,'='+total_refs['pv']);energy.cell(top+8,4,'kWp')
        ac=inverter_ref(energy,p,R)
        if ac:
            energy.cell(top+8,5,'New PV inverter (kW AC)')
            energy.cell(top+8,6,'='+ac)
        energy.cell(top+9,1,'Chart start interval');energy.cell(top+9,2,1);energy.cell(top+9,2).fill=PatternFill('solid',fgColor=GREEN)
        if investment.preliminary(p):
            br=write_preliminary_investment(investment_sheet,ipos,p,new_refs,R)
            investment_sheet.cell(ipos,1).value+=' · '+str(run['name'])
            ipos+=br['height']
        else:
            bq.cell(bpos,2,'Engreen | BoQ — '+run['name']);bq.cell(bpos+1,3,'Reference: ADV item and tax bases; approved container and spare-meter corrections. Rates require project validation.');br=write_boq(bq,bpos,p,new_refs,R);bpos+=100
        limits=budget_limits(br,run.get('budget_reference') or run['case'])
        budgets[run['name']]=limits
        energy.cell(top+10,1,'Budget check')
        if run['case']['budget_mode']=='None':
            energy.cell(top+10,2,'No budget applied')
        else:
            energy.cell(top+10,2,f'=IF({budget_test(limits)},"Within budget","EXCEEDS BUDGET")')
        if limits:
            for i,(scope,spent,limit) in enumerate(limits):
                n=top+10+i
                energy.cell(n,4,scope+' budget')
                energy.cell(n,5,limit)
                energy.cell(n,6,'Counted')
                energy.cell(n,7,'='+spent)
                energy.cell(n,8,'Remaining')
                energy.cell(n,9,f'=E{n}-G{n}')
            energy.cell(top+10,10,'Outside budget')
            energy.cell(top+10,11,'='+br['gross']+'-('+budget_sum(limits)+')')
        ranges=dispatch_formulas(energy,epos,run['result']['dispatch'],p,total_refs,R,retained_refs=kept_refs);first=epos;epos+=len(run['result']['dispatch'])+4
        # Service limits remain editable and independently optional in native Excel.
        sums=lambda col:'+'.join(f'SUM({col}{a}:{col}{b})*{R["step"]}*I{a}' for a,b in ranges.values())
        total_test=f'IF({R["limit_unserved"]},({sums("AD")})<=({sums("J")})*{R["max_unserved_pct"]}/100+1E-6,TRUE)'
        priority_test=f'IF(AND({R["limit_priority_unserved"]},{R["priority_mode"]}<>"None"),({sums("AG")})<=({sums("F")})*(1+{R["load_margin"]}/100)*{R["priority_unserved_pct"]}/100+1E-6,TRUE)'
        if p['settings'].get('growth_enabled'):
            da,db=ranges[min(5,len(ranges))]
            total_test=f'AND({total_test},IF({R["limit_unserved"]},SUM(AD{da}:AD{db})<=SUM(J{da}:J{db})*{R["max_unserved_pct"]}/100+1E-6,TRUE))'
            priority_test=f'AND({priority_test},IF(AND({R["limit_priority_unserved"]},{R["priority_mode"]}<>"None"),SUM(AG{da}:AG{db})<=SUM(F{da}:F{db})*(1+{R["load_margin"]}/100)*{R["priority_unserved_pct"]}/100+1E-6,TRUE))'
        energy.cell(top+11,1,'Energy limits only' if p['settings'].get('service_enabled') else 'Service target check');energy.cell(top+11,2,f'=IF(AND(NOT({R["limit_unserved"]}),OR(NOT({R["limit_priority_unserved"]}),{R["priority_mode"]}="None")),"No service maxima",IF(AND({total_test},{priority_test}),"Within service targets","EXCEEDS SERVICE TARGET"))')
        if p['settings'].get('reserve_design_enforced',False):
            energy.cell(top+12,1,'Percentile design power and available reserve at blackout onset are checked by the site. Rerun after changing sizes or operating rules.');energy.merge_cells(start_row=top+12,start_column=1,end_row=top+12,end_column=13);energy.cell(top+12,1).alignment=Alignment(wrap_text=True)
        bau_npv=None
        if run.get('bau_ref'):
            if run['bau_ref'] not in bau_refs:raise ValueError('Shared BAU result is missing from this report.')
            bau_npv=bau_refs[run['bau_ref']]
        elif run['bau']:
            bz=run['bau']['sizes'];bsr={k:f'BAU!$B${7+i}' for i,k in enumerate(KEYS)}
            if existing_assets.power_mode(p,'bau_components')=='C-rate':bsr['power']=f'({bsr["battery"]}*{R["bau_c_rate"] if p["settings"].get("bau_power_mode")=="C-rate" else R["c_rate"]})'
            if p['settings']['system']=='Off-grid':bsr['grid']='0'
            if existing_assets.independent(p):bbr=dict(gross='BAU!B15',assets={k:'0' for k in KEYS},cost=lambda _: '0')
            elif investment.preliminary(p):
                bbr=write_preliminary_investment(investment_sheet,ipos,p,bsr,R,True)
                investment_sheet.cell(ipos,1).value+=' · '+str(run['name'])
                ipos+=bbr['height']
            else:
                bq.cell(bpos,2,'BoQ asset basis — BAU '+run['name']);bbr=write_boq(bq,bpos,p,bsr,R,baseline=True);bpos+=100
            bauranges=dispatch_formulas(energy,epos,run['bau']['dispatch'],p,bsr,R,True);epos+=len(run['bau']['dispatch'])+4
            bau_npv=business_plan(bp,fpos,p,bsr,R,bbr,bauranges,True);bau_refs[run['name']]=bau_npv;bau_assets[run['name']]=bbr['assets'];fpos+=95
        project_bp_start=fpos
        npvref=business_plan(bp,fpos,p,total_refs,R,br,ranges,False,bau_npv,bau_assets.get(run.get('bau_ref') or run['name']),kept_refs);fpos+=95
        ar=top+13;header(energy,ar,['Year','Load kWh','Served kWh','Unserved kWh','Households','Businesses','Anchor loads','HH load kWh','Business kWh','Anchor kWh','PV kWh','Grid kWh','Diesel kWh'])
        for y in p['years']:
            r=ar+y['year'];yr=6+y['year'];a,b=ranges[y['year']];af=f'I{a}';dt=R['step'];energy.cell(r,1,y['year'])
            for c,col in [(2,'J'),(3,'AE'),(4,'AD'),(8,'AK'),(9,'AL'),(10,'AM'),(11,'L'),(12,'AA'),(13,'AC')]:energy.cell(r,c,f'=SUM({col}{a}:{col}{b})*{dt}*{af}')
            for c,col in [(5,'C'),(6,'D'),(7,'E')]:energy.cell(r,c,f'=Years!{col}{yr}')
        if category_refs:
            for j,title in enumerate(['Users','New users','PV factor','Demand hours','Served hours','Hours missed vs target'],5):
                energy.cell(ar,j).value=title
            for n,(links,annual) in enumerate(zip(category_refs,run['result']['annual']),1):
                values=[f'=Demand!C{links["row"]}',f'=Demand!I{links["row"]}',f'=Years!Y{6+n}',annual.get('demand_hours'),annual.get('service_hours'),annual.get('service',{}).get('shortfall_h')]
                for j,v in enumerate(values,5):energy.cell(ar+n,j).value=v
        if run['result'].get('service'):
            check=run['result']['service']
            energy.cell(top+9,5,'Service hours at simulation')
            verdict='Below target' if check['shortfall_h']>0 else 'Met'
            energy.cell(top+9,7,f'{check.get("aggregation","Each period")} · {verdict} · {check["failed"]} of {check["periods"]} periods below target. Rerun after edits.')
            service_periods_sheet(w,run)
        chartrow=ar+len(p['years'])+3
        header(energy,chartrow,['Interval','Load','PV','Battery','Grid','Diesel','Unserved','SOC'])
        for i in range(48):
            r=chartrow+i+1;energy.cell(r,1,f'=$B${top+9}+{i}')
            for c,col in [(2,'J'),(3,'L'),(4,'AB'),(5,'AA'),(6,'AC'),(7,'AD'),(8,'AF')]:energy.cell(r,c,f'=IF(A{r}>{len(run["result"]["dispatch"])},NA(),INDEX({col}{first}:{col}{first+len(run["result"]["dispatch"])-1},A{r}))')
        chart=LineChart();chart.title='Dispatch · '+run['name'];chart.y_axis.title='kW';chart.add_data(Reference(energy,min_col=2,max_col=7,min_row=chartrow,max_row=chartrow+48),titles_from_data=True);chart.set_categories(Reference(energy,min_col=1,min_row=chartrow+1,max_row=chartrow+48));chart.width=24;chart.height=11;energy.add_chart(chart,f'O{top+1}')
        soc=LineChart();soc.title='Stored battery energy';soc.y_axis.title='kWh';soc.add_data(Reference(energy,min_col=8,max_col=8,min_row=chartrow,max_row=chartrow+48),titles_from_data=True);soc.set_categories(Reference(energy,min_col=1,min_row=chartrow+1,max_row=chartrow+48));soc.width=24;soc.height=8;energy.add_chart(soc,f'O{top+24}')
        result_maps.append(dict(name=run['name'],size_row=top+2,total_size_refs=total_refs,new_size_refs=new_refs,retained_size_refs=kept_refs,dispatch_ranges=ranges,absolute_npv=npvref,bau_absolute_npv=bau_npv,objective_npv=f"'Business Plan'!H{project_bp_start+6}",net_investment=f"'Business Plan'!D{project_bp_start+30}",grants=f"'Business Plan'!D{project_bp_start+26}",lcoe_gross=f"'Business Plan'!H{project_bp_start+23}",boq_gross=br['gross'],assets=br['assets'],reserve_ref=R['reserve'],dod_ref=R['dod'],annual_first=ar+1,annual_last=ar+len(p['years']),budget_check=f'Energy!B{top+10}',service_check=f'Energy!B{top+11}'))
        if audit is not None:
            if investment_sheet is not None:
                for row in investment_sheet.iter_rows(min_row=investment_start,max_row=max(investment_start,ipos-1)):
                    for cell in row:
                        if cell.data_type=='f':cell.value=fix(cell.value)
            for ws,lo,hi in [(energy,top,top+overview_height-1),(energy,erow_start,epos-1),(bp,frow_start,fpos-1),(bq,brow_start,bpos-1)]:
                for row in ws.iter_rows(min_row=lo,max_row=hi):
                    for x in row:
                        if x.data_type=='f':x.value=fix(x.value)
        # PBP is a financial year-end crossing, not an economic ENS valuation.
        # Link to the editable Cash Flow sheet so changing annual prices or WACC
        # updates the Business Plan summary without a stale simulated snapshot.
        flow_sheet=cash_flow_report.add_cash_flow(w,{**run,'inputs':p},links=result_maps[-1],index=si+1,fix=fix,category_refs=category_refs,kpi_schedules=kpi_schedules)
        pbp_row=project_bp_start+11  # Business Plan output row 12; row 9-11 is an explanatory merged note.
        bp.cell(pbp_row,6,'Discounted PBP versus BAU [years]')
        payback_source=next((cell.row for cell in flow_sheet['B'] if cell.value=='Discounted payback vs BAU'),None)
        if payback_source is not None:
            bp.cell(pbp_row,8,f"='{flow_sheet.title}'!D{payback_source}")
        else:
            bp.cell(pbp_row,8,'BAU required')
        for column in (6,8):
            bp.cell(pbp_row,column).font=Font(name='Calibri',bold=True,color='087166')
            bp.cell(pbp_row,column).fill=PatternFill('solid',fgColor=GREEN)

    if epos>1048576:raise ValueError('Combined dispatch exceeds the Excel row limit. Export fewer scenarios per workbook.')
    for ws in [energy,bp,bq]:
        for row in ws:
            for c in row:
                if c.value is not None:
                    if not c.font.bold:c.font=Font(name='Calibri',size=11,color='000000')
                    if ws!=bq and (c.data_type=='f' or isinstance(c.value,(int,float))):c.number_format='#,##0.00;[Red](#,##0.00);0.00'
        ws.sheet_properties.pageSetUpPr.fitToPage=True
    if bpos>1:bq.print_area=f'B1:{"I" if bq.max_column>=9 else "H"}{bpos-8}'
    else:
        del w['BoQ']
        w['BoQ rates'].sheet_state='hidden'
    if investment_sheet is not None:
        investment_sheet.sheet_properties.pageSetUpPr.fitToPage=True;investment_sheet.page_setup.orientation='landscape';investment_sheet.page_setup.fitToWidth=1;investment_sheet.page_setup.fitToHeight=0
    # The metadata stores locations, not a second source for physical calculations.
    write_investment_returns(w,result,result_maps)
    w['Methodology']['A40']='Output map (for rerun and verification)';w['Methodology']['B40']=json.dumps(result_maps)
    w['Methodology']['A45']='Calculation model revision';w['Methodology']['B45']='2026-12-10-PV-BESS'
    w['Methodology']['A47']='Investment method';w['Methodology']['B47']=cost_method_label(base,base['settings'].get('investment_mode','Detailed BoQ'))
    w['Methodology']['A44']='Diesel startup and BESS controls'
    w['Methodology']['B44']='Exact sequential startup and service phases within each input row. Powers are interval averages. Total diesel includes BESS recharge; PV balance uses PV charge only. Startup and recharge details and both phase SOC balances are in Energy columns AS:CS. Power is constant inside each input interval. Priority-only startup disconnects non-priority demand; this remains unserved energy.'
    write_search_comparison(w,result,result_maps,budgets)
    write_pareto_frontiers(w,result,result_maps)
    write_currency_assumptions(w,result)
    save_input_metadata(w,base)
    cash_flow_report.write_financial_kpis(w,selection,kpi_schedules,result_maps)
    out=io.BytesIO();w.save(out);return out.getvalue()
