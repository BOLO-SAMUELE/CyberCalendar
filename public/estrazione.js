/* CyberCalendar v2.8 – motore di estrazione locale + esportazione/importazione ICS
 * Motore adattato dal progetto «Calendario Docenti — Istituto Belluzzi-Da Vinci»
 * (PWA statica, S. Bolognesi 5F a.s. 2026/2027): riconosce date, orari, durate,
 * luoghi e categorie nel testo italiano SENZA chiave Gemini (funziona offline).
 * Trova qui anche l'export .ics del calendario/di un singolo evento, il link
 * «Aggiungi a Google Calendar» e l'import di file .ics. */
'use strict';

/* ================================================================
   1) MOTORE DI ESTRAZIONE LOCALE (testo italiano → eventi)
   ================================================================ */
const MESI_NUM = { gennaio: 1, febbraio: 2, marzo: 3, aprile: 4, maggio: 5, giugno: 6, luglio: 7, agosto: 8, settembre: 9, ottobre: 10, novembre: 11, dicembre: 12 };
const MESI_RX = Object.keys(MESI_NUM).join('|');
const NUM_PAROLE = { un: 1, una: 1, uno: 1, due: 2, tre: 3, quattro: 4, cinque: 5 };

const pad2 = n => String(n).padStart(2, '0');
const isoDi = d => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
const dataDaIso = iso => { const [y, m, g] = iso.split('-').map(Number); return new Date(y, m - 1, g); };
const oggiIso = () => isoDi(new Date());
const piuGiorni = (iso, n) => { const d = dataDaIso(iso); d.setDate(d.getDate() + n); return isoDi(d); };
const inizMaiusc = s => s ? s.charAt(0).toUpperCase() + s.slice(1) : s;

// spezza il testo in frasi, mascherando prima le date numeriche (15/12/2026)
// perché lo «.» del separatore decimale della data non tagli la frase
function dividiFrasi(testo) {
    const maschere = [];
    const t = String(testo).replace(/(\d{1,2})[/.\-](\d{1,2})[/.\-](\d{2,4})/g, m => {
        maschere.push(m); return '«D' + (maschere.length - 1) + '»';
    });
    return t
        .split(/(?:\.\s+|!\s+|\?\s+|;\s*|\n+)/g)
        .map(s => s.trim().replace(/«D(\d+)»/g, (_, i) => maschere[i]))
        .filter(Boolean);
}

// giorno/mese validi; se manca l'anno usa il prossimo in cui la data è futura
function risolviIso(giorno, mese, anno) {
    if (mese < 1 || mese > 12 || giorno < 1 || giorno > 31) return null;
    const prova = y => { const d = new Date(y, mese - 1, giorno); return (d.getMonth() === mese - 1 && d.getDate() === giorno) ? isoDi(d) : null; };
    if (anno) return prova(anno);
    const oggi = oggiIso();
    let iso = prova(+oggi.slice(0, 4));
    if (iso && iso < oggi) { const dopo = prova(+oggi.slice(0, 4) + 1); if (dopo) iso = dopo; }
    return iso;
}

// «15 dicembre», «15 dicembre 2026», «15/12/2026», «oggi», «domani», «dopodomani»
function trovaDate(s) {
    const out = [];
    let m;
    const rx1 = new RegExp('\\b(\\d{1,2})\\s+(?:del\\s+)?(' + MESI_RX + ')\\b(?:\\s+(\\d{4}))?', 'gi');
    while ((m = rx1.exec(s))) {
        const iso = risolviIso(+m[1], MESI_NUM[m[2].toLowerCase()], m[3] ? +m[3] : null);
        if (iso) out.push(iso);
    }
    const rx2 = /(\d{1,2})[/.\-](\d{1,2})[/.\-](\d{2,4})/g;
    while ((m = rx2.exec(s))) {
        let a = +m[3]; if (a < 100) a += 2000;
        const iso = risolviIso(+m[1], +m[2], a);
        if (iso) out.push(iso);
    }
    const rel = s.match(/\b(oggi|domani|dopodomani)\b/i);
    if (rel) {
        const w = rel[1].toLowerCase();
        out.push(piuGiorni(oggiIso(), w === 'oggi' ? 0 : w === 'domani' ? 1 : 2));
    }
    return Array.from(new Set(out));
}

function normalizzaOra(h, mm) {
    let H = parseInt(h, 10), M = mm ? parseInt(mm, 10) : 0;
    if (isNaN(H) || H > 23) H = 23; if (H < 0) H = 0;
    if (isNaN(M) || M > 59) M = 0;
    return pad2(H) + ':' + pad2(M);
}

