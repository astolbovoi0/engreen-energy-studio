"""One global workbook per scenario. Reuse its resolved inputs and original calendars."""
import copy
import gzip
import io
import math
import shutil
import zipfile

from openpyxl import Workbook

import currency_inputs
import flex_dispatch
import flex_econ
import flex_summary
import model
import pareto
from progress import Progress


def _candidates(rows, rate, has_bau, inputs):
    for row in rows:
        full, pv, battery, power, diesel, grid, gross, net, ok, violation, npv, irr, lcoe, ens, emissions, served, status = row
        metrics = dict(npv_vs_bau=npv * rate if has_bau else None,
                       irr_vs_bau_pct=100 * irr if has_bau and irr is not None and status == 'OK_UNIQUE' else None,
                       lcoe_net=None if lcoe is None else lcoe * rate, unserved_kwh=ens,
                       emissions_kg=emissions, served_pct=served)
        sizes=dict(pv=pv, battery=battery, power=power, diesel=diesel, grid=grid)
        resolved=model.existing_assets.resolve(inputs,sizes)
        yield dict(sizes=sizes,total_sizes=resolved['total'],new_sizes=resolved['new'],irr=irr,
                   gross_capex=gross * rate, net_capex=net * rate, feasible=ok, violation=violation,
                   metrics=metrics, values=metrics, irr_status=status, npv=npv * rate,
                   basis='Full horizon' if full else 'Screening')


def _context(project, entry):
    # Scenario inputs already contain all overrides and currency-normalized unit rates.
    # Only the original hourly prices still need normalization.
    rows = [dict(row, _row=i) for i, row in enumerate(project['profiles'],7)]
    inputs = entry['inputs']
    settings = inputs['settings']
    currency_inputs.normalize({'settings': {'base_currency': settings['base_currency']},
                               'currency_inputs':project.get('currency_inputs'), 'profiles':rows})
    p = {**inputs, 'profiles':rows}
    groups = model.profile_rows(p, replay=True)
    calendars = {y['year']:model.availability(groups[y['profile']],settings,entry['case'],y['year'])
                 for y in model.simulated_years(settings,inputs['years'])}
    return p, groups, calendars


def _size_key(sizes):
    return tuple(sizes[k] for k in model.KEYS)


def _records(entry):
    selected = entry['result']['sizes']
    records = list(((entry.get('search') or {}).get('pareto') or {}).get('points') or [])
    if not any(_size_key(r['sizes']) == _size_key(selected) for r in records):
        records.append(dict(sizes=selected, id='selected'))
    return records


def _design(p, groups, calendars, entry, record, selected, replay=False):
    # Small runs keep full dispatch arrays instead of annual start states.
    # Rebuild those states once for the archive, including the selected design.
    missing_starts = replay and selected and any('dispatch_start' not in y
        for y in entry['result']['annual'] if not y.get('estimated'))
    if selected and not missing_starts:
        # Keep the actual saved lifetime results even when the visible dispatch is year 2+.
        first = p['years'][0]
        _, rows = model.operate({**p,'years':[first]}, record['sizes'], groups, calendars, True)
        return {**entry['result'], 'dispatch':rows}
    result = model.evaluate(p,record['sizes'],groups,calendars,entry.get('bau'),True,dispatch_year=1)
    # Quick mode only screened the other designs. Re-evaluate the entire horizon here.
    expected = entry['result']['npv'] if selected else (record.get('metrics') or {}).get('npv_vs_bau')
    if ((selected or (entry.get('search') or {}).get('sizing_method') == 'Full horizon') and expected is not None
            and not math.isclose(result['npv'], expected, rel_tol=1e-8, abs_tol=.01)):
        raise ValueError('Saved Pareto values differ from the current model. Recalculate before exporting.')
    return result


def _write_xlsx(wb, streams):
    # Keep one design's interval data in memory at a time. Stream the rows directly
    # into the worksheet while preserving the original drawing IDs and hyperlinks.
    shell, data = io.BytesIO(), io.BytesIO()
    wb.save(shell)
    mapping = {'xl/worksheets/sheet%d.xml' % i:streams[title]
               for i,title in enumerate(wb.sheetnames,1) if title in streams}
    with zipfile.ZipFile(shell) as src, zipfile.ZipFile(data,'w',zipfile.ZIP_DEFLATED,compresslevel=2) as dst:
        for path in src.namelist():
            raw = src.read(path)
            if path not in mapping:
                dst.writestr(path,raw)
                continue
            count, rows = mapping[path]
            before, marker, after = raw.partition(b'</sheetData>')
            end=b'A1:AO' if b'A1:AO1"' in before else b'A1:AM'
            if not marker or end+b'1"' not in before:
                raise ValueError('Unexpected dispatch sheet layout.')
            with dst.open(path,'w') as stream:
                stream.write(before.replace(end+b'1"', end+str(count+1).encode()+b'"', 1))
                rows.seek(0)
                with gzip.GzipFile(fileobj=rows,mode='rb') as body:
                    shutil.copyfileobj(body,stream,131072)
                rows.close()
                stream.write(marker)
                stream.write(after)
    return data.getvalue()


