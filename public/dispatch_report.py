"""Readable, streaming XLSX snapshots of one scenario's complete dispatch.

This module only presents saved engine results. It does not rerun, aggregate or
round the simulation. It also runs in the browser's existing openpyxl runtime.
"""
import io
import json
import math
import re
from collections import OrderedDict
from datetime import date, datetime
from pathlib import Path

import openpyxl
from openpyxl.cell import WriteOnlyCell
from openpyxl.formatting.rule import FormulaRule
from openpyxl.styles import Alignment, Border, Font, NamedStyle, PatternFill, Side
from openpyxl.utils import get_column_letter
from openpyxl.worksheet.page import PageMargins
from openpyxl.worksheet.worksheet import Worksheet
from openpyxl.workbook.properties import CalcProperties
from openpyxl.writer.theme import theme_xml

HEADER_ROW = 7
FIRST_DATA_ROW = HEADER_ROW + 1
EXCEL_MAX_ROWS = 1048576
NUMBER_FORMAT = '#,##0.00;[Red](#,##0.00);0.00'
DATE_FORMAT = 'dd/mm/yyyy hh:mm'
GRID_FORMAT = '[=1]"Presente";[=0]"Assente";General'
MAIN_KEYS = (
    'year', 'timestamp', 'grid_available', 'load', 'pv', 'pv_to_load',
    'discharge', 'grid', 'diesel_to_load', 'unserved', 'priority_unserved',
    'charge', 'soc_start', 'soc_end',
)
# Label, unit, meaning. Power flows retain the engine's measurement boundary.
FIELDS = {
    'year': ('Anno del modello', 'anno', 'Indice dell’anno economico della simulazione.'),
    'timestamp': ('Data e ora del profilo', 'data/ora', 'Inizio dell’intervallo nel calendario del profilo. Il calendario originale può ripetersi in più anni del modello.'),
    'profile': ('Profilo', 'testo', 'Nome del profilo utilizzato nell’anno del modello.'),
    'source_row': ('Riga nel profilo sorgente', 'riga', 'Riga di provenienza registrata dal motore di calcolo.'),
    'raw_load': ('Carico originale', 'kW', 'Potenza media richiesta dagli utenti nel profilo, prima del margine sul carico.'),
    'load': ('Carico richiesto', 'kW', 'Potenza media richiesta dagli utenti, incluso il margine sul carico e prima delle perdite di distribuzione.'),
    'bus_load': ('Carico al bus', 'kW', 'Potenza media richiesta al bus, incluse le perdite di distribuzione configurate.'),
    'pv': ('Produzione FV', 'kW', 'Potenza media FV disponibile al bus nell’intervallo.'),
    'pv_to_load': ('FV al carico', 'kW', 'Potenza media FV destinata al carico, misurata al bus.'),
    'charge': ('Ricarica BESS', 'kW', 'Potenza media totale in ingresso alla BESS da FV, rete e diesel, prima del rendimento di carica.'),
    'discharge': ('BESS al carico', 'kW', 'Potenza media fornita dalla BESS al bus, dopo il rendimento di scarica e prima delle perdite di distribuzione.'),
    'grid': ('Prelievo totale rete', 'kW', 'Potenza acquistata per carico e ricarica BESS.'),
    'grid_to_load': ('Rete al carico', 'kW', 'Prelievo per il solo carico al bus.'),
    'grid_to_battery': ('Rete alla BESS', 'kW', 'Prelievo per la ricarica prima delle perdite, incluso nel totale rete.'),
    'diesel': ('Produzione diesel totale', 'kW', 'Potenza media totale del diesel al bus, comprensiva della ricarica BESS.'),
    'export': ('Immissione in rete', 'kW', 'Potenza media FV immessa in rete.'),
    'pv_clipping': ('Clipping inverter FV', 'kW', 'Potenza media del nuovo FV persa per il limite AC prima del dispatch.'),
    'curtail': ('FV non utilizzato', 'kW', 'Potenza media FV disponibile ma non utilizzata né immessa in rete.'),
    'unserved': ('Carico non servito', 'kW', 'Potenza media richiesta dagli utenti e non coperta nell’intervallo.'),
    'served': ('Carico servito', 'kW', 'Potenza media consegnata agli utenti, dopo le perdite di distribuzione.'),
    'priority': ('Carico critico richiesto', 'kW', 'Potenza media del carico prioritario richiesto dagli utenti.'),
    'priority_unserved': ('Carico critico non servito', 'kW', 'Parte del carico prioritario non coperta, misurata presso gli utenti.'),
    'soc_start': ('Energia BESS iniziale', 'kWh', 'Energia accumulata nella batteria all’inizio dell’intervallo. Non è una percentuale.'),
    'soc_end': ('Energia BESS finale', 'kWh', 'Energia accumulata nella batteria alla fine dell’intervallo. Non è una percentuale.'),
    'grid_available': ('Rete disponibile', '0/1', '1 = rete presente. 0 = rete assente. In un sistema off-grid la rete resta assente senza rappresentare un nuovo blackout.'),
    'outage_step': ('Intervalli consecutivi senza rete', 'intervalli', 'Conteggio progressivo degli intervalli senza rete. Si azzera quando la rete torna disponibile.'),
    'diesel_ready': ('Diesel pronto a fine intervallo', '0/1', '1 = diesel pronto al termine dell’intervallo. Non indica che fosse attivo per l’intero intervallo.'),
    'diesel_start_command': ('Comando di avvio diesel', '0/1', '1 = comando di avvio emesso durante questo intervallo.'),
    'diesel_startup_h': ('Tempo di avviamento diesel', 'h', 'Ore trascorse nell’intervallo in attesa dell’avvio diesel. Minuti = ore × 60.'),
    'diesel_running_h': ('Tempo con diesel disponibile', 'h', 'Ore dell’intervallo in fase diesel disponibile, anche se la potenza richiesta è nulla.'),
    'diesel_islanded_h': ('Tempo in isola prima del comando', 'h', 'Ore dell’intervallo senza rete e senza una sequenza di avvio diesel impegnata.'),
    'diesel_delay_remaining_h': ('Attesa diesel residua', 'h', 'Ore di ritardo di avvio ancora da completare a fine intervallo.'),
    'diesel_to_load': ('Diesel al carico', 'kW', 'Potenza media diesel destinata al carico, misurata al bus. Esclude la ricarica BESS.'),
    'diesel_to_battery': ('Diesel alla BESS', 'kW', 'Potenza media diesel destinata alla ricarica BESS, prima del rendimento di carica.'),
    'pv_charge': ('FV alla BESS', 'kW', 'Potenza media FV destinata alla ricarica BESS, prima del rendimento di carica.'),
    'startup_priority_unserved_kWh': ('Energia critica non servita in avvio', 'kWh', 'Energia prioritaria non coperta solo durante l’attesa di avvio diesel.'),
    'startup_nonpriority_unserved_kWh': ('Energia non critica non servita in avvio', 'kWh', 'Energia non prioritaria non coperta solo durante l’attesa di avvio diesel.'),
    'startup_battery_discharge_kWh': ('Energia BESS erogata in avvio', 'kWh', 'Energia fornita dalla BESS al bus solo durante l’attesa di avvio diesel.'),
    'grid_price': ('Prezzo acquisto energia', 'valuta/kWh', 'Prezzo di acquisto in valuta base, incluso il fattore dell’anno.'),
    'export_price': ('Prezzo vendita energia', 'valuta/kWh', 'Prezzo di vendita in valuta base, incluso il fattore dell’anno.'),
    'hh': ('Carico domestico', 'kW', 'Quota del carico richiesto assegnata alle utenze domestiche.'),
    'business': ('Carico imprese', 'kW', 'Quota del carico richiesto assegnata alle imprese.'),
    'anchor': ('Carico utenze principali', 'kW', 'Quota del carico richiesto assegnata alle utenze principali.'),
    '_timestamp_source': ('Data e ora originali', 'testo', 'Timestamp originale integrale, incluso un eventuale fuso orario. La data Excel mantiene la stessa ora locale.'),
}


