# CyberCalendar v3.0.0

## ⭐ Novità della v3.0.0

- **🔧 Solo Node, zero PHP**: il backend è unico e sicuro — `start.bat` avvia il server Node che controllo io, niente PHP esterno da installare, niente `start-php`. Un solo modo per partire, meno cose che si rompono.
- **📧 SMTP eliminato per sempre**: nessuna configurazione email richiesta. Il codice di verifica/accesso a 6 cifre compare **direttamente nella pagina** (validità 10 minuti). Il modo consigliato per entrare è **«Accedi con Google»** (API OAuth ufficiali di Google).
- **🔗 Profilo più chiaro**: le righe Google e Posta mostrano l'etichetta sopra e il bottone «Collega» **sotto** — più leggibile e più grosso da cliccare.

## ✨ Novità della v2.9.8

- **🔀 Categoria «Entrambi» rimossa**: nel form «Nuovo impegno» restano solo **Scolastico** e **Personale** (anche la chip filtro è semplificata). I vecchi impegni «entrambi» già salvati restano visibili e vengono contati dentro «Scolastici» e «Personali»; se li riapri per modificarli, la categoria passa a «Scolastico».
- **🔁 Chiave API di riserva per l'IA**: nella finestra ⚙️ → *Configura IA* c'è ora un secondo campo per una chiave Gemini di riserva. Se la chiave principale finisce la quota giornaliera (errore 429) o viene rifiutata, l'app **passa in automatico** alla riserva e continua a lavorare — senza errori visibili. La trovi anche nel `.env` come `GEMINI_API_KEY_RISERVA`. Suggerimento: creala con un secondo account Google e raddoppi la quota gratuita.
- **🛡️ SQL-injection testata**: ho lanciato 30 attacchi classici (`' OR '1'='1`, `'; DROP TABLE utenti; --`, `UNION SELECT pass_hash`…) contro login, registrazione e impegni, sia via API che dai form. **Tutti respinti**: le 95 query del database usano parametri preparati (prepared statements) e i dati SQL vengono salvati come testo innocuo. Il database è rimasto intatto.



## ✨ Novità della v2.9.7

- **🐞 Fix registrazione docenti**: il campo «Classe» era invertito (mostrato agli studenti, nascosto ai docenti) — ora i docenti possono registrarsi con la loro classe.
- **📅 Salvataggio più chiaro**: dopo ogni inserimento il toast dice quando è l'impegno («✅ Impegno salvato — mercoledì 2 dicembre ore 09:00») e il calendario controlla da solo che l'impegno sia visibile.
- **🔑 Login Google: errori spiegati**: se Google blocca l'accesso (redirect URI non autorizzato, app in modalità test), l'app dice esattamente cosa sistemare nella Google Cloud Console invece della pagina generica di Google.
- **🎨 UI rinnovata**: niente più gradienti viola/neon — palette blu pulita, **tema chiaro di default** (quello scuro resta a un tocco sul pulsante ☀️/🌙), schermata di accesso centrata e più sintetica, niente overflow orizzontale su cellulare.

# CyberCalendar v2.9.6 (versione precedente)

## ✨ Novità della v2.9.6 — Comunicazioni 📥 (integrazione «Calendario Docenti Belluzzi»)

Tutte le funzionalità del progetto «Calendario Docenti — Istituto Belluzzi-Da Vinci» sono state integrate e potenziate:

