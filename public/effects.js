/* CyberCalendar v2.8.1 – effetti interattivi + cyber HUD
 * Sfondo pulito: niente lava lamp, orbs né particelle fluttuanti.
 * Tutti gli effetti rispettano: prefers-reduced-motion, hover:none (touch),
 * e throttling con requestAnimationFrame.
 * Nessun effetto blocca lo scroll o il primo paint. */
(function () {
    'use strict';
    const REDUCED = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const COARSE = matchMedia('(pointer: coarse)').matches; // touch: nessun hover preciso
    const SMALL = matchMedia('(max-width: 480px)').matches;
    if (REDUCED) return; // zero animazioni extra

    const $ = (s, ctx) => (ctx || document).querySelector(s);
    const $$ = (s, ctx) => Array.from((ctx || document).querySelectorAll(s));
    const raf = (fn) => requestAnimationFrame(fn);

    // ============================================================ 1) cursor reticle HUD
    // v2.9.5: disattivato su richiesta («togli un pochino di grafica»)
    const USA_RETICLE = false;
    if (USA_RETICLE && !COARSE) {
        const ret = document.createElement('div');
        ret.className = 'cursor-reticle';
        document.body.appendChild(ret);
        let tx = 0, ty = 0, cx = 0, cy = 0, ticking = false, lastMove = 0;
        window.addEventListener('pointermove', (e) => {
            tx = e.clientX; ty = e.clientY;
            ret.classList.add('on');
            lastMove = performance.now();
            if (!ticking) { ticking = true; raf(loop); }
        }, { passive: true });
        window.addEventListener('pointerleave', () => ret.classList.remove('on'));
        function loop() {
            // inseguimento rapido: il mirino resta leggermente indietro (effetto HUD)
            cx += (tx - cx) * 0.28; cy += (ty - cy) * 0.28;
            ret.style.transform = `translate(${cx}px, ${cy}px) translate(-50%,-50%) rotate(${(cx - tx) * 0.15}deg)`;
            // ferma dopo 2s senza movimento
            if (performance.now() - lastMove < 2000) raf(loop);
            else ticking = false;
        }
    }

    // ============================================================ 2) tilt 3D su card/stat (desktop)
        // v2.9.5: disattivato (grafica alleggerita)
        const USA_TILT = false;
        if (USA_TILT && !COARSE) {
        const MAX = 8; // gradi
        $$('.tilt').forEach(el => {
            el.addEventListener('pointermove', (e) => {
                const r = el.getBoundingClientRect();
                const px = (e.clientX - r.left) / r.width - 0.5;
                const py = (e.clientY - r.top) / r.height - 0.5;
                el.style.transform = `perspective(800px) rotateX(${ -py * MAX }deg) rotateY(${ px * MAX }deg)`;
            }, { passive: true });
            el.addEventListener('pointerleave', () => {
                el.style.transform = 'perspective(800px) rotateX(0) rotateY(0)';
            });
        });
    }

    // ============================================================ 4) magnetic buttons (desktop)
    if (!COARSE) {
        const PULL = 0.25;
        $$('.btn.magnetic').forEach(btn => {
            btn.addEventListener('pointermove', (e) => {
                const r = btn.getBoundingClientRect();
                const mx = e.clientX - (r.left + r.width / 2);
                const my = e.clientY - (r.top + r.height / 2);
                btn.style.transform = `translate(${mx * PULL}px, ${my * PULL}px) translateY(-2px)`;
            }, { passive: true });
            btn.addEventListener('pointerleave', () => {
                btn.style.transform = '';
            });
        });
    }

    // ============================================================ 5) reveal on scroll (IntersectionObserver)
    if ('IntersectionObserver' in window) {
        const io = new IntersectionObserver((entries) => {
            entries.forEach(en => {
                if (en.isIntersecting) {
                    en.target.classList.add('in-view');
                    io.unobserve(en.target);
                }
            });
        }, { threshold: 0.12, rootMargin: '0px 0px -40px 0px' });
        // le .reveal che hanno già --d vengono animate all'avvio;
        // qui osserviamo solo quelle non ancora visibili (delay > 0.3s o fuori viewport)
        $$('.reveal').forEach(el => {
            const d = parseFloat(getComputedStyle(el).animationDelay) || 0;
            if (d > 0.3) io.observe(el);
        });
    }

    // ============================================================ 6) count-up numeri stat
    function countUp(el, target, dur) {
        if (REDUCED) { el.textContent = target; return; }
        const start = performance.now();
        const from = 0;
        function step(now) {
            const t = Math.min((now - start) / dur, 1);
            const eased = 1 - Math.pow(1 - t, 3); // easeOutCubic
            el.textContent = Math.round(from + (target - from) * eased);
            if (t < 1) raf(step);
            else { el.classList.add('counting'); setTimeout(() => el.classList.remove('counting'), 600); }
        }
        raf(step);
    }
    // espone una funzione globale così app.js può richiamarla quando aggiorna le stat
    window.ccCountUp = countUp;

    // ============================================================ 7) topbar scroll shadow
    const topbar = $('.topbar');
    if (topbar) {
        let ticking2 = false;
        window.addEventListener('scroll', () => {
            if (!ticking2) { ticking2 = true; raf(() => {
                topbar.classList.toggle('scrolled', window.scrollY > 12);
                ticking2 = false;
            }); }
        }, { passive: true });
    }

    // ============================================================ 8) shimmer stat
    // v2.9.5: grafica alleggerita — niente shimmer su tutte le stat
    // (il logo in alto resta animato: .logo-text.shimmer nel CSS)
    // (tilt disattivato in v2.9.5: niente classi tilt)
    // marca i btn-primary come magnetic su desktop
    if (!COARSE) {
        $$('.btn-primary, .btn-google').forEach(b => b.classList.add('magnetic'));
    }
    // bordo animato sulle card principali
    $$('.card.glass, .auth-card').forEach(c => c.classList.add('aurora-card'));

    // ============================================================ 9) riposiziona il glow quando si entra nell'app
    // (app si mostra dopo login: riapplica le classi agli elementi nuovi)
    const appEl = $('#app');
    if (appEl) {
        const mo = new MutationObserver(() => {
            if (!appEl.classList.contains('hidden')) {
                // (shimmer stat disattivato v2.9.5)
                if (!COARSE) {
                    // (tilt disattivato v2.9.5)
                    $$('.btn-primary', appEl).forEach(b => { if (!b.classList.contains('magnetic')) b.classList.add('magnetic'); });
                }
                $$('.card.glass', appEl).forEach(c => { if (!c.classList.contains('aurora-card')) c.classList.add('aurora-card'); });
                // === cyber classes (v2.3) ===
                cyberize(document);
            }
        });
        mo.observe(appEl, { attributes: true, attributeFilter: ['class'], subtree: false });
    }

    // ============================================================ 10) CYBER v2.3 — scanline + HUD + glitch
    function cyberize(ctx) {
        $$('.stat', ctx).forEach(s => { if (!s.classList.contains('hud')) s.classList.add('hud', 'hud-frame'); });
        $$('.topbar', ctx).forEach(t => { if (!t.classList.contains('hud')) t.classList.add('hud', 'hud-frame'); });
        $$('.auth-card', ctx).forEach(a => { if (!a.classList.contains('cyber')) a.classList.add('cyber', 'hud-frame'); });
        $$('.btn-primary', ctx).forEach(b => { if (!b.classList.contains('cyber')) b.classList.add('cyber'); });
        $$('.btn-ghost', ctx).forEach(b => { if (!b.classList.contains('cyber')) b.classList.add('cyber'); });
        $$('.btn-danger', ctx).forEach(b => { if (!b.classList.contains('cyber')) b.classList.add('cyber'); });
        $$('.hero h2', ctx).forEach(h => { if (!h.classList.contains('cyber')) { h.classList.add('cyber'); h.setAttribute('data-text', h.textContent); } });
        $$('.clock', ctx).forEach(c => { if (!c.classList.contains('cyber')) c.classList.add('cyber'); });
        $$('.net-chip', ctx).forEach(n => { if (!n.classList.contains('cyber')) n.classList.add('cyber'); });
        $$('.fab', ctx).forEach(f => { if (!f.classList.contains('cyber')) f.classList.add('cyber'); });
        $$('.card.glass', ctx).forEach(c => { if (!c.classList.contains('cyber-glow')) c.classList.add('cyber-glow', 'hud-frame'); });
        $$('.logo-mark', ctx).forEach(l => {
            if (!l.querySelector('.cyber-ring')) {
                const ring = document.createElement('span'); ring.className = 'cyber-ring';
                l.appendChild(ring);
            }
        });
        // corner brackets per hud-frame (topbar, stat, card)
        $$('.hud-frame', ctx).forEach(el => {
            if (!el.querySelector('.corner-tr')) {
                ['corner-tr', 'corner-bl'].forEach(c => { const s = document.createElement('i'); s.className = c; el.appendChild(s); });
            }
        });
    }

    // scanline overlay (una volta sola) — desktop + tablet, non mobile
    if (!SMALL && !REDUCED) {
        const scan = document.createElement('div'); scan.className = 'scanline-overlay'; document.body.appendChild(scan);
        // floor grid (desktop only, non touch)
        if (!COARSE) {
            const floor = document.createElement('div'); floor.className = 'floor-grid'; document.body.appendChild(floor);
        }
    }

    // applica cyber al DOM attuale (schermata auth già presente)
    cyberize(document);

    // data-text per i titoli glitch (se già .glitch senza attributo)
    $$('.glitch').forEach(g => { if (!g.getAttribute('data-text')) g.setAttribute('data-text', g.textContent); });

    // === glitch burst periodico sui titoli (ogni 7-14s) ===
    if (!REDUCED) {
        function burst() {
            const els = $$('.hero h2.cyber[data-text], .glitch[data-text]');
            if (els.length) {
                const el = els[Math.floor(Math.random() * els.length)];
                el.classList.add('burst');
                setTimeout(() => el.classList.remove('burst'), 900);
            }
            setTimeout(burst, 7000 + Math.random() * 7000);
        }
        setTimeout(burst, 4000);
    }
})();
