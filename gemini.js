// Client Gemini via REST (nessuna dipendenza dall'SDK: meno cose che possono rompersi). Richiede Node 18+.
// GEMINI_BASE_URL serve solo per i test automatici (server Gemini simulato in locale).
const BASE = process.env.GEMINI_BASE_URL || 'https://generativelanguage.googleapis.com/v1beta';
const PREFERITI = () => [process.env.GEMINI_MODEL, 'gemini-3.8-flash', 'gemini-3.6-flash', 'gemini-2.5-flash', 'gemini-flash-latest']
    .filter(Boolean).filter((m, i, a) => a.indexOf(m) === i);

let modelloFunzionante = null;
// v2.9.3: le chiavi Google AI Studio valide sono DUE formati: "AIza…" (classica, ~39 caratteri)
// e "AQ…" (nuova generazione "Express", più lunga, con punti). Entrambe funzionano con l'API Gemini.
// Restano escluse solo le righe vuote e i segnaposto d'esempio, così non generiamo il fuorviante
// "API key not valid" ma il messaggio chiaro "chiave mancante".
const SEGNAPOLTO = /incolla|tua_chiave|your_key|xyz|segnaposto|placeholder/i;
const chiave = () => {
    const c = (process.env.GEMINI_API_KEY || '').trim().replace(/^["']|["']$/g, '');
    if (!c) return '';
    if (/^AIza[A-Za-z0-9_\-]{30,}$/.test(c)) return c;   // chiave classica
    if (/^AQ\.[A-Za-z0-9._\-]{30,}$/.test(c)) return c;  // chiave nuova generazione (AQ.…)
    if (SEGNAPOLTO.test(c)) return '';                       // segnaposto d'esempio
    return c;                                                // altro formato: la lascio provare a Google
};

// v2.9.8: chiave di RISERVA — se la principale finisce la quota (429) o viene
// rifiutata, il modulo riprova automaticamente con questa prima di arrendersi.
const chiaveRiserva = () => {
    const c = (process.env.GEMINI_API_KEY_RISERVA || '').trim().replace(/^["']|["']$/g, '');
    if (!c || SEGNAPOLTO.test(c)) return '';
    return c;
};
const chiaviDisponibili = () => [chiave(), chiaveRiserva()].filter(Boolean);

class ErroreGemini extends Error {
    constructor(messaggio, stato, tipo) { super(messaggio); this.stato = stato; this.tipo = tipo; }
}

function classifica(stato, msgGoogle) {
    const m = msgGoogle || '';
    if (stato === 404 || /not found|no longer available|not supported for generateContent/i.test(m)) return 'modello';
    if (stato === 429 || /quota|RESOURCE_EXHAUSTED/i.test(m)) return 'quota';
    if (/API key not valid|API_KEY_INVALID|API key expired/i.test(m) || stato === 401) return 'chiave';
    if (stato === 403) return 'permessi';
    // v2.9.3: errore 400 "User location is not supported" → regione: messaggio dedicato e utile
    if (/location is not supported|USER LOCATION|FAILED_PRECONDITION.*location/i.test(m)) return 'regione';
    return 'altro';
}

const TESTI = {
    chiave: 'La chiave Gemini non è valida. Creane una nuova su https://aistudio.google.com/apikey e incollala in GEMINI_API_KEY nel file .env.',
    permessi: 'La chiave Gemini non ha i permessi per questo servizio (o la regione non è supportata). Crea una nuova chiave su Google AI Studio.',
    quota: 'Quota Gemini esaurita: attendi un minuto e riprova.',
    modello: 'Nessun modello Gemini disponibile con questa chiave.',
    // v2.9.3: chiave valida ma regione bloccata (capita con alcune reti/VPN): cosa fare davvero
    regione: 'La chiave è valida ma Google rifiuta le richieste da questa regione/rete. Prova: 1) senza VPN/proxy, 2) con la chiave creata su https://aistudio.google.com/apikey (bottone "Create API key"), 3) se continua, usa il motore locale dell\'app (funziona sempre senza chiave).'
};

async function chiamaREST(percorso, opzioni = {}) {
    // v2.9.8: prova la chiave principale; se cade per quota/chiave/permessi e c'è
    // una chiave di riserva configurata, riprova subito con quella.
    const chiavi = chiaviDisponibili();
    if (!chiavi.length) throw new ErroreGemini('GEMINI_API_KEY mancante: aprila nel file .env e incolla la chiave.', 0, 'chiave');
    let ultimoErrore = null;
    for (let i = 0; i < chiavi.length; i++) {
        let r;
        try {
            r = await fetch(`${BASE}${percorso}`, {
                ...opzioni,
                headers: { 'Content-Type': 'application/json', 'x-goog-api-key': chiavi[i] }
            });
        } catch (e) {
            throw new ErroreGemini(`Impossibile contattare Google (rete/firewall?): ${e.cause ? e.cause.message : e.message}`, 0, 'rete');
        }
        const testo = await r.text();
        let json; try { json = JSON.parse(testo); } catch { json = null; }
        if (r.ok) return json;
        const msg = (json && json.error && json.error.message) || testo.slice(0, 300);
        const tipo = classifica(r.status, msg);
        ultimoErrore = new ErroreGemini(TESTI[tipo] && tipo !== 'modello' ? `${TESTI[tipo]} (${msg})` : msg, r.status, tipo);
        // vale la pena riprovare con la riserva? sì se la chiave attuale è stata
        // rifiutata o la quota è finita (errori «di chiave», non di rete/modello)
        const rifiutaChiave = ['quota', 'chiave', 'permessi'].includes(tipo);
        const resta = chiavi.length - 1 - i;
        if (rifiutaChiave && resta > 0) {
            console.log(`🔁 Chiave Gemini #${i + 1} rifiutata (${tipo}): passo alla chiave di riserva.`);
            continue;
        }
        throw ultimoErrore;
    }
    throw ultimoErrore;
}

async function elencaModelliFlash() {
    const j = await chiamaREST('/models?pageSize=200');
    return (j.models || [])
        .filter(m => (m.supportedGenerationMethods || []).includes('generateContent'))
        .map(m => m.name.replace(/^models\//, ''))
        .filter(n => /^gemini-[\d.]+-flash$/.test(n) || n === 'gemini-flash-latest')
        .sort((a, b) => b.localeCompare(a, undefined, { numeric: true }));
}

async function generaJSON(prompt, schema) {
    const corpo = model => JSON.stringify({
        contents: [{ role: 'user', parts: [{ text: prompt }] }],
        generationConfig: { responseMimeType: 'application/json', responseSchema: schema }
    });
    const tenta = async model => {
        const j = await chiamaREST(`/models/${model}:generateContent`, { method: 'POST', body: corpo(model) });
        const parti = j.candidates && j.candidates[0] && j.candidates[0].content && j.candidates[0].content.parts;
        if (!parti) throw new ErroreGemini('Gemini non ha restituito una risposta (contenuto bloccato?).', 200, 'altro');
        const t = parti.map(p => p.text || '').join('').replace(/^```json\s*|```\s*$/g, '').trim();
        return JSON.parse(t);
    };

    if (modelloFunzionante) return tenta(modelloFunzionante);

    let ultimo;
    for (const m of PREFERITI()) {
        try { const r = await tenta(m); modelloFunzionante = m; console.log(`🤖 Modello Gemini in uso: ${m}`); return r; }
        catch (e) { ultimo = e; if (e.tipo !== 'modello') throw e; console.warn(`⚠️ Modello ${m} non disponibile con questa chiave.`); }
    }
    // nessun nome noto funziona: chiedi a Google quali modelli ha davvero questa chiave
    for (const m of await elencaModelliFlash()) {
        try { const r = await tenta(m); modelloFunzionante = m; console.log(`🤖 Modello Gemini in uso (auto): ${m}`); return r; }
        catch (e) { ultimo = e; if (e.tipo !== 'modello') throw e; }
    }
    throw ultimo || new ErroreGemini(TESTI.modello, 404, 'modello');
}

async function diagnostica() {
    const out = { chiave_presente: !!chiave(), modello_scelto: null, ok: false, errore: null };
    try {
        const r = await generaJSON('Rispondi con {"ok":true}', { type: 'OBJECT', properties: { ok: { type: 'BOOLEAN' } }, required: ['ok'] });
        out.ok = r.ok === true || r.ok === 'true' || !!r; out.modello_scelto = modelloFunzionante;
    } catch (e) { out.errore = e.message; out.tipo_errore = e.tipo; }
    return out;
}

// dimentica il modello memorizzato: chiamare quando la chiave cambia
function reset() { modelloFunzionante = null; }

function disponibile() { return chiaviDisponibili().length > 0; }
module.exports = { generaJSON, diagnostica, ErroreGemini, modello: () => modelloFunzionante, reset, disponibile, chiaveRiserva: () => !!chiaveRiserva() };
