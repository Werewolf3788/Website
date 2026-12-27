/* theHunter: COTW - animals by map + kill tracker for you and your squad.
   Kills are saved in your own game save (Firestore user/{friend_code}/platform/{platform}/game/{game},
   field harvestLog) through the universal page's appState, so they sit with the rest of your
   progress, and your friends' kills come from the squad saves the page already loads.
   The "Friends' kills" feed below shows your kills plus your friends' kills, read from each
   friend's own save (the squad saves Universal.js already loads and watches live with Firestore
   listeners), honouring each friend's "Game & trophy tracking" privacy setting. Nothing is
   written to a shared list. Guests see no kills. */
(function () {
    'use strict';
    var TIERS = [
        ['greatone', '👑 Great One'], ['diamond', '💎 Diamond'], ['gold', '🥇 Gold'],
        ['silver', '🥈 Silver'], ['bronze', '🥉 Bronze']
    ];
    var TIER_LABEL = {};
    TIERS.forEach(function (t) { TIER_LABEL[t[0]] = t[1]; });

    // Trophies the tracker can count from your logged kills, by trophy id in public/games/cotw.json.
    // Name, text and goal are read live from that trophy list, and earned/PSN progress from your synced
    // trophies, so the bars follow the trophy data. unique = count different species.
    var TROPHY_RULES = {
        68: { map: 'Vurhonga Savanna', unique: true }, 75: { map: 'Vurhonga Savanna', unique: true },
        79: { map: 'Vurhonga Savanna', species: ['Springbok'] },
        83: { map: 'Parque Fernando', unique: true }, 89: { map: 'Parque Fernando', unique: true },
        101: { map: 'Yukon Valley Nature Reserve', species: ['Grizzly Bear'] },
        105: { map: 'Cuatro Colinas Game Reserve', unique: true },
        106: { map: 'Cuatro Colinas Game Reserve', unique: true, tier: 'diamond', species: ['Beceite Ibex', 'Gredos Ibex', 'Ronda Ibex', 'Southeastern Spanish Ibex'] },
        117: { map: 'Silver Ridge Peaks', unique: true },
        118: { map: 'Silver Ridge Peaks', species: ['Merriam Turkey'] },
        120: { map: 'Silver Ridge Peaks', species: ['Merriam Turkey'], tier: 'diamond' }
    };

    // Goals for one map, each with live trophy info and your progress: [{id, name, text, need, have, done, rule}]
    function goalsFor(map, list) {
        var A = app() || {};
        var data = (A.gameData && A.gameData.trophies) || [];
        var mine = Object.values(A.trophies || {});
        return Object.keys(TROPHY_RULES).map(function (id) {
            var r = TROPHY_RULES[id];
            if (r.map && r.map !== map) return null;
            var t = data.find(function (x) { return String(x.trophyId) === id; });
            if (!t) return null;
            var hits = (r.map ? list : kills).filter(function (k) {
                return (!r.species || r.species.indexOf(k.species) >= 0) && (!r.tier || k.tier === r.tier);
            });
            var have = r.unique ? new Set(hits.map(function (k) { return k.species; })).size : hits.length;
            var need = Math.max(1, +t.goal || 1);
            var s = mine.find(function (x) { return x && String(x.trophyId) === id; }) || {};
            if (s.progressTarget) have = Math.max(have, +s.progressValue || 0);   // PSN's own count wins when higher
            return { id: id, name: t.name, text: t.description, need: need, have: Math.min(have, need), done: !!s.earned || have >= need, rule: r, hits: hits };
        }).filter(Boolean);
    }

    // Trophies a kill of this species on this map would still move forward.
    function goalsForAnimal(goals, species) {
        return goals.filter(function (g) {
            if (g.done || !g.rule.map) return false;
            if (g.rule.species && g.rule.species.indexOf(species) < 0) return false;
            return !g.rule.unique || !g.hits.some(function (k) { return k.species === species; });
        });
    }

    var MAP_KEY = 'cotw_kt_map';
    var SCRIPT_BASE = document.currentScript ? document.currentScript.src : location.href;
    var $ = function (id) { return document.getElementById(id); };
    var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&' + 'amp;', '<': '&' + 'lt;', '>': '&' + 'gt;', '"': '&' + 'quot;' }[c]; }); };

    var maps = [];     // [{map, animals}]
    var kills = [];    // your own kills: [{id, species, map, tier, date}]
    var app = function () { return window.appState; };

    // Your own kills (from your save) and, separately, each squad member's (from their save).
    // Friends' kills are only ever shown as counts next to yours, never mixed into your list.
    var squad = [];    // [{name, avatar, color, kills}]
    function collectKills() {
        var A = app();
        squad = [];
        if (!A) return [];
        (A.friendsProgress || []).forEach(function (f) {
            if (f && f.hasSave) squad.push({ name: f.name || f.code, avatar: f.avatar || '', color: f.color || '', kills: friendKills(f) });
        });
        return (A.harvestLog || []).filter(function (h) { return h && h.map; })
            .slice().sort(function (a, b) { return String(b.id).localeCompare(String(a.id)); });
    }

    // A friend's kills from the platform save currently on screen (Universal.js f.killLogs).
    function friendKills(f) {
        var plat = window.appState && window.appState.platform;
        var logs = [];
        if (f.killLogs && Object.keys(f.killLogs).length) {
            Object.keys(f.killLogs).forEach(function (k) {
                if (!plat || String(k).split('/').pop() === String(plat)) logs.push(f.killLogs[k]);
            });
        } else logs = [f.save && f.save.harvestLog];
        var seen = {}, out = [];
        logs.forEach(function (log) {
            (Array.isArray(log) ? log : Object.values(log || {})).forEach(function (h) {
                if (!h || !h.map || seen[h.id]) return;
                if (h.id) seen[h.id] = 1;
                out.push(h);
            });
        });
        return out;
    }

    function squadLine(fn) {
        // Each friend is a pill tinted with their primary color, showing their avatar (name only as a hover tooltip)
        return squad.map(function (f) {
            var c = f.color || '#64748b';
            var face = f.avatar ? '<img src="' + esc(f.avatar) + '" alt="">' : '<span class="kt-pill-init">' + esc(String(f.name).charAt(0).toUpperCase()) + '</span>';
            var mine = f.kills.filter(fn);
            // Trophy rank as words (Gold 1, Silver 2...) next to the count, so the rank isn't shown by color alone
            return '<span class="kt-pill" title="' + esc(f.name) + '" style="border-color:' + c + ';background:' + c + '33;">' + face + '<b>' + mine.length + '</b>' + tierChips(countTiers(mine)) + '</span>';
        }).join('');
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
        var goals = goalsFor(map, kills.filter(function (k) { return k.map === map; }));
        $('kt-animals').innerHTML = animalsFor(map).map(function (a) {
            var mine = kills.filter(function (k) { return k.map === map && k.species === a; });
            return '<button type="button" class="kt-animal' + (mine.length ? ' has-kills' : '') + '" data-animal="' + esc(a) + '"><b>' + esc(a) + (mine.length ? ' · ' + mine.length + (mine.length === 1 ? ' kill' : ' kills') : '') + '</b>' +
                goalsForAnimal(goals, a).map(function (g) { return '<span class="kt-trophy">🏆 ' + esc(g.name) + ' ' + g.have + '/' + g.need + '</span>'; }).join('') +
                '<div class="kt-tiers">' + (mine.length ? tierChips(countTiers(mine)) : '<span class="kt-tier">No kills yet</span>') + '</div>' +
                (squad.length ? '<div class="kt-squad">' + squadLine(function (k) { return k.map === map && k.species === a; }) + '</div>' : '') + '</button>';
        }).join('');
    }

    function renderLog() {
        var f = $('kt-map').value;
        var list = kills.filter(function (k) { return k.map === f; });
        $('kt-totals').innerHTML = '<span class="kt-tier t-diamond">Your total on this map: ' + list.length + '</span>' + tierChips(countTiers(list), true) +
            (squad.length ? '<div class="kt-squad" style="flex-basis:100%;">Squad on this map: ' + squadLine(function (k) { return k.map === f; }) + '</div>' : '');
        $('kt-list').innerHTML = list.length ? list.map(function (k) {
            return '<li><span class="kt-tier t-' + esc(k.tier) + '">' + esc(TIER_LABEL[k.tier] || k.tier) + '</span>' +
                '<b>' + esc(k.species) + '</b>' +
                '<span class="kt-meta">' + (k.date ? esc(String(k.date).split(',')[0]) : '') + '</span>' +
                '<button type="button" class="kt-del" data-id="' + esc(k.id) + '" aria-label="Delete this kill">✕</button>' +
                '</li>';
        }).join('') : '<li>No kills logged yet.</li>';
    }

    function render() {
        if (!$('kt-list')) return;
        kills = collectKills();
        var A = app();
        $('kt-status').textContent = A && A.currentUser
            ? 'Kills save to your own game progress. Squad members only see your counts, and you see theirs.'
            : 'Sign in to save your kills and see your squad\'s.';
        renderAnimals(); renderLog();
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
        .kt-trophy { display: block; font-size: 0.72rem; font-weight: 800; color: #fde047; margin: 2px 0 4px; }
        .kt-tier.t-bronze { background: #cd7f32; color: #111; }
        .kt-tier.t-silver { background: #c0c0c0; color: #111; }
        .kt-tier.t-gold { background: #ffd700; color: #111; }
        .kt-tier.t-diamond { background: #2563eb; color: #fff; }
        .kt-tier.t-greatone { background: linear-gradient(135deg, #f4f4f2, #cfd3d6); color: #111; }
        .kt-log { list-style: none; display: flex; flex-direction: column; gap: 8px; }
        .kt-log li { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; background: #0f172a; border: 1px solid rgba(255,255,255,0.08); border-radius: 8px; padding: 8px 12px; }
        .kt-log .kt-meta { color: var(--text-muted, #94a3b8); font-size: 0.8rem; margin-left: auto; }
        .kt-squad { margin-top: 6px; font-size: 0.75rem; color: var(--text-muted, #94a3b8); display: flex; flex-wrap: wrap; align-items: center; gap: 4px; }
        .kt-pill { display: inline-flex; flex-wrap: wrap; align-items: center; gap: 4px; padding: 2px 8px 2px 2px; border: 2px solid; border-radius: 999px; color: #fff; font-size: 0.75rem; }
        .kt-pill .kt-tier { font-size: 0.65rem; padding: 1px 6px; }
        .kt-pill img, .kt-pill-init { width: 20px; height: 20px; border-radius: 50%; object-fit: cover; }
        .kt-pill-init { display: inline-flex; align-items: center; justify-content: center; background: #1e293b; font-weight: 800; font-size: 0.7rem; }
        .kt-del { background: transparent; border: 1px solid rgba(255,255,255,0.2); color: #f87171; border-radius: 6px; min-width: 36px; min-height: 36px; cursor: pointer; }
        .kt-card .grind-input-label { font-size: 0.8rem; color: #94a3b8; font-weight: 700; margin-bottom: 6px; display: block; }
        .kt-card .grind-input, .kt-card .grind-select { width: 100%; min-height: 44px; background: #1e293b; border: 1px solid rgba(255,255,255,0.15); border-radius: 8px; color: #fff; font-size: 16px; font-weight: 600; padding: 8px 12px; }
        /* iPhone Safari painted these selects white with white text: force dark background + light text */
        .kt-card select.grind-select { -webkit-appearance: none; appearance: none; background-color: #1e293b !important; color: #ffffff !important; color-scheme: dark;
            background-image: linear-gradient(45deg, transparent 50%, #fff 50%), linear-gradient(135deg, #fff 50%, transparent 50%);
            background-size: 6px 6px, 6px 6px; background-position: calc(100% - 18px) 50%, calc(100% - 12px) 50%; background-repeat: no-repeat; padding-right: 34px; }
        .kt-card select.grind-select option { background-color: #1e293b; color: #ffffff; }
        .kt-group-head { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; margin: 18px 0 8px; }
        .kt-group-head h3 { margin: 0; margin-right: auto; }
        .kt-group-head label { display: inline-flex; align-items: center; gap: 6px; font-size: 0.8rem; color: #94a3b8; font-weight: 700; }
        .kt-group-head select { min-height: 40px; width: auto; }
        .kt-live { font-size: 0.72rem; font-weight: 800; color: #22c55e; }
        .kt-log li.kt-mine { border-color: var(--user-theme-accent, #ff5500); }
        .kt-card .log-harvest-btn { min-height: 48px; width: 100%; background: var(--user-theme-accent, #ff5500); color: #fff; border: none; border-radius: 10px; font-size: 1rem; font-weight: 900; cursor: pointer; }
`;
    var HTML = `
<section class="kt-card" aria-labelledby="kt-title">
    <h2 id="kt-title">Kill Tracker</h2>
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
        <button type="submit" class="log-harvest-btn">Log Kill</button>
    </form>
    <h3 style="margin:18px 0 8px;">Animals on this map</h3>
    <p class="kt-note">Tap an animal to pick it in the form above.</p>
    <div id="kt-animals" class="kt-animals"></div>
    <h3 style="margin:18px 0 8px;">Your kills on this map</h3>
    <div id="kt-totals" class="kt-tiers" style="margin-bottom:12px;"></div>
    <ul id="kt-list" class="kt-log"></ul>
    <div class="kt-group-head">
        <h3>👥 Friends' kills <span id="kt-group-live" class="kt-live"></span></h3>
        <label>Show
            <select id="kt-group-filter" class="grind-select">
                <option value="map">This map</option>
                <option value="all">All maps</option>
            </select></label>
    </div>
    <p id="kt-group-status" class="kt-note" role="status" aria-live="polite">Loading group kills…</p>
    <ul id="kt-group-list" class="kt-log"></ul>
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
        if (!host.hasAttribute('data-universal')) {
            host.innerHTML = '<p style="margin:0 0 24px;"><a href="all?game=cotw" style="color:var(--user-theme-accent);font-weight:800;">Open the COTW kill tracker on the game page →</a> (kills save with your game progress there)</p>';
            return;
        }
        // Universal page: build and subscribe only once COTW is actually selected
        var sync = function (key) {
            shownGame = key;
            var on = isCotwGame(key);
            host.hidden = !on;
            if (on) build(host);
        };
        window.addEventListener('ww-game', function (e) { sync(e.detail); });
        sync(currentGameKey());
    }

    // ---- Friends' kills: you + your friends, from the saves the page already loads (friends only) ----
    function killTime(h) {
        var id = String(h.id || '');
        var m = /^h(\d+)$/.exec(id);
        if (m) return +m[1];
        var d = Date.parse(h.date || '');
        return isNaN(d) ? 0 : d;
    }

    function killRows(log, hunter, mine) {
        var list = Array.isArray(log) ? log : Object.values(log || {});
        return list.filter(function (h) { return h && h.map; }).map(function (h) {
            return { id: h.id, animal: h.species, map: h.map, tier: h.tier, hunter: hunter, mine: mine, at: killTime(h), date: h.date };
        });
    }

    function renderGroup() {
        if (!$('kt-group-list')) return;
        var A = app();
        var f = $('kt-group-filter').value;
        var map = $('kt-map').value;
        var st = $('kt-group-status'), live = $('kt-group-live');
        var signedIn = !!(A && A.currentUser);
        if (!signedIn) {
            live.textContent = '';
            st.textContent = 'Sign in to see your friends\' kills.';
            $('kt-group-list').innerHTML = '';
            return;
        }
        live.textContent = '\u25cf LIVE';
        var rows = killRows(A.harvestLog, 'You', true);
        var fp = A.friendsProgress || [];
        (Array.isArray(fp) ? fp : Object.values(fp)).forEach(function (fr) {
            // hidden = this friend set "Game & trophy tracking" to No One, or Close friends only and you are not one
            if (!fr || fr.hidden || !fr.save) return;
            rows = rows.concat(killRows(friendKills(fr), fr.name || fr.code, false));
        });
        var list = rows.filter(function (k) { return f === 'all' || k.map === map; })
            .sort(function (a, b) { return (b.at || 0) - (a.at || 0); });
        st.textContent = (list.length ? list.length + (list.length === 1 ? ' kill' : ' kills') + (f === 'all' ? ' from you and your friends on all maps. ' : ' from you and your friends on ' + map + '. ') : (f === 'all' ? 'No kills from you or your friends yet. ' : 'No kills from you or your friends on ' + map + ' yet. ')) +
            'Only you and your friends can see these. Friends who set their tracking to No One are not shown.';
        $('kt-group-list').innerHTML = list.length ? list.map(function (k) {
            var when = k.at ? new Date(k.at).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : (k.date ? String(k.date).split(',')[0] : '');
            return '<li' + (k.mine ? ' class="kt-mine"' : '') + '><span class="kt-tier t-' + esc(k.tier) + '">' + esc(TIER_LABEL[k.tier] || k.tier) + '</span>' +
                '<b>' + esc(k.animal) + '</b>' +
                (f === 'all' ? '<span class="kt-tier">' + esc(k.map) + '</span>' : '') +
                '<span class="kt-meta">' + esc(k.hunter || 'Friend') + (when ? ' \u00b7 ' + esc(when) : '') + '</span>' +
                '</li>';
        }).join('') : '<li>Nothing here yet.</li>';
    }

    // One-time move of kills logged on 2026-12-09 into the old shared list (RTDB site/cotw_kills,
    // before PR 128) into your own save. Only kills you logged (same uid) are copied, ids keep them from doubling.
    // shortcut: "done" is remembered per browser, so a copied kill you delete may come back on another device.
    var importing = false, shownGame = '';
    function importOldKills() {
        var A = app(), u = A && A.currentUser;
        var key = A && A.saveKey && A.saveKey();
        if (importing || !u || !u.uid || !firebase.database || !isCotwGame(shownGame) || A._loadedKey !== key) return;
        var flag = 'cotw_kt_imported_' + u.uid;
        try { if (localStorage.getItem(flag)) return; } catch (e) {}
        importing = true;
        firebase.database().ref('site/cotw_kills').orderByChild('uid').equalTo(u.uid).once('value').then(function (snap) {
            if (!isCotwGame(shownGame) || A.saveKey() !== key || A._loadedKey !== key) return;   // switched game meanwhile: next visit
            var have = new Set((A.harvestLog || []).map(function (h) { return h && h.id; }));
            var add = [];
            snap.forEach(function (c) {
                var k = c.val() || {}, id = 'rtdb_' + c.key;
                if (k.uid !== u.uid || !k.map || !k.animal || have.has(id)) return;
                add.push({ id: id, species: k.animal, map: k.map, tier: k.tier || '', credits: 0, xp: 0, taxidermy: false,
                    date: k.at ? new Date(k.at).toLocaleString() : '' });
            });
            if (!add.length) { try { localStorage.setItem(flag, '1'); } catch (e) {} return; }
            A.harvestLog.push.apply(A.harvestLog, add);
            A.applyStateToUI();
            A._saveLabel = 'Brought back ' + add.length + ' earlier kill' + (add.length > 1 ? 's' : '');
            return Promise.resolve(A.saveProgress(['harvestLog'])).then(function (ok) {   // save only the kill list
                if (ok !== false) try { localStorage.setItem(flag, '1'); } catch (e) {}   // this branch's saveProgress returns nothing
            });
        }).catch(function (e) {
            console.warn('[COTW] old kill list not readable:', e && e.message);   // rule not published yet: try again next visit
        }).then(function () { importing = false; });
    }

    var started = false;
    async function build(host) {
        if (started) return render();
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
            render(); renderGroup();
        };
        $('kt-group-filter').onchange = renderGroup;
        $('kt-animals').onclick = function (ev) {
            var b = ev.target.closest('.kt-animal');
            if (b) { $('kt-animal').value = b.dataset.animal; $('kt-tier').focus(); }
        };
        render();

        window.addEventListener('ww-state', function () { render(); renderGroup(); importOldKills(); });
        importOldKills();   // fired by Universal.js whenever your save or a friend's changes

        $('kt-form').onsubmit = function (ev) {
            ev.preventDefault();
            var A = app();
            if (!A || !A.currentUser) {
                if (window.WWAuth) WWAuth.signIn(); else alert('Sign in to log a kill.');
                return;
            }
            if (A._loadedKey !== A.saveKey()) {   // saveProgress refuses to write until your save is read back
                $('kt-status').textContent = 'Your saved progress is still loading. Try again in a moment.';
                return;
            }
            var logged = {
                id: 'h' + Date.now(), species: $('kt-animal').value, map: $('kt-map').value, tier: $('kt-tier').value,
                credits: 0, xp: 0, taxidermy: false,
                gameDay: A.wallet && A.wallet.gameDay, gameTime: A.wallet && A.wallet.gameTime, date: new Date().toLocaleString()
            };
            A.harvestLog.push(logged);
            A.applyStateToUI();
            var what = $('kt-animal').value + ($('kt-tier').value ? ' (' + $('kt-tier').value + ')' : '') + ' on ' + $('kt-map').value;
            $('kt-status').textContent = '✓ Added ' + what + ' to your kill log.';
            A._saveLabel = 'Logged ' + what;   // the save pop-up reads "✓ Logged … · Saved" (or "Not saved")
            // The button itself shows the save: dark "Saving…", then "✓ Saved" (or "⚠ Not saved"), then back.
            var btn = this.querySelector('button[type=submit]');
            btn.disabled = true; btn.textContent = 'Saving…'; btn.style.filter = 'brightness(.55)';
            Promise.resolve(A.saveProgress(['harvestLog'])).then(function (ok) {   // save only the kill list
                btn.textContent = ok === false ? '⚠ Not saved' : '✓ Saved';
                btn.style.filter = ''; btn.style.background = ok === false ? '#ef4444' : '#22c55e';
                setTimeout(function () { btn.disabled = false; btn.textContent = 'Log Kill'; btn.style.background = ''; }, 2000);
            });
        };

        $('kt-list').onclick = function (ev) {
            var b = ev.target.closest('.kt-del');
            if (b && confirm('Delete this kill?')) {
                var A = app() || {};
                // deleteHarvest saves the whole game; make this one delete save only the kill list.
                var origSave = A.saveProgress, restore = function () { if (A.saveProgress !== origSave) A.saveProgress = origSave; };
                if (typeof origSave === 'function') {
                    A.saveProgress = function () { restore(); return origSave.call(this, ['harvestLog']); };
                }
                try { A.deleteHarvest(b.dataset.id); } finally { restore(); }
            }
        };
    }

    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
    else start();
})();
