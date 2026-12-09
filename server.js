require('dotenv').config();

const express = require('express');
const { google } = require('googleapis');
const cors = require('cors');
const helmet = require('helmet');
const compression = require('compression');
const morgan = require('morgan');
const multer = require('multer');
const pdfParse = require('pdf-parse/lib/pdf-parse.js');
const path = require('path');
const crypto = require('crypto');
const os = require('os');
const fs = require('fs');

const gemini = require('./gemini');
const dbQuery = require('./db');
const A = require('./auth');
const postarealte = require('./postarealte');
const envfile = require('./envfile');

const app = express();
const PORT = process.env.PORT || 3000;
const TIMEZONE = 'Europe/Rome';
const SESSIONE_GIORNI = 30;
const DEV = process.env.NODE_ENV !== 'production';
// v2.9.2: dietro un proxy di deploy (Render, Fly, Cloudflare…) servono IP reale e schema https
if (process.env.TRUST_PROXY || process.env.PUBLIC_URL) app.set('trust proxy', true);

// ---------------------------------------------------------------
// 0. SICUREZZA & PERFORMANCE
// ---------------------------------------------------------------
app.use(helmet({
    contentSecurityPolicy: {
        directives: {
            defaultSrc: ["'self'"],
            scriptSrc: ["'self'", 'https://cdn.jsdelivr.net', "'unsafe-inline'"],
            // l'UI usa gestori onclick inline: senza questa direttiva helmet li blocca
            // (script-src-attr 'none' di default) e i pulsanti non rispondono
            scriptSrcAttr: ["'unsafe-inline'"],
            styleSrc: ["'self'", 'https://fonts.googleapis.com', "'unsafe-inline'"],
            fontSrc: ["'self'", 'https://fonts.gstatic.com', 'data:'],
            imgSrc: ["'self'", 'data:', 'blob:'],
            connectSrc: ["'self'", 'https://generativelanguage.googleapis.com'],
            frameAncestors: ["'none'"],
            formAction: ["'self'"]
        }
    },
    crossOriginEmbedderPolicy: false,
    crossOriginOpenerPolicy: { policy: 'same-origin-allow-popups' }
}));
app.use(compression());
app.use(cors());
app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: true }));
if (DEV) app.use(morgan('tiny'));

// Cache statica aggressiva per file immutabili (hash-named), breve per HTML
const maxAgeStatic = 30 * 24 * 3600; // 30 giorni per asset (logo, icone, css, js)
app.use('/public', express.static(path.join(__dirname, 'public'), {
    maxAge: maxAgeStatic,
    immutable: false,
    setHeaders: (res, p) => {
        if (/\.(png|ico|jpg|svg|webp|woff2?)$/.test(p)) res.setHeader('Cache-Control', 'public, max-age=2592000, immutable');
        else if (/\.(css|js)$/.test(p)) res.setHeader('Cache-Control', 'public, max-age=86400, must-revalidate');
        else if (/\.html$/.test(p)) res.setHeader('Cache-Control', 'no-cache');
    }
}));
app.use(express.static(path.join(__dirname, 'public'), {
    setHeaders: (res, p) => {
        if (/\.(png|ico|jpg|svg|webp)$/.test(p)) res.setHeader('Cache-Control', 'public, max-age=2592000, immutable');
        else if (/\.(css|js)$/.test(p)) res.setHeader('Cache-Control', 'public, max-age=86400, must-revalidate');
        else if (/\.html$/.test(p)) res.setHeader('Cache-Control', 'no-cache');
    }
}));
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024 } });

// ---------------------------------------------------------------
// 1. GEMINI: estrazione eventi
// ---------------------------------------------------------------
const SCHEMA_EVENTI = {
    type: 'OBJECT',
    properties: {
        eventi: {
            type: 'ARRAY',
            items: {
                type: 'OBJECT',
                properties: {
                    titolo: { type: 'STRING', description: 'Titolo breve (max 70 caratteri)' },
                    data: { type: 'STRING', description: 'Formato YYYY-MM-DD' },
                    ora: { type: 'STRING', description: 'Formato HH:MM (24h). Se non indicata: 08:00' },
                    descrizione: { type: 'STRING', description: 'Dettagli utili: aula, materia, cosa portare' },
                    luogo: { type: 'STRING', description: 'Luogo dell\'impegno se indicato (es. aula magna, palestra 2, laboratorio di chimica). Stringa vuota se assente.' },
                    categoria: { type: 'STRING', enum: ['scolastico', 'personale', 'entrambi'] },
                    tipo: { type: 'STRING', enum: ['verifica', 'interrogazione', 'compito', 'gita', 'riunione', 'scadenza', 'visita medica', 'sport', 'appuntamento', 'compleanno', 'altro'], description: 'Tipo di impegno (solo se riconoscibile dal testo, altrimenti "altro")' }
                },
                required: ['titolo', 'data']
            }
        }
    },
    required: ['eventi']
};
const RE_DATA = /^\d{4}-\d{2}-\d{2}$/;
const RE_ORA = /^([01]\d|2[0-3]):[0-5]\d$/;

