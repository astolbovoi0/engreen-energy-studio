"""FlexZA side-by-side cost ledger and year-by-year economic statements."""
from openpyxl.styles import Alignment, Font, PatternFill
from openpyxl.utils import get_column_letter as col
from openpyxl.comments import Comment
import lcoe

KEYS=('pv','battery','power','diesel','grid')
LABELS=('Nuovo FV','BESS energia','BESS potenza / PCS','Generatore','Rete')
NUM='#,##0.00;[Red](#,##0.00);0.00'
PCT='0.00%'
RATE='0.000000'
NAVY,TEAL,INK,BLUE='173A59','08776F','19394C','1466A2'


def add_econ(wb,name,entry,currency):
    ws=wb.create_sheet(name)
    p,x,bau=entry['inputs'],entry['result'],entry.get('bau') or {}
    s,comp=p['settings'],p['components']
    b=x['boq']
    assets=b['assets']
    base=bau.get('boq',{})
    flows=x['financial']['years']
    annual=x['annual']
    n=len(flows)
    last=col(n+9)
    scope='vs BAU' if bau else 'di progetto'
    solar=[]
    lcoe.calculate(p,x['sizes'],annual,b,flows,False,base,breakdown=solar)
    if not len(solar)==len(annual)==len(p['years'])==n:
        raise ValueError('The project and financial calendars must cover the same years.')
    ws.sheet_view.showGridLines=False
    ws.sheet_view.zoomScale=75
    ws.freeze_panes='I5'
    ws.sheet_properties.tabColor=TEAL
    ws.sheet_properties.pageSetUpPr.fitToPage=True
    ws.page_setup.orientation='landscape'
    ws.page_setup.paperSize=ws.PAPERSIZE_A3
    ws.page_setup.fitToWidth=0
    ws.page_setup.fitToHeight=1
    ws.print_title_cols='F:H'
    ws.print_title_rows='1:4'
    for i,w in enumerate([28,12,13,16,19,39,14,30]+[16]*(n+1),1):
        ws.column_dimensions[col(i)].width=w
    def cell(i,j,v,fmt=None,bg=None,bold=False,center=False):
        a=ws.cell(i,j,v)
        if fmt:a.number_format=fmt
        a.alignment=Alignment(vertical='center',horizontal='center' if center else 'left' if fmt is None else 'right',wrap_text=fmt is None)
        color='FFFFFF' if bg in (NAVY,TEAL) else BLUE if fmt and a.data_type=='n' and not bold else INK
        a.font=Font(name='Calibri',size=11,color=color,bold=bold)
        if bg:a.fill=PatternFill('solid',fgColor=bg)
        return a
    def band(i,j,end,v,bg=NAVY):
        ws.merge_cells(start_row=i,start_column=j,end_row=i,end_column=end)
        cell(i,j,v,bg=bg,bold=bg in (NAVY,TEAL))
        ws.row_dimensions[i].height=max(ws.row_dimensions[i].height or 0,26 if bg in (NAVY,TEAL) else 34)
    def note(i,v):
        band(i,1,5,v,'EDF4F8')
    def item(i,label,value,fmt=NUM,highlight=False):
        bg='CDEFE9' if highlight else 'EAF1F7'
        ws.merge_cells(start_row=i,start_column=1,end_row=i,end_column=4)
        cell(i,1,label,bg=bg,bold=highlight)
        cell(i,5,value,fmt,bg,True)
    for i in range(1,92):ws.row_dimensions[i].height=23
    code=name.split('__')[-1]
    band(1,1,5,'DETTAGLIO COSTI   /   '+code)
    band(1,6,min(n+9,15),'FLUSSI ECONOMICI   /   '+code)
    note(2,'In blu i dati di simulazione. I costi a sinistra alimentano i flussi annuali a destra.')
    band(2,6,min(n+9,15),'Anno 0 per il costo iniziale. Importi in '+currency+'. Le celle di verifica confrontano le formule con il modello.','EAF1F7')
    for i,v in [(3,'01   INVESTIMENTO INIZIALE'),(14,'02   MANUTENZIONE ANNUA DI BASE'),(23,'03   SOSTITUZIONI PRIMA DEI MOLTIPLICATORI'),(32,'04   VERIFICA DEI COSTI   /   SCARTO ATTESO ZERO'),
                (36,'IRR   /   Tasso interno di rendimento'),(41,'VAN   /   Valore attuale netto'),(47,'PBP   /   Tempo di rientro'),(53,'LCOE   /   Costo medio dell’energia FV e BESS'),(77,'DATI OPERATIVI E PREZZI ANNUALI')]:
        band(i,1,5,v,NAVY if i<36 else TEAL)
    for i,line in [(4,['Componente','Unità','Taglia',currency+'/unità','CAPEX '+currency]),(15,['Componente','Taglia','% annua',currency+'/unità',currency+'/anno']),(24,['Componente','Anno','% costo',currency+'/unità','Costo '+currency])]:
        for j,label in enumerate(line,1):cell(i,j,label,bg='D3E5F0',bold=True)
    by_component=s['om_mode']=='Component percentages'
    for j,k in enumerate(KEYS):
        a=5+j
        qty=(x.get('new_sizes') or x['sizes']).get(k,0)
        fixed=k=='grid' or not qty and assets[k]!=0
        if fixed:qty=1
        spec=comp[k]
        for i in (a,16+j,25+j):cell(i,1,LABELS[j])
        cell(a,2,'a corpo' if fixed else ('kWp','kWh','kW','kW','kW')[j])
        cell(a,3,qty,NUM)
        cell(a,4,assets[k]/qty if qty else 0,RATE)
        cell(a,5,f'=C{a}*D{a}',NUM)
        cell(16+j,2,f'=C{a}',NUM)
        cell(16+j,3,spec['om']/100 if by_component else 0,PCT)
        cell(16+j,4,f'=D{a}*C{16+j}',NUM)
        cell(16+j,5,f'=C{a}*D{16+j}',NUM)
        cell(25+j,2,spec['replacement_year'] or '—','0')
        cell(25+j,3,spec['replacement_pct']/100,PCT)
        cell(25+j,4,f'=D{a}*C{25+j}',NUM)
        cell(25+j,5,f'=C{a}*D{25+j}',NUM)
    item(10,'CAPEX componenti','=SUM(E5:E9)')
    item(11,'Altri costi iniziali di progetto',b['gross']-sum(assets[k] for k in KEYS))
    item(12,'CAPEX iniziale lordo','=SUM(E10:E11)',NUM,True)
    item(21,'O&M annuo nuovi componenti' if by_component else 'O&M analitico nei flussi annuali','=SUM(E16:E20)')
    note(22,'La riga 17 comprende anche impianti esistenti, voci analitiche e fattori per componente, se presenti.')
    note(30,'Le tariffe includono le voci attribuite ai singoli componenti. Gli altri costi iniziali sono separati.')
    item(33,'Scarto CAPEX',f"=ROUND(I7-({b['gross']}),6)")
    item(34,'Scarto OPEX anno 1 con penalità',f"=ROUND(J19-({flows[0]['opex']+flows[0]['unserved_cost']}),6)")
    note(37,'Tasso che azzera il valore attuale dei flussi della riga 37. Disponibile per un rendimento univoco.')
    irr=x.get('irr')
    item(38,'IRR '+scope,f'=IFERROR(IRR(I37:{last}37,{irr}),"N/D")' if irr is not None and x.get('irr_status')=='OK_UNIQUE' else 'N/D',PCT,True)
    item(39,'Valore attuale al tasso IRR · atteso zero',f'=IF(ISNUMBER(E38),ROUND(SUM(I38:{last}38),4),"N/D")')
    note(42,'Il VAN somma i flussi attualizzati della riga 44, compreso l’investimento iniziale.')
    item(43,'Durata del progetto (anni)',n,'0')
    item(44,f'VAN {scope} ({currency})',f'=SUM(I44:{last}44)',NUM,True)
    item(45,'Scarto dal VAN del modello',f"=ROUND(E44-({x['npv']}),6)")
    note(48,'Il rientro economico usa i flussi della riga 37 e include il valore attribuito all’energia non servita.')
    note(49,'Si sommano gli anni interi e la quota di anno necessaria per recuperare l’investimento.')
    for i in (50,51):
        item(i,'PBP semplice (anni)' if i==50 else 'PBP attualizzato (anni)',f'=IF(MAX(I{i-2}:{last}{i-2})<0,"Non raggiunto",SUM(J{i}:{last}{i}))',NUM,True)
    note(54,'Costi diretti di FV, BESS e PCS, con manutenzione, sostituzioni e valore residuo.')
    note(55,'Sono esclusi rete, diesel, costi generali non attribuiti e contributi.')
    note(56,'Energia FV prodotta al netto dei tagli. L’energia accumulata viene conteggiata una sola volta.')
    item(57,'Costi attualizzati ('+currency+')',f'=SUM(I58:{last}58)')
    item(58,'Energia utile attualizzata (kWh)',f'=SUM(I60:{last}60)')
    item(60,'LCOE FV e BESS ('+currency+'/kWh)','=IF(E58>1E-9,E57/E58,"N/D")',RATE,True)
    lc=x['financial'].get('lcoe_net')
    item(61,'Scarto dal LCOE del modello',f'=IF(ISNUMBER(E60),ROUND(E60-({lc}),9),"N/D")' if lc is not None else 'N/D',RATE)
    if bau:
        band(63,1,5,'BAU   /   Costo della fornitura esistente',TEAL)
        note(64,'Il BAU è lo scenario di riferimento senza il nuovo investimento.')
        note(65,'I costi di fornitura includono rete e diesel, al netto dei ricavi. La penalità ENS è esclusa.')
        item(69,'Costi BAU attualizzati ('+currency+')',f'=SUM(I74:{last}74)')
        item(70,'Energia BAU attualizzata (kWh)',f'=SUM(I75:{last}75)')
        item(72,'Costo di fornitura BAU ('+currency+'/kWh)','=IF(E70>0,E69/E70,"N/D")',RATE,True)
    note(78,'Consumi e produzione provengono dal dispatch. Gli anni stimati sono indicati nell’intestazione.')
    note(79,'Prezzi e moltiplicatori seguono le ipotesi annuali del progetto.')
    note(80,'Per cambiare taglie o consumi, modifica il progetto e ripeti la simulazione.')
    item(82,'Fattore di annualizzazione · anno 1',annual[0].get('factor',1),RATE)
    item(83,'Degradazione annua FV',s.get('pv_degradation_pct',0)/100,PCT)

    groups={3:'INVESTIMENTO, RICAVI E COSTI OPERATIVI',26:'FLUSSI DI CASSA DEL PROGETTO',
            36:'DIFFERENZA TRA PROGETTO E BAU' if bau else 'FLUSSI DEL PROGETTO',41:'ATTUALIZZAZIONE DEI FLUSSI',
            47:'CUMULATE E PRIMO RIENTRO',53:'COSTI ED ENERGIA UTILE PER ANNO',77:'DATI OPERATIVI E PREZZI ANNUALI'}
    if bau:groups[63]='SCENARIO DI RIFERIMENTO'
    for i,title in groups.items():
        band(i,6,8,title)
        for j in range(9,n+10):cell(i,j,j-9,'0',NAVY,True,True)
    for j,title in enumerate(['Voce','Unità','Calcolo'],6):cell(4,j,title,bg='D3E5F0',bold=True)
    titles={}
    def lines(i,txt):
        for v in txt.split('|'):
            titles[i]=v
            i+=1
    lines(5,'CAPEX componenti|Altri costi iniziali|CAPEX iniziale lordo')
    lines(9,'Ricavi di vendita di base|Moltiplicatore ricavi|Ricavi annui complessivi|Domanda annua|Energia servita|Domanda coperta|Acquisti dalla rete|Carburante|Manutenzione (O&M)|Penalità per energia non servita|OPEX totali con penalità|Margine operativo senza penalità|Margine operativo con penalità|Sostituzioni|Valore residuo|Flusso prima dell’investimento')
    lines(27,'Investimento lordo|Contributi e finanziamento comunitario|Investimento netto|Flusso del progetto|Flusso senza contributi|Cumulata con contributi|Cumulata senza contributi|Flusso del BAU|Differenza senza penalità')
    lines(37,'Flusso incrementale|Flusso al tasso IRR')
    lines(42,'Tasso di sconto|Fattore di attualizzazione|Flusso incrementale attualizzato')
    lines(48,'Cumulata semplice|Cumulata attualizzata|Quota anno per PBP semplice|Quota anno per PBP attualizzato')
    lines(54,'CAPEX FV, BESS e PCS|O&M di FV e BESS|Sostituzioni di FV e BESS|Valore residuo di FV e BESS|Costi attualizzati|Energia utile FV e BESS|Energia utile attualizzata')
    lines(64,'CAPEX BAU|Contributo BAU|Ricavi BAU|Acquisti dalla rete BAU|Carburante BAU|Penalità ENS BAU|Manutenzione BAU|Sostituzioni BAU|Valore residuo BAU|Energia servita nel BAU|Costi BAU attualizzati|Energia BAU attualizzata')
    lines(78,'Energia acquistata dalla rete|Tariffa media di rete|Moltiplicatore tariffa|Produzione diesel|Resa del generatore|Gasolio consumato|Prezzo del gasolio|Moltiplicatore O&M|Moltiplicatore ricambi|Energia non servita|Penalità unitaria ENS|Moltiplicatore costi variabili|Energia critica non servita|Fattore di produzione FV')
    lines(92,'Altri ricavi e allacciamenti|Rettifica O&M|Rettifica sostituzioni')
    if not bau:
        for i in [34,*range(64,76)]:titles.pop(i)
        titles.update({35:'Flusso senza penalità',37:'Flusso economico',44:'Flusso economico attualizzato'})
    units={**{i:'kWh' for i in (12,13,59,60,73,75,78,81,87,90)},**{i:'%' for i in (14,42,50,51,91)},
           **{i:'×' for i in (10,43,80,85,86,89)},79:currency+'/kWh',82:'kWh/l',83:'litri',84:currency+'/l',88:currency+'/kWh'}
    hints={5:'Totale componenti a sinistra',11:'Vendite × fattore + altri ricavi',15:'kWh × tariffa × fattore',16:'Litri × prezzo al litro',
           17:'O&M base × fattore + rettifica',18:'ENS × costo × fattore',22:'Ricambi × fattore + rettifica',
           30:'Flusso prima del CAPEX + netto',35:'Solo flussi monetari',37:'Progetto meno BAU' if bau else 'Progetto',
           38:'Verifica del rendimento',44:'Riga 37 × riga 43',54:'Solo costi diretti',59:'Produzione FV meno tagli',
           74:'Esclusa la penalità ENS',79:'Media ponderata',93:'Esistenti, voci e fattori specifici',94:'Esistenti e fattori specifici'}
    strong={7,11,14,19,21,24,29,30,34,37,44,48,49,58,60,74,75}
    for i,label in titles.items():
        if i in hints or len(label)>32:ws.row_dimensions[i].height=max(ws.row_dimensions[i].height or 0,32)
        for j,v in enumerate([label,units.get(i,currency),hints.get(i,'')],6):
            cell(i,j,v,bg='DDEDEA' if i in strong else 'F1F6FA',bold=i in strong)
    for t in range(n+1):
        j=t+9
        c,prev=col(j),col(j-1)
        cell(4,j,t,'0', 'D3E5F0',True,True)
        values={i:0 for i in titles}
        if t==0:
            values.update({5:'=$E$10',6:'=$E$11',28:b['gross']-b['equity'],43:1,54:'=SUM(E5:E7)',
                           64:base.get('gross',0),65:base.get('grants',0),91:1})
        else:
            a,y,f=annual[t-1],p['years'][t-1],flows[t-1]
            old=bau['financial']['years'][t-1] if bau else {}
            rev=f.get('revenue_multiplier',1)
            retail=f.get('retail',0)
            om=y.get('om_factor',1)
            renew=y.get('replacement_factor',1)
            grid=y['grid_factor']
            quantity=a['grid']
            tariff=(f['grid_cost']/grid if grid else a.get('base_grid_cost',0))/quantity if quantity else 0
            direct_om=sum(assets[k]*comp[k]['om']/100 for k in KEYS) if by_component else 0
            direct_rep=sum(assets[k]*comp[k]['replacement_pct']/100 for k in KEYS if comp[k]['replacement_year']==t)
            values.update({9:retail/rev if rev else 0,10:rev,12:a['load'],13:a['served'],23:f['residual'],42:f['discount']/100,
                43:f'={prev}43/(1+{c}42)',55:solar[t-1][0],56:solar[t-1][1],57:solar[t-1][2],59:a['pv']-a['curtail'],
                73:bau['annual'][t-1]['served'] if bau else 0,78:quantity,79:tariff,80:grid,81:a['diesel'],82:y['diesel_yield'],
                84:y['diesel_price'],85:om,86:renew,87:a['unserved'],88:s['unserved_cost'],89:y['unserved_factor'],
                90:a.get('priority_unserved',0),91:a.get('pv_factor',1),92:f['revenue']-(retail if rev else 0),
                93:f['om']-direct_om*om,94:f['replacement']-direct_rep*renew,
                17:f'=$E$21*{c}85+{c}93',22:f'=SUMIF($B$25:$B$29,{c}4,$E$25:$E$29)*{c}86+{c}94'})
            for idx,key in enumerate(('revenue','grid_cost','diesel_cost','unserved_cost','om','replacement','residual'),66):
                values[idx]=old.get(key,0)
            for i,cum,flow in [(50,48,37),(51,49,44)]:
                values[i]=f'=IF(MAX($I{cum}:{prev}{cum})>=0,0,IF({c}{cum}<0,1,IFERROR(-{prev}{cum}/{c}{flow},0)))'
            if a.get('estimated'):
                ws.cell(4,j).comment=Comment('Energia stimata per interpolazione','Engreen')
                ws.cell(4,j).number_format='0" · stima"'
        formulas={7:'@5+@6',11:'@9*@10+@92',14:'IF(@12>0,@13/@12,0)',15:'@78*@79*@80',16:'@83*@84',
          18:'@87*@88*@89',19:'SUM(@15:@18)',20:'@11-SUM(@15:@17)',21:'@20-@18',24:'@21-@22+@23',
          27:'-@7',29:'@27+@28',30:'@29+@24',31:'@30-@28',32:'SUM($I30:@30)',33:'SUM($I31:@31)',
          34:'-@64+@65+@66-SUM(@67:@71)+@72',35:'@37+@18-@69' if bau else '@37+@18',37:'@30-@34' if bau else '@30',
          38:'IF(ISNUMBER($E$38),@37/(1+$E$38)^@4,"")',44:'@37*@43',48:'SUM($I37:@37)',49:'SUM($I44:@44)',
          58:'(SUM(@54:@56)-@57)*@43',60:'@59*@43',74:'-(@34+@69)*@43',75:'@73*@43',83:'IF(@82=0,0,@81/@82)'}
        for i,expr in formulas.items():values[i]='='+expr.replace('@',c)
        for i in titles:
            fmt=PCT if units.get(i)=='%' else RATE if i in (43,79,82,84,88) else NUM
            cell(i,j,values[i],fmt,'DDEDEA' if i in strong else 'F3F7FB' if t%2==0 else None,i in strong)
    return ws
