// Database SQLite con doppio motore: prima il pacchetto "sqlite3"; se non si installa/compila
// (succede spesso su Windows) usa "node:sqlite" incluso in Node 22.5+.
// Il file database.db viene creato nella cartella del progetto (NON in /tmp: su Windows
// /tmp non esiste e si otterrebbe SQLITE_CANTOPEN, che impediva al server di avviarsi).
const path = require('path');
// v2.9.2: su deploy online (Fly/Render) un volume può montare /data: DATABASE_PATH lo indica.
// Default invariato: database.db nella cartella del progetto (Windows incluso).
const PERCORSO_DB = process.env.DATABASE_PATH || path.join(__dirname, 'database.db');
let motore = null, nome = null;

try {
    const sqlite3 = require('sqlite3');
    const d = new sqlite3.Database(PERCORSO_DB);
    motore = {
        all: (sql, p = []) => new Promise((res, rej) => d.all(sql, p, (e, r) => e ? rej(e) : res(r))),
        run: (sql, p = []) => new Promise((res, rej) => d.run(sql, p, function (e) { e ? rej(e) : res({ lastID: this.lastID, changes: this.changes }); }))
    };
    nome = 'sqlite3';
} catch (e1) {
    try {
        const { DatabaseSync } = require('node:sqlite');
        const d = new DatabaseSync(PERCORSO_DB);
        const pulisci = p => p.map(v => v === undefined ? null : v);
        motore = {
            all: async (sql, p = []) => d.prepare(sql).all(...pulisci(p)),
            run: async (sql, p = []) => { const r = d.prepare(sql).run(...pulisci(p)); return { lastID: Number(r.lastInsertRowid), changes: r.changes }; }
        };
        nome = 'node:sqlite';
    } catch (e2) {
        console.error('❌ Nessun motore SQLite disponibile.');
        console.error('   Soluzione: installa Node.js 22 o superiore da https://nodejs.org (include SQLite) e rilancia start.bat.');
        process.exit(1);
    }
}
module.exports = { ...motore, nome };
