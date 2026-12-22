import json,base64,io,copy
from datetime import datetime,timedelta
from pathlib import Path
import openpyxl
import model,project_io,reports,dispatch_report,currency_inputs

def handle(action,request):
    a=json.loads(request)
    if action=='run':return json.dumps(model.run(a['project'],a.get('overrides'),dispatch_limit=a.get('dispatch_limit')),allow_nan=False)
    if action=='dispatch_year':
        return json.dumps(model.dispatch_year(a['result'],a.get('scenario'),a.get('year')),allow_nan=False)
    if action=='grand_total_template':
        from openpyxl.styles import Font,PatternFill,Alignment
        from openpyxl.comments import Comment
        year=a.get('year');step=a.get('step')
        if type(year)!=int or not 1900<=year<=9900 or type(step) not in (float,int) or step not in (.25,.5,1):
            raise ValueError('Choose a reference year and 15, 30 or 60 minute intervals.')
        start=datetime(year,1,1)
        rows=int((datetime(year+1,1,1)-start).days*24/step)
        w=openpyxl.Workbook();sheet=w.active;sheet.title='Grand Total'
        sheet.freeze_panes='B2';sheet.sheet_view.showGridLines=True;sheet.row_dimensions[1].height=28
        for i,name in enumerate(['Timestamp']+['Year '+str(n) for n in range(1,6)],1):
            col=sheet.cell(1,i,name)
            col.fill=PatternFill('solid',fgColor='193955' if i==1 else '126453' if i in (2,6) else '476780')
            col.font=Font(name='Calibri',bold=True,color='FFFFFF',size=12)
            col.alignment=Alignment(horizontal='center',vertical='center')
            sheet.column_dimensions[col.column_letter].width=24 if i==1 else 18
            if i>1:col.comment=Comment(('Required. ' if i in (2,6) else 'Optional. Leave the entire column empty to interpolate between adjacent supplied years. ')+'Enter one total demand value per interval, using the same unit throughout. Choose kW, kWh or Wh in Engreen.','Engreen')
        for i in range(rows):
            c=sheet.cell(i+2,1,start+timedelta(hours=i*step))
            c.number_format='yyyy-mm-dd hh:mm'
        help_sheet=w.create_sheet('Instructions')
        help_sheet.column_dimensions['A'].width=108
        for n,line in enumerate(['Annual Grand Total profiles','Use one common calendar. Paste total demand values into the Grand Total sheet.',
                                 'Fill every row in Year 1 and Year 5. Year 5 is the reference for demand after growth.',
                                 'If you have a profile for Year 2, Year 3 or Year 4, fill that column completely.',
                                 'Leave any missing year blank. Engreen interpolates each interval between the nearest supplied years.',
                                 'Keep zeros. Do not leave gaps in a supplied year. Paste values only, without formulas.',
                                 'Use the same unit in every column. Select kW, kWh per interval or Wh per interval when importing.',
                                 'User counts belong in Annual assumptions. They do not scale these loads.'],1):
            c=help_sheet.cell(n,1,line);c.font=Font(name='Calibri',size=15 if n==1 else 11,bold=n==1,color='143A52')
            help_sheet.row_dimensions[n].height=25
        out=io.BytesIO();w.save(out);w.close()
        return json.dumps({'xlsx':base64.b64encode(out.getvalue()).decode()})
    if action=='grand_total_preview':
        return json.dumps(project_io.grand_total_preview('input.bin'),allow_nan=False)
    if action=='demand_preview':
        import demand
        return json.dumps(demand.preview('input.bin'),allow_nan=False)
    if action=='validate':
        groups,cases=model.validate(copy.deepcopy(a))
        for case in cases:model.validate(model.scenario_project(a,case))
        return json.dumps({'profiles':len(groups),'scenarios':len(cases),'intervals':len(a['profiles'])})
    if action=='inspect_import':
        return json.dumps(project_io.inspect_import('input.bin',a['name'],a.get('sheet'),a.get('header_row'),a.get('delimiter','auto'),a.get('as_profile',False)),default=str)
    if action=='parse_import':
        return json.dumps(project_io.parse_import('input.bin',a['name'],a.get('options',{})),default=str)
    if action=='import':
        if a['name'].lower().endswith('.xlsx'):
            raw=Path('input.bin').read_bytes();w=openpyxl.load_workbook(io.BytesIO(raw),read_only=True)
            if 'Project' in w.sheetnames and 'Years' in w.sheetnames:return json.dumps({'project':project_io.read_workbook(io.BytesIO(raw))},default=str)
            return json.dumps({'profiles':project_io.import_profile(io.BytesIO(raw),a['name'])},default=str)
        return json.dumps({'profiles':project_io.import_profile('input.bin',a['name'])},default=str)
    if action=='pvgis':return json.dumps(project_io.apply_pvgis(a['project'],a['data'],a['source']),default=str)
    if action=='repeat':return json.dumps(project_io.repeat_profile(a['project'],a['profile'],a['mode'],a.get('start'),a.get('days'),a['columns'],a.get('annualize',False)),default=str)
    if action=='restore_pattern':return json.dumps(project_io.restore_pattern(a['project'],a['profile']),default=str)
    if action=='export':
        if a.get('dispatch_window'):
            raise ValueError('This large run stores one dispatch year at a time. Download the combined annual workbook, cash flow or a separate dispatch year.')
        data=reports.export_workbook('Engreen_Master.xlsx',a);return json.dumps({'xlsx':base64.b64encode(data).decode()})
    if action=='global_report':
        import flex_report
        # The worker transfers the XLSX buffer directly, without a second base64 copy.
        designs=[] if a.get('pareto_archive') else None
        data=flex_report.export(a['project'],a['entry'],archive_designs=designs)
        response=json.dumps({'designs':designs},allow_nan=False) if designs is not None else '{}'
        Path('global-results.xlsx').write_bytes(data)
        return response
    if action=='annual_report':
        import annual_reports
        data=annual_reports.export(a['run'],a['kind'])
        return json.dumps({'xlsx':base64.b64encode(data).decode()})
    if action=='cash_flow_export':
        import cash_flow_report
        data=cash_flow_report.export_cash_flow(a['run'])
        return json.dumps({'xlsx':base64.b64encode(data).decode()})
    if action=='dispatch_export':
        run=a['result'];scenario=a.get('scenario')
        if run.get('dispatch_window'):
            page=model.dispatch_year(run,scenario,a.get('year'))
            settings=next(row['inputs']['settings'] for row in run['results'] if row['name']==scenario)
            # The report needs only the resolved settings and this year's rows.
            run={'project':{'settings':settings},'results':[{'name':scenario,'result':page}]}
        data=dispatch_report.export_dispatch(currency_inputs.report_result(run),scenario,log=print)
        if a.get('archive_binary'):
            Path('dispatch-year.xlsx').write_bytes(data['xlsx'])
            return '{}'
        if a['result'].get('dispatch_window'):
            data['filename']=data['filename'].removesuffix('.xlsx')+f"_year_{a['year']}.xlsx"
        data['xlsx']=base64.b64encode(data['xlsx']).decode()
        return json.dumps(data)
    if action=='template':
        w=openpyxl.load_workbook('Engreen_Master.xlsx');start=datetime.fromisoformat(a['start']);n=int(a['rows']);dt=float(a['step'])
        if not 1<=n<=35136 or dt not in [.25,.5,1]:raise ValueError('Choose 1–35136 intervals and a 15/30/60-minute step.')
        ws=w['Profiles']
        for merged in list(ws.merged_cells.ranges):ws.unmerge_cells(str(merged))
        ws.delete_cols(5,6)
        ws['A1']='Engreen | Load profile template';ws.merge_cells('A1:E1')
        ws['A2']='Supply average load in kW or interval energy in kWh. Priority load is optional. Solar production, grid availability and prices are configured in their own sections.';ws.merge_cells('A2:E4')
        reports.header(ws,6,['profile','timestamp','load_kW','load_kWh','priority_load_kW'])
        ws.column_dimensions['E'].width=24
        for i in range(n):w['Profiles'].cell(i+7,1,'Base');w['Profiles'].cell(i+7,2,start+timedelta(hours=i*dt))
        # A profile template contains only the profile and its explanation.
        for name in list(w.sheetnames):
            if name not in ['Profiles']:del w[name]
        out=io.BytesIO();w.save(out);return json.dumps({'xlsx':base64.b64encode(out.getvalue()).decode()})
    raise ValueError('Unknown operation: '+action)
