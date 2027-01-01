/* ============================================================================
   Werewolf Project - shared app shell
   File: assets/ww-shell.js   (include on every page with <script defer>)

   What it does on every page:
     1. Site menu from the published Google Sheet via assets/menu-sheet.js (cached on the device,
        so pages don't re-download it on every visit)
          - wide desktop:            top menu with dropdown folders
          - narrow desktop / tablet: sandwich button + slide-in drawer
          - phones / touch portrait: app-style bottom navigation
     2. Installable app (PWA): manifest + service worker (sw.js)
     3. Push notifications (Web Push). Subscriptions are saved to
        Firebase /push_subscriptions and sent by .github/workflows/send-push.yml

   Page hooks (optional):
     <div data-ww-nav-slot></div>      put the menu inside the page's own header
     data-ww-legacy-nav                 on the page's old menu, hidden by the shell
     <html data-ww-no-shell>            skip the shell on this page (e.g. OBS overlays)
   ========================================================================== */
(function () {
    'use strict';
    if (window.__wwShell) return;
    window.__wwShell = true;
    const root = document.documentElement;
    if (root.hasAttribute('data-ww-no-shell')) return;

    // ---------------------------------------------------------------- config
    const RTDB = 'https://entertainment-71888-default-rtdb.firebaseio.com';
    // Tip link (StreamElements). One place to change it.
    const TIP_URL = 'https://streamelements.com/werewolf3788/tip';
    const MENU_CACHE_KEY = 'ww_menu_cache_v1';
    const MENU_MAX_AGE_MS = 6 * 60 * 60 * 1000;
    // Public half of the Web Push key pair. The private half is the
    // VAPID_PRIVATE_KEY GitHub secret used by .github/workflows/send-push.yml
    const VAPID_PUBLIC_KEY = 'BImzeWS4nMqlBy1hSI2wO2h01QrcgFDTLgeIZgLlL2wLhuQjZv3hjiOH00NNfveG662KozG6s87gtfByPS7zgqA';
    const BOTTOM_NAV_QUERY = '(max-width: 767px), (pointer: coarse) and (orientation: portrait) and (max-width: 1100px), (pointer: coarse) and (max-height: 500px)';
    // Desktop uses the sandwich menu + slide-in drawer too (same menu everywhere)
    const BURGER_QUERY = 'all';
    // <html data-ww-own-pwa>: the page has its own manifest/service worker/alerts
    // (e.g. Movies.html); the shell then only adds the menu.
    const OWN_PWA = root.hasAttribute('data-ww-own-pwa');

    // Site root, worked out from where this script was loaded (works on
    // entertainment-71888.web.app/ and werewolf3788.github.io/Website/ alike)
    const SCRIPT_SRC = (document.currentScript && document.currentScript.src) || '';
    const SITE_ROOT = SCRIPT_SRC ? new URL('../', SCRIPT_SRC).href : new URL('/', location.href).href;
    const rootUrl = (p) => new URL(p, SITE_ROOT).href;

    root.classList.add('ww-shell-on');

    // Mobile games live under games/mobile/. The hub and scrolling games keep a
    // normal page layout; fullscreen games sit between the site bars so the
    // canvas, HUD and touch controls stay usable.
    const isMobileGamesPath = () => /\/games\/mobile(\/|$)/i.test(location.pathname);
    const isMobileGamesHub = () => /\/games\/mobile\/?(index\.html)?$/i.test(location.pathname.replace(/\/index\.html$/i, '/'));
    function markMobileGamesPage() {
        if (!isMobileGamesPath() || !document.body) return;
        root.classList.add('ww-mobile-page');
        if (isMobileGamesHub()) {
            root.classList.add('ww-mobile-hub');
            root.classList.remove('ww-mobile-play', 'ww-mobile-scroll');
            return;
        }
        const overflowHidden = [document.documentElement, document.body].some((el) => {
            const o = getComputedStyle(el).overflow + getComputedStyle(el).overflowY;
            return /hidden|clip/.test(o);
        });
        const fullscreen = overflowHidden || !!document.querySelector('canvas#gl, canvas#c, #view, body > canvas');
        root.classList.toggle('ww-mobile-play', fullscreen);
        root.classList.toggle('ww-mobile-scroll', !fullscreen);
        root.classList.remove('ww-mobile-hub');
    }
    function syncPlayfield() {
        if (!root.classList.contains('ww-mobile-page')) return;
        const bar = document.getElementById('ww-topbar');
        // Use the bar's own height, not a moving bottom edge, so a layout shift
        // cannot push the menu down the page.
        const top = bar ? Math.max(0, Math.ceil(bar.getBoundingClientRect().height + Math.max(0, bar.getBoundingClientRect().top))) : 0;
        let bottom = 0;
        if (root.classList.contains('ww-bn-mode')) {
            const nav = document.getElementById('ww-bottom-nav');
            if (nav && getComputedStyle(nav).display !== 'none') {
                bottom = Math.max(0, Math.ceil(window.innerHeight - nav.getBoundingClientRect().top));
            }
        }
        root.style.setProperty('--ww-play-top', top + 'px');
        root.style.setProperty('--ww-play-bottom', bottom + 'px');
    }
    window.wwViewSize = function (el) {
        const node = el || document.querySelector('canvas#gl, body > canvas#c, #view canvas');
        if (node && node.clientWidth > 0 && node.clientHeight > 0) {
            const r = node.getBoundingClientRect();
            return { w: node.clientWidth, h: node.clientHeight, left: r.left, top: r.top };
        }
        return { w: window.innerWidth, h: window.innerHeight, left: 0, top: 0 };
    };
    if (document.body) markMobileGamesPage();
    else document.addEventListener('DOMContentLoaded', markMobileGamesPage);

    // ------------------------------------------------------------- helpers
    const esc = (s) => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    const secure = (u) => (typeof u === 'string' && u.startsWith('http://')) ? 'https://' + u.slice(7) : u;
    const ICONS = {
        home: '<path d="M3 11l9-8 9 8"/><path d="M5 10v10h5v-6h4v6h5V10"/>',
        user: '<circle cx="12" cy="8" r="4"/><path d="M4 21c0-4.4 3.6-7 8-7s8 2.6 8 7"/>',
        game: '<rect x="2" y="7" width="20" height="11" rx="5"/><path d="M7 11v3M5.5 12.5h3"/><circle cx="16" cy="11.5" r="1"/><circle cx="18" cy="14" r="1"/>',
        film: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M7 4v16M17 4v16M3 9h4M3 15h4M17 9h4M17 15h4"/>',
        music: '<path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/>',
        album: '<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="9" cy="9" r="2"/><path d="M21 15l-5-5L5 21"/>',
        settings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
        heart: '<path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1-1.1a5.5 5.5 0 0 0-7.8 7.8l1 1L12 21l7.8-7.6 1-1a5.5 5.5 0 0 0 0-7.8z"/>',
        cart: '<circle cx="9" cy="21" r="1"/><circle cx="20" cy="21" r="1"/><path d="M1 1h4l2.7 13.4a2 2 0 0 0 2 1.6h9.7a2 2 0 0 0 2-1.6L23 6H6"/>',
        folder: '<path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/>',
        link: '<path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7"/><path d="M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7"/>',
        more: '<circle cx="5" cy="12" r="1.6"/><circle cx="12" cy="12" r="1.6"/><circle cx="19" cy="12" r="1.6"/>',
        bell: '<path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.7 21a2 2 0 0 1-3.4 0"/>',
        install: '<path d="M12 3v12"/><path d="M7 10l5 5 5-5"/><path d="M5 21h14"/>',
        burger: '<path d="M4 6h16M4 12h16M4 18h16"/>'
    };
    const icon = (name, cls) => `<svg class="${cls || 'ww-ico'}" viewBox="0 0 24 24" aria-hidden="true">${ICONS[name] || ICONS.link}</svg>`;
    function iconFor(title) {
        const t = String(title || '').toLowerCase();
        if (/home/.test(t)) return 'home';
        if (/user|profile|member|squad|player/.test(t)) return 'user';
        if (/game|trophy|play|steam/.test(t)) return 'game';
        if (/movie|cinema|film|tv|watch|entertain/.test(t)) return 'film';
        if (/music|song|dj|album/.test(t)) return /album/.test(t) ? 'album' : 'music';
        if (/setting|privacy|security/.test(t)) return 'settings';
        if (/donat|tip|support/.test(t)) return 'heart';
        if (/amazon|deal|shop|store/.test(t)) return 'cart';
        return 'folder';
    }
    function toast(msg, ms) {
        let el = document.getElementById('ww-toast');
        if (!el) { el = document.createElement('div'); el.id = 'ww-toast'; el.setAttribute('role', 'status'); document.body.appendChild(el); }
        el.textContent = msg;
        el.classList.add('is-on');
        clearTimeout(el._t);
        el._t = setTimeout(() => el.classList.remove('is-on'), ms || 3500);
    }
    function isCurrent(url) {
        try {
            const u = new URL(url, location.href);
            if (u.origin !== location.origin) return false;
            const clean = (p) => p.replace(/\/index\.html$/, '/').replace(/\.html$/, '').replace(/\/$/, '') || '/';
            return clean(u.pathname) === clean(location.pathname);
        } catch (e) { return false; }
    }

    // ------------------------------------------------------- head additions
    function ensureHead() {
        const head = document.head;
        const add = (tag, attrs) => { const el = document.createElement(tag); Object.entries(attrs).forEach(([k, v]) => el.setAttribute(k, v)); head.appendChild(el); };
        if (!head.querySelector('meta[name="viewport"]')) add('meta', { name: 'viewport', content: 'width=device-width, initial-scale=1, viewport-fit=cover' });
        if (!head.querySelector('link[rel="manifest"]')) add('link', { rel: 'manifest', href: rootUrl('manifest.json') });
        if (!head.querySelector('meta[name="theme-color"]')) add('meta', { name: 'theme-color', content: '#0f172a' });
        if (!head.querySelector('link[rel="apple-touch-icon"]')) add('link', { rel: 'apple-touch-icon', href: rootUrl('icons/apple-touch-icon.png') });
        if (!head.querySelector('meta[name="apple-mobile-web-app-capable"]')) add('meta', { name: 'apple-mobile-web-app-capable', content: 'yes' });
        if (!head.querySelector('meta[name="mobile-web-app-capable"]')) add('meta', { name: 'mobile-web-app-capable', content: 'yes' });
        if (!head.querySelector('meta[name="apple-mobile-web-app-status-bar-style"]')) add('meta', { name: 'apple-mobile-web-app-status-bar-style', content: 'black-translucent' });
        if (!head.querySelector('link[href*="ww-shell.css"]')) add('link', { rel: 'stylesheet', href: rootUrl('assets/ww-shell.css') + '?v=20261229d' });
        if (!window.__wwNoVignette && document.querySelector('script[src*="adsbygoogle.js"], meta[name="google-adsense-account"]')) {
            add('script', { src: rootUrl('assets/ads-no-vignette.js') + '?v=20261229c', defer: 'defer' });
        }
    }

    function syncBarHeight() {
        const bar = document.querySelector('.site-header') || document.getElementById('ww-topbar');
        if (!bar) return;
        const h = Math.ceil(bar.getBoundingClientRect().height);
        if (h > 0) document.documentElement.style.setProperty('--ww-bar-h', h + 'px');
        syncPlayfield();
    }

    function watchBarHeight() {
        syncBarHeight();
        const bar = document.querySelector('.site-header') || document.getElementById('ww-topbar');
        if (!bar || bar._wwBarWatch) return;
        bar._wwBarWatch = true;
        if (typeof ResizeObserver === 'function') new ResizeObserver(syncBarHeight).observe(bar);
        window.addEventListener('resize', syncBarHeight);
        const title = document.getElementById('companionGameTitle');
        if (title && typeof MutationObserver === 'function') {
            new MutationObserver(syncBarHeight).observe(title, { childList: true, characterData: true, subtree: true });
        }
        if (document.fonts && document.fonts.ready) document.fonts.ready.then(syncBarHeight).catch(() => {});
    }

    // --------------------------------------------- personalized app icon
    // Signed-in pages save the member's profile image (localStorage
    // "ww_user_avatar"); the installed app then uses it as its icon.
    const AVATAR_KEY = 'ww_user_avatar';
    let baseManifestHref = null, personalizedFor = null;
    function makeIcon(url, size, pad) {
        return new Promise((resolve) => {
            const img = new Image();
            img.crossOrigin = 'anonymous';
            img.referrerPolicy = 'no-referrer';
            img.onload = () => {
                try {
                    const c = document.createElement('canvas'); c.width = c.height = size;
                    const g = c.getContext('2d');
                    g.fillStyle = '#0f172a'; g.fillRect(0, 0, size, size);
                    const inner = size * (1 - pad * 2), off = size * pad;
                    const sc = Math.max(inner / img.width, inner / img.height);
                    const w = img.width * sc, h = img.height * sc;
                    g.save(); g.beginPath(); g.rect(off, off, inner, inner); g.clip();
                    g.drawImage(img, off + (inner - w) / 2, off + (inner - h) / 2, w, h); g.restore();
                    resolve(c.toDataURL('image/png'));
                } catch (e) { resolve(null); }   // image host doesn't allow CORS
            };
            img.onerror = () => resolve(null);
            img.src = secure(url);
        });
    }
    async function personalizeApp() {
        if (OWN_PWA) return;
        let url = null; try { url = localStorage.getItem(AVATAR_KEY); } catch (e) {}
        const link = document.head.querySelector('link[rel="manifest"]');
        if (!link) return;
        if (!baseManifestHref) baseManifestHref = link.href;
        if (!url) {
            if (personalizedFor) { link.href = baseManifestHref; personalizedFor = null; }
            return;
        }
        if (personalizedFor === url) return;
        const [any512, mask512, touch180] = await Promise.all([makeIcon(url, 512, 0), makeIcon(url, 512, 0.1), makeIcon(url, 180, 0)]);
        if (!any512) return;
        try {
            const m = await (await fetch(baseManifestHref, { cache: 'no-cache' })).json();
            const abs = (u) => new URL(u, baseManifestHref).href;
            m.id = abs(m.id || './'); m.start_url = abs(m.start_url || './'); m.scope = abs(m.scope || './');
            (m.shortcuts || []).forEach(sc => { sc.url = abs(sc.url); });
            (m.screenshots || []).forEach(sh => { sh.src = abs(sh.src); });
            const defaults = (m.icons || []).map(ic => ({ ...ic, src: abs(ic.src) }));
            m.icons = [
                { src: any512, sizes: '512x512', type: 'image/png', purpose: 'any' },
                { src: mask512, sizes: '512x512', type: 'image/png', purpose: 'maskable' },
                ...defaults.filter(ic => !/512x512/.test(ic.sizes))
            ];
            const blob = new Blob([JSON.stringify(m)], { type: 'application/manifest+json' });
            link.href = URL.createObjectURL(blob);
            document.head.querySelectorAll('link[rel="apple-touch-icon"]').forEach(l => { l.href = touch180 || any512; });
            personalizedFor = url;
        } catch (e) { console.warn('[ww-shell] personalized icon:', e); }
    }
    window.addEventListener('storage', (e) => { if (e.key === AVATAR_KEY) personalizeApp(); });
    window.addEventListener('ww-avatar', personalizeApp);
    window.addEventListener('ww-avatar', () => { try { if (MENU.length) render(); } catch (e) {} });
    window.addEventListener('ww-profile', () => { try { personalizeApp(); if (MENU.length) render(); } catch (e) {} });

    // ------------------------------------------------------------ menu data
    function parseMenu(data) {
        const items = [];
        (function walk(node) {
            if (!node || typeof node !== 'object') return;
            const url = node.url || node.link || node.href;
            if (url && typeof url === 'string') {
                items.push({
                    title: String(node.title || node.name || 'Link').trim(),
                    url: secure(url.trim()),
                    image: secure(node.image || node.thumb || '') || '',
                    group: node.group ? String(node.group).trim() : 'Standalone',
                    row: Number(node.rowNumber || 999)
                });
                return;
            }
            Object.values(node).forEach(walk);
        })(data);

        const groups = {};
        const standalone = [];
        items.forEach(it => {
            if (!it.group || /^standalone$/i.test(it.group)) standalone.push(it);
            else (groups[it.group] = groups[it.group] || []).push(it);
        });
        const entries = [
            ...Object.entries(groups).map(([title, list]) => {
                list.sort((a, b) => a.row - b.row);
                return { title, isGroup: true, items: list, row: Math.min(...list.map(i => i.row)) };
            }),
            ...standalone.map(it => ({ ...it, isGroup: false }))
        ];
        entries.sort((a, b) => a.row - b.row);
        return entries;
    }

    function readCache() {
        try { const c = JSON.parse(localStorage.getItem(MENU_CACHE_KEY) || 'null'); return c && Array.isArray(c.menu) ? c : null; } catch (e) { return null; }
    }
    function writeCache(menu) {
        try { localStorage.setItem(MENU_CACHE_KEY, JSON.stringify({ at: Date.now(), menu })); } catch (e) { /* private mode */ }
    }
    // Menu comes from the published Google Sheet (assets/menu-sheet.js), not Firebase
    function loadMenuSheet() {
        if (window.wwMenuData) return Promise.resolve();
        return new Promise((ok, bad) => {
            const sc = document.createElement('script');
            sc.src = rootUrl('assets/menu-sheet.js'); sc.onload = ok; sc.onerror = () => bad(new Error('menu-sheet.js not found'));
            document.head.appendChild(sc);
        });
    }
    async function fetchMenu() {
        await loadMenuSheet();
        const menu = parseMenu(await window.wwMenuData());
        if (menu.length) writeCache(menu);
        return menu;
    }

    // -------------------------------------------------------------- render
    let MENU = [];
    const linkTarget = (url) => {
        try { const u = new URL(url, location.href); return u.origin !== location.origin ? ' target="_blank" rel="noopener noreferrer"' : ''; } catch (e) { return ''; }
    };
    // "My Profile" menu entry shows the signed-in member's own avatar as its icon
    const isMyProfile = (it) => /^my[\s_-]*profile$/i.test(String(it.title || '').trim()) || /(^|\/)profile\.html(\?|#|$)/i.test(String(it.url || ''));
    const myAvatar = () => { try { const a = localStorage.getItem(AVATAR_KEY) || ''; return /^(https:\/\/|data:image\/)/.test(a) ? a : ''; } catch (e) { return ''; } };
    const thumb = (it) => (isMyProfile(it) && myAvatar()) ? `<img class="ww-thumb" src="${esc(myAvatar())}" alt="" style="border-radius:50%;object-fit:cover" onerror="this.remove()">` :
        it.image ? `<img class="ww-thumb" src="${esc(it.image)}" alt="" loading="lazy" onerror="this.remove()">` : icon(iconFor(it.title));

    function homeEntry() {
        for (const e of MENU) {
            if (!e.isGroup && /^home$/i.test(e.title)) return e;
            if (e.isGroup) { const h = e.items.find(i => /^home$/i.test(i.title)); if (h) return h; }
        }
        return { title: 'Home', url: rootUrl('index.html'), image: '' };
    }

    function desktopMenuHtml() {
        const li = MENU.map((e, i) => {
            if (!e.isGroup) {
                return `<li><a class="ww-link${isCurrent(e.url) ? ' is-active' : ''}" href="${esc(e.url)}"${linkTarget(e.url)}>${thumb(e)}<span>${esc(e.title)}</span></a></li>`;
            }
            return `<li data-ww-dd>
                <button type="button" class="ww-link" aria-expanded="false" aria-controls="ww-dd-${i}">${icon(iconFor(e.title))}<span>${esc(e.title)}</span><span class="ww-caret">▾</span></button>
                <ul class="ww-dropdown" id="ww-dd-${i}">${e.items.map(it => `<li><a href="${esc(it.url)}"${linkTarget(it.url)}${isCurrent(it.url) ? ' aria-current="page"' : ''}>${thumb(it)}<span>${esc(it.title)}</span></a></li>`).join('')}</ul>
            </li>`;
        }).join('');
        return `<nav class="ww-menu" aria-label="Site menu">
            <ul class="ww-menu-links">${li || '<li><span class="ww-link" style="opacity:.6">Loading…</span></li>'}</ul>
            <a class="ww-tip" href="${esc(TIP_URL)}" target="_blank" rel="noopener noreferrer" aria-label="Send a tip">${icon('heart')}<span>Tip</span></a>
            <button type="button" class="ww-burger" data-ww-open-drawer aria-label="Open menu" aria-controls="ww-drawer" aria-expanded="false">${icon('burger', '')}<span>Menu</span></button>
        </nav>`;
    }

    function listHtml(entries, openCurrent) {
        return `<ul class="ww-list">${entries.map(e => {
            if (!e.isGroup) return `<li><a href="${esc(e.url)}"${linkTarget(e.url)} class="${isCurrent(e.url) ? 'is-active' : ''}">${thumb(e)}<span>${esc(e.title)}</span></a></li>`;
            const open = openCurrent && e.items.some(it => isCurrent(it.url));
            return `<li><details class="ww-group"${open ? ' open' : ''}><summary>${icon(iconFor(e.title))}<span>${esc(e.title)}</span></summary>
                <ul class="ww-list">${e.items.map(it => `<li><a href="${esc(it.url)}"${linkTarget(it.url)} class="${isCurrent(it.url) ? 'is-active' : ''}">${thumb(it)}<span>${esc(it.title)}</span></a></li>`).join('')}</ul></details></li>`;
        }).join('')}</ul>`;
    }

    function appActionsHtml() {
        return `<div class="ww-section-title">Support</div>
        <ul class="ww-list">
            <li><a class="ww-row" href="${esc(TIP_URL)}" target="_blank" rel="noopener noreferrer">${icon('heart')}<span>Send a tip</span><span class="ww-row-detail">StreamElements</span></a></li>
        </ul>
        <div class="ww-section-title">App</div>
        <ul class="ww-list">
${OWN_PWA ? '' : `<li><button type="button" class="ww-row" data-ww-install hidden>${icon('install')}<span>Install app</span><span class="ww-row-detail">Add to home screen</span></button></li>`}
            ${OWN_PWA ? '' : `<li><button type="button" class="ww-row" data-ww-push>${icon('bell')}<span>Notifications</span><span class="ww-row-detail" data-ww-push-state>…</span></button></li>`}
        </ul>`;
    }

    function ensureShellDom() {
        // Top bar only on pages that don't give the shell a spot in their own header
        if (!document.querySelector('[data-ww-nav-slot]') && !document.getElementById('ww-topbar')) {
            const bar = document.createElement('header');
            bar.id = 'ww-topbar';
            bar.innerHTML = `<a class="ww-brand" href="${esc(rootUrl('index.html'))}"><img src="${esc(rootUrl('icons/icon-192.png'))}" alt=""><span>WEREWOLF<b>PROJECT</b></span></a><div class="ww-nav-slot" data-ww-nav-slot></div>`;
            document.body.insertBefore(bar, document.body.firstChild);
        }
        // The page reserves this space up front (see #ww-reserve in each page) so nothing jumps; release it now.
        document.documentElement.classList.add('ww-bar-ready');
        watchBarHeight();
        if (!document.getElementById('ww-drawer')) {
            const bd = document.createElement('div'); bd.id = 'ww-drawer-backdrop'; document.body.appendChild(bd);
            const dr = document.createElement('aside'); dr.id = 'ww-drawer'; dr.setAttribute('aria-label', 'Site menu'); dr.setAttribute('aria-hidden', 'true'); document.body.appendChild(dr);
            const nav = document.createElement('nav'); nav.id = 'ww-bottom-nav'; nav.setAttribute('aria-label', 'Site navigation'); document.body.appendChild(nav);
            const sb = document.createElement('div'); sb.id = 'ww-sheet-backdrop'; document.body.appendChild(sb);
            bd.addEventListener('click', closeDrawer);
            sb.addEventListener('click', closeSheets);
        }
    }

    // Bottom nav: Home + first three folders + More
    function bottomGroups() {
        const groups = MENU.filter(e => e.isGroup && !/^home$/i.test(e.title));
        const main = groups.slice(0, 3);
        const rest = MENU.filter(e => !main.includes(e) && !(!e.isGroup && /^home$/i.test(e.title)));
        // a "Home" folder's other links go into More
        const homeGroup = MENU.find(e => e.isGroup && /^home$/i.test(e.title));
        if (homeGroup) rest.splice(rest.indexOf(homeGroup), 1, ...homeGroup.items.filter(i => !/^home$/i.test(i.title)).map(i => ({ ...i, isGroup: false })));
        return { main, rest };
    }

    function render() {
        ensureShellDom();
        document.querySelectorAll('[data-ww-nav-slot]').forEach(slot => { slot.innerHTML = desktopMenuHtml(); });

        document.getElementById('ww-drawer').innerHTML = `
            <div class="ww-drawer-head"><strong>Menu</strong><button type="button" class="ww-close" data-ww-close-drawer aria-label="Close menu">✕</button></div>
            ${listHtml(MENU, true)}
            ${appActionsHtml()}`;

        const { main, rest } = bottomGroups();
        const home = homeEntry();
        document.getElementById('ww-bottom-nav').innerHTML = `
            <a class="ww-bn-btn${isCurrent(home.url) ? ' is-active' : ''}" href="${esc(home.url)}">${icon('home')}<span>Home</span></a>
            ${main.map((g, i) => {
                const active = g.items.some(it => isCurrent(it.url));
                return `<button type="button" class="ww-bn-btn${active ? ' is-active' : ''}" data-ww-sheet="g${i}" aria-expanded="false" aria-controls="ww-sheet-g${i}">${icon(iconFor(g.title))}<span>${esc(g.title)}</span></button>`;
            }).join('')}
            <button type="button" class="ww-bn-btn" data-ww-sheet="more" aria-expanded="false" aria-controls="ww-sheet-more">${icon('more')}<span>More</span></button>`;

        document.querySelectorAll('.ww-sheet').forEach(s => s.remove());
        const addSheet = (id, title, html) => {
            const s = document.createElement('div');
            s.className = 'ww-sheet'; s.id = `ww-sheet-${id}`; s.setAttribute('role', 'dialog'); s.setAttribute('aria-label', title);
            s.innerHTML = `<div class="ww-sheet-title">${esc(title)}</div>${html}`;
            document.body.appendChild(s);
        };
        main.forEach((g, i) => addSheet(`g${i}`, g.title, listHtml(g.items.map(it => ({ ...it, isGroup: false })), false)));
        addSheet('more', 'More', listHtml(rest, true) + appActionsHtml());

        applyMode();
        refreshInstallButtons();
        refreshPushState();
        loadAuth();
        window.dispatchEvent(new Event('ww-shell-rendered'));
        markMobileGamesPage();
        syncPlayfield();
        if (root.classList.contains('ww-mobile-play')) {
            requestAnimationFrame(() => window.dispatchEvent(new Event('resize')));
        }
    }

    // Shared sign-in (Sign in button + saved session). Loaded once, after the first render.
    let authLoaded = false;
    function loadGaUserId() {
        if (window.WWGaUserId) return;
        if (document.querySelector('script[src*="ww-ga-userid.js"]')) return;
        const g = document.createElement('script');
        g.src = rootUrl('assets/ww-ga-userid.js') + '?v=20270101a';
        g.defer = true;
        document.head.appendChild(g);
    }
    function loadAuth() {
        loadGaUserId();
        if (authLoaded || window.WWAuth) return;
        authLoaded = true;
        const s = document.createElement('script');
        s.src = rootUrl('assets/ww-auth.js') + '?v=20261229d';
        s.defer = true;
        document.head.appendChild(s);
        if (!window.WWProfile) {
            const p = document.createElement('script');
            p.src = rootUrl('assets/ww-profile.js') + '?v=20261229d';
            p.defer = true;
            document.head.appendChild(p);
        }
        // Friend messenger (chat button, unread badge, pop-ups) on every page.
        if (!window.WW) {
            const m = document.createElement('script');
            m.src = rootUrl('assets/ww-social.js') + '?v=20261229d';
            m.defer = true;
            document.head.appendChild(m);
        }
        if (!window.WWTrack) {
            const t = document.createElement('script');
            t.src = rootUrl('assets/track-progress.js?v=20261227c');
            t.defer = true;
            document.head.appendChild(t);
        }
        if (!window.WWFriendCard) {
            const f = document.createElement('script');
            f.src = rootUrl('assets/ww-friend-card.js?v=20261229d');
            f.defer = true;
            document.head.appendChild(f);
        }
    }

    // ------------------------------------------------------- interactions
    function closeDropdowns(except) {
        document.querySelectorAll('[data-ww-dd].is-open').forEach(li => {
            if (li === except) return;
            li.classList.remove('is-open');
            li.querySelector('button').setAttribute('aria-expanded', 'false');
        });
    }
    function openDrawer() {
        document.getElementById('ww-drawer').classList.add('is-open');
        document.getElementById('ww-drawer').setAttribute('aria-hidden', 'false');
        document.getElementById('ww-drawer-backdrop').classList.add('is-open');
        document.documentElement.classList.add('ww-drawer-open');
        document.querySelectorAll('[data-ww-open-drawer]').forEach(b => b.setAttribute('aria-expanded', 'true'));
        const f = document.querySelector('#ww-drawer .ww-close'); if (f) f.focus({ preventScroll: true });
    }
    function closeDrawer() {
        const d = document.getElementById('ww-drawer'); if (!d) return;
        d.classList.remove('is-open'); d.setAttribute('aria-hidden', 'true');
        document.getElementById('ww-drawer-backdrop').classList.remove('is-open');
        document.documentElement.classList.remove('ww-drawer-open');
        document.querySelectorAll('[data-ww-open-drawer]').forEach(b => b.setAttribute('aria-expanded', 'false'));
    }
    function closeSheets() {
        document.querySelectorAll('.ww-sheet.is-open').forEach(s => s.classList.remove('is-open'));
        document.querySelectorAll('#ww-bottom-nav [aria-expanded]').forEach(b => b.setAttribute('aria-expanded', 'false'));
        const bd = document.getElementById('ww-sheet-backdrop'); if (bd) bd.classList.remove('is-open');
        document.documentElement.classList.remove('ww-sheet-open');
    }
    function toggleSheet(id) {
        const sheet = document.getElementById(`ww-sheet-${id}`);
        const btn = document.querySelector(`#ww-bottom-nav [data-ww-sheet="${id}"]`);
        if (!sheet) return;
        const opening = !sheet.classList.contains('is-open');
        closeSheets();
        if (opening) {
            sheet.classList.add('is-open');
            btn && btn.setAttribute('aria-expanded', 'true');
            document.getElementById('ww-sheet-backdrop').classList.add('is-open');
            document.documentElement.classList.add('ww-sheet-open');   // floating bars step aside so the menu is clear
        }
    }

    document.addEventListener('click', (e) => {
        const ddBtn = e.target.closest('[data-ww-dd] > button');
        if (ddBtn) {
            const li = ddBtn.parentElement;
            const open = !li.classList.contains('is-open');
            closeDropdowns(li);
            li.classList.toggle('is-open', open);
            ddBtn.setAttribute('aria-expanded', String(open));
            return;
        }
        if (!e.target.closest('[data-ww-dd]')) closeDropdowns();
        if (e.target.closest('[data-ww-open-drawer]')) { openDrawer(); return; }
        if (e.target.closest('[data-ww-close-drawer]')) { closeDrawer(); return; }
        const sheetBtn = e.target.closest('[data-ww-sheet]');
        if (sheetBtn) { e.preventDefault(); toggleSheet(sheetBtn.dataset.wwSheet); return; }
        if (e.target.closest('[data-ww-install]')) { promptInstall(); return; }
        if (e.target.closest('[data-ww-push]')) { togglePush(); return; }
        if (e.target.closest('#ww-drawer a, .ww-sheet a')) { closeDrawer(); closeSheets(); }
    });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape') { closeDropdowns(); closeDrawer(); closeSheets(); } });

    // ---------------------------------------------------------- layout mode
    function applyMode() {
        const bn = window.matchMedia(BOTTOM_NAV_QUERY).matches;
        root.classList.toggle('ww-bn-mode', bn);
        let burger = !bn && window.matchMedia(BURGER_QUERY).matches;
        if (!bn && !burger) {
            // Also switch to the sandwich if the menu doesn't fit on one row
            root.classList.remove('ww-burger-mode');
            document.querySelectorAll('[data-ww-nav-slot] .ww-menu-links').forEach(ul => {
                const slot = ul.closest('[data-ww-nav-slot]');
                if (ul.scrollWidth > slot.clientWidth + 2) burger = true;
            });
        }
        root.classList.toggle('ww-burger-mode', burger);
        if (bn) closeDrawer(); else closeSheets();
        if (!burger) closeDrawer();
        syncPlayfield();
    }
    let resizeTimer = null;
    window.addEventListener('resize', () => { clearTimeout(resizeTimer); resizeTimer = setTimeout(applyMode, 120); });
    window.addEventListener('orientationchange', applyMode);

    // ------------------------------------------------------- install (PWA)
    let installPrompt = null;
    const isStandalone = () => window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
    const isIos = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installPrompt = e; refreshInstallButtons(); });
    window.addEventListener('appinstalled', () => { installPrompt = null; refreshInstallButtons(); toast('App installed.'); });
    const isTouch = () => window.matchMedia('(pointer: coarse)').matches || window.matchMedia(BOTTOM_NAV_QUERY).matches;
    const isAndroid = () => /android/i.test(navigator.userAgent);

    // How to install on this device when the browser has not handed us a one-tap prompt
    function installHelp() {
        if (isIos()) return 'Tap the Share button (square with an arrow), then "Add to Home Screen".';
        if (isAndroid()) return 'Tap the browser menu (\u22ee), then "Install app" or "Add to Home screen".';
        return 'Use your browser menu and choose "Install app" or "Add to Home screen".';
    }

    function refreshInstallButtons() {
        // Drawer / "More" button: always offered on phones until the app is installed
        const show = !isStandalone() && (!!installPrompt || isIos() || isTouch());
        document.querySelectorAll('[data-ww-install]').forEach(b => { b.hidden = !show; });
    }

    async function promptInstall() {
        if (installPrompt) {
            installPrompt.prompt();
            try { await installPrompt.userChoice; } catch (e) { /* ignore */ }
            installPrompt = null; refreshInstallButtons();
        } else {
            toast(installHelp(), 8000);
        }
    }

    // --------------------------------------------------------- service worker
    let swReg = null;
    function showUpdateBanner() {
        if (document.getElementById('ww-update-banner')) return;
        const el = document.createElement('div');
        el.id = 'ww-update-banner';
        el.innerHTML = `<span>A new version of the site is ready.</span>
            <button type="button" class="ww-ub-go">Refresh</button>
            <button type="button" class="ww-ub-x" aria-label="Dismiss">✕</button>`;
        el.querySelector('.ww-ub-go').addEventListener('click', () => location.reload());
        el.querySelector('.ww-ub-x').addEventListener('click', () => el.remove());
        document.body.appendChild(el);
    }
    // Pages with their own separate service worker (data-ww-own-pwa: Movies.html,
    // Ray/monopoly.html) still load this file for its CSS/markup, so they call
    // this directly from their own controllerchange listener instead of
    // duplicating the banner markup.
    window.wwShowUpdateBanner = showUpdateBanner;
    // A fresh page load (not this banner's own reload) already has the latest
    // files, so a controllerchange that fires before the page finished its own
    // first load is the initial SW taking control, not an update - skip it.
    let pageSettled = false;
    window.addEventListener('load', () => { pageSettled = true; });
    // New deploys reach installed-app users too (no refresh button there): watch version.json
    // with the same script the mobile games use. Site pages only show a tap-to-update bar;
    // they never reload out from under the page you are using. See games/mobile/js/autoupdate.js.
    // Mobile games keep their own idle auto-reload rules (WW_BUSY). Site pages
    // never reload out from under the reader.
    if (!isMobileGamesPath()) window.WW_SITE_PAGE = true;
    window.WW_SITE_ROOT = new URL(SITE_ROOT).pathname;
    if (!window.__wwAutoUpdate && location.protocol !== 'file:') {
        const au = document.createElement('script');
        au.src = rootUrl('games/mobile/js/autoupdate.js') + '?v=20261229d';
        au.defer = true;
        document.head.appendChild(au);
    }
    async function registerSw() {
        if (OWN_PWA || !('serviceWorker' in navigator) || location.protocol === 'file:') return null;
        try {
            swReg = await navigator.serviceWorker.register(rootUrl('sw.js'), { scope: SITE_ROOT });
            // New sw.js on the server activates (it calls skipWaiting + clients.claim
            // itself) and takes over every open tab - this fires when that happens.
            navigator.serviceWorker.addEventListener('controllerchange', () => {
                if (pageSettled) showUpdateBanner();
            });
            // A build that finished installing while this tab sat idle: catch it too.
            swReg.addEventListener('updatefound', () => {
                const installing = swReg.installing;
                if (!installing) return;
                installing.addEventListener('statechange', () => {
                    if (installing.state === 'installed' && navigator.serviceWorker.controller) showUpdateBanner();
                });
            });
            // Browsers only re-check sw.js for changes on navigation (and at most
            // once a day even then), so ask explicitly whenever the tab becomes
            // visible and every 10 minutes while it stays open and in the foreground.
            document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') swReg.update().catch(() => {}); });
            setInterval(() => { if (document.visibilityState === 'visible') swReg.update().catch(() => {}); }, 10 * 60 * 1000);
            return swReg;
        } catch (e) { console.warn('[ww-shell] service worker:', e); return null; }
    }

    // ---------------------------------------------------- push notifications
    const pushSupported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
    const keyBytes = (b64) => {
        const pad = '='.repeat((4 - b64.length % 4) % 4);
        const raw = atob((b64 + pad).replace(/-/g, '+').replace(/_/g, '/'));
        return Uint8Array.from([...raw].map(c => c.charCodeAt(0)));
    };
    async function subscriptionId(endpoint) {
        const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(endpoint));
        return [...new Uint8Array(buf)].slice(0, 16).map(b => b.toString(16).padStart(2, '0')).join('');
    }
    // who this device belongs to (user key), so game pushes can go to just your friends (e.g. Tile Survival allies)
    function pushUserKey() { const u = window.WWAuth && window.WWAuth.user; return u && u.email ? String(u.email).trim().toLowerCase().replace(/@/g, '_at_').replace(/\./g, '_') : null; }
    window.addEventListener('ww-auth', async () => { try { const s = await currentSubscription(); if (s && pushUserKey()) await saveSubscription(s); } catch (e) {} });
    async function saveSubscription(sub) {
        const json = sub.toJSON();
        const id = await subscriptionId(json.endpoint);
        const res = await fetch(`${RTDB}/accounts/push_subscriptions/${id}.json`, {
            method: 'PUT', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ endpoint: json.endpoint, keys: json.keys, user: pushUserKey() || undefined, page: location.pathname, ua: navigator.userAgent.slice(0, 160), created_at: new Date().toISOString() })
        });
        if (!res.ok) throw new Error('save HTTP ' + res.status);
    }
    async function removeSubscription(sub) {
        const id = await subscriptionId(sub.endpoint);
        await fetch(`${RTDB}/accounts/push_subscriptions/${id}.json`, { method: 'DELETE' }).catch(() => {});
    }
    async function currentSubscription() {
        if (!pushSupported()) return null;
        const reg = swReg || await navigator.serviceWorker.getRegistration(SITE_ROOT);
        return reg ? reg.pushManager.getSubscription() : null;
    }
    async function refreshPushState() {
        let label = 'Off';
        if (!pushSupported()) label = isIos() && !isStandalone() ? 'Install app first' : 'Not supported';
        else if (Notification.permission === 'denied') label = 'Blocked in browser';
        else if (await currentSubscription()) label = 'On';
        document.querySelectorAll('[data-ww-push-state]').forEach(el => { el.textContent = label; });
    }
    async function togglePush() {
        if (!pushSupported()) {
            toast(isIos() && !isStandalone() ? 'On iPhone/iPad, add this site to your Home Screen first, then turn on notifications from the app.' : 'This browser can\'t do push notifications.', 7000);
            return;
        }
        try {
            const existing = await currentSubscription();
            if (existing) {
                await removeSubscription(existing);
                await existing.unsubscribe();
                toast('Notifications turned off.');
            } else {
                const perm = await Notification.requestPermission();
                if (perm !== 'granted') { toast('Notifications were not allowed.'); refreshPushState(); return; }
                const reg = swReg || await registerSw() || await navigator.serviceWorker.ready;
                const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(VAPID_PUBLIC_KEY) });
                await saveSubscription(sub);
                toast('Notifications are on. 🔔');
            }
        } catch (e) {
            console.warn('[ww-shell] push:', e);
            toast('Could not change notifications: ' + (e.message || e), 6000);
        }
        refreshPushState();
    }
    // ------------------------------------------------- new-album coming-soon badge:
    // shows for 1 minute, then hides; comes back for 1 minute once every hour.
    // The start time of the last showing is kept in localStorage so moving between
    // pages neither restarts nor repeats it. ?badgetest=1 => 10 s show, 1 min cycle.
    const AD_TEST = (() => { try { return new URLSearchParams(location.search).get('badgetest') === '1'; } catch (e) { return false; } })();
    const AD_KEY = AD_TEST ? 'ww_album_ad_last_test' : 'ww_album_ad_last';
    const AD_CLOSED_KEY = AD_KEY + '_closed';
    const AD_EVERY = AD_TEST ? 60e3 : 3600e3, AD_SHOW = AD_TEST ? 10e3 : 60e3;
    let adRelease = null, adReleaseChecked = 0, adTimer = null, adHideTimer = null, adTick = null;

    const adGet = (k) => { try { return Number(localStorage.getItem(k)) || 0; } catch (e) { return 0; } };
    const adSet = (k, v) => { try { localStorage.setItem(k, String(v)); } catch (e) { /* private mode */ } };

    function adExcludedPage() {
        const p = location.pathname;
        // mobile games live under games/mobile/
        if (/\/games\/mobile(\/|$)/.test(p)) return true;
        return false;
    }

    // today's date (yyyy-mm-dd) in America/New_York
    function nyToday() {
        try { return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date()); }
        catch (e) { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; }
    }
    function releaseDay(d) {
        const m = String(d || '').match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
        return m ? `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}` : '';
    }
    // midnight at the start of that date in America/New_York, as a timestamp (for the countdown)
    function nyMidnight(day) {
        const guess = Date.parse(day + 'T00:00:00Z');
        if (isNaN(guess)) return NaN;
        try {
            const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }).formatToParts(new Date(guess)).map(p => [p.type, p.value]));
            const asUtc = Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour, +parts.minute, +parts.second);
            return guess + (guess - asUtc);
        } catch (e) { const [y, m, d] = day.split('-').map(Number); return new Date(y, m - 1, d).getTime(); }
    }

    async function adFindRelease() {
        if (adReleaseChecked && Date.now() - adReleaseChecked < 10 * 60e3) return adRelease;
        adReleaseChecked = Date.now();
        try {
            const data = (await (await fetch(`${RTDB}/site/music_releases.json`)).json()) || {};
            const today = nyToday();
            // soonest release whose date is after today (New York time)
            const pick = Object.values(data).filter(Boolean).map(r => ({ r, day: releaseDay(r.date) })).filter(x => x.day && x.day > today).sort((a, b) => a.day < b.day ? -1 : 1)[0];
            adRelease = pick ? { r: pick.r, day: pick.day, t: nyMidnight(pick.day) } : null;
        } catch (e) { adReleaseChecked = 0; /* offline: retry next time */ }
        return adRelease;
    }

    function adCountdownText(t) {
        const diff = t - Date.now();
        if (!(diff > 0)) return 'Out now!';
        const days = Math.floor(diff / 86400e3), hours = Math.floor(diff % 86400e3 / 3600e3);
        const minutes = Math.floor(diff % 3600e3 / 60e3), seconds = Math.floor(diff % 60e3 / 1000);
        return `${days}d ${hours}h ${minutes}m ${seconds}s`;
    }

    function adHide() {
        clearTimeout(adHideTimer); clearInterval(adTick);
        const el = document.getElementById('ww-album-ad');
        if (el) el.remove();
    }

    function adShow(rel, ms) {
        adHide();
        const { r, day, t } = rel, img = r.image || r.img || r.icon || '';
        const el = document.createElement('a');
        el.id = 'ww-album-ad'; el.className = 'ww-float'; el.href = rootUrl('music/music.html');
        const dateLabel = new Date(t).toLocaleDateString(undefined, { month: 'short', day: 'numeric', timeZone: 'America/New_York' });
        el.innerHTML = `${img ? `<img src="${esc(img)}" alt="">` : ''}<div><strong>New album coming soon</strong><span>${esc(r.name || r.title || '')} · ${esc(dateLabel)}</span><span class="ww-album-ad-count" style="color:#34d399;font-weight:700;font-variant-numeric:tabular-nums">${esc(adCountdownText(t))}</span></div><button type="button" aria-label="Close">✕</button>`;
        el.querySelector('button').addEventListener('click', (e) => {
            e.preventDefault(); e.stopPropagation();
            adSet(AD_CLOSED_KEY, adGet(AD_KEY)); // closed for this showing only; back at the next hourly showing
            adHide();
        });
        document.body.appendChild(el);
        const count = el.querySelector('.ww-album-ad-count');
        adTick = setInterval(() => { count.textContent = adCountdownText(t); }, 1000);
        adHideTimer = setTimeout(adHide, Math.max(0, ms));
    }

    // Decide what to do now, and schedule the next check while the page stays open.
    async function maybeShowAlbumAd() {
        clearTimeout(adTimer);
        if (adExcludedPage()) return;
        const rel = await adFindRelease();
        if (!rel) { adHide(); adTimer = setTimeout(maybeShowAlbumAd, 5 * 60e3); return; }
        const now = Date.now();
        let last = adGet(AD_KEY);
        if (!last || now - last >= AD_EVERY || last > now + 60e3) {
            // 60+ min since the last showing began (or never shown): start a new showing
            last = now; adSet(AD_KEY, last);
            adShow(rel, AD_SHOW);
            adTimer = setTimeout(maybeShowAlbumAd, AD_EVERY + 50);
        } else if (now - last < AD_SHOW) {
            // a showing is still running: show only for the remaining seconds
            if (adGet(AD_CLOSED_KEY) !== last && !document.getElementById('ww-album-ad')) adShow(rel, AD_SHOW - (now - last));
            adTimer = setTimeout(maybeShowAlbumAd, last + AD_EVERY - now + 50);
        } else {
            // between showings: wait for the hour to be up
            adTimer = setTimeout(maybeShowAlbumAd, last + AD_EVERY - now + 50);
        }
    }
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') maybeShowAlbumAd(); });

    // ---------------------------------------------------------------- boot
    async function boot() {
        markMobileGamesPage();
        ensureHead();
        personalizeApp();
        const cached = readCache();
        MENU = cached ? cached.menu : [];
        render();
        // Show the saved menu instantly, then always fetch the latest so row
        // order / group changes in the menu sheet show on the very next page load.
        try {
            const fresh = await fetchMenu();
            if (JSON.stringify(fresh) !== JSON.stringify(MENU)) { MENU = fresh; render(); }
        } catch (e) { console.warn('[ww-shell] menu:', e); }
        await registerSw();
        refreshPushState();
        // give Chrome a moment to offer its one-tap install prompt, then show the banner
        setTimeout(refreshInstallButtons, 2500);
        maybeShowAlbumAd();
        syncPlayfield();
    }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
    else boot();

    window.wwShell = { refreshMenu: async () => { MENU = await fetchMenu(); render(); }, openMenu: openDrawer, togglePush, promptInstall };
})();
