# Engreen Energy Studio

**Configurare, simulare e confrontare sistemi energetici con fotovoltaico, batterie, generatore diesel e rete.**

Engreen Energy Studio accompagna l'utente dal profilo di consumo ai risultati energetici ed economici. Permette di verificare un impianto con taglie già definite oppure di cercare una configurazione entro limiti tecnici e di budget, confrontandola con una situazione di riferimento.

## Percorso finanziario e risultati

- In **Project setup → Financial analysis** scegli **Basic** per prezzi, costi e tasso di sconto. I progetti precedenti con moltiplicatori personalizzati si aprono in **Advanced**. Tornare a Basic conserva i valori nel progetto e sospende gli aggiustamenti per il calcolo.
- In **Financial inputs** gli aggiustamenti annuali di Advanced incidono sui valori usati nel dimensionamento. I moduli opzionali di finanziamento, fiscalità, ricavi e costi aggiuntivi, capitale circolante, costruzione e riserve si applicano invece alla configurazione scelta, senza modificare i vincoli o la classifica di Pareto. Verifica le ipotesi prima di usare i risultati.
- Imposta il budget una volta nella configurazione del progetto, oppure per singolo scenario nella relativa scheda. Con un limite attivo puoi chiedere anche il confronto senza budget.
- Dopo una ricerca multiobiettivo, seleziona un punto del fronte per l'anteprima. Apri i risultati con doppio clic o con il pulsante di conferma. Puoi cambiare punto senza ripetere l'ottimizzazione.
- Le quattro viste sono **Overview**, **Energy & Dispatch**, **Economics** ed **Export**. In Economics i prospetti aggiuntivi utilizzano i flussi monetari rispetto al BAU quando disponibile. Escludono il valore imputato all'energia non servita. Il piano del debito usa l'investimento netto incrementale positivo. Il prospetto patrimoniale sintetico assume la distribuzione della liquidità disponibile e la copertura dei deficit con capitale proprio.
- I moduli finanziari attivi in Economics sono inclusi nel report annuale combinato e nei report delle singole soluzioni Pareto. Financial Statement riporta i valori al momento dell’esportazione. Per modificare le ipotesi avanzate usa il progetto nel sito e genera di nuovo il report. I prospetti di base conservano le formule Excel.

## Apri l'applicazione

### [Apri Engreen Energy Studio](https://astolbovoi0.github.io/engreen-energy-studio/)

Per usare il sito basta aprire questo collegamento. Il repository GitHub raccoglie il codice, il motore di calcolo, i test e la documentazione: non è necessario scaricarlo per eseguire uno studio online.

## Inizia da qui

1. **Apri un progetto.** Dalla home scegli **New project** per iniziare, **Open saved project** per riaprire un lavoro conservato nel browser oppure **Import project file** per caricare un progetto esportato in precedenza.
2. **Carica il consumo.** Nella sezione **Load profiles**, importa il profilo creato in Excel o CSV oppure incolla la tabella. Controlla l'anteprima e applica l'importazione.
3. **Configura il sistema.** Scegli i componenti, le regole operative, i costi e l'eventuale budget. Lo schema dell'impianto permette di entrare nei parametri dei singoli componenti.
4. **Scegli lo studio e calcola.** Con **Simulate** verifichi le taglie inserite. Con **Optimize** imposti intervalli di dimensionamento e obiettivi. Completa i controlli in **Review & run** prima di avviare il calcolo.
5. **Leggi e conserva i risultati.** Parti dalla dashboard, approfondisci energia e finanza, quindi esporta il report Excel o salva il progetto. Per scenari e sensitivity puoi usare un progetto come riferimento.

Le etichette dei comandi qui riportate corrispondono all'interfaccia in inglese.

## Guida iniziale, costi e importazione utenti

Dopo **New project**, la guida presenta le decisioni principali. **Skip guide** e **Continue to project setup** portano entrambi alla configurazione. I progetti salvati o importati si aprono direttamente. La nota **Model assumption** descrive il calcolo applicato alle scelte correnti. Per i progetti con crescita e durata superiore a sei anni, l’opzione in **Operating rules** permette di stimare i bilanci intermedi. Il calcolo dei flussi di cassa resta annuale. La stima tiene conto delle ore in cui il diesel è effettivamente disponibile, escludendo l’attesa e l’avvio durante le interruzioni.

- In **Investment costs** inserisci i prezzi manualmente. Se hai compilato la BoQ facoltativa, **Retrieve from BoQ** copia i prezzi in righe modificabili. Le taglie aggiornano i costi unitari totali. Le spese a corpo come l’engineering restano fisse.
- **Include in budget** stabilisce quali spese concorrono al limite. Una voce attiva resta nel CAPEX e nei flussi anche quando la escludi dal budget. Con tetti separati contano solo le voci attribuite a FV e BESS con PCS. Togli **Use** per escludere del tutto una voce aggiuntiva.
- **Optional procurement BoQ Excel** crea un documento di acquisto separato. Per tornare allo stesso punto del progetto usa **Back to…** in alto, **Return to…** accanto al download oppure **Esc**. La bozza resta nel progetto.
- In **Load growth & users** attiva **Add demand categories** e apri **Paste connected users from Excel**. Copia una riga per categoria con il nome e le colonne annuali. Puoi includere le intestazioni italiane o inglesi e una colonna iniziale **Anno 0** o **Opening**. Con un profilo ripetuto basta un valore, salvo attivare **Set connected users by year**. Controlla l’anteprima e scegli **Apply pasted values**. I conteggi accettano solo interi non negativi. Se il formato è ambiguo, indica il separatore decimale.

## Precisione e durata dell’ottimizzazione

In **Optimization settings** scegli come valutare le taglie. La precisione è indipendente dal metodo di ricerca e dal dettaglio dei costi.

