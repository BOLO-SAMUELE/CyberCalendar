# GUIDA: accesso a CyberCalendar (senza configurazione email)

## Come si entra

Ci sono tre modi, in ordine di comodità:

1. **«Accedi con Google»** (consigliato): un clic, OAuth 2.0 con le API ufficiali di Google. Richiede le due righe Google nel `.env` (vedi sotto).
2. **Email + password**: alla registrazione il codice di verifica a 6 cifre compare **direttamente nella pagina** — nessuna email da configurare, nessuna password per le app, nessun SMTP. Vale 10 minuti.
3. **Ospite**: provi l'app subito senza account.

## Perché non c'è più l'email

Dalla v3.0.0 l'invio email (SMTP) è stato **rimosso per scelta dell'utente**: non esistono più `SMTP_HOST`, `SMTP_PASS` né simili nel `.env`. I codici di verifica e di accesso si mostrano sempre in pagina. Se un domani volessi riceverli per email, si può riaggiungere un modulo di invio — ma oggi tutto funziona senza.

## Attivare il login Google (2 minuti)

1. Apri <https://console.cloud.google.com/apis/credentials> con il tuo account Google.
2. «Crea credenziali» → **ID client OAuth** → tipo **Applicazione Web**.
3. In «URI di reindirizzamento autorizzati» aggiungi: `http://localhost:3000/oauth2callback`
   (se pubblichi l'app online, aggiungi anche `https://tuodominio/oauth2callback`).
4. Copia **Client ID** e **Client Secret** nelle ultime due righe del file `.env`:

```
GOOGLE_CLIENT_ID=inserisci QUI il client id.apps.googleusercontent.com
GOOGLE_CLIENT_SECRET=inserisci qui il secret
```

5. Riavvia (`start.bat`). Il bottone «Accedi con Google» ora entra davvero: Google crea la sessione e l'app ti riconosce.

Con Google collegato hai anche la **lettura automatica di Gmail** e **Calendar** (il collegamento si fa dal profilo, bottone «Collega» sotto la riga Google). L'app non vede mai la password: puoi revocare l'accesso in ogni momento da <https://myaccount.google.com/permissions>.

## Se qualcosa non va

| Problema | Causa | Rimedio |
|---|---|---|
| Il bottone Google dice «non configurato» | `.env` senza Client ID/Secret | Riempili come sopra e riavvia |
| Google risponde «redirect_uri_mismatch» | URI di reindirizzamento mancante su Google Cloud | Aggiungi `http://localhost:3000/oauth2callback` (esatto, senza `/` finale) |
| Google rifiuta le credenziali | ID/Secret copiati male (spazi, virgolette) | Ricopiali da Credenziali, senza spazi |
| «Email non ancora verificata» al login | Registrazione lasciata a metà | Si torna alla schermata del codice: il codice si vede in pagina |
| Codice «scaduto» | Passati più di 10 minuti | «Invia di nuovo il codice» (attesa 30 secondi) |

## Test rapido

Avvia l'app, scheda **Registrati**: sotto il bottone compare subito il codice a 6 cifre bello visibile — `xxxxxx` — da reinserire nel campo. Nessuna configurazione richiesta.

## Sicurezza

- Il codice è monouso, hash SHA-256 nel database: anche il server non lo conosce in chiaro dopo avertelo mostrato.
- Massimo 5 tentativi errati, poi serve rigenerarlo; limiti anti-abuso per email e IP.
- Le password sono hashate con **scrypt** (salt per utente); il login Google passa solo per le API ufficiali.
