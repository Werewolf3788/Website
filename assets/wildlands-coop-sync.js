/* Wildlands Co-op Sync.
 * Progress lives in Firestore: user/{FRIENDCODE}/platform/{ps|xbox|steam|pc}/game/wildlands
 * Squadmates are picked from the existing Squad / Friends list on the SAME platform.
 * Marks are written to the friend's Firestore save when rules allow, and always queued
 * on the marker's own Firestore coop doc so the friend's client can apply them.
 * Unchecks stay personal. Nothing here talks to Realtime Database. */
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
    const PARTNER_STORE = 'ww_wildlands_coop_partners';
    const COOP_DOC = 'wildlands_coop';
    const SAVE_DOC = 'wildlands';

    function normalizePlatform(p) {
        const v = String(p || '').toLowerCase().trim();
        if (!v) return '';
        if (v.startsWith('play') || v === 'psn' || v === 'ps5' || v === 'ps4') return 'ps';
        return PLATFORMS.includes(v) ? v : '';
    }
    function platformLabel(p) {
        return PLATFORM_LABEL[normalizePlatform(p)] || '';
    }
    function normalizeFriendCode(code) {
        return String(code || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 16);
    }
    function isFriendCode(code) {
        return /^[A-Z0-9]{3,16}$/.test(normalizeFriendCode(code));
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
    function savePath(friendCode, platform) {
        const code = normalizeFriendCode(friendCode);
        const plat = normalizePlatform(platform);
        if (!isFriendCode(code) || !plat) return '';
        return 'user/' + code + '/platform/' + plat + '/game/' + SAVE_DOC;
    }
    function coopPath(friendCode, platform) {
        const code = normalizeFriendCode(friendCode);
        const plat = normalizePlatform(platform);
        if (!isFriendCode(code) || !plat) return '';
        return 'user/' + code + '/platform/' + plat + '/game/' + COOP_DOC;
    }
    function friendCodeOf(f) {
        return normalizeFriendCode(f && (f.friend_code || f.code));
    }
    function friendsOnPlatform(friends, platform, selfCode) {
        const plat = normalizePlatform(platform);
        const self = normalizeFriendCode(selfCode);
        return (Array.isArray(friends) ? friends : []).filter(f => {
            const code = friendCodeOf(f);
            if (!code || code === self) return false;
            if (f && f.hidden) return false;
            if (f && f.platform && plat && normalizePlatform(f.platform) && normalizePlatform(f.platform) !== plat) return false;
            return true;
        }).map(f => {
            const plays = Array.isArray(f && f.nowPlays) ? f.nowPlays : [];
            const playingNow = !!(f && f.playingWildlands) || plays.some(p => p && !p.last && /wildlands|ghost recon/i.test(String(p.title || '')));
            return {
                code: friendCodeOf(f),
                name: (f && f.name) || friendCodeOf(f),
                hasSave: !!(f && f.hasSave),
                playingNow: playingNow,
                platform: plat
            };
        }).sort((a, b) => Number(b.playingNow) - Number(a.playingNow) || String(a.name).localeCompare(String(b.name)));
    }
    function isKnownFriend(friends, code) {
        const want = normalizeFriendCode(code);
        return !!(want && friendsOnPlatform(friends, '', '').some(f => f.code === want));
    }
    function canJoinSession(opts) {
        const current = normalizePlatform(opts && opts.currentPlatform);
        const session = normalizePlatform(opts && opts.sessionPlatform);
        if (!current) return { ok: false, why: 'Pick a platform before joining Co-op Sync.' };
        if (!session) return { ok: false, why: 'That session is missing a platform.' };
        if (current !== session) {
            return { ok: false, why: 'That Co-op Sync session is on ' + platformLabel(session) + '. Switch to ' + platformLabel(session) + ' to join. Marks never cross platforms.' };
        }
        return { ok: true };
    }
    function shouldPublish(opts) {
        if (!opts || opts.paused || opts.applyingRemote) return false;
        if (!opts.marked) return false;
        if (!opts.hasPartners && !opts.inSession) return false;
        return isSyncableMark(opts);
    }
    function shouldApplyInbox(opts) {
        const ev = opts && opts.event;
        if (!ev || opts.paused) return { ok: false, why: 'inactive' };
        if (opts.selfUid && ev.uid === opts.selfUid) return { ok: false, why: 'self' };
        if (opts.seen && opts.seen.has(ev.id)) return { ok: false, why: 'seen' };
        const plat = normalizePlatform(opts.currentPlatform);
        const eventPlat = normalizePlatform(ev.platform);
        if (!plat || eventPlat !== plat) return { ok: false, why: 'platform' };
        if (ev.kind && ev.kind !== 'mark') return { ok: false, why: 'kind' };
        if (!isSyncableMark(ev)) return { ok: false, why: 'item' };
        if (opts.fromCode && ev.fromCode && normalizeFriendCode(ev.fromCode) !== normalizeFriendCode(opts.fromCode)) return { ok: false, why: 'from' };
        if (!isKnownFriend(opts.friends, ev.fromCode || opts.fromCode)) return { ok: false, why: 'stranger' };
        if (opts.alreadyDone) return { ok: false, why: 'already' };
        return { ok: true };
    }
    function markPatch(mark) {
        if (!isSyncableMark(mark)) return null;
        if (mark.type === 'mission') {
            const missions = {};
            missions[mark.itemId] = { completed: true };
            return { missions: missions };
        }
        const items = {};
        items[mark.itemId] = { collected: true };
        const group = {};
        group.items = items;
        const collectibles = {};
        collectibles[mark.group] = group;
        return { collectibles: collectibles };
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
    function applyMarkToSave(save, mark) {
        const next = save && typeof save === 'object' ? save : {};
        applyMarkToState(next, mark);
        return next;
    }
    function toastText(event) {
        const title = (event && (event.title || event.itemId)) || 'item';
        const who = (event && event.name) || 'squadmate';
        return 'Co-op synced: ' + title + ' (from ' + who + ')';
    }
    function esc(s) {
        return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    }

    function pickerHtml(view) {
        const v = view || {};
        const plat = platformLabel(v.platform) || 'this platform';
        const friends = friendsOnPlatform(v.friends, v.platform, v.friendCode);
        const selected = {};
        (Array.isArray(v.partners) ? v.partners : []).forEach(p => { selected[normalizeFriendCode(p.code || p)] = true; });
        const incoming = Array.isArray(v.incoming) ? v.incoming : [];
        const picks = friends.length
            ? friends.map(f => '<button type="button" class="wl-coop-friend' + (selected[f.code] ? ' is-on' : '') + (f.playingNow ? ' is-live' : '') + '" data-coop="toggle-partner" data-code="' + esc(f.code) + '" aria-pressed="' + (selected[f.code] ? 'true' : 'false') + '">'
                + esc(f.name) + (f.playingNow ? ' · playing now' : '') + (f.hasSave ? '' : ' · no ' + esc(plat) + ' save yet') + '</button>').join('')
            : '<span class="wl-coop-note">Add friends on the site, then pick who you are playing with from your Squad Co-Op Ledger.</span>';
        return '<div class="wl-coop-picker"><div class="wl-coop-label">Playing with on ' + esc(plat) + '</div>'
            + '<p class="wl-coop-note">Pick a squadmate from your friends list, including anyone under PLAYING NOW. Newly marked Intel, caches, and Story Missions also land on their ' + esc(plat) + ' Firestore save. Unchecks stay personal. Marks never cross platforms.</p>'
            + '<div class="wl-coop-friends">' + picks + '</div>'
            + (incoming.length ? '<p class="wl-coop-note">Incoming co-op marks from ' + incoming.map(n => esc(n)).join(', ') + '.</p>' : '')
            + '</div>';
    }
    function panelHtml(view) {
        const v = view || {};
        const plat = platformLabel(v.platform) || 'this platform';
        const collapsed = v.collapsed === true;
        const partners = Array.isArray(v.partners) ? v.partners : [];
        const head = '<button type="button" class="wl-coop-toggle" data-coop="toggle-panel" aria-expanded="' + (collapsed ? 'false' : 'true') + '">'
            + '<span class="wl-coop-head"><h3>Co-op Sync</h3>'
            + '<span class="wl-coop-badge' + (v.paused ? ' is-paused' : (partners.length ? ' is-on' : '')) + '">'
            + esc(partners.length ? (plat + ' · SYNC ON · ' + partners.map(p => p.name || p.code).join(', ')) : plat)
            + '</span></span><span class="wl-coop-caret">▾</span></button>';
        if (collapsed) return head;
        if (!v.signedIn) {
            return head.replace('aria-expanded="false"', 'aria-expanded="true"')
                + '<div class="wl-coop-body"><p class="wl-coop-note">Sign in to pick a squadmate. Marks stay on ' + esc(plat) + ' only.</p></div>';
        }
        return head
            + '<div class="wl-coop-body">' + pickerHtml(v)
            + (partners.length ? '<div class="wl-coop-actions"><button type="button" class="wl-coop-btn" data-coop="pause">' + (v.paused ? 'Resume Sync' : 'Pause Sync') + '</button></div>' : '')
            + '</div>';
    }

    function ensureStyles() {
        if (typeof document === 'undefined' || document.getElementById('wl-coop-styles')) return;
        const s = document.createElement('style');
        s.id = 'wl-coop-styles';
        s.textContent = [
            '#wildlandsCoopSync{background:var(--bg-surface,#131d31);border:1px solid var(--border-subtle,rgba(255,255,255,.08));border-radius:12px;padding:0.7rem 1.2rem;}',
            '#wildlandsCoopSync[hidden]{display:none!important;}',
            '.wl-coop-toggle{width:100%;display:flex;justify-content:space-between;align-items:center;gap:10px;background:none;border:0;padding:6px 0;cursor:pointer;color:inherit;text-align:left;}',
            '.wl-coop-caret{color:#94a3b8;font-size:1rem;}',
            '.wl-coop-body{padding:4px 0 10px;}',
            '.wl-coop-head{display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;flex:1 1 auto;}',
            '.wl-coop-head h3{font-family:var(--font-display,sans-serif);font-size:1.1rem;color:#fff;margin:0;}',
            '.wl-coop-label{font-size:.75rem;font-weight:800;color:#94a3b8;margin:0 0 6px;}',
            '.wl-coop-picker{margin:0 0 12px;}',
            '.wl-coop-badge{font-size:.75rem;font-weight:800;letter-spacing:.3px;color:#cbd5e1;background:#1e293b;border:1px solid rgba(255,255,255,.1);border-radius:999px;padding:4px 10px;}',
            '.wl-coop-badge.is-on{color:#bbf7d0;border-color:#22c55e;}',
            '.wl-coop-badge.is-paused{color:#fde68a;border-color:#f59e0b;}',
            '.wl-coop-note{font-size:.8rem;color:#94a3b8;margin:0 0 10px;line-height:1.45;}',
            '.wl-coop-actions{display:flex;flex-wrap:wrap;gap:8px;align-items:center;}',
            '.wl-coop-btn{min-height:40px;padding:8px 12px;border-radius:8px;border:1px solid rgba(255,255,255,.12);background:#1e293b;color:#fff;font-weight:800;cursor:pointer;}',
            '.wl-coop-friends{display:flex;flex-wrap:wrap;gap:8px;margin:10px 0;}',
            '.wl-coop-friend{font-size:.78rem;font-weight:700;background:#1e293b;border:1px solid rgba(255,255,255,.1);border-radius:999px;padding:6px 10px;color:#e2e8f0;cursor:pointer;}',
            '.wl-coop-friend.is-on{border-color:#22c55e;background:rgba(34,197,94,.18);color:#bbf7d0;}',
            '.wl-coop-friend.is-live{border-color:#22c55e;}',
            '@media (max-width:768px){#wildlandsCoopSync{padding:1rem;} .wl-coop-btn{min-height:44px;}}',
            '@media (max-width:640px){#wildlandsCoopSync{padding:0.7rem 0.75rem;} .wl-coop-head h3{font-size:1rem;} .wl-coop-note{font-size:.76rem;}}'
        ].join('');
        document.head.appendChild(s);
    }

    function createMemoryFs(seed) {
        const docs = seed || {};
        const listeners = [];
        function clone(v) { return v == null ? v : JSON.parse(JSON.stringify(v)); }
        function merge(dst, src) {
            Object.keys(src || {}).forEach(k => {
                if (src[k] && typeof src[k] === 'object' && !Array.isArray(src[k])) {
                    if (!dst[k] || typeof dst[k] !== 'object') dst[k] = {};
                    merge(dst[k], src[k]);
                } else dst[k] = src[k];
            });
            return dst;
        }
        function notify(path) { listeners.slice().forEach(fn => fn(path)); }
        function docRef(path) {
            return {
                path: path,
                async get() {
                    const data = docs[path] ? clone(docs[path]) : null;
                    return { exists: !!data, data: () => data };
                },
                async set(value, opts) {
                    if (opts && opts.merge) docs[path] = merge(docs[path] ? clone(docs[path]) : {}, clone(value) || {});
                    else docs[path] = clone(value) || {};
                    notify(path);
                },
                onSnapshot(cb) {
                    const fire = () => {
                        const data = docs[path] ? clone(docs[path]) : null;
                        cb({ exists: !!data, data: () => data });
                    };
                    listeners.push(fire);
                    fire();
                    return () => {
                        const i = listeners.indexOf(fire);
                        if (i >= 0) listeners.splice(i, 1);
                    };
                }
            };
        }
        return {
            _docs: docs,
            get(path) { return docs[path] ? clone(docs[path]) : null; },
            collection(name) {
                return {
                    doc(id) {
                        const base = name + '/' + id;
                        return {
                            collection(sub) {
                                return {
                                    doc(subId) {
                                        const mid = base + '/' + sub + '/' + subId;
                                        return {
                                            collection(leaf) {
                                                return {
                                                    doc(leafId) { return docRef(mid + '/' + leaf + '/' + leafId); }
                                                };
                                            }
                                        };
                                    }
                                };
                            }
                        };
                    }
                };
            }
        };
    }

    function wrapFirestore(fs) {
        return {
            doc(path) {
                const parts = String(path || '').split('/').filter(Boolean);
                if (parts.length !== 6) throw new Error('Bad Firestore path ' + path);
                return fs.collection(parts[0]).doc(parts[1]).collection(parts[2]).doc(parts[3]).collection(parts[4]).doc(parts[5]);
            }
        };
    }

    const runtime = {
        fs: null,
        getContext: null,
        applyRemote: null,
        toast: null,
        applyingRemote: false,
        seen: new Set(),
        partners: [],
        incoming: [],
        paused: false,
        panelOpen: false,
        inboxUnsubs: [],
        panelSig: ''
    };

    function ctx() {
        return (typeof runtime.getContext === 'function' ? runtime.getContext() : {}) || {};
    }
    function viewState() {
        const c = ctx();
        const partners = (runtime.partners || []).map(code => {
            const hit = friendsOnPlatform(c.friends, c.platform, c.friendCode).find(f => f.code === code);
            return { code: code, name: (hit && hit.name) || code };
        });
        return {
            signedIn: !!c.uid,
            platform: c.platform,
            friendCode: c.friendCode,
            friends: c.friends || [],
            paused: !!runtime.paused,
            partners: partners,
            incoming: runtime.incoming,
            collapsed: !runtime.panelOpen && !partners.length
        };
    }
    function renderPanel() {
        if (typeof document === 'undefined') return;
        const host = document.getElementById('wildlandsCoopSync');
        if (!host) return;
        const c = ctx();
        host.hidden = !c.wildlands;
        if (!c.wildlands) { runtime.panelSig = ''; return; }
        ensureStyles();
        const view = viewState();
        const sig = JSON.stringify(view);
        if (sig === runtime.panelSig && host.innerHTML) return;
        runtime.panelSig = sig;
        host.innerHTML = panelHtml(view);
        bindPanel(host);
    }
    function bindPanel(host) {
        host.querySelectorAll('[data-coop]').forEach(el => {
            const act = el.getAttribute('data-coop');
            if (act === 'toggle-panel') el.onclick = () => { runtime.panelOpen = !runtime.panelOpen; runtime.panelSig = ''; renderPanel(); };
            if (act === 'toggle-partner') el.onclick = () => togglePartner(el.getAttribute('data-code')).catch(err => notify(err.message || String(err), true));
            if (act === 'pause') el.onclick = () => setPaused(!runtime.paused).catch(err => notify(err.message || String(err), true));
        });
    }
    function notify(msg, isErr) {
        if (typeof runtime.toast === 'function') runtime.toast(msg, isErr);
        else if (typeof console !== 'undefined') console.warn('[coop]', msg);
    }
    function partnerStoreKey(platform) {
        return PARTNER_STORE + '_' + (normalizePlatform(platform) || 'ps');
    }
    function persistPartners() {
        try {
            if (typeof localStorage === 'undefined') return;
            const c = ctx();
            const key = partnerStoreKey(c.platform);
            if (!runtime.partners.length) localStorage.removeItem(key);
            else localStorage.setItem(key, JSON.stringify(runtime.partners));
        } catch (e) {}
    }
    function loadPartners() {
        const c = ctx();
        try {
            const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(partnerStoreKey(c.platform)) : null;
            const list = JSON.parse(raw || '[]');
            runtime.partners = (Array.isArray(list) ? list : []).map(normalizeFriendCode).filter(code => isFriendCode(code) && code !== normalizeFriendCode(c.friendCode));
        } catch (e) { runtime.partners = []; }
        return runtime.partners;
    }
    function coopRef(code, plat) {
        const path = coopPath(code, plat);
        return path && runtime.fs ? runtime.fs.doc(path) : null;
    }
    function saveRef(code, plat) {
        const path = savePath(code, plat);
        return path && runtime.fs ? runtime.fs.doc(path) : null;
    }
    async function writePartners() {
        const c = ctx();
        const ref = coopRef(c.friendCode, c.platform);
        if (!ref || !c.uid) return;
        const partners = {};
        runtime.partners.forEach(code => { partners[code] = true; });
        await ref.set({ uid: c.uid, partners: partners, platform: normalizePlatform(c.platform), at: Date.now() }, { merge: true });
    }
    async function togglePartner(code) {
        const c = ctx();
        if (!c.uid) throw new Error('Sign in to pick a squadmate.');
        const fc = normalizeFriendCode(code);
        if (!isKnownFriend(c.friends, fc)) throw new Error('Pick a friend from your Squad Co-Op Ledger.');
        const i = runtime.partners.indexOf(fc);
        if (i >= 0) runtime.partners.splice(i, 1);
        else runtime.partners.push(fc);
        persistPartners();
        try { await writePartners(); } catch (e) { notify(e.message || String(e), true); }
        runtime.panelOpen = true;
        runtime.panelSig = '';
        renderPanel();
        const hit = friendsOnPlatform(c.friends, c.platform, c.friendCode).find(f => f.code === fc);
        notify(i >= 0 ? ('Stopped syncing with ' + ((hit && hit.name) || fc)) : ('Syncing marks with ' + ((hit && hit.name) || fc) + ' on ' + platformLabel(c.platform)));
        return runtime.partners.slice();
    }
    async function setPaused(paused) {
        runtime.paused = !!paused;
        renderPanel();
        notify(paused ? 'Co-op Sync paused. Marks stay personal until you resume.' : 'Co-op Sync resumed.');
    }
    function clearInboxListeners() {
        runtime.inboxUnsubs.forEach(u => { try { u(); } catch (e) {} });
        runtime.inboxUnsubs = [];
    }
    function handleInboxEvent(fromCode, id, raw) {
        const c = ctx();
        const event = Object.assign({ id: id, fromCode: fromCode }, raw || {});
        const mark = { type: event.type, group: event.group, itemId: event.itemId, title: event.title };
        const already = typeof runtime.isDone === 'function' ? runtime.isDone(mark) : false;
        const gate = shouldApplyInbox({
            event: event,
            selfUid: c.uid,
            paused: !!runtime.paused,
            currentPlatform: c.platform,
            fromCode: fromCode,
            friends: c.friends || [],
            seen: runtime.seen,
            alreadyDone: already
        });
        if (gate.why === 'stranger' && !(c.friends && c.friends.length)) return false;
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
    async function listenInbox() {
        clearInboxListeners();
        const c = ctx();
        const plat = normalizePlatform(c.platform);
        const me = normalizeFriendCode(c.friendCode);
        runtime.incoming = [];
        if (!runtime.fs || !plat || !me || !c.uid || !c.wildlands) return;
        const friends = friendsOnPlatform(c.friends, plat, me);
        friends.forEach(f => {
            const ref = coopRef(f.code, plat);
            if (!ref || typeof ref.onSnapshot !== 'function') return;
            const unsub = ref.onSnapshot(snap => {
                const data = snap && snap.exists ? (snap.data() || {}) : {};
                const box = data.outbox && data.outbox[me] ? data.outbox[me] : {};
                const ids = Object.keys(box);
                if (ids.length && runtime.incoming.indexOf(f.name) < 0) runtime.incoming.push(f.name);
                ids.forEach(id => handleInboxEvent(f.code, id, box[id] || {}));
                renderPanel();
            });
            runtime.inboxUnsubs.push(unsub);
        });
    }
    async function writeFriendSave(toCode, plat, mark) {
        const ref = saveRef(toCode, plat);
        const patch = markPatch(mark);
        if (!ref || !patch) return false;
        try {
            await ref.set(patch, { merge: true });
            return true;
        } catch (e) {
            return false;
        }
    }
    async function publishInbox(mark, c, plat) {
        const from = normalizeFriendCode(c.friendCode);
        const ref = coopRef(from, plat);
        if (!from || !ref || !c.uid) return false;
        const outbox = {};
        let any = false;
        for (const to of runtime.partners) {
            if (!isKnownFriend(c.friends, to)) continue;
            const id = 'm' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
            const payload = {
                uid: c.uid,
                name: String(c.name || 'Squadmate').slice(0, 40),
                fromCode: from,
                platform: plat,
                kind: 'mark',
                type: mark.type,
                group: mark.group || '',
                itemId: mark.itemId,
                title: String(mark.title || mark.itemId).slice(0, 80),
                at: Date.now()
            };
            if (!outbox[to]) outbox[to] = {};
            outbox[to][id] = payload;
            runtime.seen.add(id);
            any = true;
            await writeFriendSave(to, plat, mark);
        }
        if (any) await ref.set({ uid: c.uid, platform: plat, outbox: outbox, at: Date.now() }, { merge: true });
        return any;
    }
    async function publishMark(mark) {
        const c = ctx();
        const plat = normalizePlatform(c.platform);
        if (!shouldPublish({
            hasPartners: runtime.partners.length > 0,
            paused: !!runtime.paused,
            applyingRemote: runtime.applyingRemote,
            marked: true,
            type: mark && mark.type,
            group: mark && mark.group,
            itemId: mark && mark.itemId
        })) return false;
        if (!runtime.fs || !c.uid || !plat) return false;
        return publishInbox(mark, c, plat);
    }
    async function refreshFriendSessions(friends) {
        await listenInbox();
        renderPanel();
        return friendsOnPlatform(friends || ctx().friends, ctx().platform, ctx().friendCode);
    }
    async function restoreIfNeeded() {
        const c = ctx();
        if (!c.uid || !c.wildlands) return;
        loadPartners();
        const ref = coopRef(c.friendCode, c.platform);
        if (ref) {
            try {
                const snap = await ref.get();
                const data = snap && snap.exists ? (snap.data() || {}) : {};
                const saved = Object.keys(data.partners || {}).map(normalizeFriendCode).filter(isFriendCode);
                if (saved.length) runtime.partners = saved;
            } catch (e) {}
        }
        persistPartners();
        await listenInbox();
        renderPanel();
    }
    function bind(opts) {
        runtime.fs = opts.firestore ? wrapFirestore(opts.firestore) : (opts.fs || null);
        runtime.getContext = opts.getContext;
        runtime.applyRemote = opts.applyRemote;
        runtime.toast = opts.toast;
        runtime.isDone = opts.isDone;
        runtime.seen = new Set();
        loadPartners();
        renderPanel();
    }
    async function onPlatformOrGameChange() {
        runtime.paused = false;
        loadPartners();
        await listenInbox();
        renderPanel();
    }
    async function leaveSession() {
        clearInboxListeners();
        runtime.partners = [];
        persistPartners();
        renderPanel();
    }

    return {
        PLATFORMS, SYNC_GROUPS, PLATFORM_LABEL, COOP_DOC, SAVE_DOC,
        normalizePlatform, platformLabel, normalizeFriendCode, isFriendCode,
        isSyncGroup, isStoryMissionId, isSyncableMark, savePath, coopPath,
        friendsOnPlatform, isKnownFriend, canJoinSession, shouldPublish, shouldApplyInbox,
        markPatch, applyMarkToState, applyMarkToSave, isItemDone, toastText, panelHtml,
        createMemoryFs, wrapFirestore,
        bind, renderPanel, togglePartner, setPaused, publishMark, handleInboxEvent,
        refreshFriendSessions, restoreIfNeeded, onPlatformOrGameChange, listenInbox,
        loadPartners, leaveSession,
        _runtime: runtime
    };
}));