| Precisione | Come vengono confrontate le configurazioni |
| --- | --- |
| **Quick** | Proietta le condizioni dell’anno di riferimento sulla vita economica e ricalcola la configurazione selezionata sul calendario di progetto. |
| **Standard** | Dopo una prima selezione come in Quick, rivaluta sul calendario di progetto fino a 8 candidati per un obiettivo o 24 per più obiettivi. Include anche la soluzione esaminata con l’investimento lordo più basso e controlla le taglie adiacenti per un massimo di tre passaggi. |
| **Detailed** | Valuta sul calendario di progetto ogni candidato esaminato dal metodo di ricerca. |

I nuovi progetti partono da **Standard**. Gli studi precedenti privi di questa impostazione conservano **Quick**. L’anno di riferimento è il primo con profilo ripetuto e il quinto con crescita, o l’ultimo disponibile per studi più brevi. Con un solo anno economico i tre livelli coincidono.

Per confrontare **tutte le taglie ammissibili su tutti gli anni**, scegli **Detailed** e **Complete search** e disattiva la stima degli anni intermedi in **Operating rules** se presente. Con la stima attiva, anche Detailed rispetta gli anni stimati. Con Standard una prima selezione esaustiva può comunque portare a una verifica pluriennale parziale. Il fronte Pareto finale di Standard comprende solo configurazioni rivalutate sulla durata del progetto.

Se la griglia contiene più taglie del limite di simulazioni, il controllo degli input blocca una ricerca genetica con limite uguale o inferiore alla popolazione. Aumenta il limite o riduci la popolazione. Le generazioni escludono l’inizializzazione. In **Fast search** il motivo di arresto distingue il raggiungimento del limite dall’esaurimento della griglia.

## Dalla revisione al PDF

- **Basic** raggruppa i parametri tecnici già compilati. **Advanced** li mostra per esteso. Il passaggio conserva i valori. In **Review & run** controlla le ipotesi per scenario e la durata indicativa. Il browser può affinare la stima in base ai tempi misurati nei calcoli precedenti.
- In **Results overview → Energy and financial checks** verifica i bilanci energetici e la ricostruzione dei flussi di cassa e del VAN, anche per il BAU se configurato. Questi controlli verificano la coerenza aritmetica. Gli anni stimati restano distinti da quelli simulati.
- **Cost of the next size** indica quanto costa il passo successivo di FV o BESS e quanto manca per finanziarlo. Per esempio, con 1.200 € residui e un incremento da 1.900 € mancano 700 €.
- In **Financial KPIs**, subito prima di **Review & run**, scegli gli indicatori del report. **Essentials** propone CAPEX, VAN e TIR economici, payback attualizzato, LCOE di FV e BESS ed EBITDA quando applicabili. **Cash returns** privilegia i flussi monetari. Puoi usare **Select all**, **Clear selection** o spuntare le singole voci. Gli indicatori che richiedono il BAU compaiono solo per i casi confrontabili.
- Dopo il calcolo usa **Edit KPIs** per aggiornare i riepiloghi senza ripetere l’ottimizzazione. La scelta vale per la dashboard, il Business Plan, il PDF e il primo foglio **Financial KPIs** degli Excel finanziari, combinati e dettagliati. Una selezione vuota omette il foglio. Restano consultabili i flussi di cassa, le tabelle di confronto e i controlli. La scelta resta nel JSON del progetto, nel JSON dei risultati e nel file Excel dettagliato.
- In **Executive Summary** seleziona l’anno da mostrare per flussi energetici e impatti operativi. VAN e TIR coprono la vita del progetto. Ricavi, OPEX, EBITDA e risparmi operativi si riferiscono all’anno scelto. Il confronto con il BAU e le emissioni dipendono dalle opzioni abilitate. Usa **Print / Save PDF** e scegli il PDF nella finestra di stampa del browser.
- Usa **Save as…** per conservare gli scenari e gli input di riferimento nello stesso progetto. Se vuoi tenere anche il caso base con i risultati originali, salvalo prima di avviare lo studio degli scenari. Dopo modifiche agli input, ricalcola prima di esportare i risultati. I nomi dei file includono progetto, data e ora, oltre allo scenario quando applicabile.

## Pathway: un anno ripetuto oppure cinque anni di crescita

La scelta iniziale in **Project setup → Which annual load data do you have?** separa i profili da fornire dalla durata economica del progetto.

| Percorso selezionato | Dati richiesti | Anno per la prima selezione in Quick e Standard | Passaggi visibili |
| --- | --- | --- | --- |
| **One annual profile, repeated** | Un anno completo di carico (ad esempio 8.760 ore), ripetuto per i 20 anni economici se la vita è 20 anni | **Anno 1** | Nessun collegamento tra cinque profili né stima degli anni intermedi |
| **Up to five years of demand growth** | Profili degli anni **1 e 5**, con 2–4 facoltativi e interpolabili | **Anno 5** (o ultimo disponibile) | Importazione e gestione della crescita, con stima degli anni intermedi solo se selezionata esplicitamente |

Il periodo economico resta configurabile: **un anno di input non significa un anno di vita economica**. I costi, il degrado FV, i flussi finanziari e le ipotesi annuali restano distinti. Se cambi percorso dopo aver configurato dati differenti, il sito avverte prima di modificare le assegnazioni; conserva comunque i profili sorgente.

**State between economic years:** `Repeat initial state` reimposta SOC iniziale e stato del generatore soltanto tra anni economici; `Continuous` trasferisce tali stati all'anno successivo. Per riprodurre il dispatch rappresentativo di un anno del Tool FlexZa, **scegli Repeat initial state**; il default del modello attualmente resta `Continuous` finché non viene modificato esplicitamente. La batteria non viene reimpostata tra due blackout dello stesso anno.

## Autonomia del sistema

In **Operating rules → System autonomy** puoi provare un blackout su un impianto off-grid o connesso alla rete. Scegli il carico totale o critico e l’anno di riferimento. Il tool propone l’anno di dimensionamento (di solito il quinto con profili di crescita e il primo con profilo ripetuto). Si possono scegliere solo anni con dispatch simulato per il metodo a 24 partenze.

