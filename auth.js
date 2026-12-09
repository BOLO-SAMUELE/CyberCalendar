// Funzioni di sicurezza (nessuna dipendenza esterna)
const crypto = require('crypto');

const sha256 = s => crypto.createHash('sha256').update(String(s)).digest('hex');

function hashPassword(pw) {
    const salt = crypto.randomBytes(16).toString('hex');
    return `${salt}:${crypto.scryptSync(pw, salt, 64).toString('hex')}`;
}
function verificaPassword(pw, salvata) {
    if (!salvata || !salvata.includes(':')) return false;
    const [salt, hash] = salvata.split(':');
    const calc = crypto.scryptSync(pw, salt, 64);
    const orig = Buffer.from(hash, 'hex');
    return orig.length === calc.length && crypto.timingSafeEqual(orig, calc);
}

const ALFABETO = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // niente 0/O/1/I/L
function nuovoCodiceUtente() {
    const c = Array.from({ length: 8 }, () => ALFABETO[crypto.randomInt(ALFABETO.length)]).join('');
    return `CC-${c.slice(0, 4)}-${c.slice(4)}`;
}
const normalizzaCodice = c => String(c || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
const nuovoOtp = () => String(crypto.randomInt(100000, 1000000));
const nuovoToken = () => crypto.randomBytes(32).toString('hex');

// limitatore in memoria: max tentativi per chiave in una finestra di tempo
const contatori = new Map();
function bloccato(chiave, max, finestraMs) {
    const ora = Date.now();
    let c = contatori.get(chiave);
    if (!c || c.reset < ora) c = { n: 0, reset: ora + finestraMs };
    c.n++;
    contatori.set(chiave, c);
    return c.n > max;
}
const azzera = chiave => contatori.delete(chiave);

const RE_USERNAME = /^[a-zA-Z0-9_.]{3,20}$/;
const RE_EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

module.exports = { sha256, hashPassword, verificaPassword, nuovoCodiceUtente, normalizzaCodice, nuovoOtp, nuovoToken, bloccato, azzera, RE_USERNAME, RE_EMAIL };
