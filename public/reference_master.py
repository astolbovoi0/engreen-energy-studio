"""Import the supplied Microgrid GA Master without running its optimizer.

Input validation/readers and the blackout realization algorithm are adapted from
the user-supplied optimizer_ga(2).py (2026-12-02). Dispatch, finance, optimization,
and result formatting are NOT copied: imported inputs use the site's engines.
Only declared formula links are resolved, directly from live workbook cells.
"""
import copy
import hashlib
import json
import math
import random
import re
from datetime import datetime,timedelta
from decimal import Decimal
from pathlib import Path
from types import SimpleNamespace
import openpyxl

SHEETS = {'run': '00_Run', 'input': '01_Project_Data_Input', 'components': '02_Components', 'economics': '03_Economic_Assumptions', 'ga': '04_GA_Settings', 'rules': '05_Rule_Based_Settings', 'index': '06_Scenario_Index', 'methodology': '07_Methodology'}

COMPONENTS = ['PV', 'Battery_energy', 'Battery_power', 'Diesel_power', 'Grid_import_limit']

FIELD_ALIASES = {'Scenario_name': 'scenario_name', 'PV_Performance Ratio': 'pv_pr', 'Capex_eur_per_unit': 'capex_eur_per_unit', 'Variable_cost_eur_per_kWh': 'variable_cost_eur_per_kWh', 'Bau_component': 'bau_component'}

class _MemorySheet:
    """One-pass snapshot avoids repeated XML scans on read-only workbooks."""
    def __init__(self, source, parent):
        self.title=source.title
        self.parent=parent
        self.rows=list(source.iter_rows(values_only=True))
        self.max_row=len(self.rows)
        self.max_column=max((len(row) for row in self.rows),default=0)

    def cell(self,row,column):
        value=self.rows[row-1][column-1] if 0<row<=len(self.rows) and 0<column<=len(self.rows[row-1]) else None
        return SimpleNamespace(value=value)

    def __getitem__(self,key):
        row,column=openpyxl.utils.cell.coordinate_to_tuple(key)
        return self.cell(row,column)

    def iter_rows(self,min_row=1,max_row=None,min_col=1,max_col=None,values_only=False):
        for row in range(min_row,(max_row or self.max_row)+1):
            cells=tuple(self.cell(row,col) for col in range(min_col,(max_col or self.max_column)+1))
            yield tuple(cell.value for cell in cells) if values_only else cells


class _MemoryWorkbook(dict):
    def __init__(self, workbook):
        super().__init__()
        self.sheetnames=list(workbook.sheetnames)
        inputs=set(SHEETS.values())|{'03_GA_Settings','04_Rule_Based_Settings',
            '05_Scenario_Index','06_Methodology','08_Scenarios'}
        for name in self.sheetnames:
            if name in inputs:self[name]=_MemorySheet(workbook[name],self)


