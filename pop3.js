// pop3.js - client POP3 minimale in Node puro (nessuna dipendenza esterna).
// V2.9.5 «Posta in tempo reale»: legge le email dell'account scolastico o
// personale (qualsiasi provider: Outlook, Libero, Zimbra scolastico, Aruba…)
// con POP3/TLS. Serve solo a LEGGERE le email in arrivo: le stesse che
// arriverebbero nella posta del telefono.
'use strict';
const net = require('net');
const tls = require('tls');

// Dialogue helper: opens the socket, waits for the greeting, sends commands,
// resolves with the data lines. `comandi` is a list of {cmd, attesa} where
// attesa = 'righe' (multi-line response terminated by '.') or 'una' (single line).
function dialoga(host, porta, usaTls, comandi, timeoutMs = 15000) {
    return new Promise((resolve, reject) => {
        let sock, buffer = '', fase = 0, attesaMulti = false, righe = [], finito = false, fallita = false;
        const timer = setTimeout(() => { fallita = true; chiudi(); reject(new Error(`Timeout di connessione a ${host}:${porta}`)); }, timeoutMs);
        const tutto = [{ cmd: 'NOOP', attesa: 'una' }, ...comandi]; // il NOOP assorbe il saluto +OK del server
        function chiudi() { clearTimeout(timer); try { sock && sock.destroy(); } catch {} }
        function prossima() {
            if (fase >= tutto.length) { finito = true; chiudi(); resolve(righe); return; }
            attesaMulti = tutto[fase].attesa === 'righe';
            righe = [];
            sock.write(tutto[fase].cmd + '\r\n');
        }
        const connesso = () => {
            sock.setEncoding('binary');
            sock.on('data', onDati);
            sock.on('error', e => { if (!finito) { fallita = true; chiudi(); reject(new Error(e.code === 'ERR_SSL_WRONG_VERSION_NUMBER' ? `Il server ${host}:${porta} non accetta TLS (porta SSL?). ${e.message}` : `${host}: ${e.message}`)); } });
            sock.on('close', () => { if (!finito && !fallita) { fallita = true; chiudi(); reject(new Error('Connessione chiusa inattesa dal server di posta')); } });
            fase = 0; attesaMulti = false; righe = [];
        };
        function onDati(chunk) {
            buffer += chunk.toString('binary');
            let i;
            while ((i = buffer.indexOf('\r\n')) >= 0) {
                const riga = buffer.slice(0, i); buffer = buffer.slice(i + 2);
                if (attesaMulti) {
                    if (riga === '.') { fase++; prossima(); return; }
                    righe.push(riga.startsWith('..') ? riga.slice(1) : riga);
                } else {
                    if (riga.startsWith('+')) { righe.push(riga); fase++; prossima(); return; }
                    if (riga.startsWith('-')) { fallita = true; chiudi(); reject(new Error('POP3: ' + riga.slice(1).trim())); return; }
                }
            }
        }
        // apri il socket: i listener di errore vanno aggiunti SUBITO (prima
        // dell'handshake), perché un rifiuto TLS può arrivare prima del
        // callback di connessione e altrimenti crasha il processo intero
        function gestisciErrori(e) {
            if (finito || fallita) return;
            fallita = true;
            const msg = e.code === 'ERR_SSL_WRONG_VERSION_NUMBER'
                ? `il server ${host}:${porta} non accetta TLS (prova la porta 110 o disattiva TLS)`
                : `${host}:${porta}: ${e.message || e.code || e}`;
            chiudi(); reject(new Error(msg));
        }
        if (usaTls) {
            sock = tls.connect({ host, port: porta, rejectUnauthorized: false });
            sock.on('error', gestisciErrori);
            sock.once('secureConnect', connesso);
        } else {
            sock = net.connect({ host, port: porta });
            sock.on('error', gestisciErrori);
            sock.once('connect', connesso);
        }
        sock.setTimeout(timeoutMs, () => { if (!finito && !fallita) { fallita = true; chiudi(); reject(new Error(`Nessuna risposta da ${host}:${porta}`)); } });
    });
}

// leggeUIDL(host, porta, usaTls, utente, password): elenco {uid, n} presenti sul server
async function elencaMessaggi(host, porta, usaTls, utente, password) {
    const ris = await dialoga(host, porta, usaTls, [
        { cmd: `USER ${utente}`, attesa: 'una' },
        { cmd: `PASS ${password}`, attesa: 'una' },
        { cmd: 'UIDL', attesa: 'righe' }
    ]);
    return ris.map(r => { const m = r.split(/\s+/); return { n: +m[0], uid: m[1] }; }).filter(x => x.n > 0 && x.uid);
}

