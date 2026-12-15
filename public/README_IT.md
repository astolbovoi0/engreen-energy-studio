# Engreen — istruzioni e metodologia

## Guida iniziale, costi e importazione utenti

Dopo **New project**, la guida presenta le decisioni principali. **Skip guide** e **Continue to project setup** portano entrambi alla configurazione. I progetti salvati o importati si aprono direttamente. La nota **Model assumption** descrive il calcolo applicato alle scelte correnti. Per i progetti con crescita e durata superiore a sei anni, l’opzione in **Operating rules** permette di stimare i bilanci intermedi. Il calcolo dei flussi di cassa resta annuale. La stima tiene conto delle ore in cui il diesel è effettivamente disponibile, escludendo l’attesa e l’avvio durante le interruzioni.

- **Standalone BoQ** usa prezzi installati per componente e costi manuali. La BoQ acquisti rimane facoltativa e indipendente.
- **Import additional costs** mantiene i prezzi installati di FV, BESS, PCS, generatore e rete. Il tool mostra automaticamente gli extra della BoQ in **Investment costs**. Controlla se progettazione, opere, trasporto e imposte sono già compresi nei preventivi.
- **Full BoQ** usa i prezzi unitari di **BoQ workbook** oppure le tariffe della schermata **Detailed BoQ**. Per ogni taglia il modello ricalcola i costi della nuova capacità. Per esempio, a 500 €/kWp, 100 kWp costano 50.000 € e 150 kWp costano 75.000 €. Un onorario fisso resta invariato.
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
- Nello spazio scenari, il sito salva una versione locale prima di modificare, aggiungere o rimuovere uno scenario e prima di cambiare modalità di studio. Puoi riaprirla da **Open saved project**. Le modifiche consecutive allo stesso scenario condividono il salvataggio iniziale. Dopo modifiche agli input, ricalcola prima di esportare i risultati. I nomi dei file includono progetto, data e ora, oltre allo scenario quando applicabile.

## Definire il sistema prima degli input

In Project setup si sceglie Grid connected oppure Off-grid e si selezionano Solar PV, Battery storage (BESS) e Diesel generator. Nei nuovi progetti le tre tecnologie sono inizialmente non selezionate: la rete dipende dalla scelta Grid connected. Componenti esclusi non richiedono taglie, combustibile, rendimenti o prezzi. La potenza del BESS di progetto deriva dalla capacità e dal C-rate. Il BAU può mantenere la potenza del PCS esistente. Il BAU, se abilitato, ha selezioni proprie e può contenere un diesel assente nel progetto.

I dettagli opzionali sono: Demand categories, Additional annual revenue, Export electricity to the grid, Distribution network and connections, Additional project costs ed Emissions assessment. Senza categorie viene usato il solo carico totale: non si inventano utenti o quote. Senza ricavi aggiuntivi il relativo pagamento annuo è zero. Senza export non si chiedono tariffa di vendita e limite di immissione, e l'energia non esportabile viene accumulata nei limiti disponibili o tagliata. Senza rete di distribuzione il carico è valutato al punto di connessione, senza perdite o costi di distribuzione aggiuntivi. Additional project costs attiva le voci dettagliate ADV; i costi di FV, BESS e diesel selezionati restano sempre richiesti. Le voci di un componente attivo già comprese in un preventivo possono essere poste esplicitamente a zero.

Le scelte filtrano pagine, parametri, colonne dei profili, prezzi BoQ, variabili degli scenari e controlli obbligatori. Gli errori comuni a tutti gli anni sono mostrati una sola volta; i valori annuali effettivamente diversi mantengono controlli separati. L'ordine di dispatch mostra solo le risorse incluse; il FV serve sempre prima il carico. A rete assente la batteria precede il diesel, se presenti e disponibili.

Il file pubblico system_options.json dichiara tutte le corrispondenze tra selezioni, parametri e voci BoQ. Il sito e system_config.py leggono le stesse regole. I valori inseriti sono conservati nell'editor quando si deseleziona un componente; la copia usata dal calcolo azzera taglie, range, costi e contributi esclusi, con valori neutri soltanto nei denominatori inutilizzati. Una sensitivity o una modifica manuale non può riattivare di nascosto un componente escluso: occorre selezionarlo in Project setup. La voce BMS a corpo è applicata soltanto a una batteria di taglia positiva nei progetti con selezione esplicita.

L'Excel esportato include System setup con le stesse selezioni. Dopo averle modificate occorre rilanciare il calcolo; non basta cambiare una casella per creare nuovi risultati. Gli input neutri degli elementi esclusi sono visibili nel report. Il JSON del progetto conserva invece anche i valori inattivi dell'editor. I progetti precedenti senza selezioni mantengono la logica originaria nel motore; quando importati sul sito conservano i dettagli economici esistenti e propongono i componenti in base alle taglie/range già dichiarati, da ricontrollare nella prima pagina.

