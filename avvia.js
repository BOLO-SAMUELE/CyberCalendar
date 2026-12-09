#!/usr/bin/env node
/*
 * Avviatore di CyberCalendar.
 * Controlla l'ambiente, installa i pacchetti mancanti, avvia il server, ASPETTA che risponda davvero
 * e solo allora apre l'app. Se qualcosa non va, spiega cosa e come risolvere.
 *
 * Variabili utili (solo per prove): AVVIA_NO_BROWSER=1  AVVIA_NO_INSTALL=1  AVVIA_BROWSER=normale
 */
'use strict';
const { spawn, spawnSync } = require('child_process');
const http = require('http');
const net = require('net');
const fs = require('fs');
const path = require('path');

process.chdir(__dirname);
const IS_WIN = process.platform === 'win32';
const LOG_DIR = path.join(__dirname, 'logs');
const LOG_FILE = path.join(LOG_DIR, 'server.log');

// ---------------------------------------------------------------- output
const ok = m => console.log(`  [OK] ${m}`);
const avv = m => console.log(`  [!!] ${m}`);
const info = m => console.log(`       ${m}`);
function titolo(t) { console.log(`\n=== ${t} ===`); }

function fatale(problema, soluzioni = [], tail = []) {
    console.log('\n----------------------------------------------------------');
    console.log(`  [X] ${problema}`);
    if (tail.length) { console.log('\n  Ultime righe del server:'); tail.slice(-12).forEach(r => console.log('     | ' + r)); }
    if (soluzioni.length) { console.log('\n  Come risolvere:'); soluzioni.forEach((s, i) => console.log(`   ${i + 1}. ${s}`)); }
    console.log(`\n  Dettagli completi nel file: ${LOG_FILE}`);
    console.log('----------------------------------------------------------');
    process.exit(1);
}

const dormi = ms => new Promise(r => setTimeout(r, ms));