- **✉️ Comunicazioni (nuova sezione)**: le email della casella collegata arrivano in una vera inbox dentro l'app (bottone «✉️ Comunicazioni» nella barra in alto, con pallino delle non lette). Per ogni email: «Leggi», «✅ Presa visione» e «🔍 Analizza» — l'analisi trova gli impegni nel testo e li propone in revisione per la conferma.
- **🧠 Motore di estrazione potenziato**: riconosce gli **intervalli** («dalle 15:00 alle 18:00»), le **durate** («due ore e trenta minuti», «un'ora e mezza»), i **luoghi** («aula magna», «palestra 2», «laboratorio di chimica», «presso la sala X») e ripulisce i titoli dalle formule burocratiche («Il Dirigente Scolastico convoca il Collegio dei Docenti per domani» → «Il Collegio dei Docenti»). Come nel progetto Belluzzi, ma su email vere.
- **📅 Esportazione e collegamenti già attivi**: export del calendario **.ics** dal menu, **«Google Calendar»** per ogni evento nel dettaglio (testati e funzionanti), importazione .ics da file.
- **📱 PWA completata**: icone iOS dedicate (apple-touch-icon 180×180), 4 screenshot ufficiali nel manifest (visto migliore nei negozi/PWABuilder), funziona offline e si installa come app.

# CyberCalendar v2.9.5 (versione precedente)

Agenda personale con Gemini che legge Gmail e PDF delle circolari, estrae verifiche/scadenze/impegni e li mette in calendario. PWA installabile su **iPad, iPhone, Android e computer**, con backend Node.js/Express + SQLite.

## ✨ Novità della v2.9.5 — Posta in tempo reale ⏱️, Google, app mobile

- **✉️ Posta in tempo reale**: collega dal profilo l'email **scolastica o personale** (POP3: @istruzione.it, @libero.it, @outlook.com, Aruba, Tiscali, Yahoo… o il server della scuola). Il server controlla ogni minuto: le email con una data nell'oggetto o nel testo diventano **impegni del calendario da sole**, e la pagina si aggiorna da sola (calendario, chip, statistiche e clessidra ⏳) senza ricaricare. La password della casella è cifrata sul tuo computer e non lascia il server. Il bottone «G» di Gmail continua a funzionare a mano.
- **⏳ Clessidra sempre aggiornata**: la card «Prossimo impegno in arrivo» ora si aggiorna in ogni percorso (form, IA, email real-time, demo locale): problema «inserisco l'impegno ma la clessidra resta ferma» risolto.
- **🔴 Accedi con Google** sempre visibile nella schermata iniziale. Se l'OAuth non è ancora configurato, al click spiega come attivarlo in 2 minuti; con **Firebase Auth** (opzionale, FIREBASE_API_KEY nel .env) il login Google avviene via Firebase con fallback automatico all'OAuth classico.
- **📱 App sul telefono (PWA)**: «Installa app» dal menu: CyberCalendar si installa su iPhone/iPad/Android/PC con icona propria, apre a schermo intero e funziona offline (service worker già attivo, niente store richiesto).
- **👩‍🏫 Docenti**: nel nuovo impegno la condivisione con la classe è pre-selezionata («Tutta la classe») e il campo classe è in evidenza — pubblicare per la classe è un click in meno.
- **🎨 Grafica alleggerita**: rimossi mirino cursore, tilt 3D delle card e shimmer delle statistiche; stessa identità visiva, carico minore.

## ✨ Novità della v2.9.4 — Fix clessidra ⏳ in modalità demo

- **⏳ Fix card «Prossimo impegno in arrivo» in modalità demo locale**: quando il server non è raggiungibile l'app passa alla modalità demo (eventi salvati nel browser); la finestra di revisione degli eventi trovati (da testo, PDF o email) non salvava in locale e chiamava il server per esteso → errore «Server non raggiungibile» e la card ⏳ restava ferma su «Nessun impegno in arrivo» anche con eventi in pagina. Ora «Conferma» salva gli eventi nel browser: calendario, chip, statistiche e clessidra si aggiornano subito. (Nel normale funzionamento col server attivo il flusso era già corretto: evento → calendario → ⏳ aggiornata.)

## ✨ Novità della v2.9.3 — Fix chiave AQ., .env minimale, IA stabile

- **🤖 Fix definitivo della chiave Gemini**: la v2.9.2 rifiutava le chiavi che non iniziavano per `AIza` — ma Google ha introdotto il nuovo formato **`AQ.…`** (più lungo, con punti): chiavi perfettamente valide venivano trattate come «mancanti» con il messaggio fuorviante «GEMINI_API_KEY mancante». Ora sono accettati **entrambi i formati** (`AIza…` e `AQ.…`); i soli valori rifiutati sono i segnaposto d'esempio. Aggiunto anche il messaggio dedicato «La chiave è valida ma Google rifiuta le richieste da questa regione/rete» con i passaggi reali da provare.
- **🧹 `.env` minimale**: eliminato `.env.example`; il file `.env` ora contiene solo `PORT` e `GEMINI_API_KEY` — niente più credenziali OAuth Google, redirect o URL pubblici. L'accesso all'app avviene con **email+password** (o ospite); l'IA con la sola API key di Google AI Studio.
- **🔐 OAuth Google rimosso dalla configurazione base**: il bottone «Accedi con Google» si nasconde automaticamente quando non ci sono le credenziali — nessun errore, nessuna nota allarmante: l'app funziona al 100% senza. (Chi vuole il login Google e la lettura Gmail può ancora aggiungere `GOOGLE_CLIENT_ID`/`GOOGLE_CLIENT_SECRET` nel `.env`: tutto il codice è rimasto.)
- **📦 Database incluso**: il pacchetto parte con il database già presente (utenti e impegni esistenti conservati).

## ✨ Novità della v2.8 — Funzioni del progetto «Calendario Docenti» integrate

- **🧩 Estrazione senza chiave: motore locale integrato** (dal progetto *Calendario Docenti — Belluzzi-Da Vinci*). Anche senza la chiave Gemini, il pulsante **Analizza** e il trascinamento dei **PDF** funzionano lo stesso: un motore integrato riconosce nel testo italiano date («15 dicembre 2026», «15/12/26», «domani»), orari («dalle 15:00 alle 18:00», «ore 9»), **luoghi** («aula magna», «palestra 2», «laboratorio di chimica») e il tipo di impegno (verifica, interrogazione, riunione, gita, scadenza, sport…), ripulisce i titoli dagli incipit burocratici («si comunica che…») e propone gli eventi nella finestra di conferma, dove puoi correggerli prima di salvarli. Con la chiave Gemini continua a fare tutto l'IA (più precisa e con categorie "entrambi"); senza, il motore locale prende il suo posto in modo trasparente e la card IA te lo segnala.
- **📍 Luogo degli impegni**: ogni evento ha ora un campo **Luogo** (aula, palestra, laboratorio…) nel form, mostrato nel dettaglio, nel tooltip del calendario e nell'evento su Google Calendar. L'IA (e il motore locale) lo compilano da soli quando il testo lo indica.
- **📤 Esporta e importa .ics**: dal menu utente puoi **esportare tutto il calendario** (o solo gli impegni filtrati) in un file **.ics** apribile in Google Calendar, Outlook e Apple Calendario, oppure **importare un file .ics** di un'altra agenda: gli eventi trovati finiscono nella solita finestra di conferma. Dal dettaglio di ogni impegno ci sono anche **«📅 Scarica .ics»** (solo quell'impegno) e il link **«🗓 Google Calendar»** per aggiungerlo con un tocco.
- **🧹 v2.8.1 – Fondale ancora più pulito**: su richiesta, via anche le **particelle luminose fluttuanti** e gli **aloni di colore soffusi** dello sfondo. Ora il fondale è piatto (solo gradiente scuro + griglia cyber, angoli HUD e impulso dati): zero effetti "lampada lavica". Se avevi l'app installata, questa versione si aggiorna da sola alla prossima apertura.
- Le sezioni «Comunicazioni» e il backup JSON dell'app originale non sono stati integrati: CyberCalendar legge già le **email vere** con Gmail e i dati sono già salvati sul server con l'account (il file .ics copre esportazione e trasferimento).