## Ripetere un giorno o un profilo breve

In Load profiles si può importare anche un solo giorno: 24 righe orarie, 48 righe da 30 minuti o 96 righe da 15 minuti. Sono accettati anche pattern composti da più giorni interi. Set template to one day imposta la lunghezza del template in base al passo scelto. L'importazione CSV supporta anche una singola colonna load_kW o load_kWh.

Repeat a day or short profile consente di scegliere il profilo, la data iniziale e One full year oppure Custom number of days (da 1 a 366 giorni). La data è letta dai timestamp forniti oppure deve essere inserita esplicitamente. Se i timestamp originali sono presenti, devono essere tutti consecutivi; non si correggono buchi o duplicati ripetendoli. Se sono tutti assenti, vengono costruiti dalla data scelta e dal passo temporale. Il carico deve essere compilato in tutte le righe e kW/kWh, se entrambi presenti, devono essere coerenti.

Il numero di righe generato è giorni × 24 / passo_in_ore. La riga sorgente è indice_intervallo modulo numero_righe_pattern. Si copiano i valori di potenza o di energia dell'intervallo: non si moltiplicano i kW. L'ultimo ciclo può essere troncato per raggiungere esattamente il periodo richiesto. Un anno completo segue il calendario dalla data iniziale e contiene 8.760 oppure 8.784 ore. L'avvio il 29 febbraio richiede un'altra data per la modalità anno completo.

Load and priority load only ripete soltanto carico totale e prioritario: FV, disponibilità rete e prezzi vengono lasciati da completare. All supplied columns ripete anche le altre colonne presenti; un giorno FV ripetuto non rappresenta la stagionalità. Per una serie FV annuale stagionale, richiedere PVGIS dopo l'espansione del carico. I blackout casuali sono generati sul calendario espanso durante il run.

Il SOC finale di ogni intervallo passa a quello successivo, anche tra due copie del giorno. Non viene reimpostato a ogni mezzanotte. La simulazione utilizza tutte le righe espanse, mentre il Business Plan usa gli stessi anni e le stesse assegnazioni dei profili in Years. Per periodi personalizzati inferiori all'anno occorre confermare esplicitamente l'annualizzazione: energia e costi variabili annuali = totali simulati × 8760 / ore_simulate. Per un anno completo il fattore è 1. Non si applica una seconda moltiplicazione per il numero di copie.

Il controllo Annual profile check è sempre visibile e confronta le ore effettive (righe × passo) con 8.760. Un profilo più breve mostra Short profile — recheck or repeat. Un anno bisestile completo da 8.784 ore viene identificato separatamente. Anche con 8.760 ore, buchi o timestamp duplicati impediscono l'indicazione di anno completo. Un campione annualizzato resta segnalato come campione: non diventa un anno misurato. Dopo la ripetizione si vedono sia le ore del pattern originale sia quelle generate.

Il pattern originale viene conservato nel progetto e nel foglio Profile patterns dell'Excel esportato; le righe effettivamente usate sono in Profiles. Methodology conserva durata, data, colonne ripetute e fattore annuale. Ripetere nuovamente usa il pattern originale, non le righe già espanse. Restore original pattern ripristina l'originale e la precedente modalità temporale; eventuali modifiche alle righe espanse vengono sostituite. Un nuovo upload di profili sostituisce il dataset e le precedenti registrazioni di ripetizione.

## Percorso guidato e dati obbligatori

Back e Continue accompagnano la compilazione. Continue controlla i dati della pagina; anche i collegamenti diretti alle pagine successive controllano i passaggi precedenti. Go to field apre la pagina corretta, la categoria annuale o il gruppo di 100 righe del profilo, e porta il cursore al campo. È sempre possibile tornare indietro. I passaggi PV, BAU, rete e GA dipendono dal sistema e dal tipo di studio.

Un campo vuoto non significa zero. Nei nuovi progetti carico, posizione, prezzi, taglie e limiti di spesa non ricevono valori impliciti. Per un componente assente basta non selezionarlo in Project setup; per escludere una singola voce di costo attiva occorre inserire 0 esplicitamente. Nei budget occorre scegliere None (nessun limite), Separate o Shared; gli importi richiesti dipendono dalla scelta. I prezzi BoQ iniziali ADV non vengono applicati al nuovo progetto. I file importati conservano i valori forniti.

Gli unici default offerti per un dato mancante sono: intervallo di 1 ora, rendimento round-trip BESS del 90%, SOC iniziale del 50% e C-rate di 0,5. L'utente deve premere Use default sul singolo campo; non avviene alcuna compilazione automatica. Il rendimento è mostrato in percentuale sul sito e conservato come frazione nel motore (90% = 0,90). Le accettazioni sono registrate nel JSON e nelle fonti del report Excel, con data e ora. Gli altri parametri operativi già visibili devono essere verificati nella revisione finale e non vengono proposti come sostituti dei dati mancanti.

