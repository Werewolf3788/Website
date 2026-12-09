/* theHunter: COTW - animals by map + group kill tracker.
   Kills live in the Realtime Database at site/cotw_kills, so everyone sees the same list.
   Anyone can read; signing in is needed to log a kill, and you can only delete your own. */
(function () {
    'use strict';
    var SDK = 'https://www.gstatic.com/firebasejs/8.10.1/';
    var CFG = {
        apiKey: 'AIzaSyDeuNBGHcwU4rFyOcsfGxLHjmEdpADacmc',
        authDomain: 'entertainment-71888.firebaseapp.com',
        databaseURL: 'https://entertainment-71888-default-rtdb.firebaseio.com',
        projectId: 'entertainment-71888',
        storageBucket: 'entertainment-71888.firebasestorage.app',
        messagingSenderId: '660524340277',
        appId: '1:660524340277:web:ef8f4ed04fa985a4f88d7c'
    };
    var TIERS = [
        ['greatone', '👑 Great One'], ['diamond', '💎 Diamond'], ['gold', '🥇 Gold'],
        ['silver', '🥈 Silver'], ['bronze', '🥉 Bronze']
    ];
    var TIER_LABEL = {};
    TIERS.forEach(function (t) { TIER_LABEL[t[0]] = t[1]; });

    var MAP_KEY = 'cotw_kt_map';
    var SCRIPT_BASE = document.currentScript ? document.currentScript.src : location.href;
    var $ = function (id) { return document.getElementById(id); };
    var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); };

    var maps = [];     // [{map, animals}]
    var kills = [];    // [{id, animal, map, tier, hunter, uid, at}]
    var db = null, auth = null;

    function loadScript(src) {
        return new Promise(function (resolve, reject) {
            var s = document.createElement('script');
            s.src = src; s.onload = resolve; s.onerror = function () { reject(new Error('load failed: ' + src)); };
            document.head.appendChild(s);
        });
    }

    async function ensureFirebase() {
        if (!window.firebase) await loadScript(SDK + 'firebase-app.js');
        if (!firebase.auth) await loadScript(SDK + 'firebase-auth.js');
        if (!firebase.database) await loadScript(SDK + 'firebase-database.js');
        var app = (firebase.apps || []).find(function (a) { return a.options && a.options.apiKey === CFG.apiKey; });
        if (!app) app = firebase.apps.length ? firebase.initializeApp(CFG, 'cotw-kills') : firebase.initializeApp(CFG);
        db = firebase.database(app);
        auth = firebase.auth(app);
    }

    function fillSelect(sel, values, keep) {
        var cur = sel.value;
        sel.innerHTML = (keep || '') + values.map(function (v) { return '<option>' + esc(v) + '</option>'; }).join('');
        if (cur && values.indexOf(cur) >= 0) sel.value = cur;
    }

    function animalsFor(map) {
        var m = maps.find(function (x) { return x.map === map; });
        return m ? m.animals : [];
    }

    function countTiers(list) {
        var c = {};
        list.forEach(function (k) { c[k.tier] = (c[k.tier] || 0) + 1; });
        return c;
    }

    function tierChips(c, showZero) {
        return TIERS.filter(function (t) { return showZero || c[t[0]]; }).map(function (t) {
            return '<span class="kt-tier' + (c[t[0]] ? ' t-' + t[0] : '') + '">' + t[1] + ' ' + (c[t[0]] || 0) + '</span>';
        }).join('');
    }

    function renderAnimals() {
        var map = $('kt-map').value;
        $('kt-animals').innerHTML = animalsFor(map).map(function (a) {
            var mine = kills.filter(function (k) { return k.map === map && k.animal === a; });
            return '<button type="button" class="kt-animal' + (mine.length ? ' has-kills' : '') + '" data-animal="' + esc(a) + '"><b>' + esc(a) + (mine.length ? ' · ' + mine.length + (mine.length === 1 ? ' kill' : ' kills') : '') + '</b>' +
                '<div class="kt-tiers">' + (mine.length ? tierChips(countTiers(mine)) : '<span class="kt-tier">No kills yet</span>') + '</div></button>';
        }).join('');
    }

    function renderLog() {
        var f = $('kt-map').value;
        var list = kills.filter(function (k) { return k.map === f; });
        $('kt-totals').innerHTML = '<span class="kt-tier t-diamond">Total on this map: ' + list.length + '</span>' + tierChips(countTiers(list), true);
        var uid = auth && auth.currentUser ? auth.currentUser.uid : null;
        $('kt-list').innerHTML = list.length ? list.map(function (k) {
            return '<li><span class="kt-tier t-' + esc(k.tier) + '">' + esc(TIER_LABEL[k.tier] || k.tier) + '</span>' +
                '<b>' + esc(k.animal) + '</b><span>' + esc(k.map) + '</span>' +
                '<span class="kt-meta">' + esc(k.hunter) + ' · ' + new Date(k.at).toLocaleDateString() + '</span>' +
                (k.uid === uid ? '<button type="button" class="kt-del" data-id="' + esc(k.id) + '" aria-label="Delete this kill">✕</button>' : '') +
                '</li>';
        }).join('') : '<li>No kills logged yet.</li>';
    }

    function render() { renderAnimals(); renderLog(); }

    function setStatus() {
        var u = auth && auth.currentUser;
        $('kt-status').textContent = u
            ? 'Kills you log are saved for the whole group. You can delete only the ones you logged.'
            : 'Everyone can see the group\'s kills. Sign in to log your own.';
        if (u && !$('kt-hunter').value) $('kt-hunter').value = (u.displayName || (u.email || '').split('@')[0] || '').slice(0, 40);
    }

    var CSS = `
        /* Map animals + shared kill tracker */
        .kt-card { background: var(--card-bg, #131d31); border: 1px solid var(--user-theme-border, rgba(255,85,0,0.35)); border-radius: 14px; padding: 20px; margin-bottom: 24px; }
        .kt-card h2 { color: var(--user-theme-accent); margin-bottom: 6px; }
        .kt-note { color: var(--text-muted, #94a3b8); font-size: 0.85rem; margin-bottom: 14px; }
        .kt-row { display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: 12px; align-items: end; margin-bottom: 14px; }
        .kt-animals { display: grid; grid-template-columns: repeat(auto-fill, minmax(220px, 1fr)); gap: 10px; }
        .kt-animal { cursor: pointer; text-align: left; color: inherit; font: inherit; background: #0f172a; border: 1px solid rgba(255,255,255,0.1); border-radius: 10px; padding: 10px 12px; }
        .kt-animal.has-kills { border-color: var(--user-theme-accent); }
        .kt-animal b { display: block; margin-bottom: 6px; }
        .kt-tiers { display: flex; flex-wrap: wrap; gap: 4px; }
        .kt-tier { font-size: 0.72rem; font-weight: 800; padding: 2px 7px; border-radius: 10px; background: #1e293b; color: var(--text-muted, #94a3b8); }
        .kt-tier.t-bronze { background: #b45309; color: #fff; }
        .kt-tier.t-silver { background: #64748b; color: #fff; }
        .kt-tier.t-gold { background: #d97706; color: #fff; }
        .kt-tier.t-diamond { background: #0ea5e9; color: #fff; }
        .kt-tier.t-greatone { background: #a855f7; color: #fff; }
        .kt-log { list-style: none; display: flex; flex-direction: column; gap: 8px; }
        .kt-log li { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; background: #0f172a; border: 1px solid rgba(255,255,255,0.08); border-radius: 8px; padding: 8px 12px; }
        .kt-log .kt-meta { color: var(--text-muted, #94a3b8); font-size: 0.8rem; margin-left: auto; }
        .kt-del { background: transparent; border: 1px solid rgba(255,255,255,0.2); color: #f87171; border-radius: 6px; min-width: 36px; min-height: 36px; cursor: pointer; }
        .kt-card .grind-input-label { font-size: 0.8rem; color: #94a3b8; font-weight: 700; margin-bottom: 6px; display: block; }
        .kt-card .grind-input, .kt-card .grind-select { width: 100%; min-height: 44px; background: #1e293b; border: 1px solid rgba(255,255,255,0.15); border-radius: 8px; color: #fff; font-size: 16px; font-weight: 600; padding: 8px 12px; }
        .kt-card .log-harvest-btn { min-height: 48px; width: 100%; background: var(--user-theme-accent, #ff5500); color: #fff; border: none; border-radius: 10px; font-size: 1rem; font-weight: 900; cursor: pointer; }
`;
    var HTML = `
<section class="kt-card" aria-labelledby="kt-title">
    <h2 id="kt-title">Group Kill Tracker</h2>
    <p id="kt-status" class="kt-note" role="status" aria-live="polite">Loading kills…</p>
    <div class="kt-row">
        <label><span class="grind-input-label">Map you're hunting on</span>
            <select id="kt-map" class="grind-select"></select></label>
    </div>
    <form id="kt-form" class="kt-row">
        <label><span class="grind-input-label">Animal</span>
            <select id="kt-animal" class="grind-select" required></select></label>
        <label><span class="grind-input-label">Trophy</span>
            <select id="kt-tier" class="grind-select" required>
                <option value="bronze">🥉 Bronze</option>
                <option value="silver">🥈 Silver</option>
                <option value="gold">🥇 Gold</option>
                <option value="diamond">💎 Diamond</option>
                <option value="greatone">👑 Great One</option>
            </select></label>
        <label><span class="grind-input-label">Hunter</span>
            <input id="kt-hunter" class="grind-input" maxlength="40" required placeholder="Your name"></label>
        <button type="submit" class="log-harvest-btn">Log Kill</button>
    </form>
    <h3 style="margin:18px 0 8px;">Animals on this map</h3>
    <p class="kt-note">Tap an animal to pick it in the form above.</p>
    <div id="kt-animals" class="kt-animals"></div>
    <h3 style="margin:18px 0 8px;">Kills on this map</h3>
    <div id="kt-totals" class="kt-tiers" style="margin-bottom:12px;"></div>
    <ul id="kt-list" class="kt-log"></ul>
</section>
`;

    // The universal game page (all.html) shows this only while theHunter: COTW is the selected game.
    function isCotwGame(key) { return /^(cotw|thehunter|thehuntercotw|npwr13211_00)$/.test(String(key || '').toLowerCase()); }
    function currentGameKey() {
        var q = new URLSearchParams(location.search);
        var root = document.getElementById('app-root');
        return q.get('game') || q.get('id') || (root && root.getAttribute('data-game')) || '';
    }

    function start() {
        var host = $('cotw-kills-host');
        if (!host) return;
        if (!host.hasAttribute('data-universal')) return build(host);
        // Universal page: build and subscribe only once COTW is actually selected
        var sync = function (key) {
            var on = isCotwGame(key);
            host.hidden = !on;
            if (on) build(host);
        };
        window.addEventListener('ww-game', function (e) { sync(e.detail); });
        sync(currentGameKey());
    }

    var started = false;
    async function build(host) {
        if (started) return;
        started = true;
        var st = document.createElement('style'); st.textContent = CSS; document.head.appendChild(st);
        host.innerHTML = HTML;
        try {
            maps = await fetch(new URL('data/cotw_maps.json', SCRIPT_BASE)).then(function (r) { return r.json(); });
        } catch (e) {
            $('kt-status').textContent = 'Could not load the map list.';
            return;
        }
        var names = maps.map(function (m) { return m.map; });
        fillSelect($('kt-map'), names);
        // Remember the map you're on (this browser only; the kills themselves are shared)
        try { var last = localStorage.getItem(MAP_KEY); if (names.indexOf(last) >= 0) $('kt-map').value = last; } catch (e) {}
        fillSelect($('kt-animal'), animalsFor($('kt-map').value));
        $('kt-map').onchange = function () {
            try { localStorage.setItem(MAP_KEY, this.value); } catch (e) {}
            fillSelect($('kt-animal'), animalsFor(this.value));
            render();
        };
        $('kt-animals').onclick = function (ev) {
            var b = ev.target.closest('.kt-animal');
            if (b) { $('kt-animal').value = b.dataset.animal; $('kt-tier').focus(); }
        };
        render();

        try { await ensureFirebase(); } catch (e) {
            $('kt-status').textContent = 'Could not reach the kill database.';
            return;
        }
        auth.onAuthStateChanged(function () { setStatus(); renderLog(); });
        db.ref('site/cotw_kills').on('value', function (snap) {
            var v = snap.val() || {};
            kills = Object.keys(v).map(function (id) { var k = v[id]; k.id = id; return k; })
                .sort(function (a, b) { return b.at - a.at; });
            render();
        }, function (e) {
            $('kt-status').textContent = 'Could not load kills: ' + e.message;
        });

        $('kt-form').onsubmit = async function (ev) {
            ev.preventDefault();
            var u = auth.currentUser;
            if (!u) {
                if (window.WWAuth) WWAuth.signIn(); else alert('Sign in to log a kill.');
                return;
            }
            var hunter = $('kt-hunter').value.trim().slice(0, 40);
            if (!hunter) return;
            try {
                await db.ref('site/cotw_kills').push({
                    animal: $('kt-animal').value, map: $('kt-map').value, tier: $('kt-tier').value,
                    hunter: hunter, uid: u.uid, at: firebase.database.ServerValue.TIMESTAMP
                });
            } catch (e) { alert('Could not save the kill: ' + e.message); }
        };

        $('kt-list').onclick = async function (ev) {
            var b = ev.target.closest('.kt-del');
            if (!b || !confirm('Delete this kill?')) return;
            try { await db.ref('site/cotw_kills/' + b.dataset.id).remove(); }
            catch (e) { alert('Could not delete: ' + e.message); }
        };
    }

    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
    else start();
})();
