# Engreen Energy Studio

**Configurare, simulare e confrontare sistemi energetici con fotovoltaico, batterie, generatore diesel e rete.**

Engreen Energy Studio accompagna l'utente dal profilo di consumo ai risultati energetici ed economici. Permette di verificare un impianto con taglie già definite oppure di cercare una configurazione entro limiti tecnici e di budget, confrontandola con una situazione di riferimento.

## Apri l'applicazione

### [Apri Engreen Energy Studio](https://engreen-energy-studio.miniebony16.chatgpt.site)

Per usare il sito basta aprire questo collegamento. Il repository GitHub raccoglie il codice, il motore di calcolo, i test e la documentazione: non è necessario scaricarlo per eseguire uno studio online.

## Inizia da qui

1. **Apri un progetto.** Dalla home scegli **New project** per iniziare, **Open saved project** per riaprire un lavoro conservato nel browser oppure **Import project file** per caricare un progetto esportato in precedenza.
2. **Carica il consumo.** Nella sezione **Load profiles**, importa il profilo creato in Excel o CSV oppure incolla la tabella. Controlla l'anteprima e applica l'importazione.
3. **Configura il sistema.** Scegli i componenti, le regole operative, i costi e l'eventuale budget. Lo schema dell'impianto permette di entrare nei parametri dei singoli componenti.
4. **Scegli lo studio e calcola.** Con **Simulate** verifichi le taglie inserite. Con **Optimize** imposti intervalli di dimensionamento e obiettivi. Completa i controlli in **Review & run** prima di avviare il calcolo.
5. **Leggi e conserva i risultati.** Parti dalla dashboard, approfondisci energia e finanza, quindi esporta il report Excel o salva il progetto. Per scenari e sensitivity puoi usare un progetto come riferimento.

Le etichette dei comandi qui riportate corrispondono all'interfaccia in inglese.

## Taglie BAU e copertura temporale della riserva

Da **Component sizes → Reference equipment in the studied project → Edit BAU configuration** si modificano le capacità fisse del sistema di riferimento: FV in kWp, BESS in kWh, PCS, diesel e limite rete in kW. Il BAU viene solo simulato; i campi del progetto e gli intervalli di ottimizzazione restano separati. La tabella di riferimento e il pulsante sono visibili anche quando la conservazione delle taglie BAU è disattivata. Se la conservazione è attiva, le capacità di riferimento entrano nel calcolo delle apparecchiature esistenti secondo le regole già presenti.

Per il PCS del BAU, **Follow project** mantiene la precedente regola di potenza. **Independent** permette di inserire direttamente i kW del PCS BAU; **C-rate** usa un C-rate specifico del BAU. Queste due scelte non modificano il C-rate del progetto. Domanda, calendario blackout e regole operative condivise rimangono quelle dello studio.

In **Operating rules → Battery reserve during diesel startup**, **Critical-load time coverage** riproduce la sola funzione di `04_Rule_Based_Settings!G19` del riferimento `Microgrid_GA_Master(5).xlsx` (valore Excel 0,8, esposto nel sito come 80%). In Excel `G23 = PERCENTILE.INC(E7:E8766, G19) / durata_intervallo + potenza_extra`, `G24 = G23 × ritardo_avviamento / efficienza_scarica` e `G25 = G23`. La colonna E contiene energia critica per intervallo; Engreen usa potenza critica in kW. Per gli ingressi energetici, divide i kWh per la durata dell'intervallo. Come nel modello Engreen esistente, applica poi margine di carico e perdite di distribuzione; l'efficienza di scarica è la radice quadrata del rendimento complessivo BESS.

Il controllo ammette valori da 0 a 100, inclusi: 0 seleziona il minimo e 100 il massimo. `PERCENTILE.INC` ordina gli n valori e interpola linearmente al rango zero-based `(n − 1) × percentuale / 100`. Include gli intervalli a domanda critica zero e tutti gli intervalli dei profili selezionati dagli anni economici, ciascun profilo una volta sola. Intervalli uniformi di 15/30/60 minuti hanno uguale peso temporale; non si filtrano le sole ore di blackout. Il sito mostra anche le ore effettivamente sotto la soglia comprensiva del margine extra: campioni finiti e valori ripetuti possono dare una percentuale effettiva diversa dal percentile selezionato.

La potenza di progetto è il percentile critico più il margine extra; la riserva minima è quella potenza moltiplicata per il ritardo diesel e divisa per l'efficienza di scarica. Con ritardo zero, entrambi i requisiti di avviamento sono zero, come nel precedente modello Engreen. Non si accredita il FV nel dimensionamento della riserva. La riserva scelta dall'utente non viene aumentata automaticamente. La copertura temporale non è una frazione del picco né una garanzia sull'energia servita: cronologia del dispatch, SOC e limiti sull'energia critica non servita continuano a essere verificati separatamente. Le verifiche di riserva già disattivate rimangono consultive fino alla loro attivazione esplicita.

I progetti senza il nuovo parametro mantengono 100%, equivalente al precedente criterio del massimo carico critico. Le impostazioni esistenti non vengono sostituite con l'80% del file di riferimento. Esempio esclusivamente illustrativo: per `10, 10, 10, 10, 100 kW`, l'80° percentile è 28 kW; l'80% del massimo è 80 kW. Sul riferimento originale di 8.760 ore, l'80° percentile è 98,44 kW (7.008 ore sotto soglia), il massimo 237,6864 kW e la riserva minima a 10 minuti con efficienza di scarica 0,95 è 17,2701754386 kWh. L'Excel è usato esclusivamente come riferimento per questa funzione, senza trasferire il modello del Tool Sudafrica.

