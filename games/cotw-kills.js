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

    async function start() {
        try {
            maps = await fetch('./data/cotw_maps.json').then(function (r) { return r.json(); });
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