### Giorno medio e 24 partenze

1. Per ciascuna taglia, il modello esegue il dispatch ordinario dell’anno scelto. Calcola il SOC medio della BESS dai valori a fine intervallo, includendo la riserva disponibile. Con stato continuo tiene conto anche della carica proveniente dagli anni precedenti.
2. Costruisce un giorno virtuale con la media del carico e della produzione FV per ciascun orario, mantenendo il passo di 15, 30 o 60 minuti. Applica il limite dell’inverter prima della media e considera la disponibilità in blackout del FV esistente.
3. Avvia 24 prove indipendenti, una a ogni ora dalle 00 alle 23. La rete è assente anche quando il progetto prevede disponibilità continua. Ogni prova parte dal medesimo SOC medio, può usare la riserva fino al limite tecnico di scarica e prosegue oltre mezzanotte con il carico e il FV del giorno medio. SOC e carburante residuo si conservano al cambio di giorno.
4. La prova termina alla prima domanda non soddisfatta o al raggiungimento di 24 ore. La dicitura **>24 h** indica che è stato coperto tutto l’intervallo di prova. Per la media queste partenze valgono 24 ore, quindi la media è un limite inferiore quando almeno una prova raggiunge il tetto.

Con **Minimum autonomy** a 0 h ottieni il solo indicatore. Impostando una soglia positiva, la durata minima delle 24 partenze deve raggiungerla per rendere ammissibile la taglia. Il **Level of Service** rimane un vincolo indipendente. Il giorno virtuale resta escluso dal dispatch annuale, dal BAU, dai consumi e dai flussi di cassa.

Disattiva **Include the diesel generator in the autonomy test** per escludere il diesel solo dalle prove. Se lo includi, il generatore parte spento con il carburante indicato a ogni nuova partenza. Si applicano i tempi di avvio, la resa dell’anno e le regole di ricarica del progetto, senza rifornimenti.

La Dashboard e il foglio **SYSTEM_AUTONOMY** dell’Excel globale mostrano minimo, media e condizioni della prova. **SYSTEM_AUTONOMY_24H** riporta le 24 partenze per ciascuna soluzione esportata.

### Prove off-grid con partenza manuale

I progetti off-grid mantengono anche i metodi precedenti, con ora di partenza, SOC iniziale e durata massima impostabili.

- **Typical day** seleziona il giorno reale con produzione FV specifica più vicina alla mediana giornaliera. In assenza di produzione FV usa il carico giornaliero mediano. A parità sceglie la prima data.
- **Specific date** usa una data completa del profilo.
- **Worst day for autonomy** cerca la durata più breve fra tutte le giornate complete dello stesso profilo per ciascuna taglia.

## Potenza della BESS e C-rate

In **Component sizes** puoi fissare la potenza AC complessiva degli inverter del nuovo FV nel campo facoltativo **Fixed PV inverter power**. Se lo lasci vuoto, resta il calcolo precedente. Se inserisci 100 kW AC, l’ottimizzatore può scegliere anche 130 kWp di pannelli. A ogni intervallo il modello applica il limite alla produzione del nuovo FV dopo il degrado e prima del dispatch. Il FV esistente conserva il proprio inverter. BAU e PCS della batteria restano indipendenti.

In **Energy** trovi il rapporto DC/AC e l’energia persa per clipping nel primo anno. Nel grafico del dispatch puoi selezionare **PV inverter clipping**. La voce 23 della BoQ usa i kW AC fissati quando acquisti nuovo FV. Moduli e strutture seguono i kWp. Se usi un unico costo installato per kWp, quel prezzo comprende già l’inverter.

La potenza della BESS segue sempre la capacità energetica moltiplicata per il C-rate. In **Component sizes** inserisci il C-rate e la capacità, oppure i limiti di capacità da ottimizzare. Il C-rate resta fisso durante ciascun calcolo. Con 200 kWh e 0,5 C la potenza è 100 kW.

La potenza del PCS viene mostrata come valore calcolato. I risultati, le modifiche manuali alle taglie, i costi per kW e le formule Excel seguono la stessa relazione. I vincoli di potenza e di riserva continuano a valere e possono richiedere più kWh al C-rate scelto.

I vecchi progetti con potenza indipendente conservano le precedenti impostazioni nel messaggio di aggiornamento e richiedono di inserire il C-rate. Il BAU mantiene le capacità fisiche fisse dell’impianto esistente, incluso il PCS.

## Taglie BAU e copertura temporale della riserva

Da **Component sizes → Reference equipment in the studied project → Edit BAU configuration** si modificano le capacità fisse del sistema di riferimento: FV in kWp, BESS in kWh, PCS, diesel e limite rete in kW. Il BAU viene solo simulato; i campi del progetto e gli intervalli di ottimizzazione restano separati. La tabella di riferimento e il pulsante sono visibili anche quando la conservazione delle taglie BAU è disattivata. Se la conservazione è attiva, le capacità di riferimento entrano nel calcolo delle apparecchiature esistenti secondo le regole già presenti.

Per il PCS del BAU, **Follow project** mantiene la precedente regola di potenza. **Independent** permette di inserire direttamente i kW del PCS BAU; **C-rate** usa un C-rate specifico del BAU. Queste due scelte non modificano il C-rate del progetto. Domanda, calendario blackout e regole operative condivise rimangono quelle dello studio.

Nei nuovi progetti la riserva FlexZa è disattivata. Se hai selezionato batteria e diesel, puoi attivarla in **Operating rules → Diesel startup → Enable the FLEXZA blackout reserve**. Il ritardo del generatore resta regolabile anche senza riserva.