Per PVGIS la posizione e lo scostamento UTC sono obbligatori solo quando si richiede la serie alla fonte. Se il profilo produttivo è già stato fornito, la posizione non è richiesta per il calcolo. Nessun PR aggiuntivo viene applicato alla produzione AC recuperata.

Review & run raccoglie le scelte. Check all inputs controlla anche gli input attivati dai singoli scenari e richiama la validazione del motore condiviso. Una modifica invalida la conferma precedente. Dopo il controllo l'utente conferma le assunzioni e avvia la simulazione oppure l'ottimizzazione. Le verifiche preliminari non eseguono l'ottimizzazione.

Campi matematicamente inutilizzati vengono trasmessi al motore con valori neutri dichiarati: range non usati a zero, taglie BAU disabilitate a zero, rete off-grid a zero; prezzi costanti non usati con tariffa da profilo a zero; parametri BESS senza batteria con rendimento e C-rate pari a 1 e SOC 100%; diesel assente con costo 0 e rendimento 1; tariffe retail senza vendita retail a zero. Questi valori non costituiscono ipotesi per un componente attivo. Il progetto originale non viene modificato. I campi attivi e le variabili richieste dagli scenari devono sempre essere compilati.

## Come si usa

Il sito è il punto principale per inserire tutti i parametri, simulare e ottimizzare. Il file Excel è un report facoltativo con input, formule native e risultati. I file di progetto JSON permettono di conservare e trasferire l'intero caso. I salvataggi nel browser restano in quel browser: per conservare una copia indipendente scaricare il JSON.

In **Open saved project** usa **Delete** accanto a una versione oppure **Select multiple** per eliminarne più di una. Verifica nomi e date prima di confermare. **Undo** ripristina l’ultima selezione eliminata finché resti nell’elenco e non esegui un’altra eliminazione. Per rimuovere la bozza attiva torna prima alla **Home**. Le altre versioni e i file scaricati restano disponibili.

1. In Project scegliere sistema con rete o off-grid, orizzonte economico e durata degli intervalli in ore: 1 = 60 minuti, 0,5 = 30 minuti, 0,25 = 15 minuti.
2. Scegliere Use my sizes per simulare taglie proprie, oppure Optimize sizes per cercare le taglie nei range. In Components si inseriscono taglie fisse, intervalli, O&M, grant, replacement e residual value.
3. In Load profiles caricare un file, incollare una tabella o creare intervalli vuoti e compilarli. La generazione crea soltanto i timestamp: nessun consumo viene inventato. L'importazione da file sostituisce il dataset; nuovi profili creati o incollati vengono aggiunti con un nome distinto.
4. Scegliere in **Project setup** tra **One annual profile, repeated** e **Up to five years of demand growth**. Compilare solo il percorso selezionato, quindi Supply, Scenarios e i costi pertinenti. Il BoQ dettagliato resta facoltativo e i relativi prezzi, se richiesti, devono essere inseriti esplicitamente.
5. In Review & run eseguire Check all inputs, confermare le assunzioni ed eseguire il calcolo. Le tre viste risultanti sono Energy, Business Plan e BoQ.
6. In Energy confrontare Suggested e Selected. Modificare anche una sola taglia Selected avvia una simulazione a taglie fisse e aggiorna tutte e tre le viste; non ripete l'ottimizzazione. Restano visibili violazioni di budget e continuità. Confermare il progetto scelto.
7. Modificare titolo, colori e finestra dei grafici e scaricarli in JPEG. Esportare tutto il dispatch in CSV o il report Excel con formule se necessario.

## Quale percorso annuale scegliere?

In **Project setup** sono disponibili due scelte indipendenti dalla vita economica: **One annual profile, repeated** utilizza un solo anno completo di carico per tutti gli anni economici e usa l’anno 1 per la prima selezione in Quick e Standard; **Up to five years of demand growth** richiede i profili degli anni 1 e 5, può interpolare gli anni 2–4 e usa l’anno 5 per la prima selezione in Quick e Standard. La stima facoltativa degli anni 6–19 compare soltanto se pertinente al percorso di crescita e viene abilitata esplicitamente.

Lo stato **Repeat initial state** reimposta il SOC e il generatore solo tra anni economici, come per un anno rappresentativo ripetuto in FlexZa. **Continuous** riporta il SOC finale da un anno al successivo. Il default corrente del motore rimane Continuous: non è stato cambiato automaticamente. Nessuna delle due opzioni reinizializza il SOC fra due blackout dello stesso anno.

## Profili, anni e utenti

Apri **Review & results** per le impostazioni di ottimizzazione e la revisione. La panoramica collega direttamente alle sezioni attive.

