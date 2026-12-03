# Primo caricamento di Engreen su GitHub dal browser

Repository: https://github.com/astolbovoi0/engreen-energy-studio

Il caricamento conserva il codice, il motore, i test e la documentazione. L'indirizzo del sito resta quello indicato nel README. Il trasferimento a un nuovo hosting è rimandato.

## 1. Aprire la scheda Code

Se si è nella schermata **Releases → New release**, tornare alla scheda **Code** del repository.

In un repository vuoto scegliere **uploading an existing file**. Se ci sono già file, scegliere **Add file → Upload files**. Il caricamento va fatto nella radice del repository.

## 2. Estrarre il pacchetto

Estrarre `Engreen_GitHub_browser_v0.1.0.zip` sul proprio computer. Contiene tre cartelle:

1. `01_Sito_e_configurazione`
2. `02_Motore_e_servizi`
3. `03_Test`

I gruppi dividono il caricamento per rimanere entro il limite di 100 file per invio del browser GitHub. I nomi di queste tre cartelle non devono comparire come cartelle del repository.

## 3. Caricare il primo gruppo

Aprire `01_Sito_e_configurazione`, selezionare **tutto il suo contenuto** e trascinarlo nell'area di caricamento di GitHub. Trascinare i file e le cartelle al suo interno, non la cartella `01_Sito_e_configurazione` stessa e non il file ZIP.

Attendere la fine del caricamento. Scrivere come messaggio del commit:

`Caricamento iniziale Engreen - 1 di 3`

Premere **Commit changes**. Se GitHub chiede dove salvare, usare il branch iniziale del repository, normalmente `main`.

## 4. Caricare gli altri gruppi

Tornare alla radice del repository e scegliere nuovamente **Add file → Upload files**.

Ripetere la stessa operazione con il contenuto di `02_Motore_e_servizi`, poi con il contenuto di `03_Test`, usando rispettivamente i messaggi:

`Caricamento iniziale Engreen - 2 di 3`

`Caricamento iniziale Engreen - 3 di 3`

## 5. Controllare il risultato

Nella radice devono apparire direttamente `README.md`, `package.json`, `package-lock.json` e le cartelle `app`, `public`, `tests`, `scripts`, `lib`, `worker`, `vendor` e `docs`, oltre ai file di configurazione. Il README contiene il pulsante per aprire il sito già online.

I progetti creati dagli utenti, i profili importati e i risultati salvati nel browser non sono inclusi nel sorgente e non vengono sincronizzati con GitHub. **Download project** sul sito esporta separatamente un progetto completo come JSON.

## Release facoltativa, dopo il caricamento

Una Release identifica una versione scaricabile del codice; non pubblica il sito e non cambia il suo link.

Quando tutti i file sono sul repository, è possibile creare una prima Release con:

| Campo GitHub | Valore proposto |
| --- | --- |
| Tag | `v0.1.0` |
| Target | Il branch che contiene tutti e tre i caricamenti, normalmente `main` |
| Release title | `Engreen Energy Studio 0.1.0` |
| Note | Prima versione del sorgente su GitHub; profili a 15/30/60 minuti, gestione multivaluta, importazione guidata, simulazioni, ottimizzazioni e report Excel. |

GitHub aggiunge automaticamente gli archivi del sorgente corrispondenti al tag. Il numero della Release GitHub è distinto dal contatore delle pubblicazioni sul servizio di hosting.

## Riferimenti ufficiali

- [Caricare file nel repository](https://docs.github.com/en/repositories/working-with-files/managing-files/adding-a-file-to-a-repository)
- [A cosa servono le Release](https://docs.github.com/en/repositories/releasing-projects-on-github/about-releases)
- [Numerazione Semantic Versioning](https://semver.org/)