In **Operating rules → Battery reserve during diesel startup**, **Critical-load time coverage** riproduce la sola funzione di `04_Rule_Based_Settings!G19` del riferimento `Microgrid_GA_Master(5).xlsx` (valore Excel 0,8, esposto nel sito come 80%). In Excel `G23 = PERCENTILE.INC(E7:E8766, G19) / durata_intervallo + potenza_extra`, `G24 = G23 × ritardo_avviamento / efficienza_scarica` e `G25 = G23`. La colonna E contiene energia critica per intervallo; Engreen usa potenza critica in kW. Per gli ingressi energetici, divide i kWh per la durata dell'intervallo. Come nel modello Engreen esistente, applica poi margine di carico e perdite di distribuzione; l'efficienza di scarica è la radice quadrata del rendimento complessivo BESS.

Il controllo ammette valori da 0 a 100, inclusi: 0 seleziona il minimo e 100 il massimo. `PERCENTILE.INC` ordina gli n valori e interpola linearmente al rango zero-based `(n − 1) × percentuale / 100`. Include gli intervalli a domanda critica zero e tutti gli intervalli dei profili selezionati dagli anni economici, ciascun profilo una volta sola. Intervalli uniformi di 15/30/60 minuti hanno uguale peso temporale; non si filtrano le sole ore di blackout. Il sito mostra anche le ore effettivamente sotto la soglia comprensiva del margine extra: campioni finiti e valori ripetuti possono dare una percentuale effettiva diversa dal percentile selezionato.

La potenza di progetto è il percentile critico più il margine extra; la riserva minima è quella potenza moltiplicata per il ritardo diesel e divisa per l'efficienza di scarica. Con ritardo zero, entrambi i requisiti di avviamento sono zero, come nel precedente modello Engreen. Non si accredita il FV nel dimensionamento della riserva. La riserva scelta dall'utente non viene aumentata automaticamente. La copertura temporale non è una frazione del picco né una garanzia sull'energia servita: cronologia del dispatch, SOC e limiti sull'energia critica non servita continuano a essere verificati separatamente. Le verifiche di riserva già disattivate rimangono consultive fino alla loro attivazione esplicita.

I progetti senza il nuovo parametro mantengono 100%, equivalente al precedente criterio del massimo carico critico. Le impostazioni esistenti non vengono sostituite con l'80% del file di riferimento. Esempio esclusivamente illustrativo: per `10, 10, 10, 10, 100 kW`, l'80° percentile è 28 kW; l'80% del massimo è 80 kW. Sul riferimento originale di 8.760 ore, l'80° percentile è 98,44 kW (7.008 ore sotto soglia), il massimo 237,6864 kW e la riserva minima a 10 minuti con efficienza di scarica 0,95 è 17,2701754386 kWh. L'Excel è usato esclusivamente come riferimento per questa funzione, senza trasferire il modello del Tool Sudafrica.

## Cosa puoi fare

| Attività | Funzioni disponibili |
| --- | --- |
| **Simulare un impianto** | Calcolo cronologico di produzione, accumulo, rete, diesel, domanda servita e domanda non coperta. |
| **Dimensionare i componenti** | Taglie fisse o da ottimizzare, limiti tecnici, passi di ricerca e vincoli di budget. Ricerca completa, ricerca rapida e algoritmo genetico secondo lo studio scelto. |
| **Confrontare più obiettivi** | Alternative Pareto per VAN, TIR, LCOE, servizio ed emissioni. Il punto rappresentativo non corrisponde necessariamente al massimo VAN; selezionare un'alternativa richiede un ricalcolo completo per la vista definitiva. |
| **Valutare il progetto rispetto al BAU** | Simulazione della situazione di riferimento e confronto di investimenti, costi, ricavi, NPV e IRR incrementali. |
| **Studiare i blackout** | Calendario importato oppure generazione casuale con quote giornaliere, settimanali o mensili e seme riproducibile. |
| **Impostare la riserva della batteria** | Ritardo di avviamento diesel in minuti, carichi critici, margine di potenza e confronto tra riserva scelta e fabbisogno calcolato. |
| **Costruire scenari e sensitivity** | Variazioni esplicite a partire da un progetto di riferimento, con confronto dei risultati. |
| **Sensitivity results** | In Compare results scegli due scenari e leggi le differenze tra le soluzioni visualizzate. Swap inverte il riferimento della sintesi. La tabella generale sottostante conserva il riferimento iniziale. Le energie coprono la vita dello studio e le differenze tra percentuali sono in punti percentuali. La scomposizione del valore attuale netto rispetto al BAU compare solo se i flussi attualizzati spiegano la differenza entro un centesimo. Taglie diverse e vincoli non rispettati vengono segnalati. |
| **Lavorare con Excel** | Importazione con anteprima, report completo con formule e BoQ, esportazione dedicata del dispatch. |

Il **BAU — Business as Usual** descrive la situazione con cui confrontare l'intervento. L'NPV rispetto al BAU misura la differenza tra il valore economico del progetto e quello del riferimento, simulati con lo stesso carico e calendario di blackout. La documentazione metodologica distingue i flussi finanziari dalla valorizzazione dell'energia non servita.

## Produzione FV senza connessione a PVGIS

In **Solar production** puoi usare PVGIS, caricare un profilo manuale o riprendere la produzione da un progetto. Le due opzioni locali funzionano anche quando il servizio PVGIS è indisponibile. Dopo aver caricato il profilo di domanda, scegli la fonte e verifica l’anteprima. **Apply solar profile** aggiorna i soli dati solari e conserva il carico, i prezzi, i blackout e le taglie. I risultati vanno ricalcolati.

