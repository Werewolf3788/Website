/* Wildlands Co-op Sync.
 * Squadmates on the SAME platform share newly marked intel/caches/missions.
 * Each client writes only its own per-platform save. Unchecks never propagate.
 * Rooms live in RTDB wildlands_coop/rooms/{ps|xbox|steam|pc}/{code}. */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.WWWildlandsCoopSync = factory();
}(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    const PLATFORMS = ['ps', 'xbox', 'steam', 'pc'];
    const PLATFORM_LABEL = { ps: 'PlayStation', xbox: 'Xbox', steam: 'Steam', pc: 'PC' };
    const SYNC_GROUPS = {
        intel: 'Intel',
        major_intel: 'Major Intel',
        weapons_by_province: 'Weapon',
        accessory_cases: 'Accessory Case',
        skill_points: 'Skill Point',
        bonus_medal_locations: 'Bonus Medal',
        kingslayer_files: 'Kingslayer File'
    };
    const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
    const CODE_LEN = 6;
    const STORE_KEY = 'ww_wildlands_coop';

    function normalizePlatform(p) {
        const v = String(p || '').toLowerCase().trim();
        if (!v) return '';
        if (v.startsWith('play') || v === 'psn' || v === 'ps5' || v === 'ps4') return 'ps';
        return PLATFORMS.includes(v) ? v : '';
    }
    function platformLabel(p) {
        return PLATFORM_LABEL[normalizePlatform(p)] || '';
    }
    function normalizeCode(code) {
        return String(code || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, CODE_LEN);
    }
    function isValidCode(code) {
        const c = normalizeCode(code);
        return c.length >= 5 && c.length <= CODE_LEN && /^[A-HJ-NP-Z2-9]+$/.test(c);
    }
    function generateCode(rng) {
        const rand = typeof rng === 'function' ? rng : Math.random;
        let out = '';
        for (let i = 0; i < CODE_LEN; i++) out += CODE_ALPHABET[Math.floor(rand() * CODE_ALPHABET.length) % CODE_ALPHABET.length];
        return out;
    }
    function isSyncGroup(group) {
        return !!SYNC_GROUPS[String(group || '')];
    }
    function isStoryMissionId(id) {
        return /^sm_[a-z0-9_]+$/.test(String(id || ''));
    }
    function isSyncableMark(mark) {
        if (!mark || !mark.itemId) return false;
        if (mark.type === 'mission') return isStoryMissionId(mark.itemId);
        if (mark.type === 'collectible') return isSyncGroup(mark.group);
        return false;
    }
    function roomPath(platform, code) {
        const plat = normalizePlatform(platform);
        const c = normalizeCode(code);
        if (!plat || !isValidCode(c)) return '';
        return 'wildlands_coop/rooms/' + plat + '/' + c;
    }
    function activePath(platform, friendCode) {
        const plat = normalizePlatform(platform);
        const fc = String(friendCode || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
        if (!plat || !fc) return '';
        return 'wildlands_coop/active/' + plat + '/' + fc;
    }
    function canJoinSession(opts) {
        const current = normalizePlatform(opts && opts.currentPlatform);
        const session = normalizePlatform(opts && opts.sessionPlatform);
        if (!current) return { ok: false, why: 'Pick a platform before joining Co-op Sync.' };
        if (!session) return { ok: false, why: 'That session is missing a platform.' };
        if (current !== session) {
            return { ok: false, why: 'That Co-op Sync session is on ' + platformLabel(session) + '. Switch to ' + platformLabel(session) + ' to join. Marks never cross platforms.' };
        }
        if (opts && opts.game && String(opts.game).toLowerCase() !== 'wildlands') {
            return { ok: false, why: 'Co-op Sync is only for Ghost Recon Wildlands.' };
        }
        return { ok: true };
    }
    function shouldPublish(opts) {
        if (!opts || !opts.inSession || opts.paused || opts.applyingRemote) return false;
        if (!opts.marked) return false;
        return isSyncableMark(opts);
    }
    function shouldApplyEvent(opts) {
        const ev = opts && opts.event;
        if (!ev || !opts.inSession || opts.paused) return { ok: false, why: 'inactive' };
        if (opts.selfUid && ev.uid === opts.selfUid) return { ok: false, why: 'self' };
        if (opts.seen && opts.seen.has(ev.id)) return { ok: false, why: 'seen' };
        const plat = normalizePlatform(opts.currentPlatform);
        const sessionPlat = normalizePlatform(opts.sessionPlatform);
        const eventPlat = normalizePlatform(ev.platform);
        if (!plat || plat !== sessionPlat || eventPlat !== plat) return { ok: false, why: 'platform' };
        if (ev.kind && ev.kind !== 'mark') return { ok: false, why: 'kind' };
        if (!isSyncableMark(ev)) return { ok: false, why: 'item' };
        if (opts.joinedAt && Number(ev.at) && Number(ev.at) + 1500 < Number(opts.joinedAt)) return { ok: false, why: 'stale' };
        if (opts.alreadyDone) return { ok: false, why: 'already' };
        return { ok: true };
    }
    function itemTitle(st, mark) {
        if (!mark) return 'item';
        if (mark.title) return String(mark.title);
        if (mark.type === 'mission') {
            const m = st && st.missions && st.missions[mark.itemId];
            return (m && (m.mission_name || m.name)) || mark.itemId;
        }
        const it = st && st.collectibles && st.collectibles[mark.group] && st.collectibles[mark.group].items && st.collectibles[mark.group].items[mark.itemId];
        return (it && it.name) || mark.itemId;
    }
    function toastText(event) {
        const title = (event && (event.title || event.itemId)) || 'item';
        const who = (event && event.name) || 'squadmate';
        return 'Co-op synced: ' + title + ' (from ' + who + ')';
    }
    function memberList(members) {
        return Object.values(members || {}).filter(m => m && (m.name || m.uid)).map(m => ({
            uid: m.uid || '',
            name: m.name || 'Squadmate',
            paused: !!m.paused,
            friendCode: m.friendCode || ''
        }));
    }
    function badgeText(session) {
        if (!session || !session.code) return '';
        const plat = platformLabel(session.platform) || 'Unknown';
        const state = session.paused ? 'PAUSED' : 'SYNC ON';
        const names = memberList(session.members).map(m => m.name + (m.paused ? ' (paused)' : ''));
        return plat + ' · ' + state + (names.length ? ' · ' + names.join(', ') : '');
    }
    function isItemDone(st, mark) {
        if (!st || !mark) return false;
        if (mark.type === 'mission') return !!(st.missions && st.missions[mark.itemId] && st.missions[mark.itemId].completed);
        const it = st.collectibles && st.collectibles[mark.group] && st.collectibles[mark.group].items && st.collectibles[mark.group].items[mark.itemId];
        return !!(it && it.collected);
    }
    function applyMarkToState(st, mark) {
        if (!st || !isSyncableMark(mark)) return false;
        if (isItemDone(st, mark)) return false;
        if (mark.type === 'mission') {
            st.missions = st.missions || {};
            if (!st.missions[mark.itemId]) st.missions[mark.itemId] = { completed: false };
            st.missions[mark.itemId].completed = true;
            return true;
        }
        st.collectibles = st.collectibles || {};
        if (!st.collectibles[mark.group]) st.collectibles[mark.group] = { items: {} };
        if (!st.collectibles[mark.group].items) st.collectibles[mark.group].items = {};
        if (!st.collectibles[mark.group].items[mark.itemId]) st.collectibles[mark.group].items[mark.itemId] = { collected: false };
        st.collectibles[mark.group].items[mark.itemId].collected = true;
        const it = st.collectibles[mark.group].items[mark.itemId];
        if (it.bonus_for && st.collectibles[it.bonus_for.group] && st.collectibles[it.bonus_for.group].items && st.collectibles[it.bonus_for.group].items[it.bonus_for.id]) {
            st.collectibles[it.bonus_for.group].items[it.bonus_for.id].bonusEarned = true;
        }
        return true;
    }

    function esc(s) {
        return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    }

    function panelHtml(view) {
        const v = view || {};
        const plat = platformLabel(v.platform) || 'this platform';
        if (!v.signedIn) {
            return '<div class="wl-coop-head"><h3>Co-op Sync</h3></div>'
                + '<p class="wl-coop-note">Sign in to start or join a Co-op Sync session. Marks stay on ' + esc(plat) + ' only.</p>';
        }
        if (v.code) {
            const members = memberList(v.members);
            return '<div class="wl-coop-head"><h3>Co-op Sync</h3>'
                + '<span class="wl-coop-badge' + (v.paused ? ' is-paused' : ' is-on') + '">' + esc(badgeText(v)) + '</span></div>'
                + '<div class="wl-coop-code-row"><span>Join code</span><strong class="wl-coop-code" id="wlCoopCode">' + esc(v.code) + '</strong>'
                + '<button type="button" class="wl-coop-btn" data-coop="copy">Copy</button></div>'
                + '<p class="wl-coop-note">Bound to <strong>' + esc(plat) + '</strong>. Newly marked Intel, Major Intel, Weapon Cases, Accessory Cases, Skill Points, Bonus Medals, Kingslayer Files, and Story Missions sync to everyone in this session. Unchecks stay personal.</p>'
                + '<div class="wl-coop-members">' + (members.length ? members.map(m => '<span class="wl-coop-member' + (m.paused ? ' is-paused' : '') + '">' + esc(m.name) + (m.paused ? ' · paused' : '') + '</span>').join('') : '<span class="wl-coop-note">Waiting for squadmates…</span>') + '</div>'
                + '<div class="wl-coop-actions">'
                + '<button type="button" class="wl-coop-btn" data-coop="pause">' + (v.paused ? 'Resume Sync' : 'Pause Sync') + '</button>'
                + '<button type="button" class="wl-coop-btn wl-coop-leave" data-coop="leave">Leave Session</button>'
                + '</div>';
        }
        const friends = Array.isArray(v.friendSessions) ? v.friendSessions : [];
        return '<div class="wl-coop-head"><h3>Co-op Sync</h3>'
            + '<span class="wl-coop-badge">' + esc(plat) + '</span></div>'
            + '<p class="wl-coop-note">Play the same area with a squadmate? Start a session or join with their code. Checkmarks sync only on ' + esc(plat) + '.</p>'
            + '<div class="wl-coop-actions">'
            + '<button type="button" class="wl-coop-btn wl-coop-start" data-coop="start">Start a Co-op Session</button>'
            + '</div>'
            + '<form class="wl-coop-join" data-coop="join-form">'
            + '<label for="wlCoopJoinCode">Join a Co-op Session</label>'
            + '<div class="wl-coop-join-row"><input id="wlCoopJoinCode" maxlength="8" autocomplete="off" spellcheck="false" placeholder="K7M2PQ" inputmode="text">'
            + '<button type="submit" class="wl-coop-btn">Join</button></div></form>'
            + (friends.length ? '<div class="wl-coop-friends"><div class="wl-coop-note">Friends in a ' + esc(plat) + ' session</div>'
                + friends.map(f => '<button type="button" class="wl-coop-friend" data-coop="join-friend" data-code="' + esc(f.code) + '">'
                    + esc(f.name || 'Friend') + ' · ' + esc(f.code) + (f.paused ? ' · paused' : '') + '</button>').join('')
                + '</div>' : '');
    }

    function ensureStyles() {
        if (typeof document === 'undefined' || document.getElementById('wl-coop-styles')) return;
        const s = document.createElement('style');
        s.id = 'wl-coop-styles';
        s.textContent = [
            '#wildlandsCoopSync{background:var(--bg-surface,#131d31);border:1px solid var(--border-subtle,rgba(255,255,255,.08));border-radius:12px;padding:1.1rem 1.2rem;}',
            '#wildlandsCoopSync[hidden]{display:none!important;}',
            '.wl-coop-head{display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;border-bottom:1px solid var(--border-subtle,rgba(255,255,255,.08));padding-bottom:10px;margin-bottom:10px;}',
            '.wl-coop-head h3{font-family:var(--font-display,sans-serif);font-size:1.1rem;color:#fff;margin:0;}',
            '.wl-coop-badge{font-size:.75rem;font-weight:800;letter-spacing:.3px;color:#cbd5e1;background:#1e293b;border:1px solid rgba(255,255,255,.1);border-radius:999px;padding:4px 10px;}',
            '.wl-coop-badge.is-on{color:#bbf7d0;border-color:#22c55e;}',
            '.wl-coop-badge.is-paused{color:#fde68a;border-color:#f59e0b;}',
            '.wl-coop-note{font-size:.8rem;color:#94a3b8;margin:0 0 10px;line-height:1.45;}',
            '.wl-coop-code-row,.wl-coop-join-row,.wl-coop-actions{display:flex;flex-wrap:wrap;gap:8px;align-items:center;}',
            '.wl-coop-code{font-family:var(--font-display,sans-serif);font-size:1.35rem;letter-spacing:.18em;color:#fff;}',
            '.wl-coop-btn{min-height:40px;padding:8px 12px;border-radius:8px;border:1px solid rgba(255,255,255,.12);background:#1e293b;color:#fff;font-weight:800;cursor:pointer;}',
            '.wl-coop-start{background:#ff5500;border-color:#ff5500;}',
            '.wl-coop-leave{border-color:#ef4444;color:#fecaca;}',
            '.wl-coop-join{margin-top:12px;}',
            '.wl-coop-join label{display:block;font-size:.75rem;font-weight:800;color:#94a3b8;margin-bottom:6px;}',
            '.wl-coop-join input{flex:1 1 140px;min-height:40px;border-radius:8px;border:1px solid rgba(255,255,255,.12);background:#0b0f19;color:#fff;padding:8px 10px;font-weight:800;letter-spacing:.12em;text-transform:uppercase;}',
            '.wl-coop-members,.wl-coop-friends{display:flex;flex-wrap:wrap;gap:8px;margin:10px 0;}',
            '.wl-coop-member,.wl-coop-friend{font-size:.78rem;font-weight:700;background:#1e293b;border:1px solid rgba(255,255,255,.1);border-radius:999px;padding:6px 10px;color:#e2e8f0;}',
            '.wl-coop-member.is-paused{color:#fde68a;}',
            '.wl-coop-friend{cursor:pointer;}',
            '@media (max-width:768px){#wildlandsCoopSync{padding:1rem;} .wl-coop-btn,.wl-coop-join input{min-height:44px;} .wl-coop-code{font-size:1.2rem;}}'
        ].join('');
        document.head.appendChild(s);
    }

    function createMemoryDb(seed) {
        const data = seed || {};
        const listeners = [];
        function getAt(path) {
            const parts = String(path || '').split('/').filter(Boolean);
            let cur = data;
            for (const p of parts) {
                if (cur == null || typeof cur !== 'object') return null;
                cur = cur[p];
            }
            return cur == null ? null : cur;
        }
        function setAt(path, value) {
            const parts = String(path || '').split('/').filter(Boolean);
            if (!parts.length) return;
            let cur = data;
            for (let i = 0; i < parts.length - 1; i++) {
                if (!cur[parts[i]] || typeof cur[parts[i]] !== 'object') cur[parts[i]] = {};
                cur = cur[parts[i]];
            }
            if (value == null) delete cur[parts[parts.length - 1]];
            else cur[parts[parts.length - 1]] = value;
            listeners.slice().forEach(fn => fn(path));
        }
        function notify() {}
        return {
            _data: data,
            get: getAt,
            ref(path) {
                const p = String(path || '').replace(/^\/+/, '');
                return {
                    path: p,
                    async once() { return { val: () => getAt(p), exists: () => getAt(p) != null }; },
                    async set(v) { setAt(p, v); },
                    async update(obj) {
                        const cur = Object.assign({}, getAt(p) || {});
                        Object.keys(obj || {}).forEach(k => { cur[k] = obj[k]; });
                        setAt(p, cur);
                    },
                    async remove() { setAt(p, null); },
                    push() {
                        const id = 'e' + Math.random().toString(36).slice(2, 10);
                        return {
                            key: id,
                            async set(v) { setAt(p + '/' + id, Object.assign({ id: id }, v)); }
                        };
                    },
                    on(evt, cb) {
                        const fire = () => {
                            if (evt === 'value') cb({ val: () => getAt(p), key: p.split('/').pop() });
                            if (evt === 'child_added') {
                                const cur = getAt(p) || {};
                                Object.keys(cur).forEach(k => {
                                    if (!fire._seen) fire._seen = {};
                                    if (fire._seen[k]) return;
                                    fire._seen[k] = true;
                                    cb({ key: k, val: () => cur[k] });
                                });
                            }
                        };
                        const wrap = () => fire();
                        listeners.push(wrap);
                        fire();
                        return wrap;
                    },
                    off(evt, cb) {
                        const i = listeners.indexOf(cb);
                        if (i >= 0) listeners.splice(i, 1);
                    }
                };
            }
        };
    }

    function wrapFirebaseDb(rtdb) {
        return {
            ref(path) {
                const r = rtdb.ref(path);
                return {
                    path,
                    once: () => r.once('value'),
                    set: (v) => r.set(v),
                    update: (v) => r.update(v),
                    remove: () => r.remove(),
                    push: () => r.push(),
                    on: (evt, cb) => { r.on(evt, cb); return cb; },
                    off: (evt, cb) => r.off(evt, cb)
                };
            }
        };
    }

    const runtime = {
        db: null,
        getContext: null,
        applyRemote: null,
        toast: null,
        session: null,
        applyingRemote: false,
        seen: new Set(),
        unsubs: [],
        friendSessions: [],
        panelSig: ''
    };

    function ctx() {
        return (typeof runtime.getContext === 'function' ? runtime.getContext() : {}) || {};
    }
    function viewState() {
        const c = ctx();
        const s = runtime.session;
        return {
            signedIn: !!c.uid,
            platform: c.platform,
            code: s && s.code,
            paused: !!(s && s.paused),
            members: s && s.members,
            friendSessions: runtime.friendSessions
        };
    }
    function renderPanel() {
        if (typeof document === 'undefined') return;
        const host = document.getElementById('wildlandsCoopSync');
        if (!host) return;
        const c = ctx();
        const on = !!c.wildlands;
        host.hidden = !on;
        if (!on) { runtime.panelSig = ''; return; }
        ensureStyles();
        const view = viewState();
        const sig = JSON.stringify(view);
        const typed = (host.querySelector('#wlCoopJoinCode') || {}).value || '';
        if (sig === runtime.panelSig && host.innerHTML) return;
        runtime.panelSig = sig;
        host.innerHTML = panelHtml(view);
        const input = host.querySelector('#wlCoopJoinCode');
        if (input && typed) input.value = typed;
        bindPanel(host);
    }
    function bindPanel(host) {
        host.querySelectorAll('[data-coop]').forEach(el => {
            const act = el.getAttribute('data-coop');
            if (act === 'start') el.onclick = () => startSession().catch(err => notify(err.message || String(err), true));
            if (act === 'copy') el.onclick = () => copyCode();
            if (act === 'pause') el.onclick = () => setPaused(!(runtime.session && runtime.session.paused)).catch(err => notify(err.message || String(err), true));
            if (act === 'leave') el.onclick = () => leaveSession().catch(err => notify(err.message || String(err), true));
            if (act === 'join-friend') el.onclick = () => joinSession(el.getAttribute('data-code')).catch(err => notify(err.message || String(err), true));
            if (act === 'join-form') el.onsubmit = (e) => {
                e.preventDefault();
                const input = host.querySelector('#wlCoopJoinCode');
                joinSession(input && input.value).catch(err => notify(err.message || String(err), true));
            };
        });
    }
    function notify(msg, isErr) {
        if (typeof runtime.toast === 'function') runtime.toast(msg, isErr);
        else if (typeof console !== 'undefined') console.warn('[coop]', msg);
    }
    async function copyCode() {
        const code = runtime.session && runtime.session.code;
        if (!code) return;
        try {
            if (navigator.clipboard && navigator.clipboard.writeText) await navigator.clipboard.writeText(code);
            notify('Copied join code ' + code);
        } catch (e) {
            notify('Join code: ' + code);
        }
    }
    function persist() {
        try {
            if (typeof sessionStorage === 'undefined') return;
            if (!runtime.session) sessionStorage.removeItem(STORE_KEY);
            else sessionStorage.setItem(STORE_KEY, JSON.stringify({ code: runtime.session.code, platform: runtime.session.platform }));
        } catch (e) {}
    }
    function clearListeners() {
        runtime.unsubs.forEach(u => { try { u(); } catch (e) {} });
        runtime.unsubs = [];
    }
    function listen(path, evt, cb) {
        const ref = runtime.db.ref(path);
        const wrapped = ref.on(evt, cb);
        runtime.unsubs.push(() => ref.off(evt, wrapped));
    }

    async function writeActive(session, c) {
        if (!c.friendCode) return;
        const path = activePath(session.platform, c.friendCode);
        if (!path) return;
        await runtime.db.ref(path).set({
            uid: c.uid,
            code: session.code,
            name: c.name || 'Squadmate',
            paused: !!session.paused,
            at: Date.now()
        });
    }
    async function clearActive(c, platform) {
        if (!c.friendCode) return;
        const path = activePath(platform || c.platform, c.friendCode);
        if (path) await runtime.db.ref(path).remove();
    }

    async function attachSession(platform, code, created) {
        const c = ctx();
        const path = roomPath(platform, code);
        if (!path) throw new Error('Enter a 5–6 character join code.');
        runtime.session = {
            code: normalizeCode(code),
            platform: normalizePlatform(platform),
            paused: false,
            members: {},
            joinedAt: Date.now(),
            created: !!created
        };
        runtime.seen = new Set();
        persist();
        const member = {
            uid: c.uid,
            userKey: c.friendCode || '',
            friendCode: c.friendCode || '',
            name: String(c.name || 'Squadmate').slice(0, 40),
            paused: false,
            lastSeen: Date.now()
        };
        await runtime.db.ref(path + '/members/' + c.uid).set(member);
        await writeActive(runtime.session, c);
        listen(path + '/members', 'value', snap => {
            if (!runtime.session) return;
            runtime.session.members = snap.val() || {};
            renderPanel();
        });
        listen(path + '/events', 'child_added', snap => {
            handleRemoteEvent(snap.key, snap.val() || {});
        });
        renderPanel();
    }

    async function startSession() {
        const c = ctx();
        if (!c.uid) throw new Error('Sign in to start a Co-op Sync session.');
        if (!c.wildlands) throw new Error('Co-op Sync is only for Ghost Recon Wildlands.');
        const plat = normalizePlatform(c.platform);
        if (!plat) throw new Error('Pick PlayStation, Xbox, Steam, or PC first.');
        if (!runtime.db) throw new Error('Co-op Sync is offline.');
        if (runtime.session) await leaveSession();
        let code = '';
        for (let i = 0; i < 8; i++) {
            const tryCode = generateCode();
            const path = roomPath(plat, tryCode);
            const snap = await runtime.db.ref(path + '/meta').once();
            if (!snap.exists()) { code = tryCode; break; }
        }
        if (!code) throw new Error('Could not create a join code. Try again.');
        const path = roomPath(plat, code);
        await runtime.db.ref(path + '/meta').set({
            hostUid: c.uid,
            hostKey: c.friendCode || '',
            platform: plat,
            game: 'wildlands',
            createdAt: Date.now(),
            open: true
        });
        await attachSession(plat, code, true);
        notify('Co-op Sync started. Code ' + code + ' · ' + platformLabel(plat));
        return code;
    }

    async function findSessionPlatform(code) {
        const c = normalizeCode(code);
        if (!isValidCode(c) || !runtime.db) return '';
        for (const plat of PLATFORMS) {
            const snap = await runtime.db.ref(roomPath(plat, c) + '/meta').once();
            if (snap.exists()) return plat;
        }
        return '';
    }

    async function joinSession(rawCode) {
        const c = ctx();
        if (!c.uid) throw new Error('Sign in to join a Co-op Sync session.');
        const code = normalizeCode(rawCode);
        if (!isValidCode(code)) throw new Error('Enter the 5–6 character join code.');
        if (!runtime.db) throw new Error('Co-op Sync is offline.');
        const current = normalizePlatform(c.platform);
        let snap = await runtime.db.ref(roomPath(current, code) + '/meta').once();
        let meta = snap.val();
        if (!meta) {
            const other = await findSessionPlatform(code);
            if (other && other !== current) {
                const gate = canJoinSession({ currentPlatform: current, sessionPlatform: other, game: 'wildlands' });
                throw new Error(gate.why);
            }
            throw new Error('No Co-op Sync session found for that code on ' + platformLabel(current) + '.');
        }
        const gate = canJoinSession({ currentPlatform: current, sessionPlatform: meta.platform, game: meta.game });
        if (!gate.ok) throw new Error(gate.why);
        if (runtime.session) await leaveSession();
        await attachSession(current, code, false);
        notify('Joined Co-op Sync ' + code + ' · ' + platformLabel(current));
        return code;
    }

    async function setPaused(paused) {
        if (!runtime.session) return;
        const c = ctx();
        runtime.session.paused = !!paused;
        const path = roomPath(runtime.session.platform, runtime.session.code);
        if (path && c.uid) await runtime.db.ref(path + '/members/' + c.uid).update({ paused: !!paused, lastSeen: Date.now() });
        await writeActive(runtime.session, c);
        persist();
        renderPanel();
        notify(paused ? 'Co-op Sync paused. Marks stay personal until you resume.' : 'Co-op Sync resumed.');
    }

    async function leaveSession() {
        const s = runtime.session;
        const c = ctx();
        clearListeners();
        runtime.session = null;
        persist();
        if (s && runtime.db && c.uid) {
            const path = roomPath(s.platform, s.code);
            try { if (path) await runtime.db.ref(path + '/members/' + c.uid).remove(); } catch (e) {}
            try { await clearActive(c, s.platform); } catch (e) {}
        }
        renderPanel();
        if (s) notify('Left Co-op Sync. Marks are personal again.');
    }

    function handleRemoteEvent(id, raw) {
        const s = runtime.session;
        const c = ctx();
        const event = Object.assign({ id: id }, raw || {});
        const mark = { type: event.type, group: event.group, itemId: event.itemId, title: event.title };
        const already = typeof runtime.isDone === 'function' ? runtime.isDone(mark) : false;
        const gate = shouldApplyEvent({
            event,
            selfUid: c.uid,
            paused: !!(s && s.paused),
            inSession: !!s,
            currentPlatform: c.platform,
            sessionPlatform: s && s.platform,
            joinedAt: s && s.joinedAt,
            seen: runtime.seen,
            alreadyDone: already
        });
        runtime.seen.add(id);
        if (!gate.ok) return false;
        runtime.applyingRemote = true;
        try {
            const applied = typeof runtime.applyRemote === 'function' ? runtime.applyRemote(event) : false;
            if (applied && typeof runtime.toast === 'function') runtime.toast(toastText(event));
            return !!applied;
        } finally {
            runtime.applyingRemote = false;
        }
    }

    async function publishMark(mark) {
        const s = runtime.session;
        const c = ctx();
        if (!shouldPublish({
            inSession: !!s,
            paused: !!(s && s.paused),
            applyingRemote: runtime.applyingRemote,
            marked: true,
            type: mark && mark.type,
            group: mark && mark.group,
            itemId: mark && mark.itemId
        })) return false;
        if (normalizePlatform(c.platform) !== s.platform) return false;
        const path = roomPath(s.platform, s.code);
        if (!path || !runtime.db || !c.uid) return false;
        const payload = {
            uid: c.uid,
            name: String(c.name || 'Squadmate').slice(0, 40),
            platform: s.platform,
            kind: 'mark',
            type: mark.type,
            group: mark.group || '',
            itemId: mark.itemId,
            title: String(mark.title || mark.itemId).slice(0, 80),
            at: Date.now()
        };
        const pushed = runtime.db.ref(path + '/events').push();
        await pushed.set(payload);
        if (pushed.key) runtime.seen.add(pushed.key);
        return true;
    }

    async function refreshFriendSessions(friends) {
        runtime.friendSessions = [];
        const c = ctx();
        const plat = normalizePlatform(c.platform);
        if (!runtime.db || !plat || !c.uid || (runtime.session && runtime.session.code)) {
            renderPanel();
            return runtime.friendSessions;
        }
        const list = Array.isArray(friends) ? friends : [];
        const found = [];
        for (const f of list) {
            const fc = String((f && (f.friend_code || f.code)) || '').toUpperCase();
            if (!fc || fc === String(c.friendCode || '').toUpperCase()) continue;
            try {
                const snap = await runtime.db.ref(activePath(plat, fc)).once();
                const row = snap.val();
                if (row && row.code && isValidCode(row.code)) {
                    found.push({ code: normalizeCode(row.code), name: row.name || f.name || fc, paused: !!row.paused, friendCode: fc });
                }
            } catch (e) {}
        }
        runtime.friendSessions = found;
        renderPanel();
        return found;
    }

    async function restoreIfNeeded() {
        const c = ctx();
        if (!c.uid || !c.wildlands || runtime.session) return;
        let saved = null;
        try { saved = JSON.parse((typeof sessionStorage !== 'undefined' && sessionStorage.getItem(STORE_KEY)) || 'null'); } catch (e) { saved = null; }
        if (!saved || !saved.code) return;
        if (normalizePlatform(saved.platform) !== normalizePlatform(c.platform)) {
            try { sessionStorage.removeItem(STORE_KEY); } catch (e) {}
            return;
        }
        try { await joinSession(saved.code); } catch (e) {
            try { sessionStorage.removeItem(STORE_KEY); } catch (err) {}
        }
    }

    function bind(opts) {
        runtime.db = opts.rtdb ? wrapFirebaseDb(opts.rtdb) : opts.db;
        runtime.getContext = opts.getContext;
        runtime.applyRemote = opts.applyRemote;
        runtime.toast = opts.toast;
        runtime.isDone = opts.isDone;
        renderPanel();
    }

    async function onPlatformOrGameChange() {
        const c = ctx();
        if (runtime.session && (normalizePlatform(c.platform) !== runtime.session.platform || !c.wildlands)) {
            await leaveSession();
        }
        await refreshFriendSessions(c.friends || []);
        renderPanel();
    }

    return {
        PLATFORMS, SYNC_GROUPS, PLATFORM_LABEL,
        normalizePlatform, platformLabel, normalizeCode, isValidCode, generateCode,
        isSyncGroup, isStoryMissionId, isSyncableMark, roomPath, activePath,
        canJoinSession, shouldPublish, shouldApplyEvent, applyMarkToState, isItemDone,
        itemTitle, toastText, memberList, badgeText, panelHtml,
        createMemoryDb, wrapFirebaseDb,
        bind, renderPanel, startSession, joinSession, leaveSession, setPaused,
        publishMark, handleRemoteEvent, refreshFriendSessions, restoreIfNeeded,
        onPlatformOrGameChange, copyCode,
        _runtime: runtime
    };
}));