Annual assumptions richiede un solo valore per tutto l'orizzonte. Attivando Set values by year per un parametro compaiono i valori dei singoli anni. Eventuali differenze di un progetto importato vengono mantenute. Disattivare l'opzione significa applicare il valore del primo anno a tutti gli anni.

### O&M e sostituzioni per componente

Inserisci prima i costi base in **Costs & funding → Operation & lifecycle costs**. Solo dopo apri **Yearly financial adjustments → Annual financial and lifecycle factors**. Nella tabella **O&M and replacement factors**, una casella vuota usa il valore della riga **Default**. Un valore specifico lo sostituisce. Con **1,03** aumenti il costo base del 3%, con **0** lo azzeri. Usa **By year** per variare i fattori di un componente nel tempo e **Use defaults** per ripristinarli entrambi. Le sostituzioni incidono solo negli anni previsti.

Progetto e BAU applicano gli stessi fattori ai rispettivi costi. In **ADV itemized** il monitoraggio segue il fattore FV e le riparazioni seguono la quota di costo di ciascun componente. Personale, fatturazione e riparazioni non attribuite usano **Default**. Il CAPEX iniziale resta invariato. I progetti esistenti mantengono i fattori già impostati.

## Scenari generali e sensitivity

Ogni scenario ha un nome, limiti budget/blackout e un elenco di variabili da cambiare rispetto al progetto base. I valori non indicati sono ereditati. Si possono cambiare insieme regole operative, riserva, prezzi, taglie/range/grant/O&M dei componenti, voci BoQ, impostazioni GA e parametri annuali di utenti, profili ed economia.

Una modifica annuale può riguardare tutti gli anni oppure un singolo anno; quella specifica prevale, indipendentemente dall'ordine dell'elenco. Due modifiche alla stessa identica variabile sono rifiutate. Per espansioni si seleziona un profilo di carico già fornito: i conteggi utenti non generano consumi.

Il generatore di sensitivity crea un caso visibile per ciascun valore esplicito di una variabile, copiando gli altri parametri dallo scenario scelto. Non crea combinazioni cartesiane nascoste. Per cambiare più variabili insieme si inseriscono più modifiche nello stesso scenario. Ogni caso è calcolato autonomamente e il BAU viene aggiornato coerentemente.

Passo temporale, durata economica, valuta base e parametri della richiesta PVGIS restano a livello progetto: modificarli richiede preparare i dati corrispondenti. PVGIS resta richiamabile dal sito. Nessun nuovo profilo viene inventato dentro la sensitivity.

Nell'Excel il foglio Scenario changes registra le modifiche; Scenario inputs raccoglie, quando necessario, gli input effettivi di ogni caso. Le formule dei tre risultati principali puntano ai valori dello scenario corretto. Il progetto base non viene sovrascritto.

## Dettagli dei profili

Timestamp = inizio intervallo, in ora locale standard, formato YYYY-MM-DD HH:MM. Nessuna ora legale automatica. Ogni profilo deve avere intervalli consecutivi e univoci. Fornire potenza media in load_kW oppure energia di intervallo in load_kWh. La conversione è kWh = kW × ore. Se si compilano entrambi, devono coincidere. Nei dati incollati usare il punto decimale.

Ogni anno economico seleziona esplicitamente un profilo tramite il suo nome. Ripetendo il nome si ripete il profilo. Per aumentare il carico si forniscono profili diversi. Il numero di utenti NON moltiplica il profilo. I conteggi annuali di Households, Businesses e Anchor loads descrivono il progetto e servono anche alle eventuali tariffe di connessione. Le quote energetiche devono sommare al 100%; carico della categoria = carico totale × quota. Sono ripartizioni dichiarate, non profili separatamente misurati.

La maggiorazione conservativa è fissa: carico corretto = carico fornito × (1 + margine/100), una volta per ogni anno, senza capitalizzazione.

Full year richiede un anno completo, incluse eventuali ore del 29 febbraio. Per campioni più corti l'utente deve scegliere Annualize sample: energia e costi del campione sono moltiplicati per 8760/ore_campione. Questo NON ricostruisce la cronologia di un anno e non dimostra la continuità annuale. Il SOC della batteria si conserva tra intervalli dello stesso anno. Fra due anni vale la modalità selezionata in Operating rules.

## Produzione FV e fonti esterne

Con AC factor: produzione_kW = taglia_kWp × fattore. Con irradianza: produzione_kW = taglia_kWp × irradianza sul piano_W/m² / 1000 × PR.