- **Import or paste → Excel or CSV with dates** accetta Excel (.xlsx), CSV o TSV. **Download solar template** prepara le date del carico. Usa un’intestazione, l’inizio di ogni intervallo in ora locale e una colonna di produzione. Puoi indicare il nome del profilo per associare curve diverse.
- **Import or paste → Paste one column** accetta una colonna copiata da Excel senza intestazione, dal primo all’ultimo intervallo in ordine cronologico. Inserisci gli zeri notturni. Per un anno ordinario a passo orario servono 8.760 valori. Se i calendari dei carichi differiscono, usa un file con le date.
- **Reuse a project** importa solo i dati FV da un progetto salvato nel browser o da un JSON di progetto o di risultati Engreen. Verifica sito, orientamento e fuso orario. Per usare un anno diverso scegli esplicitamente la corrispondenza per mese, giorno e ora locale. Non si aggiungono date mancanti e non si spostano i dati per compensare il 29 febbraio.

Puoi inserire il fattore AC in kW/kWp da 0 a 1, la potenza media AC in kW con la potenza nominale di riferimento in kWp oppure l’irraggiamento in W/m² con il performance ratio in percentuale. Per esempio, 6 kW prodotti da 10 kWp corrispondono a un fattore 0,6. Il modello applica il fattore alla taglia di ogni candidato. Una serie incompleta o incompatibile viene rifiutata prima di modificare il progetto.

## Profili a 15, 30 o 60 minuti

Il calendario è definito dalla durata degli intervalli e dalle date fornite.

| Durata dell'intervallo | Intervalli in un anno ordinario | Intervalli in un anno bisestile |
| --- | ---: | ---: |
| 60 minuti | 8.760 | 8.784 |
| 30 minuti | 17.520 | 17.568 |
| 15 minuti | 35.040 | 35.136 |

Per ogni intervallo puoi fornire la **potenza media in kW** oppure l'**energia in kWh**. Per esempio, 100 kW medi per 15 minuti corrispondono a 25 kWh. Se entrambe le colonne sono compilate, devono essere coerenti.

Se hai già il profilo in Excel, importalo direttamente: il file fornisce date e consumi. **Create a profile manually** è un'opzione separata per creare una tabella con le sole date e compilare successivamente i valori di consumo.

Tutti i profili di uno stesso progetto usano la medesima durata dell'intervallo. Correggere una data o modificare il passo dichiarato non ricampiona automaticamente i dati. Nei grafici molto estesi la visualizzazione conserva gli estremi delle finestre temporali; calcoli ed esportazioni mantengono tutti gli intervalli.

## Crescita della minigrid e utenti collegati

Per usare il percorso di crescita, seleziona **Up to five years of demand growth** già in **Project setup**, quindi apri **Load profiles**. Quick e Standard usano l’anno 5 per la prima selezione. Fornisci almeno gli anni 1 e 5; gli anni 2–4 sono facoltativi e, se mancanti, vengono interpolati. Dal sesto anno il carico dell'anno 5 si ripete, salvo crescita aggiuntiva espressamente scelta. Il percorso **One annual profile, repeated** evita interamente questi passaggi.

Nella prima selezione di **Quick** e **Standard**, il BAU usa lo stesso profilo e calendario del progetto. Il modello proietta le condizioni operative ed economiche dell’anno di riferimento sulla vita economica, includendo investimento iniziale, sostituzioni e valore residuo. I ricavi una tantum degli allacci entrano nella valutazione sul calendario di progetto. Le taglie selezionate restano fisse dal primo anno. Domanda, tariffe e tassi possono variare di anno in anno e cambiare la graduatoria.

L'analisi finanziaria comprende costi preliminari o BoQ, contributi, ricavi, flussi annuali e indicatori economici.

**LCOE FV + BESS** divide i costi diretti attualizzati di FV, batteria e convertitore per i kWh FV attualizzati al netto dei tagli. Il numeratore comprende investimento prima dei contributi, manutenzione, sostituzioni e detrazione del valore residuo. Sono esclusi rete, diesel e ricavi. L’energia FV esportata e quella immagazzinata sono conteggiate alla produzione. La scarica non si somma di nuovo. Senza produzione utile l’indicatore è indisponibile.

