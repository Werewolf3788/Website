/* Wildlands Players page boot: sign-in, platform tabs, you + friends on one platform. */
(function () {
    'use strict';
    const P = window.WWWildlandsPlayers;
    const GS = window.WWWildlandsGunsmith;
    const SCORE = window.WWTrackScore;
    const firebaseConfig = {
        apiKey: 'AIzaSyDeuNBGHcwU4rFyOcsfGxLHjmEdpADacmc',
        authDomain: 'entertainment-71888.firebaseapp.com',
        databaseURL: 'https://entertainment-71888-default-rtdb.firebaseio.com',
        projectId: 'entertainment-71888',
        storageBucket: 'entertainment-71888.firebasestorage.app',
        messagingSenderId: '660524340277',
        appId: '1:660524340277:web:ef8f4ed04fa985a4f88d7c'
    };
    if (!firebase.apps.length) firebase.initializeApp(firebaseConfig);
    const auth = firebase.auth();
    const rtdb = firebase.database();
    const firestore = firebase.firestore();

    const state = {
        catalog: null,
        platform: 'ps',
        filter: 'squad',
        q: '',
        compareIds: [],
        players: [],
        me: null
    };

    const $ = (id) => document.getElementById(id);
    function setStatus(msg) { const el = $('statusLine'); if (el) el.textContent = msg; }
    function emailKey(email) {
        return String(email || '').trim().toLowerCase().replace(/@/g, '_at_').replace(/\./g, '_');
    }
    function pickAvatar() {
        for (let i = 0; i < arguments.length; i++) {
            const s = String(arguments[i] || '').trim();
            if (!s) continue;
            const u = s.indexOf('//') === 0 ? 'https:' + s : s.replace(/^http:\/\//i, 'https://');
            if (/^(https:\/\/|data:image\/|\/)/i.test(u)) return u;
        }
        return '';
    }
    async function loadCatalog() {
        const urls = ['../public/games/wildlands.json', '/public/games/wildlands.json'];
        for (const u of urls) {
            try {
                const r = await fetch(u, { cache: 'force-cache' });
                if (r.ok) return await r.json();
            } catch (e) {}
        }
        try {
            const data = (await rtdb.ref('/platforms/games/wildlands').once('value')).val();
            if (data) return data;
        } catch (e) {}
        return null;
    }
    async function readSave(code, platform) {
        const plat = P.normalizePlatformKey(platform);
        if (!code || !plat) return null;
        try {
            const doc = await firestore.collection('user').doc(String(code).toUpperCase())
                .collection('platform').doc(plat).collection('game').doc('wildlands').get();
            return doc.exists ? doc.data() : null;
        } catch (e) {
            console.warn('[Wildlands players] save read failed', code, plat, e && e.message);
            return null;
        }
    }
    async function ownerKeyOfCode(code) {
        const tries = [...new Set([String(code || '').trim(), String(code || '').trim().toUpperCase()].filter(Boolean))];
        for (const c of tries) {
            try {
                const raw = (await rtdb.ref('/accounts/friend_codes/' + c).once('value')).val();
                if (typeof raw === 'string' && raw) return raw;
                if (raw && typeof raw === 'object' && raw.key) return raw.key;
            } catch (e) {}
        }
        for (const c of tries) {
            try {
                const q = (await rtdb.ref('/users').orderByChild('friend_code').equalTo(c).limitToFirst(1).once('value')).val();
                if (q) return Object.keys(q)[0];
            } catch (e) {}
        }
        return null;
    }
    function renderTabs() {
        const host = $('platformTabs');
        host.innerHTML = P.PLATFORMS.map(p =>
            `<button type="button" role="tab" data-plat="${p.id}" class="${state.platform === p.id ? 'on' : ''}">${p.label}</button>`
        ).join('');
    }
    function visiblePlayers() {
        let list = P.playersOnPlatform(state.players, state.platform);
        if (state.filter === 'squad') list = list.filter(p => p.isSelf || p.isFriend);
        list = list.filter(p => P.matchesQuery(p, state.q));
        return P.sortSquad(list);
    }
    function paint() {
        renderTabs();
        const list = visiblePlayers();
        const you = list.filter(p => p.isSelf);
        const friends = list.filter(p => p.isFriend && !p.isSelf);
        const others = list.filter(p => !p.isSelf && !p.isFriend);
        const compare = list.filter(p => state.compareIds.indexOf(p.code) >= 0);
        $('compareHost').innerHTML = P.compareHtml(compare.length >= 2 ? compare : list.filter(p => p.save && !p.hidden).slice(0, 4), state.catalog, GS);
        const squadForTier = list.filter(p => p.save && !p.hidden && (p.isSelf || p.isFriend || state.filter === 'all'));
        $('squadTierHost').innerHTML = P.squadTierHtml(squadForTier, window.WWWildlandsTier);
        const squad = you.concat(friends);
        $('youHost').innerHTML = `<div class="section-label">You and friends on ${P.platformLabel(state.platform)}</div>` +
            (squad.length
                ? `<div class="wl-pl-grid">${squad.map(p => P.playerCardHtml(p, state.catalog, GS, { trackScore: SCORE, compareIds: state.compareIds })).join('')}</div>`
                : `<p class="mute">Sign in to see your Wildlands stats next to your friends.</p>`);
        $('friendsHost').innerHTML = (!state.me || friends.length) ? '' : `<p class="mute">No friends with a visible Wildlands save on ${P.platformLabel(state.platform)}.</p>`;
        $('othersHost').innerHTML = state.filter === 'all'
            ? (`<div class="section-label">Other players on ${P.platformLabel(state.platform)}</div>` +
                (others.length
                    ? `<div class="wl-pl-grid">${others.map(p => P.playerCardHtml(p, state.catalog, GS, { trackScore: SCORE, compareIds: state.compareIds })).join('')}</div>`
                    : `<p class="mute">No other public players on this platform.</p>`))
            : '';
        setStatus(list.length + ' player' + (list.length === 1 ? '' : 's') + ' on ' + P.platformLabel(state.platform) + '. Saves from other platforms stay hidden.');
        if (GS && GS.ensureStyles) GS.ensureStyles();
    }
    async function buildPlayer(opts) {
        const platform = state.platform;
        const profile = opts.profile || {};
        const code = String(opts.code || '').toUpperCase();
        const allowed = P.canSeeTracking({
            isSelf: !!opts.isSelf,
            isFriend: !!opts.isFriend,
            isCloseFriend: !!opts.isCloseFriend,
            scope: profile.tracking_scope || 'friends'
        });
        const player = {
            code,
            name: profile.username || profile.display_name || opts.name || code,
            avatar: pickAvatar(profile.avatar_url, profile.photoURL, profile.photo_url, profile.avatar, opts.avatar),
            platform,
            isSelf: !!opts.isSelf,
            isFriend: !!opts.isFriend,
            gamertag: P.gamertagFor(profile, platform),
            hidden: allowed ? false : (profile.tracking_scope || 'friends'),
            save: null,
            summary: null
        };
        if (!allowed) return player;
        const save = await readSave(code, platform);
        player.save = save;
        if (save) player.summary = P.summarizeSave(save, state.catalog, SCORE, GS, platform);
        return player;
    }
    async function loadPlayers(user) {
        state.players = [];
        if (!user || !user.email) {
            setStatus('Sign in to see your Wildlands stats and your friends on this platform.');
            paint();
            return;
        }
        const key = emailKey(user.email);
        const meProf = (await rtdb.ref('/users/' + key).once('value')).val() || {};
        state.me = meProf;
        const myCode = String(meProf.friend_code || '').toUpperCase();
        if (!state._platformPicked) {
            state.platform = P.defaultPlatform({
                urlPlatform: new URLSearchParams(location.search).get('platform'),
                primaryPlatform: meProf.primary_platform,
                storedPlatform: ''
            });
        }
        setStatus('Loading your save and friends on ' + P.platformLabel(state.platform) + '…');
        const friendsMap = meProf.friends || {};
        const friendCodes = Object.keys(friendsMap).map(k => String((friendsMap[k] && friendsMap[k].friend_code) || k).toUpperCase());
        const players = [];
        if (myCode) {
            players.push(await buildPlayer({
                code: myCode, profile: meProf, isSelf: true, isFriend: false, name: meProf.username || user.displayName
            }));
        }
        for (const code of friendCodes) {
            const fObj = friendsMap[code] || friendsMap[Object.keys(friendsMap).find(k => String((friendsMap[k] && friendsMap[k].friend_code) || k).toUpperCase() === code)] || {};
            let userKey = null, profile = {};
            try { userKey = await ownerKeyOfCode(code); } catch (e) {}
            if (userKey) { try { profile = (await rtdb.ref('/users/' + userKey).once('value')).val() || {}; } catch (e) {} }
            let close = false;
            if ((profile.tracking_scope || 'friends') === 'close' && userKey && myCode) {
                try { close = (await rtdb.ref('/users/' + userKey + '/friends/' + myCode + '/close_friend').once('value')).val() === true; } catch (e) {}
            }
            players.push(await buildPlayer({
                code, profile, isSelf: false, isFriend: true, isCloseFriend: close,
                name: fObj.username || code, avatar: fObj.avatar_url
            }));
        }
        if (state.filter === 'all') {
            try {
                const users = (await rtdb.ref('/users').once('value')).val() || {};
                const seen = new Set(players.map(p => p.code));
                for (const uKey of Object.keys(users)) {
                    const profile = users[uKey] || {};
                    const code = String(profile.friend_code || '').toUpperCase();
                    if (!code || seen.has(code)) continue;
                    if ((profile.tracking_scope || 'friends') !== 'public') continue;
                    seen.add(code);
                    players.push(await buildPlayer({ code, profile, isSelf: false, isFriend: false }));
                }
            } catch (e) { console.warn('[Wildlands players] member list', e && e.message); }
        }
        state.players = P.playersOnPlatform(players, state.platform);
        paint();
    }
    function fixturePlayers(platform) {
        const plat = P.normalizePlatformKey(platform) || 'ps';
        const mk = (name, code, self, favs, loadout, ticks) => {
            const save = {
                wallet: { level: 30, tier_one: true, tier: self ? 49 : 49, tier_points: self ? 31 : 200, res_skill_points: self ? 40 : 12, res_gasoline: 800, res_medication: 200, res_comms: 150, res_food: 90, pf_role: self ? 'Overwatch' : 'Assault', pf_longshot: self ? '307' : '180', pf_favweapon: favs[0] },
                gunsmith: { favorites: favs, equipped: { [favs[0]]: { scope: 'ac_monte_puncu_02' } }, loadout },
                collectibles: {
                    weapons_by_province: { items: { wc_flor_de_oro_01: { collected: !!ticks } } },
                    accessory_cases: { items: { ac_monte_puncu_02: { collected: true } } },
                    skill_points: { items: {} },
                    kingslayer_files: { items: {} }
                },
                trophies: { trophy_wildlands_1: { earned: !!self, name: 'Fearless' } }
            };
            return {
                code, name, platform: plat, isSelf: self, isFriend: !self, save,
                summary: P.summarizeSave(save, state.catalog, SCORE, GS, plat)
            };
        };
        return [
            mk('Kevin', 'SELF1', true, ['m4a1', 'hti'], { primary1: 'm4a1', primary2: 'hti', secondary: '' }, true),
            mk('Squadmate', 'FRND1', false, ['msr'], { primary1: 'msr', primary2: '', secondary: '' }, false)
        ];
    }
    async function boot() {
        state.catalog = await loadCatalog();
        if (!state.catalog) { setStatus('Could not load Wildlands catalog.'); return; }
        const q = new URLSearchParams(location.search);
        state.platform = P.defaultPlatform({ urlPlatform: q.get('platform') }) || 'ps';
        renderTabs();
        if (q.get('fixture') === '1' && /^(localhost|127\.0\.0\.1)$/.test(location.hostname)) {
            state.players = fixturePlayers(state.platform);
            paint();
            return;
        }
        auth.onAuthStateChanged(user => { loadPlayers(user).catch(e => setStatus(e.message || String(e))); });
    }

    document.addEventListener('click', (e) => {
        const platBtn = e.target.closest('[data-plat]');
        if (platBtn) {
            state.platform = P.normalizePlatformKey(platBtn.getAttribute('data-plat')) || state.platform;
            state._platformPicked = true;
            const url = new URL(location.href);
            url.searchParams.set('platform', state.platform);
            history.replaceState(null, '', url);
            const q = new URLSearchParams(location.search);
            if (q.get('fixture') === '1' && /^(localhost|127\.0\.0\.1)$/.test(location.hostname)) {
                state.players = fixturePlayers(state.platform);
                paint();
                return;
            }
            loadPlayers(auth.currentUser).catch(err => setStatus(err.message || String(err)));
            return;
        }
        const filterBtn = e.target.closest('[data-filter]');
        if (filterBtn) {
            state.filter = filterBtn.getAttribute('data-filter') || 'squad';
            document.querySelectorAll('[data-filter]').forEach(b => b.classList.toggle('on', b === filterBtn));
            if (state.filter === 'all' && auth.currentUser) loadPlayers(auth.currentUser);
            else paint();
        }
    });
    document.addEventListener('change', (e) => {
        const box = e.target.closest('[data-compare]');
        if (!box) return;
        const code = box.getAttribute('data-compare');
        const i = state.compareIds.indexOf(code);
        if (box.checked && i < 0) state.compareIds.push(code);
        if (!box.checked && i >= 0) state.compareIds.splice(i, 1);
        paint();
    });
    const search = $('playerSearch');
    if (search) search.addEventListener('input', () => { state.q = search.value; paint(); });

    boot();
}());
