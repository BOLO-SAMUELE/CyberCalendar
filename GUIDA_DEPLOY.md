# CyberCalendar su internet — guida al deploy (v2.9.2)

Questa guida rende **CyberCalendar raggiungibile da chiunque su internet** con un indirizzo pubblico https. Il server Node.js e il database SQLite partono così com'è dallo zip: basta scegliere una delle opzioni qui sotto e configurare 3 variabili.

## Cosa serve in ogni caso (5 minuti)

1. Un account gratuito su uno dei servizi della guida (Render, Fly.io o Cloudflare Tunnel).
2. Lo zip di CyberCalendar caricato nel servizio scelto (oppure i file in un repository GitHub collegato).
3. Queste variabili d'ambiente (nel pannello del servizio, oppure nel file `.env`):

| Variabile | Valore per il deploy | A cosa serve |
| --- | --- | --- |
| `PUBLIC_URL` | `https://tuo-app.onrender.com` (l'indirizzo che il servizio ti dà) | Genera i link corretti e il redirect OAuth |
| `REDIRECT_URI` | `https://tuo-app.onrender.com/oauth2callback` | Login Google: va inserito ANCHE nella console Google |
| `GEMINI_API_KEY` | la tua chiave (inizia per `AIza…`) | L'IA completa; senza resta il motore locale |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | facoltative (opzionale per login Google + Gmail) | Solo se vuoi l'accesso con Google |

> ⚠️ **Importante — chiave Gemini**: nel `.env` dello zip il campo `GEMINI_API_KEY` contiene un **segnaposto**, non una chiave vera (per questo l'app diceva «API key not valid»). Creane una gratuita su <https://aistudio.google.com/apikey> (bottone **Create API key**) e incollala nel `.env` o dall'app: ⚙️ → **Configura IA**. Le chiavi vere iniziano per `AIza` e sono lunghe ~39 caratteri. Dalla v2.9.2 l'app riconosce da sola i segnaposto: senza chiave valida usa il motore locale e te lo dice, senza più errori fuorvianti.

## Opzione A — Render (consigliata, gratuita) {#render}

Render offre un piano **free** con un servizio web Node: si addormenta dopo 15 minuti senza traffico (la prima richiesta dopo il riposo impiega ~30 secondi) e il database SQLite persiste su disco.

1. Crea un account su <https://render.com> e premi **New + → Web Service**.
2. Collega il repository GitHub che contiene i file di CyberCalendar (caricali con `git push`), oppure scegli **Deploy from public repo**. Alternativa rapida: **New + → Web Service → "Deploy an existing image"** con l'immagine Docker del file `Dockerfile` dello zip.
3. Imposta:
   - **Build command**: `npm install`
   - **Start command**: `node server.js`
   - **Instance type**: Free
4. In **Environment** aggiungi le variabili della tabella sopra (`PUBLIC_URL`, `REDIRECT_URI`, `GEMINI_API_KEY`, e le `GOOGLE_*` per il login Google — nessuna variabile email esiste più, i codici si mostrano in pagina).
5. Il file `render.yaml` già presente nello zip configura tutto questo da solo (Blueprint): su Render scegli **New + → Blueprint** e carica il repository: le impostazioni arrivano precompilate.
6. Al termine Render ti dà l'URL `https://tuo-app.onrender.com`: mettilo in `PUBLIC_URL` e `REDIRECT_URI` (Render → Environment) e ridistribuisci (Make dummy commit → Deploy).
7. **Google Console** (per il login Google): aggiungi `https://tuo-app.onrender.com/oauth2callback` tra gli *Authorized redirect URIs* dell'OAuth client (stesso client del `.env`), come descritto più avanti.

## Opzione B — Fly.io (gratis fino a 3 macchine virtuali)

1. Installa la CLI: `npm install -g @flydotio/flyctl` poi `fly auth signup`.
2. Dalla cartella dell'app: `fly launch --no-deploy` (usa il `Dockerfile` dello zip).
3. `fly secrets set PUBLIC_URL=https://tuo-app.fly.dev REDIRECT_URI=https://tuo-app.fly.dev/oauth2callback GEMINI_API_KEY=…`
4. `fly deploy` e poi `fly open`.

## Opzione C — Tuo server/PC con Cloudflare Tunnel (senza costo, dominio non serve)

Per tenere il server sul **tuo computer** (magari quello di scuola/casa) e renderlo raggiungibile comunque da internet:

1. Avvia l'app: `start.bat` (Windows) o `start.sh` (Linux/Mac) — la console mostra `http://localhost:3000`.
2. Installa `cloudflared`: <https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads/>.
3. Esegui:
   ```bash
   cloudflared tunnel --url http://localhost:3000
   ```
   Cloudflare crea un indirizzo pubblico temporaneo `https://xxx.trycloudflare.com` (nessun account richiesto, nessuna installazione di server).
4. Copia quell'indirizzo nelle variabili `PUBLIC_URL` e `REDIRECT_URI` (nel `.env`) e riavvia l'app.
5. L'indirizzo cambia a ogni riavvio di `cloudflared`: per uno fisso crea un tunnel con nome (`cloudflared tunnel login`, `cloudflared tunnel create scuola`) e collegalo a un dominio tuo su Cloudflare.

## Configurare Google per il login (una volta sola)

Se hai messo le credenziali Google nel `.env` (opzionale) e il bottone «Accedi con Google» restituisce `redirect_uri_mismatch` o `invalid_client`:

1. Apri <https://console.cloud.google.com/apis/credentials> con l'account Google con cui furono create.
2. Trova l'**OAuth client ID** il cui valore inizia come `GOOGLE_CLIENT_ID` del `.env` (es. `10377…`).
3. In **Authorized redirect URIs** aggiungi il `REDIRECT_URI` del tuo deploy (es. `https://tuo-app.onrender.com/oauth2callback`) e salva. Tieni anche `http://localhost:3000/oauth2callback` per lo sviluppo locale.
4. Se l'app è in modalità **Testing**: in *OAuth consent screen* → **Test users** aggiungi le email che devono poter accedere (altrimenti Google blocca con `access_denied`), oppure premi **Publish app**.
5. Attendi 1-5 minuti (la propagazione delle modifiche OAuth non è istantanea) e riprova il bottone.

## Verificare che tutto funzioni (checklist finale)

- [ ] Apri `https://tuo-app…/api/info-pubblica`: deve rispondere `"google_login": true` e `"ia_configurata": true` (o `false` se usi solo il motore locale).
- [ ] «Accedi con Google» dalla schermata di accesso: appare il consenso Google (email + Gmail di sola lettura + Calendar) e rientri loggato.
- [ ] Bottone **📧 Gmail** nell'app: legge le email degli ultimi 14 giorni e propone gli impegni con **nome e data** (con la chiave Gemini usa l'IA; senza, il parser locale nome+data).
- [ ] ⚙️ → Configura IA: incolla la chiave `AIza…` e premi Salva: deve dire «IA configurata e verificata».
- [ ] `/api/diagnostica` mostra versione 2.9.2 e Gemini ok.

## Note sulla persistenza

- Il database `database.db` (SQLite) vive sul disco del servizio: su Render free il disco persiste tra i deploy ma conviene un **backup periodico** scaricando il file (per esempio con l'export .ics dell'app come copia leggibile).
- SuFly.io monta un volume: `fly volumes create data --size 1` e imposta `DATABASE_PATH=/data/database.db`.
- Se preferisci non gestire nulla: carica su Render anche un **Blueprint** dal `render.yaml` incluso (servizio web + disco da 1 GB).
