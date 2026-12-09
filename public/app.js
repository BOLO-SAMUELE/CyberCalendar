/* CyberCalendar v2.0 – frontend dinamico ed efficiente */
'use strict';

// ---------------------------------------------------------------- stato
let token = localStorage.getItem('cc_token') || null;
let utente = null;
let eventi = [];
let filtroCat = 'tutti';
let query = '';
let calendario = null;
let calendarioResizeTimer = null;
let eventoAperto = null;
let modificaId = null;
let proposte = [];
let regInfo = { email: '', token: null, utente: null, codice: '' };
let timersAvviati = false;
let calendarioPronto = false;
const COLORI = { scolastico: '#38bdf8', personale: '#6366f1', entrambi: '#0891b2' };

// tipi di impegno per categoria (valore → icona + etichetta); il server valida gli stessi valori
const TIPI = {
    scolastico: [['verifica', '📝 Verifica'], ['interrogazione', '🎤 Interrogazione'], ['compito', '📚 Compito in classe'],
        ['gita', '🚌 Gita / uscita'], ['riunione', '👥 Riunione'], ['scadenza', '⏰ Scadenza'], ['altro', '📌 Altro']],
    personale: [['visita medica', '🩺 Visita medica'], ['sport', '⚽ Sport / allenamento'], ['appuntamento', '📅 Appuntamento'],
        ['compleanno', '🎂 Compleanno'], ['altro', '📌 Altro']]
};
// v2.9.8: «entrambi» non è più selezionabile nel form NUOVO impegno;
// la chip filtro «Entrambi» resta e mostra i vecchi impegni misti già salvati
const TIPO_ICONA = Object.fromEntries([...TIPI.scolastico, ...TIPI.personale].map(([v, l]) => [v, l.split(' ')[0]]));
const TIPO_ETICHETTA = t => { const l = [...TIPI.scolastico, ...TIPI.personale].find(([v]) => v === t); return l ? l[1] : '📌 Altro'; };
const eDocente = u => !!(u && u.ruolo === 'professore');
const CAT_ETICHETTA = { scolastico: 'Scolastico', personale: 'Personale', entrambi: 'Scolastico e personale' };
// filtro per chip: "Scolastici" e "Personali" includono anche gli impegni "entrambi"
const CAT_FILTRI = {
    tutti: () => true,
    scolastico: c => c === 'scolastico' || c === 'entrambi',
    personale: c => c === 'personale' || c === 'entrambi',
    entrambi: c => c === 'entrambi'
};

// ---------------------------------------------------------------- utilità
const $ = id => document.getElementById(id);
const pad = n => String(n).padStart(2, '0');
const isoLocale = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const dtEvento = ev => new Date(`${ev.data}T${ev.ora}:00`);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function toast(msg, tipo = 'info', ms = 4800) {
    const t = document.createElement('div');
    t.className = `toast ${tipo === 'info' ? '' : tipo}`;
    t.textContent = msg;
    const chiudi = () => { t.classList.add('esce'); setTimeout(() => t.remove(), 300); };
    t.onclick = chiudi;
    const w = $('toasts');
    // limite toast accumulati (max 5, rimuovi i più vecchi)
    while (w.children.length >= 5) w.firstChild.click();
    w.appendChild(t);
    setTimeout(chiudi, ms);
}

function caricamento(btn, on, testo) {
    if (!btn) return;
    if (on) { btn.dataset.orig = btn.innerHTML; btn.classList.add('loading'); if (testo) btn.innerHTML = testo; }
    else { btn.classList.remove('loading'); if (btn.dataset.orig) btn.innerHTML = btn.dataset.orig; }
}

async function api(percorso, opt = {}) {
    const headers = {};
    if (token) headers.Authorization = 'Bearer ' + token;
    let body;
    if (opt.form) body = opt.form;
    else if (opt.body) { headers['Content-Type'] = 'application/json'; body = JSON.stringify(opt.body); }
    let res;
    try { res = await fetch(percorso, { method: opt.method || 'GET', headers, body }); }
    catch {
        toast(location.protocol === 'file:'
            ? 'Hai aperto il file direttamente: avvia start.bat e usa http://localhost:3000'
            : 'Server non raggiungibile: controlla che start.bat sia in esecuzione.', 'err');
        return { ok: false, status: 0, data: {} };
    }
    const data = await res.json().catch(() => ({}));
    if (res.status === 401 && token && !data.collega) sessioneScaduta();
    return { ok: res.ok, status: res.status, data };
}

// ---------------------------------------------------------------- modali
function apri(id) { $(id).classList.remove('hidden'); }
function chiudi(id) { $(id).classList.add('hidden'); }
function chiudiTutti() { document.querySelectorAll('.overlay').forEach(o => o.classList.add('hidden')); $('dropdown').classList.add('hidden'); }
const modaleAperta = () => !!document.querySelector('.overlay:not(.hidden)');

document.addEventListener('click', e => {
    const el = e.target.closest('[data-chiudi]');
    if (el && (!el.classList.contains('overlay') || e.target === el)) chiudi(el.dataset.chiudi);
    if (!e.target.closest('.menu')) $('dropdown').classList.add('hidden');
});

// ---------------------------------------------------------------- tema
function applicaTema(t) {
    document.documentElement.dataset.tema = t;
    document.body.dataset.tema = t;
    const b = $('btn-tema'); if (b) b.textContent = t === 'chiaro' ? '☀️' : '🌙';
    const meta = document.querySelector('meta[name=theme-color]:not([media])') || document.querySelector('meta[name=theme-color]');
    if (meta) meta.content = t === 'chiaro' ? '#eef2ff' : '#050816';
}
function cambiaTema() {
    const nuovo = document.documentElement.dataset.tema === 'chiaro' ? 'scuro' : 'chiaro';
    localStorage.setItem('cc_tema', nuovo); applicaTema(nuovo);
}

// ---------------------------------------------------------------- effetto ripple sui bottoni
document.addEventListener('pointermove', e => {
    const btn = e.target.closest('.btn');
    if (!btn) return;
    const r = btn.getBoundingClientRect();
    btn.style.setProperty('--x', `${e.clientX - r.left}px`);
    btn.style.setProperty('--y', `${e.clientY - r.top}px`);
});

// --------------------------------------------------------------- topbar scroll shadow
window.addEventListener('scroll', () => {
    const tb = document.querySelector('.topbar');
    if (tb) tb.classList.toggle('scrolled', window.scrollY > 8);
}, { passive: true });

// ================================================================ ACCESSO
function vistaAuth(v) {
    document.querySelectorAll('.vista').forEach(el => el.classList.add('hidden'));
    $('v-' + v).classList.remove('hidden');
    const tabs = $('auth-tabs');
    // 'accesso' (email+codice) e 'login' (password) sono entrambe sotto la tab "Accedi"
    const conTab = ['accesso', 'login', 'registra'].includes(v);
    tabs.classList.toggle('nascosto', !conTab);
    tabs.classList.toggle('reg', v === 'registra');
    tabs.querySelectorAll('.tab').forEach(t => t.classList.toggle('active', t.dataset.vista === v || (v === 'login' && t.dataset.vista === 'accesso')));
}

function mostraPw(id, btn) {
    const i = $(id); const mostra = i.type === 'password';
    i.type = mostra ? 'text' : 'password'; btn.textContent = mostra ? '🙈' : '👁';
}

function forzaPw(p) {
    let s = 0;
    if (p.length >= 8) s++; if (p.length >= 12) s++;
    if (/[a-z]/.test(p) && /[A-Z]/.test(p)) s++;
    if (/\d/.test(p) && /[^A-Za-z0-9]/.test(p)) s++;
    const liv = [['0%', 'var(--line)', 'Scegli una password che non usi altrove'], ['25%', '#fb7185', 'Debole'], ['50%', '#fbbf24', 'Discreta'], ['75%', '#34d399', 'Buona'], ['100%', '#38bdf8', 'Ottima']];
    const [w, c, t] = liv[p ? Math.max(1, s) : 0];
    $('meter-bar').style.width = w; $('meter-bar').style.background = c; $('meter-txt').textContent = t;
}

async function faiLogin(e) {
    e.preventDefault();
    const b = $('btn-login'); caricamento(b, true, 'Accesso…');
    const r = await api('/api/auth/login', { method: 'POST', body: { identificativo: $('login-id').value, password: $('login-pw').value } });
    caricamento(b, false);
    if (r.ok) return impostaSessione(r.data.token, r.data.utente);
    if (r.data.da_verificare) {
        // il server rigenera il codice e lo mostra qui in pagina (v3.0.0: niente email)
        regInfo.email = r.data.email;
        mostraCodice(r.data.email_inviata === true, r.data);
        toast('Email non ancora verificata: il codice è mostrato nella schermata.', 'warn', 5000);
        return;
    }
    if (r.status) toast(r.data.errore || 'Accesso non riuscito.', 'err');
}

// ---- Schermata principale: accesso con email + codice OTP ----
let timerAccCooldown = null;
async function inviaCodiceAccesso() {
    const email = $('acc-email').value.trim().toLowerCase();
    if (!email) return toast('Inserisci la tua email.', 'err');
    const b = $('btn-acc-codice'); caricamento(b, true, 'Invio…');
    const r = await api('/api/auth/accesso-email', { method: 'POST', body: { email } });
    caricamento(b, false);
    if (!r.ok) {
        if (r.status) {
            toast(r.data.errore || 'Invio non riuscito.', 'err');
            if (r.data.registrati) setTimeout(() => vistaAuth('registra'), 1100);
            else if (r.data.da_verificare) { regInfo.email = email; setTimeout(() => vistaAuth('codice'), 1100); }
        }
        return;
    }
    // mostra il campo del codice e il pulsante di accesso
    $('campo-acc-codice').classList.remove('hidden');
    $('btn-acc-entra').classList.remove('hidden');
    const fb = $('acc-feedback');
    // v3.0.0: nessuna email — il codice di accesso si mostra sempre qui in pagina
    fb.innerHTML = `Il tuo codice di accesso è <b class="codice-dev" style="font-family:'Orbitron',monospace;font-size:1.25rem;letter-spacing:.2em;color:var(--blue);background:rgba(56,189,248,.12);padding:.2rem .5rem;border-radius:6px">${esc(r.data.codice_dev || '—')}</b> — inseriscilo qui sotto. Vale 10 minuti.`;
    $('acc-codice').value = '';
    setTimeout(() => $('acc-codice').focus(), 120);
    // cooldown 30 secondi sul bottone di invio
    let s = 30; clearInterval(timerAccCooldown);
    b.disabled = true;
    timerAccCooldown = setInterval(() => {
        s--; b.textContent = s > 0 ? `📨 Invia di nuovo (${s}s)` : '📨 Invia di nuovo';
        if (s <= 0) { clearInterval(timerAccCooldown); b.disabled = false; }
    }, 1000);
}