// ---------------------------------------------------------------- lettura .env (senza dipendenze)
function leggiEnv() {
    const out = {};
    try {
        for (const riga of fs.readFileSync('.env', 'utf8').split(/\r?\n/)) {
            const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/.exec(riga);
            if (m && !riga.trim().startsWith('#')) out[m[1]] = m[2].replace(/^["']|["']$/g, '');
        }
    } catch { /* .env assente */ }
    return out;
}

// ---------------------------------------------------------------- rete
function richiesta(url, timeout = 2500) {
    return new Promise(resolve => {
        const req = http.get(url, { timeout }, res => {
            let d = ''; res.on('data', c => d += c);
            res.on('end', () => { try { resolve({ stato: res.statusCode, json: JSON.parse(d) }); } catch { resolve({ stato: res.statusCode, json: null }); } });
        });
        req.on('timeout', () => { req.destroy(); resolve(null); });
        req.on('error', () => resolve(null));
    });
}
const portaLibera = porta => new Promise(resolve => {
    const s = net.createServer();
    s.once('error', () => resolve(false));
    s.once('listening', () => s.close(() => resolve(true)));
    s.listen(porta);
});
const eCyberCalendar = async porta => {
    const r = await richiesta(`http://127.0.0.1:${porta}/api/salute`);
    return !!(r && r.json && r.json.app === 'cybercalendar');
};

// ---------------------------------------------------------------- apertura browser (finestra "da app")
function trovaBrowserApp() {
    const e = process.env;
    let candidati = [];
    if (IS_WIN) {
        const pf = [e['ProgramFiles'], e['ProgramFiles(x86)'], e['LocalAppData']].filter(Boolean);
        for (const base of pf) {
            candidati.push(path.join(base, 'Microsoft', 'Edge', 'Application', 'msedge.exe'));
            candidati.push(path.join(base, 'Google', 'Chrome', 'Application', 'chrome.exe'));
            candidati.push(path.join(base, 'BraveSoftware', 'Brave-Browser', 'Application', 'brave.exe'));
        }
    } else if (process.platform === 'darwin') {
        candidati = ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge', '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser'];
    } else {
        for (const nome of ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser', 'microsoft-edge', 'brave-browser']) {
            for (const d of (e.PATH || '').split(':')) candidati.push(path.join(d, nome));
        }
    }
    return candidati.find(p => { try { return fs.statSync(p).isFile(); } catch { return false; } }) || null;
}

function apriBrowser(url) {
    if (process.env.AVVIA_NO_BROWSER) return 'saltato';
    const exe = process.env.AVVIA_BROWSER === 'normale' ? null : trovaBrowserApp();
    try {
        if (exe) {
            spawn(exe, [`--app=${url}`, '--window-size=1280,860'], { detached: true, stdio: 'ignore' }).unref();
            return 'finestra app';
        }
        if (IS_WIN) spawn('cmd', ['/c', 'start', '""', url], { detached: true, stdio: 'ignore', windowsVerbatimArguments: true }).unref();
        else spawn(process.platform === 'darwin' ? 'open' : 'xdg-open', [url], { detached: true, stdio: 'ignore' }).unref();
        return 'browser predefinito';
    } catch { return null; }
}

// ---------------------------------------------------------------- diagnosi dell'errore del server
function diagnosi(tail) {
    const t = tail.join('\n');
    let m;
    if (/PORTA_OCCUPATA|EADDRINUSE/.test(t)) return { problema: 'La porta è occupata da un altro programma.', soluzioni: ['Chiudi altre finestre nere di CyberCalendar già aperte.', 'Oppure scrivi PORT=3001 nel file .env e riavvia.'] };
    if ((m = /Cannot find module '([^']+)'/.exec(t))) return { problema: `Manca il pacchetto "${m[1]}".`, reinstalla: true, soluzioni: ['Elimina la cartella node_modules e rilancia start.bat (con internet attivo).', 'Se l\'errore resta, disattiva temporaneamente l\'antivirus durante "npm install".'] };
    if (/NODE_MODULE_VERSION|was compiled against|not a valid Win32|invalid ELF|ERR_DLOPEN_FAILED/.test(t)) return { problema: 'Il pacchetto sqlite3 non è compatibile con questa versione di Node.', soluzioni: ['Installa Node.js 22 LTS da https://nodejs.org (così usa l\'SQLite integrato).', 'Poi elimina la cartella node_modules e rilancia start.bat.'] };
    if (/Nessun motore SQLite/.test(t)) return { problema: 'Nessun motore di database disponibile.', soluzioni: ['Installa Node.js 22 LTS da https://nodejs.org e rilancia start.bat.'] };
    if (/SyntaxError/.test(t)) return { problema: 'Un file del progetto è danneggiato.', soluzioni: ['Estrai di nuovo lo zip in una cartella nuova (non aprirlo dall\'anteprima di Windows).'] };
    if (/EACCES|EPERM|EROFS/.test(t)) return { problema: 'Windows non permette di scrivere in questa cartella.', soluzioni: ['Sposta la cartella CyberCalendar in Documenti o sul Desktop (non in Program Files, né dentro lo zip).'] };
    return { problema: 'Il server si è fermato con un errore.', soluzioni: ['Copia le righe qui sopra (o il file logs/server.log) e mandale per farti aiutare.'] };
}

