"""FlexZA-style overview, comparison tables and native Excel charts."""
from math import isfinite
from openpyxl.chart import Reference, ScatterChart, Series
from openpyxl.styles import Alignment, Font, PatternFill
from openpyxl.utils import get_column_letter as col
from openpyxl.worksheet.hyperlink import Hyperlink

NAVY, BLUE, TEAL, PALE, GREEN = '1F4E78', '1F4E78', '007A76', 'E7F0F7', 'E8F4EE'
NUM, CASH, PCT, UNIT = '#,##0.00', '#,##0.00;(#,##0.00);0.00', '0.00%', '0.0000'


def _text(cell, value):
    if isinstance(value, str):
        cell.value = ''.join(c for c in value if c >= ' ' or c in '\n\t')[:32767]
        cell.data_type = 's'
    elif not isinstance(value, float) or isfinite(value):
        cell.value = value
    return cell


def _sheet(wb, name, widths, freeze='C2'):
    ws = wb.create_sheet(name)
    ws.sheet_view.showGridLines = False
    ws.sheet_properties.pageSetUpPr.fitToPage = True
    ws.page_setup.orientation = 'landscape'
    ws.page_setup.fitToWidth = 1
    ws.page_setup.fitToHeight = 0
    ws.sheet_properties.tabColor = TEAL if name in ('DASHBOARD', 'PARETO_FRONT') else BLUE
    ws.freeze_panes = freeze
    for i, width in enumerate(widths, 1):
        ws.column_dimensions[col(i)].width = width
    return ws


def _panel(ws, address, value, bg=None, size=11, bold=False, align='left', color=NAVY):
    if ':' in address:
        ws.merge_cells(address)
    c = _text(ws[address.split(':')[0]], value)
    c.font = Font(name='Calibri', size=size, bold=bold, color=color)
    c.alignment = Alignment(horizontal=align, vertical='center', wrap_text=True, indent=int(align == 'left'))
    if bg:
        c.fill = PatternFill('solid', fgColor=bg)
    return c


def _header(ws, row, labels):
    for i, label in enumerate(labels, 1):
        _panel(ws, col(i)+str(row), label, BLUE, 10, True, 'center', 'FFFFFF')
    ws.row_dimensions[row].height = 38
    ws.print_title_rows = f'{row}:{row}'


def _line(ws, row, data, formats=None, active=False):
    for i, v in enumerate(data, 1):
        c = _text(ws.cell(row, i), v)
        if active or row % 2 == 0:
            c.fill = _ACTIVE if active else _STRIPE
        if active:
            c.font = _BOLD
        if formats and i in formats:
            c.number_format = formats[i]
    ws.row_dimensions[row].height = 19


_ACTIVE = PatternFill('solid', fgColor='D6F1EC')
_STRIPE = PatternFill('solid', fgColor='F2F7FA')
_BOLD = Font(name='Calibri', size=11, bold=True, color=NAVY)


def _jump(c, name, where='A1'):
    c.hyperlink = Hyperlink(ref=c.coordinate, location=f"'{name}'!{where}", display=str(c.value))
    c.font = Font(name='Calibri', size=11, bold=True, underline='single', color=TEAL)


def _ratio(x):
    return x / 100 if x is not None else None


def _key(p):
    z = p.get('sizes') or {}
    return tuple(z.get(k) for k in ('pv', 'battery', 'power', 'diesel', 'grid'))


def _candidate_rows(source, points, pareto):
    """Keep the original evaluations and give every exported design a stable link."""
    saved = {_key(p): p for p in pareto.get('points', [])}
    eligible = {key for key, p in saved.items() if p.get('feasible') is not False}
    available = list(source)
    indices = {}
    # A design can have a screening row AND a full-horizon row. Link only
    # the evaluation used to build the saved front, regardless of row order.
    screening = pareto.get('sizing_method') == 'Representative year'
    for i, p in enumerate(source, 1):
        key = _key(p)
        if key not in indices or (p.get('basis') == 'Screening') == screening:
            indices[key] = i
    for p in points:
        key = _key(p)
        if key not in indices:
            # A manual selection or older project may have no search record.
            available.append(p)
            indices[key] = len(available)
    return available, indices, saved, eligible


def _sizes(p):
    z = p.get('total_sizes') or p.get('sizes') or {}
    new = p.get('new_sizes') or p.get('sizes') or {}
    return [new.get('pv')] + [z.get(k) for k in ('battery', 'power', 'diesel', 'grid')]


def _energy(result):
    return (result.get('annual') or [{}])[0]


def _served(row):
    load = row.get('load')
    if load and row.get('served') is not None:
        return row['served'] / load
    return _ratio(row.get('served_pct'))


def _fuel(result):
    return (result.get('financial', {}).get('years') or [{}])[0].get('fuel_litres')


def _violations(result):
    return ', '.join(k for k, v in (result.get('constraint_violations') or {}).items() if v)