async function verificaAccesso(e) {
    e.preventDefault();
    const email = $('acc-email').value.trim().toLowerCase();
    if (!email) return toast('Inserisci la tua email.', 'err');
    const b = $('btn-acc-entra'); caricamento(b, true, 'Accesso…');
    const r = await api('/api/auth/verifica-accesso', { method: 'POST', body: { email, codice: $('acc-codice').value } });
    caricamento(b, false);
    if (r.ok) { toast(`👋 Bentornato, ${r.data.utente.username}!`, 'ok'); return impostaSessione(r.data.token, r.data.utente); }
    if (r.status) toast(r.data.errore || 'Codice non valido.', 'err');
}

async function faiRegistrazione(e) {
    e.preventDefault();
    if ($('reg-pw').value !== $('reg-pw2').value) return toast('Le due password non coincidono.', 'err');
    const ruolo = document.querySelector('#reg-ruolo button.active').dataset.v;
    const classe = $('reg-classe').value.trim();
    if (ruolo === 'studente' && !classe) return toast('Inserisci la tua classe (es. 4BINFO): serve per vedere gli impegni pubblicati dai docenti.', 'err');
    if (ruolo === 'professore' && classe) return toast('I docenti non hanno una classe fissa: la scelgono quando pubblicano un impegno.', 'err');
    const b = $('btn-reg'); caricamento(b, true, 'Invio codice…');
    const email = $('reg-email').value.trim().toLowerCase();
    const r = await api('/api/auth/registra', { method: 'POST', body: { username: $('reg-username').value, email, password: $('reg-pw').value, ruolo, classe } });
    caricamento(b, false);
    if (!r.ok) return r.status && toast(r.data.errore || 'Registrazione non riuscita.', 'err');
    regInfo.email = email;
    mostraCodice(r.data.email_inviata, r.data);
}

let timerReinvia = null;
function mostraCodice(inviata, info = {}) {
    vistaAuth('codice');
    // v3.0.0: nessuna email da configurare — il codice si mostra sempre in pagina
    $('codice-sub').innerHTML = `Il tuo codice di verifica è <b class="codice-dev" style="font-family:'Orbitron',monospace;font-size:1.3rem;letter-spacing:.2em;color:var(--blue);background:rgba(56,189,248,.12);padding:.2rem .5rem;border-radius:6px">${esc(info.codice_dev || '—')}</b> — inseriscilo qui sotto. Vale 10 minuti.`;
    $('codice-otp').value = ''; setTimeout(() => $('codice-otp').focus(), 100);
    avviaCooldownReinvia();
}
function avviaCooldownReinvia() {
    const b = $('btn-reinvia'); let s = 30; clearInterval(timerReinvia);
    b.disabled = true;
    timerReinvia = setInterval(() => {
        s--; b.textContent = s > 0 ? `Invia di nuovo il codice (${s}s)` : 'Invia di nuovo il codice';
        if (s <= 0) { clearInterval(timerReinvia); b.disabled = false; }
    }, 1000);
    b.textContent = 'Invia di nuovo il codice (30s)';
}
async function reinviaCodice() {
    const r = await api('/api/auth/reinvia', { method: 'POST', body: { email: regInfo.email } });
    if (!r.ok) return r.status && toast(r.data.errore || 'Impossibile reinviare.', 'err');
    toast('Nuovo codice generato: lo vedi in pagina.', 'ok');
    avviaCooldownReinvia();
}