PVGIS usa l'API ufficiale JRC v5.3, una taglia di 1 kWp, silicio cristallino, impianto fisso e i parametri esplicitamente inseriti. L'uscita AC P in W viene divisa per 1000. Le perdite PVGIS sono già comprese: il PR non viene riapplicato. Si considera l'ora UTC contenente il campione, si applica l'offset locale scelto e si allinea per mese/giorno/ora, mediando le sovrapposizioni per intervalli di diversa durata. Intervalli sotto l'ora usano la media oraria, non variabilità misurata. Il 29 febbraio mancante richiede una regola esplicita; nessun riempimento nascosto. Parametri, fonte e data vengono salvati.

Il modello converte gli importi nella valuta di calcolo e mostra i risultati nella valuta di report. Il cambio della BoQ per gli acquisti si applica al solo documento. Tasso = unità della valuta di report per una unità della valuta dei costi. Esempio puramente illustrativo: 1 USD = 0,90 EUR richiede 0,90. Data e fonte identificano la quotazione. Il comando ECB usa i cambi ufficiali rispetto all'euro e ricava il rapporto tra le due valute. Con la stessa valuta il rapporto è 1. Cambiare il nome della valuta dei costi NON converte prezzi e budget già inseriti.

## Dispatch e batteria

Per ogni intervallo:

1. Domanda al bus = domanda agli utenti × (1 + rapporto perdite di distribuzione), coerentemente con la definizione ADV.
2. FV prima al carico. Surplus alla batteria, poi esportazione entro il limite e infine curtailment.
3. Il residuo segue l'ordine scelto tra batteria, rete e diesel quando la rete è presente. In blackout: batteria e poi diesel disponibile. Non si conosce il blackout futuro.
4. Il deficit al bus viene riportato al carico finale dividendo per (1 + perdite). Il carico non prioritario viene interrotto per primo; il prioritario è sempre parte del totale.
5. Energia finale = energia iniziale + carica_kW × ore × rendimento_carica − scarica_kW × ore / rendimento_scarica. Entrambi i rendimenti sono la radice quadrata del rendimento round-trip. Con Continuous lo stato finale passa all’anno successivo. Con Repeat initial state ciascun anno riparte dalle condizioni iniziali.

Soglia tecnica = capacità × (1 − DoD). Con rete la soglia protetta è il minore tra capacità e soglia tecnica + riserva. Durante l’avvio del diesel è disponibile l’energia sopra la soglia tecnica. Con il controllo della riserva attivo, dopo l’avvio la riserva torna protetta. La riserva è energia stoccata: l'energia AC utilizzabile è ridotta dal rendimento e dalla potenza. È un limite alla scarica, non una garanzia che l'energia sia stata ricaricata. Oltre al FV, anche il diesel può ricaricare il BESS se la relativa opzione è attiva.

Per il BESS di progetto la potenza in kW è pari alla capacità in kWh moltiplicata per il C-rate. Il BAU può usare la potenza fisica del PCS già installato. Non sono modellati temperatura, degrado ciclico, transitori o compatibilità di catalogo.

## Rete, blackout e diesel

La rete usa un profilo 0/1 oppure blackout casuali con seed dichiarato. Le ore totali per giorno/settimana ISO/mese sono quelle inserite, con durata e posizione casuali degli eventi. Anche i periodi parziali ricevono la quota intera; se impossibile il run si ferma. BAU e progetto condividono lo stesso calendario per confronto equo. Quote diverse non implicano eventi necessariamente annidati.

Off-grid impone import/export zero. Tutto il FV del modello è considerato capace di funzionare in isola; la progettazione elettrica necessaria non viene verificata.

Il diesel e limitato dai kW continuativi. Il ritardo di avvio e effettivo e indipendente dal passo: con 5 minuti e dati orari si calcolano in sequenza 5 minuti di avvio e 55 di servizio, aggiornando il SOC fra le fasi. Ritardi superiori al passo proseguono nelle righe successive. Le potenze sono assunte costanti dentro ogni riga e riportate come medie. Si sceglie avvio immediato oppure su necessita: FV e BESS sopra la riserva protetta devono poter coprire l'intero intervallo, altrimenti si avvia il diesel. Una volta pronto, resta disponibile fino al ritorno rete. Durante l'avvio si sceglie tutto il carico o solo il prioritario; il distacco resta energia non servita nelle soglie e nei costi. Dopo l'avvio si scelgono copertura BESS (totale, prioritaria, disabilitata) e ordine batteria/diesel. La ricarica opzionale da diesel serve prima il carico e usa potenza residua di generatore e PCS, rispettando rendimento e capacita, fino a minimo tecnico piu riserva oppure capacita piena. Non avvengono carica e scarica nella stessa fase; le medie possono mostrarle entrambe se successive. Produzione diesel, carburante, costi ed emissioni includono la ricarica. SOC iniziale e riserva restano input espliciti. Il BAU usa le stesse regole con le sue taglie. Backup opera solo senza rete, Dispatchable segue l'ordine scelto con rete. Litri = kWh prodotti / resa elettrica kWh/litro. Non sono simulati consumo a vuoto, minimo tecnico, carburante di avviamento o curve non lineari. BoQ kVA = kW / fattore di potenza.