def _selection(run, scenario):
    if not isinstance(run, dict) or not isinstance(run.get('results'), list):
        raise ValueError('Export dispatch requires the complete saved simulation result.')
    candidates = run['results']
    if scenario is None:
        if len(candidates) != 1:
            raise ValueError('Select the scenario to export.')
        selected = candidates[0]
    else:
        matches = [item for item in candidates if item.get('name') == scenario]
        if len(matches) != 1:
            raise ValueError('The selected dispatch scenario is unavailable or ambiguous.')
        selected = matches[0]
    rows = (selected.get('result') or {}).get('dispatch')
    if not isinstance(rows, list) or not rows:
        raise ValueError('This scenario has no saved dispatch. Run the simulation before exporting.')
    project = selected.get('inputs') or run.get('project') or {}
    settings = project.get('settings') or {}
    return selected, rows, settings


def _field(key, currency):
    label, unit, meaning = FIELDS.get(key, (str(key).replace('_', ' ').capitalize(), 'Non dichiarata', 'Variabile aggiuntiva conservata come fornita dal motore.'))
    if unit == 'valuta/kWh':
        unit = currency + '/kWh'
    return label, unit, meaning


def _header(key, currency):
    label, unit, _ = _field(key, currency)
    if key == 'year':
        return 'Anno\nmodello'
    if key == 'timestamp':
        return 'Data e ora\ndel profilo'
    if key == 'grid_available':
        return 'Rete'
    return label + ('\n(' + unit + ')' if unit not in ('testo', 'data/ora', 'Non dichiarata') else '')