// «dalle 15:00 alle 18:00», «alle 10», «ore 14», «per le 9», «a partire dalle 8.30»
function trovaOre(s) {
    let m = s.match(/\bdalle\s+(\d{1,2})\s*[.,:h]?\s*(\d{2})?\s+(?:fino\s+alle\s+)?alle\s+(\d{1,2})\s*[.,:h]?\s*(\d{2})?/i);
    if (m) return { inizio: normalizzaOra(m[1], m[2]), fine: normalizzaOra(m[3], m[4]) };
    m = s.match(/\b(?:alle|dalle|ore|ora|h\.|per\s+le|a\s+partire\s+dalle)\s*(\d{1,2})\s*[.,:h]?\s*(\d{2})?\b/i);
    if (m) return { inizio: normalizzaOra(m[1], m[2]), fine: null };
    return null;
}

// classificazione → tipo+categoria CyberCalendar
function classificaTesto(t) {
    t = ' ' + String(t || '').toLowerCase() + ' ';
    if (/interrogazion|esame orale/.test(t)) return { tipo: 'interrogazione', categoria: 'scolastico' };
    if (/verifica|compito in classe|compito scritto|prova scritta|prova di|test di/.test(t)) return { tipo: 'verifica', categoria: 'scolastico' };
    if (/collegio|consiglio|riunione|assemblea|scrutinio|colloqui|incontro|dipartimento|staff|ricevimento|convocazion|open day|accoglienza|recupero|sportello/.test(t)) return { tipo: 'riunione', categoria: 'scolastico' };
    if (/gita|uscita didattica|visita d'istruzione/.test(t)) return { tipo: 'gita', categoria: 'entrambi' };
    if (/scadenza|entro|termine|consegn|presentar|iscrizion|deadline|ultimo giorno|chiudono/.test(t)) return { tipo: 'scadenza', categoria: 'scolastico' };
    if (/circolare|avviso|comunicazione della scuola/.test(t)) return { tipo: 'altro', categoria: 'scolastico' };
    if (/visita medica|dentista|medico/.test(t)) return { tipo: 'visita medica', categoria: 'personale' };
    if (/allenament|sport|partita|palestra|training/.test(t)) return { tipo: 'sport', categoria: 'personale' };
    if (/compleanno|compleanno di/.test(t)) return { tipo: 'compleanno', categoria: 'personale' };
    if (/appuntamento/.test(t)) return { tipo: 'appuntamento', categoria: 'personale' };
    return null;
}

// ripulisce i incipit burocratici e accorcia
function pulisciTitolo(s) {
    let t = String(s).replace(/^[-–—•*\s]+/, '');
    t = t.replace(/^(si comunica che|comunichiamo che|si informa che|si informano [a-z. ]{0,40}che|comunico che|vi comunico che|avviso|si convoca|il dirigente scolastico convoca)\s*/i, '');
    t = t.replace(/\s+/g, ' ').trim();
    if (t.length > 90) t = t.slice(0, 90).replace(/\s+\S*$/, '') + '…';
    return inizMaiusc(t);
}

// «aula magna», «aula 12», «palestra», «laboratorio di chimica», «presso la biblioteca»…
function trovaLuogo(s) {
    const m = s.match(/\b(aula magna|aula\s[a-z0-9]{1,4}|sala\s[a-z0-9 ]{2,18}|palestra[a-z0-9 ]{0,12}|laboratorio[a-z0-9 ']{2,20}|biblioteca|teatro\s[a-z]{3,12}|segreteria didattica|presidenza|presso\s[^,.;:]{3,40})/i);
    return m ? m[0].replace(/\s+/g, ' ').replace(/^presso\s+/i, '').trim() : '';
}

// Estrae gli eventi da un testo italiano (fallback locale di Gemini).
// Ritorna proposte nel formato di CyberCalendar:
// { titolo, data, ora, descrizione, categoria, tipo, luogo, fonte }
function estraiEventiLocale(testo, fonte) {
    const trovati = [];
    const visti = new Set();
    dividiFrasi(String(testo || '')).forEach(frase => {
        if (frase.length > 420) return;
        const date = trovaDate(frase);
        if (!date.length) return;
        const ore = trovaOre(frase);
        const cls = classificaTesto(frase);
        date.forEach(data => {
            const chiave = data + '|' + (ore ? ore.inizio : 'x');
            if (visti.has(chiave)) return;
            visti.add(chiave);
            trovati.push({
                titolo: pulisciTitolo(frase),
                data,
                ora: ore ? ore.inizio : '08:00',
                descrizione: frase.length > 220 ? frase.slice(0, 220) + '…' : frase,
                categoria: cls ? cls.categoria : 'scolastico',
                tipo: cls ? cls.tipo : 'altro',
                luogo: trovaLuogo(frase),
                fonte: fonte || 'Testo'
            });
        });
    });
    return trovati;
}

/* ================================================================
   2) EXPORT / IMPORT ICS (Google Calendar, Outlook, Apple Calendario)
   ================================================================ */
const CAT_ICS = { scolastico: 'Scolastico', personale: 'Personale', entrambi: 'Scolastico e personale' };
const icsEsc = s => String(s ?? '').replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
const icsEsci = s => String(s ?? '').replace(/\\n/g, '\n').replace(/\\,/g, ',').replace(/\\;/g, ';').replace(/\\\\/g, '\\');
const icsOraStampa = () => new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
const icsCompact = (data, ora) => `${data.replace(/-/g, '')}T${(ora || '08:00').replace(':', '')}00`;
const oraPiu = (ora, h) => { const [H, M] = (ora || '08:00').split(':').map(Number); return pad2(Math.min(23, H + h)) + ':' + pad2(M); };

function eventoICS(ev) {
    const righe = ['BEGIN:VEVENT', `UID:${ev.id}@cybercalendar`, 'DTSTAMP:' + icsOraStampa(),
        'DTSTART:' + icsCompact(ev.data, ev.ora), 'DTEND:' + icsCompact(ev.data, oraPiu(ev.ora, 1)),
        'SUMMARY:' + icsEsc(ev.titolo)];
    if (ev.luogo) righe.push('LOCATION:' + icsEsc(ev.luogo));
    righe.push('DESCRIPTION:' + icsEsc(`${ev.descrizione ? ev.descrizione + '\n' : ''}[${CAT_ICS[ev.categoria] || 'Impegno'}${ev.classe ? ' · classe ' + ev.classe : ''}] ${ev.fonte || 'Manuale'} · CyberCalendar`));
    righe.push('CATEGORIES:' + (CAT_ICS[ev.categoria] || 'Impegno'), 'END:VEVENT');
    return righe.join('\r\n');
}

function calendarioICS(eventi) {
    return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//CyberCalendar//CyberCalendar 2.8//IT', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH']
        .concat((eventi || []).map(eventoICS)).concat(['END:VCALENDAR']).join('\r\n');
}

// link «Aggiungi a Google Calendar» per un singolo evento
function urlGoogle(ev) {
    const p = new URLSearchParams({
        action: 'TEMPLATE', ctz: 'Europe/Rome',
        text: ev.titolo,
        dates: `${icsCompact(ev.data, ev.ora)}/${icsCompact(ev.data, oraPiu(ev.ora, 1))}`,
        details: `${ev.descrizione || ''}\n${CAT_ICS[ev.categoria] || ''}${ev.classe ? ' · classe ' + ev.classe : ''} · CyberCalendar`.trim(),
        location: ev.luogo || ''
    });
    return 'https://calendar.google.com/calendar/render?' + p.toString();
}

// scarica un file generato dal browser (blob)
function scaricaFile(nome, mime, contenuto) {
    const blob = new Blob([contenuto], { type: mime + ';charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = nome;
    document.body.appendChild(a); a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 800);
}

// legge un file .ics → proposte eventi CyberCalendar (da confermare in revisione)
function parsaICS(testo) {
    const piatto = String(testo).replace(/\r\n[ \t]/g, '').replace(/\n[ \t]/g, '');
    return piatto.split('BEGIN:VEVENT').slice(1).map(blocco => {
        const prendi = k => { const m = blocco.match(new RegExp('^' + k + '[^:\\n\\r]*:(.*)$', 'm')); return m ? m[1].trim() : ''; };
        const ds = prendi('DTSTART');
        const mS = ds.match(/(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2}))?/);
        if (!mS) return null;
        const luogo = icsEsci(prendi('LOCATION'));
        const desc = icsEsci(prendi('DESCRIPTION'));
        return {
            titolo: icsEsci(prendi('SUMMARY')) || 'Evento importato',
            data: `${mS[1]}-${mS[2]}-${mS[3]}`,
            ora: mS[4] ? `${mS[4]}:${mS[5]}` : '08:00',
            descrizione: desc.slice(0, 500),
            categoria: 'scolastico', tipo: 'altro', luogo: luogo.slice(0, 80),
            fonte: 'Import .ics'
        };
    }).filter(Boolean);
}
