import json,base64,io,copy
from datetime import datetime,timedelta
from pathlib import Path
import openpyxl
import model,project_io,reports,dispatch_report,currency_inputs

def handle(action,request):
    a=json.loads(request)
    if action=='run':return json.dumps(model.run(a['project'],a.get('overrides')),allow_nan=False)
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
        data=reports.export_workbook('Engreen_Master.xlsx',a);return json.dumps({'xlsx':base64.b64encode(data).decode()})
    if action=='dispatch_export':
        data=dispatch_report.export_dispatch(currency_inputs.report_result(a['result']),a.get('scenario'),log=print)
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