def _date(value):
    if isinstance(value, datetime):
        return value.replace(tzinfo=None)
    if isinstance(value, date):
        return datetime.combine(value, datetime.min.time())
    if isinstance(value, str):
        try:
            return datetime.fromisoformat(value.replace('Z', '+00:00')).replace(tzinfo=None)
        except ValueError:
            return value  # Preserve an unparseable source timestamp as explicit text.
    return value


def _styles(book):
    styles = {}
    for band in ('plain', 'alternate'):
        for kind, fmt, align in (
            ('number', NUMBER_FORMAT, 'right'), ('integer', '#,##0', 'right'),
            ('time', '0.0000', 'right'), ('price', '#,##0.0000', 'right'),
            ('date', DATE_FORMAT, 'center'), ('text', '@', 'left'),
            ('grid', GRID_FORMAT, 'center'),
        ):
            style = NamedStyle(name=band + '_' + kind)
            style.font = Font(name='Helvetica Neue', size=10, color='233B50')
            style.alignment = Alignment(horizontal=align, vertical='center')
            style.number_format = fmt
            if band == 'alternate':
                style.fill = PatternFill('solid', fgColor='F3F6F8')
            book.add_named_style(style)
            styles[(band, kind)] = style
    for name, font, fill, alignment, border in (
        ('title', Font(name='Helvetica Neue', size=14, bold=True, color='233B50'), None, Alignment(vertical='center'), Border(bottom=Side(style='thin', color='B8CBD7'))),
        ('note', Font(name='Helvetica Neue', size=10, italic=True, color='566A78'), None, Alignment(vertical='center'), None),
        ('header', Font(name='Helvetica Neue', size=10, bold=True, color='FFFFFF'), PatternFill('solid', fgColor='233B50'), Alignment(horizontal='center', vertical='center', wrap_text=True), Border(right=Side(style='thin', color='FFFFFF'))),
        ('wrap', Font(name='Helvetica Neue', size=10, color='233B50'), None, Alignment(horizontal='left', vertical='center', wrap_text=True), None),
        ('label', Font(name='Helvetica Neue', size=10, bold=True, color='233B50'), None, Alignment(horizontal='left', vertical='center', wrap_text=True), None),
    ):
        style = NamedStyle(name=name, font=font, alignment=alignment)
        if fill:
            style.fill = fill
        if border:
            style.border = border
        book.add_named_style(style)
        styles[name] = style
    return styles


def _cell(sheet, value, style):
    if isinstance(value, (dict, list, tuple)):
        value = json.dumps(value, ensure_ascii=False, allow_nan=False, separators=(',', ':'))
    if isinstance(value, float) and not math.isfinite(value):
        raise ValueError('Dispatch contains a non-finite numeric value.')
    cell = WriteOnlyCell(sheet, value=value)
    if isinstance(value, str):
        # Never let project/profile/scenario names become spreadsheet formulas.
        cell.data_type = 's'
    # Reuse the registered style array for millions of streamed cells.
    cell._style = style._style
    return cell


