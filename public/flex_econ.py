"""FlexZA annual cash flows, driven by Engreen's actual accounting perimeter."""
from openpyxl.styles import Alignment, Font, PatternFill
from openpyxl.utils import get_column_letter as col
import lcoe


def add_econ(wb, name, entry, currency):
    """Build the whole horizon of one design, with year 0 in column D."""
    ws = wb.create_sheet(name)
    p, project, bau = entry['inputs'], entry['result'], entry.get('bau') or {}
    boq = project['boq']
    base = bau.get('boq', {})
    flows = project['financial']['years']
    annual = project['annual']
    n = len(flows)
    last = col(n + 4)
    scope = 'vs BAU' if bau else 'di progetto'
    price = currency + '/kWh'
    solar = []
    # Reuse the model's treatment of existing PV, component percentages,
    # monitoring and retained-asset replacement, including zero generation.
    lcoe.calculate(p, project['sizes'], annual, boq, flows, False, base, breakdown=solar)
    capex = sum(boq['assets'][k] for k in lcoe.SOLAR)
    extra = sum(item['cost'] for item in boq.get('capex_lines', []))
    years = p['years']
    if not (len(solar) == len(annual) == len(years) == n):
        raise ValueError('The project and financial calendars must cover the same years.')

    ws.freeze_panes = 'E5'
    ws.sheet_view.showGridLines = False
    ws.sheet_properties.tabColor = '287B9A'
    ws.sheet_properties.pageSetUpPr.fitToPage = True
    ws.page_setup.orientation = 'landscape'
    ws.page_setup.paperSize = ws.PAPERSIZE_A3
    ws.page_setup.fitToWidth = 1
    ws.page_setup.fitToHeight = 0
    ws.print_title_rows = '1:4'
    ws.print_options.horizontalCentered = True
    for i in range(1, n + 5):
        ws.column_dimensions[col(i)].width = {1:45, 2:16, 3:37}.get(i, 16)

    navy = PatternFill('solid', fgColor='173A59')
    blue = PatternFill('solid', fgColor='E4EEF7')
    deep = PatternFill('solid', fgColor='D6E6F2')
    white = Font(name='Calibri', bold=True, color='FFFFFF', size=11)
    text = Font(name='Calibri', color='183A53', size=11)
    bold = Font(name='Calibri', color='183A53', bold=True, size=11)
    note = Font(name='Calibri', color='537084', size=10)
    source = Font(name='Calibri', color='175D83', size=11)
    wrap = Alignment(vertical='center', wrap_text=True)
    mid = Alignment(vertical='center')
    centre = Alignment(horizontal='center', vertical='center')

    def band(i, title, mode='section'):
        end = n+4 if i == 1 else min(12, n+4)
        ws.merge_cells(start_row=i, start_column=1, end_row=i, end_column=end)
        c = ws.cell(i, 1, title)
        c.data_type = 's'
        c.alignment = wrap
        if mode == 'note':
            c.font = note
            ws.row_dimensions[i].height = 33
        else:
            for j in range(1, n+5):
                ws.cell(i, j).fill = navy
            c.font = white if i != 1 else Font(name='Aptos Display', bold=True, size=17, color='FFFFFF')
            ws.row_dimensions[i].height = 23 if i != 1 else 32

    band(1, 'FLUSSI ECONOMICI | ' + name.split('__')[-1])
    band(2, f'Anno 0 per gli investimenti, anni 1–{n} per i flussi operativi in {currency}. '
            f'NPV {scope}. Gli importi blu riportano i dati del modello. Le formule usano le ipotesi annuali dalla riga 52.', 'note')
    for i, title in {
        3:'CAPEX, RICAVI E COSTI OPERATIVI', 28:'INVESTIMENTO E CASH FLOW',
        52:'DATI DEL MODELLO PER LA VERIFICA IN EXCEL', 94:'CALCOLO PBP — PRIMO RIENTRO NEL CICLO DI VITA',
        98:'PERIMETRO LCOE — FOTOVOLTAICO E ACCUMULO', 106:'DEGRADAZIONE FV E FLUSSI ENERGETICI ANNUALI',
        118:'RIFERIMENTO ECONOMICO BAU'}.items():
        band(i, title)
    for i, title in {
        90:'I costi di rete e gasolio derivano dai flussi di ogni anno. Le tariffe sono espresse nella valuta del report.',
        91:'Le righe 10 e 11 distinguono le vendite ai clienti dai ricavi per allacci, immissioni e capacità.',
        92:'Il contributo iniziale riduce il capitale investito. Le percentuali di servizio descrivono i risultati e non riducono ulteriormente i ricavi.',
        97:'Il PBP economico interpola il primo rientro e include il valore economico della mancata fornitura (ENS). I tempi di rientro finanziari possono differire.',
        104:'LCOE Engreen. Gli investimenti riguardano il nuovo FV e la nuova BESS, inclusi i PCS. I costi operativi comprendono anche gli asset mantenuti. L’energia FV utile esclude le eccedenze tagliate.',
        115:'Gli anni con flussi stimati sono identificati alla riga 114. La degradazione del FV è già inclusa nella produzione.',
        116:'Gli indicatori economici utilizzano tutto il periodo di studio.',
        126:('Il costo medio di fornitura BAU comprende anche rete e diesel ed esclude il costo economico dell’ENS.' if bau
             else 'Studio senza riferimento BAU. I flussi economici sono quelli assoluti del progetto.')}.items():
        band(i, title, 'note')

    labels = {
        4:'Anno del progetto', 5:'CAPEX componenti e costi base', 6:'Voci aggiuntive CAPEX', 7:'Total CAPEX',
        9:'Revenue multiplier', 10:'Electricity sales', 11:'Other revenues', 12:'Demand uptake reference',
        13:'Supply service level on yearly basis', 14:'Total Revenues', 15:'Grid purchases', 16:'Diesel fuel',
        17:'Fixed O&M', 18:'ENS penalty in NPV', 19:'Total OPEX (incl. ENS)', 20:'EBITDA proxy (excl. ENS)',
        21:'Economic operating margin (incl. ENS)', 22:'Replacement', 23:'Salvage', 24:'Project CF before initial investment',
        27:'Anno del progetto', 29:'Total CAPEX', 30:'Grant', 31:'Community contribution', 32:'Net Investment',
        34:'Subsidized Cash Flow (project)', 35:'Full CAPEX Cash Flow (project)', 36:'BAU Cash Flow',
        37:'Cash flow ' + scope, 38:'Discount factor', 39:'Discounted cash flow ' + scope,
        40:'CumCashFlow with grant', 41:'CumCashFlow unsubsidized', 42:'CumCashFlow ' + scope,
        43:'CumCashFlow discounted ' + scope, 44:'Financial cash flow excl. ENS', 45:f'NPV {scope}, {n} anni (formula)',
        46:'IRR vs BAU (verified model)', 47:'LCOE FV+BESS (formula)', 48:'NPV Excel − modello', 49:'LCOE Excel − modello',
        50:'PBP economico semplice', 51:'PBP economico attualizzato',
        53:'Retail sales before yearly multiplier', 54:'Revenue multiplier', 55:'Grid cost before multiplier',
        56:'Grid price multiplier', 57:'Annual diesel generation', 58:'Annual diesel price', 59:'Annual diesel yield',
        60:'Fixed O&M base', 61:'Fixed O&M multiplier', 62:'ENS cost before multiplier', 63:'ENS cost multiplier',
        64:'Replacement after yearly multiplier', 65:'Salvage', 66:'CAPEX senza voci aggiuntive',
        67:'Grant input', 68:'Community contribution input', 69:'BAU gross CAPEX', 70:'BAU grant',
        71:'BAU revenues', 72:'BAU grid cost', 73:'BAU diesel cost', 74:'BAU ENS cost in NPV', 75:'BAU fixed O&M',
        76:'BAU replacement', 77:'BAU salvage', 78:'Discount factor (model)', 79:'Energy served (annualized)',
        80:'BAU cash flow reconstructed', 81:'Costi attualizzati per LCOE', 82:'Energia attualizzata per LCOE',
        83:'NPV from optimizer', 84:'IRR from optimizer', 85:'LCOE from optimizer', 86:'Annualization factor',
        87:'Annual served load share', 88:'Demand uptake reference', 89:'IRR status',
        95:'Anno di rientro PBP semplice', 96:'Anno di rientro PBP attualizzato',
        99:'FV+BESS · CAPEX nuovo', 100:'FV+BESS · O&M annuale', 101:'FV+BESS · replacement',
        102:'FV+BESS · salvage', 103:'FV · produzione utile annuale', 107:'Degradazione FV nominale annua',
        108:'Fattore FV dell’anno', 109:'Energia servita', 110:'Energia critica non servita',
        111:'Energia importata da rete', 112:'Energia generata da diesel', 113:'FV utile per LCOE',
        114:'Metodo di calcolo', 119:'LCOE FV+BESS nel BAU', 120:'Costo medio fornitura BAU',
        122:'Costi BAU attualizzati (senza ENS)', 123:'Energia servita BAU attualizzata', 124:'Energia servita BAU annuale'}
    units = {4:'', 27:'', 58:currency+'/l', 59:'kWh/l', 89:'', 114:''}
    for unit, indices in {
        '%':(12,13,46,84,87,88,107,108), '×':(9,38,54,56,61,63,78,86),
        price:(47,49,85,119,120), 'anni':(50,51,95,96),
        'kWh':(57,79,82,103,109,110,111,112,113,123,124)}.items():
        units.update(dict.fromkeys(indices, unit))
    comments = {6:'Voci separate dai costi base', 11:'Allacci, immissioni e capacità', 12:'Indicatore di riferimento',
                13:'Energia servita sulla domanda', 18:'Valore economico del disservizio', 37:'Progetto meno BAU' if bau else 'Progetto',
                48:'Scarto atteso pari a zero', 49:'Scarto atteso pari a zero',
                60:'Con fattori per asset, base già ponderata', 103:'Produzione FV meno tagli',
                120:'Al netto dei ricavi del BAU'}
    highlights = {7,14,19,20,21,24,32,34,37,39,42,43,45,46,47,48,49,50,51,120}
    strong = {32,37,39,43,45,47}
    for i, label in labels.items():
        ws.row_dimensions[i].height = 29 if i in comments or len(label)>39 else 19
        for k, item in enumerate((label, units.get(i, currency), comments.get(i, '')), 1):
            c = ws.cell(i, k, item)
            c.data_type = 's'
            c.alignment = wrap
            c.font = note if k==3 else bold if i in highlights or i in (4,27) else text
        if i in highlights:
            for k in range(1, n+5):
                ws.cell(i,k).fill = deep if i in strong else blue

    def put(i, j, value):
        c = ws.cell(i, j, value)
        c.alignment = mid
        if i in (4, 27):
            c.fill, c.font, c.alignment = navy, white, centre
            return
        c.font = bold if i in highlights else text if c.data_type=='f' else source
        c.number_format = {'%':'0.00%', '×':'0.0000', price:'0.000000', 'kWh':'#,##0.000',
                           currency+'/l':'0.0000','kWh/l':'0.0000'}.get(units.get(i), '#,##0.00')

    formulas = {
        5:'@66', 7:'@5+@6', 9:'@54', 10:'@53*@9', 12:'@88', 13:'@87', 14:'SUM(@10:@11)',
        15:'@55*@56', 16:'IF(@59=0,0,@57*@58/@59)', 17:'@60*@61', 18:'@62*@63', 19:'SUM(@15:@18)',
        20:'@14-SUM(@15:@17)', 21:'@20-@18', 22:'@64', 23:'@65', 24:'@21-@22+@23',
        29:'-@7', 30:'@67', 31:'@68', 32:'SUM(@29:@31)', 34:'@32+@24', 35:'@34-@30-@31', 36:'@80',
        37:'@34-@36', 38:'@78', 39:'@37*@38', 44:'@37+@18-@74', 80:'-@69+@70+@71-SUM(@72:@76)+@77',
        81:'(@99+@100+@101-@102)*@38', 82:'@103*@38', 103:'@113',
        122:'(@69-@70+@72+@73+@75+@76-@77-@71)*@78', 123:'@124*@78'}
    for idx, ref in enumerate((34,35,37,39),40):
        formulas[idx] = f'SUM($D{ref}:@{ref})'
    for i in range(n+1):
        j = i + 4
        c, prev = col(j), col(j-1)
        if i == 0:
            inputs = {6:extra,66:boq['gross']-extra,67:boq['grants'],68:boq['gross']-boq['equity']-boq['grants'],
                      69:base.get('gross',0),70:base.get('grants',0),78:1,99:capex,108:1}
        else:
            a, flow, y = annual[i-1], flows[i-1], years[i-1]
            old = bau['financial']['years'][i-1] if bau else {}
            rev = flow.get('revenue_multiplier',1)
            om = 1 if any(k.startswith('om_factor_') for k in y) else y.get('om_factor',1)
            ens = y.get('unserved_factor',1)
            grid = y.get('grid_factor',1)
            sale = flow.get('retail',0)
            inputs = {
                11:flow['revenue']-sale, 53:sale/rev if rev else 0, 54:rev,
                55:flow['grid_cost']/grid if grid else a.get('base_grid_cost',0),56:grid,
                57:a['diesel'],58:y.get('diesel_price',0),59:y.get('diesel_yield',1),
                60:flow['om']/om if om else 0,61:om,62:flow['unserved_cost']/ens if ens else 0,63:ens,
                64:flow['replacement'],65:flow['residual'],78:flow['factor'],79:a['served'],
                86:a.get('factor',1),87:a['served']/a['load'] if a['load'] else 0,88:1,
                100:solar[i-1][0],101:solar[i-1][1],102:solar[i-1][2],108:a.get('pv_factor',1),
                109:a['served'],110:a.get('priority_unserved',0),111:a['grid'],112:a['diesel'],113:a['pv']-a['curtail'],
                114:'Stima' if a.get('estimated') else 'Simulazione',
                124:bau['annual'][i-1]['served'] if bau else 0}
            for row, key in enumerate(('revenue','grid_cost','diesel_cost','unserved_cost','om','replacement','residual'),71):
                inputs[row] = old.get(key,0)
            for row, cum, change in [(95,42,37),(96,43,39)]:
                put(row,j,f'=IF(AND({prev}{cum}<0,{c}{cum}>=0,{c}{change}>0),{prev}4-{prev}{cum}/{c}{change},"")')
        for k in (6,11,*range(53,80),86,87,88,99,100,101,102,108,109,110,111,112,113,124):
            put(k,j,inputs.get(k,0))
        if i:
            put(114,j,inputs[114])
        put(4,j,i)
        put(27,j,i)
        put(107,j,p['settings'].get('pv_degradation_pct',0)/100)
        for k, formula in formulas.items():
            put(k,j,'='+formula.replace('@',c))
    for k, value in {
        45:f'=SUM(D39:{last}39)',46:'=IF(ISNUMBER(D84),D84,"N/D")',
        47:f'=IF(SUM(D82:{last}82)<=1E-9,"N/D",SUM(D81:{last}81)/SUM(D82:{last}82))',
        48:'=D45-D83',49:'=IF(AND(ISNUMBER(D47),ISNUMBER(D85)),D47-D85,"N/D")',
        50:f'=IF(D42>=0,0,IF(COUNT(E95:{last}95)=0,"Non raggiunto",MIN(E95:{last}95)))',
        51:f'=IF(D43>=0,0,IF(COUNT(E96:{last}96)=0,"Non raggiunto",MIN(E96:{last}96)))',
        83:project['npv'],84:project.get('irr'),85:project['financial'].get('lcoe_net'),
        119:bau.get('financial',{}).get('lcoe_net'),
        120:f'=IF(SUM(D123:{last}123)<=0,"N/D",SUM(D122:{last}122)/SUM(D123:{last}123))'
    }.items():
        put(k,4,'N/D' if value is None else value)
    ws.cell(89,4, str(project.get('irr_status') or 'N/D')).data_type = 's'
    if not bau:
        for i in (36,69,70,71,72,73,74,75,76,77,80,118,119,120,122,123,124,126):
            ws.row_dimensions[i].hidden = True
    return ws