## Cosa puoi fare

| Attività | Funzioni disponibili |
| --- | --- |
| **Simulare un impianto** | Calcolo cronologico di produzione, accumulo, rete, diesel, domanda servita e domanda non coperta. |
| **Dimensionare i componenti** | Taglie fisse o da ottimizzare, limiti tecnici, passi di ricerca e vincoli di budget. Ricerca completa, ricerca rapida e algoritmo genetico secondo lo studio scelto. |
| **Confrontare più obiettivi** | Alternative Pareto per obiettivi economici, costo dell'energia, servizio ed emissioni. Formule e termini sono consultabili nell'interfaccia. |
| **Valutare il progetto rispetto al BAU** | Simulazione della situazione di riferimento e confronto di investimenti, costi, ricavi, NPV e IRR incrementali. |
| **Studiare i blackout** | Calendario importato oppure generazione casuale con quote giornaliere, settimanali o mensili e seme riproducibile. |
| **Impostare la riserva della batteria** | Ritardo di avviamento diesel in minuti, carichi critici, margine di potenza e confronto tra riserva scelta e fabbisogno calcolato. |
| **Costruire scenari e sensitivity** | Variazioni esplicite a partire da un progetto di riferimento, con confronto dei risultati. |
| **Lavorare con Excel** | Importazione con anteprima, report completo con formule e BoQ, esportazione dedicata del dispatch. |

Il **BAU — Business as Usual** descrive la situazione con cui confrontare l'intervento. L'NPV rispetto al BAU misura la differenza tra il valore economico del progetto e quello del riferimento, simulati con lo stesso carico e calendario di blackout. La documentazione metodologica distingue i flussi finanziari dalla valorizzazione dell'energia non servita.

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

## Costi e ricavi in valute diverse

Puoi inserire, per esempio, il costo del FV in **EUR**, i ricavi in **valuta locale** e scegliere una valuta per presentare i risultati.

La configurazione distingue tre elementi:

- **Valuta di calcolo:** la **Calculation currency** scelta in **Project setup**, comune al progetto, al BAU e ai confronti di budget.
- **Valute degli input:** in **Prices & funding → Currencies and exchange rates**, apri **My purchases or revenues use different currencies** e assegna una valuta alle categorie interessate.
- **Valuta dei risultati:** scegli **Show economic results in** per dashboard, confronti e output Excel.

I cambi degli input si inseriscono come **1 unità della valuta di origine = X unità della valuta di calcolo**, indicando data e fonte. Il motore converte gli importi una volta, dopo aver applicato le variazioni di scenario. Il report Excel conserva le assunzioni nel foglio **Currency assumptions**.

Cambiare una sigla di valuta mantiene i numeri inseriti: occorre quindi rivedere importi e cambi associati. I tassi sono assunzioni costanti per l'intero studio. La valuta dei risultati modifica gli importi monetari; energia, potenze, percentuali e IRR restano invariati.

## Salvataggi ed esportazioni

**I progetti sono conservati nel browser utilizzato.** La bozza automatica e le versioni create con **Save a version** compaiono in **Open saved project**. Ogni nuovo accesso parte dalla home; il progetto viene riaperto quando lo scegli.

Per conservare una copia trasferibile o continuare su un altro dispositivo, usa **Download project** e importa successivamente il file JSON. Il repository GitHub contiene il sorgente dell'applicazione; i progetti, i profili caricati e i risultati del browser non vi vengono sincronizzati automaticamente.

| Esportazione | Contenuto |
| --- | --- |
| **Download project** | Progetto JSON con input, eventuali risultati e stato del lavoro. |
| **Download run JSON** | Dati della simulazione o ottimizzazione salvata. |
| **Export Excel report** | Report completo con input, risultati energetici e finanziari, formule e BoQ quando previsto dal metodo di costo. |
| **Download dispatch Excel (.xlsx)** | Tutti gli intervalli del caso selezionato, organizzati per anno economico, con colonne numeriche, unità, filtri, impostazioni di stampa e guida ai campi. |

Il report completo con formule è soggetto al limite di righe di un foglio Excel. Per studi con molti anni o scenari, l'esportazione dedicata del dispatch suddivide i dati tra più fogli.

## Assunzioni e limiti del modello

- **Configurazione FV:** il modello rappresenta un singolo FV aggregato, con una configurazione di orientamento e inclinazione e un profilo di produzione. La priorità di dispatch è configurabile tramite menu.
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

Le verifiche documentate sono state eseguite nell'ambiente di sviluppo. Non è ancora riportato un esito di esecuzione su GitHub Actions.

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

Il sito resta disponibile all'indirizzo riportato in alto. Caricare o modificare il codice su GitHub conserva una versione del sorgente; l'aggiornamento del sito ospitato richiede una pubblicazione separata.

L'applicazione comprende servizi server e produce un **Cloudflare Worker**. GitHub Pages serve file statici e richiederebbe un adattamento dell'architettura per coprire tutte le funzioni attuali. Un eventuale nuovo hosting o dominio è una scelta separata dal salvataggio del materiale in questo repository.