def _sheet_base(book, name, widths):
    sheet = book.create_sheet(name)
    sheet.sheet_view.showGridLines = False
    sheet.sheet_view.zoomScale = 85
    sheet.sheet_format.defaultRowHeight = 14
    sheet.column_dimensions['A'].width = 2.83203125
    for col, width in enumerate(widths, 2):
        sheet.column_dimensions[get_column_letter(col)].width = width
    sheet.page_setup.orientation = 'landscape'
    sheet.page_setup.paperSize = Worksheet.PAPERSIZE_A3
    sheet.page_setup.fitToWidth = 1
    sheet.page_setup.fitToHeight = 0
    sheet.sheet_properties.pageSetUpPr.fitToPage = True
    sheet.page_margins = PageMargins(left=.25, right=.25, top=.25, bottom=.25, header=.12, footer=.12)
    sheet.print_options.gridLines = False
    sheet.oddFooter.center.text = 'Pagina &P di &N'
    sheet.oddFooter.center.size = 9
    sheet.oddFooter.right.text = 'Engreen'
    sheet.oddFooter.right.size = 9
    return sheet


def _opening(sheet, title, columns, styles):
    sheet.row_dimensions[2].height = 23
    sheet.append([])
    sheet.append([None] + [_cell(sheet, title if i == 0 else None, styles['title']) for i in range(columns)])
    sheet.append([None, _cell(sheet, sheet.title, styles['note'])])
    sheet.append([])


def _kind(key, value):
    if key == 'timestamp' and isinstance(value, datetime):
        return 'date'
    if key == 'grid_available' and isinstance(value, (int, float, bool)):
        return 'grid'
    if isinstance(value, (str, dict, list, tuple)):
        return 'text'
    if key in ('year', 'source_row', 'outage_step', 'diesel_ready', 'diesel_start_command'):
        return 'integer'
    if key.endswith('_h'):
        return 'time'
    if key in ('grid_price', 'export_price'):
        return 'price'
    return 'number'


def _data_sheet(book, name, keys, row_refs, settings, scenario, styles, main):
    currency = str(settings.get('base_currency') or 'Valuta base')
    widths = [7 if key == 'year' else 22 if key == 'timestamp' else 24 if key == '_timestamp_source' else 18 if key == 'profile' else 12 if main else 17 for key in keys]
    sheet = _sheet_base(book, name, widths)
    sheet.sheet_properties.tabColor = '336B87' if main else 'CBD5DC'
    sheet.freeze_panes = 'D8'
    sheet.print_title_rows = '1:7'
    sheet.row_dimensions[5].height = 16
    sheet.row_dimensions[6].height = 16
    sheet.row_dimensions[HEADER_ROW].height = 54 if main else 72
    _opening(sheet, 'Dispatch del sistema' if main else 'Dettagli del dispatch', len(keys), styles)
    step = settings.get('step')
    step_text = f'{step * 60:g} min' if isinstance(step, (int, float)) and math.isfinite(step) else 'non dichiarato'
    sheet.append([None, _cell(sheet, f'Progetto: {settings.get("name") or "Engreen"}. Scenario: {scenario}. Passo: {step_text}.', styles['note'])])
    note = 'Potenze medie in kW. Energia BESS in kWh. Rete assente evidenziata in arancione. Definizioni nel foglio Guida.' if main else 'Valori originali aggiuntivi. Tempi diesel in ore. Minuti = ore × 60. Timestamp originale conservato come testo.'
    sheet.append([None, _cell(sheet, note, styles['note'])])
    sheet.append([None] + [_cell(sheet, _header(key, currency), styles['header']) for key in keys])
    for index, row in enumerate(row_refs):
        band = 'plain' if index % 2 == 0 else 'alternate'
        cells = [None]
        for key in keys:
            value = row.get('timestamp') if key == '_timestamp_source' else row.get(key)
            if key == 'timestamp':
                value = _date(value)
            cells.append(_cell(sheet, value, styles[(band, _kind(key, value))]))
        sheet.append(cells)
    last_col = get_column_letter(len(keys) + 1)
    last_row = HEADER_ROW + len(row_refs)
    sheet.auto_filter.ref = f'B{HEADER_ROW}:{last_col}{last_row}'
    sheet.print_area = f'B2:{last_col}{last_row}'
    if main:
        sheet.conditional_formatting.add(f'B8:{last_col}{last_row}', FormulaRule(formula=['AND($D8<>"",$D8=0)'], fill=PatternFill('solid', fgColor='FFF0DA'), font=Font(color='7A4300')))
    return sheet.title