async function verificaCodice(e) {
    e.preventDefault();
    const b = $('btn-otp'); caricamento(b, true, 'Verifica…');
    const r = await api('/api/auth/verifica', { method: 'POST', body: { email: regInfo.email, codice: $('codice-otp').value } });
    caricamento(b, false);
    if (!r.ok) { if (r.status) toast(r.data.errore || 'Codice non valido.', 'err'); return; }
    regInfo.token = r.data.token; regInfo.utente = r.data.utente; regInfo.codice = r.data.codice_utente;
    $('codice-utente-box').textContent = regInfo.codice;
    $('codice-salvato').checked = false; $('btn-entra').disabled = true;
    vistaAuth('benvenuto');
}
async function copiaCodiceUtente(btn) {
    try { await navigator.clipboard.writeText(regInfo.codice); btn.textContent = '✅ Copiato'; setTimeout(() => btn.textContent = '📋 Copia', 1800); }
    catch { toast('Seleziona il codice e copialo a mano.', 'warn'); }
}
function scaricaCodiceUtente() {
    const nome = regInfo.utente ? regInfo.utente.username : 'utente';
    const blob = new Blob([`CyberCalendar\nNome utente: ${nome}\nCodice utente: ${regInfo.codice}\n\nServe per recuperare la password. Conservalo in un posto sicuro.\n`], { type: 'text/plain' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'cybercalendar-codice-utente.txt'; a.click(); URL.revokeObjectURL(a.href);
}
function entraDopoRegistrazione() { const t = regInfo.token, u = regInfo.utente; regInfo.codice = ''; impostaSessione(t, u); }

async function faiReset(e) {
    e.preventDefault();
    const b = $('btn-reset'); caricamento(b, true, 'Aggiornamento…');
    const r = await api('/api/auth/reset', { method: 'POST', body: { username: $('reset-username').value, codice_utente: $('reset-codice').value, nuova_password: $('reset-pw').value } });
    caricamento(b, false);
    if (!r.ok) return r.status && toast(r.data.errore || 'Recupero non riuscito.', 'err');
    toast('✅ ' + r.data.messaggio, 'ok'); vistaAuth('login'); $('login-id').value = $('reset-username').value; $('login-pw').focus();
}

// v2.9.5: login Google via Firebase (se configurato): SDK caricata al volo
async function caricaFirebaseSeServe() {
    if (window._fbCaricato !== undefined) return window._fbCaricato;
    try {
        const cfg = await fetch('/api/firebase/config').then(r => r.json());
        window._fbAttivo = !!cfg.attivo; window._fbConfig = cfg;
        if (!cfg.attivo) { window._fbCaricato = false; return false; }
        await caricaScript('https://www.gstatic.com/firebasejs/10.12.2/firebase-app-compat.js');
        await caricaScript('https://www.gstatic.com/firebasejs/10.12.2/firebase-auth-compat.js');
        if (!window.firebase) throw new Error('SDK Firebase non caricata');
        firebase.initializeApp({ apiKey: cfg.apiKey, projectId: cfg.projectId, appId: cfg.appId });
        window._fbCaricato = true; return true;
    } catch { window._fbCaricato = false; return false; }
}
window.firebaseGoogleLogin = async function () {
    if (!(await caricaFirebaseSeServe())) throw new Error('Firebase non attivo');
    const provider = new firebase.auth.GoogleAuthProvider();
    const cred = await firebase.auth().signInWithPopup(provider);
    const idToken = await cred.user.getIdToken();
    const r = await api('/api/auth/firebase', { method: 'POST', body: { idToken } });
    if (r.ok) { impostaSessione(r.data.token, r.data.utente); return; }
    throw new Error(r.data && r.data.errore || 'Scambio Firebase fallito');
};

async function loginGoogle() {
    const btn = document.querySelector('button[onclick*="loginGoogle"]');
    // v2.9.5: se l'OAuth non è configurato, il bottone non sparisce: spiega cosa fare
    if (btn && btn.dataset.oauthPronto === '0') {
        return toast('⚙️ Login Google non ancora configurato su QUESTO server: inserisci GOOGLE_CLIENT_ID e GOOGLE_CLIENT_SECRET nel file .env (GUIDA.md, 2 minuti). Nel frattempo: accedi con email+password o ospite.', 'warn', 8000);
    }
    // Firebase (se configurato): login Google tramite Firebase Auth, poi la sessione si scambia col server
    if (window.firebaseGoogleLogin) { try { return await window.firebaseGoogleLogin(); } catch (e) { /* si torna all'OAuth classico sotto */ } }
    const r = await api('/api/auth/google');
    if (r.ok) location.href = r.data.url; else if (r.status) toast(r.data.errore || 'Login Google non disponibile.', 'err');
}
async function collegaGoogle() {
    const r = await api('/api/auth/google?modo=collega');
    if (r.ok) location.href = r.data.url; else if (r.status) toast(r.data.errore || 'Collegamento non disponibile.', 'err');
}
async function entraOspite() {
    const r = await api('/api/auth/ospite', { method: 'POST', body: {} });
    if (r.ok) {
        impostaSessione(r.data.token, r.data.utente);
    } else {
        // Fallback: modalità demo locale se il server non può creare l'utente ospite
        // (DB read-only, server down, ecc.). L'utente entra comunque nell'app.
        const utenteDemo = { id: 0, username: 'Ospite (demo)', email: null, ospite: true, google: false, google_email: null };
        impostaSessione('demo-locale-' + Date.now(), utenteDemo);
        sessionStorage.setItem('cc_demo', '1');
        toast('⚠️ Server non disponibile: modalità demo locale attivata. Gli impegni non vengono salvati sul server.', 'warn', 7000);
    }
}

function impostaSessione(tok, u) {
    token = tok; utente = u;
    // il token demo non viene persistito: al refresh l'utente torna alla schermata auth
    if (sessionStorage.getItem('cc_demo') !== '1') localStorage.setItem('cc_token', tok);
    mostraApp();
}
function sessioneScaduta() {
    token = null; utente = null; localStorage.removeItem('cc_token');
    chiudiTutti(); $('app').classList.add('hidden'); $('auth-screen').classList.remove('hidden');
    vistaAuth('accesso'); toast('Sessione scaduta: accedi di nuovo.', 'warn');
}
async function esci() {
    const demo = sessionStorage.getItem('cc_demo') === '1';
    sessionStorage.removeItem('cc_demo');
    if (!demo && token) await api('/api/auth/logout', { method: 'POST', body: {} });
    localStorage.removeItem('cc_token'); location.href = '/';
}

// ================================================================ APP
// v2.11.1: avatar con iniziale (o immagine Google se c'è) e pallino di stato
function impostaAvatar(el, iniziale, u) {
    if (!el) return;
    // rimuove eventuale immagine precedente e il testo, poi reinizializza
    el.querySelectorAll('img').forEach(i => i.remove());
    el.childNodes.forEach(n => { if (n.nodeType === 3) n.textContent = ''; });
    el.append(iniziale || '?');
    if (u && u.google_foto) { const img = new Image(); img.alt = ''; img.onload = () => { el.textContent = ''; el.append(img); }; img.src = u.google_foto; }
    const collegato = u && (u.google || u.posta_attiva);
    el.classList.toggle('google', !!collegato);
    const st = el.querySelector('.stato');
    if (st) { st.title = collegato ? 'Posta collegata: sync automatica attiva' : 'Posta: non collegata (profilo → Google / Posta)'; }
}
function mostraApp() {
    $('auth-screen').classList.add('hidden');
    $('app').classList.remove('hidden');
    const iniziale = (utente.username || '?')[0];
    impostaAvatar($('avatar'), iniziale, utente);
    impostaAvatar($('p-avatar'), iniziale, utente);
    $('dd-nome').textContent = utente.username;
    $('dd-email').textContent = utente.email || (utente.ospite ? 'Account ospite' : '');
    const etichettaRuolo = eDocente(utente) ? '👩\u200d🏫 Docente' : `🎓 Studente${utente.classe ? ' · ' + utente.classe : ''}`;
    $('dd-email').textContent = utente.email ? `${utente.email} — ${etichettaRuolo}` : etichettaRuolo;
    $('btn-gmail').classList.toggle('hidden', !!utente.ospite);
    $('menu-installa').classList.toggle('hidden', comeApp());
    aggiornaBannerIA();
    caricaClassiNote();
    caricaCalendarioLazy().then(() => caricaEventi(true));
    avviaTimer();
    avviaPostaStream();
    aggiornaBadgeCom();
}

// classi già usate negli impegni condivisi → suggerimenti nel form docente
async function caricaClassiNote() {
    if (sessionStorage.getItem('cc_demo') === '1') return; // demo locale: niente server
    const r = await api('/api/classi');
    if (!r.ok || !Array.isArray(r.data)) return;
    $('lista-classi').innerHTML = r.data.map(c => `<option value="${esc(c)}">`).join('');
}

// ---- lazy loading del calendario (carica FullCalendar solo quando serve)
let calendarioPromise = null;
function caricaCalendarioLazy() {
    if (calendarioPronto) return Promise.resolve();
    if (calendarioPromise) return calendarioPromise;
    calendarioPromise = (async () => {
        if (typeof FullCalendar === 'undefined') {
            // prima prova la copia locale (offline-friendly, più veloce), poi il CDN come fallback
            await caricaScript('/vendor/fullcalendar.min.js', 'https://cdn.jsdelivr.net/npm/fullcalendar@6.1.10/index.global.min.js');
            await caricaScript('/vendor/it.global.min.js', 'https://cdn.jsdelivr.net/npm/@fullcalendar/core@6.1.10/locales/it.global.min.js');
        }
        // rimuovi skeleton
        const sk = document.querySelector('#calendario .cal-skel');
        if (sk) sk.remove();
        iniziaCalendario();
        calendarioPronto = true;
    })().catch(e => {
        toast('Calendario non caricato: ' + e.message, 'err', 8000);
        calendarioPromise = null;
        throw e;
    });
    return calendarioPromise;
}

function caricaScript(locale, cdn) {
    return new Promise((res, rej) => {
        const s = document.createElement('script');
        s.src = locale;
        s.onload = res;
        s.onerror = () => {
            // fallback al CDN se la copia locale non c'è
            const s2 = document.createElement('script');
            s2.src = cdn;
            s2.onload = res;
            s2.onerror = () => rej(new Error('Caricamento calendario fallito'));
            document.head.appendChild(s2);
        };
        document.head.appendChild(s);
    });
}

function iniziaCalendario() {
    calendario = new FullCalendar.Calendar($('calendario'), {
        locale: 'it', firstDay: 1, height: 'auto',
        initialView: window.innerWidth < 640 ? 'listWeek' : 'dayGridMonth',
        headerToolbar: { left: 'prev,next today', center: 'title', right: 'dayGridMonth,timeGridWeek,listWeek' },
        buttonText: { today: 'Oggi', month: 'Mese', week: 'Settimana', list: 'Agenda' },
        editable: true, eventDurationEditable: false, dayMaxEvents: 3, nowIndicator: true,
        eventTimeFormat: { hour: '2-digit', minute: '2-digit', hour12: false },
        slotMinTime: '06:00:00', slotMaxTime: '23:00:00', allDaySlot: false,
        dateClick: info => apriNuovo(info.dateStr.slice(0, 10), info.dateStr.length > 10 ? info.dateStr.slice(11, 16) : null),
        eventClick: info => { info.jsEvent.preventDefault(); apriDettaglio(Number(info.event.id)); },
        eventDrop: spostaEvento,
        eventDidMount: i => {
            const p = i.event.extendedProps;
            i.el.title = i.event.title + (p.luogo ? `\n📍 ${p.luogo}` : '') + (p.classe ? `\nClasse ${p.classe}` : '') + (p.descrizione ? '\n' + p.descrizione : '');
            i.el.style.setProperty('--ec', COLORI[p.cat]);
            // impegni pubblicati dai docenti: bordo tratteggiato + lucchetto
            if (p.mio === false) {
                i.el.classList.add('ev-condiviso');
                i.el.title = '🔒 ' + i.el.title + (p.autore ? `\nDa ${p.autore}` : '');
            }
        }
    });
    calendario.render();
    // v2.9.5: se la finestra cambia molto dimensione (rotazione, resize),
    // la vista passa da Mese a Agenda come all'avvio
    window.addEventListener('resize', () => {
        if (!calendario || calendarioResizeTimer) return;
        calendarioResizeTimer = setTimeout(() => {
            calendarioResizeTimer = null;
            const vistaMobile = window.innerWidth < 640;
            const corrente = calendario.view.type;
            if (vistaMobile && corrente !== 'listWeek') calendario.changeView('listWeek');
            else if (!vistaMobile && corrente === 'listWeek') calendario.changeView('dayGridMonth');
        }, 400);
    });
}

async function spostaEvento(info) {
    // gli impegni pubblicati dai docenti non si spostano
    if (info.event.extendedProps.mio === false) {
        info.revert();
        return toast('🔒 Impegno pubblicato dal docente: non può essere modificato.', 'warn');
    }
    const s = info.event.start;
    const nuovaData = isoLocale(s), nuovaOra = `${pad(s.getHours())}:${pad(s.getMinutes())}`;
    if (sessionStorage.getItem('cc_demo') === '1') {
        const lista = JSON.parse(localStorage.getItem('cc_eventi_demo') || '[]');
        const i = lista.findIndex(x => String(x.id) === String(info.event.id));
        if (i >= 0) { lista[i].data = nuovaData; lista[i].ora = nuovaOra; localStorage.setItem('cc_eventi_demo', JSON.stringify(lista)); }
        toast('📆 Impegno spostato (demo)', 'ok', 2500); caricaEventi(); return;
    }
    const r = await api('/api/eventi/' + info.event.id, { method: 'PUT', body: { data: nuovaData, ora: nuovaOra } });
    if (!r.ok) { info.revert(); return r.status && toast(r.data.errore || 'Spostamento non riuscito.', 'err'); }
    toast('📆 Impegno spostato' + (r.data.google === false ? ' (non aggiornato su Google)' : ''), 'ok', 2500);
    caricaEventi();
}

// ---------------------------------------------------------------- (v2.9.1) meteo e festività rimossi
// Le card Meteo e Prossimi festivi sono state tolse su richiesta: avvio più
// rapido, nessuna chiamata a servizi esterni e colonna laterale solo sugli impegni.

async function caricaEventi(primo = false) {
    if (primo) $('lista-prossimi').innerHTML = '<div class="skeleton"></div><div class="skeleton"></div><div class="skeleton"></div>';
    // Modalità demo locale: eventi in localStorage, niente server
    if (sessionStorage.getItem('cc_demo') === '1') {
        eventi = JSON.parse(localStorage.getItem('cc_eventi_demo') || '[]');
        render(); return;
    }
    const r = await api('/api/eventi');
    if (!r.ok) { if (primo) $('lista-prossimi').innerHTML = ''; return; }
    eventi = r.data;
    render();
}

// ---------------------------------------------------------------- render
function filtrati() {
    const q = query.trim().toLowerCase();
    const passaCat = CAT_FILTRI[filtroCat] || CAT_FILTRI.tutti;
    return eventi.filter(e => passaCat(e.categoria) &&
        (!q || `${e.titolo} ${e.descrizione || ''} ${e.fonte || ''} ${e.tipo || ''} ${e.classe || ''}`.toLowerCase().includes(q)));
}

function render() {
    const lista = filtrati();
    if (calendario) {
        calendario.batchRendering(() => {
            calendario.removeAllEvents();
            lista.forEach(e => {
                const mio = e.mio !== false; // assente in demo: considerato proprio
                const icona = TIPO_ICONA[e.tipo] || '📌';
                calendario.addEvent({
                    id: String(e.id), title: `${icona} ${e.titolo}`, start: `${e.data}T${e.ora}:00`,
                    backgroundColor: COLORI[e.categoria], borderColor: COLORI[e.categoria], textColor: '#04101f',
                    editable: mio, // gli impegni dei docenti non si trascinano
                    extendedProps: { cat: e.categoria, tipo: e.tipo, descrizione: e.descrizione, luogo: e.luogo || null, mio, classe: e.classe || null, autore: e.autore || null }
                });
            });
        });
    }
    $('n-tutti').textContent = eventi.length;
    // i conteggi delle chip includono gli impegni "entrambi" (come i filtri)
    $('n-scol').textContent = eventi.filter(e => CAT_FILTRI.scolastico(e.categoria)).length;
    $('n-pers').textContent = eventi.filter(e => CAT_FILTRI.personale(e.categoria)).length;
    const nEnt = $('n-ent'); if (nEnt) nEnt.textContent = eventi.filter(e => e.categoria === 'entrambi').length;
    aggiornaStatistiche();
    disegnaProssimi(lista);
}

function animaNumero(el, a) {
    const da = Number(el.dataset.v || 0); el.dataset.v = a;
    if (da === a) { el.textContent = a; return; }
    el.classList.add('counting');
    const t0 = performance.now();
    (function f(t) {
        const p = Math.min(1, (t - t0) / 650);
        el.textContent = Math.round(da + (a - da) * (1 - Math.pow(1 - p, 3)));
        if (p < 1) requestAnimationFrame(f);
        else setTimeout(() => el.classList.remove('counting'), 500);
    })(t0);
}

const prossimoEvento = () => { const ora = Date.now(); return eventi.map(e => ({ e, t: dtEvento(e).getTime() })).filter(x => x.t >= ora).sort((a, b) => a.t - b.t)[0] || null; };

function aggiornaStatistiche() {
    const oggi = isoLocale(new Date());
    const tra7 = isoLocale(new Date(Date.now() + 7 * 864e5));
    const nOggi = eventi.filter(e => e.data === oggi).length;
    animaNumero($('st-oggi'), nOggi);
    animaNumero($('st-sett'), eventi.filter(e => e.data >= oggi && e.data <= tra7).length);
    animaNumero($('st-tot'), eventi.length);
    const p = prossimoEvento();
    $('hero-sub').innerHTML = nOggi
        ? `Oggi hai <b>${nOggi}</b> ${nOggi === 1 ? 'impegno' : 'impegni'}${p && p.e.data === oggi ? ` — il prossimo è <b>${esc(p.e.titolo)}</b> alle ${p.e.ora}` : ''}.`
        : (p ? `Nessun impegno oggi. Il prossimo: <b>${esc(p.e.titolo)}</b>.` : 'Agenda libera: goditi la giornata 🎉');
    aggiornaCountdown();
}

function formatDurata(ms) {
    const s = Math.max(0, Math.floor(ms / 1000)), g = Math.floor(s / 86400), h = Math.floor(s % 86400 / 3600), m = Math.floor(s % 3600 / 60);
    if (g) return `${g}g ${h}h`;
    if (h) return `${h}h ${pad(m)}m`;
    return `${m}m ${pad(s % 60)}s`;
}
function relativo(dt) {
    const ms = dt - Date.now(), min = Math.round(ms / 60000);
    if (ms < 0) return 'in corso';
    if (min < 60) return `tra ${Math.max(1, min)} min`;
    if (min < 1440) return `tra ${Math.round(min / 60)} h`;
    const g = Math.round(min / 1440);
    return g === 1 ? 'domani' : `tra ${g} giorni`;
}

function aggiornaCountdown() {
    const p = prossimoEvento(), box = document.querySelector('.stat-next');
    if (!p) { $('st-next-time').textContent = '—'; $('st-next-title').textContent = 'Nessun impegno in arrivo'; $('ring-fg').style.strokeDashoffset = 97.4; if (box) box.classList.remove('urgente'); return; }
    const ms = p.t - Date.now();
    $('st-next-time').textContent = formatDurata(ms);
    $('st-next-title').textContent = p.e.titolo;
    $('ring-fg').style.strokeDashoffset = 97.4 * (Math.min(ms, 48 * 36e5) / (48 * 36e5));
    box.classList.toggle('urgente', ms < 24 * 36e5);
}

function vaiAlProssimo() { const p = prossimoEvento(); if (p && calendario) { calendario.gotoDate(p.e.data); apriDettaglio(p.e.id); } }

function etichettaGiorno(iso) {
    const oggi = isoLocale(new Date()), dom = isoLocale(new Date(Date.now() + 864e5));
    if (iso === oggi) return 'Oggi'; if (iso === dom) return 'Domani';
    return new Date(iso + 'T12:00:00').toLocaleDateString('it-IT', { weekday: 'long', day: 'numeric', month: 'long' });
}

function disegnaProssimi(lista) {
    const ora = Date.now();
    const prossimi = lista.filter(e => dtEvento(e).getTime() >= ora - 36e5).slice(0, 30);
    $('up-count').textContent = prossimi.length ? `${prossimi.length} in arrivo` : '';
    if (!prossimi.length) {
        $('lista-prossimi').innerHTML = `<div class="vuoto"><span>${query ? '🔎' : '🌤️'}</span>${query ? 'Nessun risultato per la ricerca.' : 'Nessun impegno in arrivo.<br>Aggiungine uno o chiedi a Gemini!'}</div>`;
        return;
    }
    let html = '', giorno = '', i = 0;
    for (const e of prossimi) {
        if (e.data !== giorno) { giorno = e.data; html += `<div class="tl-day">${esc(etichettaGiorno(e.data))}</div>`; }
        const dt = dtEvento(e), caldo = dt - ora < 864e5, mio = e.mio !== false;
        const icona = TIPO_ICONA[e.tipo] || '📌';
        html += `<button class="tl-item${mio ? '' : ' ro'}" style="--c:${COLORI[e.categoria]};animation-delay:${Math.min(i++, 12) * 35}ms" onclick="apriDettaglio(${e.id}, true)" title="${e.classe ? esc('Classe ' + e.classe) : ''}${!mio && e.autore ? esc(' · da ' + e.autore) : ''}">
            <span class="tl-ora">${esc(e.ora)}</span><span class="tl-tit">${icona} ${esc(e.titolo)}</span>
            <span class="tl-rel ${caldo ? 'hot' : ''}">${mio ? relativo(dt) : '🔒 ' + relativo(dt)}</span></button>`;
    }
    $('lista-prossimi').innerHTML = html;
}

// ---------------------------------------------------------------- filtri e ricerca
document.addEventListener('click', e => {
    const chip = e.target.closest('.chip');
    if (chip) {
        filtroCat = chip.dataset.cat;
        document.querySelectorAll('.chip').forEach(c => c.classList.toggle('active', c === chip));
        render();
    }
    // segmenti (categoria evento, ruolo registrazione, visibilità evento)
    const seg = e.target.closest('.seg button');
    if (seg) {
        seg.parentElement.querySelectorAll('button').forEach(b => b.classList.toggle('active', b === seg));
        if (seg.parentElement.id === 'reg-ruolo') {
            const docente = seg.dataset.v === 'professore';
            // FIX v2.9.7: era invertito — il campo Classe va mostrato ai DOCENTI
            // (il docente pubblica impegni per la sua classe), nascosto agli studenti
            $('campo-classe').classList.toggle('hidden', !docente);
            $('reg-classe').required = docente;
            $('reg-ruolo-nota').textContent = docente
                ? 'Pubblica verifiche, interrogazioni, gite e riunioni per le tue classi'
                : 'I docenti pubblicano verifiche, interrogazioni e gite per le loro classi';
        }
        if (seg.parentElement.id === 'ev-cat') impostaCategoria(seg.dataset.v);
        if (seg.parentElement.id === 'ev-vis') $('campo-ev-classe').classList.toggle('hidden', seg.dataset.v !== 'classe');
    }
});
let timerCerca;
document.addEventListener('input', e => {
    if (e.target.id === 'cerca') { clearTimeout(timerCerca); timerCerca = setTimeout(() => { query = e.target.value; render(); }, 150); }
});

// ---------------------------------------------------------------- dettaglio / creazione / modifica
function apriDettaglio(id, vaiData = false) {
    const e = eventi.find(x => x.id === id); if (!e) return;
    eventoAperto = e;
    if (vaiData && calendario) calendario.gotoDate(e.data);
    const dt = dtEvento(e);
    const mio = e.mio !== false;
    $('d-badge').textContent = TIPO_ETICHETTA(e.tipo); $('d-badge').style.setProperty('--c', COLORI[e.categoria]);
    $('d-titolo').textContent = e.titolo;
    $('d-quando').textContent = `${dt.toLocaleDateString('it-IT', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })} · ${e.ora}`;
    $('d-rel').textContent = dt < Date.now() ? 'passato' : relativo(dt);
    $('d-info').textContent = [CAT_ETICHETTA[e.categoria] || 'Impegno', e.classe ? `classe ${e.classe}` : null, !mio && e.autore ? `da ${e.autore}` : null].filter(Boolean).join(' · ');
    // v2.8: luogo + link .ics / Google Calendar per l'evento aperto
    $('d-luogo').textContent = e.luogo ? `📍 ${e.luogo}` : '';
    $('d-luogo').style.display = e.luogo ? 'block' : 'none';
    $('d-google').href = urlGoogle(e);
    $('d-desc').textContent = e.descrizione || 'Nessuna nota.';
    $('d-fonte').textContent = `Fonte: ${e.fonte || 'Manuale'}${e.google_event_id ? ' · su Google Calendar' : ''}`;
    $('d-readonly').classList.toggle('hidden', mio);
    $('d-azioni').classList.toggle('hidden', !mio);
    apri('m-dettaglio');
}

function apriNuovo(dataISO, ora) {
    modificaId = null;
    $('ev-titolo-modal').textContent = 'Nuovo impegno';
    $('ev-titolo').value = ''; $('ev-desc').value = ''; $('ev-luogo').value = '';
    $('ev-data').value = dataISO || isoLocale(new Date());
    $('ev-ora').value = ora && ora !== '00:00' ? ora : '08:00';
    $('ev-notifica').value = '30';
    impostaCategoria('scolastico');
    // v2.9.5: per i docenti la condivisione con la classe è il caso principale:
    // «Tutta la classe» già selezionata e campo classe pronto (senza valore fisso)
    impostaVisibilita(!!eDocente(utente), utente.classe || '');
    $('ev-google-box').classList.toggle('hidden', !(utente && utente.google));
    apri('m-evento'); setTimeout(() => $('ev-titolo').focus(), 80);
}

// aggiorna i campi legati alla categoria: tipi disponibili e (per i docenti) visibilità con la classe
function impostaCategoria(c) {
    document.querySelectorAll('#ev-cat button').forEach(b => b.classList.toggle('active', b.dataset.v === c));
    $('ev-tipo').innerHTML = TIPI[c].map(([v, l]) => `<option value="${v}">${l}</option>`).join('');
    // la condivisione con la classe ha senso per gli impegni scolastici e misti dei docenti
    $('box-classe').classList.toggle('hidden', !(c !== 'personale' && eDocente(utente)));
}

function impostaVisibilita(conClasse, classe) {
    document.querySelectorAll('#ev-vis button').forEach(b => b.classList.toggle('active', b.dataset.v === (conClasse ? 'classe' : 'io')));
    $('campo-ev-classe').classList.toggle('hidden', !conClasse);
    $('ev-classe').value = classe || '';
}

function modificaEvento() {
    const e = eventoAperto; if (!e) return;
    chiudi('m-dettaglio'); modificaId = e.id;
    $('ev-titolo-modal').textContent = 'Modifica impegno';
    $('ev-titolo').value = e.titolo; $('ev-data').value = e.data; $('ev-ora').value = e.ora;
    $('ev-desc').value = e.descrizione || ''; $('ev-luogo').value = e.luogo || ''; $('ev-notifica').value = String(e.notifica_minuti || 30);
    // v2.9.8: «entrambi» non è più selezionabile: i vecchi eventi vengono
    // riaperti come «scolastico» (l'utente può cambiare categoria se vuole)
    impostaCategoria(e.categoria === 'entrambi' ? 'scolastico' : e.categoria);
    const catForm = e.categoria === 'entrambi' ? 'scolastico' : e.categoria;
    // se il tipo salvato non è tra le opzioni della categoria (dati vecchi), lo aggiunge
    if (e.tipo && !TIPI[catForm].some(([v]) => v === e.tipo))
        $('ev-tipo').insertAdjacentHTML('beforeend', `<option value="${esc(e.tipo)}">${TIPO_ETICHETTA(e.tipo)}</option>`);
    $('ev-tipo').value = e.tipo || 'altro';
    impostaVisibilita(!!e.classe, e.classe || '');
    $('ev-google-box').classList.add('hidden');
    apri('m-evento');
}

async function salvaEvento(ev) {
    ev.preventDefault();
    const b = $('btn-salva-ev');
    const categoria = document.querySelector('#ev-cat button.active').dataset.v;
    const corpo = {
        titolo: $('ev-titolo').value.trim(), data: $('ev-data').value, ora: $('ev-ora').value,
        descrizione: $('ev-desc').value.trim(), luogo: $('ev-luogo').value.trim(), notifica_minuti: Number($('ev-notifica').value),
        categoria, tipo: $('ev-tipo').value, fonte: 'Manuale'
    };
    if (!corpo.titolo) return toast('Inserisci un titolo per l\'impegno.', 'err');
    // FIX v2.9.7: prima il modale restava muto se data od ora mancavano
    if (!corpo.data) return toast('Inserisci la data dell\'impegno.', 'err');
    if (!corpo.ora) return toast('Inserisci l\'ora dell\'impegno.', 'err');
    // condivisione con la classe: impegni scolastici e misti dei docenti
    if (categoria !== 'personale' && eDocente(utente)) {
        const conClasse = document.querySelector('#ev-vis button.active').dataset.v === 'classe';
        if (conClasse) {
            corpo.classe = $('ev-classe').value.trim();
            if (!corpo.classe) return toast('Inserisci la classe con cui condividere (es. 4BINFO).', 'err');
        } else corpo.classe = '';
    }
    // Modalità demo locale: salva in localStorage
    if (sessionStorage.getItem('cc_demo') === '1') {
        const lista = JSON.parse(localStorage.getItem('cc_eventi_demo') || '[]');
        if (modificaId) {
            const i = lista.findIndex(x => String(x.id) === String(modificaId));
            if (i >= 0) lista[i] = { ...lista[i], ...corpo };
            else lista.push({ id: Date.now(), ...corpo });
        } else {
            lista.push({ id: Date.now(), ...corpo });
        }
        localStorage.setItem('cc_eventi_demo', JSON.stringify(lista));
        chiudi('m-evento');
        toast(modificaId ? '✅ Impegno aggiornato (demo)' : '✅ Impegno salvato (demo)', 'ok');
        if (calendario) calendario.gotoDate(corpo.data);
        caricaEventi();
        return;
    }
    caricamento(b, true, 'Salvataggio…');
    let r;
    if (modificaId) r = await api('/api/eventi/' + modificaId, { method: 'PUT', body: corpo });
    else r = await api('/api/eventi', { method: 'POST', body: { ...corpo, sincronizza_google: utente.google && $('ev-google').checked } });
    caricamento(b, false);
    if (!r.ok) return r.status && toast(r.data.errore || 'Salvataggio non riuscito.', 'err');
    chiudi('m-evento');
    const condiviso = r.data.classe ? ` con la ${r.data.classe}` : '';
    // FIX v2.9.7: mostra SEMPRE quando è l'impegno, così anche se il calendario
    // salta a un altro mese l'utente vede dov'è finito
    const quandoIt = new Date(corpo.data + 'T12:00').toLocaleDateString('it-IT', { weekday: 'long', day: 'numeric', month: 'long' });
    toast(modificaId ? '✅ Impegno aggiornato — ' + quandoIt : (r.data.google ? '✅ Salvato anche su Google Calendar — ' + quandoIt : `✅ Impegno salvato${condiviso} — ${quandoIt} ore ${corpo.ora}`), 'ok');
    if (r.data.googleErrore) toast('⚠️ Non sincronizzato con Google: ' + r.data.googleErrore, 'warn');
    if (calendario) calendario.gotoDate(corpo.data);
    await caricaEventi();
    // FIX v2.9.7: autocontrollo dopo il ricaricamento — se l'impegno non è tra quelli
    // in calendario, avvisa (prima restava tutto muto = «non si vede niente»)
    const presente = !modificaId && calendario ? calendario.getEvents().some(ev => String(ev.id) === String(r.data.id)) : true;
    if (!presente) toast('⚠️ L\'impegno è salvato ma il calendario non lo mostra: aggiorno la vista…', 'warn', 6000);
    else if (calendario) calendario.render();
}

async function eliminaEvento() {
    const e = eventoAperto; if (!e) return;
    if (!confirm(`Eliminare "${e.titolo}"?`)) return;
    // Modalità demo locale: elimina da localStorage
    if (sessionStorage.getItem('cc_demo') === '1') {
        const lista = JSON.parse(localStorage.getItem('cc_eventi_demo') || '[]').filter(x => String(x.id) !== String(e.id));
        localStorage.setItem('cc_eventi_demo', JSON.stringify(lista));
        chiudi('m-dettaglio'); toast('🗑 Impegno eliminato (demo)', 'ok', 2500); caricaEventi();
        return;
    }
    const r = await api('/api/eventi/' + e.id, { method: 'DELETE' });
    if (!r.ok) return r.status && toast(r.data.errore || 'Eliminazione non riuscita.', 'err');
    chiudi('m-dettaglio'); toast('🗑 Impegno eliminato', 'ok', 2500); caricaEventi();
}

// ---------------------------------------------------------------- IA: testo, PDF, Gmail
// v2.6: stato e configurazione della chiave Gemini dall'app
// v2.8: senza chiave si usa il motore locale integrato (estrazione.js)
let iaAttiva = false;
function aggiornaTestoCardIA() {
    const sub = $('ai-sub'); if (!sub) return;
    sub.textContent = iaAttiva
        ? 'Scrivi in italiano o trascina qui un PDF: lo trasformo in eventi.'
        : 'Scrivi o trascina un PDF: uso il motore locale integrato, senza chiave (per l\'IA completa: Configura IA).';
}
async function aggiornaBannerIA() {
    const banner = $('banner-ia'); if (!banner) return;
    const r = await api('/api/ia/stato');
    iaAttiva = !!(r.ok && r.data.configurata);
    const mostra = r.ok && !r.data.configurata && localStorage.getItem('cc_noia_banner') !== '1';
    banner.classList.toggle('hidden', !mostra);
    aggiornaTestoCardIA();
}
function chiudiBannerIA() { $('banner-ia').classList.add('hidden'); localStorage.setItem('cc_noia_banner', '1'); }
function apriConfigIA() {
    $('dropdown').classList.add('hidden'); $('ia-chiave').value = '';
    // v2.9.8: campo chiave di riserva — mostra se è già configurata
    $('ia-chiave-riserva').value = '';
    $('ia-riserva-stato').textContent = '';
    api('/api/ia/stato').then(r => { if (r.ok && r.data.riserva_configurata) $('ia-riserva-stato').textContent = '✅ Una chiave di riserva è già salvata: lascia il campo vuoto per tenerla, riempi per sostituirla.'; });
    $('m-ia').classList.remove('hidden'); setTimeout(() => $('ia-chiave').focus(), 100);
}

// v2.9.8: salva la chiave di RISERVA (secondo campo): usata in automatico
// quando la principale finisce la quota. Il campo vuoto NON cancella nulla.
async function salvaChiaveRiserva() {
    const chiave = $('ia-chiave-riserva').value.trim();
    if (!chiave) return toast('Incolla la chiave di riserva, oppure chiudi: quella salvata resta.', 'warn');
    const b = $('btn-ia-salva-riserva'); caricamento(b, true, 'Verifico con Google…');
    const r = await api('/api/ia/chiave', { method: 'POST', body: { chiave, modo: 'riserva' } });
    caricamento(b, false);
    if (!r.ok) return r.status && toast(r.data.errore || 'Verifica non riuscita.', 'err', 9000);
    $('ia-riserva-stato').textContent = '✅ ' + r.data.messaggio;
    toast('🔁 ' + r.data.messaggio, 'ok', 6000);
}
async function salvaChiaveIA() {
    const chiave = $('ia-chiave').value.trim();
    if (!chiave) return toast('Incolla prima la chiave ( inizia per AIza… ).', 'warn');
    const b = $('btn-ia-salva'); caricamento(b, true, 'Verifico con Google…');
    const r = await api('/api/ia/chiave', { method: 'POST', body: { chiave } });
    caricamento(b, false);
    if (!r.ok) return r.status && toast(r.data.errore || 'Verifica non riuscita.', 'err', 9000);
    chiudi('m-ia');
    $('banner-ia').classList.add('hidden');
    iaAttiva = true; aggiornaTestoCardIA();
    toast('🤖 ' + r.data.messaggio, 'ok', 6000);
    if (r.data.modello) console.log('Modello Gemini in uso:', r.data.modello);
}

async function analizzaTestoIA() {
    const testo = $('ai-testo').value.trim();
    if (!testo) return toast('Scrivi prima cosa devo cercare.', 'warn');
    // v2.8: senza chiave Gemini, motore locale integrato (funziona sempre, anche offline)
    if (!iaAttiva) {
        const evs = estraiEventiLocale(testo, 'Testo (motore locale)');
        if (!evs.length) return toast('Non ho trovato date precise nel testo. Prova a indicare giorno e ora (es. «venerdì 15 gennaio alle 10:30»).', 'warn');
        $('ai-testo').value = '';
        apriRevisione(evs, 'Eventi trovati (motore locale)');
        return toast('🧩 Chiave Gemini assente: ho usato il motore locale integrato.', 'info', 6000);
    }
    const b = $('btn-ai'); caricamento(b, true, 'Gemini sta leggendo…');
    const r = await api('/api/scansiona-testo-chat', { method: 'POST', body: { testo } });
    caricamento(b, false);
    // v2.9.5: se Gemini non risponde (quota, rete, regione), SI FA SEMPRE IL
    // FALLBACK sul motore locale: la funzione non si ferma mai su un errore IA
    if (!r.ok) {
        if (r.data.ia_da_configurare) { toast('Per usare l\'IA servono 30 secondi: incolla la chiave gratuita.', 'warn'); return apriConfigIA(); }
        const evs = estraiEventiLocale(testo, 'Testo (motore locale)');
        if (evs.length) {
            $('ai-testo').value = '';
            apriRevisione(evs, 'Eventi trovati (motore locale)');
            return toast('⚠️ Gemini non disponibile (' + (r.data.errore || 'errore') + '): ho usato il motore locale integrato.', 'info', 7000);
        }
        return r.status && toast(r.data.errore || 'Errore di analisi.', 'err', 8000);
    }
    if (!r.data.trovato) {
        // anche con «trovato: false» dal server si prova il motore locale
        const evs = estraiEventiLocale(testo, 'Testo (motore locale)');
        if (evs.length) { $('ai-testo').value = ''; apriRevisione(evs, 'Eventi trovati (motore locale)'); return toast('🧩 Gemini non ha trovato date: ho riprovato col motore locale.', 'info', 6000); }
        return toast('Non ho trovato date precise nel testo. Prova a indicare giorno e ora.', 'warn');
    }
    $('ai-testo').value = '';
    apriRevisione(r.data.eventi, 'Eventi trovati nel tuo testo');
}

function sceltoPDF(e) { const f = e.target.files[0]; if (f) inviaPDF(f); e.target.value = ''; }
async function inviaPDF(file) {
    if (!/\.pdf$/i.test(file.name) && file.type !== 'application/pdf') return toast('Trascina un file PDF.', 'warn');
    const b = $('btn-ai'); caricamento(b, true, 'Leggo il PDF…');
    const fd = new FormData(); fd.append('file_pdf', file);
    const r = await api('/api/scansiona-pdf', { method: 'POST', form: fd });
    caricamento(b, false);
    if (!r.ok) {
        if (r.data.ia_da_configurare) { toast('Per leggere i PDF servono 30 secondi: incolla la chiave gratuita.', 'warn'); return apriConfigIA(); }
        return r.status && toast(r.data.errore || 'Impossibile leggere il PDF.', 'err', 8000);
    }
    // v2.8: il server ha letto il testo del PDF ma la chiave manca → motore locale
    if (r.data.offline) {
        const evs = estraiEventiLocale(r.data.testo, r.data.fonte || `PDF: ${file.name}`);
        if (!evs.length) return toast('Nel PDF non ci sono date riconoscibili.', 'warn');
        apriRevisione(evs, `Eventi trovati in ${file.name} (motore locale)`);
        return toast('🧩 Chiave Gemini assente: ho usato il motore locale integrato.', 'info', 6000);
    }
    apriRevisione(r.data.eventi, `Eventi trovati in ${file.name}`);
}

async function scansionaGmail() {
    if (!utente.google) { toast('Prima collega il tuo account Google.', 'warn'); return apriProfilo(); }
    const b = $('btn-gmail'); caricamento(b, true, '⌛ Leggo le email…');
    // v2.11: auto=true → gli impegni trovati nelle email entrano DA SOLI nel
    // calendario (dedup automatico: le doppie si ignorano in silenzio)
    const r = await api('/api/gmail/scansiona', { method: 'POST', body: { giorni: 14, auto: 1 } });
    caricamento(b, false);
    if (!r.ok) {
        if (r.data.ia_da_configurare) { toast('Per leggere le email servono 30 secondi: incolla la chiave gratuita.', 'warn'); return apriConfigIA(); }
        if (r.data.collega) apriProfilo();
        return r.status && toast(r.data.errore || 'Errore scansione Gmail.', 'err', 8000);
    }
    if (r.data.trovato && r.data.auto && r.data.salvati > 0) {
        caricaEventi(); aggiornaComunicazioni();
        const nomi = (r.data.eventi || []).map(e => `${e.titolo} (${e.data})`).join(', ');
        toast(`✉️ ${r.data.salvati} impegno/i dalle email, già nel calendario: ${nomi}${r.data.motore === 'locale' ? ' · motore locale' : ''}`, 'ok', 9000);
        controllaPromemoria();
    } else if (r.data.trovato) {
        apriRevisione(r.data.eventi, `Dalle tue email (${r.data.analizzate} analizzate)${r.data.motore === 'locale' ? ' · motore locale: nome + data' : ''}`);
    } else toast(`📭 ${r.data.analizzate} email analizzate (ultimi 14 giorni): nessun nuovo impegno.`, 'info');
}


// v2.11: «Controlla ora» — un giro immediato Gmail+POP3 (auto-inserimento)
async function controllaPostaOra(b) {
    caricamento(b, true, '⌛ Controllo…');
    const r = await api('/api/posta/giro', { method: 'POST', body: { giorni: 14 } });
    caricamento(b, false);
    if (!r.ok) return r.status && toast(r.data.errore || 'Controllo non riuscito.', 'err');
    const n = r.data.n || 0;
    if (n > 0) {
        caricaEventi(); aggiornaComunicazioni(); controllaPromemoria();
        toast(`✉️ ${n} nuovo/i impegno/i dalla posta, già nel calendario.`, 'ok', 8000);
    } else toast('📭 Posta controllata: nessun nuovo impegno (ultimi 14 giorni).', 'info');
}

// drag & drop PDF sulla card IA
(function () {
    const card = $('ai-card'); if (!card) return; let n = 0;
    card.addEventListener('dragenter', e => { e.preventDefault(); n++; card.classList.add('drag-over'); });
    card.addEventListener('dragover', e => e.preventDefault());
    card.addEventListener('dragleave', () => { if (--n <= 0) { n = 0; card.classList.remove('drag-over'); } });
    card.addEventListener('drop', e => { e.preventDefault(); n = 0; card.classList.remove('drag-over'); const f = e.dataTransfer.files[0]; if (f) inviaPDF(f); });
    ['dragover', 'drop'].forEach(t => window.addEventListener(t, e => e.preventDefault()));
})();

// ---------------------------------------------------------------- v2.8: export / import ICS
// esporta l'evento aperto nel dettaglio come file .ics (Google/Outlook/Apple)
function esportaEventoICS() {
    if (!eventoAperto) return;
    scaricaFile(`cybercalendar-${eventoAperto.data}-${String(eventoAperto.titolo).toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 30)}.ics`,
        'text/calendar', calendarioICS([eventoAperto]));
    toast('📅 File .ics dell\'impegno scaricato: aprilo per aggiungerlo al tuo calendario.', 'ok');
}

// esporta TUTTI gli impegni visibili (rispetta i filtri attivi) in un unico .ics
function esportaCalendario() {
    $('dropdown').classList.add('hidden');
    if (!eventi.length) return toast('Nessun impegno da esportare.', 'warn');
    const lista = filtrati();
    scaricaFile('cybercalendar.ics', 'text/calendar', calendarioICS(lista));
    toast(`📅 Esportati ${lista.length} impegni nel file cybercalendar.ics`, 'ok');
}

// importa un file .ics → revisione con gli eventi trovati (l'utente conferma)
function sceltoICS(e) {
    const f = e.target.files[0]; e.target.value = '';
    if (!f) return;
    const reader = new FileReader();
    reader.onload = () => {
        try {
            const evs = parsaICS(reader.result);
            if (!evs.length) return toast('Nessun evento trovato nel file .ics', 'warn');
            apriRevisione(evs, `Eventi dal file ${f.name}`);
        } catch (err) { toast('Errore durante la lettura del file .ics', 'err'); }
    };
    reader.readAsText(f, 'utf-8');
}

// ---------------------------------------------------------------- revisione eventi proposti
function apriRevisione(lista, titolo) {
    proposte = lista;
    $('rev-titolo').textContent = titolo || 'Eventi trovati';
    $('rev-lista').innerHTML = lista.map((ev, i) => `
        <div class="rev-item" style="animation-delay:${Math.min(i, 10) * 40}ms">
            <input type="checkbox" id="rs-${i}" checked aria-label="Includi">
            <div class="rev-fields">
                <input class="input" id="rt-${i}" value="${esc(ev.titolo)}" maxlength="120">
                <div class="row"><input class="input" type="date" id="rd-${i}" value="${esc(ev.data)}"><input class="input" type="time" id="ro-${i}" value="${esc(ev.ora)}"></div>
                <input class="input" id="rl-${i}" value="${esc(ev.luogo || '')}" maxlength="80" placeholder="Luogo (es. aula magna)" aria-label="Luogo">
                <span class="rev-meta">${esc(ev.fonte)}${ev.descrizione ? ' — ' + esc(ev.descrizione) : ''}</span>
            </div></div>`).join('');
    $('rev-google-box').classList.toggle('hidden', !(utente && utente.google));
    apri('m-revisione');
}
function selezionaTutti(v) { proposte.forEach((_, i) => $('rs-' + i).checked = v); }

async function confermaRevisione() {
    const scelti = proposte.map((ev, i) => ({ ...ev, titolo: $('rt-' + i).value.trim(), data: $('rd-' + i).value, ora: $('ro-' + i).value || '08:00', luogo: ($('rl-' + i) ? $('rl-' + i).value.trim() : '') || ev.luogo || '', _s: $('rs-' + i).checked }))
        .filter(e => e._s && e.titolo && e.data).map(({ _s, ...e }) => e);
    if (!scelti.length) return toast('Nessun evento selezionato.', 'warn');
    const b = $('btn-rev-ok'); caricamento(b, true, 'Salvataggio…');
    // v2.9.4: modalità demo locale (senza server): salva gli eventi confermati in localStorage,
    // così la card ⏳ «Prossimo impegno in arrivo» e le statistiche si aggiornano davvero.
    if (sessionStorage.getItem('cc_demo') === '1') {
        const lista = JSON.parse(localStorage.getItem('cc_eventi_demo') || '[]');
        let duplicatiDemo = 0;
        for (const ev of scelti) {
            const doppione = lista.find(x => x.titolo === ev.titolo && x.data === ev.data && x.ora === ev.ora);
            if (doppione) { duplicatiDemo++; continue; }
            lista.push({ id: Date.now() + Math.floor(Math.random() * 1000), ...ev });
        }
        localStorage.setItem('cc_eventi_demo', JSON.stringify(lista));
        caricamento(b, false);
        let msg = `✅ ${scelti.length - duplicatiDemo} impegno/i salvato/i`;
        if (duplicatiDemo) msg += `, ${duplicatiDemo} già presente/i`;
        toast(msg, 'ok');
        chiudi('m-revisione');
        if (calendario) calendario.gotoDate(scelti[0].data);
        caricaEventi();
        return;
    }
    const r = await api('/api/eventi/batch', { method: 'POST', body: { eventi: scelti, sincronizza_google: utente.google && $('rev-google').checked } });
    caricamento(b, false);
    if (!r.ok) return r.status && toast(r.data.errore || 'Errore nel salvataggio.', 'err');
    let msg = `✅ ${r.data.salvati} impegno/i salvato/i`;
    if (r.data.duplicati) msg += `, ${r.data.duplicati} già presente/i`;
    if (r.data.suGoogle) msg += `, ${r.data.suGoogle} su Google Calendar`;
    toast(msg, 'ok');
    if (r.data.erroriGoogle) toast(`⚠️ ${r.data.erroriGoogle} non sincronizzati con Google`, 'warn');
    chiudi('m-revisione');
    const primo = scelti.map(e => e.data).sort()[0]; if (primo && calendario) calendario.gotoDate(primo);
    caricaEventi();
}

// ---------------------------------------------------------------- profilo / menu / notifiche
function toggleMenu(e) { e.stopPropagation(); $('dropdown').classList.toggle('hidden'); }
// ---------------------------------------------------------------- v2.9.5 POSTA IN TEMPO REALE
// L'email scolastica o personale (POP3) + Gmail: il server controlla ogni
// minuto e le email con una data diventano impegni. Qui: UI del profilo,
// collegamento account e stream SSE che aggiorna calendario e clessidra.
function mostraPosta() { const f = $('p-posta-form'); f.style.display = f.style.display === 'none' ? 'flex' : 'none'; if (f.style.display !== 'none') $('p-posta-email').focus(); }

async function collegaPosta(btn) {
    const email = $('p-posta-email').value.trim(), password = $('p-posta-pass').value;
    const host = $('p-posta-host').value.trim();
    if (!email || !password) return toast('Inserisci email e password della casella.', 'err');
    caricamento(btn, true, 'Provo la casella…');
    const r = await api('/api/posta/collega', { method: 'POST', body: { email, password, host } });
    caricamento(btn, false);
    if (!r.ok) return r.status && toast(r.data.errore || 'Collegamento non riuscito.', 'err');
    toast(`✅ Casella ${email} collegata: ${r.data.messaggi} email presenti. Da ora la controllo ogni minuto.`, 'ok', 6000);
    $('p-posta-pass').value = '';
    $('p-posta-form').style.display = 'none';
    aggiornaStatoPosta();
}

async function scollegaPosta() {
    if (!confirm('Scollegare la posta in tempo reale?')) return;
    const r = await api('/api/posta/scollega', { method: 'DELETE' });
    if (r.ok) { toast('Posta scollegata.', 'ok'); aggiornaStatoPosta(); }
}

async function aggiornaStatoPosta() {
    if (sessionStorage.getItem('cc_demo') === '1') { $('p-posta').textContent = 'Non disponibile in demo locale'; return; }
    const r = await api('/api/posta/stato');
    if (!r.ok) return;
    const a = r.data.account;
    $('p-posta').textContent = a
        ? `Attiva: ${a.email}${r.data.gmail ? ' + Gmail' : ''} · auto ogni ${Math.round(r.data.intervallo_ms / 1000)}s`
        : (r.data.gmail ? 'Gmail collegato: auto, ultimi 14 giorni' : 'Non configurata');
    $('p-posta-btn').textContent = a ? 'Scollega' : 'Configura';
    $('p-posta-btn').onclick = a ? scollegaPosta : mostraPosta;
    // v2.11: «Controlla ora» visibile solo quando c'è almeno una fonte collegata
    const gi = $('p-giro-btn');
    if (gi) {
        gi.classList.toggle('hidden', !(a || r.data.gmail));
        gi.textContent = (a || r.data.gmail) ? '🔄 Controlla ora' : 'Configura';
    }
    if (a) $('p-posta-stato').textContent = r.data.ultimo_giro ? `Ultimo controllo: ${new Date(r.data.ultimo_giro).toLocaleTimeString('it-IT')}` : 'In attesa del primo controllo…';
}

// SSE: appena il server inserisce eventi dalla posta, aggiorna tutto
let ssePosta = null;
function avviaPostaStream() {
    if (ssePosta || sessionStorage.getItem('cc_demo') === '1') return;
    // EventSource non manda header: il token di sessione va nella query string
    try { ssePosta = new EventSource('/api/posta/stream?token=' + encodeURIComponent(localStorage.getItem('cc_token') || '')); } catch { return; }
    ssePosta.onmessage = m => {
        try {
            const d = JSON.parse(m.data);
            if (d.tipo === 'posta' && Array.isArray(d.inseriti) && d.inseriti.length) {
                caricaEventi();
                aggiornaComunicazioni();
                const nomi = d.inseriti.map(e => `${e.titolo} (${e.data})`).join(', ');
                toast(`✉️ ${d.inseriti.length} nuovo/i impegno/i dalla posta: ${nomi}`, 'ok', 9000);
                controllaPromemoria();
            }
        } catch {}
    };
}

// ------------------------------------------------ v2.9.6 COMUNICAZIONI (da «Calendario Docenti Belluzzi»)
// inbox della posta real-time: elenco, lettura, presa visione, «Analizza» → revisione
async function apriComunicazioni() {
    apri('m-comunicazioni');
    await aggiornaComunicazioni();
}

async function aggiornaComunicazioni() {
    if (sessionStorage.getItem('cc_demo') === '1') { $('com-lista').innerHTML = '<p class="nota" style="text-align:center">Posta in tempo reale non disponibile nella demo locale: collega un account quando il server è attivo.</p>'; return; }
    $('com-lista').innerHTML = '<p class="nota" style="text-align:center">Carico…</p>';
    const r = await api('/api/comunicazioni');
    if (!r.ok) { $('com-lista').innerHTML = '<p class="nota" style="text-align:center">Nessuna comunicazione: collega la tua email dal profilo (sezione «Posta in tempo reale»).</p>'; aggiornaBadgeCom(); return; }
    const lista = r.data;
    if (!lista.length) { $('com-lista').innerHTML = '<p class="nota" style="text-align:center">Nessuna comunicazione ancora: le nuove email arriveranno qui (il server controlla ogni minuto).</p>'; aggiornaBadgeCom(); return; }
    $('com-lista').innerHTML = lista.map(c => `
        <div class="link-box" style="flex-direction:column; align-items:stretch; gap:.3rem; ${c.letta ? '' : 'border-left:3px solid var(--acc,#38bdf8)'}">
            <div style="display:flex; justify-content:space-between; gap:.5rem; align-items:baseline">
                <b style="min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap">${c.oggetto ? String(c.oggetto).replace(/[<>&]/g, '') : '(senza oggetto)'}</b>
                <small class="nota" style="margin:0; flex:none">${(c.ricevuta || '').slice(5, 16).replace('T', ' ')}</small>
            </div>
            <small class="nota" style="margin:0">✉️ ${String(c.da || '').replace(/[<>&]/g, '').slice(0, 70)}${c.vista ? ' · ✅ presa visione' : ''}</small>
            <div class="row" style="gap:.4rem; flex-wrap:wrap">
                <button class="btn btn-ghost btn-sm" onclick="leggiComunicazione(${c.id})">Leggi</button>
                <button class="btn btn-primary btn-sm" onclick="analizzaComunicazione(${c.id})">🔍 Analizza</button>
                <button class="btn btn-ghost btn-sm" onclick="vistaComunicazione(${c.id})">${c.vista ? 'Annulla visione' : '✅ Presa visione'}</button>
            </div>
        </div>`).join('');
    aggiornaBadgeCom();
}

function aggiornaBadgeCom() {
    // conteggio non lette per il pallino sul bottone della topbar
    api('/api/comunicazioni').then(r => {
        const b = $('com-badge');
        if (!b) return;
        const n = r.ok && Array.isArray(r.data) ? r.data.filter(c => !c.letta).length : 0;
        b.textContent = n > 99 ? '99+' : String(n);
        b.classList.toggle('hidden', n === 0);
    }).catch(() => {});
}

async function leggiComunicazione(id) {
    const r = await api(`/api/comunicazioni/${id}/leggi`, { method: 'POST' });
    if (!r.ok) return toast(r.data.errore || 'Errore di lettura.', 'err');
    const c = r.data;
    const riga = $(`[data-chiudi="m-comunicazioni"]`) ? null : null;
    // mostra il testo in un toast lungo? meglio: dettaglio nel box stesso
    const box = document.createElement('div');
    box.className = 'link-box';
    box.style.cssText = 'flex-direction:column; align-items:stretch; margin-top:.4rem; max-height:40vh; overflow:auto';
    box.innerHTML = `<b>${String(c.oggetto || '').replace(/[<>&]/g, '')}</b>
        <small class="nota" style="margin:0">Da ${String(c.da || '').replace(/[<>&]/g, '')}</small>
        <pre style="white-space:pre-wrap; font:inherit; margin:.4rem 0 0; color:var(--tx,#dbe4f5)">${String(c.testo || '').replace(/[<>&]/g, '')}</pre>`;
    const el = $('com-lista');
    const esistente = el.querySelector('#com-dettaglio');
    if (esistente) esistente.remove();
    box.id = 'com-dettaglio';
    el.prepend(box);
    aggiornaComunicazioni().then(() => { const d = el.querySelector('#com-dettaglio'); if (!d) el.prepend(box); });
}

async function vistaComunicazione(id) {
    const r = await api(`/api/comunicazioni/${id}/vista`, { method: 'POST' });
    if (!r.ok) return toast(r.data.errore || 'Errore.', 'err');
    aggiornaComunicazioni();
}

async function analizzaComunicazione(id) {
    toast('🔍 Analizzo la comunicazione…', 'info', 2000);
    const r = await api(`/api/comunicazioni/${id}/analizza`, { method: 'POST' });
    if (!r.ok) return toast(r.data.errore || 'Analisi non riuscita.', 'err');
    if (!r.data.trovato) return toast('Nessuna data riconosciuta in questa comunicazione.', 'warn');
    chiudi('m-comunicazioni');
    apriRevisione(r.data.eventi, 'Impegni trovati nella comunicazione');
}

function apriProfilo() {
    $('dropdown').classList.add('hidden');
    $('p-nome').textContent = utente.username; $('p-email').textContent = utente.email || 'Account ospite';
    $('p-ruolo').textContent = eDocente(utente) ? '👩\u200d🏫 Docente' : `🎓 Studente${utente.classe ? ' · classe ' + utente.classe : ''}`;
    // la classe si può cambiare solo per gli studenti (serve a chi si è registrato con Google)
    $('p-classe-box').classList.toggle('hidden', eDocente(utente));
    $('p-classe-txt').textContent = utente.classe ? `Vedi gli impegni pubblicati per la ${utente.classe}` : 'Non impostata: senza classe non vedi gli impegni dei docenti';
    $('p-classe-input').value = utente.classe || '';
    $('p-google').textContent = utente.google ? `Collegato${utente.google_email ? ' come ' + utente.google_email : ''}` : 'Non collegato';
    $('p-google-btn').textContent = utente.google ? 'Ricollega' : 'Collega';
    $('p-notif').textContent = !('Notification' in window) ? 'Non supportate' : ({ granted: 'Attive', denied: 'Bloccate dal browser', default: 'Non attive' })[Notification.permission];
    apri('m-profilo');
    aggiornaStatoPosta();
}

async function salvaClasse(btn) {
    const classe = $('p-classe-input').value.trim();
    if (!classe) return toast('Inserisci una classe (es. 4BINFO).', 'err');
    caricamento(btn, true, 'Salvo…');
    const r = await api('/api/profilo', { method: 'PUT', body: { classe } });
    caricamento(btn, false);
    if (!r.ok) return r.status && toast(r.data.errore || 'Classe non salvata.', 'err');
    utente.classe = r.data.classe;
    toast(`✅ Classe impostata: ${r.data.classe}. Ora vedi anche i suoi impegni pubblicati.`, 'ok');
    apriProfilo();
    caricaEventi();
}
function mostraScorciatoie() { $('dropdown').classList.add('hidden'); apri('m-scorciatoie'); }
async function attivaNotifiche() {
    if (!('Notification' in window)) return toast('Il browser non supporta le notifiche.', 'warn');
    const p = await Notification.requestPermission();
    $('p-notif').textContent = ({ granted: 'Attive', denied: 'Bloccate dal browser', default: 'Non attive' })[p];
    if (p === 'granted') toast('🔔 Notifiche attivate', 'ok');
}

// ---------------------------------------------------------------- timer (orologio, countdown, promemoria)
function avviaTimer() {
    if (timersAvviati) return; timersAvviati = true;
    const tick = () => {
        const n = new Date();
        $('orologio').textContent = `${pad(n.getHours())}:${pad(n.getMinutes())}`;
        const h = n.getHours();
        $('hero-saluto').textContent = `${h < 6 ? 'Buonanotte' : h < 13 ? 'Buongiorno' : h < 18 ? 'Buon pomeriggio' : 'Buonasera'}, ${utente ? utente.username : ''} 👋`;
        $('hero-data').textContent = n.toLocaleDateString('it-IT', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
        if (eventi.length || utente) aggiornaCountdown();
    };
    tick(); setInterval(tick, 1000);
    setInterval(controllaPromemoria, 30000); setTimeout(controllaPromemoria, 3000);
    setInterval(() => { if (token) caricaEventi(); }, 5 * 60000);
}

function controllaPromemoria() {
    if (!token) return;
    const avvisati = new Set(JSON.parse(localStorage.getItem('cc_avvisati') || '[]'));
    const ora = Date.now(); let cambiato = false;
    for (const e of eventi) {
        const t = dtEvento(e).getTime(), chiave = `${e.id}@${e.data}${e.ora}`;
        if (t > ora && t - ora <= (e.notifica_minuti || 30) * 60000 && !avvisati.has(chiave)) {
            avvisati.add(chiave); cambiato = true;
            const testo = `⏰ ${relativo(t)}: ${e.titolo} (${e.ora})`;
            toast(testo, 'warn', 12000);
            if ('Notification' in window && Notification.permission === 'granted') new Notification('CyberCalendar', { body: testo, icon: 'logo.png' });
        }
    }
    if (cambiato) localStorage.setItem('cc_avvisati', JSON.stringify([...avvisati].slice(-200)));
}

// ---------------------------------------------------------------- installazione come app
let promptInstall = null;
const comeApp = () => matchMedia('(display-mode: standalone)').matches || matchMedia('(display-mode: window-controls-overlay)').matches || navigator.standalone === true;
window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); promptInstall = e; });
window.addEventListener('appinstalled', () => { promptInstall = null; toast('✅ CyberCalendar installata: la trovi tra le tue app.', 'ok', 7000); });
async function installaApp() {
    $('dropdown').classList.add('hidden');
    if (promptInstall) { promptInstall.prompt(); await promptInstall.userChoice.catch(() => {}); promptInstall = null; }
    else location.href = '/installa_app.html';
}