## BoQ e differenze rispetto ad ADV

Sono ripresi voci, quantità e basi selettive di imposte/logistica. Due correzioni approvate:

- I contatori di scorta usano il prezzo del contatore (riga 65), non del cablaggio.
- Il numero di container viene inserito dall'utente: la formula ADV incompleta poteva restituire zero da 250 kWp in su.

È aggiunta una voce PCS, da mettere a zero solo se già incluso nel prezzo BESS. Sono mantenute le voci a corpo, la regola spedizione 1 + ROUND(PV/capacità_spedizione), i lampioni come lunghezza/spacing non arrotondata e la base EPC che esclude la logistica. L'utente deve verificare la pertinenza delle voci fisse anche quando una taglia è zero.

Basi dei costi: FV = righe 21+22+23+75; batteria = 24+25; PCS = 30; diesel = 28; distribuzione = subtotali 46+60+70. Gli altri costi sono il residuo della BoQ. I grant si applicano alle rispettive basi. Investimento netto = BoQ lorda − grant − contributo iniziale. Non sono ammessi finanziamenti superiori all'investimento.

I budget separati coprono i costi selezionati per FV e batteria con PCS. Il budget comune comprende le voci iniziali selezionate prima dei contributi. Sono tetti, non spese obbligatorie. Il grant riduce l'investimento netto, non il consumo del budget. Un override può superare il budget ma viene segnalato.

## Business Plan

DF_0 = 1; DF_t = DF_(t−1)/(1+tasso_t/100).

Flusso_t = ricavi vendita utenti + connessioni + export + ricavo capacità − acquisto rete − diesel − O&M − costo energia non servita − sostituzioni + valore residuo.

NPV = −investimento netto iniziale + somma(Flusso_t × DF_t).

Con BAU l'obiettivo è NPV_progetto − NPV_BAU; sono mostrati anche i due NPV assoluti. BAU è facoltativo, a taglie fisse, con stesso carico/prezzi/blackout. Il CAPEX iniziale BAU è esplicito, zero per investimenti già sostenuti. Per coerenza viene risimulato per scenario.

Export only non tratta l'autoconsumo come vendita. Retail and export applica le tariffe per categoria all'energia effettivamente servita e le tariffe di connessione agli aumenti positivi di utenti. Nel primo anno gli utenti sono tutti considerati nuove connessioni.

I moltiplicatori annuali di prezzi/O&M/sostituzioni/costo energia non servita sono rispetto al valore BASE, non all'anno precedente. Per un aumento cumulativo del 3% si scrive 1, 1,03, 1,0609, ecc. I tassi di sconto invece si concatenano nel DF.

O&M: scegliere percentuali dei costi lordi dei componenti oppure voci ADV di personale, monitoraggio, riparazioni e fatturazione. Non si sommano i due metodi. Ogni componente ha un anno esplicito di sostituzione, 0 per nessuna, una percentuale del costo lordo e il moltiplicatore annuale. La sostituzione è finanziaria e non introduce una curva di degrado.

Valore residuo = costo lordo del componente × percentuale inserita, nell'ultimo anno, quindi attualizzato. Non viene stimato automaticamente dagli anni di vita residui e non usa il costo ridotto dal grant.

LCOE FV + BESS = costi diretti attualizzati di FV, batteria e convertitore divisi per la produzione FV attualizzata al netto dei tagli. Si considerano investimento prima dei contributi, manutenzione e sostituzioni, detraendo il valore residuo. Esportazione e carica sono conteggiate alla produzione. La scarica non aggiunge produzione. Se il denominatore è nullo il risultato è indisponibile.

La simulazione finale mantiene le taglie fisse e usa le ipotesi di ogni anno. Per un progetto di 20 anni con stima degli anni intermedi attiva, gli anni 6–19 sono stimati fra il 5 e il 20. Rete e diesel si ripartiscono la variazione del fabbisogno residuo in base alle quote di energia dell’anno 5 e nei limiti di capacità. Se entrambe sono nulle si usa il mix finale, quando disponibile.

La riserva FlexZa e i vincoli ENS sono facoltativi e disattivati nei nuovi progetti. Quando il controllo tecnico della riserva è attivo, la batteria può usare l'energia protetta durante l'avvio del diesel, ma dopo l'avvio non può consumare la riserva prevista per il blackout successivo: il diesel può ripristinarla se la ricarica è abilitata. Per imporre ENS critica nulla abilita separatamente il limite sui soli carichi critici e imposta 0%. Il livello medio di servizio rapporta le ore interamente servite alle ore con domanda. I periodi sotto soglia rimangono fra gli avvisi. La soglia di avvio diesel in percentuale dei kW nominali si applica al solo avvio.

