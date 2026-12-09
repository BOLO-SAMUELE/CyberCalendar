/* CyberCalendar v2.9.8 – service worker
 * Strategie:
 * - Asset statici immutabili (CSS, JS, immagini, font): cache-first con fallback offline.
 * - Documenti HTML: network-first, fallback cache se offline (app aggiornata quando online).
 * - API /api/*: mai cachate (sempre fresche dal server).
 * - Richieste cross-origin (CDN FullCalendar): stale-while-revalidate.
 * - Notifica aggiornamenti al client + sync automatico al ritorno online.
 */
const CACHE_VERSIONE = 'cybercalendar-v2-9-8';
const CACHE_STATICO = CACHE_VERSIONE + '-static';
const CACHE_RUNTIME = CACHE_VERSIONE + '-runtime';

const PRECACHE_URLS = [
    '/',
    '/index.html',
    '/installa_app.html',
    '/offline.html',
    '/app.css',
    '/app.js',
    '/estrazione.js',
    '/effects.js',
    '/manifest.json',
    '/robots.txt',
    '/sitemap.xml',
    '/logo.png',
    '/logo-512.png',
    '/logo-maskable-192.png',
    '/logo-maskable-512.png',
    '/logo.ico',
    '/og-image.png',
    '/vendor/fullcalendar.min.js',
    '/vendor/fonts.css',
    '/vendor/fonts/orbitron-var.woff2',
    '/vendor/fonts/plus-jakarta-sans-var.woff2',
    '/vendor/it.global.min.js',
    '/apple-touch-icon.png',
    '/shot-mobile-calendario.png',
    '/shot-desktop-calendario.png'
];

self.addEventListener('install', (e) => {
    self.skipWaiting();
    e.waitUntil(
        caches.open(CACHE_STATICO).then((c) =>
            Promise.all(PRECACHE_URLS.map((u) => c.add(u).catch(() => {})))
        )
    );
});

self.addEventListener('activate', (e) => {
    e.waitUntil(
        caches.keys().then((keys) =>
            Promise.all(keys.filter((k) => !k.startsWith(CACHE_VERSIONE)).map((k) => caches.delete(k)))
        ).then(() => self.clients.claim()).then(() =>
            // notifica i client dell'aggiornamento
            self.clients.matchAll({ includeUncontrolled: true }).then((cs) =>
                cs.forEach((cl) => cl.postMessage({ type: 'SW_UPDATED' }))
            )
        )
    );
});

// v2.9.8: file che compongono l'app e CAMBIANO a ogni versione: sempre network-first
function isFileApp(url) {
    return url.origin === self.location.origin && (
        url.pathname === '/' || url.pathname === '/index.html' ||
        url.pathname === '/app.js' || url.pathname === '/app.css' ||
        url.pathname === '/estrazione.js' || url.pathname === '/effects.js' ||
        url.pathname === '/manifest.json'
    );
}

// helper: network-first con fallback alla cache (per i file dell'app)
function networkPrimo(req) {
    return fetch(req).then((res) => {
        const copia = res.clone();
        caches.open(CACHE_RUNTIME).then((c) => c.put(req, copia));
        return res;
    }).catch(() => caches.match(req));
}

// helper: è una risorsa statica locale?
function isStatico(url) {
    return url.origin === self.location.origin &&
        /\.(css|js|png|jpe?g|webp|svg|ico|woff2?|ttf|eot|gif)$/.test(url.pathname);
}

self.addEventListener('fetch', (e) => {
    const req = e.request;
    if (req.method !== 'GET') return;
    let url;
    try { url = new URL(req.url); } catch { return; }

    // API: bypassa sempre la cache
    if (url.origin === self.location.origin && url.pathname.startsWith('/api/')) return;

    // v2.9.8: file dell'app → network-first (la freschezza vince, cache solo se offline)
    if (isFileApp(url)) { e.respondWith(networkPrimo(req)); return; }

    // Asset statici locali NON di versione (vendor/, icone, font): cache-first
    if (isStatico(url)) {
        e.respondWith(
            caches.match(req).then((cached) => cached || fetch(req).then((res) => {
                const copia = res.clone();
                caches.open(CACHE_STATICO).then((c) => c.put(req, copia));
                return res;
            }).catch(() => cached))
        );
        return;
    }

    // Cross-origin (CDN): stale-while-revalidate
    if (url.origin !== self.location.origin) {
        e.respondWith(
            caches.open(CACHE_RUNTIME).then((c) => c.match(req).then((cached) => {
                const fetchPromise = fetch(req).then((res) => {
                    if (res && res.ok) { const copia = res.clone(); c.put(req, copia); }
                    return res;
                }).catch(() => cached);
                return cached || fetchPromise;
            }))
        );
        return;
    }

    // Documenti HTML locali: network-first, fallback cache offline
    const reqHTML = req.mode === 'navigate' || (req.headers.get('accept') || '').includes('text/html');
    if (reqHTML) {
        e.respondWith(
            fetch(req).then((res) => {
                const copia = res.clone();
                caches.open(CACHE_RUNTIME).then((c) => c.put(req, copia));
                return res;
            }).catch(() => caches.match(req).then((cached) => cached || caches.match('/offline.html')))
        );
        return;
    }
});

// messaggi dal client
self.addEventListener('message', (e) => {
    if (e.data === 'SKIP_WAITING') self.skipWaiting();
});

// notifiche push (placeholder per future estensioni)
self.addEventListener('push', (e) => {
    if (!e.data) return;
    let dati;
    try { dati = e.data.json(); } catch { dati = { body: e.data.text() }; }
    e.waitUntil(self.registration.showNotification(dati.title || 'CyberCalendar', {
        body: dati.body || '',
        icon: 'logo.png',
        badge: 'logo.png',
        data: dati.url ? { url: dati.url } : {}
    }));
});

self.addEventListener('notificationclick', (e) => {
    e.notification.close();
    const url = (e.notification.data && e.notification.data.url) || '/';
    e.waitUntil(self.clients.matchAll({ type: 'window' }).then((cs) => {
        for (const c of cs) { if (c.url.includes(url) && 'focus' in c) return c.focus(); }
        if (self.clients.openWindow) return self.clients.openWindow(url);
    }));
});