// ---------------------------------------------------------------- tastiera
document.addEventListener('keydown', e => {
    if (e.key === 'Escape') return chiudiTutti();
    const scrive = /INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName);
    if (scrive || e.ctrlKey || e.metaKey || e.altKey || !token || modaleAperta()) return;
    const k = e.key.toLowerCase();
    if (k === 'n') { e.preventDefault(); apriNuovo(); }
    else if (k === '/') { e.preventDefault(); $('cerca').focus(); }
    else if (k === 't' && calendario) calendario.today();
    else if (k === 'g' && !utente.ospite) scansionaGmail();
    else if (e.key === 'ArrowLeft' && calendario) calendario.prev();
    else if (e.key === 'ArrowRight' && calendario) calendario.next();
});

// ---------------------------------------------------------------- online/offline indicator
window.addEventListener('online', () => {
    toast('🌐 Connessione ripristinata.', 'ok', 3000);
    aggiornaNetChip(true);
    // al ritorno online, controlla aggiornamenti del service worker
    if ('serviceWorker' in navigator) {
        navigator.serviceWorker.getRegistration().then((r) => r && r.update().catch(() => {}));
    }
});
window.addEventListener('offline', () => { toast('📴 Sei offline: alcune funzioni non disponibili.', 'warn', 5000); aggiornaNetChip(false); });