// tipi di impegno riconosciuti, per categoria (usati anche dal frontend via /api/info-pubblica)
const TIPI_SCOLASTICI = ['verifica', 'interrogazione', 'compito', 'gita', 'riunione', 'scadenza', 'altro'];
const TIPI_PERSONALI = ['visita medica', 'sport', 'appuntamento', 'compleanno', 'altro'];
const TIPI_VALIDI = new Set([...TIPI_SCOLASTICI, ...TIPI_PERSONALI]);
const normalizzaTipo = t => TIPI_VALIDI.has(String(t || '').toLowerCase()) ? String(t).toLowerCase() : 'altro';
// formato classi italiane: anno (1-2 cifre) + sezione (1 lettera) + eventuale indirizzo (es. 4BINFO, 3A, 5CAT, 4BMEC)
const RE_CLASSE = /^[0-9]{1,2}[A-Z][A-Z0-9]{0,5}$/;
const normalizzaClasse = c => {
    const s = String(c || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    return RE_CLASSE.test(s) ? s : null;
};

async function estraiEventi(testo, fonteNome) {
    if (!testo || !testo.trim()) return [];
    const oggi = new Date().toLocaleDateString('sv-SE', { timeZone: TIMEZONE });
    const prompt =
`Sei l'assistente di agenda di uno studente di scuola superiore italiana.
Dal testo seguente (${fonteNome}) estrai TUTTI gli impegni con una data precisa:
verifiche, interrogazioni, riunioni, scadenze, uscite didattiche, assemblee, colloqui.
Regole:
- Oggi è ${oggi} (fuso ${TIMEZONE}). Risolvi "domani", "lunedì prossimo" ecc. partendo da oggi.
- Se manca l'anno, usa il prossimo anno in cui la data sia futura o odierna.
- Ignora pubblicità, newsletter e testi senza una data concreta: in quel caso restituisci "eventi": [].
- Non inventare date o orari che non sono nel testo.
- Categoria "scolastico" per attività di scuola (comprese gite, open day e riunioni fuori orario), "personale" per il resto (visite mediche, sport, appuntamenti...).
- "tipo" descrive la natura dell'impegno: verifica, interrogazione, compito, gita, riunione, scadenza per gli scolastici; visita medica, sport, appuntamento, compleanno per i personali. Se non riconoscibile: "altro".
- Compila "luogo" solo se il testo indica dove si svolge l'impegno (es. aula magna, palestra, laboratorio di fisica).

TESTO:
"""
${testo.slice(0, 12000)}
"""`;
    const json = await gemini.generaJSON(prompt, SCHEMA_EVENTI);
    return (json.eventi || [])
        .filter(e => e && e.titolo && RE_DATA.test(e.data || ''))
        .map(e => ({
            titolo: String(e.titolo).slice(0, 120),
            data: e.data,
            ora: RE_ORA.test(e.ora || '') ? e.ora : '08:00',
            descrizione: e.descrizione || '',
            luogo: String(e.luogo || '').slice(0, 80),
            categoria: ['personale', 'entrambi'].includes(e.categoria) ? e.categoria : 'scolastico',
            tipo: normalizzaTipo(e.tipo),
            fonte: fonteNome
        }));
}

// v2.9.2: parser email LOCALE (stesso motore dell'app, estrazione.js) — funziona senza chiave Gemini.
// Cerca «nome + data» sia nell'oggetto sia nel corpo dell'email e propone l'evento.
function estraiEventiLocale(testo, fonteNome) {
    const MESI = { gennaio: 1, febbraio: 2, marzo: 3, aprile: 4, maggio: 5, giugno: 6, luglio: 7, agosto: 8, settembre: 9, ottobre: 10, novembre: 11, dicembre: 12 };
    const RX_MESI = Object.keys(MESI).join('|');
    const pad2 = n => String(n).padStart(2, '0');
    const isoDi = d => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
    const oggi = new Date();
    const oggiIso = isoDi(oggi);
    const piuGiorni = n => { const d = new Date(oggi); d.setDate(d.getDate() + n); return isoDi(d); };
    const GIORNI = ['domenica', 'lunedì', 'martedì', 'mercoledì', 'giovedì', 'venerdì', 'sabato'];
    // "15 dicembre [2026]", "15/12[/2026]", "oggi/domani/dopodomani", "lunedì 30", "venerdì 12 dic"
    function trovaDate(frase) {
        const out = [];
        let m;
        const rx1 = new RegExp(`\\b(\\d{1,2})\\s+(?:del\\s+|di\\s+)?(${RX_MESI})(?:\\s+(\\d{4}))?`, 'gi');
        while ((m = rx1.exec(frase))) {
            const g = +m[1], me = MESI[m[2].toLowerCase()]; let a = m[3] ? +m[3] : null;
            if (!a) { let d = new Date(oggi.getFullYear(), me - 1, g); if (isoDi(d) < oggiIso) d = new Date(oggi.getFullYear() + 1, me - 1, g); a = d.getFullYear(); }
            const d = new Date(a, me - 1, g);
            if (d.getDate() === g && d.getMonth() === me - 1) out.push(isoDi(d));
        }
        const rx2 = /(\d{1,2})[/\.\-](\d{1,2})(?:[/\.\-](\d{2,4}))?/g;
        while ((m = rx2.exec(frase))) {
            const g = +m[1], me = +m[2]; let a = m[3] ? +m[3] : null;
            if (a !== null && a < 100) a += 2000;
            if (!a) { let d = new Date(oggi.getFullYear(), me - 1, g); if (isoDi(d) < oggiIso) d = new Date(oggi.getFullYear() + 1, me - 1, g); a = d.getFullYear(); }
            const d = new Date(a, me - 1, g);
            if (d.getDate() === g && d.getMonth() === me - 1) out.push(isoDi(d));
        }
        const rel = frase.match(/\b(oggi|domani|dopodomani)\b/i);
        if (rel) out.push(piuGiorni(rel[1].toLowerCase() === 'oggi' ? 0 : rel[1].toLowerCase() === 'domani' ? 1 : 2));
        // "lunedì 30" → prossimo lunedì-30 compatibile
        const rxDow = new RegExp(`\\b(${GIORNI.join('|')})\\s+(\d{1,2})(?:\\s+(?:di\\s+)?(${RX_MESI}))?`, 'i');
        const md = frase.match(rxDow);
        if (md) {
            const dow = GIORNI.indexOf(md[1].toLowerCase());
            const g = +md[2]; const me = md[3] ? MESI[md[3].toLowerCase()] : null;
            for (let y = 0; y <= 1; y++) for (let mo = me || 1; me ? mo <= me : mo <= 12; mo++) {
                const d = new Date(oggi.getFullYear() + y, mo - 1, g);
                if (d.getDate() === g && d.getDay() === dow && isoDi(d) >= oggiIso) { out.push(isoDi(d)); y = 2; break; }
                if (me) break;
            }
        }
        return [...new Set(out)];
    }
    // v2.9.6 (motore potenziato, pattern dal «Calendario Docenti Belluzzi»):
    // intervalli «dalle 15:00 alle 18:00», durate «due ore e trenta minuti», luoghi «aula magna»
    function normaOra(H, M) { if (H > 23) H = 23; return pad2(H) + ':' + pad2(M || 0); }
    function trovaIntervallo(frase) {
        const m = frase.match(/\bdalle?\s+(\d{1,2})(?:[.,:h]\s*)?(\d{2})?\s+(?:fino\s+alle|alle|alle\s+ore|a)\s+(\d{1,2})(?:[.,:h]\s*)?(\d{2})?\b/i);
        if (!m) return null;
        return { inizio: normaOra(+m[1], m[2] ? +m[2] : 0), fine: normaOra(+m[3], m[4] ? +m[4] : 0) };
    }
    function trovaDurataParole(frase) {
        const NUMW = { un: 1, una: 1, uno: 1, due: 2, tre: 3, quattro: 4, cinque: 5 };
        const m = frase.match(/\b(un|una|uno|due|tre|quattro|cinque)[\s'’]*or[ae]\b(?:\s+e\s+(?:mezz[oa]|trenta|quindici)(?:\s+minut[oi])?)?/i);
        if (!m) return null;
        let h = NUMW[m[1].toLowerCase()];
        if (m[2]) h += 0.5;
        return Math.round(h * 60); // minuti di durata
    }
    function trovaLuogo(frase) {
        const m = frase.match(/\b(aula magna|aula\s[a-z0-9]{1,4}|sala\s[a-z0-9 ]{2,18}|palestra[a-z0-9 ]{0,12}|laboratorio(?:\sdi)?[a-z0-9 ]{2,20}|biblioteca|teatro\s[a-z]{3,12}|segreteria(?:\sdidattica)?|presidenza|presso\s[^,.;:]{3,40})/i);
        return m ? m[0].replace(/\s+/g, ' ').replace(/^presso\s+/i, '').trim() : '';
    }
    function trovaOra(frase) {
        let m;
        // "alle 10:30", "dalle 9", "ore 14", "h. 23:59", "h 21", "per le 8", "ore 9.00", "alle 20 di sera"
        m = frase.match(/\b(?:dalle|alle|ore|per\s+le|a\s+partire\sdalle)\s+(\d{1,2})(?:[.,:h]\s*)?(\d{2})?\b/i)
            || frase.match(/\bh\s*[.:]?\s*(\d{1,2})[.:](\d{2})\b/i)
            || frase.match(/\b(\d{1,2})\s*[.,:]\s*(\d{2})\b/);
        if (!m) return null;
        let H = +m[1], M = m[2] !== undefined ? +m[2] : 0;
        if (/pomeriggio|sera|notte|stasera/i.test(frase) && H >= 1 && H < 12) H += 12;
        if (H > 23) H = 23;
        return pad2(H) + ':' + pad2(M || 0);
    }
    // v2.9.2: UN solo evento per data: unisce il NOME (spesso nell'oggetto) con l'ORA precisa (spesso nel corpo).
    // "h. 23:59" non deve spezzarsi sulla divisione delle frasi: lo si normalizza prima.
    const testoNorm = String(testo || '').replace(/\bh\.[ \t]*(?=\d)/gi, 'h ');
    const righe = testoNorm.split(/(?:\r?\n)+|(?:\.\s+|;\s+)/).map(r => r.trim()).filter(r => r.length > 3 && r.length < 600);
    const perData = new Map();
    for (const riga of righe) {
        const date = trovaDate(riga);
        if (!date.length) continue;
        const ora = trovaOra(riga);
        // v2.9.6: l'intervallo «dalle 15 alle 18» è più preciso di un'ora singola
        const intervallo = trovaIntervallo(riga);
        const luogo = trovaLuogo(riga) || null;
        for (const data of date) {
            const p = perData.get(data);
            if (!p) { perData.set(data, { rigaTitolo: riga, ora: intervallo ? intervallo.inizio : (ora || null), rigaDescr: riga, luogo, durata: trovaDurataParole(riga) }); continue; }
            if (!p.ora && (ora || intervallo)) { p.ora = intervallo ? intervallo.inizio : ora; p.rigaDescr = riga; }
            if (!p.luogo && luogo) p.luogo = luogo; // la riga col luogo completa le altre
        }
    }
    const out = [];
    for (const [data, p] of perData) {
        let titolo = p.rigaTitolo.replace(/\s+/g, ' ').replace(/^[\s–—•*\-]+/, '').trim();
        titolo = titolo
            .replace(/^oggetto:\s*/i, '')
            .replace(/^da:\s*[^@\n]+@[^\s]+\s*/i, '')
            .replace(new RegExp(`\\b\d{1,2}\s+(?:del\s+|di\s+)?(${RX_MESI})(?:\s+\d{4})?`, 'gi'), '')
            .replace(/\b\d{1,2}[/\.\-]\d{1,2}(?:[/\.\-]\d{2,4})?\b/g, '')
            .replace(/\b(?:dalle|alle|ore|per\s+le|a\s+partire\s+dalle)\s+\d{1,2}(?:[.,:]\d{2})?\b/gi, '')
            .replace(/\bh\s*\d{1,2}(?:[.,:]\d{2})?\b/gi, '')
            .replace(/\b\d{1,2}\s*[.,:]\s*\d{2}\b/g, '')
            .replace(/\b(oggi|domani|dopodomani)\b/gi, '')
            .replace(/\s+\b(?:il|lo|la|l'|un|uno|una|del|di|per|h|alle|in|presso|a)\b\s*$/i, '')
            .replace(/\s+\b(?:di|del|per|in|a)\b\s*$/i, '')
            // v2.9.6 (da Belluzzi cleanTitle): via gli incipit burocratici delle circolari
        titolo = titolo.replace(/^(?:il\s+)?(?:dirigente\s+scolastico|dirigente|preside|segreteria(?:\s+didattica)?|vicepresidenza|presidenza)\s+(?:convoca|informa|comunica)\s+(?:che\s+)?/i, '');
        titolo = titolo.replace(/^(?:si\s+comunica\s+che|comunichiamo\s+che|si\s+informa\s+che|si\s+informano\s+[a-z. ]{0,40}che|comunico\s+che|vi\s+comunico\s+che|avviso|si\s+convoca|il\s+dirigente\s+scolastico\s+convoca)\s*/i, '');
        // v2.9.6: la coda «per / si svolgerà …» si taglia dal verbo in poi:
        // «convoca il Collegio dei Docenti PER domani» → «Collegio dei Docenti»
        titolo = titolo
            .replace(/\s+(?:per|a|in|presso|si\s+svolge|si\s+svolgerà|si\s+terrà|si\s+tiene|verrà\s+(?:tenuto|svolto|convocato))\b[\s\S]*$/i, '')
            .replace(/\s+(?:svolgerà|terrà|si|verrà|convoca)\b.*$/i, '')
            .replace(/\s*[,.:;]\s*$/g, '')
            .replace(/\s{2,}/g, ' ').trim();
        // v2.9.6: il luogo esce dal titolo (sta già nel campo «luogo»)
        titolo = titolo.replace(new RegExp('\\s+(?:in|presso|in\\s)\\s+' + (p.luogo || 'zzzz').replace(/\s/g, '\\s+') + '\\s*$', 'i'), '').replace(/\s+/g, ' ').trim();
        if (titolo.length > 90) titolo = titolo.slice(0, 90).replace(/\s+\S*$/, '') + '…';
        if (!titolo || /^(da:|oggetto:)\s*$/i.test(titolo)) continue;
        const categoria = /(visita|medic|dentist|dottor|appuntamento|allenament|partita|palestra|sport|compleanno|birthday|ristorante|prenotazion|cena|festa)/i.test(p.rigaTitolo) ? 'personale'
            : /(verifica|interrogazion|compito|scuola|classe|prof|docente|gita|colloqui|riunione|assemblea|scadenza|consegn|interro|esame)/i.test(p.rigaTitolo) ? 'scolastico' : 'personale';
        const descr = (p.rigaDescr || '').slice(0, 300);
        out.push({
            titolo: titolo.charAt(0).toUpperCase() + titolo.slice(1),
            data, ora: p.ora || '08:00',
            descrizione: descr.length > 297 ? descr.slice(0, 297) + '…' : descr,
            categoria, tipo: 'altro', luogo: p.luogo || '',
            fonte: fonteNome || 'Email'
        });
    }
    return out;
}

// ---------------------------------------------------------------
// 2. DATABASE
// ---------------------------------------------------------------
async function inizializzaDB() {
    await dbQuery.run(`CREATE TABLE IF NOT EXISTS eventi (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id TEXT NOT NULL DEFAULT 'guest',
        titolo TEXT NOT NULL,
        data TEXT NOT NULL,
        ora TEXT NOT NULL,
        descrizione TEXT,
        fonte TEXT NOT NULL,
        categoria TEXT DEFAULT 'scolastico',
        notifica_minuti INTEGER DEFAULT 30,
        source_id TEXT,
        google_event_id TEXT,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )`);
    const colonne = (await dbQuery.all('PRAGMA table_info(eventi)')).map(c => c.name);
    if (!colonne.includes('source_id')) await dbQuery.run('ALTER TABLE eventi ADD COLUMN source_id TEXT');
    if (!colonne.includes('google_event_id')) await dbQuery.run('ALTER TABLE eventi ADD COLUMN google_event_id TEXT');
    // v2.4: tipo di impegno (verifica, interrogazione, gita...) e classe di destinazione
    if (!colonne.includes('tipo')) await dbQuery.run("ALTER TABLE eventi ADD COLUMN tipo TEXT NOT NULL DEFAULT 'altro'");
    if (!colonne.includes('classe')) await dbQuery.run('ALTER TABLE eventi ADD COLUMN classe TEXT');
    // v2.8: luogo dell'impegno (aula magna, palestra, laboratorio…)
    if (!colonne.includes('luogo')) await dbQuery.run('ALTER TABLE eventi ADD COLUMN luogo TEXT');
    try { await dbQuery.run('CREATE INDEX IF NOT EXISTS idx_eventi_cat_classe ON eventi(categoria, classe)'); } catch {}

    await dbQuery.run(`CREATE TABLE IF NOT EXISTS utenti (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        username TEXT NOT NULL UNIQUE COLLATE NOCASE,
        email TEXT UNIQUE COLLATE NOCASE,
        pass_hash TEXT,
        codice_hash TEXT,
        verificato INTEGER NOT NULL DEFAULT 0,
        ospite INTEGER NOT NULL DEFAULT 0,
        google_tokens TEXT,
        google_email TEXT,
        creato DATETIME DEFAULT CURRENT_TIMESTAMP
    )`);
    // v2.4: ruolo (studente/professore) e classe per gli impegni condivisi
    const colUtenti = (await dbQuery.all('PRAGMA table_info(utenti)')).map(c => c.name);
    if (!colUtenti.includes('ruolo')) await dbQuery.run("ALTER TABLE utenti ADD COLUMN ruolo TEXT NOT NULL DEFAULT 'studente'");
    if (!colUtenti.includes('classe')) await dbQuery.run('ALTER TABLE utenti ADD COLUMN classe TEXT');
    await dbQuery.run(`CREATE TABLE IF NOT EXISTS verifiche (
        user_id INTEGER PRIMARY KEY, codice_hash TEXT NOT NULL, scadenza INTEGER NOT NULL,
        tentativi INTEGER NOT NULL DEFAULT 0, inviato INTEGER NOT NULL DEFAULT 0
    )`);
    await dbQuery.run(`CREATE TABLE IF NOT EXISTS sessioni (
        token_hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL, scadenza INTEGER NOT NULL
    )`);
    // v2.5: codici OTP monouso per l'accesso con sola email (schermata principale)
    await dbQuery.run(`CREATE TABLE IF NOT EXISTS otp_accesso (
        email TEXT PRIMARY KEY, codice_hash TEXT NOT NULL, scadenza INTEGER NOT NULL,
        tentativi INTEGER NOT NULL DEFAULT 0, inviato INTEGER NOT NULL DEFAULT 0
    )`);
    await dbQuery.run(`CREATE TABLE IF NOT EXISTS gmail_lette (
        user_id TEXT NOT NULL, message_id TEXT NOT NULL, PRIMARY KEY (user_id, message_id)
    )`);
    // v2.9.5 «Posta in tempo reale»: account email POP3 (scolastico o personale)
    // dell'utente, con password cifrata (chiave CC_CHIAVE_POSTA nel .env)
    await dbQuery.run(`CREATE TABLE IF NOT EXISTS email_account (
        user_id TEXT PRIMARY KEY,
        email TEXT NOT NULL,
        host TEXT NOT NULL,
        porta INTEGER NOT NULL,
        tls INTEGER NOT NULL DEFAULT 1,
        utente_pop TEXT NOT NULL,
        password_cifrata TEXT NOT NULL,
        attivo INTEGER NOT NULL DEFAULT 1,
        creato_il DATETIME DEFAULT CURRENT_TIMESTAMP
    )`);
    // messaggi POP3 già analizzati (per non reinserire gli stessi eventi)
    await dbQuery.run(`CREATE TABLE IF NOT EXISTS pop3_lette (
        user_id TEXT NOT NULL, uid TEXT NOT NULL, PRIMARY KEY (user_id, uid)
    )`);
    // v2.9.6 «Comunicazioni»: le email lette dal watcher diventano un inbox
    // consultabile (presa visione + «Analizza» per creare l'impegno a mano)
    await dbQuery.run(`CREATE TABLE IF NOT EXISTS comunicazioni (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id TEXT NOT NULL,
        uid TEXT NOT NULL,
        canale TEXT NOT NULL DEFAULT 'pop3',
        da TEXT, oggetto TEXT,
        testo TEXT,
        ricevuta DATETIME,
        letta INTEGER NOT NULL DEFAULT 0,
        vista INTEGER NOT NULL DEFAULT 0,
        UNIQUE (user_id, uid)
    )`);
    await dbQuery.run('DELETE FROM sessioni WHERE scadenza < ?', [Date.now()]);
    // indici per performance
    try { await dbQuery.run('CREATE INDEX IF NOT EXISTS idx_eventi_uid_data ON eventi(user_id, data)'); } catch {}
    try { await dbQuery.run('CREATE INDEX IF NOT EXISTS idx_sessioni_uid ON sessioni(user_id)'); } catch {}
}

// ---------------------------------------------------------------
// 3. SESSIONI
// ---------------------------------------------------------------
async function creaSessione(userId) {
    const token = A.nuovoToken();
    await dbQuery.run('INSERT INTO sessioni (token_hash, user_id, scadenza) VALUES (?, ?, ?)',
        [A.sha256(token), userId, Date.now() + SESSIONE_GIORNI * 86400000]);
    return token;
}

async function utenteDaRichiesta(req) {
    const m = /^Bearer (.+)$/.exec(req.headers.authorization || '');
    if (!m) return null;
    const r = await dbQuery.all(
        `SELECT u.id, u.username, u.email, u.ospite, u.ruolo, u.classe, u.google_tokens, u.google_email
         FROM sessioni s JOIN utenti u ON u.id = s.user_id WHERE s.token_hash = ? AND s.scadenza > ?`,
        [A.sha256(m[1]), Date.now()]);
    return r[0] || null;
}

async function autentica(req, res, next) {
    try {
        const u = await utenteDaRichiesta(req);
        if (!u) return res.status(401).json({ errore: 'Sessione scaduta: accedi di nuovo.' });
        req.utente = u;
        req.uid = String(u.id);
        next();
    } catch (e) { res.status(500).json({ errore: e.message }); }
}

const eProfessore = u => u && u.ruolo === 'professore';
const profilo = u => ({
    id: u.id, username: u.username, email: u.email, ospite: !!u.ospite,
    ruolo: u.ruolo === 'professore' ? 'professore' : 'studente',
    classe: u.classe || null,
    google: !!u.google_tokens, google_email: u.google_email || null
});

// ---------------------------------------------------------------
// 4. EMAIL codici di verifica
// ---------------------------------------------------------------
async function generaEInviaCodice(utente) {
    // v3.0.0: SMTP rimosso per scelta dell'utente. Il codice di verifica (validità 10 minuti)
    // viene mostrato DIRETTAMENTE nella pagina di registrazione/accesso: entra con Google
    // oppure digita il codice a schermo. Nessuna configurazione email richiesta.
    const codice = A.nuovoOtp();
    await dbQuery.run(
        `INSERT INTO verifiche (user_id, codice_hash, scadenza, tentativi, inviato) VALUES (?, ?, ?, 0, ?)
         ON CONFLICT(user_id) DO UPDATE SET codice_hash = excluded.codice_hash, scadenza = excluded.scadenza, tentativi = 0, inviato = excluded.inviato`,
        [utente.id, A.sha256(codice), Date.now() + 10 * 60 * 1000, Date.now()]
    );
    return { ok: false, codice };
}

// ---------------------------------------------------------------
// 5. GOOGLE OAUTH + GMAIL + CALENDAR
// ---------------------------------------------------------------
const CLIENT_ID = process.env.GOOGLE_CLIENT_ID || '';
const CLIENT_SECRET = process.env.GOOGLE_CLIENT_SECRET || '';
// v2.9.2: online il redirect OAuth deve seguire l'URL PUBBLICO (https://…): REDIRECT_URI esplicito vince sempre
const REDIRECT_URI = process.env.REDIRECT_URI
    || (process.env.PUBLIC_URL ? `${String(process.env.PUBLIC_URL).replace(/\/$/, '')}/oauth2callback` : `http://localhost:${PORT}/oauth2callback`);
const SCOPES = [
    'https://www.googleapis.com/auth/userinfo.profile',
    'https://www.googleapis.com/auth/userinfo.email',
    'https://www.googleapis.com/auth/gmail.readonly',
    'https://www.googleapis.com/auth/calendar.events'
];
// GOOGLE_SIM_BASE (solo per i test automatici): i endpoint token/userinfo/gmail puntano a
// un «Google simulato» in locale, così OAuth e sync si provano senza Google vero.
const SIM_BASE = (process.env.GOOGLE_SIM_BASE || '').replace(/\/$/, '');
const nuovoClientOAuth = () => {
    const c = new google.auth.OAuth2(CLIENT_ID, CLIENT_SECRET, REDIRECT_URI);
    if (SIM_BASE) {
        const b = SIM_BASE;
        c.endpoints = {
            ...c.endpoints,
            oauth2AuthBaseUrl: `${b}/o/oauth2/v2/auth`,
            oauth2TokenUrl: `${b}/token`,
            oauth2RevokeUrl: `${b}/revoke`,
            tokenInfoUrl: `${b}/tokeninfo`
        };
    }
    return c;
};
// le API utente (userinfo/gmail/calendar) con rootUrl sul simulatore quando attivo
const apiGoogle = (nome, versione, auth) => new google[nome]({ version: versione, auth, ...(SIM_BASE ? { rootUrl: SIM_BASE + '/' } : {}) });
const statiOAuth = new Map(); // state -> { modo, userId, scade }

async function clientPerUtente(userId) {
    const r = await dbQuery.all('SELECT google_tokens FROM utenti WHERE id = ?', [parseInt(userId, 10)]);
    if (!r.length || !r[0].google_tokens) return null;
    const client = nuovoClientOAuth();
    client.setCredentials(JSON.parse(r[0].google_tokens));
    client.on('tokens', async nuovi => {
        const att = await dbQuery.all('SELECT google_tokens FROM utenti WHERE id = ?', [parseInt(userId, 10)]);
        const uniti = { ...JSON.parse(att[0].google_tokens), ...nuovi };
        await dbQuery.run('UPDATE utenti SET google_tokens = ? WHERE id = ?', [JSON.stringify(uniti), parseInt(userId, 10)]);
    });
    return client;
}

function decodificaBase64Url(s) { return Buffer.from(s.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8'); }
function estraiCorpoEmail(payload) {
    let testo = '', html = '';
    (function visita(p) {
        if (!p) return;
        if (p.body && p.body.data && (p.mimeType === 'text/plain' || (!p.mimeType && !p.parts))) testo += decodificaBase64Url(p.body.data);
        else if (p.mimeType === 'text/html' && p.body && p.body.data) html += decodificaBase64Url(p.body.data);
        (p.parts || []).forEach(visita);
    })(payload);
    if (testo.trim()) return testo;
    return html.replace(/<style[\s\S]*?<\/style>/gi, ' ').replace(/<script[\s\S]*?<\/script>/gi, ' ')
        .replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();
}

function corpoGoogle(ev) {
    const inizio = new Date(`${ev.data}T${ev.ora}:00`);
    const fine = new Date(inizio.getTime() + 3600000);
    const p = n => String(n).padStart(2, '0');
    const fmt = d => `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}:00`;
    return {
        summary: ev.titolo,
        location: ev.luogo || undefined,
        description: `${ev.descrizione || ''}\n\n(Creato da CyberCalendar – fonte: ${ev.fonte || 'Manuale'})`.trim(),
        start: { dateTime: fmt(inizio), timeZone: TIMEZONE },
        end: { dateTime: fmt(fine), timeZone: TIMEZONE },
        reminders: { useDefault: false, overrides: [{ method: 'popup', minutes: parseInt(ev.notifica_minuti, 10) || 30 }] }
    };
}
async function sincronizzaSuGoogleCalendar(userId, ev) {
    const auth = await clientPerUtente(userId);
    if (!auth) throw new Error('Account Google non collegato.');
    const r = await apiGoogle('calendar', 'v3', auth).events.insert({ calendarId: 'primary', requestBody: corpoGoogle(ev) });
    return r.data.id;
}

// ---------------------------------------------------------------
// 6. REGISTRAZIONE / LOGIN
// ---------------------------------------------------------------
app.post('/api/auth/registra', async (req, res) => {
    try {
        const username = String(req.body.username || '').trim();
        const email = String(req.body.email || '').trim().toLowerCase();
        const password = String(req.body.password || '');
        const ruolo = req.body.ruolo === 'professore' ? 'professore' : 'studente';
        const classe = normalizzaClasse(req.body.classe);
        if (!A.RE_USERNAME.test(username)) return res.status(400).json({ errore: 'Nome utente: 3-20 caratteri tra lettere, numeri, "." e "_".' });
        if (!A.RE_EMAIL.test(email)) return res.status(400).json({ errore: 'Indirizzo email non valido.' });
        if (password.length < 8 || password.length > 100) return res.status(400).json({ errore: 'La password deve avere almeno 8 caratteri.' });
        if (ruolo === 'studente' && !classe) return res.status(400).json({ errore: 'Inserisci la tua classe (es. 4BINFO): serve per vedere le verifiche pubblicate dai docenti.' });
        if (ruolo === 'professore' && req.body.classe) return res.status(400).json({ errore: 'I docenti non hanno una classe fissa: la scegli di volta in volta quando pubblicano un impegno.' });
        if (A.bloccato('reg:' + (req.ip || ''), 15, 3600000)) return res.status(429).json({ errore: 'Troppi tentativi: riprova più tardi.' });

        const esistenti = await dbQuery.all('SELECT * FROM utenti WHERE username = ? OR email = ?', [username, email]);
        let utente = null;
        for (const e of esistenti) {
            const stessa = e.username.toLowerCase() === username.toLowerCase() && (e.email || '').toLowerCase() === email;
            if (e.verificato || !stessa) {
                return res.status(409).json({ errore: e.username.toLowerCase() === username.toLowerCase() ? 'Nome utente già in uso.' : 'Email già registrata.' });
            }
            utente = e; // registrazione non completata dalla stessa persona: si riprova
        }
        if (utente) {
            await dbQuery.run('UPDATE utenti SET pass_hash = ?, ruolo = ?, classe = ? WHERE id = ?', [A.hashPassword(password), ruolo, ruolo === 'studente' ? classe : null, utente.id]);
        } else {
            const r = await dbQuery.run('INSERT INTO utenti (username, email, pass_hash, ruolo, classe) VALUES (?, ?, ?, ?, ?)',
                [username, email, A.hashPassword(password), ruolo, ruolo === 'studente' ? classe : null]);
            utente = { id: r.lastID, username, email, ruolo, classe };
        }
        const r = await generaEInviaCodice(utente);
        res.json({ messaggio: 'Codice di verifica generato.', email_inviata: false, codice_dev: r.codice });
    } catch (e) { console.error(e); res.status(500).json({ errore: 'Errore durante la registrazione.' }); }
});

app.post('/api/auth/reinvia', async (req, res) => {
    try {
        const email = String(req.body.email || '').trim().toLowerCase();
        if (A.bloccato('reinv:' + email, 5, 3600000)) return res.status(429).json({ errore: 'Troppe richieste: riprova più tardi.' });
        const r = await dbQuery.all('SELECT * FROM utenti WHERE email = ? AND verificato = 0', [email]);
        if (r.length) {
            const v = await dbQuery.all('SELECT inviato FROM verifiche WHERE user_id = ?', [r[0].id]);
            if (v.length && Date.now() - v[0].inviato < 30000) return res.status(429).json({ errore: 'Attendi 30 secondi prima di richiedere un nuovo codice.' });
            const er = await generaEInviaCodice(r[0]);
            return res.json({ email_inviata: false, codice_dev: er.codice });
        }
        res.json({ email_inviata: false });
    } catch (e) { res.status(500).json({ errore: 'Errore.' }); }
});

app.post('/api/auth/verifica', async (req, res) => {
    try {
        const email = String(req.body.email || '').trim().toLowerCase();
        const codice = String(req.body.codice || '').replace(/\D/g, '');
        const r = await dbQuery.all('SELECT * FROM utenti WHERE email = ? AND verificato = 0', [email]);
        if (!r.length) return res.status(400).json({ errore: 'Nessuna registrazione in attesa per questa email.' });
        const v = await dbQuery.all('SELECT * FROM verifiche WHERE user_id = ?', [r[0].id]);
        if (!v.length || v[0].scadenza < Date.now()) return res.status(400).json({ errore: 'Codice scaduto: richiedine uno nuovo.' });
        if (v[0].tentativi >= 5) return res.status(429).json({ errore: 'Troppi tentativi errati: richiedi un nuovo codice.' });
        if (A.sha256(codice) !== v[0].codice_hash) {
            await dbQuery.run('UPDATE verifiche SET tentativi = tentativi + 1 WHERE user_id = ?', [r[0].id]);
            return res.status(400).json({ errore: 'Codice errato.' });
        }
        const codiceUtente = A.nuovoCodiceUtente();
        await dbQuery.run('UPDATE utenti SET verificato = 1, codice_hash = ? WHERE id = ?', [A.sha256(A.normalizzaCodice(codiceUtente)), r[0].id]);
        await dbQuery.run('DELETE FROM verifiche WHERE user_id = ?', [r[0].id]);
        await dbQuery.run('UPDATE eventi SET user_id = ? WHERE user_id = ?', [String(r[0].id), email]);
        const token = await creaSessione(r[0].id);
        res.json({ token, codice_utente: codiceUtente, utente: profilo({ ...r[0] }) });
    } catch (e) { console.error(e); res.status(500).json({ errore: 'Errore durante la verifica.' }); }
});

// ---- Accesso con sola email: codice OTP monouso (schermata principale) ----
app.post('/api/auth/accesso-email', async (req, res) => {
    try {
        const email = String(req.body.email || '').trim().toLowerCase();
        if (!A.RE_EMAIL.test(email)) return res.status(400).json({ errore: 'Indirizzo email non valido.' });
        if (A.bloccato('acc:' + email, 5, 3600000)) return res.status(429).json({ errore: 'Troppe richieste per questa email: riprova più tardi.' });
        if (A.bloccato('acc-ip:' + (req.ip || ''), 20, 3600000)) return res.status(429).json({ errore: 'Troppe richieste: riprova più tardi.' });
        const r = await dbQuery.all('SELECT * FROM utenti WHERE email = ? AND ospite = 0', [email]);
        if (!r.length) return res.status(404).json({ errore: 'Nessun account con questa email: registrati prima di accedere.', registrati: true });
        if (!r[0].verificato) return res.status(403).json({ errore: 'Email non ancora verificata: completa la registrazione con il codice che hai ricevuto.', da_verificare: true, email });
        // massimo un codice ogni 30 secondi
        const prec = await dbQuery.all('SELECT inviato FROM otp_accesso WHERE email = ?', [email]);
        if (prec.length && Date.now() - prec[0].inviato < 30000) return res.status(429).json({ errore: 'Attendi 30 secondi prima di richiedere un nuovo codice.' });
        const codice = A.nuovoOtp();
        await dbQuery.run(
            `INSERT INTO otp_accesso (email, codice_hash, scadenza, tentativi, inviato) VALUES (?, ?, ?, 0, ?)
             ON CONFLICT(email) DO UPDATE SET codice_hash = excluded.codice_hash, scadenza = excluded.scadenza, tentativi = 0, inviato = excluded.inviato`,
            [email, A.sha256(codice), Date.now() + 10 * 60 * 1000, Date.now()]);
        // v3.0.0: niente email — il codice di accesso si mostra in pagina (10 minuti)
        res.json({ messaggio: 'Codice di accesso generato.', email_inviata: false, codice_dev: codice });
    } catch (e) { console.error(e); res.status(500).json({ errore: 'Errore durante l\'invio del codice.' }); }
});

app.post('/api/auth/verifica-accesso', async (req, res) => {
    try {
        const email = String(req.body.email || '').trim().toLowerCase();
        const codice = String(req.body.codice || '').replace(/\D/g, '');
        if (A.bloccato('vacc:' + email, 10, 3600000)) return res.status(429).json({ errore: 'Troppi tentativi: riprova più tardi.' });
        const u = (await dbQuery.all('SELECT * FROM utenti WHERE email = ? AND verificato = 1 AND ospite = 0', [email]))[0];
        if (!u) return res.status(400).json({ errore: 'Nessun account verificato con questa email.' });
        const o = (await dbQuery.all('SELECT * FROM otp_accesso WHERE email = ?', [email]))[0];
        if (!o || o.scadenza < Date.now()) return res.status(400).json({ errore: 'Codice scaduto: richiedine uno nuovo.' });
        if (o.tentativi >= 5) return res.status(429).json({ errore: 'Troppi tentativi errati: richiedi un nuovo codice.' });
        if (A.sha256(codice) !== o.codice_hash) {
            await dbQuery.run('UPDATE otp_accesso SET tentativi = tentativi + 1 WHERE email = ?', [email]);
            return res.status(400).json({ errore: 'Codice errato.' });
        }
        await dbQuery.run('DELETE FROM otp_accesso WHERE email = ?', [email]);
        A.azzera('vacc:' + email);
        A.azzera('acc:' + email);
        res.json({ token: await creaSessione(u.id), utente: profilo(u) });
    } catch (e) { console.error(e); res.status(500).json({ errore: 'Errore durante la verifica.' }); }
});

app.post('/api/auth/login', async (req, res) => {
    try {
        const id = String(req.body.identificativo || '').trim();
        const password = String(req.body.password || '');
        if (!id || !password) return res.status(400).json({ errore: 'Inserisci nome utente/email e password.' });
        const chiave = 'login:' + id.toLowerCase();
        if (A.bloccato(chiave, 6, 10 * 60000)) return res.status(429).json({ errore: 'Troppi tentativi: riprova tra 10 minuti.' });
        const r = await dbQuery.all('SELECT * FROM utenti WHERE (username = ? OR email = ?) AND ospite = 0', [id, id.toLowerCase()]);
        const u = r[0];
        if (!u || !A.verificaPassword(password, u.pass_hash)) return res.status(401).json({ errore: 'Credenziali errate.' });
        if (!u.verificato) return res.status(403).json({ errore: 'Email non ancora verificata: completa la registrazione.', da_verificare: true, email: u.email });
        A.azzera(chiave);
        res.json({ token: await creaSessione(u.id), utente: profilo(u) });
    } catch (e) { console.error(e); res.status(500).json({ errore: 'Errore durante l\'accesso.' }); }
});

app.post('/api/auth/reset', async (req, res) => {
    try {
        const username = String(req.body.username || '').trim();
        const codice = A.normalizzaCodice(req.body.codice_utente);
        const nuova = String(req.body.nuova_password || '');
        if (nuova.length < 8) return res.status(400).json({ errore: 'La nuova password deve avere almeno 8 caratteri.' });
        const chiave = 'reset:' + username.toLowerCase();
        if (A.bloccato(chiave, 5, 3600000)) return res.status(429).json({ errore: 'Troppi tentativi: riprova più tardi.' });
        const r = await dbQuery.all('SELECT * FROM utenti WHERE username = ? AND verificato = 1 AND ospite = 0', [username]);
        if (!r.length || !r[0].codice_hash || A.sha256(codice) !== r[0].codice_hash) return res.status(400).json({ errore: 'Nome utente o codice utente errati.' });
        await dbQuery.run('UPDATE utenti SET pass_hash = ? WHERE id = ?', [A.hashPassword(nuova), r[0].id]);
        await dbQuery.run('DELETE FROM sessioni WHERE user_id = ?', [r[0].id]);
        A.azzera(chiave);
        res.json({ messaggio: 'Password aggiornata. Ora puoi accedere.' });
    } catch (e) { res.status(500).json({ errore: 'Errore.' }); }
});

app.post('/api/auth/ospite', async (req, res) => {
    try {
        if (A.bloccato('ospite:' + (req.ip || ''), 30, 3600000)) return res.status(429).json({ errore: 'Troppi accessi ospite.' });
        const nome = 'ospite-' + A.nuovoToken().slice(0, 6);
        const r = await dbQuery.run('INSERT INTO utenti (username, verificato, ospite) VALUES (?, 1, 1)', [nome]);
        const u = { id: r.lastID, username: 'Ospite', email: null, ospite: 1 };
        res.json({ token: await creaSessione(r.lastID), utente: profilo(u) });
    } catch (e) { res.status(500).json({ errore: 'Errore.' }); }
});

app.post('/api/auth/logout', autentica, async (req, res) => {
    await dbQuery.run('DELETE FROM sessioni WHERE token_hash = ?', [A.sha256((req.headers.authorization || '').slice(7))]);
    res.json({ ok: true });
});

app.get('/api/me', autentica, (req, res) => res.json(profilo(req.utente)));

// ---- Google: login oppure collegamento a un account già registrato
app.get('/api/auth/google', async (req, res) => {
    if (!CLIENT_ID || !CLIENT_SECRET) return res.status(500).json({ errore: 'GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET mancanti nel file .env.' });
    let userId = null;
    const modo = req.query.modo === 'collega' ? 'collega' : 'login';
    if (modo === 'collega') {
        const u = await utenteDaRichiesta(req);
        if (!u) return res.status(401).json({ errore: 'Accedi prima di collegare Google.' });
        userId = u.id;
    }
    const state = A.nuovoToken();
    statiOAuth.set(state, { modo, userId, scade: Date.now() + 10 * 60000 });
    console.log(`🔑 Google OAuth (${modo}): redirect URI = ${REDIRECT_URI}`);
    res.json({ url: nuovoClientOAuth().generateAuthUrl({ access_type: 'offline', scope: SCOPES, prompt: 'consent', state }) });
});

async function usernameLibero(base) {
    base = (base || 'utente').toLowerCase().replace(/[^a-z0-9_.]/g, '').slice(0, 16) || 'utente';
    if (base.length < 3) base += 'user';
    for (let i = 0; i < 50; i++) {
        const cand = i ? `${base}${i}` : base;
        if (!(await dbQuery.all('SELECT 1 FROM utenti WHERE username = ?', [cand])).length) return cand;
    }
    return base + A.nuovoToken().slice(0, 4);
}

// v2.9.7: traduce gli errori OAuth comuni in messaggi con l'AZIONE da fare
function spiegaErroreOAuth(e) {
    const m = String(e && e.message || '');
    if (/redirect_uri_mismatch|invalid.*redirect/i.test(m)) return `Google rifiuta il login perché l'indirizzo di ritorno (${REDIRECT_URI}) non è tra quelli autorizzati. Aprila in Google Cloud Console → Credenziali → il tuo ID client → «URI di reindirizzamento autorizzati» e aggiungi esattamente: ${REDIRECT_URI}`;
    if (/access_denied/i.test(m)) return 'Accesso negato: se l\'app Google è in «Test», aggiungi la tua email in Google Cloud Console → OAuth consent screen → Test users.';
    if (/unauthorized_client|401/i.test(m)) return `Il client OAuth non è autorizzato: in Google Cloud Console verifica che l\'ID client sia di tipo «Web application» e che ${REDIRECT_URI} sia tra gli URI autorizzati.`;
    if (/expired|scad/i.test(m)) return 'La richiesta di accesso è scaduta: riprova ora.';
    return m || 'Errore sconosciuto durante il login Google.';
}

app.get('/oauth2callback', async (req, res) => {
    try {
        const stato = statiOAuth.get(req.query.state);
        statiOAuth.delete(req.query.state);
        if (req.query.error) throw new Error(req.query.error === 'access_denied'
            ? 'Accesso negato. Se l\'app Google è in modalità "Test", aggiungi la tua email tra gli utenti di prova.' : req.query.error);
        if (!stato || stato.scade < Date.now()) throw new Error('Richiesta di accesso scaduta: riprova.');

        const client = nuovoClientOAuth();
        let tokens;
        try { tokens = (await client.getToken(req.query.code)).tokens; }
        catch (eTok) { throw new Error(/redirect/i.test(String(eTok.message)) ? 'redirect_uri_mismatch: ' + eTok.message : eTok.message); }
        client.setCredentials(tokens);
        const info = (await apiGoogle('oauth2', 'v2', client).userinfo.get()).data;
        const gmail = (info.email || '').toLowerCase();
        if (!gmail) throw new Error('Email non ricevuta da Google.');

        const unisci = async id => {
            const att = await dbQuery.all('SELECT google_tokens FROM utenti WHERE id = ?', [id]);
            const uniti = att[0] && att[0].google_tokens ? { ...JSON.parse(att[0].google_tokens), ...tokens } : tokens;
            await dbQuery.run('UPDATE utenti SET google_tokens = ?, google_email = ? WHERE id = ?', [JSON.stringify(uniti), gmail, id]);
        };

        if (stato.modo === 'collega') {
            await unisci(stato.userId);
            return res.redirect('/?google=collegato');
        }
        let r = await dbQuery.all('SELECT * FROM utenti WHERE (email = ? OR google_email = ?) AND ospite = 0', [gmail, gmail]);
        let id;
        if (r.length) {
            id = r[0].id;
            if (!r[0].verificato) await dbQuery.run('UPDATE utenti SET verificato = 1 WHERE id = ?', [id]);
        } else {
            const nome = await usernameLibero((info.given_name || gmail.split('@')[0]));
            id = (await dbQuery.run('INSERT INTO utenti (username, email, verificato) VALUES (?, ?, 1)', [nome, gmail])).lastID;
        }
        await unisci(id);
        res.redirect('/#sessione=' + await creaSessione(id));
    } catch (e) {
        console.error('❌ OAuth:', e.message, '→ redirect:', REDIRECT_URI);
        res.redirect('/?auth=error&msg=' + encodeURIComponent(spiegaErroreOAuth(e)));
    }
});

// ---------------------------------------------------------------
// 7. SCANSIONE (restituisce PROPOSTE: nulla viene salvato senza conferma)
// ---------------------------------------------------------------
function erroreIA(res, e) {
    console.error('❌ Gemini:', e && e.message);
    // se la chiave manca del tutto, il frontend apre la finestra "Configura IA"
    const senzaChiave = e && e.tipo === 'chiave' && !(process.env.GEMINI_API_KEY || '').trim();
    res.status(e && e.tipo === 'quota' ? 429 : 502).json({
        errore: `Gemini: ${(e && e.message) || 'errore sconosciuto'}`,
        ia_da_configurare: senzaChiave || undefined
    });
}

// ---- v2.6: configurazione dell'IA (chiave Gemini) direttamente dall'app ----
app.get('/api/ia/stato', autentica, (req, res) => {
    // v2.9.2: un segnaposto nel .env non è una chiave: coerenza con gemini.disponibile()
    res.json({ configurata: gemini.disponibile(), modello: gemini.modello(), riserva_configurata: gemini.chiaveRiserva() });
});

app.post('/api/ia/chiave', autentica, async (req, res) => {
    try {
        if (req.utente.ospite) return res.status(403).json({ errore: 'Entra con un account (non ospite) per configurare l\'IA: gli ospiti non possono modificare il server.' });
        if (A.bloccato('iachiave:' + req.utente.id, 10, 3600000)) return res.status(429).json({ errore: 'Troppi tentativi: riprova più tardi.' });
        // v2.9.8: modo=riserva salva la CHIAVE DI RISERVA (secondo campo della finestra);
        // la riserva non sostituisce la principale: serve quando la quota finisce.
        const modoRiserva = req.body.modo === 'riserva';
        const varEnv = modoRiserva ? 'GEMINI_API_KEY_RISERVA' : 'GEMINI_API_KEY';
        const precedente = (process.env[varEnv] || '').trim();
        const nuova = String(req.body.chiave || '').trim().replace(/^["']|["']$/g, '');
        if (precedente && nuova === precedente) return res.json({ messaggio: 'Questa chiave è già configurata.', permanente: true, modello: gemini.modello() });
        // v2.9.3: formati chiave accettati: AIza… (classica) e AQ.… (nuova generazione)
        if (!/^(AIza[A-Za-z0-9_\-]{30,}|AQ\.[A-Za-z0-9._\-]{30,})$/.test(nuova))
            return res.status(400).json({ errore: 'La chiave non sembra valida: quelle di Google AI Studio iniziano per "AIza" (circa 39 caratteri) oppure per "AQ." (nuovo formato, più lungo). Verifica di aver copiato tutta la chiave da https://aistudio.google.com/apikey.' });
        // svuotamento = rimozione della chiave di riserva
        if (!nuova && modoRiserva) {
            try { envfile.imposta('GEMINI_API_KEY_RISERVA', ''); process.env.GEMINI_API_KEY_RISERVA = ''; }
            catch { process.env.GEMINI_API_KEY_RISERVA = ''; }
            return res.json({ messaggio: 'Chiave di riserva rimossa.', permanente: true });
        }
        // applica al volo e verifica con una richiesta reale a Google
        process.env[varEnv] = nuova;
        gemini.reset();
        const diag = await gemini.diagnostica();
        if (!diag.ok) {
            process.env[varEnv] = precedente || '';
            gemini.reset();
            return res.status(400).json({ errore: diag.errore });
        }
        try {
            envfile.imposta(varEnv, nuova);
        } catch (err) {
            // .env non scrivibile (cartella sola lettura): la chiave vale finché il server è acceso
            console.error('⚠️ Impossibile salvare la chiave nel file .env:', err.message);
            return res.json({ messaggio: 'IA configurata per questa sessione (il file .env non è scrivibile: rendila permanente inserendo GEMINI_API_KEY a mano).', permanente: false, modello: diag.modello_scelto });
        }
        res.json({ messaggio: modoRiserva
            ? 'Chiave di riserva salvata e verificata: verrà usata automaticamente se la principale finisce la quota.'
            : 'IA configurata e verificata: ora puoi caricare PDF e testi.', permanente: true, modello: diag.modello_scelto });
    } catch (e) { console.error(e); res.status(500).json({ errore: 'Errore durante la configurazione dell\'IA.' }); }
});

app.post('/api/scansiona-testo-chat', autentica, async (req, res) => {
    try {
        const { testo } = req.body;
        if (!testo) return res.status(400).json({ errore: 'Nessun testo inviato.' });
        const eventi = await estraiEventi(testo, 'Assistente IA');
        res.json({ trovato: eventi.length > 0, eventi });
    } catch (e) { erroreIA(res, e); }
});

app.post('/api/scansiona-pdf', autentica, upload.single('file_pdf'), async (req, res) => {
    try {
        if (!req.file) return res.status(400).json({ errore: 'Nessun PDF caricato.' });
        let testo = '';
        // copia esatta: i Buffer di multer sono viste sul pool di Node (byteOffset≠0) e pdf.js
        // legge l'ArrayBuffer intero corrompendo l'xref; new Uint8Array() crea una copia a dimensione esatta
        try { testo = (await pdfParse(new Uint8Array(req.file.buffer))).text || ''; }
        catch (err) { console.error('❌ Lettura PDF fallita:', err.message); return res.status(400).json({ errore: 'PDF non leggibile o protetto da password.' }); }
        if (!testo.trim()) return res.status(400).json({ errore: 'Il PDF non contiene testo selezionabile (è una scansione?).' });
        // v2.8: senza chiave Gemini il testo torna al frontend, che usa il motore locale integrato
        if (!(process.env.GEMINI_API_KEY || '').trim())
            return res.json({ offline: true, testo: testo.slice(0, 30000), fonte: `PDF: ${req.file.originalname}` });
        const eventi = await estraiEventi(testo, `PDF: ${req.file.originalname}`);
        if (!eventi.length) return res.status(400).json({ errore: 'Nessuna data trovata nel PDF.' });
        res.json({ trovato: true, eventi });
    } catch (e) { erroreIA(res, e); }
});

app.post('/api/gmail/scansiona', autentica, async (req, res) => {
    try {
        const giorni = Math.min(parseInt(req.body.giorni, 10) || 14, 60);
        const auth = await clientPerUtente(req.uid);
        if (!auth) return res.status(401).json({ errore: 'Collega prima il tuo account Google dal profilo.', collega: true });

        const gmail = apiGoogle('gmail', 'v1', auth)
        const lista = await gmail.users.messages.list({ userId: 'me', maxResults: 20, q: `newer_than:${giorni}d -category:promotions -category:social -in:spam` });
        const messaggi = lista.data.messages || [];
        const giaLette = new Set((await dbQuery.all('SELECT message_id FROM gmail_lette WHERE user_id = ?', [req.uid])).map(r => r.message_id));

        const proposte = [];
        let analizzate = 0, iaUsata = false;
        for (const m of messaggi) {
            if (giaLette.has(m.id)) continue;
            const msg = await gmail.users.messages.get({ userId: 'me', id: m.id, format: 'full' });
            const intest = Object.fromEntries((msg.data.payload.headers || []).map(h => [h.name.toLowerCase(), h.value]));
            const testo = `Oggetto: ${intest.subject || ''}\nDa: ${intest.from || ''}\n\n${estraiCorpoEmail(msg.data.payload)}`;
            // v3.0.0: anche le email Gmail entrano in «Comunicazioni» (come le POP3)
            await dbQuery.run(`INSERT OR IGNORE INTO comunicazioni (user_id, uid, canale, da, oggetto, testo, ricevuta)
                VALUES (?, ?, 'gmail', ?, ?, ?, datetime('now'))`,
                [req.uid, 'gmail:' + m.id, String(intest.from || '').slice(0, 200), String(intest.subject || '').slice(0, 300), String(estraiCorpoEmail(msg.data.payload) || '').slice(0, 20000)]).catch(() => {});
            // v2.9.2: Gemini se configurata, ALTRIMENTI parser locale (data+nome, sempre disponibile)
            let eventi = [];
            if (gemini.disponibile && gemini.disponibile()) {
                try { eventi = await estraiEventi(testo, `Gmail: ${(intest.subject || 'senza oggetto').slice(0, 60)}`); iaUsata = true; }
                catch (e) { console.warn('⚠️ Gemini, uso il parser locale per questa email:', e.message); eventi = []; }
            }
            if (!eventi.length) eventi = estraiEventiLocale(testo, `Email: ${(intest.subject || 'senza oggetto').slice(0, 60)}`);
            analizzate++;
            await dbQuery.run('INSERT OR IGNORE INTO gmail_lette (user_id, message_id) VALUES (?, ?)', [req.uid, m.id]);
            for (const ev of eventi) if (!(await eventoEsiste(req.uid, ev))) proposte.push({ ...ev, source_id: m.id });
        }
        res.json({ analizzate, trovato: proposte.length > 0, eventi: proposte, motore: iaUsata ? 'gemini' : 'locale' });
    } catch (e) {
        if (!e.tipo && /insufficient|scope|invalid_grant|401|403/i.test(String(e.message)))
            return res.status(401).json({ errore: 'Permessi Gmail mancanti o scaduti: ricollega Google dal profilo.', collega: true });
        erroreIA(res, e);
    }
});

// ---------------------------------------------------------------
// 7ter. V2.9.5 «POSTA IN TEMPO REALE»
// L'utente collega la propria email (scolastica o personale, qualsiasi
// provider POP3) dal profilo; il watcher la controlla ogni minuto e le
// email con una data nell'oggetto o nel testo diventano eventi del
// calendario DA SOLE, senza conferma. Gmail collegato compreso.
// Il browser riceve gli aggiornamenti via /api/posta/stream (SSE).
// ---------------------------------------------------------------

// chiave di cifratura delle password POP3: generata al primo avvio se manca
function assicuraChiavePosta() {
    const k = process.env.CC_CHIAVE_POSTA;
    if (k && /^[0-9a-f]{64}$/.test(k)) return k;
    const nuova = crypto.randomBytes(32).toString('hex');
    try { envfile.imposta('CC_CHIAVE_POSTA', nuova); process.env.CC_CHIAVE_POSTA = nuova; return nuova; }
    catch (e) { console.warn('⚠️ .env non scrivibile: password POP3 non salvabile:', e.message); return null; }
}

async function leggiAccountPop3(userId) {
    const r = await dbQuery.all('SELECT * FROM email_account WHERE user_id = ? AND attivo = 1', [userId]);
    if (!r.length) return null;
    const chiave = assicuraChiavePosta();
    if (!chiave) return null;
    const password = postarealte.decifra(r[0].password_cifrata, chiave);
    if (!password) { console.warn(`⚠️ Password POP3 non decifrabile per l'utente ${userId}: ricollega l'account.`); return null; }
    return { email: r[0].email, host: r[0].host, porta: r[0].porta, tls: !!r[0].tls, utente: r[0].utente_pop, password };
}

// SSE: i browser collegati di un utente ricevono gli eventi nuova-mail
const sseClient = new Map(); // user_id -> Set(res)
function sseInvia(userId, dati) {
    const set = sseClient.get(String(userId));
    if (set) for (const res of set) { try { res.write(`data: ${JSON.stringify(dati)}\n\n`); } catch {} }
}

// EventSource (SSE) non può inviare header Authorization: il token va
// accettato anche come parametro ?token=… (stesso token di sessione)
app.get('/api/posta/stream', async (req, res, next) => {
    if (!req.headers.authorization && req.query.token) req.headers.authorization = 'Bearer ' + String(req.query.token);
    autentica(req, res, next);
}, (req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache, no-transform', Connection: 'keep-alive' });
    res.write('retry: 5000\n\n');
    const uid = String(req.uid);
    if (!sseClient.has(uid)) sseClient.set(uid, new Set());
    sseClient.get(uid).add(res);
    const ping = setInterval(() => { try { res.write(': ping\n\n'); } catch {} }, 25000);
    req.on('close', () => { clearInterval(ping); sseClient.get(uid)?.delete(res); if (sseClient.get(uid)?.size === 0) sseClient.delete(uid); });
});

// stato del servizio per l'utente: account collegato + ultimo giro
app.get('/api/posta/stato', autentica, async (req, res) => {
    try {
        const r = await dbQuery.all('SELECT email, host, porta, tls, attivo, creato_il FROM email_account WHERE user_id = ?', [req.uid]);
        res.json({
            account: r.length ? { email: r[0].email, host: r[0].host, porta: r[0].porta, tls: !!r[0].tls, attivo: !!r[0].attivo } : null,
            gmail: !!(req.utente && req.utente.google_tokens),
            intervallo_ms: INTERVALLO_POSTA,
            ultimo_giro: ultimaScansione.get(String(req.uid)) || null
        });
    } catch (e) { res.status(500).json({ errore: e.message }); }
});

// collega (o sostituisci) l'account POP3: prima lo testa davvero
app.post('/api/posta/collega', autentica, async (req, res) => {
    try {
        const { email, password, host, porta } = req.body || {};
        if (!email || !password) return res.status(400).json({ errore: 'Email e password dell\'account sono obbligatori.' });
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return res.status(400).json({ errore: 'Email non valida.' });
        // host/porta: suggeriti dal dominio se non indicati
        const sug = postarealte.suggerisciProvider(email);
        const h = String(host || (sug && sug.host) || '').trim();
        const p = parseInt(porta || (sug && sug.porta) || 995, 10);
        if (!h) return res.status(400).json({ errore: 'Indica il server di posta (POP3) della tua scuola/provider, es. pop.miascuola.it.' });
        // 1) prova TLS (standard, porta 995); 2) se il server rifiuta TLS, riprova
        // in chiaro sulla stessa porta; 3) ultima spiaggia: porta 110 in chiaro.
        let tlsOk = true;
        let t = await postarealte.testaAccount(h, p, true, email, password);
        if (!t.ok) {
            tlsOk = false;
            t = await postarealte.testaAccount(h, p, false, email, password);
            if (!t.ok && p !== 110) { const t2 = await postarealte.testaAccount(h, 110, false, email, password); if (t2.ok) t = t2; }
        }
        if (!t.ok) return res.status(400).json({ errore: `Connessione non riuscita: ${t.errore}. Verifica email, password e che POP3 sia abilitato sull'account.` });
        const chiave = assicuraChiavePosta();
        if (!chiave) return res.status(500).json({ errore: 'Impossibile salvare in sicurezza la password (.env non scrivibile).' });
        await dbQuery.run('INSERT OR REPLACE INTO email_account (user_id, email, host, porta, tls, utente_pop, password_cifrata, attivo) VALUES (?, ?, ?, ?, ?, ?, ?, 1)',
            [req.uid, email, h, p, tlsOk ? 1 : 0, email, postarealte.cifra(password, chiave)]);
        // segna come già letti i messaggi presenti ORA: il real-time parte
        // dalle email che arrivano DA QUI IN AVANTI (niente ripple di backlog)
        try {
            const acc = { email, host: h, porta: p, tls: true, utente: email, password };
            const msgs = await postarealte.leggiNuove(h, p, tlsOk, email, password, new Set());
            await dbQuery.run('DELETE FROM pop3_lette WHERE user_id = ?', [req.uid]);
            for (const m of msgs) await dbQuery.run('INSERT OR IGNORE INTO pop3_lette (user_id, uid) VALUES (?, ?)', [req.uid, m.uid]);
        } catch {}
        res.json({ ok: true, messaggi: t.messaggi });
    } catch (e) { res.status(500).json({ errore: e.message }); }
});

// rimuovi l'account
app.delete('/api/posta/scollega', autentica, async (req, res) => {
    try {
        await dbQuery.run('DELETE FROM email_account WHERE user_id = ?', [req.uid]);
        await dbQuery.run('DELETE FROM pop3_lette WHERE user_id = ?', [req.uid]);
        res.json({ ok: true });
    } catch (e) { res.status(500).json({ errore: e.message }); }
});

// ---------- il WATCHER: ogni minuto controlla la posta di tutti gli utenti attivi ----------
const INTERVALLO_POSTA = parseInt(process.env.CC_POSTA_MS || '60000', 10);
const ultimaScansione = new Map(); // user_id -> timestamp ISO

// un giro per un utente: Gmail OAuth + POP3; le email con date diventano eventi
async function giroPostaPerUtente(u) {
    const uid = String(u.id);
    const inseriti = [];
    // 1) Gmail collegato
    if (u.google_tokens) {
        try {
            const auth = await clientPerUtente(uid);
            const gmail = apiGoogle('gmail', 'v1', auth)
            const lista = await gmail.users.messages.list({ userId: 'me', maxResults: 20, q: 'newer_than:2d -category:promotions -category:social -in:spam' });
            const giaLette = new Set((await dbQuery.all('SELECT message_id FROM gmail_lette WHERE user_id = ?', [uid])).map(r => r.message_id));
            for (const m of (lista.data.messages || [])) {
                if (giaLette.has(m.id)) continue;
                const msg = await gmail.users.messages.get({ userId: 'me', id: m.id, format: 'full' });
                const intest = Object.fromEntries((msg.data.payload.headers || []).map(h => [h.name.toLowerCase(), h.value]));
                const testo = `Oggetto: ${intest.subject || ''}\nDa: ${intest.from || ''}\n\n${estraiCorpoEmail(msg.data.payload)}`;
                await dbQuery.run('INSERT OR IGNORE INTO gmail_lette (user_id, message_id) VALUES (?, ?)', [uid, m.id]);
                // v3.0.0: anche le email Gmail entrano in «Comunicazioni» (come le POP3)
                await dbQuery.run(`INSERT OR IGNORE INTO comunicazioni (user_id, uid, canale, da, oggetto, testo, ricevuta)
                    VALUES (?, ?, 'gmail', ?, ?, ?, datetime('now'))`,
                    [uid, 'gmail:' + m.id, String(intest.from || '').slice(0, 200), String(intest.subject || '').slice(0, 300), String(estraiCorpoEmail(msg.data.payload) || '').slice(0, 20000)]).catch(() => {});
                const evs = await eventiDaEmail(testo, `Email Gmail: ${(intest.subject || 'senza oggetto').slice(0, 60)}`);
                for (const ev of evs) {
                    ev.source_id = 'gmail:' + m.id;
                    const okIns = await inserisciDaPosta(u, ev);
                    if (okIns) inseriti.push({ ...okIns, canale: 'gmail' });
                }
            }
        } catch (e) { console.warn(`⚠️ [posta] Gmail utente ${uid}: ${e.message}`); }
    }
    // 2) account POP3 (scolastico o personale)
    const acc = await leggiAccountPop3(uid);
    if (acc) {
        try {
            const giaVisti = new Set((await dbQuery.all('SELECT uid FROM pop3_lette WHERE user_id = ?', [uid])).map(r => r.uid));
            const nuove = await postarealte.leggiNuove(acc.host, acc.porta, acc.tls, acc.utente, acc.password, giaVisti);
            for (const mail of nuove) {
                await dbQuery.run('INSERT OR IGNORE INTO pop3_lette (user_id, uid) VALUES (?, ?)', [uid, mail.uid]);
                // v2.9.6: ogni email entra anche nella sezione «Comunicazioni»
                await dbQuery.run(`INSERT OR IGNORE INTO comunicazioni (user_id, uid, canale, da, oggetto, testo, ricevuta)
                    VALUES (?, ?, 'pop3', ?, ?, ?, datetime('now'))`,
                    [uid, 'pop3:' + mail.uid, String(mail.da || '').slice(0, 200), String(mail.oggetto || '').slice(0, 300), String(mail.testo || '').slice(0, 20000)]).catch(() => {});
                const testo = `Oggetto: ${mail.oggetto}\nDa: ${mail.da}\n\n${mail.testo}`;
                const evs = await eventiDaEmail(testo, `Email ${acc.email.split('@')[1] ? '(' + acc.email + ')' : ''}`);
                for (const ev of evs) {
                    ev.source_id = 'pop3:' + acc.email + ':' + mail.uid;
                    const okIns = await inserisciDaPosta(u, ev);
                    if (okIns) inseriti.push({ ...okIns, canale: 'pop3' });
                }
            }
        } catch (e) { console.warn(`⚠️ [posta] POP3 ${acc.email}: ${e.message}`); }
    }
    ultimaScansione.set(uid, new Date().toISOString());
    return inseriti;
}

// estrazione: Gemini se configurata, ALTRIMENTI parser locale (sempre attivo)
async function eventiDaEmail(testo, fonteNome) {
    let eventi = [];
    if (gemini.disponibile && gemini.disponibile()) {
        try { eventi = await estraiEventi(testo, fonteNome); }
        catch { eventi = []; }
    }
    if (!eventi.length) eventi = estraiEventiLocale(testo, fonteNome);
    return eventi.filter(e => e && e.data && RE_DATA.test(e.data));
}

// inserimento AUTO: usa salvaEvento (con i permessi/normalizzazioni) + sincronia Google
async function inserisciDaPosta(u, ev) {
    try {
        const r = await salvaEvento(u, { ...ev, fonte: ev.fonte || 'Posta in tempo reale' }, false);
        if (!r.salvato) return null; // duplicato o non valido: si ignora in silenzio
        return { id: r.id, titolo: ev.titolo, data: ev.data, ora: ev.ora };
    } catch (e) { console.warn('⚠️ [posta] inserimento:', e.message); return null; }
}

// il ciclo: parte all'avvio e gira per sempre
function avviaWatcherPosta() {
    setInterval(async () => {
        try {
            // v2.9.5: si controlla QUALSIASI utente con Gmail collegato o account POP3
            // attivo — anche ospiti: se hanno collegato la posta, vogliono il real-time
            const utenti = await dbQuery.all('SELECT id, username, google_tokens, ospite FROM utenti');
            for (const u of utenti) {
                const attivo = u.google_tokens || (await dbQuery.all('SELECT 1 FROM email_account WHERE user_id = ? AND attivo = 1', [String(u.id)])).length;
                if (!attivo) continue;
                const inseriti = await giroPostaPerUtente({ ...u, id: u.id });
                if (inseriti.length) {
                    sseInvia(String(u.id), { tipo: 'posta', inseriti });
                    console.log(`✉️ [posta] ${inseriti.length} nuovo/i impegno/i per ${u.username}`);
                }
            }
        } catch (e) { console.warn('⚠️ [posta] giro:', e.message); }
    }, INTERVALLO_POSTA);
    console.log(`✉️ Posta in tempo reale attiva: controllo ogni ${INTERVALLO_MS_LABEL()}`);
}
function INTERVALLO_MS_LABEL() { return Math.round(INTERVALLO_POSTA / 1000) + 's'; }

// ---------- v2.9.6 «COMUNICAZIONI» (il inbox di Calendario Docenti Belluzzi,
// adattato: la posta arriva davvero via POP3/Gmail, non da dati demo) ----------
app.get('/api/comunicazioni', autentica, async (req, res) => {
    try {
        const righe = await dbQuery.all(
            'SELECT id, uid, canale, da, oggetto, ricevuta, letta, vista, length(testo) AS n_caratteri FROM comunicazioni WHERE user_id = ? ORDER BY ricevuta DESC, id DESC LIMIT 100',
            [req.uid]);
        res.json(righe);
    } catch (e) { res.status(500).json({ errore: e.message }); }
});

app.post('/api/comunicazioni/:id/leggi', autentica, async (req, res) => {
    try {
        const r = await dbQuery.all('SELECT * FROM comunicazioni WHERE id = ? AND user_id = ?', [parseInt(req.params.id, 10), req.uid]);
        if (!r.length) return res.status(404).json({ errore: 'Comunicazione non trovata.' });
        await dbQuery.run('UPDATE comunicazioni SET letta = 1 WHERE id = ?', [r[0].id]);
        res.json(r[0]);
    } catch (e) { res.status(500).json({ errore: e.message }); }
});

app.post('/api/comunicazioni/:id/vista', autentica, async (req, res) => {
    try {
        const r = await dbQuery.all('SELECT vista FROM comunicazioni WHERE id = ? AND user_id = ?', [parseInt(req.params.id, 10), req.uid]);
        if (!r.length) return res.status(404).json({ errore: 'Comunicazione non trovata.' });
        await dbQuery.run('UPDATE comunicazioni SET vista = 1 - vista, letta = 1 WHERE id = ?', [parseInt(req.params.id, 10)]);
        const dopo = await dbQuery.all('SELECT vista FROM comunicazioni WHERE id = ?', [parseInt(req.params.id, 10)]);
        res.json({ ok: true, vista: !!dopo[0].vista });
    } catch (e) { res.status(500).json({ errore: e.message }); }
});

// «Analizza»: estrae gli eventi dalla comunicazione con il motore potenziato
// (o Gemini se configurata): tornano proposte da confermare nel pannello revisione
app.post('/api/comunicazioni/:id/analizza', autentica, async (req, res) => {
    try {
        const r = await dbQuery.all('SELECT * FROM comunicazioni WHERE id = ? AND user_id = ?', [parseInt(req.params.id, 10), req.uid]);
        if (!r.length) return res.status(404).json({ errore: 'Comunicazione non trovata.' });
        const c = r[0];
        const testo = `Oggetto: ${c.oggetto || ''}\nDa: ${c.da || ''}\n\n${c.testo || ''}`;
        await dbQuery.run('UPDATE comunicazioni SET letta = 1 WHERE id = ?', [c.id]);
        let eventi = [];
        if (gemini.disponibile && gemini.disponibile()) {
            try { eventi = await estraiEventi(testo, `Comunicazione: ${String(c.oggetto || '').slice(0, 60)}`); } catch { eventi = []; }
        }
        if (!eventi.length) eventi = estraiEventiLocale(testo, `Comunicazione: ${String(c.oggetto || '').slice(0, 60)}`);
        res.json({ trovato: eventi.length > 0, eventi });
    } catch (e) { erroreIA(res, e); }
});

// ---------------------------------------------------------------
// 8. EVENTI
// ---------------------------------------------------------------
async function eventoEsiste(userId, ev, escludiId = null) {
    // il controllo duplicati tiene conto anche della classe: lo stesso titolo per due classi diverse è lecito
    const r = await dbQuery.all('SELECT id, classe FROM eventi WHERE user_id = ? AND data = ? AND ora = ? AND LOWER(titolo) = LOWER(?)', [userId, ev.data, ev.ora, ev.titolo]);
    return r.some(x => x.id !== escludiId && ((x.classe || null) === (ev.classe || null)));
}

// Normalizza categoria/tipo/classe di un evento in base al ruolo di chi lo crea.
// - personale: sempre privato (visita medica, sport, appuntamenti...)
// - scolastico: privato per gli studenti (proprio promemoria, es. da Gemini);
//   per i docenti è condiviso con la classe indicata, oppure privato se classe assente
// v2.9.8: «entrambi» non è più offerto dall'interfaccia; resta accettato in input
// per non rompere i vecchi eventi già salvati e le chiamate API esterne
const CATEGORIE_VALIDE = ['scolastico', 'personale', 'entrambi'];
function permessiEvento(utente, ev) {
    const categoria = CATEGORIE_VALIDE.includes(ev.categoria) ? ev.categoria : 'scolastico';
    let classe = null;
    if (categoria !== 'personale' && eProfessore(utente) && ev.classe) {
        classe = normalizzaClasse(ev.classe);
        if (!classe) return { errore: 'Classe non valida: usa il formato 4BINFO, 3A, 5CAT…' };
    }
    return { categoria, tipo: normalizzaTipo(ev.tipo), classe };
}

async function salvaEvento(utente, ev, sincronizza) {
    const userId = String(utente.id);
    if (!ev.titolo || !RE_DATA.test(ev.data || '')) return { salvato: false, motivo: 'dati non validi' };
    ev.ora = RE_ORA.test(ev.ora || '') ? ev.ora : '08:00';
    const p = permessiEvento(utente, ev);
    if (p.errore) return { salvato: false, motivo: p.errore };
    if (await eventoEsiste(userId, { ...ev, classe: p.classe })) return { salvato: false, motivo: 'duplicato' };
    let googleId = null, googleErrore = null;
    if (sincronizza) {
        try { googleId = await sincronizzaSuGoogleCalendar(userId, ev); }
        catch (e) { googleErrore = e.message; console.error('❌ Google Calendar:', e.message); }
    }
    const r = await dbQuery.run(
        `INSERT INTO eventi (user_id, titolo, data, ora, descrizione, fonte, categoria, tipo, classe, luogo, notifica_minuti, source_id, google_event_id)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [userId, String(ev.titolo).slice(0, 120), ev.data, ev.ora, ev.descrizione || '', ev.fonte || 'Manuale',
         p.categoria, p.tipo, p.classe, String(ev.luogo || '').slice(0, 80) || null, parseInt(ev.notifica_minuti, 10) || 30, ev.source_id || null, googleId]);
    return { salvato: true, id: r.lastID, classe: p.classe, google: !!googleId, googleErrore };
}

app.get('/api/eventi', autentica, async (req, res) => {
    try {
        // Cosa vede l'utente:
        // - sempre: i propri impegni (personali, misti e promemoria scolastici privati)
        // - studenti: gli impegni scolastici/misti pubblicati dai docenti per la PROPRIA classe (sola lettura)
        // - docenti: gli impegni scolastici/misti pubblicati da qualsiasi docente (per coordinarsi)
        const righe = await dbQuery.all(
            `SELECT e.*, (e.user_id = ?) AS mio, u.username AS autore, u.ruolo AS autore_ruolo
             FROM eventi e
             LEFT JOIN utenti u ON u.id = CAST(e.user_id AS INTEGER)
             WHERE e.user_id = ?
                OR (e.categoria IN ('scolastico', 'entrambi') AND e.classe IS NOT NULL AND (e.classe = ? OR ? = 1))
             ORDER BY e.data ASC, e.ora ASC`,
            [req.uid, req.uid, req.utente.classe || '', eProfessore(req.utente) ? 1 : 0]);
        res.json(righe.map(r => ({ ...r, mio: !!r.mio })));
    }
    catch (e) { res.status(500).json({ errore: e.message }); }
});

app.post('/api/eventi', autentica, async (req, res) => {
    try {
        const { sincronizza_google, ...ev } = req.body;
        if (!ev.titolo || !ev.data) return res.status(400).json({ errore: 'Titolo e data sono obbligatori.' });
        if (ev.categoria !== 'personale' && !eProfessore(req.utente) && ev.classe)
            return res.status(403).json({ errore: 'Solo i docenti possono pubblicare impegni per una classe. Salvalo come promemoria personale (senza classe).' });
        const r = await salvaEvento(req.utente, ev, !!sincronizza_google);
        if (!r.salvato) return res.status(409).json({ errore: r.motivo === 'duplicato' ? 'Esiste già un evento identico.' : `Evento non salvato (${r.motivo}).` });
        res.json({ id: r.id, classe: r.classe || null, google: r.google, googleErrore: r.googleErrore || null });
    } catch (e) { res.status(500).json({ errore: e.message }); }
});

app.post('/api/eventi/batch', autentica, async (req, res) => {
    try {
        const { eventi, sincronizza_google } = req.body;
        if (!Array.isArray(eventi) || !eventi.length) return res.status(400).json({ errore: 'Nessun evento da salvare.' });
        let salvati = 0, duplicati = 0, suGoogle = 0, erroriGoogle = 0;
        for (const ev of eventi.slice(0, 50)) {
            const r = await salvaEvento(req.utente, ev, !!sincronizza_google);
            if (r.salvato) { salvati++; if (r.google) suGoogle++; if (r.googleErrore) erroriGoogle++; }
            else if (r.motivo === 'duplicato') duplicati++;
        }
        res.json({ salvati, duplicati, suGoogle, erroriGoogle });
    } catch (e) { res.status(500).json({ errore: e.message }); }
});

app.put('/api/eventi/:id', autentica, async (req, res) => {
    try {
        const id = parseInt(req.params.id, 10);
        const r = await dbQuery.all('SELECT * FROM eventi WHERE id = ?', [id]);
        if (!r.length) return res.status(404).json({ errore: 'Evento non trovato.' });
        const c = r[0], b = req.body;
        if (String(c.user_id) !== req.uid)
            return res.status(403).json({ errore: `Impegno pubblicato da ${c.classe ? `un docente per la ${c.classe}` : 'un altro utente'}: puoi solo vederlo, non modificarlo.` });
        const categoria = CATEGORIE_VALIDE.includes(b.categoria ?? c.categoria) ? (b.categoria ?? c.categoria) : 'scolastico';
        const n = {
            titolo: String(b.titolo ?? c.titolo).trim().slice(0, 120),
            data: b.data ?? c.data,
            ora: b.ora ?? c.ora,
            descrizione: b.descrizione ?? c.descrizione,
            luogo: String(b.luogo ?? c.luogo ?? '').slice(0, 80) || null,
            categoria,
            tipo: normalizzaTipo(b.tipo ?? c.tipo),
            notifica_minuti: parseInt(b.notifica_minuti ?? c.notifica_minuti, 10) || 30,
            fonte: c.fonte
        };
        // classe/visibilità: significativa solo per impegni scolastici/misti dei docenti
        let classe = null;
        if (categoria !== 'personale' && eProfessore(req.utente) && b.classe !== undefined) {
            classe = b.classe ? normalizzaClasse(b.classe) : null;
            if (b.classe && !classe) return res.status(400).json({ errore: 'Classe non valida: usa il formato 4BINFO, 3A, 5CAT…' });
        } else if (categoria !== 'personale') {
            classe = eProfessore(req.utente) ? (c.classe || null) : null; // studenti: promemoria privato
        }
        if (!n.titolo || !RE_DATA.test(n.data) || !RE_ORA.test(n.ora)) return res.status(400).json({ errore: 'Dati non validi.' });
        if (await eventoEsiste(req.uid, { ...n, classe }, id)) return res.status(409).json({ errore: 'Esiste già un evento identico.' });
        await dbQuery.run('UPDATE eventi SET titolo=?, data=?, ora=?, descrizione=?, luogo=?, categoria=?, tipo=?, classe=?, notifica_minuti=? WHERE id=? AND user_id=?',
            [n.titolo, n.data, n.ora, n.descrizione, n.luogo, n.categoria, n.tipo, classe, n.notifica_minuti, id, req.uid]);
        let googleAggiornato = null;
        if (c.google_event_id) {
            try {
                const auth = await clientPerUtente(req.uid);
                if (auth) { await apiGoogle('calendar', 'v3', auth).events.patch({ calendarId: 'primary', eventId: c.google_event_id, requestBody: corpoGoogle(n) }); googleAggiornato = true; }
            } catch (e) { googleAggiornato = false; console.warn('⚠️ Aggiornamento Google Calendar non riuscito:', e.message); }
        }
        res.json({ ok: true, classe: classe || null, google: googleAggiornato });
    } catch (e) { res.status(500).json({ errore: e.message }); }
});

app.delete('/api/eventi/:id', autentica, async (req, res) => {
    try {
        const r = await dbQuery.all('SELECT google_event_id, user_id, classe FROM eventi WHERE id = ?', [req.params.id]);
        if (!r.length) return res.status(404).json({ errore: 'Evento non trovato.' });
        if (String(r[0].user_id) !== req.uid)
            return res.status(403).json({ errore: `Impegno pubblicato da ${r[0].classe ? `un docente per la ${r[0].classe}` : 'un altro utente'}: puoi solo vederlo, non eliminarlo.` });
        if (r[0].google_event_id) {
            try {
                const auth = await clientPerUtente(req.uid);
                if (auth) await apiGoogle('calendar', 'v3', auth).events.delete({ calendarId: 'primary', eventId: r[0].google_event_id });
            } catch (e) { console.warn('⚠️ Eliminazione su Google Calendar non riuscita:', e.message); }
        }
        await dbQuery.run('DELETE FROM eventi WHERE id = ? AND user_id = ?', [req.params.id, req.uid]);
        res.json({ ok: true });
    } catch (e) { res.status(500).json({ errore: e.message }); }
});

// classi già usate negli impegni condivisi (per i suggerimenti del form docente)
app.get('/api/classi', autentica, async (req, res) => {
    try {
        const r = await dbQuery.all(`SELECT DISTINCT classe FROM eventi WHERE classe IS NOT NULL ORDER BY classe`);
        res.json(r.map(x => x.classe));
    } catch (e) { res.status(500).json({ errore: e.message }); }
});

// aggiornamento classe dello studente (utile per chi si è registrato con Google,
// dove il campo classe non viene chiesto)
app.put('/api/profilo', autentica, async (req, res) => {
    try {
        if (eProfessore(req.utente)) return res.status(400).json({ errore: 'I docenti non hanno una classe fissa.' });
        const classe = normalizzaClasse(req.body.classe);
        if (!classe) return res.status(400).json({ errore: 'Classe non valida: usa il formato 4BINFO, 3A, 5CAT…' });
        await dbQuery.run('UPDATE utenti SET classe = ? WHERE id = ?', [classe, req.utente.id]);
        res.json({ ok: true, classe });
    } catch (e) { res.status(500).json({ errore: e.message }); }
});

// ---------------------------------------------------------------
// 8bis. (v2.9.1) meteo e festività rimossi su richiesta
// ---------------------------------------------------------------

// ---------------------------------------------------------------
// 8ter. SOLO TEST (CC_TEST_GOOGLE=1): simula l'account Gmail collegato
// per provare /api/gmail/scansiona senza toccare API Google vere.
// In produzione l'endpoint non esiste: la variabile non è mai impostata.
// ---------------------------------------------------------------
if (process.env.CC_TEST_GOOGLE === '1') {
    app.post('/api/test/google-simula', autentica, async (req, res) => {
        try {
            const emailRighe = Array.isArray(req.body.email) ? req.body.email : [];
            const b64 = Buffer.from(emailRighe.join('\n')).toString('base64');
            const origGoogle = require('googleapis').google;
            origGoogle.gmail = () => ({
                users: {
                    messages: {
                        list: async () => ({ data: { messages: [{ id: 'test-1' }] } }),
                        get: async () => ({
                            data: {
                                payload: {
                                    mimeType: 'text/plain',
                                    headers: [
                                        { name: 'Subject', value: emailRighe[0] || '' },
                                        { name: 'From', value: 'test@esempio.it' }
                                    ],
                                    body: { data: b64 }
                                }
                            }
                        })
                    }
                }
            });
            await dbQuery.run('UPDATE utenti SET google_tokens = ?, google_email = ? WHERE id = ?', [JSON.stringify({ access_token: 'x' }), 'test@esempio.it', req.uid]);
            res.json({ ok: true });
        } catch (e) { res.status(500).json({ errore: e.message }); }
    });
}

// ---------------------------------------------------------------
// 9. DIAGNOSTICA E AVVIO
// ---------------------------------------------------------------
app.get('/api/salute', (req, res) => res.json({ app: 'cybercalendar', ok: true, porta: Number(PORT), versione: '3.0.0' }));

app.get('/api/info', (req, res) => {
    const rete = Object.values(os.networkInterfaces()).flat()
        .filter(i => i && i.family === 'IPv4' && !i.internal).map(i => `http://${i.address}:${PORT}`);
    res.json({ porta: Number(PORT), locale: `http://localhost:${PORT}`, rete, versione: '3.0.0' });
});

// endpoint pubblico (no auth) per la schermata di login: dice quali funzionalità sono disponibili
// v2.9.5: configurazione Firebase Auth (opzionale). Se FIREBASE_API_KEY ecc.
// sono nel .env, il login Google può avvenire via Firebase (popup gestito da
// Google) e il token id si scambia con una sessione CyberCalendar.
app.get('/api/firebase/config', (req, res) => {
    res.json({
        attivo: !!(process.env.FIREBASE_API_KEY && process.env.FIREBASE_PROJECT_ID && process.env.FIREBASE_APP_ID),
        apiKey: process.env.FIREBASE_API_KEY || null,
        projectId: process.env.FIREBASE_PROJECT_ID || null,
        appId: process.env.FIREBASE_APP_ID || null
    });
});

// scambio: token id Firebase (Google) -> sessione CyberCalendar
app.post('/api/auth/firebase', async (req, res) => {
    try {
        const token = String(req.body.idToken || '');
        if (!token) return res.status(400).json({ errore: 'Token Firebase mancante.' });
        // verifica il token id con Google (endpoint pubblico di Firebase)
        const ver = await fetch('https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=' + process.env.FIREBASE_API_KEY, {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ idToken: token })
        });
        if (!ver.ok) return res.status(401).json({ errore: 'Token Firebase non valido.' });
        const utenti = (await ver.json()).users || [];
        if (!utenti.length) return res.status(401).json({ errore: 'Token Firebase non riconosciuto.' });
        const u = utenti[0];
        const email = (u.email || '').toLowerCase();
        const nome = (u.displayName && String(u.displayName).split(' ')[0]) || email.split('@')[0];
        // stesso percorso dell'OAuth: trova o crea l'utente
        let id;
        let esistente = await dbQuery.all('SELECT * FROM utenti WHERE (email = ? OR google_email = ?) AND ospite = 0', [email, email]);
        if (esistente.length) id = esistente[0].id;
        else {
            const nomeUtente = await usernameLibero(nome || email.split('@')[0]);
            id = (await dbQuery.run('INSERT INTO utenti (username, email, verificato) VALUES (?, ?, 1)', [nomeUtente, email])).lastID;
        }
        const udb = (await dbQuery.all('SELECT * FROM utenti WHERE id = ?', [id]))[0];
        res.json({ token: await creaSessione(id), utente: profilo(udb) });
    } catch (e) { res.status(500).json({ errore: e.message }); }
});

app.get('/api/info-pubblica', (req, res) => {
    res.json({
        versione: '3.0.0',
        google_login: !!(CLIENT_ID && CLIENT_SECRET),
        // v3.0.0: SMTP rimosso — i codici si mostrano in pagina; accesso consigliato: Google
        smtp_configurato: false,
        // v2.9.2: coerenza col gemini.js — un segnaposto nel .env non è una chiave vera
        ia_configurata: gemini.disponibile(),
        // v2.9.2: le email si leggono anche senza IA (parser locale nome+data)
        gmail_senza_ia: true,
        ruoli: ['studente', 'professore'],
        categorie: CATEGORIE_VALIDE,
        tipi_scolastici: TIPI_SCOLASTICI,
        tipi_personali: TIPI_PERSONALI
    });
});

app.get('/api/diagnostica', async (req, res) => {
    res.json({
        server: 'ok', node: process.version, database: dbQuery.nome, versione: '3.0.0',
        gemini: await gemini.diagnostica(),
        email_registrazione: 'Codici di verifica mostrati in pagina (SMTP rimosso nella v3.0.0)',
        google_login: { client_id_presente: !!CLIENT_ID, client_secret_presente: !!CLIENT_SECRET, redirect_uri_da_registrare: REDIRECT_URI }
    });
});

// pagina offline per PWA
app.get('/offline', (req, res) => res.sendFile(path.join(__dirname, 'public', 'offline.html')));

app.use((err, req, res, next) => {
    if (err && err.code === 'LIMIT_FILE_SIZE') return res.status(413).json({ errore: 'File troppo grande (max 10 MB).' });
    console.error(err);
    res.status(500).json({ errore: 'Errore interno del server.' });
});

if (require.main === module) {
    inizializzaDB().then(() => {
        const server = app.listen(PORT, async () => {
            console.log(`🚀 CyberCalendar v3.0.0 attivo su http://localhost:${PORT}  (database: ${dbQuery.nome})`);
            console.log(`🔎 Diagnostica: http://localhost:${PORT}/api/diagnostica`);
            console.log('✉️  Codici di verifica/accesso mostrati in pagina (nessuna email da configurare).');
            const d = await gemini.diagnostica();
            console.log(d.ok ? `✅ Gemini funziona (modello ${d.modello_scelto})` : `❌ Gemini NON funziona: ${d.errore}`);
            // v2.9.5: posta in tempo reale (watcher avviato dopo il DB pronto)
            avviaWatcherPosta();
        });
        server.on('error', e => {
            console.error(e.code === 'EADDRINUSE' ? `❌ PORTA_OCCUPATA: la porta ${PORT} è già usata da un altro programma.` : `❌ Errore del server: ${e.message}`);
            process.exit(1);
        });
        process.on('SIGINT', () => { console.log('\n👋 Arrivederci!'); process.exit(0); });
        process.on('SIGTERM', () => process.exit(0));
    }).catch(e => { console.error('❌ Avvio fallito:', e); process.exit(1); });
}
module.exports = { app, inizializzaDB };
