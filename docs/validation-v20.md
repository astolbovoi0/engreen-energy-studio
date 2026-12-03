# Verifiche della versione 20

Verifiche completate il 3 dicembre 2026: **193 test JavaScript/TypeScript e 205 test Python superati**, controllo TypeScript e compilazione di produzione riusciti. La home della versione pubblicata è stata aperta e verificata nel browser.

## Profili a 15, 30 e 60 minuti

Le regressioni comprendono importazione XLSX di 35.040 righe, simulazione cronologica, confronto BAU, ottimizzazione e dispatch Excel. Il caso annuale equivalente produce 188.340 kWh e 44.690,60 unità monetarie di acquisto dalla rete a tutte e tre le risoluzioni. Sistemi identici hanno NPV incrementale nullo. Un caso di ottimizzazione con tre taglie FV seleziona i 2 kWp attesi e riconcilia indipendentemente produzione, risparmio e NPV.

Sono verificati il calendario bisestile con 35.136 intervalli, anomalie dopo la riga 8.760, corrispondenza tra potenza ed energia di intervallo, ordinamento dei prezzi importati per timestamp, sovrapposizione degli intervalli PVGIS e ritardo diesel di cinque minuti senza arrotondamento al passo del profilo.

Il dispatch Excel contiene tutti gli intervalli; l'ultimo timestamp del test annuale è una vera data Excel, 31 dicembre 2027 alle 23:45. I valori sono numerici.

## Coerenza multivaluta

I risultati con input in valute diverse sono confrontati con una conversione manuale indipendente. I test coprono costi, ricavi, prezzi nei profili, BAU, budget, scenari, taglie modificate, ripristino dei pattern, selezione Pareto e report Excel.

Le verifiche incrociano i due runtime: calcolo Python, salvataggio/JSON/riapertura/promozione TypeScript, nuovo calcolo Python. Le tariffe originali e la relativa valuta restano coerenti. I flussi economici si convertono una volta sola. L'export Excel viene reimportato e ricalcolato per verificare le formule e gli importi nella valuta degli output.

La modifica delle sigle di valuta carattere per carattere conserva il riferimento al cambio precedente e richiede una decisione sulla nuova coppia. Cambi mancanti, non validi o riferiti alla precedente valuta di calcolo vengono segnalati.

## Reattività e conservazione dei dati

La navigazione non riscrive l'intero progetto. Gli input, i risultati e le taglie selezionate continuano ad attivare il salvataggio; Home e il salvataggio esplicito conservano anche la vista corrente. Test asincroni verificano che risposte tardive e salvataggi in coda non sovrascrivano modifiche più recenti.

I controlli dei profili sono memorizzati per gli input immutabili dell'interfaccia. Le funzioni pubbliche di verifica restano senza cache per rilevare anche modifiche dirette ai dati importati. Il formato delle firme salvate resta compatibile, carattere per carattere, con la versione precedente.

Misura indicativa in Node su 35.040 righe: controllo originale di coerenza circa 665 ms; lettura già verificata circa 0,79 ms; modifica di un parametro scalare con profilo invariato circa 2,85 ms. Questi tempi misurano il controllo locale, non il caricamento completo del sito né la durata di un'ottimizzazione.

I grafici limitano soltanto i punti SVG visualizzati, conservando gli estremi, senza troncare calendario o dati. È verificato anche l'ultimo punto dell'anno bisestile. Le operazioni pendenti vengono concluse con un messaggio se un aggiornamento della pagina interrompe il worker, evitando pulsanti bloccati.

## Verifica nel browser

Eseguiti nell'anteprima: nuovo progetto; riconoscimento e anteprima di una tabella da 96 intervalli a 15 minuti; aggiunta esplicita; calendario manuale bisestile; ripetizione del profilo in 35.040 righe; navigazione con l'intero anno caricato; cambio della valuta dei prezzi; tasso di conversione esplicito; avviso di coppia cambiata; riuso del cambio inverso con data e fonte.

## Limiti espliciti

- La prima operazione del motore carica Python nel browser; simulazioni e ottimizzazioni dipendono da numero di intervalli, anni e candidati.
- I cambi sono assunzioni fisse per l'intero orizzonte; non sono previsioni valutarie.
- Il workbook completo combina dispatch di progetto e BAU su un foglio e rifiuta totali oltre il limite Excel, indicando l'export dispatch suddiviso per anno.
- GitHub conserva il sorgente; il push non modifica automaticamente l'hosting né sincronizza i progetti conservati nel browser.