class _MasterReader:
    def __init__(self):
        self.sheets=copy.deepcopy(SHEETS)

    def canonical_field_name(self, value):
        name = str(value).strip()
        return FIELD_ALIASES.get(name, name)

    def require_value(self, data, key):
        value = data.get(key)
        if value is None or (isinstance(value, str) and (not value.strip())):
            sheet = self.sheets['ga'] if key.startswith('ga_') else self.sheets['rules'] if key.startswith(('rule_', 'battery_', 'blackout_', 'initial_')) or key in {'max_priority_unserved_pct', 'priority_load_policy'} else self.sheets['run']
            location = data.get('_locations', {}).get(key, f'{sheet}, parametro {key!r}')
            raise ValueError(f'{location} ({key}): dato obbligatorio mancante. Il modello si ferma senza sostituzioni automatiche.')
        return value

    def require_number(self, data, key):
        value = self.require_value(data, key)
        try:
            return self.as_float(value)
        except (ValueError, TypeError) as exc:
            location = data.get('_locations', {}).get(key, key)
            raise ValueError(f'{location} ({key}): valore numerico non valido {value!r}.') from exc

    def require_integer(self, data, key, minimum):
        value = self.require_number(data, key)
        if value != int(value) or value < minimum:
            location = data.get('_locations', {}).get(key, key)
            raise ValueError(f'{location} ({key}): richiesto un intero >= {minimum}, senza arrotondamenti automatici.')
        return int(value)

    def require_headers(self, ws, headers, names):
        missing = [name for name in names if name not in headers]
        if missing:
            raise ValueError(f"{ws.title}, intestazioni riga 6: colonne obbligatorie mancanti {', '.join(missing)}.")

    def validate_replacement(self, component):
        value = self.require_value(component, 'replacement_year')
        if isinstance(value, str) and value.strip().upper() == 'NONE':
            return
        year = self.require_number(component, 'replacement_year')
        if year < 1 or year != int(year):
            raise ValueError(f"{component.get('_locations', {}).get('replacement_year', 'replacement_year')}: indicare un anno intero >=1 oppure NONE.")
        pct = self.require_number(component, 'replacement_cost_pct_of_capex')
        if pct < 0:
            raise ValueError('replacement_cost_pct_of_capex deve essere non negativo.')

    def validate_settings(self, settings):
        settings.setdefault('reserve_minimum_capacity_enforced', True)
        settings.setdefault('ga_save_history', False)
        settings.setdefault('objective_mode', 'maximize_npv')
        settings.setdefault('pareto_exploration_mode', 'nsga2_only')
        modes = {'objective_mode': {'maximize_npv', 'maximize_irr', 'maximize_npv_irr'}, 'pareto_exploration_mode': {'nsga2_only', 'complete_grid'}, 'priority_load_policy': {'shed_non_priority_first'}, 'blackout_mode': {'manual', 'random'}, 'rule_blackout_reserve_mode': {'normal_only', 'grid_available'}, 'rule_diesel_mode': {'backup_only', 'dispatchable'}, 'diesel_fuel_model': {'energy_only'}, 'blackout_startup_load_scope': {'critical_only'}, 'reserve_requirement_mode': {'critical_peak_startup'}, 'reserve_below_requirement_policy': {'infeasible'}, 'diesel_reserve_charge_priority': {'load_first'}, 'blackout_running_load_scope': {'total_load'}, 'initial_battery_soc_mode': {'minimum_plus_reserve', 'fixed_pct'}}
        self.require_value(settings, 'scenario_name')
        for key, allowed in modes.items():
            value = str(self.require_value(settings, key)).strip().lower()
            if value not in allowed:
                raise ValueError(f"{settings.get('_locations', {}).get(key, key)}: valore {value!r} non supportato; ammessi {sorted(allowed)}.")
            settings[key] = value
        for key in ('run_genetic_algorithm', 'run_bau', 'include_load_shed_penalty_in_npv', 'annualize_reliability_penalty', 'rule_use_battery_when_grid_available', 'rule_diesel_charge_battery_to_reserve', 'rule_battery_discharge_after_diesel_start', 'reserve_sizing_pv_credit', 'reserve_minimum_capacity_enforced', 'ga_save_history'):
            try:
                settings[key] = self.parse_bool(self.require_value(settings, key))
            except ValueError as exc:
                raise ValueError(f"{settings.get('_locations', {}).get(key, key)}: {exc}") from exc
        if settings['reserve_sizing_pv_credit']:
            raise ValueError('reserve_sizing_pv_credit: il dimensionamento della riserva richiede FV pari a zero; usare FALSE.')
        if 'critical_load_share_pct' in settings and (not 0 <= self.require_number(settings, 'critical_load_share_pct') <= 100):
            raise ValueError('critical_load_share_pct deve essere compreso fra 0 e 100%.')
        for key in ('time_step_h', 'simulation_days', 'diesel_kWh_per_liter', 'battery_fixed_c_rate'):
            if self.require_number(settings, key) <= 0:
                raise ValueError(f"{settings.get('_locations', {}).get(key, key)}: richiesto un numero >0.")
        for key in ('load_shed_penalty_eur_per_kWh', 'diesel_price_eur_per_liter', 'pv_pr', 'rule_blackout_reserve_kWh', 'grid_emission_factor_kgCO2_per_kWh', 'diesel_emission_factor_kgCO2_per_kWh', 'diesel_start_delay_min', 'reserve_extra_power_kW'):
            if self.require_number(settings, key) < 0:
                raise ValueError(f'{key}: richiesto un numero >=0.')
        for key in ('battery_charge_eff', 'battery_discharge_eff'):
            if not 0 < self.require_number(settings, key) <= 1:
                raise ValueError(f'{key}: richiesto 0 < valore <= 1.')
        soc_percentages = ['rule_min_soc_grid_available_pct', 'rule_min_soc_blackout_pct']
        if settings['initial_battery_soc_mode'] == 'fixed_pct':
            soc_percentages.append('initial_battery_soc_pct')
        for key in soc_percentages:
            if not 0 <= self.require_number(settings, key) <= 100:
                raise ValueError(f'{key}: richiesto 0 <= valore <= 100.')
        for key in ('max_unserved_energy_kWh', 'min_served_load_pct', 'max_priority_unserved_pct'):
            value = self.require_value(settings, key)
            if isinstance(value, str) and value.strip().upper() == 'DISABLED':
                continue
            number = self.require_number(settings, key)
            if number < 0 or (key.endswith('_pct') and number > 100):
                raise ValueError(f'{key}: soglia fuori dominio; usare DISABLED solo per disattivare esplicitamente.')
        population = self.require_integer(settings, 'ga_population_size', 4)
        self.require_integer(settings, 'ga_generations', 1)
        elite = self.require_integer(settings, 'ga_elite_count', 1)
        tournament = self.require_integer(settings, 'ga_tournament_size', 2)
        self.require_integer(settings, 'ga_seed', 0)
        self.require_integer(settings, 'project_lifetime_years', 1)
        if elite > population or tournament > population or (not 0 <= self.require_number(settings, 'ga_mutation_rate') <= 1):
            raise ValueError('Parametri GA fuori dominio: non vengono limitati o corretti automaticamente.')
        for key in ('rule_dispatch_order_grid_available', 'rule_dispatch_order_blackout'):
            self.parse_dispatch_order(self.require_value(settings, key))
        if self.parse_dispatch_order(settings['rule_dispatch_order_blackout']) != ['diesel']:
            raise ValueError('rule_dispatch_order_blackout deve essere diesel; il controllo BESS di avviamento è separato.')
        if settings['blackout_mode'] == 'random':
            if self.require_value(settings, 'blackout_period') not in {'daily', 'weekly', 'monthly'}:
                raise ValueError('blackout_period deve essere daily, weekly o monthly.')
            self.require_number(settings, 'blackout_hours_per_period')
            self.require_integer(settings, 'blackout_seed', 0)

    def resolve_sheet_layout(self, wb):
        layouts = {'economics': ('03_Economic_Assumptions',), 'ga': ('04_GA_Settings', '03_GA_Settings'), 'rules': ('05_Rule_Based_Settings', '04_Rule_Based_Settings'), 'index': ('06_Scenario_Index', '05_Scenario_Index'), 'methodology': ('07_Methodology', '06_Methodology')}
        for key, names in layouts.items():
            found = [name for name in names if name in wb.sheetnames]
            if len(found) != 1:
                raise ValueError(f'Foglio richiesto mancante o ambiguo per {key}: atteso uno solo fra {names}, presenti {found}.')
            self.sheets[key] = found[0]

    def parse_bool(self, value):
        if isinstance(value, bool):
            return value
        if isinstance(value, (int, float)) and value in (0, 1):
            return bool(value)
        text = str(value).strip().lower() if value is not None else ''
        if text in {'true', '1', 'yes', 'y', 'si', 'sì'}:
            return True
        if text in {'false', '0', 'no', 'n'}:
            return False
        raise ValueError(f'Booleano mancante o non valido: {value!r}. Specificare TRUE oppure FALSE.')

    def as_float(self, value):
        if value is None or (isinstance(value, str) and (not value.strip())):
            raise ValueError('Dato numerico mancante: il calcolo è interrotto, senza valori di riserva.')
        if isinstance(value, bool):
            raise ValueError(f'Atteso un numero, non un booleano: {value!r}.')
        number = float(value)
        if not math.isfinite(number):
            raise ValueError(f'Numero non finito: {value!r}.')
        return number

    def optional_float(self, value):
        if isinstance(value, str) and value.strip().upper() in {'DISABLED', 'NONE'}:
            return None
        return self.as_float(value)

    def read_critical_load_fraction(self, ws):
        """Read the single editable percentage input, without Excel formula caches."""
        value = ws['E4'].value
        location = f'{ws.title}!E4'
        if isinstance(value, bool) or not isinstance(value, (int, float)):
            raise ValueError(f'{location}: quota carichi critici mancante o non numerica; inserire una percentuale tra 0% e 100% (20% corrisponde al numero 0.20).')
        fraction = float(value)
        if not math.isfinite(fraction) or not 0 <= fraction <= 1:
            raise ValueError(f'{location}: quota carichi critici fuori dominio; richiesto un numero tra 0 e 1, formattato come percentuale (esempio: 0.20 = 20%).')
        return fraction

    def resolve_critical_share_parameter(self, ws, formula, location):
        """Support only the declared link from the percentage parameter to input E4."""
        compact = re.sub('\\s+', '', formula)
        match = re.fullmatch("=(?:'((?:[^']|'')+)'|([A-Za-z0-9_]+))!\\$?([A-Za-z]+)\\$?(\\d+)\\*100", compact)
        source_sheet = (match.group(1) or match.group(2)).replace("''", "'") if match else None
        source_cell = (match.group(3) + match.group(4)).upper() if match else None
        if source_sheet != self.sheets['input'] or source_cell != 'E4':
            raise ValueError(f"{location} (critical_load_share_pct): formula non supportata; usare ='{self.sheets['input']}'!E4*100 oppure una percentuale numerica tra 0 e 100.")
        if source_sheet not in ws.parent.sheetnames:
            raise ValueError(f'{location} (critical_load_share_pct): foglio {source_sheet!r} mancante.')
        return self.read_critical_load_fraction(ws.parent[source_sheet]) * 100.0

    def read_key_value_sheet(self, ws, start_row=7):
        data = {'_locations': {}}
        for row in range(start_row, ws.max_row + 1):
            key = ws.cell(row, 1).value
            value = ws.cell(row, 2).value
            if key is None or (isinstance(key, str) and (not key.strip())):
                if value is not None and (not (isinstance(value, str) and (not value.strip()))):
                    raise ValueError(f'{ws.title}!B{row}: valore senza nome parametro in A{row}.')
                continue
            name = self.canonical_field_name(key)
            if name in data:
                raise ValueError(f'Parametro duplicato {name!r} in {ws.title}!A{row}.')
            location = f'{ws.title}!B{row}'
            if name == 'critical_load_share_pct' and isinstance(value, str) and value.lstrip().startswith('='):
                value = self.resolve_critical_share_parameter(ws, value, location)
            data[name] = value
            data['_locations'][name] = location
        return data

    def read_components(self, ws, settings=None):
        headers = self.header_map(ws)
        required = ['component', 'active', 'sizing_mode', 'capex_eur_per_unit', 'variable_cost_eur_per_kWh', 'fixed_om_pct_of_capex_per_year', 'replacement_year', 'replacement_cost_pct_of_capex']
        self.require_headers(ws, headers, required)
        capex_parameters = {'PV': 'pv_capex_eur_per_unit', 'Battery_energy': 'battery_energy_capex_eur_per_unit', 'Battery_power': 'battery_power_capex_eur_per_unit'}
        reference_pattern = re.compile("^=\\s*(?:'((?:[^']|'')+)'|([A-Za-z_][A-Za-z0-9_ ]*))!\\s*(\\$?[A-Za-z]+\\$?[0-9]+)\\s*$")
        rows = {}
        row = 7
        while row <= ws.max_row:
            name = ws.cell(row, headers['component']).value
            if name is None or not str(name).strip():
                break
            name = str(name).strip()
            if name not in COMPONENTS or name in rows:
                raise ValueError(f'Componente sconosciuto o duplicato {name!r} in {ws.title}!A{row}.')
            item = {key: ws.cell(row, col).value for key, col in headers.items()}
            item['_locations'] = {key: f'{ws.title}!{openpyxl.utils.get_column_letter(col)}{row}' for key, col in headers.items()}
            if 'salvage_value_pct_of_capex' not in headers:
                item['salvage_value_pct_of_capex'] = 0.0
            try:
                item['active'] = self.parse_bool(self.require_value(item, 'active'))
            except ValueError as exc:
                raise ValueError(f"{item['_locations']['active']}: {exc}") from exc
            capex_input = item.get('capex_eur_per_unit')
            if isinstance(capex_input, str) and capex_input.lstrip().startswith('='):
                address = item['_locations']['capex_eur_per_unit']
                if settings is None:
                    if self.sheets['run'] not in ws.parent.sheetnames:
                        raise ValueError(f"{address}: foglio {self.sheets['run']!r} mancante per il collegamento CAPEX.")
                    settings = self.read_key_value_sheet(ws.parent[self.sheets['run']])
                key = capex_parameters.get(name)
                location = (settings or {}).get('_locations', {}).get(key) if key else None
                match = reference_pattern.fullmatch(capex_input.strip())
                if match is None or location is None or '!' not in location:
                    raise ValueError(f"{address}: CAPEX collegato non valido; ammesso solo il riferimento diretto al parametro {key or name!r} in {self.sheets['run']}.")
                reference_sheet = (match.group(1) or match.group(2)).replace("''", "'")
                reference_cell = match.group(3).replace('$', '').upper()
                source_sheet, source_cell = location.rsplit('!', 1)
                if source_sheet != self.sheets['run'] or reference_sheet != source_sheet or reference_cell != source_cell.replace('$', '').upper():
                    raise ValueError(f"{address}: il CAPEX deve collegarsi a {location} ({key}) in {self.sheets['run']}.")
                if key not in settings:
                    raise ValueError(f"{address}: parametro {key!r} mancante in {self.sheets['run']}.")
                item['capex_eur_per_unit'] = settings[key]
                item['_locations']['capex_eur_per_unit'] = location
            pv_capex = item.get('capex_eur_per_unit')
            if name == 'PV' and (pv_capex is None or (isinstance(pv_capex, str) and (not pv_capex.strip()))):
                raise ValueError(f"{item['_locations']['capex_eur_per_unit']}: costo lordo FV mancante; inserire il costo iniziale in EUR/kWp necessario per la simulazione senza grant. Nessun costo viene assunto automaticamente.")
            sizes = self.values_for_component(item)
            for key in ('capex_eur_per_unit', 'variable_cost_eur_per_kWh', 'fixed_om_pct_of_capex_per_year', 'salvage_value_pct_of_capex'):
                item[key] = self.require_number(item, key)
                if item[key] < 0:
                    raise ValueError(f"{item['_locations'][key]} ({key}): il valore deve essere non negativo.")
            if item['active'] and max(sizes) > 0 and (item['capex_eur_per_unit'] > 0):
                self.validate_replacement(item)
            rows[name] = item
            row += 1
        missing = [name for name in COMPONENTS if name not in rows]
        if missing:
            raise ValueError(f"{ws.title}: righe componente mancanti: {', '.join(missing)}.")
        return rows

    def read_economic_profile(self, ws, settings):
        headers = self.header_map(ws)
        keys = ['year', 'discount_rate_pct', 'revenue_multiplier', 'grid_price_multiplier', 'diesel_price_eur_per_liter', 'diesel_kWh_per_liter', 'variable_opex_multiplier', 'fixed_om_multiplier', 'capex_replacement_multiplier']
        self.require_headers(ws, headers, keys)
        years = self.require_integer(settings, 'project_lifetime_years', 1)
        rows = []
        for year in range(1, years + 1):
            row = year + 6
            item = {key: ws.cell(row, headers[key]).value for key in keys}
            item['_locations'] = {key: f'{ws.title}!{openpyxl.utils.get_column_letter(headers[key])}{row}' for key in keys}
            actual_year = self.require_integer(item, 'year', 1)
            if actual_year != year:
                raise ValueError(f"{item['_locations']['year']}: atteso anno {year}, trovato {actual_year}. Gli anni non vengono riordinati o completati.")
            for key in keys[1:]:
                item[key] = self.require_number(item, key)
                if key == 'discount_rate_pct':
                    valid = item[key] > -100
                elif key == 'diesel_kWh_per_liter':
                    valid = item[key] > 0
                else:
                    valid = item[key] >= 0
                if not valid:
                    raise ValueError(f"{item['_locations'][key]} ({key}): valore fuori dominio.")
            item['year'] = actual_year
            rows.append(item)
        for row in range(years + 7, ws.max_row + 1):
            if ws.cell(row, headers['year']).value is not None:
                raise ValueError(f'{ws.title}!A{row}: anno aggiuntivo oltre project_lifetime_years={years}.')
        return rows

    def header_map(self, ws, row=6):
        mapping = {}
        col = 1
        while True:
            value = ws.cell(row=row, column=col).value
            if value is None or str(value).strip() == '':
                break
            name = self.canonical_field_name(value)
            if name in mapping:
                raise ValueError(f"Duplicate column '{name}' in {ws.title}, row {row} (including Excel aliases).")
            mapping[name] = col
            col += 1
        return mapping

    def read_timeseries(self, ws, settings):
        headers = self.header_map(ws)
        pv_mode = str(self.require_value(settings, 'pv_profile_mode'))
        if pv_mode not in {'capacity_factor', 'irradiance_pr'}:
            raise ValueError('pv_profile_mode deve essere capacity_factor oppure irradiance_pr.')
        aliases = {'timestamp': ['timestamp'], 'load_kWh': ['load_kWh'], 'priority_load_kWh': ['priority_load_kWh', 'UPS_load_kWh', 'critical_load_kWh'], 'grid_price_eur_per_kWh': ['grid_price_eur_per_kWh', 'Grid_eur_per_kWh'], 'revenue_price_eur_per_kWh': ['revenue_price_eur_per_kWh', 'Revenue_euro_per_kWh'], 'export_price_eur_per_kWh': ['Export_price_eur_per_kWh']}
        pv_field = 'pv_capacity_factor' if pv_mode == 'capacity_factor' else 'irradiance_W_m2'
        aliases[pv_field] = ['PV_capacity_factor', 'pv_capacity_factor'] if pv_mode == 'capacity_factor' else ['irradiance_W_m2']
        if self.require_value(settings, 'blackout_mode') == 'manual':
            aliases['grid_available'] = ['grid_available', 'Grid_availability']
        columns = {}
        for field, names in aliases.items():
            found = [headers[name] for name in names if name in headers]
            if len(found) != 1:
                raise ValueError(f'{ws.title}, riga 6: colonna {field!r} mancante o presente con più alias.')
            columns[field] = found[0]
        dt = self.require_number(settings, 'time_step_h')
        pr = self.require_number(settings, 'pv_pr') if pv_mode == 'irradiance_pr' else 1.0
        missing_priority_rows = [row for row in range(7, ws.max_row + 1) if ws.cell(row, columns['timestamp']).value is not None and (ws.cell(row, columns['priority_load_kWh']).value is None or (isinstance(ws.cell(row, columns['priority_load_kWh']).value, str) and (not ws.cell(row, columns['priority_load_kWh']).value.strip())))]
        if missing_priority_rows:
            column = openpyxl.utils.get_column_letter(columns['priority_load_kWh'])
            examples = ', '.join((f'{column}{row}' for row in missing_priority_rows[:5]))
            raise ValueError(f'{ws.title}: profilo dei carichi critici da definire; {len(missing_priority_rows)} celle priority_load_kWh vuote ({examples}). Compilare ogni intervallo con un valore fra 0 e load_kWh. Lo zero esplicito e valido; una cella vuota non equivale a zero e il carico totale non viene assunto come critico. Nessuna simulazione avviata.')
        records = []
        for row in range(7, ws.max_row + 1):
            if all((ws.cell(row, col).value is None for col in columns.values())):
                if any((ws.cell(r, columns['timestamp']).value is not None for r in range(row + 1, ws.max_row + 1))):
                    raise ValueError(f'{ws.title}!A{row}: riga vuota interna al profilo.')
                break
            data = {key: ws.cell(row, col).value for key, col in columns.items()}
            data['_locations'] = {key: f'{ws.title}!{openpyxl.utils.get_column_letter(col)}{row}' for key, col in columns.items()}
            critical_input = data['priority_load_kWh']
            if isinstance(critical_input, str) and critical_input.lstrip().startswith('='):
                formula = re.sub('\\s+', '', critical_input)
                local_match = re.fullmatch('=\\$?([A-Za-z]+)\\$?(\\d+)\\*\\$?([A-Za-z]+)\\$?(\\d+)', formula)
                legacy_match = re.fullmatch("=\\$?([A-Za-z]+)\\$?(\\d+)\\*(?:'((?:[^']|'')+)'|([A-Za-z0-9_]+))!\\$?([A-Za-z]+)\\$?(\\d+)/100", formula)
                location = settings.get('_locations', {}).get('critical_load_share_pct')
                load_column = openpyxl.utils.get_column_letter(columns['load_kWh'])
                if local_match:
                    load_cell_matches = local_match.group(1).upper() == load_column and int(local_match.group(2)) == row
                    share_cell_matches = (local_match.group(3) + local_match.group(4)).upper() == 'E4'
                    if not load_cell_matches or not share_cell_matches:
                        raise ValueError(f"{data['_locations']['priority_load_kWh']}: la formula deve collegare il carico della stessa riga e la quota locale $E$4.")
                elif legacy_match and location and ('!' in location):
                    source_sheet, source_cell = location.rsplit('!', 1)
                    formula_sheet = (legacy_match.group(3) or legacy_match.group(4)).replace("''", "'")
                    load_cell_matches = legacy_match.group(1).upper() == load_column and int(legacy_match.group(2)) == row
                    share_cell_matches = formula_sheet == source_sheet and (legacy_match.group(5) + legacy_match.group(6)).upper() == source_cell.replace('$', '').upper()
                    if not load_cell_matches or not share_cell_matches:
                        raise ValueError(f"{data['_locations']['priority_load_kWh']}: la formula deve collegare il carico della stessa riga e {location}.")
                else:
                    raise ValueError(f"{data['_locations']['priority_load_kWh']}: formula critica non supportata; usare ={load_column}{row}*$E$4, il collegamento precedente a critical_load_share_pct / 100, oppure valori numerici espliciti.")
                share = self.require_number(settings, 'critical_load_share_pct')
                if not 0 <= share <= 100:
                    raise ValueError('critical_load_share_pct deve essere compreso fra 0 e 100%.')
                if local_match:
                    live_share = self.read_critical_load_fraction(ws) * 100.0
                    if not math.isclose(share, live_share, rel_tol=1e-12, abs_tol=1e-09):
                        raise ValueError(f"{data['_locations']['priority_load_kWh']}: quota {ws.title}!E4 incoerente con {location or 'critical_load_share_pct'}; collegare il parametro con ='{ws.title}'!E4*100.")
                    share = live_share
                data['priority_load_kWh'] = self.require_number(data, 'load_kWh') * share / 100.0
            ts = self.require_value(data, 'timestamp')
            if not isinstance(ts, datetime):
                raise ValueError(f"{data['_locations']['timestamp']}: specificare una data/ora Excel valida.")
            if records and (not math.isclose((ts - records[-1]['timestamp']).total_seconds() / 3600, dt, abs_tol=1e-09)):
                raise ValueError(f"{data['_locations']['timestamp']}: timestamp non consecutivo rispetto a time_step_h={dt}.")
            for field in columns:
                if field != 'timestamp':
                    data[field] = self.require_number(data, field)
            if data['load_kWh'] < 0 or not 0 <= data['priority_load_kWh'] <= data['load_kWh']:
                raise ValueError(f'{ws.title}, riga {row}: richiede 0 <= priority_load_kWh <= load_kWh.')
            if settings.get('load_reconstruction_mode') == 'grid_import_plus_existing_pv':
                self.require_headers(ws, headers, ['metered_grid_import_kWh', 'existing_pv_generation_kWh'])
                raw = self.as_float(ws.cell(row, headers['metered_grid_import_kWh']).value)
                generation = self.as_float(ws.cell(row, headers['existing_pv_generation_kWh']).value)
                cf = data[pv_field] if pv_mode == 'capacity_factor' else data[pv_field] / 1000 * pr
                expected = self.require_number(settings, 'existing_pv_kWp') * cf * dt
                if raw < 0 or generation < 0 or (not math.isclose(generation, expected, abs_tol=1e-06)) or (not math.isclose(data['load_kWh'], raw + generation, abs_tol=1e-06)):
                    raise ValueError(f'{ws.title}, row {row}: reconstructed load must equal metered import + existing PV generation; check PV size/profile.')
            if data[pv_field] < 0:
                raise ValueError('Profilo FV negativo.')
            if data['revenue_price_eur_per_kWh'] != 0:
                raise ValueError("Revenue_euro_per_kWh deve essere zero: solo l'esportazione genera ricavi.")
            grid = data.get('grid_available')
            if grid is not None and grid not in (0, 1):
                raise ValueError(f"{data['_locations']['grid_available']}: specificare esattamente 0 o 1.")
            for name in ('irradiance_W_m2',) if pv_mode == 'capacity_factor' else ('pv_capacity_factor', 'PV_capacity_factor'):
                if name in headers and ws.cell(row, headers[name]).value not in (None, ''):
                    raise ValueError(f'{ws.title}!{openpyxl.utils.get_column_letter(headers[name])}{row}: compilare solo la sorgente FV selezionata: {pv_mode}.')
            records.append({'timestamp': ts, 'load_kW': data['load_kWh'] / dt, 'priority_load_kW': data['priority_load_kWh'] / dt, 'pv_capacity_factor': data[pv_field] if pv_mode == 'capacity_factor' else data[pv_field] / 1000 * pr, 'grid_available': grid, 'grid_price_eur_per_kWh': data['grid_price_eur_per_kWh'], 'revenue_price_eur_per_kWh': data['revenue_price_eur_per_kWh'], 'export_price_eur_per_kWh': data['export_price_eur_per_kWh']})
        if not records:
            raise ValueError(f'{ws.title}!A7: nessun profilo temporale compilato.')
        self.simulation_days_and_annualization(settings, records)
        return records

    def read_bau_components(self, ws, base_components):
        start = None
        for row in range(1, ws.max_row + 1):
            if ws.cell(row=row, column=1).value == 'BAU Components':
                start = row
                break
        if start is None:
            return (None, None)
        header_row = start + 3
        headers = self.header_map(ws, row=header_row)
        missing_headers = [name for name in ('bau_component', 'fixed_size') if name not in headers]
        if missing_headers:
            raise ValueError(f"Missing BAU columns in {ws.title}: {', '.join(missing_headers)}")
        mapping = {'BAU_PV': 'PV', 'BAU_Battery_energy': 'Battery_energy', 'BAU_Battery_power': 'Battery_power', 'BAU_Diesel_power': 'Diesel_power', 'BAU_Grid_import_limit': 'Grid_import_limit'}
        self.require_headers(ws, headers, ['bau_component', 'fixed_size', 'capex_eur_per_unit', 'variable_cost_eur_per_kWh', 'fixed_om_pct_of_capex_per_year'])
        sizes = {}
        components = {}
        for row in range(header_row + 1, header_row + 1 + len(COMPONENTS)):
            item = {key: ws.cell(row, col).value for key, col in headers.items()}
            item['_locations'] = {key: f'{ws.title}!{openpyxl.utils.get_column_letter(col)}{row}' for key, col in headers.items()}
            if 'salvage_value_pct_of_capex' not in headers:
                item['salvage_value_pct_of_capex'] = 0.0
            bau_name = str(self.require_value(item, 'bau_component')).strip()
            name = mapping.get(bau_name)
            if name is None or name in sizes:
                raise ValueError(f'{ws.title}, riga {row}: componente BAU sconosciuto o duplicato {bau_name!r}.')
            size = self.require_number(item, 'fixed_size')
            if size < 0:
                raise ValueError(f'{ws.title}, riga {row}: taglia BAU negativa.')
            for key in ('capex_eur_per_unit', 'variable_cost_eur_per_kWh', 'fixed_om_pct_of_capex_per_year'):
                item[key] = self.require_number(item, key)
                if item[key] < 0:
                    raise ValueError(f'{ws.title}, riga {row}: costo BAU negativo ({key}).')
            if size * item['capex_eur_per_unit'] > 0:
                self.require_headers(ws, headers, ['replacement_year', 'replacement_cost_pct_of_capex'])
                self.require_number(item, 'salvage_value_pct_of_capex')
                self.validate_replacement(item)
            item.update(component=name, active=size > 0, sizing_mode='fixed', fixed_size=size)
            sizes[name] = size
            components[name] = item
        return (sizes, components)

    def merge_settings(self, *dicts):
        merged = {'_locations': {}}
        for data in dicts:
            for key, value in data.items():
                if key == '_locations':
                    merged[key].update(value)
                    continue
                if key in merged:
                    raise ValueError(f"Parametro {key!r} presente in più fogli: rimuovere l'ambiguità.")
                merged[key] = value
        return merged

    def values_for_component(self, component):
        sizes = self.unbudgeted_values_for_component(component)
        enabled = self.parse_bool(self.require_value(component, 'budget_enabled'))
        if not enabled:
            return sizes
        budget = self.require_number(component, 'max_capex_eur')
        unit_cost = self.require_number(component, 'capex_eur_per_unit')
        if not math.isfinite(budget) or budget < 0 or (not math.isfinite(unit_cost)) or (unit_cost < 0):
            raise ValueError('Budget e CAPEX unitario devono essere finiti e non negativi.')
        allowed = [size for size in sizes if size * unit_cost <= budget]
        if not allowed:
            raise ValueError(f"{component.get('component', 'Componente')}: nessuna taglia ammessa dal budget iniziale di {budget:g} EUR. Verificare taglia fissa o range e CAPEX unitario.")
        return allowed

    def unbudgeted_values_for_component(self, component):
        if not self.parse_bool(self.require_value(component, 'active')):
            return [0.0]
        mode = str(self.require_value(component, 'sizing_mode')).strip().lower()
        if mode == 'fixed':
            size = self.require_number(component, 'fixed_size')
            if size < 0:
                raise ValueError('fixed_size deve essere non negativo.')
            return [size]
        if mode != 'optimize':
            raise ValueError(f'sizing_mode non supportato: {mode!r}.')
        mn = self.require_number(component, 'min_size')
        mx = self.require_number(component, 'max_size')
        step = self.require_number(component, 'step_size')
        if not 0 <= mn <= mx or step <= 0:
            raise ValueError('Richiesti 0 <= min_size <= max_size e step_size > 0.')
        intervals = (mx - mn) / step
        if not math.isclose(intervals, round(intervals), rel_tol=0, abs_tol=1e-08):
            raise ValueError('max_size non raggiungibile con step_size: non viene aggiunta una taglia fuori passo.')
        start_decimal, step_decimal = (Decimal(str(mn)), Decimal(str(step)))
        values = [float(start_decimal + i * step_decimal) for i in range(round(intervals) + 1)]
        if len(set(values)) != len(values):
            raise ValueError('step_size troppo piccolo rispetto alle taglie: precisione numerica insufficiente.')
        return values

    def simulation_days_and_annualization(self, settings, records):
        dt = self.require_number(settings, 'time_step_h')
        days = self.require_number(settings, 'simulation_days')
        if dt <= 0 or days <= 0:
            raise ValueError('00_Run: time_step_h e simulation_days devono essere positivi.')
        covered_days = len(records) * dt / 24
        if not math.isclose(days, covered_days, rel_tol=0, abs_tol=1e-08):
            raise ValueError(f"00_Run (simulation_days): dichiarati {days} giorni, ma {len(records)} record × {dt} h corrispondono a {covered_days} giorni. Correggere l'input; nessuna durata viene inferita.")
        return {'simulation_days': days, 'annualization_factor': 365 / days}

    def generate_grid_availability(self, records, settings):
        mode = self.require_value(settings, 'blackout_mode')
        if mode == 'manual':
            return [self.require_number(rec, 'grid_available') for rec in records]
        if mode != 'random':
            raise ValueError(f'blackout_mode non supportato: {mode!r}.')
        period = self.require_value(settings, 'blackout_period')
        hours = self.require_number(settings, 'blackout_hours_per_period')
        dt = self.require_number(settings, 'time_step_h')
        steps = hours / dt
        if hours < 0 or not math.isclose(steps, round(steps), abs_tol=1e-09):
            raise ValueError('blackout_hours_per_period deve essere >=0 e multiplo di time_step_h.')
        rng = random.Random(self.require_integer(settings, 'blackout_seed', 0))
        groups = {}
        for idx, rec in enumerate(records):
            ts = rec['timestamp']
            if period == 'weekly':
                key = (ts.isocalendar().year, ts.isocalendar().week)
            elif period == 'monthly':
                key = (ts.year, ts.month)
            elif period == 'daily':
                key = (ts.year, ts.month, ts.day)
            else:
                raise ValueError(f'blackout_period non supportato: {period!r}.')
            groups.setdefault(key, []).append(idx)
        availability = [1] * len(records)
        for indexes in groups.values():
            if round(steps) > len(indexes):
                raise ValueError('Ore blackout richieste superiori ai passi disponibili nel periodo; nessun ridimensionamento automatico.')
            count = round(steps)
            if not count:
                continue
            events = rng.randint(1, min(count, len(indexes) - count + 1))
            cuts = [0] + sorted(rng.sample(range(1, count), events - 1)) + [count]
            durations = [b - a for a, b in zip(cuts, cuts[1:])]
            spare = len(indexes) - count - (events - 1)
            bars = [-1] + sorted(rng.sample(range(spare + events), events)) + [spare + events]
            gaps = [b - a - 1 for a, b in zip(bars, bars[1:])]
            cursor = gaps[0]
            for event, duration in enumerate(durations):
                for idx in indexes[cursor:cursor + duration]:
                    availability[idx] = 0
                cursor += duration + gaps[event + 1] + (1 if event < events - 1 else 0)
        return availability

    def parse_dispatch_order(self, value):
        if value is None or not str(value).strip():
            raise ValueError('Ordine di dispatch mancante: specificarlo nelle impostazioni operative.')
        aliases = {'batt': 'battery', 'battery_to_load': 'battery', 'diesel_to_load': 'diesel', 'grid_to_load': 'grid'}
        output = []
        for raw in str(value).replace(';', ',').replace('>', ',').split(','):
            item = aliases.get(raw.strip().lower(), raw.strip().lower())
            if item not in {'grid', 'battery', 'diesel'} or item in output:
                raise ValueError(f'Fonte di dispatch sconosciuta, vuota o duplicata: {raw!r}.')
            output.append(item)
        return output

    def read_scenario_rows(self, ws, settings):
        """Read one base case; resolve its direct links from validated source settings."""
        expected_headers = ('enabled', 'scenario_name', 'blackout_hours_per_week', 'budget_mode', 'pv_budget_eur', 'bess_budget_eur', 'total_budget_eur', 'load_shed_penalty_eur_per_kWh', 'blackout_reserve_kWh')
        for col, expected in enumerate(expected_headers, 1):
            actual = ws.cell(6, col).value
            if actual is None or self.canonical_field_name(actual) != expected:
                address = f'{ws.title}!{openpyxl.utils.get_column_letter(col)}6'
                raise ValueError(f'{address}: intestazione attesa {expected!r}, trovata {actual!r}.')

        def blank(value):
            return value is None or (isinstance(value, str) and (not value.strip()))
        populated = [(row_number, list(row)) for row_number, row in enumerate(ws.iter_rows(min_row=7, max_col=9, values_only=True), 7) if any((not blank(value) for value in row))]
        if len(populated) != 1:
            raise ValueError(f'{ws.title}: e richiesto esattamente un caso base; trovate {len(populated)} righe. Eliminare eventuali altri casi, anche disabilitati.')
        row_number, values = populated[0]
        linked_fields = {2: 'scenario_name', 3: 'blackout_hours_per_period', 4: 'budget_mode', 5: 'pv_budget_eur', 6: 'bess_max_capex_eur', 7: 'total_budget_eur', 8: 'load_shed_penalty_eur_per_kWh', 9: 'rule_blackout_reserve_kWh'}
        reference_pattern = re.compile("^=\\s*(?:'((?:[^']|'')+)'|([A-Za-z_][A-Za-z0-9_ ]*))!\\s*(\\$?[A-Za-z]+\\$?[0-9]+)\\s*$")
        for col, value in enumerate(values, 1):
            if not (isinstance(value, str) and value.lstrip().startswith('=')):
                continue
            address = f'{ws.title}!{openpyxl.utils.get_column_letter(col)}{row_number}'
            key = linked_fields.get(col)
            match = reference_pattern.fullmatch(value.strip())
            location = settings.get('_locations', {}).get(key) if key else None
            if match is None or location is None or '!' not in location:
                raise ValueError(f'{address}: ammesso solo il riferimento diretto al parametro principale della colonna.')
            reference_sheet = (match.group(1) or match.group(2)).replace("''", "'")
            reference_cell = match.group(3).replace('$', '').upper()
            source_sheet, source_cell = location.rsplit('!', 1)
            if reference_sheet != source_sheet or reference_cell != source_cell.replace('$', '').upper():
                raise ValueError(f'{address}: il collegamento deve riferirsi a {location} ({key}).')
            values[col - 1] = self.require_value(settings, key)
        enabled, label, hours, mode, pv_budget, bess_budget, total_budget, shed_price, reserve = values
        try:
            enabled = self.parse_bool(enabled)
        except ValueError as exc:
            raise ValueError(f'{ws.title}!A{row_number}: {exc}') from exc
        if not enabled:
            raise ValueError(f'{ws.title}!A{row_number}: il caso base deve essere abilitato.')
        if blank(label) or not isinstance(label, str):
            raise ValueError(f'{ws.title}!B{row_number}: nome del caso base mancante o non valido.')
        label = label.strip()
        mode = str(mode).strip().lower() if not blank(mode) else ''
        if mode not in {'separate', 'shared'}:
            raise ValueError(f'{ws.title}!D{row_number}: budget_mode deve essere separate oppure shared.')
        numeric = {}
        numeric_inputs = {3: hours, 5: pv_budget, 6: bess_budget, 7: total_budget, 8: shed_price, 9: reserve}
        for col, value in numeric_inputs.items():
            if blank(value) and col in (8, 9):
                value = self.require_value(settings, linked_fields[col])
            try:
                number = self.as_float(value)
            except (TypeError, ValueError) as exc:
                raise ValueError(f'{ws.title}!{openpyxl.utils.get_column_letter(col)}{row_number}: numero finito obbligatorio.') from exc
            if number < 0:
                raise ValueError(f'{ws.title}!{openpyxl.utils.get_column_letter(col)}{row_number}: il valore deve essere non negativo.')
            numeric[col] = number
        dt = self.require_number(settings, 'time_step_h')
        if not math.isclose(numeric[3] / dt, round(numeric[3] / dt), abs_tol=1e-08):
            raise ValueError(f'{ws.title}!C{row_number}: le ore di blackout devono essere un multiplo di time_step_h.')
        return [(enabled, label, numeric[3], mode, numeric[5], numeric[6], numeric[7], numeric[8], numeric[9])]