function aggiornaNetChip(online) {
    const chip = document.getElementById('netChip');
    if (!chip) return;
    if (online) {
        chip.classList.remove('off');
        chip.querySelector('.nl').textContent = 'Online';
        chip.title = 'Connesso — sincronizzazione attiva';
    } else {
        chip.classList.add('off');
        chip.querySelector('.nl').textContent = 'Offline';
        chip.title = 'Modalità offline — i dati restano sul dispositivo';
    }
}
// inizializza all'avvio
aggiornaNetChip(navigator.onLine);

// ================================================================ AVVIO
(async function avvio() {
    // v2.9.7: tema CHIARO di default (il neon scuro resta disponibile dal pulsante ☀️/🌙)
    applicaTema(localStorage.getItem('cc_tema') || 'chiaro');

    // === verifica quali funzionalità sono disponibili (Google) ===
    try {
        const infoRes = await fetch('/api/info-pubblica');
        if (infoRes.ok) {
            const info = await infoRes.json();
            const btnGoogle = document.querySelector('button[onclick*="loginGoogle"]');
            if (btnGoogle && !info.google_login) {
                // v2.9.5: il bottone resta VISIBILE (richiesta esplicita): se l'OAuth
                // Google non è configurato sul server, al click si spiega come attivarlo
                btnGoogle.dataset.oauthPronto = '0';
            } else if (btnGoogle) btnGoogle.dataset.oauthPronto = '1';
            // v3.0.0: SMTP eliminato — nessun banner email: i codici si mostrano sempre in pagina
        }
    } catch (e) { /* offline/file: ignora */ }

    // "Scarica l'app" nascosto se si è già dentro l'app installata
    const btnScarica = $('btn-scarica-app');
    if (btnScarica && comeApp()) btnScarica.classList.add('hidden');

    if ('serviceWorker' in navigator && location.protocol !== 'file:') {
        navigator.serviceWorker.register('/sw.js').then((reg) => {
            // controlla aggiornamenti ogni 60 min
            setInterval(() => reg.update().catch(() => {}), 3600000);
            reg.addEventListener('updatefound', () => {
                const nw = reg.installing;
                if (!nw) return;
                nw.addEventListener('statechange', () => {
                    if (nw.state === 'installed' && navigator.serviceWorker.controller) {
                        toast('🔄 Nuova versione disponibile — ricarica per aggiornare', 'info', 6000);
                    }
                });
            });
        }).catch(() => {});
        // notifica dal SW quando una nuova versione prende il controllo
        // v2.9.1: ricarica una volta sola — evita app "metà vecchia metà nuova"
        // (era la causa del calendario bloccato dopo un aggiornamento)
        let swRicaricato = false;
        navigator.serviceWorker.addEventListener('message', (e) => {
            if (e.data && e.data.type === 'SW_UPDATED') {
                const inApp = !!document.getElementById('app') && !document.getElementById('app').classList.contains('hidden');
                if (!swRicaricato && inApp && !sessionStorage.getItem('sw_ricarica_fatta')) {
                    swRicaricato = true;
                    sessionStorage.setItem('sw_ricarica_fatta', '1');
                    location.reload(); // una volta sola, poi resta in memoria
                }
            }
        });
    }

    const h = new URLSearchParams(location.hash.slice(1));
    if (h.get('sessione')) { token = h.get('sessione'); localStorage.setItem('cc_token', token); }
    const q = new URLSearchParams(location.search);
    const msgErr = q.get('auth') === 'error' ? (q.get('msg') || 'errore sconosciuto') : null;
    const collegato = q.get('google') === 'collegato';
    const apriNuovoSubito = q.get('nuovo') === '1';
    if (location.hash || location.search) history.replaceState(null, '', location.pathname);

    if (token) {
        const r = await api('/api/me');
        if (r.ok) { utente = r.data; mostraApp(); if (apriNuovoSubito) apriNuovo(); if (collegato) toast('✅ Account Google collegato: ora puoi scansionare Gmail.', 'ok'); if (h.get('sessione')) toast(`👋 Bentornato, ${utente.username}`, 'ok'); }
        else if (r.status !== 401) { token = null; }
    }
    if (!utente) { token = null; localStorage.removeItem('cc_token'); $('auth-screen').classList.remove('hidden'); vistaAuth('accesso'); }
    if (msgErr) {
        toast('❌ Login Google: ' + msgErr, 'err', 16000);
        // v2.9.7: errori OAuth comuni → suggerimento immediato senza aprrire la console
        if (/redirect_uri_mismatch|URI di reindirizzamento/i.test(msgErr))
            toast('💡 Nel pannello Google Cloud Console (Credenziali → ID client) aggiungi l\'URI indicato sopra tra i «redirect URI autorizzati», poi riprova.', 'info', 16000);
    }
})();