- In **Demand categories** puoi incollare tabelle oppure importare il foglio **Output for BusPlan**. L’anteprima legge gli anni in H41:L42, i kWh annui in H44:L69 e gli utenti attivi in H72:L97. Verifica i totali con le righe 70 e 98 e confronta l’ultimo conteggio con U33, se numerico. Per file con formule occorre una copia ricalcolata e salvata in Excel.
- Il profilo cronologico è il totale della comunità. I kWh di categoria determinano le quote con cui ripartire i kWh effettivamente erogati. Questa ripartizione è una stima se le interruzioni colpiscono le categorie in modo diverso. Le giornate tipo e i consumi annui da soli non definiscono il calendario.
- La quota di allaccio si applica agli incrementi netti positivi. Inserisci gli utenti già collegati all’apertura per evitare di fatturare di nuovo gli allacci esistenti. I conteggi da soli non rivelano disconnessioni e subentri nello stesso periodo.
- In **Prices and revenues** il moltiplicatore di vendita agisce sulla tariffa base di ciascun anno indipendentemente da inflazione, acquisti di rete e costi di allaccio. Per mantenere una maggiorazione del 20% usa 1,20 in ogni anno interessato.
- In **Operating rules** attiva il livello di servizio e scegli un periodo. **Average** calcola la percentuale come ore con domanda interamente servita divise per ore di domanda. Una settimana all’89% viene segnalata in **Warnings**. Una media del 95% soddisfa la soglia del 90%. La scelta **Each period** richiede il rispetto della soglia in ogni periodo e la simulazione di tutti gli anni. I periodi senza domanda sono esclusi.
- Il limite di energia critica non servita (ENS) è facoltativo. Seleziona i carichi critici e abilita **Limit unserved critical energy (ENS)** a 0% per richiederne la copertura integrale. Il limite sull’energia totale è indipendente. Entrambi partono disattivati nei nuovi progetti.
- Con **Diesel start threshold** la richiesta minima di avvio è la potenza nominale del generatore per la percentuale inserita. Un diesel da 100 kW impostato al 30% può avviarsi da 30 kW e, una volta acceso, può scendere sotto i 30 kW. Il valore iniziale 0% lascia invariata la logica di avvio.
- In **Operating rules → Simulation years** la stima rapida di un progetto di 20 anni simula gli anni da 1 a 5 e il 20. Il degrado FV composto comincia nel secondo anno. Per gli anni 6–19 la produzione FV e i flussi di accumulo, esportazione e taglio sono interpolati tra gli anni 5 e 20. La variazione del fabbisogno residuo viene ripartita tra rete e diesel nelle proporzioni dell’anno 5, entro i limiti annuali di capacità. Se entrambi sono a zero, si usa la ripartizione dell’ultimo anno simulato, se disponibile. Il BAU segue lo stesso metodo con le proprie quote. Ogni anno ha prezzi e flussi di cassa propri. Gli anni stimati hanno ore di servizio interpolate e nessun dettaglio settimanale o orario inventato.
- In modalità continua lo stato finale dell’anno 5 è lo stato iniziale dell’ultimo anno simulato. In presenza di crescita della domanda dopo il quinto anno, la crescita composta determina l’ultimo anno e i flussi intermedi restano stime lineari. Per verificare il servizio di ogni periodo, riserva a inizio blackout di rete, profili diversi dopo il quinto anno o un cambio di dispatch successivo, scegliere la simulazione di tutti gli anni.
- In **Operating rules → Dispatch priority** trascina le fonti o usa i pulsanti per cambiare l’ordine in rete e durante il funzionamento del diesel. Il FV serve il carico per primo. Puoi bloccare l’ordine corrente del BAU prima di cambiare il progetto e impostare un secondo ordine da un anno a scelta. Il cambio programmato riguarda solo il progetto.
- **Warnings** confronta alternative a parità di taglie e calendario. Puoi mantenere la strategia o salvare il caso corrente e ricalcolare una variante con taglie fisse dall’anno scelto. Se hai già impostato un cambio, il confronto riguarda solo la priorità iniziale.
- Nei progetti esistenti con tariffe dettagliate puoi mantenere il metodo salvato.
- Imposta il WACC annuo in **Financial assumptions**. Il PBP attualizzato è il primo fine anno con flusso finanziario cumulato attualizzato rispetto al BAU pari o superiore a zero, quando esiste un esborso incrementale iniziale. Il VAN economico comprende anche il valore assegnato all’energia non servita.

## O&M e sostituzioni per componente

Imposta prima i costi base in **Costs & funding → Operation & lifecycle costs**. Soltanto dopo apri **Yearly financial adjustments → Annual financial and lifecycle factors**. Nella tabella **O&M and replacement factors**, una casella vuota usa il valore della riga **Default**. Un valore specifico lo sostituisce. Con **1,03** aumenti il costo base del 3%, con **0** lo azzeri. Usa **By year** per variare i fattori di un componente nel tempo e **Use defaults** per ripristinarli entrambi. Le sostituzioni incidono solo negli anni previsti.

Progetto e BAU applicano gli stessi fattori ai rispettivi costi. In **ADV itemized** il monitoraggio segue il fattore FV e le riparazioni seguono la quota di costo di ciascun componente. Personale, fatturazione e riparazioni non attribuite usano **Default**. Il CAPEX iniziale resta invariato. I progetti esistenti mantengono i fattori già impostati.

## Fronte Pareto, massimo VAN e budget

Con **Optimize → Multi-objective** puoi scegliere due o tre obiettivi tra VAN, TIR, LCOE FV+BESS, energia servita ed emissioni. La configurazione mostrata inizialmente è un **punto rappresentativo di compromesso**, non necessariamente quello con VAN massimo o TIR massimo. I punti del fronte conservano i KPI della ricerca di dimensionamento; per risultati energetici e finanziari definitivi occorre **ricalcolare il dispatch completo** della configurazione scelta.

I budget, se impostati, sono **tetti massimi e non obiettivi di spesa**. Il modello non installa automaticamente tutto il FV e tutta la BESS acquistabili: l'investimento aggiuntivo deve migliorare l'obiettivo selezionato. Con un budget attivo, Engreen esegue di default solo l’ottimizzazione entro il limite. Per aggiungere il confronto, seleziona **Also run without budget** sotto gli importi in **Investment budget**. La seconda ricerca rimuove il limite di spesa e mantiene invariati i vincoli tecnici e il calendario dei blackout. La scelta vale per il singolo scenario ed è indipendente dal confronto con il BAU. Il vincolo separato FV/BESS usa i rispettivi costi lordi selezionati, compreso il PCS lato BESS.

La griglia di ricerca usa passi di taglia espliciti. L’algoritmo genetico può arrestarsi al limite di simulazioni prima del numero di generazioni previsto. Per una verifica esaustiva sul calendario di progetto usa **Detailed** con **Complete search**, entro i limiti della griglia.

## Comporre il CAPEX

Apri **Costs & funding → Investment costs** e usa **Add cost item** per inserire ogni voce. Il **CAPEX lordo** è la somma dei costi base e delle righe attive. Per comporlo interamente da zero, imposta a zero i prezzi base. Togli la spunta a **Use** per escludere una voce conservandone i dati.

- **Fixed** moltiplica quantità e prezzo. Per un importo unico lascia la quantità a 1.
- **Per unit** moltiplica il prezzo per la nuova capacità del componente selezionato. Il calcolo si aggiorna per ogni taglia valutata.
- **Percent** applica la percentuale ai costi base e alle voci fisse e unitarie del progetto o del componente scelto. Tutte le percentuali escludono le altre righe percentuali.

Le nuove voci usano la valuta di calcolo del progetto. Il dettaglio è disponibile nel **Business Plan** e nel foglio **CAPEX lines** dell’Excel completo. Passando al BoQ dettagliato, le voci preliminari restano salvate e vengono escluse dal calcolo.

## Costi e ricavi in valute diverse

Puoi inserire, per esempio, il costo del FV in **EUR**, i ricavi in **valuta locale** e scegliere una valuta per presentare i risultati.