def _guide(book, styles, run, settings, scenario, rows, keys, groups, source_name):
    sheet = _sheet_base(book, 'Guida', [31, 31, 18, 82])
    sheet.sheet_properties.tabColor = '233B50'
    sheet.print_title_rows = '1:4'
    _opening(sheet, 'Guida al dispatch esportato', 4, styles)
    values = [
        ('Progetto', settings.get('name') or 'Engreen'),
        ('Scenario esportato', scenario),
        ('Origine', source_name or 'Risultati salvati della simulazione Engreen'),
        ('Versione del risultato', run.get('version')),
        ('Intervalli esportati', len(rows)),
        ('Anni del modello esportati', len(groups)),
        ('Passo di simulazione (h)', settings.get('step')),
        ('Calendario del primo profilo', _date(rows[0].get('timestamp'))),
        ('Valuta base', settings.get('base_currency')),
    ]
    for label, value in values:
        kind = 'date' if isinstance(value, datetime) else 'integer' if label in ('Versione del risultato', 'Intervalli esportati', 'Anni del modello esportati') and isinstance(value, (int, float)) else 'time' if label == 'Passo di simulazione (h)' else 'number' if isinstance(value, (int, float)) else 'text'
        sheet.append([None, _cell(sheet, label, styles['label']), _cell(sheet, value, styles[('plain', kind)])])
    notes = [
        ('Come usare i fogli', 'Aprire Dispatch per leggere i flussi principali. Ogni anno del modello ha il proprio foglio. Dettagli conserva le altre variabili e i riferimenti al profilo.'),
        ('Esportazione del progetto', 'Sono riportati tutti gli intervalli salvati del progetto nello scenario scelto. Il BAU è un risultato separato e non è incluso in questo dispatch.'),
        ('Potenze ed energia', 'I flussi in kW sono potenze medie nell’intervallo. Energia dell’intervallo (kWh) = potenza media (kW) × passo (h). Non sommare direttamente i kW per ottenere kWh.'),
        ('Carico e perdite', 'Carico richiesto e carico non servito sono misurati presso gli utenti. FV, BESS, rete e diesel al carico sono misurati al bus. Con perdite di distribuzione attive, i due livelli non coincidono.'),
        ('Stato della batteria', 'Energia BESS iniziale e finale sono espresse in kWh accumulati. La ricarica è potenza in ingresso al bus BESS, prima del rendimento. Non è lo stato di carica percentuale.'),
        ('Blackout e avvio diesel', 'Rete = Assente indica indisponibilità della rete. Nel sistema off-grid questa è la condizione ordinaria. I dettagli separano avviamento, disponibilità e attesa residua del diesel, tutti in ore.'),
        ('Anno e calendario', 'Anno del modello identifica l’anno economico. Data e ora restano quelle del profilo sorgente e possono ripetersi fra anni. L’export non sposta le date. L’eventuale fuso è conservato nella data e ora originali.'),
        ('Campioni annualizzati', 'Le righe sono gli intervalli effettivamente simulati. Se il modello annualizza un campione, questa tabella non moltiplica né replica gli intervalli.'),
        ('Precisione e dati mancanti', 'Le celle conservano i numeri del risultato senza arrotondamento applicativo. La visualizzazione usa due decimali per le potenze e l’energia. Una cella vuota significa dato non disponibile, non zero.'),
        ('Stampa e aggiornamento', 'I fogli sono predisposti per A3 orizzontale, una pagina in larghezza e più pagine in altezza, con intestazioni ripetute. Per nuovi risultati, simulare di nuovo nel sito ed esportare.'),
    ]
    next_row = 5 + len(values)
    for label, note in notes:
        row = next_row
        sheet.row_dimensions[row].height = 43
        sheet.append([None, _cell(sheet, label, styles['label']), None, None, _cell(sheet, note, styles['wrap'])])
        next_row += 1
    sheet.append([])
    dictionary_header = next_row + 1
    sheet.row_dimensions[dictionary_header].height = 24
    sheet.append([None] + [_cell(sheet, value, styles['header']) for value in ['Campo originale', 'Colonna leggibile', 'Unità', 'Significato']])
    currency = str(settings.get('base_currency') or 'Valuta base')
    for index, key in enumerate(keys + ['_timestamp_source']):
        label, unit, meaning = _field(key, currency)
        sheet.row_dimensions[dictionary_header + index + 1].height = 30
        sheet.append([None, _cell(sheet, key, styles['wrap']), _cell(sheet, label, styles['wrap']), _cell(sheet, unit, styles['wrap']), _cell(sheet, meaning, styles['wrap'])])
    last_row = dictionary_header + len(keys) + 1
    sheet.auto_filter.ref = f'B{dictionary_header}:E{last_row}'
    sheet.print_area = f'B2:E{last_row}'
    return sheet