def _npv(p):
    return p.get('result', {}).get('npv', p.get('npv', p.get('metrics', {}).get('npv_vs_bau')))


def _irr(p):
    return p.get('result', {}).get('irr', p.get('irr', _ratio(p.get('metrics', {}).get('irr_vs_bau_pct'))))


def _chart(ws, title, source, groups, address, x_label, y_label, xfmt, yfmt):
    chart = ScatterChart()
    chart.title = title
    chart.width, chart.height = 31, 15
    chart.x_axis.title, chart.y_axis.title = x_label, y_label
    chart.x_axis.numFmt, chart.y_axis.numFmt = xfmt, yfmt
    chart.x_axis.tickLblPos = chart.y_axis.tickLblPos = 'low'
    chart.legend.position = 'b'
    xr, yr = [], []
    for label, ix, start, end, color, marker, size in groups:
        if start > end:
            continue
        def cells(n):
            return Reference(source, min_col=n, min_row=start, max_row=end)
        series = Series(cells(ix+1), cells(ix), title=label)
        series.marker.symbol, series.marker.size = marker, size
        series.marker.graphicalProperties.solidFill = color
        series.marker.graphicalProperties.line.solidFill = color
        series.graphicalProperties.line.noFill = True
        chart.series.append(series)
        xr.extend(source.cell(row, ix).value for row in range(start, end+1))
        yr.extend(source.cell(row, ix+1).value for row in range(start, end+1))
    if not chart.series:
        return
    for axis, values in ((chart.x_axis, xr), (chart.y_axis, yr)):
        low, high = min(values), max(values)
        pad = (high - low) * 0.12 or max(abs(low) * 0.04, 0.0001)
        axis.scaling.min, axis.scaling.max = low - pad, high + pad
    ws.add_chart(chart, address)


def _plots(front, candidates, points, available, row, cur, scope, winners):
    # Keep chart sources on CANDIDATES so filtering the front table never
    # changes the relation between IDs and economic values.
    def pair(p):
        return _npv(p), _irr(p)
    def valid(p):
        return all(isinstance(v, (int, float)) and isfinite(v) for v in pair(p))
    pts = [p for p in points if valid(p)]
    if not pts:
        _panel(front, f'A{row}:J{row}', 'Grafico NPV–IRR non disponibile. Manca un IRR univoco per le soluzioni esportate.', PALE)
        return
    start = {}
    def group(label, ix, subset, color, marker='circle', size=6):
        subset = sorted(subset, key=pair)
        for k, axis, fmt in ((ix, 'NPV', CASH), (ix+1, 'IRR', PCT)):
            candidates.column_dimensions[col(k)].width = 23
            _panel(candidates, col(k)+'1', f'{label} · {axis}', BLUE, 10, True, 'center', 'FFFFFF')
            for n, point in enumerate(subset, 2):
                c = candidates.cell(n, k, pair(point)[k-ix])
                c.number_format = fmt
        start[ix] = (label, ix, 2, 1+len(subset), color, marker, size)
    excluded = {_key(p) for p in points}
    others = [p for p in available if _key(p) not in excluded and valid(p)]
    group('Altre ammissibili', 28, [p for p in others if p.get('feasible') and p.get('basis') != 'Screening'], '88ACBF', size=4)
    group('Non ammissibili', 30, [p for p in others if p.get('feasible') is False], 'CC7464', 'x', 4)
    group('Soluzioni esportate', 32, pts, '0B6587', size=7)
    group('Preselezione', 34, [p for p in others if p.get('feasible') and p.get('basis') == 'Screening'], 'B9C9D2', 'triangle', 4)
    group('Selezionata', 36, [p for p in pts if p.get('selected')], 'E59020', 'diamond', 11)
    winners = [p for p in winners if valid(p)]
    if winners:
        group('Massimo NPV', 38, [max(winners, key=_npv)], TEAL, 'square', 9)
        group('Massimo IRR', 40, [max(winners, key=_irr)], '784CA5', 'triangle', 9)
    for title, keys, address in [
        ('Soluzioni esportate · NPV e IRR', [32,38,40,36], f'A{row}'),
        ('Confronto con i candidati disponibili', [28,30,34,32,36], f'N{row}')]:
        _chart(front, title, candidates, [start[i] for i in keys if i in start], address,
               f'NPV{scope} [{cur}]', f'IRR{scope} [%]', '#,##0.00', '0.00%')
    _jump(_panel(front, 'A6:B6', 'Vai ai grafici NPV–IRR'), 'PARETO_FRONT', 'A'+str(row))
    front.print_area = 'A1:AC'+str(row+34)