La configurazione distingue tre elementi:

- **Valuta di calcolo:** la **Calculation currency** scelta in **Project setup**, comune al progetto, al BAU e ai confronti di budget.
- **Valute degli input:** in **Prices & funding → Currencies and exchange rates**, apri **My purchases or revenues use different currencies** e assegna una valuta alle categorie interessate.
- **Valuta dei risultati:** scegli **Show economic results in** per dashboard, confronti e output Excel.

I cambi degli input si inseriscono come **1 unità della valuta di origine = X unità della valuta di calcolo**, indicando data e fonte. Il motore converte gli importi una volta, dopo aver applicato le variazioni di scenario. Il report Excel conserva le assunzioni nel foglio **Currency assumptions**.

Cambiare una sigla di valuta mantiene i numeri inseriti: occorre quindi rivedere importi e cambi associati. I tassi sono assunzioni costanti per l'intero studio. La valuta dei risultati modifica gli importi monetari; energia, potenze, percentuali e IRR restano invariati.

## BoQ facoltativa in due valute

Attiva la BoQ in **Project setup**. Le modifiche successive alla copia non cambiano il CAPEX. Ripeti **Retrieve from BoQ** per sostituire le righe importate, mantenendo le aggiunte manuali.

Nel foglio acquisti le quantità servono al preventivo. Dopo la copia, la simulazione usa le taglie nuove per moduli, strutture e inverter (kWp), batterie (kWh) e generatore (kW divisi per il fattore di potenza). Inserisci il PCS nel prezzo della batteria oppure come voce manuale per kW. I costi fissi seguono le quantità indicate e le percentuali si ricalcolano sulle rispettive basi. Le voci manuali restano fuori dalle basi delle percentuali del workbook.

1. In **Details** verifica titolo e località. Scegli due valute diverse con codici di tre lettere. Inserisci un cambio positivo indicando quante unità della seconda valuta corrispondono a una della prima, ad esempio quanti ZAR per 1 EUR.
2. Inserisci le quantità oppure usa **Copy equipment sizes** quando disponibile. Il pulsante copia le nuove taglie dal risultato selezionato o dai valori fissi disponibili, escludendo gli impianti esistenti mantenuti. Verifica FV (kW), batterie (kWh) e generatore (kVA). Puoi modificare separatamente le quantità di moduli, strutture e inverter.
3. Compila le sezioni con i prezzi unitari nella valuta di riferimento. **Se non hai un costo, inserisci 0.** La voce resterà nel file. Se cambi valuta, reimposta il cambio e ricontrolla i prezzi già inseriti, che rimangono invariati.
4. In **Review** verifica subtotali e totale nelle due valute e seleziona **Download BoQ Excel**. Le formule aggiornano i totali anche se modifichi quantità, prezzi o cambio in Excel.

## Salvataggi ed esportazioni

**Il salvataggio è manuale.** Scegli **Save as…**, inserisci il nome e conferma con **Save**. Ogni conferma crea una copia nel browser, anche se usi un nome già presente. Aprire, modificare, simulare o chiudere un progetto non crea versioni. Per conservare modifiche successive ripeti **Save as…**. Le versioni e le vecchie bozze restano accessibili in **Open saved project**.

In **Open saved project** usa **Delete** accanto a una versione oppure **Select multiple** per eliminarne più di una. Verifica nomi e date prima di confermare. **Undo** ripristina l’ultima selezione eliminata finché resti nell’elenco e non esegui un’altra eliminazione. Per rimuovere una vecchia bozza torna prima alla **Home**. Le altre versioni e i file scaricati restano disponibili.

Per conservare una copia trasferibile o continuare su un altro dispositivo, usa **Download project** e importa successivamente il file JSON. Il repository GitHub contiene il sorgente dell'applicazione; i progetti, i profili caricati e i risultati del browser non vi vengono sincronizzati automaticamente.

| Esportazione | Contenuto |
| --- | --- |
| **Download project** | Progetto JSON con input, eventuali risultati e stato del lavoro. |
| **Download run JSON** | Dati della simulazione o ottimizzazione salvata. |
| **Export cash flows to Excel** | Flussi di cassa, ipotesi e dettagli annuali dello scenario. Solo operazioni aritmetiche, riferimenti, SUM, MAX e IF. Per variazioni che cambiano il dispatch occorre ripetere la simulazione. |
| **Download all Pareto designs (.zip)** | Disponibile sul fronte e in Export se lo scenario ha almeno un punto Pareto ammissibile. Global_results.xlsx contiene il confronto e i candidati. Ogni cartella, ad esempio N1_P001, corrisponde al codice nel foglio PARETO_FRONT. Contiene un report con dashboard, bilanci energetici, costi, flussi di cassa e gli eventuali prospetti avanzati, più un Excel di dispatch per anno simulato. Il confronto include anche le configurazioni manuali e diagnostiche, per le quali non vengono create cartelle. |
| **Global results · FlexZA (.xlsx)** | Scenario selezionato con dashboard, confronto Pareto, candidati, cronologia e ipotesi. Ogni soluzione ha il dispatch del primo anno e i flussi economici sull’intero calendario. Il foglio CANDIDATES distingue preselezione e verifica pluriennale. Per un progetto salvato prima di questa funzione sono disponibili solo le soluzioni conservate nel file. Ripeti il calcolo per registrare i candidati. |
| **Combined annual report** | Report annuale dello scenario selezionato con energia, investimento e flussi di cassa collegati. Le stime sono contrassegnate e usano formule lineari. |
| **Energy only** | Flussi energetici e servizio di progetto e BAU, se presente. |
| **Financial only** | Flussi di cassa e ipotesi finanziarie. Gli IRR riportano i risultati del motore e richiedono un nuovo calcolo dopo modifiche. |
| **BoQ only** | Quantità, prezzi, subtotali e CAPEX. Con i costi preliminari diventa **CAPEX only**. |
| **BoQ workbook in two currencies** | Computo separato con tutte le voci, anche a zero, e i totali affiancati nelle due valute. |
| **Detailed Excel with interval formulas** | Confronto fra scenari e formule per intervallo quando tutti gli intervalli simulati sono disponibili in memoria e lo studio non usa stime. |
| **Download dispatch Excel (.xlsx)** | Tutti gli intervalli del caso selezionato, organizzati per anno economico, con colonne numeriche, unità, filtri, impostazioni di stampa e guida ai campi. |

