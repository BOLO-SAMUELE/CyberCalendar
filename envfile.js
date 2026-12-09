// envfile.js - scrittura sicura delle variabili nel file .env (configurazione IA dall'app).
// Scrive in modo atomico (.env.tmp -> rename) per non corrompere il file se il processo muore a metà.
'use strict';
const fs = require('fs');
const path = require('path');

const PERCORSO = path.join(__dirname, '.env');

function leggi() {
    try { return fs.readFileSync(PERCORSO, 'utf8'); } catch { return ''; }
}

// imposta(nome, valore): sostituisce la riga "NOME=..." esistente o la aggiunge in fondo.
function imposta(nome, valore) {
    const re = new RegExp(`^\\s*${nome}\\s*=.*$`, 'm');
    const riga = `${nome}=${valore}`;
    let testo = leggi();
    if (re.test(testo)) testo = testo.replace(re, riga);
    else testo = testo.replace(/\s+$/, '') + (testo.trim() ? '\n' : '') + riga + '\n';
    fs.writeFileSync(PERCORSO + '.tmp', testo, 'utf8');
    fs.renameSync(PERCORSO + '.tmp', PERCORSO);
}

module.exports = { imposta, PERCORSO };