// scarica un messaggio (numero n) e restituisce il testo grezzo della email
async function scaricaMessaggio(host, porta, usaTls, utente, password, n) {
    const ris = await dialoga(host, porta, usaTls, [
        { cmd: `USER ${utente}`, attesa: 'una' },
        { cmd: `PASS ${password}`, attesa: 'una' },
        { cmd: `RETR ${n}`, attesa: 'righe' }
    ]);
    return ris.join('\n');
}

// ---------- parsing della email scaricata (MIME, in Node puro) ----------

// decodifica le "encoded words" RFC 2047: =?UTF-8?B?....?= / =?iso-8859-1?Q?...?=
function decodificaEncWord(s) {
    return String(s || '').replace(/=\?([^?]+)\?([BbQq])\?([^?]*)\?=/g, (_, charset, mod, testo) => {
        try {
            let dec;
            if (mod.toUpperCase() === 'B') dec = Buffer.from(testo, 'base64');
            else dec = Buffer.from(testo.replace(/_/g, ' ').replace(/=([0-9A-Fa-f]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16))), 'binary');
            const cs = /utf-?8/i.test(charset) ? 'utf8' : /8859-1|latin1/i.test(charset) ? 'latin1' : 'binary';
            return dec.toString(cs === 'binary' ? 'utf8' : cs);
        } catch { return testo; }
    });
}

// estrae {oggetto, da, testo} da una email POP3 grezza (header + corpo MIME)
function analizzaEmail(grezza) {
    const separatore = grezza.match(/\r\n\r\n|\n\n/);
    if (!separatore) return { oggetto: '', da: '', testo: decodificaEncWord(grezza).slice(0, 5000) };
    const zonaHeader = grezza.slice(0, separatore.index);
    const corpo = grezza.slice(separatore.index + separazione(separatore[0]));
    const header = {};
    let ultima = null;
    for (const riga of zonaHeader.split(/\r?\n/)) {
        if (/^[ \t]/.test(riga) && ultima) header[ultima] += ' ' + riga.trim(); // riga continuata (RFC 5322)
        else { const m = /^([A-Za-z-]+):\s*(.*)$/.exec(riga); if (m) { ultima = m[1].toLowerCase(); header[ultima] = m[2]; } }
    }
    const tipo = (header['content-type'] || 'text/plain').toLowerCase();
    const codifica = (header['content-transfer-encoding'] || '').trim().toLowerCase();
    let testo = corpo;
    // multipart: cerca la prima parte text/plain (o text/html)
    const mBordo = tipo.match(/boundary="?([^";]+)"?/i);
    if (mBordo) {
        const parti = corpo.split('--' + mBordo[1]);
        let scelta = null;
        for (const parte of parti) {
            const p = parte.match(/\r\n\r\n|\n\n/);
            if (!p) continue;
            const ph = parte.slice(0, p.index).toLowerCase();
            if (ph.includes('text/plain')) { scelta = { testo: parte.slice(p.index + separazione(p[0])), enc: (/content-transfer-encoding:\s*(\S+)/i.exec(ph) || [])[1] }; break; }
            if (ph.includes('text/html') && !scelta) { const div = { testo: parte.slice(p.index + separazione(p[0])), enc: (/content-transfer-encoding:\s*(\S+)/i.exec(ph) || [])[1], html: true }; if (!scelta) scelta = div; }
        }
        if (scelta) {
            testo = decodificaCorpo(scelta.testo, (scelta.enc || '').toLowerCase());
            if (scelta.html) testo = testo.replace(/<style[\s\S]*?<\/style>/gi, ' ').replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, ' ');
        } else testo = '';
    } else {
        testo = decodificaCorpo(corpo, codifica);
        if (tipo.includes('html')) testo = testo.replace(/<style[\s\S]*?<\/style>/gi, ' ').replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, ' ');
    }
    testo = decodificaEncWord(testo).replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>');
    return {
        oggetto: decodificaEncWord(header['subject'] || ''),
        da: decodificaEncWord(header['from'] || ''),
        testo: testo.replace(/\r/g, '').slice(0, 20000)
    };
}
function separazione(s) { return s.length; }
function decodificaCorpo(testo, codifica) {
    const t = String(testo || '');
    if (/base64/.test(codifica)) { try { return Buffer.from(t.replace(/[^A-Za-z0-9+/=]/g, ''), 'base64').toString('utf8'); } catch { return t; } }
    if (/quoted-printable/.test(codifica)) {
        return t.replace(/=\r?\n/g, '').replace(/=([0-9A-Fa-f]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16)))
            .replace(/=3D/gi, '=');
    }
    return t;
}

module.exports = { elencaMessaggi, scaricaMessaggio, analizzaEmail };