Lo ZIP Pareto usa il calendario dello scenario e gli stati iniziali di ogni soluzione, anche con batteria in modalità continua. Le taglie e la selezione sul sito restano invariate. Per Quick il fronte rimane quello della preselezione e i flussi esportati vengono calcolati sull’intero orizzonte. Gli anni stimati rimangono nel riepilogo annuale. La creazione può richiedere diversi minuti. Per archivi di 4 GB o più, scarica le singole soluzioni separatamente.

La soglia di 100.000 intervalli complessivi, inclusi scenari, varianti e BAU, regola la memoria usata dal browser. Oltre questa soglia si carica il dettaglio di un anno alla volta. Restano disponibili tutti i report annuali e uno ZIP per lo scenario selezionato con il riepilogo e un Excel di dispatch per ciascun anno simulato. Gli anni stimati hanno valori annuali e nessun intervallo sintetico.

## Stato delle modifiche in corso

Il codice del ramo principale contiene già la distinzione tra i pathway annuali, l'ordine **valori economici base → moltiplicatori**, e la correzione della riserva BESS protetta dopo l'avvio del diesel. La nuova esperienza Pareto con grafico aperto e doppio clic e l'export finanziario Excel con verifica aggiuntiva sono in **pull request separate**; finché non vengono integrate non vanno confuse con le funzionalità già pubblicate nel ramo principale.

## Assunzioni e limiti del modello

- **Configurazione FV:** il modello rappresenta un singolo FV aggregato, con una configurazione di orientamento e inclinazione e un profilo di produzione. La priorità di dispatch si modifica in **Operating rules**.
- **Risoluzione temporale:** carico e produzione sono considerati costanti all'interno di ciascun intervallo. L'avviamento diesel viene suddiviso nelle sue fasi effettive; il modello non certifica la continuità elettrica a livello di frazioni di secondo.
- **Ottimizzazione:** ricerca rapida e algoritmo genetico esplorano un insieme di soluzioni senza dimostrare l'ottimo globale. La ricerca completa verifica la griglia discreta consentita, entro i limiti indicati. Un fronte Pareto mostra compromessi tra gli obiettivi scelti.
- **Dati e calendario:** i risultati dipendono dai profili e dalle assunzioni inserite. Annualizzare un campione breve non equivale a verificare la continuità del servizio su un anno cronologico completo.
- **Tempi di calcolo:** la prima operazione carica il motore Python nel browser. La durata delle simulazioni dipende da intervalli, anni e candidati; il caricamento iniziale e il recupero dei dati esterni richiedono Internet.

## Documentazione

- [Metodologia, formule e convenzioni del modello](public/README_EN.md)
- [Verifiche della versione 20](docs/validation-v20.md)
- [Guida al caricamento del sorgente su GitHub dal browser](docs/github-browser.md)
- [Workbook distribuito con l'applicazione](public/Engreen_Master.xlsx)

## Per chi sviluppa o verifica il codice

### Struttura del repository

| Percorso | Contenuto |
| --- | --- |
| `app/` | Interfaccia React/TypeScript, percorsi, validazioni e risultati. |
| `app/api/` | Servizi per recuperare produzione PVGIS e tassi di cambio. |
| `public/model.py` | Motore energetico, economico e di ottimizzazione. |
| `public/compute-worker.js` | Esecuzione del motore Python nel browser tramite Pyodide. |
| `public/project_io.py`, `public/reference_master.py` | Lettura dei file e corrispondenza tra input importati e modello. |
| `public/currency_inputs.py`, `app/currency-inputs.ts` | Conversioni monetarie e presentazione dei risultati. |
| `public/reports.py`, `public/dispatch_report.py` | Report Excel e dispatch formattato. |
| `public/system_config.py`, `app/system-options.ts` | Regole sui componenti e sugli input utilizzati. |
| `tests/` | Test JavaScript/TypeScript e Python. |
| `scripts/`, `worker/` | Avvio, compilazione e supporto dell'ambiente di hosting. |

### Avvio locale

Usare **Node.js 24**, la versione principale impiegata nelle verifiche.

```bash
npm ci
npm run dev
```

Aprire l'indirizzo restituito dal comando. Per compilare:

```bash
npm run build
```

### Verifiche locali

I controlli locali corrispondono alle verifiche principali del flusso **Validate Engreen** su GitHub Actions.

Controllo TypeScript e test dell'interfaccia e dei suoi moduli:

```bash
npx tsc --noEmit
node --test tests/*.test.mjs
```

Per i test Python è stato utilizzato **Python 3.12** con **openpyxl** disponibile nell'ambiente. Alcuni test eseguono anche Node per controllare il passaggio dei dati tra interfaccia e motore.

```bash
python -m unittest discover -s tests -p 'test_*.py'
```

### GitHub e pubblicazione del sito

GitHub Pages pubblica il contenuto del ramo `gh-pages`. Dopo un aggiornamento di `main`, il flusso **Publish Engreen Pages** attende il successo di **Validate Engreen**, compila la versione verificata e controlla il rilascio pubblico.

Il motore di calcolo viene eseguito nel browser. PVGIS e i cambi BCE usano i servizi del **Cloudflare Worker** su Sites. Il rilascio conserva l’indirizzo configurato in `api-origin.json`. Le modifiche ai servizi richiedono una pubblicazione separata su Sites. Consulta la [procedura di rilascio](docs/pages-release.md).