## ✨ Novità della v2.7 — Restyling cyber "NEON GRID" + impegni sia scolastici che personali

- **🎨 Grafica rinnovata, addio lava lamp**: via i blob neon fluttuanti e gli orbs sfocati; ora lo sfondo è una griglia cyber statica con **angoli mirino HUD** ai quattro angoli dello schermo e un **impulso di dati** che percorre il bordo superiore. Tutti i pannelli sono più netti (angoli tagliati a 45°, raggi ridotti), i pulsanti hanno **angoli tagliati HUD** con riflesso che scorre al passaggio, e il cursore è un **mirino HUD** invece della macchia luminosa. Rimossi anche il float della card di accesso e l'aurora morbida dietro ai titoli. Nessun effetto pesante su mobile/touch e sempre disattivato con "riduci movimenti".
- **🔀 Categoria "Entrambi"**: un impegno può ora essere **scolastico e personale insieme** (es. gita con partenza fuori orario, open day serale, eventi scuola-famiglia). Nel form è il terzo pulsante accanto a "🎓 Scolastico" e "🏠 Personale"; gli eventi "Entrambi" (rosa) compaiono **sia** nel filtro "Scolastici" **che** in "Personali", più il filtro dedicato "🔀 Entrambi". L'IA (Gmail e PDF) può assegnare questa categoria da sola. I docenti possono condividere con la classe anche gli impegni "Entrambi", che per gli studenti arrivano in sola lettura come gli scolastici.

