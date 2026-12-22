"""First-year FlexZA dispatch sheets. Stream numeric rows outside openpyxl."""

from datetime import datetime
from math import isfinite

from openpyxl.cell import Cell
from openpyxl.chart import LineChart, Reference
from openpyxl.formatting.rule import FormulaRule
from openpyxl.styles import Alignment, Font, PatternFill
from openpyxl.utils import get_column_letter
from openpyxl.utils.datetime import to_excel


HEADERS = (
    'timestamp', 'load_kW', 'priority_load_kW', 'pv_available_kW', 'grid_available',
    'pv_to_load_kW', 'battery_charge_kW', 'battery_discharge_kW', 'grid_to_load_kW',
    'diesel_to_load_kW', 'load_shed_kW', 'priority_load_shed_kW', 'soc_kWh',
    'revenue_price_{ccy}_per_kWh', 'revenue_{ccy}', 'diesel_starting', 'pv_export_kW',
    'pv_curtail_kW', 'pv_to_battery_kW', 'diesel_to_battery_kW', 'diesel_generation_kW',
    'diesel_fuel_liters', 'diesel_startup_hours', 'diesel_running_hours',
    'diesel_available_end', 'diesel_startup_remaining_h', 'blackout_event_start',
    'soc_start_kWh', 'startup_critical_unserved_kWh', 'startup_noncritical_unserved_kWh',
    'startup_battery_discharge_kWh', 'reserve_target_soc_kWh', 'available_reserve_kWh',
    'reserve_shortfall_kWh', 'islanded_hours', 'diesel_start_command',
    'diesel_start_command_offset_h', 'critical_shortfall_peak_kW', 'critical_shortfall_duration_h',
)
_LETTERS = tuple(get_column_letter(i) for i in range(1, len(HEADERS) + 3))


def _year_one(entry):
    return (row for row in entry['result']['dispatch'] if row.get('year', 1) == 1)


def add_dispatch(wb, name, entry, currency):
    """Create the sheet and chart first, registering the Excel date style for streaming."""
    last = 1 + sum(1 for _ in _year_one(entry))
    if not 2 <= last <= 1048576:
        raise ValueError(f'{name} requires a first-year dispatch within the Excel row limit.')
    charging='grid_to_battery' in entry['result']['dispatch'][0]
    headers=HEADERS+(('grid_to_battery_kW','grid_import_kW') if charging else ())
    end=_LETTERS[len(headers)-1]
    ws = wb.create_sheet(name)
    ws.freeze_panes = 'A2'
    ws.print_title_rows = '1:1'
    ws.auto_filter.ref = f'A1:{end}{last}'
    fill = PatternFill('solid', fgColor='DDEBF7')
    font = Font(bold=True, color='000000')
    align = Alignment(horizontal='center', vertical='center')
    for i, label in enumerate(headers, 1):
        title = label.format(ccy=currency.lower())
        cell = ws.cell(1, i, title)
        cell.fill, cell.font, cell.alignment = fill, font, align
        ws.column_dimensions[_LETTERS[i - 1]].width = max(22 if i == 1 else 18, len(title) + 5)
    ws.row_dimensions[1].height = 23
    date_cell = Cell(ws, row=2, column=1)
    date_cell.number_format = 'yyyy-mm-dd hh:mm:ss'
    entry['_flex_date_style'] = date_cell.style_id
    region = f'A2:{end}{last}'
    for letter, color, background in [('L', 'FFFFFF', '9C0006'), ('K', '9C0006', 'F4CCCC')]:
        ws.conditional_formatting.add(region, FormulaRule(
            formula=[f'${letter}2>1E-9'], stopIfTrue=True,
            fill=PatternFill('solid', fgColor=background), font=Font(bold=True, color=color)))
    if last >= 3:
        chart = LineChart()
        chart.title = 'Interval-average dispatch (kW)'
        chart.y_axis.title = 'kW / availability (0–1)'
        chart.x_axis.title = 'Interval · year 1'
        chart.add_data(Reference(ws, min_col=2, max_col=11, min_row=1, max_row=last),
                       titles_from_data=True)
        chart.width, chart.height = 18, 9
        ws.add_chart(chart, 'AP2' if charging else 'AN2')
    return ws


def _shortfall(row, step):
    # Each interval contains one phase or a startup phase and a running phase.
    # Recover the two rates from the saved energy, preserving short-duration peaks.
    start = row['diesel_startup_h']
    first = row['startup_priority_unserved_kWh']
    rest = max(0., row['priority_unserved'] * step - first)
    a = first / start if start > 1e-12 else 0.
    b = rest / (step - start) if step - start > 1e-12 else 0.
    duration = (start if a > 1e-9 else 0.) + (step - start if b > 1e-9 else 0.)
    return max(a, b), duration


def _number(value):
    # No user text or formulas are ever inserted into the raw worksheet XML.
    if type(value) not in (int, float, bool) or not isfinite(value):
        raise ValueError('Expected a finite numeric value in the dispatch.')
    if not value:
        return '0'
    return '1' if value == 1 else str(value)


def write_rows(file, entry, currency):
    """Write rows 2..N, omitting blank command offsets. Return the number of intervals."""
    date_style = int(entry.pop('_flex_date_style'))
    result, inputs = entry['result'], entry['inputs']
    settings = inputs['settings']
    step = settings['step']
    diesel_yield = inputs['years'][0].get('diesel_yield') or 1
    capacity = (result.get('total_sizes') or result['sizes'])['battery']
    floor = capacity * (1 - settings['dod'])
    target = min(capacity, floor + (settings.get('reserve') or 0))
    count = 0
    for count, row in enumerate(_year_one(entry), 1):
        stamp = datetime.fromisoformat(row['timestamp']).replace(tzinfo=None)
        soc = row['soc_end']
        command = row['diesel_start_command']
        peak, duration = _shortfall(row, step)
        values = (
            row['load'], row['priority'], row['pv'], row['grid_available'],
            row['pv_to_load'], row['charge'], row['discharge'], row.get('grid_to_load',row['grid']),
            row['diesel_to_load'], row['unserved'], row['priority_unserved'], soc,
            row['export_price'], row['export'] * step * row['export_price'],
            int(row['diesel_startup_h'] > 0), row['export'], row['curtail'],
            row['pv_charge'], row['diesel_to_battery'], row['diesel'],
            row['diesel'] * step / diesel_yield, row['diesel_startup_h'],
            row['diesel_running_h'], row['diesel_ready'], row['diesel_delay_remaining_h'],
            int(row['outage_step'] == 1), row['soc_start'], row['startup_priority_unserved_kWh'],
            row['startup_nonpriority_unserved_kWh'], row['startup_battery_discharge_kWh'],
            target, max(0., soc - floor), max(0., target - soc), row['diesel_islanded_h'],
            command, 0 if command else None, peak, duration,
        )
        if 'grid_to_battery' in row:values+=(row['grid_to_battery'],row['grid'])
        index = count + 1
        cells = ''.join(f'<c r="{letter}{index}"><v>{_number(value)}</v></c>'
                        for letter, value in zip(_LETTERS[1:], values) if value is not None)
        file.write((f'<row r="{index}"><c r="A{index}" s="{date_style}">'
                    f'<v>{to_excel(stamp)}</v></c>{cells}</row>\n').encode('ascii'))
    return count