SITE_KEYS = {'pv': 'PV', 'battery': 'Battery_energy', 'power': 'Battery_power',
             'diesel': 'Diesel_power', 'grid': 'Grid_import_limit'}
FORMAT = 'Microgrid GA Master'


def detect_reference_master(workbook):
    """Recognize the separate numbered-sheet Master, never an Engreen export."""
    sheets=set(workbook.sheetnames)
    return {'00_Run','01_Project_Data_Input','02_Components'}.issubset(sheets)


def _unsupported(message):
    raise ValueError('Microgrid GA Master import: '+message+' No assumption has been substituted.')


def _same(a,b):
    return math.isclose(a,b,rel_tol=0,abs_tol=1e-8)


def _regular_axis(values,label):
    if not values:
        _unsupported(label+': no allowed capacity remains after the original size, power and component-budget checks.')
    step=values[1]-values[0] if len(values)>1 else 1.
    if any(not _same(b-a,step) for a,b in zip(values,values[1:])):
        _unsupported(label+': the allowed sizes are not a regular discrete grid supported by the site.')
    return dict(min=values[0],max=values[-1],step=step,count=len(values))


def _unit_lifecycle(reader,settings,component,name,kind):
    suffix,factor={'om':('_fixed_om_eur_per_unit_year','fixed_om_pct_of_capex_per_year'),
                   'replacement':('_replacement_eur_per_unit','replacement_cost_pct_of_capex'),
                   'residual':('_salvage_eur_per_unit','salvage_value_pct_of_capex')}[kind]
    # These are the reference engine's explicit inactive branches: no
    # replacement schedule means no future purchase; zero initial component
    # CAPEX excludes that component from its residual-value loop.
    if kind=='replacement' and (component.get('replacement_year') is None or str(component.get('replacement_year')).strip().upper()=='NONE'):
        return 0.
    if kind=='residual' and component['capex_eur_per_unit']==0:
        return 0.
    key=name.lower()+suffix
    if key in settings:
        result=reader.require_number(settings,key)
    else:
        value=component.get(factor)
        result=reader.as_float(component['capex_eur_per_unit'])*reader.as_float(value)/100
    if result<0:_unsupported(key+' must be non-negative.')
    return result