Altre correzioni ADV: investimento al tempo zero fuori dalla funzione NPV; tasso esplicito coerente; costi ed energia scontati separatamente nell'LCOE; diesel dal dispatch e non da un 5% arbitrario; fatturazione sull'anno corrente; efficienza batteria applicata ai soli flussi della batteria.

## Algoritmo genetico

Ogni candidato è una combinazione di taglie nei range. Le taglie non ottimizzate restano fisse, la potenza segue C-rate quando collegata. La prima popolazione contiene estremi e combinazioni casuali con seed ripetibile. Il modello verifica investimento e budget, poi confronta i candidati secondo la precisione selezionata. La configurazione scelta viene poi valutata sul calendario di progetto. Si memorizzano i candidati già valutati.

Max NPV confronta prima la violazione dei limiti di continuità, poi il maggiore NPV. Se non trova un candidato fattibile mostra il minore scostamento trovato e segnala il problema. La violazione somma kWh totali e prioritari eccedenti i rispettivi limiti; se il prioritario è tutto il carico le due misure possono sovrapporsi. Max load served minimizza prima i kWh non serviti e, a parità, il costo tecnico attualizzato NPC. Non è un costo nascosto per kWh.

La selezione a torneo sceglie genitori; crossover aritmetico mescola le taglie; mutazione sostituisce una variabile con un valore casuale; gli elite passano invariati. Si ripete per le generazioni impostate. Il log riporta il migliore trovato finora e il numero di candidati unici: NPV invariato non significa nessun nuovo tentativo. Popolazioni/generazioni maggiori aumentano tempo e copertura della ricerca, senza garantire l'ottimo globale.

## Trasparenza e limiti

La pagina Code & methodology mostra codice e descrizioni: model.py per controlli, dispatch, BoQ, finanza e GA; project_io.py per import/PVGIS/ECB; reports.py per formule e grafici Excel. JSON e report conservano input e provenienza. Il report Excel ricalcola cambiando Selected size; per aggiungere anni/scenari, cambiare mappatura dei profili, ordine del dispatch o rieseguire GA, tornare al sito.

Non si usano chiamate AI. I profili restano nel browser/file esportati. PVGIS riceve solo posizione e parametri FV, ECB le valute. Il runtime Python viene caricato dal CDN Pyodide. È un modello energetico ed economico a intervalli, non una verifica dei transitori elettrici o della continuità sotto-secondo. Esportazioni Excel con tutti gli intervalli di molti anni/scenari possono richiedere molta memoria; viene verificato il limite righe Excel. CSV e JSON permettono di conservare i dati completi.

## Comandi locali facoltativi

Il pacchetto locale conserva RUN.cmd, CHECK.cmd, FETCH_PVGIS.cmd e FETCH_FX.cmd, con Python e openpyxl richiesti. Tenere _engine accanto al Master. Chiudere Excel prima di aggiornare PVGIS o cambio. RUN salva nuovi risultati datati, non sovrascrive i precedenti. I comandi non sono necessari per usare il sito.

## Saving and resuming after updates

The automatic draft includes inputs, results, selected sizes and the current section, table page and chart settings. Use the same browser and site address to resume. Download project keeps a portable snapshot. Before migrating an older automatic draft, the site saves an untouched copy in My projects. A persistent update notice lists changed rule meanings and newly added controls. Existing input values are retained. Acknowledging the notice is stored with the project; previous results remain marked for recalculation when the calculation revision changes. Browser data is local to the device and browser.

## Service maxima, currency and grants

Total and priority unserved-energy limits have independent enable checkboxes. Disabling a limit retains its entered percentage, removes that feasibility restriction, and keeps shortages and their economic costs in the results. The selected objective still applies. Existing projects retain enabled limits. Choose the cost currency in Project setup before entering any monetary annual assumptions; annual price fields show the currency and unit. Existing currency codes and amounts are retained, without automatic conversion. Grants by component are entered in Prices & funding using the existing component grant percentages. PV, BESS energy, PCS, diesel and distribution have separate gross BoQ bases; the grant on remaining costs applies to the remainder. The distribution grant is linked to distribution costs even off-grid. Grants and community funding reduce net initial investment, not gross CAPEX, O&M bases or budget consumption. The report retains these switches and percentages and includes a native Excel service-target check.

## Analisi preliminare o BoQ dettagliata

In **Project setup** i nuovi progetti partono da **Standalone BoQ** con prezzi preliminari. Inserisci i costi installati per kWp di FV, kWh di batteria, kW di PCS e kW elettrico di diesel. Aggiungi, quando previsti, i costi di rete e gli altri importi iniziali. Includi installazione, imposte e logistica. Inserisci zero per gli importi già compresi in altre voci. Un campo obbligatorio vuoto blocca il calcolo.