// ---------------------------------------------------------------- avvio
(async function main() {
    console.log('\n  CYBERCALENDAR - avvio controllato');
    fs.mkdirSync(LOG_DIR, { recursive: true });
    fs.appendFileSync(LOG_FILE, `\n\n===== ${new Date().toISOString()} | Node ${process.version} | ${process.platform} =====\n`);

    // 1) Node
    titolo('1/5 Ambiente');
    const [maggiore, minore] = process.versions.node.split('.').map(Number);
    if (maggiore < 18) fatale(`Node.js ${process.version} è troppo vecchio (serve almeno la 18).`, ['Installa la versione LTS da https://nodejs.org (consigliata la 22) e rilancia start.bat.']);
    ok(`Node.js ${process.version}`);
    if (IS_WIN && /[\\/](Temp|Temp\d+_[^\\/]*\.zip)[\\/]/i.test(__dirname + path.sep)) {
        avv('Sembra che tu stia avviando il programma DA DENTRO lo zip.');
        info('Chiudi, fai clic destro sullo zip > "Estrai tutto…", poi avvia start.bat dalla cartella estratta.');
    }

    // 2) .env
    const e0 = leggiEnv();
    // v2.9.3: .env.example eliminato: se manca .env lo creiamo noi minimale (solo API key)
    if (!fs.existsSync('.env')) {
        fs.writeFileSync('.env', 'PORT=3000\nGEMINI_API_KEY=\n');
        avv('File .env mancante: creato. Aprilo e incolla la tua chiave di https://aistudio.google.com/apikey su GEMINI_API_KEY (chiave AIza… oppure AQ.…).');
    }
    const env = leggiEnv();
    const chiave = (env.GEMINI_API_KEY || '').trim();
    if (!chiave || /incolla_qui|tua_chiave/i.test(chiave)) avv('GEMINI_API_KEY non impostata nel file .env: l\'IA userà il motore locale (il resto dell\'app funziona uguale).');
    else ok('Chiave Gemini presente nel .env');
    // v2.9.3: OAuth Google rimosso dal .env (l'app funziona con la sola API key): nessun avviso

    // 3) pacchetti
    titolo('2/5 Pacchetti');
    const dipendenze = Object.keys(require('./package.json').dependencies || {});
    const risolvi = d => { try { require.resolve(d, { paths: [__dirname] }); return true; } catch { try { require.resolve(d); return true; } catch { return false; } } };
    let mancanti = dipendenze.filter(d => !risolvi(d));
    const installa = () => {
        console.log('  Installo i pacchetti (solo la prima volta, può richiedere qualche minuto)...\n');
        const r = spawnSync('npm', ['install', '--no-audit', '--no-fund'], { stdio: 'inherit', shell: true });
        return r.status === 0;
    };
    if (mancanti.length) {
        if (process.env.AVVIA_NO_INSTALL) fatale(`Pacchetti mancanti: ${mancanti.join(', ')}`, ['Esegui "npm install" nella cartella del progetto.']);
        avv(`Mancano: ${mancanti.join(', ')}`);
        if (!installa()) fatale('"npm install" non è riuscito.', [
            'Controlla di essere connesso a internet.', 'Disattiva temporaneamente antivirus/VPN e riprova.',
            'Elimina la cartella node_modules (se esiste) e rilancia start.bat.', 'Copia l\'errore di npm qui sopra per farti aiutare.']);
        mancanti = dipendenze.filter(d => !risolvi(d));
        if (mancanti.length) fatale(`Dopo l'installazione mancano ancora: ${mancanti.join(', ')}`, ['Elimina la cartella node_modules e rilancia start.bat.']);
    }
    ok('Pacchetti installati');
    const sqliteOk = spawnSync(process.execPath, ['-e', "require('sqlite3')"], { stdio: 'ignore' }).status === 0;
    const nodeSqlite = maggiore > 22 || (maggiore === 22 && minore >= 5);
    if (sqliteOk) ok('Database: sqlite3');
    else if (nodeSqlite) ok('Database: SQLite integrato in Node (sqlite3 non disponibile, nessun problema)');
    else fatale('Nessun motore di database utilizzabile.', ['Installa Node.js 22 LTS da https://nodejs.org (contiene SQLite) e rilancia start.bat.']);

    // 4) porta
    titolo('3/5 Porta di rete');
    let porta = parseInt(process.env.PORT || env.PORT, 10) || 3000;
    const portaIniziale = porta;
    if (!(await portaLibera(porta))) {
        if (await eCyberCalendar(porta)) {
            ok(`CyberCalendar è già acceso sulla porta ${porta}.`);
            const come = apriBrowser(`http://localhost:${porta}`);
            console.log(come && come !== 'saltato' ? `\n  Apro l'app (${come}). Puoi chiudere questa finestra.\n` : `\n  Apri http://localhost:${porta} nel browser.\n`);
            process.exit(0);
        }
        avv(`La porta ${porta} è usata da un altro programma: cerco una porta libera...`);
        let trovata = null;
        for (let p = porta + 1; p <= porta + 30; p++) if (await portaLibera(p)) { trovata = p; break; }
        if (!trovata) fatale('Nessuna porta libera trovata.', ['Riavvia il computer e riprova.']);
        porta = trovata;
    }
    ok(`Porta ${porta}`);

    const envFiglio = { ...process.env, PORT: String(porta) };
    if (porta !== portaIniziale) {
        envFiglio.REDIRECT_URI = `http://localhost:${porta}/oauth2callback`;
        avv(`Uso la porta ${porta} al posto della ${portaIniziale}.`);
        info(`Il login Google funziona solo se in Google Cloud Console è registrato: ${envFiglio.REDIRECT_URI}`);
    }

    // 5) server
    titolo('4/5 Avvio del server');
    const coda = [];
    const registra = (buf, flusso) => {
        const testo = buf.toString();
        flusso.write(testo);
        fs.appendFileSync(LOG_FILE, testo);
        testo.split(/\r?\n/).filter(Boolean).forEach(r => { coda.push(r); if (coda.length > 80) coda.shift(); });
    };
    let pronto = false, ritentato = false, figlio = null, terminando = false;

    const lancia = () => {
        figlio = spawn(process.execPath, ['server.js'], { env: envFiglio, stdio: ['ignore', 'pipe', 'pipe'] });
        figlio.stdout.on('data', b => registra(b, process.stdout));
        figlio.stderr.on('data', b => registra(b, process.stderr));
        figlio.on('error', e => fatale(`Impossibile avviare il server: ${e.message}`));
        figlio.on('exit', async codice => {
            if (terminando) return;
            const d = diagnosi(coda);
            if (!pronto && d.reinstalla && !ritentato && !process.env.AVVIA_NO_INSTALL) {
                ritentato = true; coda.length = 0;
                avv('Pacchetto mancante: provo a reinstallare e riavviare...');
                if (installa()) return lancia();
            }
            fatale(pronto ? 'Il server si è fermato.' : `Il server non è partito. ${d.problema}`, d.soluzioni, coda);
        });
    };
    lancia();

    // aspetta che risponda davvero (max 45 s)
    const inizio = Date.now();
    while (!pronto && Date.now() - inizio < 45000) {
        await dormi(400);
        pronto = await eCyberCalendar(porta);
    }
    if (!pronto) { terminando = true; try { figlio.kill(); } catch { /* già chiuso */ } fatale('Il server non risponde dopo 45 secondi.', ['Controlla antivirus/firewall e riprova.', 'Se hai un programma che usa la porta ' + porta + ', chiudilo.'], coda); }
    ok(`Server attivo (${((Date.now() - inizio) / 1000).toFixed(1)} s)`);

    // "localhost" a volte punta a un indirizzo IPv6 diverso: se non risponde uso 127.0.0.1
    const viaLocalhost = await richiesta(`http://localhost:${porta}/api/salute`);
    const base = viaLocalhost && viaLocalhost.json && viaLocalhost.json.app === 'cybercalendar' ? `http://localhost:${porta}` : `http://127.0.0.1:${porta}`;
    if (base.includes('127.0.0.1')) avv('"localhost" non risponde su questo PC: uso 127.0.0.1.');

    // 6) controlli finali
    titolo('5/5 Servizi');
    const diag = await richiesta(`http://127.0.0.1:${porta}/api/diagnostica`, 25000);
    if (diag && diag.json) {
        const d = diag.json;
        d.gemini && d.gemini.ok ? ok(`Gemini funziona (modello ${d.gemini.modello_scelto})`) : avv(`Gemini NON risponde: ${(d.gemini && d.gemini.errore) || 'errore sconosciuto'}`);
        const emailTxt = d.email_registrazione || '';
        if (/mostrati in pagina/.test(emailTxt)) ok('Codici di verifica: mostrati in pagina (zero configurazione email).');
        else if (emailTxt) avv(`Email: ${emailTxt}`);
        d.google_login && d.google_login.client_id_presente ? ok(`Login Google configurato (redirect: ${d.google_login.redirect_uri_da_registrare})`) : avv('Login Google non configurato.');
        info(`Versione: ${d.versione || '2.0.0'}`);
    }
    const lan = await richiesta(`http://127.0.0.1:${porta}/api/info`);

    console.log('\n==========================================================');
    console.log(`  PRONTO!   Sul computer:  ${base}`);
    if (lan && lan.json && lan.json.rete && lan.json.rete.length) console.log(`            Sul telefono:  ${lan.json.rete[0]}   (stessa rete Wi-Fi)`);
    console.log('  NON chiudere questa finestra: spegne il server.');
    console.log('  Per fermarlo: Ctrl+C.');
    console.log('==========================================================\n');
    const come = apriBrowser(base);
    if (come === null) info(`Non sono riuscito ad aprire il browser: apri ${base} a mano.`);
    else if (come !== 'saltato') info(`Aperto in: ${come}.`);

    const chiudi = () => { terminando = true; try { figlio.kill(); } catch { /* già chiuso */ } process.exit(0); };
    process.on('SIGINT', chiudi); process.on('SIGTERM', chiudi);
})().catch(e => fatale(`Errore imprevisto dell'avviatore: ${e.message}`));