def _replacement_year(reader,component):
    value=component.get('replacement_year')
    if value is None or str(value).strip().upper()=='NONE':return 0
    year=reader.as_float(value)
    if year<1 or year!=int(year):_unsupported('Replacement years must be whole years, or NONE.')
    return int(year)


def parse_reference_master(workbook,name='Microgrid_GA_Master.xlsx'):
    """Translate validated live inputs; realize the reference calendar once.

    The returned project is editable and uses the ordinary site engine. Known
    representation gaps fail with a specific message, rather than inventing
    prices, changing the objective or replacing supplied solar production.
    """
    if not detect_reference_master(workbook):
        _unsupported('The numbered Master sheets are missing.')
    w=_MemoryWorkbook(workbook)
    reader=_MasterReader();reader.resolve_sheet_layout(w)
    for sheet in [*reader.sheets.values(),'08_Scenarios']:
        if sheet not in w.sheetnames:_unsupported('Required sheet '+sheet+' is missing.')
    settings=reader.merge_settings(*(reader.read_key_value_sheet(w[reader.sheets[key]]) for key in ('run','ga','rules')))
    reader.validate_settings(settings)
    _,scenario,hours,budget_mode,pv_budget,bess_budget,total_budget,shed,reserve=reader.read_scenario_rows(w['08_Scenarios'],settings)[0]
    settings.update(scenario_name=scenario,blackout_hours_per_period=hours,budget_mode=budget_mode,
                    pv_budget_eur=pv_budget,bess_max_capex_eur=bess_budget,total_budget_eur=total_budget,
                    load_shed_penalty_eur_per_kWh=shed,rule_blackout_reserve_kWh=reserve)
    reader.validate_settings(settings)
    economics=reader.read_economic_profile(w[reader.sheets['economics']],settings)
    components=reader.read_components(w[reader.sheets['components']],settings)
    records=reader.read_timeseries(w[reader.sheets['input']],settings)
    availability=reader.generate_grid_availability(records,settings)
    bau_sizes,bau_components=reader.read_bau_components(w[reader.sheets['components']],components)
    if not settings['run_bau'] or bau_sizes is None:
        _unsupported('The reference BAU must be enabled and its component table completed.')
    existing=reader.as_float(settings.get('existing_pv_kWp',0))
    if existing<0 or not _same(existing,bau_sizes['PV']):
        _unsupported('existing_pv_kWp must match the BAU PV capacity.')
    if bau_sizes['Battery_energy'] or bau_sizes['Battery_power']:
        _unsupported('This Master adapter currently requires a BAU without storage; its distinct BAU and project battery-inventory rules cannot be imported as retained storage.')
    dt=reader.require_number(settings,'time_step_h')
    if dt not in [.25,.5,1]:
        _unsupported('The source profile interval must be 15, 30 or 60 minutes. A shorter diesel startup delay is supported inside those intervals.')
    if not _same(settings['battery_charge_eff'],settings['battery_discharge_eff']):
        _unsupported('The source has unequal charge and discharge efficiencies; the site uses one symmetric round-trip efficiency.')
    if not _same(settings['rule_min_soc_grid_available_pct'],settings['rule_min_soc_blackout_pct']):
        _unsupported('The source has different minimum SOC percentages with and without the grid; choose equal floors in a separate source copy before importing.')
    if not settings['reserve_minimum_capacity_enforced']:
        _unsupported('The source disables installed reserve-capacity enforcement; that exception is not supported by this adapter.')
    if not settings['include_load_shed_penalty_in_npv'] and shed:
        _unsupported('The source separates its nonzero unserved-energy search penalty from financial cash flows. The site cannot represent that separate penalty with one field.')
    for old in ['Diesel_power','Grid_import_limit']:
        c=components[old]
        if str(c['sizing_mode']).lower()!='fixed' or not _same(reader.require_number(c,'fixed_size'),bau_sizes[old]):
            _unsupported('This adapter requires the existing diesel and grid capacities to be retained unchanged; '+old+' differs from BAU or is optimized.')
        if c['capex_eur_per_unit']:
            _unsupported('Existing '+old+' has a new-purchase unit CAPEX in the source; retained-asset costs need an explicit project-cost model.')
    # The reference applies its new-equipment lifecycle only to the project.
    # Do not silently add an existing-asset lifecycle to that project on import.
    for old,c in bau_components.items():
        if c['capex_eur_per_unit']:
            _unsupported('BAU component '+old+' has purchase/lifecycle costs that are not zero; this retained-asset adapter requires explicit zero existing-asset costs in both cases.')
    for old in ['Diesel_power','Grid_import_limit']:
        if any(_unit_lifecycle(reader,settings,components[old],old,kind) for kind in ['om','replacement','residual']):
            _unsupported('Existing '+old+' has a project-only lifecycle cost which cannot be shared with the BAU automatically.')
    values={key:reader.values_for_component(c) for key,c in components.items()}
    rate=reader.require_number(settings,'battery_fixed_c_rate')
    # Preserve the intersection, not merely the broad BESS range: every energy
    # size must produce a PCS capacity explicitly allowed by the source grid.
    powers=values['Battery_power']
    values['Battery_energy']=[e for e in values['Battery_energy'] if any(_same(e*rate,p) for p in powers)]
    axes={key:_regular_axis(vals,key) for key,vals in values.items() if key!='Battery_power'}
    values['Battery_power']=[e*rate for e in values['Battery_energy']]
    axes['Battery_power']=_regular_axis(values['Battery_power'],'Battery_power')
    p=json.loads(Path(__file__).with_name('defaults.json').read_text(encoding='utf-8'))
    s=p['settings'];notes=[];provenance=[]
    def note(code,message,cells=()):
        notes.append(dict(code=code,severity='info',message=message,cells=list(cells)))
    def record(key,target=None,mapped=None,description=''):
        location=settings.get('_locations',{}).get(key)
        raw=settings.get(key)
        if location:
            sheet,cell=location.rsplit('!',1)
            raw=w[sheet][cell].value
        provenance.append(dict(cell=location or '08_Scenarios',field=key,value=raw,
                               target=target,mapped_value=mapped,status='mapped' if target else 'preserved',note=description))
    optimizing=settings['run_genetic_algorithm'] and any(c['active'] and str(c['sizing_mode']).lower()=='optimize' for c in components.values())
    objectives={'maximize_npv':'Max NPV','maximize_irr':'Max IRR','maximize_npv_irr':'Multi-objective'}
    source_objective=settings['objective_mode'];objective=objectives[source_objective]
    initial_mode='Minimum plus reserve' if settings['initial_battery_soc_mode']=='minimum_plus_reserve' else 'Fixed percentage'
    fixed_energy=reader.require_number(components['Battery_energy'],'fixed_size')
    minimum=settings['rule_min_soc_blackout_pct']
    initial_pct=(min(100,minimum+100*reserve/fixed_energy) if fixed_energy else minimum) if initial_mode=='Minimum plus reserve' else reader.require_number(settings,'initial_battery_soc_pct')
    # A true 365-day year needs no annualization prompt. A 366-day reference
    # period still uses its declared 365/days scale, as does a shorter sample.
    first_time=records[0]['timestamp']
    try:anniversary=first_time.replace(year=first_time.year+1)
    except ValueError:anniversary=None
    period_mode='Full year' if settings['simulation_days']==365 and records[-1]['timestamp']+timedelta(hours=dt)==anniversary else 'Annualize sample'
    s.update(name=scenario,study='Optimize' if optimizing else 'Simulate',objective=objective,
             system='Grid connected',use_bau=True,retain_bau_sizes=True,life=settings['project_lifetime_years'],
             step=dt,period_mode=period_mode,inputs_reviewed=reader.parse_bool(reader.require_value(settings,'campus_inputs_confirmed')),
             base_currency='EUR',display_currency='EUR',fx_rate=1,fx_date='',fx_source='Same currency',
             revenue_mode='Export only',prices='Profile',buy_price=0,sell_price=0,
             distribution_loss=0,load_margin=0,grid_mode='Profile',
             outage_period=settings.get('blackout_period','weekly'),outage_seed=settings.get('blackout_seed',0),
             pv_mode='AC factor',pv_pr=settings['pv_pr'],power_mode='C-rate',c_rate=rate,
             dod=1-minimum/100,rte=settings['battery_charge_eff']*settings['battery_discharge_eff'],
             initial_soc=initial_pct,initial_soc_mode=initial_mode,annual_state_mode='Repeat initial state',
             reserve=reserve,reserve_design_enforced=True,reserve_extra_power_kW=settings['reserve_extra_power_kW'],
             dispatch_order=settings['rule_dispatch_order_grid_available'],use_battery_grid=settings['rule_use_battery_when_grid_available'],
             diesel_mode='Backup' if settings['rule_diesel_mode']=='backup_only' else 'Dispatchable',
             diesel_start_trigger='When needed',startup_hours=settings['diesel_start_delay_min']/60,
             startup_load_scope='Priority load only',battery_running_scope='All load' if settings['rule_battery_discharge_after_diesel_start'] else 'Disabled',
             outage_dispatch_order='Diesel, then Battery',diesel_charge_battery=settings['rule_diesel_charge_battery_to_reserve'],
             diesel_charge_target='Blackout reserve',priority_mode='Profile',
             unserved_cost=shed if settings['include_load_shed_penalty_in_npv'] else 0,
             export_limit=settings['grid_export_limit_kW'],grid_emissions=settings['grid_emission_factor_kgCO2_per_kWh'],
             diesel_emissions=settings['diesel_emission_factor_kgCO2_per_kWh']*settings['diesel_kWh_per_liter'],
             investment_mode='Preliminary component costs',capex_pv=components['PV']['capex_eur_per_unit'],
             capex_battery=components['Battery_energy']['capex_eur_per_unit'],capex_power=components['Battery_power']['capex_eur_per_unit'],
             capex_diesel=0,capex_grid=0,capex_other=0,grant_other=0,community_contribution=0,
             om_mode='Component percentages',bau_cost_mode='Independent amounts',
             existing_pv_blackout_bau=reader.parse_bool(reader.require_value(settings,'existing_pv_blackout_bau')) if existing else False,
             existing_pv_blackout_project=reader.parse_bool(reader.require_value(settings,'existing_pv_blackout_project')) if existing else True,
             search_method='Complete search' if source_objective=='maximize_npv_irr' and settings['pareto_exploration_mode']=='complete_grid' else 'Genetic algorithm',
             budget_policy='Best objective',population=settings['ga_population_size'],generations=settings['ga_generations'],
             elite=settings['ga_elite_count'],mutation=settings['ga_mutation_rate'],tournament=settings['ga_tournament_size'],
             seed=settings['ga_seed'],ga_stall_generations=0)
    if objective=='Multi-objective':s['pareto_objectives']=['Max NPV','Max IRR']
    total_load=sum(r['load_kW']*dt for r in records)
    if total_load<=0:_unsupported('The supplied load profile has zero total demand.')
    service_limits=[]
    for key in ['min_served_load_pct','max_unserved_energy_kWh']:
        value=reader.optional_float(settings[key])
        if value is not None:service_limits.append(100-value if key=='min_served_load_pct' else value/total_load*100)
    s['limit_unserved']=bool(service_limits);s['max_unserved_pct']=min(service_limits) if service_limits else 0
    critical_limit=reader.optional_float(settings['max_priority_unserved_pct'])
    s['limit_priority_unserved']=critical_limit is not None;s['priority_unserved_pct']=critical_limit or 0
    if s['max_unserved_pct']>100:s['max_unserved_pct']=100
    if settings['diesel_emission_factor_kgCO2_per_kWh'] and any(not _same(e['diesel_kWh_per_liter'],settings['diesel_kWh_per_liter']) for e in economics):
        _unsupported('Annual diesel yields vary while emissions are specified per kWh; the site requires one per-litre emission factor.')
    p['configuration']={'version':1,
        'components':{'pv':bool(components['PV']['active'] or existing),'battery':bool(components['Battery_energy']['active']),'diesel':True},
        'bau_components':{'pv':bool(bau_sizes['PV']),'battery':False,'diesel':True},
        'demand_categories':False,'capacity_revenue':False,'grid_export':bool(s['export_limit']),
        'distribution':False,'extra_costs':False,'emissions':True}
    for key,old in SITE_KEYS.items():
        c=components[old];axis=axes[old]
        fixed=reader.require_number(c,'fixed_size') if c['active'] else 0
        if key=='pv':fixed+=existing
        if key=='power':fixed=fixed_energy*rate
        p['components'][key].update(fixed=fixed,min=axis['min'],max=axis['max'],
            optimize=bool(optimizing and c['active'] and str(c['sizing_mode']).lower()=='optimize' and key!='power'),
            om=0,grant=0,replacement_year=0,replacement_pct=0,residual=0)
        p['bau_components'][key].update(fixed=bau_sizes[old],min=0,max=bau_sizes[old],optimize=False,
            om=0,grant=0,replacement_year=0,replacement_pct=0,residual=0)
        s[key+'_size_step']=axis['step']
        for prefix in ['om','replacement','residual']:s['bau_'+prefix+'_'+key]=0
    if not optimizing:
        # Fixed source PV is additional capacity; site fixed PV is final capacity.
        for c in p['components'].values():c['optimize']=False
    # Express project lifecycle in ordinary site percentages. PCS can have a
    # separate future replacement even when its initial cost is included in BESS.
    lifecycle={old:{kind:_unit_lifecycle(reader,settings,c,old,kind) for kind in ['om','replacement','residual']}
               for old,c in components.items()}
    years={old:_replacement_year(reader,c) for old,c in components.items()}
    for key,old in [('pv','PV'),('battery','Battery_energy'),('power','Battery_power')]:
        entry=p['components'][key];basis=components[old]['capex_eur_per_unit'];amounts=dict(lifecycle[old])
        if key=='battery':
            power_basis=components['Battery_power']['capex_eur_per_unit']
            if power_basis==0 and any(lifecycle['Battery_power'].values()):
                if lifecycle['Battery_power']['replacement'] and years['Battery_power']!=years['Battery_energy']:
                    _unsupported('BESS and zero-initial-cost PCS have different replacement years; one aggregate replacement schedule would change their timing.')
                for kind in amounts:amounts[kind]+=rate*lifecycle['Battery_power'][kind]
                note('pcs_lifecycle_aggregation','PCS initial CAPEX is included in BESS. Its future lifecycle amounts are combined with BESS at the imported C-rate; the source unit amounts remain recorded.',
                     [components['Battery_energy']['_locations']['capex_eur_per_unit'],components['Battery_power']['_locations']['capex_eur_per_unit']])
        if key=='power' and basis==0:continue
        if basis==0 and any(amounts.values()):
            _unsupported(old+' has lifecycle costs with zero initial CAPEX; the site percentage basis cannot represent them independently.')
        entry.update(om=100*amounts['om']/basis if basis else 0,
                     replacement_year=years[old],replacement_pct=100*amounts['replacement']/basis if basis else 0,
                     residual=100*amounts['residual']/basis if basis else 0)
        if entry['residual']>100:_unsupported(old+' residual value exceeds the site maximum of 100% of initial component CAPEX.')
    for prefix,keys in [('pv',['pv']),('bess',['battery','power'])]:
        pct=reader.as_float(settings.get(prefix+'_grant_pct',0));ceiling=reader.as_float(settings.get(prefix+'_grant_eligible_capex_eur',0))
        if not 0<=pct<=100 or ceiling<0:_unsupported(prefix+' grant has an invalid percentage or eligible-CAPEX ceiling.')
        maximum=sum(p['components'][key]['max']*s['capex_'+key] for key in keys)
        if pct and ceiling and ceiling<maximum-1e-8:
            _unsupported(prefix+' has a binding grant ceiling across candidate sizes; the site currently applies an uncapped percentage.')
        for key in keys:p['components'][key]['grant']=pct if ceiling else 0
    p['bau_initial_capex']=0
    base_year=p['years'][0]
    p['years']=[{**base_year,'year':e['year'],'profile':'Reference','discount':e['discount_rate_pct'],
        'grid_factor':e['grid_price_multiplier'],'export_factor':e['revenue_multiplier'],
        'diesel_price':e['diesel_price_eur_per_liter'],'diesel_yield':e['diesel_kWh_per_liter'],
        'om_factor':e['fixed_om_multiplier'],'replacement_factor':e['capex_replacement_multiplier'],
        'unserved_factor':e['variable_opex_multiplier']} for e in economics]
    p['profiles']=[dict(profile='Reference',timestamp=r['timestamp'].isoformat(sep=' '),
        load_kW=r['load_kW'],priority_load_kW=r['priority_load_kW'],pv_capacity_factor=r['pv_capacity_factor'],
        grid_available=int(ok),grid_price=r['grid_price_eur_per_kWh'],export_price=r['export_price_eur_per_kWh'])
        for r,ok in zip(records,availability)]
    p['scenarios']=[dict(enabled=True,name=scenario,budget_mode=budget_mode.title(),pv_budget=pv_budget,
                         bess_budget=bess_budget,total_budget=total_budget,outage_hours=hours)]
    count=sum(1 for pv in values['PV'] for battery in values['Battery_energy']
        if (pv*components['PV']['capex_eur_per_unit']<=pv_budget+1e-8 and battery*(components['Battery_energy']['capex_eur_per_unit']+rate*components['Battery_power']['capex_eur_per_unit'])<=bess_budget+1e-8)
        if budget_mode=='separate') if budget_mode=='separate' else sum(1 for pv in values['PV'] for battery in values['Battery_energy']
        if pv*components['PV']['capex_eur_per_unit']+battery*(components['Battery_energy']['capex_eur_per_unit']+rate*components['Battery_power']['capex_eur_per_unit'])<=total_budget+1e-8)
    if not count:_unsupported('No original discrete design satisfies the case budget.')
    s['ga_max_evaluations']=max(4,len(values['PV'])*len(values['Battery_energy']))
    note('same_blackout_calendar','The original blackout realization is stored as an explicit 0/1 profile and reused by BAU, project, all candidates and economic years. The source random seed and quota are retained; changing to Random on the site creates a different calendar.',[settings['_locations'].get('blackout_seed',reader.sheets['input'])])
    note('initial_state_and_years','Battery initial energy is '+('technical minimum plus the selected stored reserve, recalculated for each size' if initial_mode=='Minimum plus reserve' else 'the source fixed SOC percentage')+'. Each economic year repeats the original operating period from that same initial state. BAU has no project reserve.',[settings['_locations']['initial_battery_soc_mode']])
    note('source_objective','The source objective '+source_objective+' maps to '+objective+'. IRR uses incremental project-minus-BAU cash flows'+(' including the supplied value of unserved energy.' if settings['include_load_shed_penalty_in_npv'] else '.'))
    note('discrete_size_intersection',f'The imported BESS grid is {axes["Battery_energy"]["min"]:g} to {axes["Battery_energy"]["max"]:g} kWh in steps of {axes["Battery_energy"]["step"]:g}: the intersection of the original energy and PCS grids at C-rate {rate:g}. {count:,} original designs satisfy the current budgets. Review these limits together if the C-rate is changed.',['02_Components!E8:G9'])
    if source_objective!='maximize_npv_irr' and settings['pareto_exploration_mode']=='complete_grid':
        note('scalar_search_mode','The source complete_grid selector applies only to its combined NPV/IRR mode. The scalar objective therefore imports as Genetic algorithm, with the supplied population, generations, mutation and seed; no stall cutoff is introduced.')
    note('search_implementation','The site uses its own genetic search. The imported objective, feasible size grid, simulation, cash-flow conventions and search controls are preserved; an approximate genetic run is not guaranteed to visit the same candidates. Complete search can certify the optimum on this grid.')
    note('solar_profile_preserved','The supplied PV capacity factors are imported directly. No PVGIS request is made and no additional performance ratio is applied. Existing and additional PV use the original shared production profile.',['01_Project_Data_Input'])
    if any(c['variable_cost_eur_per_kWh'] for c in components.values()):
        note('fuel_cost_contract','As in the supplied optimizer, diesel fuel cost is annual fuel price divided by electrical kWh per litre. The component-table variable-cost value is retained as source metadata and does not replace that fuel calculation.',['02_Components!J7:J11'])
    # Store every source parameter, plus traceable target settings where direct.
    direct={'objective_mode':'objective','scenario_name':'name','time_step_h':'step','project_lifetime_years':'life',
        'rule_blackout_reserve_kWh':'reserve','diesel_start_delay_min':'startup_hours','reserve_extra_power_kW':'reserve_extra_power_kW',
        'initial_battery_soc_mode':'initial_soc_mode','battery_fixed_c_rate':'c_rate','blackout_seed':'outage_seed',
        'blackout_period':'outage_period','rule_dispatch_order_grid_available':'dispatch_order',
        'rule_use_battery_when_grid_available':'use_battery_grid','rule_diesel_charge_battery_to_reserve':'diesel_charge_battery',
        'ga_population_size':'population','ga_generations':'generations','ga_mutation_rate':'mutation','ga_seed':'seed',
        'pv_capex_eur_per_unit':'capex_pv','battery_energy_capex_eur_per_unit':'capex_battery','battery_power_capex_eur_per_unit':'capex_power'}
    for key in settings:
        if key.startswith('_'):continue
        target=direct.get(key);record(key,'settings.'+target if target else None,s.get(target) if target else None)
    digest=hashlib.sha256(json.dumps([(r['timestamp'],r['grid_available']) for r in p['profiles']],separators=(',',':')).encode()).hexdigest()
    calendar=dict(mode=settings['blackout_mode'],seed=settings.get('blackout_seed'),period=settings.get('blackout_period'),
        hours_per_period=hours,steps=len(availability),blackout_hours=sum(1-v for v in availability)*dt,
        events=sum(not v and (i==0 or availability[i-1]) for i,v in enumerate(availability)),sha256=digest,
        realization='Explicit reference profile; same realization for all economic years')
    parameters={key:value for key,value in settings.items() if not key.startswith('_')}
    p['reference_import']=dict(format=FORMAT,version=1,name=name,parameters=parameters,components=components,
        bau_components=bau_components,source_economics=economics,blackout_calendar=calendar,effective_axes=axes,
        original_design_count=count,provenance=provenance,compatibility=notes,acknowledged=False)
    p['sources']=[dict(kind='Workbook import',name=name,format=FORMAT,
        details='Validated live Master inputs, supplied external solar factors, original realized blackout calendar and explicit reference-model operating conventions.',
        mapped_values=sum(bool(row['target']) for row in provenance),retained_values=sum(not row['target'] for row in provenance),
        values_to_review=0,compatibility_codes=[item['code'] for item in notes],blackout_calendar=calendar)]
    p['accepted_defaults']=[]
    return p
