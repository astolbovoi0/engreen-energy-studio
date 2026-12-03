# Engreen Energy Studio

Strumento web per configurare, simulare e ottimizzare un sistema energetico con fotovoltaico, accumulo, generatore diesel e rete. Il progetto comprende interfaccia, motore di calcolo Python, importazione Excel, esportazione dei risultati e test.

## Apri il sito

**[Apri Engreen Energy Studio](https://engreen-energy-studio.miniebony16.chatgpt.site)**

Il sito è già ospitato online. Questo repository raccoglie i materiali per svilupparlo, verificarlo e conservarne la storia. Un push del codice su GitHub, da solo, non aggiorna il sito ospitato.

## Come si usa

1. Dalla home scegli **New project**, **Open saved project** oppure **Import project file**.
2. Configura il caso base: carico, componenti, regole operative, costi e budget. Il percorso mostra le sezioni pertinenti alle scelte effettuate.
3. Simula le taglie inserite oppure ottimizza entro gli intervalli indicati. Quando previsto, il BAU viene simulato come riferimento del confronto economico.
4. Consulta i risultati principali, il bilancio energetico per anno e i dettagli finanziari. Nel multiobiettivo puoi approfondire e selezionare le alternative Pareto.
5. Crea scenari e sensitivity a partire da un progetto di riferimento. Esporta i risultati e il dispatch in Excel oppure conserva il progetto come JSON.

Ogni accesso parte dalla home. I progetti si riaprono esplicitamente dall'elenco; la bozza automatica e le versioni salvate sono conservate nel browser utilizzato. **Download project** crea una copia trasferibile a un altro dispositivo. I dati dei progetti non sono sincronizzati automaticamente con GitHub.

## Funzioni principali

- Simulazione cronologica e dimensionamento con ricerca completa, ricerca rapida o algoritmo genetico, secondo le opzioni del progetto.
- Obiettivi singoli e confronto multiobiettivo, con formule e definizioni consultabili nell'interfaccia.
- Confronto economico incrementale rispetto al BAU, budget, investimenti, contributi, costi operativi e risultati annuali.
- Riserva BESS durante l'avviamento diesel: ritardo in minuti, margine in kW, riserva scelta in kWh e confronto con il minimo calcolato.
- Schema interattivo della configurazione: ogni componente apre i suoi parametri; le taglie fisse e gli intervalli di ottimizzazione restano distinti.
- Risultati visivi della domanda servita e non servita, delle fonti al bus e dell'attività dell'accumulo, senza doppio conteggio dell'energia.
- Importazione e anteprima dei file, controlli degli input, avvisi sulle dipendenze fra dati e risultati da ricalcolare.
- Profili a 15, 30 o 60 minuti: riconoscimento del passo, controlli del calendario completo e grafici senza limite di 8.760 intervalli.
- Valute distinte per acquisti, ricavi e altri importi, conversione comune per progetto e BAU, valuta dei risultati e tracciabilità dei cambi.
- Report Excel, dispatch leggibile, progetto e risultati JSON.

## Profili e valute

Un anno ordinario contiene 8.760 intervalli orari, 17.520 intervalli da 30 minuti oppure 35.040 intervalli da 15 minuti. In un anno bisestile sono rispettivamente 8.784, 17.568 e 35.136. Il motore usa la durata effettiva degli intervalli: una potenza media di 100 kW per 15 minuti corrisponde a 25 kWh.

Importare il profilo già creato in Excel o incollare la tabella, controllare l'anteprima e applicarla. La creazione manuale è un'opzione separata: genera soltanto date e celle vuote. Correggere una data o cambiare il passo dichiarato non ricampiona automaticamente i dati.

Scegliere la **Calculation currency** in Project setup. In **Prices & funding → Currencies and exchange rates**, scegliere la valuta dei risultati; aprire **My purchases or revenues use different currencies** solo quando serve. Ogni categoria conserva gli importi nella valuta assegnata. I cambi degli input sono dichiarati come `1 valuta di origine = X valuta di calcolo`, con data e fonte. Il motore converte una volta sola dopo le modifiche di scenario. Il confronto con il BAU e i limiti di budget usano la stessa valuta di calcolo.

Dashboard, confronti, BoQ, tariffe del dispatch e report Excel mostrano gli importi nella valuta degli output. IRR, percentuali, potenze ed energia restano invariati. I cambi sono **costanti per l'intero orizzonte**: questa versione non simula l'evoluzione futura dei tassi. Il report Excel include il foglio **Currency assumptions** con importi originali e cambi.

I grafici annuali conservano gli estremi delle finestre temporali per mantenere l'interfaccia leggera; restringendo il periodo si vedono tutti i punti. I calcoli e gli export conservano tutti gli intervalli. Il dispatch Excel è suddiviso per anno economico. Il workbook completo con formule mantiene il limite nativo di righe di un foglio Excel e propone il dispatch dedicato quando il totale progetto più BAU supera tale limite.

Le verifiche della versione sono descritte in [docs/validation-v20.md](docs/validation-v20.md).

## Mappa del repository

| Percorso | Contenuto |
| --- | --- |
| `app/` | Interfaccia React/TypeScript, percorsi, validazioni e viste dei risultati. |
| `app/api/` | Servizi per recuperare produzione PVGIS e tassi di cambio. |
| `public/model.py` | Motore energetico, economico e di ottimizzazione. |
| `public/compute-worker.js` | Esecuzione del motore Python nel browser tramite Pyodide. |
| `public/system_config.py` e `app/system-options.ts` | Regole coordinate sui componenti e sugli input utilizzati. |
| `public/project_io.py`, `public/reference_master.py` | Importazione e allineamento degli input ai formati supportati. |
| `public/reports.py`, `public/dispatch_report.py` | Generazione dei report e del dispatch Excel. |
| `public/Engreen_Master.xlsx` | Workbook distribuito con l'applicazione. |
| `public/README_EN.md` | Descrizione dettagliata di formule, logiche, convenzioni e limiti del modello. |
| `tests/` | Test TypeScript/JavaScript e Python. |
| `scripts/` | Avvio, compilazione e supporto dell'ambiente di hosting. |

Il modello attuale rappresenta un singolo FV aggregato. Lo schema visuale riflette i componenti effettivamente supportati dal motore.

## Avvio locale

Utilizzare **Node.js 24** per riprodurre le verifiche di questa versione.

```bash
npm ci
npm run dev
```

Aprire l'indirizzo restituito dal comando. La prima operazione che richiede il motore carica il runtime Python nel browser. Il recupero dei dati esterni e il caricamento iniziale del runtime richiedono una connessione Internet.

## Verifiche

```bash
npx tsc --noEmit
node --test tests/*.test.mjs
```

I test Python usano `unittest`; nell'ambiente Python deve essere disponibile openpyxl per l'importazione e i report Excel.

```bash
python -m unittest discover -s tests -p 'test_*.py'
```

Per compilare:

```bash
npm run build
```

## Hosting e GitHub

L'applicazione comprende una parte server oltre all'interfaccia. La versione attuale produce un Cloudflare Worker: GitHub Pages, che serve file statici, non è un sostituto diretto dell'hosting attuale per tutti i servizi dell'applicazione.

È possibile usare GitHub come archivio del codice e punto d'accesso, mantenendo il sito all'indirizzo indicato sopra. Una migrazione dell'hosting o un dominio personalizzato sono operazioni separate. Il repository non deve contenere credenziali, installazioni locali o dati personali dei progetti.

Per il primo caricamento dal browser, estrarre il pacchetto di consegna e caricare i contenuti dei tre gruppi nella **radice dello stesso repository**, con **Upload files**, facendo un commit per gruppo. Le cartelle di raggruppamento del pacchetto non fanno parte del codice: nella radice devono comparire direttamente `README.md`, `package.json`, `app/`, `public/` e `tests/`. Il primo caricamento non richiede GitHub Desktop.

La guida passo per passo è in [docs/github-browser.md](docs/github-browser.md). Il trasferimento a un nuovo indirizzo del sito è rimandato; il caricamento su GitHub conserva il materiale senza cambiare l'indirizzo attuale.