def _charging_rows(entry,baseline):
    from model import charging_settings
    import system_config
    inputs=entry['inputs']
    scope='bau_components' if baseline else 'components'
    if not system_config.selected(inputs,'battery',scope):return []
    side='BAU' if baseline else 'Progetto'
    cfg=charging_settings(inputs['settings'],baseline)
    grid=cfg['system']!='Off-grid'
    rows=[]
    enabled=[]
    for source in cfg.get('charge_order','pv,grid,diesel').split(','):
        if not system_config.selected(inputs,source,scope):continue
        if source=='pv':
            label='FV'
            target='100%' if cfg.get('pv_charge_enabled',True) else None
        elif source=='diesel':
            label='Diesel'
            target=cfg.get('diesel_charge_target','Blackout reserve') if cfg.get('diesel_charge_battery') else None
        else:
            label='Rete'
            target=cfg.get('grid_charge_target','Blackout reserve') if cfg.get('grid_charge_enabled') else None
            if target=='Custom SOC':target=str(cfg.get('grid_charge_soc',40))+'%'
        if target:enabled.append(label)
        rows.append((side+' · '+label,target or 'Disattivata'))
    if grid and cfg.get('grid_charge_enabled'):
        rows.extend([(side+' · Limite ricarica rete',cfg.get('grid_charge_limit') if cfg.get('grid_charge_limit') is not None else 'Potenza disponibile','kW'),
                     (side+' · Ore inizio ricarica',', '.join(map(str,cfg.get('grid_charge_hours',[]))) if cfg.get('grid_charge_tou') else 'Tutte')])
    return [(side+' · Priorità ricarica',' → '.join(enabled) or 'Disattivata'),*rows]


def _autonomy_starts(wb, dash, points, selected):
    """Keep durations numeric for analysis, including tests stopped at the 24 h cap."""
    overview = _sheet(wb, 'SYSTEM_AUTONOMY', [17,19,15,15,16,15,16,14,16,16,16,22,18,16,17,17,17,17,59])
    trials = _sheet(wb, 'SYSTEM_AUTONOMY_24H', [17,15,17,18,16,17,17,14,16,17,59])
    _header(overview, 1, ['Soluzione','Esito','Obiettivo [h]','Minimo [h]','Media [h]','Inizio più critico',
        'SOC medio [%]','Diesel','Prove al limite di 24 h','Deficit [h]','Anno progetto','Profilo',
        'Giorni nel profilo medio','Carico','Serbatoio [l]','Riempimento [%]','Gasolio iniziale [l]',
        'Resa [kWh/l]','Fine prova più critica'])
    _header(trials, 1, ['Soluzione','Inizio locale','Autonomia [h]','Limite di 24 h raggiunto','Oltre mezzanotte',
        'SOC iniziale [%]','SOC finale [%]','Diesel','Gasolio usato [l]','Gasolio residuo [l]','Fine prova'])
    for ws in (overview, trials):
        ws.sheet_view.zoomScale = 85
    cap, hours = '">24 h"', '0.000'

    def clock(start):
        return '%02d:%02d' % divmod(start, 60)

    def duration(value, capped, partly=False):
        return '>24 h' if capped else ('≥ ' if partly else '') + f'{value:.3f} h'

    next_start = 2
    for i, point in enumerate(points, 2):
        a = point['result']['autonomy']
        diesel = 'Incluso' if a['include_diesel'] else 'Escluso'
        count = sum(t['lower_bound'] for t in a['trials'])
        fuel = [a['tank'],a['fill'],a['fuel'],a['fuel_yield']] if a['include_diesel'] else [None]*4
        outcome = ('OK' if a['passed'] else 'Non raggiunto') if a['minimum'] else 'Solo KPI'
        _line(overview, i, [point['code'],outcome,a['minimum'],a['min_h'],a['mean_h'],clock(a['start']),
              a['soc'],diesel,count,a['shortfall_h'],a['year'],a['profile'],a['days_considered'],a['scope'],
              *fuel,a['reason']], {3:hours,4:cap if a['lower_bound'] else hours,
              5:cap if a['lower_bound'] else '"≥ "0.000' if count else hours,7:NUM,10:hours,
              15:NUM,16:NUM,17:NUM,18:NUM}, point is selected)
        _jump(overview.cell(i, 1), trials.title, f'A{next_start}')
        for row, t in enumerate(a['trials'], next_start):
            _line(trials, row, [point['code'],clock(t['start']),t['hours'],'Sì' if t['lower_bound'] else 'No',
                  'Sì' if t['start']/60+t['hours']>24+1e-9 else 'No',a['soc'],t['end_soc_pct'],diesel,
                  t['fuel_used_l'] if a['include_diesel'] else None,t['fuel_left_l'] if a['include_diesel'] else None,
                  t['reason']], {3:cap if t['lower_bound'] else hours,6:NUM,7:NUM,9:NUM,10:NUM},
                  t['start']==a['start'])
            _jump(trials.cell(row, 1), overview.title, f'A{i}')
        next_start += len(a['trials'])
        if point is selected:
            label = 'Autonomia · min ' + duration(a['min_h'], a['lower_bound'])
            label += ' · media ' + duration(a['mean_h'], a['lower_bound'], count)
            _jump(_panel(dash,'I27:N27',label,GREEN), overview.title)
    overview.auto_filter.ref = f'A1:S{overview.max_row}'
    trials.auto_filter.ref = f'A1:K{trials.max_row}'
    for i, note in enumerate([
            'Apri il codice soluzione per le 24 prove senza rete. Il vincolo si applica al minimo delle 24 durate.',
            'Ogni prova parte dal SOC medio annuo. A mezzanotte si ripete il giorno medio mantenendo SOC e gasolio residuo.',
            'La prova termina al primo carico non servito o a 24 h. Il simbolo >24 h indica che il test ha raggiunto il limite.',
            'La media usa 24 h per le prove al limite. In presenza di queste prove è un limite inferiore.'],len(points)+3):
        _panel(overview, f'A{i}:I{i}', note, PALE)
        overview.row_dimensions[i].height = 26


