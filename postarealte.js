// postarealte.js — V2.9.5 «Posta in tempo reale».
// Il server controlla ogni minuto la posta dell'utente:
//  - Gmail collegato (OAuth, se già autorizzato dall'utente)
//  - un secondo account email SCOLASTICO o PERSONALE via POP3
//    (qualsiasi provider: Outlook, Libero, Aruba, Zimbra della scuola…)
// Quando una nuova email contiene una data (nell'oggetto o nel testo), il
// suo evento viene INSERITO automaticamente nel calendario e il browser lo
// vede comparire subito (vedi server.js: /api/posta/stream).
'use strict';
const crypto = require('crypto');
const pop3 = require('./pop3');

// ---------- cifratura della password dell'account POP3 ----------
// La password non viene salvata in chiaro nel database: viene cifrata con
// una chiave che resta sul computer (chiave .env CC_CHIAVE_POSTA, generata
// al primo avvio se manca). Nessuno può decifrarla dal solo database.
function chiavePosta(env) {
    let k = env.CC_CHIAVE_POSTA;
    if (!k || k.length < 32) k = null;
    return k;
}
function cifra(testo, chiave) {
    const iv = crypto.randomBytes(12);
    const c = crypto.createCipheriv('aes-256-gcm', Buffer.from(chiave, 'hex'), iv);
    const enc = Buffer.concat([c.update(String(testo), 'utf8'), c.final()]);
    return [iv.toString('hex'), enc.toString('hex'), c.getAuthTag().toString('hex')].join('.');
}
function decifra(pacchetto, chiave) {
    try {
        const [iv, enc, tag] = String(pacchetto).split('.');
        const d = crypto.createDecipheriv('aes-256-gcm', Buffer.from(chiave, 'hex'), Buffer.from(iv, 'hex'));
        d.setAuthTag(Buffer.from(tag, 'hex'));
        return Buffer.concat([d.update(Buffer.from(enc, 'hex')), d.final()]).toString('utf8');
    } catch { return null; }
}

// ---------- endpoint POP3 tipici per provider noti ----------
const PROVIDERS = {
    'gmail.com': { host: 'pop.gmail.com', porta: 995, tls: true },
    'outlook.com': { host: 'outlook.office365.com', porta: 995, tls: true },
    'hotmail.com': { host: 'outlook.office365.com', porta: 995, tls: true },
    'libero.it': { host: 'pop3.libero.it', porta: 995, tls: true },
    'virgilio.it': { host: 'pop.virgilio.it', porta: 995, tls: true },
    'aruba.it': { host: 'pop.aruba.it', porta: 995, tls: true },
    'tiscali.it': { host: 'pop.tiscali.it', porta: 995, tls: true },
    'istruzione.it': { host: 'pop.istruzione.it', porta: 995, tls: true },
    'yahoo.com': { host: 'pop.mail.yahoo.com', porta: 995, tls: true },
    'icloud.com': { host: 'pop.mail.me.com', porta: 995, tls: true }
};
function suggerisciProvider(email) {
    const dominio = String(email || '').split('@')[1] || '';
    return PROVIDERS[dominio] || null;
}

// ---------- test immediato di un account POP3 ----------
// ritorna {ok, messaggi} oppure {ok:false, errore}
async function testaAccount(host, porta, usaTls, utente, password) {
    try {
        const msgs = await pop3.elencaMessaggi(host, porta, usaTls, utente, password);
        return { ok: true, messaggi: msgs.length };
    } catch (e) { return { ok: false, errore: e.message }; }
}

// ---------- un giro di lettura per un account POP3 ----------
// leggeSoloQuestiUid: Set di uid già visti (tabella email_lette dell'utente)
// ritorna [{uid, oggetto, da, testo}]
async function leggiNuove(host, porta, usaTls, utente, password, giaVisti) {
    const msgs = await pop3.elencaMessaggi(host, porta, usaTls, utente, password);
    const nuove = [];
    for (const m of msgs) {
        if (giaVisti.has(m.uid)) continue;
        const grezza = await pop3.scaricaMessaggio(host, porta, usaTls, utente, password, m.n);
        const analizzata = pop3.analizzaEmail(grezza);
        nuove.push({ uid: m.uid, ...analizzata });
    }
    return nuove;
}

module.exports = { cifra, decifra, chiavePosta, suggerisciProvider, testaAccount, leggiNuove, PROVIDERS };