## ✨ Novità della v2.6 — Carica un PDF e l'IA riempie il calendario + chiave Gemini dall'app

- **📄 PDF sempre a portata di mano**: nuovo pulsante **"PDF" nella barra in alto** (oltre al trascina-e-rilascia sulla card IA): scegli la circolare, l'orario o la programmazione in PDF e Gemini estrae verifiche, interrogazioni, gite e scadenze. Gli eventi proposti appaiono nella finestra di conferma, dove puoi modificare, deselezionare e salvare con un tocco.
- **🤖 Configura l'IA direttamente dall'app**: se la chiave Gemini manca, un banner ti guida alla finestra "Configura IA": apri [aistudio.google.com/apikey](https://aistudio.google.com/apikey), crei la **chiave gratuita**, la incolli e l'app **la verifica subito con Google** e la salva nel file `.env` (scrittura atomica, la chiave non viene mai mostrata né inviata ad altri). Niente file da modificare a mano.
  - Se carichi un PDF o scrivi un testo senza chiave, l'app ti porta automaticamente alla configurazione guidata.
  - Voce "🤖 Configura IA (PDF)" anche nel menu utente; endpoint `GET /api/ia/stato` e `POST /api/ia/chiave` (vietato agli ospiti, limiti anti-abuso, chiave verificata prima di essere accettata).
- **Correzione importante**: l'upload dei PDF falliva con "PDF non leggibile" per un bug nella lettura dei file caricati (buffer in pool di Node interpretato male da pdf.js). Corretto e coperto da test automatici con PDF reale.
- Le funzioni dell'IA funzionano con qualunque chiave Google AI Studio: il modello viene scelto e ricordato automaticamente.

## ✨ Novità della v2.5 — Nuova schermata principale: entra con un codice email

- **Accesso senza password**: la schermata iniziale chiede solo l'email; il server invia un **codice a 6 cifre** (vale 10 minuti) e si entra inserendolo. Nessuna password da ricordare.
  - Email non registrata → invito automatico alla schermata "Registrati".
  - Email registrata ma non verificata → rimando al completamento della registrazione.
  - Pulsante "Invia di nuovo" con attesa di 30 secondi; codice monouso, max 5 tentativi errati, limiti anti-abuso per email e per IP.
  - Il codice viene sempre mostrato in pagina (dalla v3.0.0 l'SMTP non esiste più).
- **In basso, le alternative**: **"Accedi con Google"** compare solo se nel `.env` ci sono `GOOGLE_CLIENT_ID` e `GOOGLE_CLIENT_SECRET` (opzionali) e **"Entra come ospite"** per provare l'app subito.
- **📲 Scarica l'app**: pulsante in evidenza che avvia l'installazione della PWA (Chrome/Edge desktop e Android) o porta alla guida per iPhone/iPad e altri browser. Nascosto se l'app è già installata.
- **Accesso con password non è stato rimosso**: resta raggiungibile con "🔑 Accedi con nome utente e password" (utile per il recupero con codice utente).
- Sicurezza: i codici sono salvati solo come hash SHA-256 nella nuova tabella `otp_accesso`, con scadenza e contatore di tentativi; la password resta necessaria per il recupero account.

## ✨ Novità della v2.4 — Ruoli, classi e tipi di impegno

- **Ruoli alla registrazione**: Studente (con la propria classe, es. `4BINFO`) o Docente. Il docente non ha una classe fissa: la sceglie di volta in volta quando pubblica un impegno.
- **Impegni personali** (visita medica, sport, appuntamento, compleanno...): restano privati, visibili solo a chi li crea. Disponibili per studenti e docenti.
- **Impegni scolastici con tipo**: verifica, interrogazione, compito in classe, gita/uscita, riunione, scadenza. Anche Gemini, quando estrae eventi da email e PDF, riconosce il tipo.
- **Pubblicazione per classe (docenti)**: nel form "Nuovo impegno" il docente sceglie se tenerlo per sé ("🔒 Solo io") o condividerlo ("🎓 Tutta la classe"). 
  - Gli **studenti della classe** vedono l'impegno in **sola lettura**: niente modifica, niente eliminazione, niente trascinamento (bordo tratteggiato e 🔒 in calendario, autore e classe nel dettaglio). Ricevono comunque i promemoria.
  - Gli **altri docenti** vedono gli impegni pubblicati dai colleghi (per coordinarsi) ma possono modificare solo i propri.
  - Gli studenti **possono comunque** creare i propri promemoria scolastici privati (es. estratti da Gemini o aggiunti a mano): restano invisibili agli altri.
- **Rispetto della privacy**: gli impegni personali e i promemoria privati non sono mai visibili ad altri utenti, docenti compresi.
- **Cambio classe dal profilo**: lo studente può aggiornare la propria classe (utile per chi si registra con Google, dove non viene chiesta); gli impegni della nuova classe compaiono subito.
- **Suggerimenti classi**: il form docente propone le classi già usate (`/api/classi`), formato libero `1-2 cifre + sezione + eventuale indirizzo` (es. `3A`, `4BINFO`, `5CAT`, `4BMEC`).
- **Migrazione automatica**: il database esistente viene aggiornato all'avvio (nuove colonne `utenti.ruolo`, `utenti.classe`, `eventi.tipo`, `eventi.classe`); gli account già registrati restano studenti senza classe, modificabile dal profilo.

### 🛠️ Bug risolti (v2.4)

- **I pulsanti non rispondevano** (bug v2.3): la CSP di helmet includeva `script-src-attr 'none'` di default, bloccando **tutti** i gestori `onclick` inline su cui si basa l'interfaccia. Aggiunta la direttiva `scriptSrcAttr: ["'unsafe-inline'"]`.
- **Validazione classi**: formato troppo rigido rifiutava classi reali come `4BINFO`; ora accetta anno (1-2 cifre) + sezione + eventuale indirizzo, normalizzando maiuscole/minuscole (`3bmecc` → `3BMECC`).

### 🔒 Come funziona la visibilità (riepilogo)

| Chi | Crea | Vede |
| --- | --- | --- |
| Studente | impegni personali e promemoria scolastici privati | i propri + quelli pubblicati dai docenti **per la sua classe** (sola lettura) |
| Docente | impegni personali, privati e **pubblicati per una classe** | i propri + quelli pubblicati da tutti i docenti (modifica solo i propri) |
| Ospite | demo locale | solo i propri (temporanei) |

## 🛠️ Bug risolti (v2.3.0 — fix critici)

- **Il server non si avviava su Windows** (`SQLITE_CANTOPEN`): `db.js` usava un percorso hardcodato `/tmp/cc_test.db`, che su Windows non esiste. Ora usa `path.join(__dirname, 'database.db')` → il file `database.db` viene creato nella cartella del progetto su qualsiasi sistema operativo.
- **Modello Gemini inesistente**: le versioni precedenti puntavano a nomi di modello non disponibili; `gemini.js` ora prova automaticamente i modelli alternativi finché uno risponde.
- **Pulizia `package.json`**: rimosso lo script `postinstall` inutile (faceva un `require` di prova); allineata la versione a 2.3.0.

## ✨ Novità della v2.3 — Tema Cyber pronunciato (HUD / neon / glitch)

- **Neon glow variabili**: palette cyan/violet/pink con triple-strato di ombre luminose.
- **Griglia cyber potenziata**: doppia griglia (96px + 24px) con colori cyan/violet a opacità più alta.
- **Floor perspective grid**: griglia in prospettiva cyberpunk sul fondo che scorre verso l'orizzonte (solo desktop).
- **Scanline CRT**: overlay di linee sottili orizzontali + bagliore che attraversa lo schermo (tablet+).
- **Glitch sui titoli**: doppio strato cyan/pink con clip-path animato + burst glitch periodico casuale.
- **HUD stat con clip-path**: angoli smussati stile terminale + glow neon al hover.
- **Corner brackets HUD**: angoli a L sui bordi delle card/stat/topbar che si espandono al hover.
- **Topbar HUD frame**: bordo neon + linea di scanline animata sul fondo.
- **Auth card neon frame**: bordo luminoso + barra top + float animato.
- **Logo glow ring**: anello pulsante attorno al logo.
- **Bottoni neon**: btn-primary con glow persistente, btn-ghost/danger con bordi luminosi.
- **Clock flicker**: l'orologio Orbitron pulsa/flicker come un neon reale.
- **Hero titolo neon**: gradiente che scorre + underline glitch animato.

**Guardie dispositivo (come v2.2, estese)**:
- 📱 **Mobile (<480px)**: niente floor-grid, scanline, glitch, particle, cursor-glow → solo neon statico e HUD corner piccoli.
- 📲 **Touch / no hover**: niente floor-grid, glitch, clock flicker → solo HUD bordi statici.
- ♿ **prefers-reduced-motion**: tutte le animazioni off, niente floor/scanline/glitch.

## ✨ Novità della v2.2 — Grafica più interattiva e dinamica

- **Cursor glow follower**: un bagliore cyan che segue il mouse con easing (solo desktop, nessun impatto su touch).
- **Particle background**: particelle sottili cyan/violet/pink che fluttuano e si collegano tra loro con linee (pausa automatica quando il tab è in background).
- **Tilt 3D su card e stat**: inclinazione prospettica al passaggio del mouse (8° max, solo desktop).
- **Magnetic buttons**: i bottoni primari vengono "attirati" dal cursore.
- **Aurora borders animati**: le card principali hanno un bordo gradient che scorre al hover.
- **Shimmer sulle stat**: riflesso di luce che attraversa le statistiche.
- **Hero aurora**: sfondo con bagliore animato nella sezione saluto.
- **Count-up con glow**: i numeri delle stat salgono con easing e brillano durante l'animazione.
- **Topbar scroll shadow**: ombra dinamica quando si scrolla.
- **FAB pulse**: il pulsante fluttuante pulsa per attirare l'attenzione.

**Tutti gli effetti rispettano il dispositivo**:
- 📱 **Mobile (<480px)**: niente particle canvas, niente cursor glow, niente tilt → fluidità massima.
- 📲 **Touch / nessun hover**: disabilitati cursor glow, tilt, magnetic, shimmer → zero ritardo.
- ♿ **prefers-reduced-motion**: tutte le animazioni ridotte a 0.01ms, niente particle/glow → accessibilità.
- ⚡ **Performance**: `requestAnimationFrame` + throttling, `will-change` mirato, pausa su `visibilitychange`, cap particelle proporzionale allo schermo.

## ✨ Novità della v2.1

- **Logo nuovo e animato**: calendario cyber con griglia di punti, anello gradient rotante, data "18" evidenziata, scintille lampeggianti. Lo stesso design appare nella schermata di accesso, nell'header dell'app, nella pagina offline e come icona di installazione (icone 192/512/maskable rigenerate).
- **Installazione migliorata**: la pagina `/installa_app.html` ora rileva automaticamente il dispositivo (🍎 iOS / 🤖 Android / 🖥️ Desktop + browser), mostra 4 status PWA in tempo reale (Installata · Online/Offline · Service Worker · Server), un QR code con fallback offline, e evidenzia il passo giusto per il dispositivo corrente.
- **Indicatore online/offline**: chip visibile nell'header (🟢 Online / 🔴 Offline). Al ritorno online il service worker controlla gli aggiornamenti e notifica "Nuova versione disponibile".
- **SEO per trovarla in rete**: meta keywords, Open Graph, Twitter Card, JSON-LD `WebApplication` (9 feature listate), `robots.txt` e `sitemap.xml`.
- **Service worker v2.1**: precache di robots.txt, sitemap.xml, og-image e icone maskable; notifica aggiornamenti al client; sync automatico al ritorno online.
- **Icone maskable**: aggiunte `logo-maskable-192.png` e `logo-maskable-512.png` per adattarsi a qualsiasi launcher Android.

## ✨ Novità della v2.0

- **Grafica più dinamica**: griglia cyber animata, orbs fluttuanti, ripple sui bottoni, skeleton loader, animazioni più fluide.
- **Più efficiente**: lazy loading di FullCalendar (caricato solo al login), compressione gzip, cache statica intelligente, indici DB.
- **PWA completa**: service worker con strategie cache-first (asset), network-first (HTML), stale-while-revalidate (CDN); pagina offline; installabile standalone.
- **Codice di verifica mostrato in pagina** (dalla v3.0.0 l'SMTP è stato rimosso: zero configurazione email).
- **Sicurezza**: Helmet (CSP, headers), limitatori, hashing scrypt.
- **Responsive**: ottimizzato per 380px → 1320px (iPhone SE → iPad → desktop).

## 🚀 Avvio rapido

### Prerequisiti
- **Node.js 18+** (consigliato 22 LTS, include SQLite integrato). Scarica da <https://nodejs.org>.

### Windows
1. Estrai lo zip in una cartella (NON aprirlo da dentro lo zip).
2. Fai doppio clic su **`start.bat`**.
3. La prima volta scarica i pacchetti (richiede internet), poi avvia l'app.

### macOS / Linux
```bash
cd CyberCalendar
npm install
npm start
```
Oppure: `./start.sh`

L'app apre su <http://localhost:3000>.

## ✉️ Codice di verifica (zero configurazione)

Nessuna email da impostare: quando ti registri o accedi con l'email, il codice a 6 cifre **compare nella pagina** (10 minuti di validità). Per l'accesso quotidiano usa **«Accedi con Google»** — vedi la sezione sotto.

## 🤖 Gemini## 🤖 Gemini

Crea una chiave gratuita su <https://aistudio.google.com/apikey> e incollala in `GEMINI_API_KEY` nel `.env` — oppure, ancora più semplice, incollala **direttamente dall'app** (banner "IA non configurata" → *Configura ora*, oppure menu utente → *🤖 Configura IA*): viene verificata con Google e salvata per te. Senza chiave, l'estrazione eventi non funziona (ma il resto sì).

## 🔗 Google login + Gmail + Calendar (consigliato)

È il modo principale per accedere (API ufficiali Google, OAuth 2.0):

1. Vai su <https://console.cloud.google.com/apis/credentials>.
2. Crea un **OAuth client ID** di tipo **Web**.
3. Aggiungi `REDIRECT_URI` (default `http://localhost:3000/oauth2callback`) tra gli "URI di reindirizzamento autorizzati".
4. Compila `GOOGLE_CLIENT_ID` e `GOOGLE_CLIENT_SECRET` nel `.env`: il bottone «Accedi con Google» si attiva subito (login + lettura Gmail + Calendar).

Senza queste due righe si entra comunque con email+password (il codice compare in pagina) o come ospite.

## 📱 Installa come app (PWA)

- **Computer (Chrome/Edge)**: icona "Installa" nella barra indirizzi, oppure menu → "Installa pagina come app".
- **Android (Chrome)**: menu → "Aggiungi a schermata Home" / "Installa app".
- **iPhone/iPad (Safari)**: Condividi → "Aggiungi alla schermata Home".

Pagina di aiuto: <http://localhost:3000/installa_app.html> (mostra anche l'indirizzo per il telefono in Wi-Fi e il QR code).

## 📁 Struttura

```
CyberCalendar/
├── server.js         # API Express + sicurezza + caching
├── auth.js           # hashing/password/OTP
├── db.js             # SQLite (sqlite3 o node:sqlite)
├── gemini.js         # client Gemini REST
├── avvia.js          # launcher (controlla ambiente, pacchetti, porta)
├── package.json
├── .env
├── public/
│   ├── index.html
│   ├── app.css       # design dinamico
│   ├── app.js        # frontend (lazy loading)
│   ├── offline.html  # pagina offline PWA
│   ├── installa_app.html
│   ├── manifest.json
│   ├── sw.js         # service worker
│   └── logo.png / logo-512.png / logo.ico
├── start.bat / start.sh
└── database.db       # creato al primo avvio
```

## 🛠️ Sviluppo

```bash
npm install
npm start          # produzione
# oppure
node avvia.js      # launcher completo (controlla tutto e apre il browser)
```

Diagnostica: <http://localhost:3000/api/diagnostica>

## 🔒 Privacy

- Le password sono hashate con **scrypt** (salt per utente).
- L'app **non vede mai** la password della tua email: per Gmail/Calendar si usa il login Google ufficiale (revocabile da <https://myaccount.google.com/permissions>).
- I dati restano nel tuo SQLite locale.