def export_dispatch(run, scenario=None, *, destination=None, source_name=None, log=None, max_rows_per_sheet=EXCEL_MAX_ROWS - HEADER_ROW):
    """Return {xlsx: bytes, filename, scenario, row_count}; optionally save to path.

    ``run`` is the complete ``model.run`` result, not a project or a dispatch
    array. Selection is by exact scenario/result name, including budget variants.
    With ``destination``, stream the workbook there and omit the bytes field.
    """
    selected, rows, settings = _selection(run, scenario)
    scenario = selected.get('name') or 'Scenario'
    if not isinstance(max_rows_per_sheet, int) or not 1 <= max_rows_per_sheet <= EXCEL_MAX_ROWS - HEADER_ROW:
        raise ValueError('Invalid dispatch worksheet row limit.')
    keys, seen, groups = [], set(), OrderedDict()
    for row in rows:
        if not isinstance(row, dict):
            raise ValueError('A dispatch row is not a valid record.')
        for key in row:
            if key not in seen:
                seen.add(key)
                keys.append(key)
        year = row.get('year')
        if not isinstance(year, (str, int, float, type(None))):
            raise ValueError('Invalid dispatch model year.')
        groups.setdefault(year, []).append(row)
    detail_keys = ['year', 'timestamp', 'profile', 'source_row', '_timestamp_source'] + [key for key in keys if key not in MAIN_KEYS and key not in ('profile', 'source_row')]
    if len(detail_keys) + 1 > 16384:
        raise ValueError('The dispatch exceeds the Excel column limit.')
    book = openpyxl.Workbook(write_only=True)
    book._named_styles[0].font = Font(name='Helvetica Neue', size=11)
    book._named_styles[0].alignment = Alignment(vertical='center')
    book._cell_styles[0] = book._named_styles[0]._style
    book.loaded_theme = theme_xml.replace('typeface="Calibri"', 'typeface="Helvetica Neue"').replace('typeface="Cambria"', 'typeface="Helvetica Neue"')
    book.calculation = CalcProperties(calcMode='autoNoTable', iterate=True, iterateCount=100, iterateDelta=.001)
    book.properties.creator = 'Engreen'
    book.properties.title = 'Dispatch del sistema energetico'
    book.properties.subject = f'{settings.get("name") or "Engreen"}, scenario {scenario}'
    styles = _styles(book)
    parts = []
    for index, (year, records) in enumerate(groups.items(), 1):
        year_label = str(year) if year is not None else str(index)
        safe_year = re.sub(r'[\\/*?:\[\]]', '_', year_label)[:12]
        for part, start in enumerate(range(0, len(records), max_rows_per_sheet), 1):
            suffix = f' {safe_year}' + (f' ({part})' if len(records) > max_rows_per_sheet else '')
            parts.append((suffix, records[start:start + max_rows_per_sheet]))
    total = len(parts) * 2
    for main in (True, False):
        for index, (suffix, records) in enumerate(parts):
            if log:
                log('__ENGREEN_PROGRESS__' + json.dumps({'kind': 'dispatch_export', 'phase': 'Building dispatch Excel', 'message': f'Writing {"dispatch" if main else "details"}, model year{suffix}…', 'completed': index + (0 if main else len(parts)), 'total': total}))
            _data_sheet(book, ('Dispatch' if main else 'Dettagli') + suffix, MAIN_KEYS if main else detail_keys, records, settings, scenario, styles, main)
    _guide(book, styles, run, settings, scenario, rows, keys, groups, source_name)
    stem = re.sub(r'[^\w.-]+', '_', f'{settings.get("name") or "Engreen"}_{scenario}', flags=re.UNICODE).strip('._')[:120] or 'Engreen'
    result = {'filename': stem + '_dispatch.xlsx', 'scenario': scenario, 'row_count': len(rows)}
    if log:
        log('__ENGREEN_PROGRESS__' + json.dumps({'kind': 'dispatch_export', 'phase': 'Saving dispatch Excel', 'message': 'Compressing the Excel workbook for download…', 'completed': total, 'total': total}))
    if destination is None:
        output = io.BytesIO()
        book.save(output)
        result['xlsx'] = output.getvalue()
    else:
        book.save(str(Path(destination)))
    return result