**Detailed BoQ** ripristina prezzi, quantità e basi imponibili. I valori dei due metodi vengono conservati separatamente. Dopo il cambio verifica i costi ed esegui nuovamente il calcolo. L’export preliminare include la sintesi degli investimenti e gli indicatori finanziari. Il report dettagliato include anche il computo delle voci ADV.

## BoQ facoltativa in due valute

Apri **BoQ workbook** dal menu del progetto. La bozza si salva con il progetto. In **Review** puoi collegare solo gli extra o usare l’intera BoQ. Le modifiche nella BoQ collegata aggiornano le righe nel CAPEX e richiedono un nuovo calcolo. L’Excel scaricato resta una copia indipendente.

Nel foglio acquisti le quantità servono al preventivo. In **Full BoQ** con prezzi del workbook, la simulazione usa le taglie nuove per moduli, strutture e inverter (kWp), batterie (kWh) e generatore (kW divisi per il fattore di potenza). Inserisci il PCS nel prezzo della batteria oppure come voce manuale per kW. I costi fissi seguono le quantità indicate e le percentuali si ricalcolano sulle rispettive basi. Le voci manuali restano fuori dalle basi delle percentuali del workbook.

1. In **Details** verifica titolo e località. Scegli due valute diverse con codici di tre lettere. Inserisci un cambio positivo indicando quante unità della seconda valuta corrispondono a una della prima, ad esempio quanti ZAR per 1 EUR.
2. Inserisci le quantità oppure usa **Copy equipment sizes** quando disponibile. Il pulsante copia le nuove taglie dal risultato selezionato o dai valori fissi disponibili, escludendo gli impianti esistenti mantenuti. Verifica FV (kW), batterie (kWh) e generatore (kVA). Puoi modificare separatamente le quantità di moduli, strutture e inverter.
3. Compila le sezioni con i prezzi unitari nella valuta di riferimento. **Se non hai un costo, inserisci 0.** La voce resterà nel file. Se cambi valuta, reimposta il cambio e ricontrolla i prezzi già inseriti, che rimangono invariati.
4. In **Review** verifica subtotali e totale nelle due valute e seleziona **Download BoQ Excel**. Le formule aggiornano i totali anche se modifichi quantità, prezzi o cambio in Excel.

## Fronte Pareto e valutazione dei budget

Con **Optimize → Multi-objective** scegli due o tre obiettivi. Il punto mostrato inizialmente è un compromesso rappresentativo: **non è automaticamente il massimo VAN**. Le anteprime del fronte sono punteggi della ricerca e, in Quick con crescita, possono basarsi sull’anno 5; una volta scelta una taglia occorre una simulazione completa di energia e finanza.

I limiti economici non sono obblighi di investimento. **Within budget** rispetta i tetti impostati; **Without budget** mantiene la griglia, il C-rate e i limiti tecnici ma elimina il vincolo di spesa e può superare il budget originario. Nel GA il numero massimo di valutazioni può interrompere le generazioni prima del numero richiesto; non è una dimostrazione di massimo globale.

## Discrete sizing and budget comparison

Set a size step for each independently optimized capacity. The grid is minimum + n × step and never exceeds the entered technical maximum. C-rate links PCS power to the BESS energy grid. A maximum that is not on the grid is rounded down to the last allowed size; unused budget can remain.

Fast search samples a reproducible subset, including budget-boundary, demand-scale and nearby candidates. Its maximum simulated designs and generation settings are visible; it does not prove a global optimum. Complete search checks every combination on the chosen grid, up to 100,000 combinations per solution; larger grids require larger steps, lower technical limits or Fast search. Exact non-negative investment costs prune unaffordable size ranges before dispatch; shared budgets are checked on every combination.

Budgeted optimization calculates two results: within the entered gross-cost budget and without the spending limit. Both use the same inputs, technical bounds, size steps, blackout calendar and BAU. The constrained result is also a seed for the unrestricted search. Best objective prioritizes the selected objective after service and reserve targets; Use available budget prioritizes utilization after those targets and uses the objective to break ties. The unrestricted solution always uses the selected objective. A result that fails a service, reserve or budget constraint is explicitly flagged.

Both results, selected sizes, search resolution and checks are retained in project/run JSON. Excel adds linked Budget comparison and Sizing search sheets and reuses the shared BAU. The existing project is backed up before the model upgrade; entered values including BESS efficiency are retained, and prior results require recalculation. Newly introduced size steps are 1 in the corresponding unit and must be reviewed.

## Pubblicazione su GitHub Pages

GitHub Pages serve il ramo `gh-pages`. Dopo un aggiornamento di `main` verificato da **Validate Engreen**, il flusso **Publish Engreen Pages** compila e controlla la versione pubblica. Il motore gira nel browser. I servizi PVGIS e BCE vengono pubblicati separatamente su Sites.