def add_summary(wb, entry, points, currency):
    """Build the six navigation and comparison sheets for one scenario."""
    cur = currency
    selected = next((p for p in points if p.get('selected')), points[0])
    x = selected['result']
    bau = selected.get('bau') or entry.get('bau') or {}
    scope = ' vs BAU' if bau else ''
    case = entry.get('case') or {}
    scenario = entry.get('name', '')
    s = entry['inputs']['settings']
    h = entry.get('search') or {}
    history = entry.get('history') or []
    pareto = h.get('pareto') or {}
    obj = ', '.join(o.get('name') or o.get('label', '') for o in pareto.get('objectives', [])) or s.get('objective', '')
    source = entry.get('candidates') or []
    available, indices, saved, eligible = _candidate_rows(source, points, pareto)
    exported = {_key(p): p for p in points}
    reserve, annual, cap = x.get('reserve_status') or {}, _energy(x), x['boq']
    z = _sizes(x)
    life = len(x['annual'])
    estimated = sum(bool(a.get('estimated')) for a in x['annual'])
    mode = f'{life} anni, di cui {estimated} stimati' if estimated else f'{life} anni simulati'
    if life == 1:
        mode = '1 anno simulato'
    if s.get('study') == 'Simulate':
        mode += ' · Taglie assegnate'
    elif h.get('optimization_precision'):
        mode += ' · ' + str(h['optimization_precision'])
    count = h.get('evaluated_designs', h.get('evaluations'))
    delay = (s.get('startup_hours') or 0) * 60
    net = cap.get('equity')
    outside = cap['gross'] - cap['budget_gross'] if cap.get('budget_gross') is not None else None
    extras = sum((v.get('cost') or 0) for v in cap.get('capex_lines', []) if v.get('include_in_budget') is False)
    unit = 'LCOE FV+BESS' if x['financial'].get('lcoe_basis') == 'PV+BESS' else 'LCOE'
    feasible = [p for p in points if p.get('feasible')]
    winner = [p for p in feasible if not pareto or _key(p) in eligible]
    def best(func):
        eligible = [p for p in winner if func(p) is not None]
        return max(eligible, key=func) if eligible else None
    top, high = best(_npv), best(_irr)
    def role(p):
        label = 'Pareto' if _key(p) in eligible else 'Diagnostica' if _key(p) in saved else 'Fuori fronte'
        return ' · '.join(v for cond, v in [(pareto,label),(p is top,'Massimo NPV'),(p is high,'Massimo IRR'),(p is selected,'Selezionata')] if cond)
    dname, ename = 'DISPATCH__'+selected['code'], 'ECON_FLOWS__'+selected['code']
    dash = _sheet(wb, 'DASHBOARD', [18]+[15]*12+[18], None)
    dash.sheet_view.zoomScale = 80
    dash.page_setup.fitToHeight = 1
    _panel(dash, 'A1:N2', 'MICROGRID  |  RISULTATI DELLO SCENARIO', NAVY, 19, True, color='FFFFFF')
    _panel(dash, 'A3:N3', f'Scenario {scenario}  ·  {obj}  ·  Soluzione {selected["code"]}  ·  {mode}')
    for row in (1, 3, 5, 9, 13, 15, 23, 24, 25, 26, 27, 30, 32, 36, 38, 40, 41, 45):
        dash.row_dimensions[row].height = 25
    def tile(r, left, right, label, value, fmt=NUM):
        _panel(dash, f'{left}{r}:{right}{r}', label, PALE, 10, True,'center')
        c = _panel(dash, f'{left}{r+1}:{right}{r+2}', value if value is not None else 'N/D', PALE, 17, True,'center')
        c.number_format = fmt
        return c
    for (a, v), label, value in zip([('A','C'),('E','G'),('I','K'),('L','N')],
            ['Nuovo FV [kWp]','BESS [kWh]','PCS [kW]',f'CAPEX [{cur}]'], z[:3]+[cap['gross']]):
        tile(5, a, v, label, value)
    tile(9,'A','C',f'NPV{scope} [{cur}]',x['npv'],CASH)
    tile(9,'E','G',f'IRR{scope} [%]',x.get('irr'),PCT)
    tile(9,'I','K',f'{unit} [{cur}/kWh]',x['financial'].get('lcoe_net'),UNIT)
    tile(9,'L','N','ENS critica · anno 1 [kWh]',annual.get('priority_unserved'))
    ok = x.get('feasible')
    _panel(dash, 'A13:N13', 'VINCOLI RISPETTATI · Soluzione ammissibile nella simulazione' if ok else
           'SOLUZIONE NON AMMISSIBILE · '+_violations(x), GREEN if ok else 'FDEAE5', 11, True)
    for n,title in [(15,'IPOTESI DELLA SIMULAZIONE'),(23,'APRIRE I DETTAGLI')]:
        _panel(dash, f'A{n}:N{n}', title, BLUE, 11, True, color='FFFFFF')
    for n,(label, val) in enumerate([
            ('Percentile P carico critico [%]',reserve.get('reserve_coverage_pct')),
            ('Potenza BESS richiesta [kW]',reserve.get('required_battery_power_kW')),
            ('Riserva BESS [kWh]',s.get('reserve')), ('Tempo avvio diesel [min]',delay),
            (f'Penalità ENS [{cur}/kWh]',s.get('unserved_cost')), ('Soluzioni esportate',len(points))],16):
        _panel(dash, f'A{n}:E{n}', label)
        _panel(dash, f'F{n}:G{n}', val if val is not None else 'N/D', GREEN, 11, True,'center').number_format = NUM if n<21 else '0'
    for n,(label,name) in enumerate([('Confronto delle soluzioni e KPI','PARETO_FRONT'),
            ('Configurazioni disponibili','CANDIDATES'),('Flussi economici annuali',ename),
            ('Dispatch anno 1 della soluzione selezionata',dname)],24):
        _jump(_panel(dash,f'A{n}:F{n}',label,PALE),name)
    for n,name in enumerate(['RUN_SUMMARY','GA_HISTORY','RUN_INFO'],24):
        _jump(_panel(dash,f'I{n}:N{n}',name,PALE),name)
    _panel(dash, 'A30:N30', 'I collegamenti nelle colonne Z e AA di PARETO_FRONT aprono il dispatch e i flussi economici di ciascuna soluzione.')
    tile(32,'A','G',f'PBP{scope} [anni]',None).value = f"='{ename}'!E50"
    tile(32,'I','N',f'PBP attualizzato{scope} [anni]',None).value = f"='{ename}'!E51"
    _panel(dash,'A36:N36','Il tempo di ritorno economico comprende il valore dell’energia non servita se previsto dallo scenario.')
    _panel(dash,'A38:N38',f'Degradazione FV annua {s.get("pv_degradation_pct") or 0}%  ·  {mode}. I KPI economici includono l’intera vita del progetto.',GREEN)
    if bau:
        _panel(dash,'A40:N40','CONFRONTO CON IL BAU',BLUE,11,True,color='FFFFFF')
        tile(41,'A','F',f'LCOE FV+BESS nel BAU [{cur}/kWh]',bau['financial'].get('lcoe_net'),UNIT)
        tile(41,'I','N',f'Costo fornitura BAU [{cur}/kWh]',None,UNIT).value = f"='{ename}'!E72"
        _panel(dash,'A45:N45','Il costo della fornitura di riferimento comprende anche rete e diesel. Il perimetro del LCOE FV+BESS è diverso.')
    run = _sheet(wb, 'RUN_SUMMARY',[25]*47)
    _header(run, 1, (f'Case|Budget mode|New PV kWp|BESS kWh|PCS kW|PV CAPEX {cur}|BESS CAPEX {cur}|Total CAPEX {cur}|NPV{scope} {cur}|Unserved kWh · Y1|Served % · Y1|Blackout hours · Y1|Status|ENS {cur}/kWh|BAU unserved kWh · Y1|Reserve kWh|Existing PV kWp|Total PV kWp|Critical unserved kWh · Y1|Noncritical startup unserved kWh · Y1|Diesel generation kWh · Y1|Diesel to BESS kWh · Y1|Diesel fuel litres · Y1|Diesel startup min|Constraint violations|IRR{scope}|IRR status|IRR scope|Objective mode|Solution roles|Net initial CAPEX {cur}|KPI sheet|Dispatch sheet|Economic flows sheet|Search interpretation|{unit} {cur}/kWh|Evaluated designs|Exported designs|Peak critical shortfall kW · Y1|Critical shortfall duration h · Y1|BAU dispatch exported|Selected design|PBP{scope} [anni]|PBP attualizzato{scope} [anni]|LCOE FV+BESS BAU [{cur}/kWh]|Costo medio fornitura BAU [{cur}/kWh]|Extra CAPEX outside budget {cur}').split('|'))
    assets = cap.get('assets',{})
    stats = selected.get('dispatch_stats') or {}
    _line(run, 2, [scenario,case.get('budget_mode'),*z[:3],assets.get('pv'),(assets.get('battery') or 0)+(assets.get('power') or 0),cap['gross'],x['npv'],
            annual.get('unserved'),_served(annual),annual.get('blackout_h'),'FEASIBLE' if ok else 'INFEASIBLE',s.get('unserved_cost'),
            _energy(bau).get('unserved'),s.get('reserve'),x.get('existing_pv_kWp'),x.get('total_pv_kWp'),annual.get('priority_unserved'),annual.get('startup_nonpriority_unserved'),
            annual.get('diesel'),annual.get('diesel_to_battery'),_fuel(x),delay,_violations(x),x.get('irr'),x.get('irr_status'),x.get('irr_scope'),obj,role(selected),
            net,'PARETO_FRONT',dname,ename,h.get('method'),x['financial'].get('lcoe_net'),count,len(points),stats.get('peak'),stats.get('hours'),False,selected['code'],None,None,bau.get('financial',{}).get('lcoe_net'),None,extras],
            {**{i:NUM for i in range(3,48)},11:PCT,26:PCT,36:UNIT,37:'0',38:'0',46:UNIT})
    for i, name in [(32,'PARETO_FRONT'),(33,dname),(34,ename)]:
        _jump(run.cell(2,i),name)
    for k,target in [(43,50),(44,51),(46,72)]:
        if k != 46 or bau:
            run.cell(2,k).value = f"='{ename}'!E{target}"

    front = _sheet(wb, 'PARETO_FRONT',[12,15,14,13,19,17,18,16,16,21,17,19,15,18,18,18,18,16,17,17,16,16,38,34,16,29,30,17,18],'E9')
    front.sheet_view.zoomScale = 80
    front.row_dimensions[1].height = 30
    _panel(front, 'A1:J1', ('Fronte di Pareto' if pareto else 'Soluzioni')+' · riepilogo delle configurazioni', NAVY, 16, True, color='FFFFFF')
    _panel(front, 'A2:J2', f'NPV, IRR e LCOE sull’intero orizzonte. Energia ed ENS nelle colonne E e K–T riferite al primo anno. {mode}.')
    _panel(front, 'A3:J3', f'Scenario {scenario}  ·  {obj}  ·  {h.get("method") or s.get("study","")}  ·  {selected["code"]} selezionata')
    for cell, label, addr, val in [('A4:B4','Valutate','C4',count),('D4:E4','Esportate','F4',len(points)),('G4:H4','Ammissibili','I4',len(feasible)),('J4:K4','Non ammissibili','L4',len(points)-len(feasible))]:
        _panel(front,cell,label,PALE,10,True)
        _panel(front,addr,val,GREEN,11,True,'center')
    _panel(front,'A5:J5','La riga evidenziata indica il progetto selezionato. Aprire il dispatch e i flussi economici dalle colonne Z e AA.')
    if eligible:
        _panel(front,'A7:J7','Nello ZIP Pareto, ogni cartella ha lo stesso codice soluzione della colonna U di CANDIDATES.',GREEN)
        front.row_dimensions[7].height = 23
    elif pareto:
        _panel(front,'A7:J7','Nessuna soluzione ammissibile sul fronte salvato. Le righe riportate sono solo di riferimento.',PALE)
        front.row_dimensions[7].height = 23
    for n in range(2,7):
        front.row_dimensions[n].height = 23
    _jump(_panel(front, 'D6:F6', 'Torna alla dashboard'),'DASHBOARD')
    _header(front,8,(f'Posizione|FV nuovo [kWp]|BESS [kWh]|PCS [kW]|ENS critica [kWh]|CAPEX [{cur}]|NPV{scope} [{cur}]|IRR{scope} [%]|{unit} [{cur}/kWh]|Stato tecnico|ENS totale [kWh]|ENS non critica [kWh]|Carico servito [%]|Picco deficit critico [kW]|Durata deficit critico [h]|Rete importata [kWh]|Produzione diesel [kWh]|Gasolio [l]|FV al carico [kWh]|Scarica BESS [kWh]|Diesel [kW]|Limite rete [kW]|Ruolo sul fronte|Vincoli violati|ID candidato|Dispatch orario|Flussi economici|PBP semplice [anni]|PBP attualizzato [anni]').split('|'))
    for i,pt in enumerate(points,1):
        r = pt['result']
        a = _energy(r)
        stats = pt.get('dispatch_stats') or {}
        size = _sizes(r)
        ec = 'ECON_FLOWS__'+pt['code']
        disp = 'DISPATCH__'+pt['code']
        _line(front,i+8,[i,*size[:3],a.get('priority_unserved'),r['boq'].get('gross'),r.get('npv'),r.get('irr'),r['financial'].get('lcoe_net'),
             'Ammissibile' if r.get('feasible') else 'Non ammissibile',a.get('unserved'),max(0,(a.get('unserved') or 0)-(a.get('priority_unserved') or 0)),
             _served(a),stats.get('peak'),stats.get('hours'),a.get('grid'),a.get('diesel'),_fuel(r),stats.get('pv_to_load'),a.get('discharge'),
             *size[3:],role(pt),_violations(r),indices.get(_key(pt)),disp,ec,None,None],
             {**{k:NUM for k in range(2,23)},8:PCT,9:UNIT,13:PCT,28:NUM,29:NUM},pt is selected)
        for k, target in [(26,disp),(27,ec)]:
            _jump(front.cell(i+8,k),target)
        for k, target in [(28,50),(29,51)]:
            front.cell(i+8,k).value = f"='{ec}'!E{target}"
    front.auto_filter.ref = f'A8:AC{len(points)+8}'
    cand = _sheet(wb,'CANDIDATES',[22]*26)
    _header(cand,1,(f'Candidate|New PV kWp|BESS kWh|PCS kW|Diesel kW|Grid limit kW|Gross CAPEX {cur}|NPV{scope} {cur}|IRR{scope}|{unit} {cur}/kWh|Feasible|Violation score|IRR status|IRR roots|IRR scope|IRR available|Pareto front|Max NPV|Max IRR|Selected|Solution ID|Net initial CAPEX {cur}|Technical violations|Search phase|Total unserved kWh|Critical unserved kWh').split('|'))
    for i,p in enumerate(available,1):
        r = p.get('result',{})
        v = p.get('metrics',{})
        key = _key(p)
        pt = exported.get(key) if indices.get(key) == i else None
        roots = p.get('irr_roots') or r.get('irr_roots') or []
        _line(cand,i+1,[i,*_sizes(p),p.get('gross_capex',r.get('boq',{}).get('gross')),_npv(p),_irr(p),v.get('lcoe_net',r.get('financial',{}).get('lcoe_net')),
             p.get('feasible'),p.get('violation'),p.get('irr_status',r.get('irr_status')),str(roots) if roots else None,
             p.get('irr_scope',r.get('irr_scope')),_irr(p) is not None, bool(pt and key in eligible),bool(pt and pt is top),bool(pt and pt is high),
             pt is selected, pt.get('code') if pt else None, p.get('net_capex',r.get('boq',{}).get('equity')),_violations(r),
             p.get('basis') or 'Full horizon',v.get('unserved_kwh',r.get('unserved')),p.get('critical_unserved_kwh')],
             {7:CASH,8:CASH,9:PCT,10:UNIT,22:CASH,25:NUM,26:NUM},pt is selected)
        if pt:
            _jump(cand.cell(i+1,21),'ECON_FLOWS__'+pt['code'])
    cand.auto_filter.ref = f'A1:Z{len(available)+1}'
    _plots(front,cand,points,available,len(points)+11,cur,scope,winner)
    ga = _sheet(wb,'GA_HISTORY',[16,18,18,18,22,18,25,24,36])
    _header(ga,1,['Generation','Evaluations','New designs','Reused designs',f'NPV{scope} {cur}','Pareto count','Unserved kWh','History basis','Search method'])
    for i,v in enumerate(history,2):
        _line(ga,i,[v.get(k) for k in ['generation','evaluations','evaluated_designs','reused_evaluations','npv','pareto_count','unserved']]+[h.get('history_basis'),h.get('method')],{5:CASH,7:NUM})
    if history:
        ga.auto_filter.ref = f'A1:I{len(history)+1}'
    else:
        _panel(ga,'A2:I2','Nessuno storico delle generazioni disponibile per questa simulazione.',PALE)
    info = _sheet(wb,'RUN_INFO',[37,49,17,78],'B2')
    _header(info,1,['Parametro del run','Valore','Unità','Nota'])
    for i,row in enumerate([
        ('Scenario',scenario),('Obiettivo',obj),('Ricerca',h.get('method')),('Precisione',h.get('optimization_precision')),
        ('Seme GA',s.get('seed')),('Seme blackout',s.get('outage_seed')),('Modalità rete',s.get('grid_mode')),
        ('Periodo blackout',s.get('outage_period')),('Ore di blackout per periodo',case.get('outage_hours'),'h'),
        ('Avvio diesel',delay,'min'),('FV esistente',x.get('existing_pv_kWp'),'kWp'),
        ('Percentile di progetto',reserve.get('reserve_coverage_pct'),'%'),('Potenza minima BESS',reserve.get('required_battery_power_kW'),'kW'),
        ('Riserva BESS calcolata',reserve.get('minimum_stored_reserve_kWh'),'kWh'),('Riserva BESS impostata',s.get('reserve'),'kWh'),
        ('C-rate',s.get('c_rate'),'1/h'),('CAPEX escluso dal budget',outside,cur,'Differenza tra CAPEX lordo e importo computato per il budget.'),
        ('Modalità budget',case.get('budget_mode')),('Budget FV',case.get('pv_budget'),cur),('Budget BESS',case.get('bess_budget'),cur),
        ('Budget totale',case.get('total_budget'),cur),('Costo ENS',s.get('unserved_cost'),cur+'/kWh'),('Vita progetto',life,'anni',mode),
        ('Tasso di sconto anno 1',x['financial']['years'][0].get('discount'),'%'),('Passo temporale',s.get('step'),'h'),
        ('Rendimento round-trip BESS',s.get('rte'),'0–1'),('Comando avvio diesel',s.get('diesel_start_trigger')),
        ('Carichi in avviamento',s.get('startup_load_scope')),('Scarica BESS dopo avvio',s.get('battery_running_scope')),
        ('Ordine dopo avvio',s.get('outage_dispatch_order')),('Ricarica da diesel',s.get('diesel_charge_battery')),
        ('Obiettivo ricarica diesel',s.get('diesel_charge_target')),('Limite ENS critica',s.get('priority_unserved_pct') if s.get('limit_priority_unserved') else 'Disattivato','%'),
        ('Degradazione FV',s.get('pv_degradation_pct'),'%/anno'),('Configurazioni valutate',count),
        ('Valutazioni pluriennali',h.get('full_horizon_designs')),('Righe CANDIDATES',len(available),'',
          'Screening indica una proiezione dall’anno di riferimento. Full horizon indica il calendario di progetto.' if source else 'Dati dei candidati assenti nel salvataggio. Sono riportate solo le soluzioni esportate.'),
        ('Soluzioni esportate',len(points),'','I KPI delle singole soluzioni usano il calendario di progetto. Il dispatch si riferisce al primo anno.'),
        ('Stato della ricerca',h.get('status'),'',h.get('stop_reason')),
        *(_charging_rows(entry,True) if bau else []),
        *_charging_rows(entry,False),
        *([('Inverter nuovo FV',s['pv_inverter_kw'],'kW AC','Limite fisso applicato solo al nuovo FV.'),
           ('Clipping inverter · anno 1',x['annual'][0].get('pv_clipping',0),'kWh','Energia tagliata prima del dispatch.')]
          if s.get('pv_inverter_kw') is not None else []),
    ],2):
        _line(info,i,row)
        info.row_dimensions[i].height = 38
        for c in info[i]:
            c.alignment = Alignment(vertical='center',wrap_text=True)
    if (x.get('autonomy') or {}).get('day') == 'Average':
        _autonomy_starts(wb, dash, points, selected)
    elif x.get('autonomy'):
        auto=_sheet(wb,'SYSTEM_AUTONOMY',[20,17,17,17,20,19,19,19,18,20,18,18,17,17,17,18,19,20,19,20,18,51])
        _header(auto,1,['Soluzione','Esito','Ore richieste','Ore consecutive','Durata minima osservata','Limite prova [h]','Anno progetto','Profilo','Metodo','Data','Ora locale','Carico','SOC iniziale [%]','SOC finale [%]','Serbatoio [l]','Riempimento [%]','Gasolio iniziale [l]','Gasolio usato [l]','Gasolio residuo [l]','Resa [kWh/l]','Deficit [h]','Fine prova'])
        for i,pt in enumerate(points,2):
            a=pt['result']['autonomy']
            _line(auto,i,[pt['code'],'OK' if a['passed'] else 'Non raggiunto',a['minimum'],a['hours'],
                  'Almeno' if a['lower_bound'] else 'Esatta',a['duration'],a['year'],a['profile'],a['day'],a['date'],
                  '%02d:%02d'%divmod(a['start'],60),a['scope'],a['soc'],a['end_soc_pct'],a['tank'],a['fill'],
                  a['fuel'],a['fuel_used_l'],a['fuel_left_l'],a['fuel_yield'],a['shortfall_h'],a['reason']],
                  {k:'0.000' for k in (3,4,6,13,14,15,16,17,18,19,20,21)},pt is selected)
        auto.auto_filter.ref=f'A1:V{len(points)+1}'
        _panel(auto,f'A{len(points)+3}:K{len(points)+3}','Giorno ripetuto senza ripristino del SOC o rifornimento. La prima domanda non soddisfatta interrompe la prova.',PALE)
        _jump(_panel(dash,'I27:N27','Autonomia del sistema · '+str(round(x['autonomy']['hours'],3))+' h'+(' o più' if x['autonomy']['lower_bound'] else ''),GREEN),'SYSTEM_AUTONOMY')
    info.auto_filter.ref=f'A1:D{info.max_row}'