def export(project, entry, log=print, *, archive_designs=None):
    if not entry.get('result',{}).get('annual') or not project.get('profiles'):
        raise ValueError('Open a calculated study with its original profiles before exporting.')
    wb=Workbook()
    wb.remove(wb.active)
    wb.calculation.fullCalcOnLoad=True
    wb.calculation.calcMode='auto'
    progress=Progress(log)
    records=_records(entry)
    front=((entry.get('search') or {}).get('pareto') or {}).get('points') or []
    if archive_designs is not None and not any(r.get('feasible') is not False for r in front):
        raise ValueError('This scenario has no feasible Pareto designs to export.')
    settings=entry['inputs']['settings']
    currency=settings.get('display_currency') or settings['base_currency']
    rate=1 if currency == settings['base_currency'] else settings['fx_rate']
    search=dict(entry.get('search') or {})
    candidates=search.pop('candidate_rows_v1',[])
    raw_bau={**entry['bau'],'dispatch':[]} if entry.get('bau') else None
    raw={**entry,'search':search,'bau':raw_bau,'result':{**entry['result'],'dispatch':[]}}
    report=currency_inputs.report_result({'project':{'settings':dict(settings)},'results':[raw]})['results'][0]
    if rate!=1:
        report['history']=[{**a,'npv':a['npv']*rate} if a.get('npv') is not None else a for a in entry.get('history',[])]
    p, groups, calendars=_context(project,entry)
    points, streams=[],{}
    target=_size_key(entry['result']['sizes'])
    for i,record in enumerate(records,1):
        progress.emit('stage',f'Building design {i} of {len(records)} · dispatch and economic flows',
                      phase='Global Excel report', solution_index=i, solutions_total=len(records))
        code='N1_P%03d' % i
        selected=_size_key(record['sizes']) == target
        include=archive_designs is not None and i<=len(front) and record.get('feasible') is not False
        result=_design(p,groups,calendars,entry,record,selected,replay=include)
        if include:
            # Keep raw calculation currency and annual states only. The annual
            # workbooks apply their own reporting rate and replay one year at a time.
            archive_designs.append(dict(code=code,result={**result,'dispatch':[]}))
        if rate != 1:
            if selected or include:
                result=copy.deepcopy(result)
            currency_inputs._report_values(result,rate)
        view={**report,'result':result}
        metrics=pareto.metrics(result,report.get('bau'))
        rows=result['dispatch']
        step=settings['step']
        intervals=[flex_dispatch._shortfall(d,step) for d in rows]
        stats={'peak':max((v[0] for v in intervals),default=0),
               'hours':sum(v[1] for v in intervals)*result['annual'][0].get('factor',1),
               'pv_to_load':step*sum(d['pv_to_load'] for d in rows)*result['annual'][0].get('factor',1)}
        name='DISPATCH__'+code
        flex_dispatch.add_dispatch(wb,name,view,currency)
        buf=io.BytesIO()
        with gzip.GzipFile(fileobj=buf,mode='wb',compresslevel=1) as block:
            count=flex_dispatch.write_rows(block,view,currency)
        streams[name]=(count,buf)
        result['dispatch']=[]
        del rows
        flex_econ.add_econ(wb,'ECON_FLOWS__'+code,view,currency)
        points.append(dict(id=record.get('id',code),code=code, selected=selected, sizes=result['sizes'],
                           total_sizes=result.get('total_sizes'),new_sizes=result.get('new_sizes'),
                           gross_capex=result['boq']['gross'],net_capex=result['boq']['equity'],
                           metrics=metrics,values=metrics,feasible=result['feasible'],violation=result['violation'],
                           irr_status=result.get('irr_status'),dispatch_stats=stats,result=result,bau=report.get('bau')))
    progress.emit('stage','Building the dashboard and Excel charts…',phase='Global Excel report')
    report['candidates']=list(_candidates(candidates,rate,bool(raw_bau),p))
    flex_summary.add_summary(wb,report,points,currency)
    for title in reversed(['DASHBOARD','RUN_SUMMARY','PARETO_FRONT','CANDIDATES']):
        wb.move_sheet(title,offset=-wb.sheetnames.index(title))
    wb.active=0
    return _write_xlsx(wb,streams)
