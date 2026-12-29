// Self-check: node scripts/skill-points.test.js
// Runs games/Universal.js with fake Firebase and checks ticked skill points add to the Skill Points number.
const fs = require('fs'), path = require('path'), vm = require('vm'), assert = require('assert');
const game = {
    gameId: 'wildlands', game: 'Wildlands',
    collectibles: { sp: { items: [{ id: 's1', name: 'Skill Point #1 (+1)' }, { id: 's5', name: 'Skill Point #2 (+5)' }, { id: 's0', name: 'Skill Point #3' }] } },
    resources: [{ id: 'skill_points', name: 'Skill Points', from_collectibles: 'sp' }]
};
const rt = {};
const docs = {};
const merge = (a, b) => { for (const k in b) { if (b[k] && typeof b[k] === 'object' && !Array.isArray(b[k])) merge(a[k] && typeof a[k] === 'object' ? a[k] : (a[k] = {}), b[k]); else a[k] = b[k]; } return a; };
const clone = (o) => JSON.parse(JSON.stringify(o));
const node = (p) => ({
    collection: (c) => node(p + '/' + c), doc: (d) => node(p + '/' + d), path: p,
    get: async () => { const d = docs[p] && clone(docs[p]); return { exists: !!d, data: () => d }; },
    set: async (v, o) => { const d = docs[p] || (docs[p] = {}); if (o && o.mergeFields) o.mergeFields.forEach(k => { d[k] = clone(v[k]); }); else merge(d, clone(v)); },
    onSnapshot: () => () => {}
});
const firestore = Object.assign(() => fsdb, { FieldValue: { serverTimestamp: () => 1 } });
const fsdb = { collection: (c) => node(c), batch: () => { const q = []; return { set: (r, v, o) => q.push([r, v, o]), commit: async () => { for (const [r, v, o] of q) await r.set(v, o); } }; } };
const el = () => new Proxy(function () {}, { get: (t, k) => k === 'style' || k === 'classList' || k === 'dataset' ? el() : k === Symbol.toPrimitive ? () => '' : k === 'then' ? undefined : (t[k] !== undefined ? t[k] : () => {}), set: () => true });
const ref = (p) => ({ once: async () => ({ val: () => (rt[p] === undefined ? null : clone(rt[p])), exists: () => p in rt }), on() {}, off() {}, set: async () => {} });
const auth = Object.assign(() => ({ onAuthStateChanged() {}, signInAnonymously: async () => {} }), {});
const ctx = {
    console: { log() {}, warn() {}, error: console.error }, setTimeout, clearTimeout, setInterval, clearInterval, URLSearchParams, URL, CustomEvent: class {}, Event: class {}, IntersectionObserver: class { observe() {} }, MutationObserver: class { observe() {} },
    location: { search: '?game=wildlands', pathname: '/', href: 'https://x/' }, localStorage: { getItem: () => null, setItem() {}, removeItem() {} }, confirm: () => true,
    navigator: { userAgent: '' }, history: { replaceState() {} }, addEventListener() {}, dispatchEvent() {}, matchMedia: () => ({ matches: false, addEventListener() {} }),
    document: { readyState: 'loading', addEventListener() {}, getElementById: () => null, querySelector: () => null, querySelectorAll: () => [], createElement: el, head: el(), body: el(), documentElement: el() },
    firebase: { apps: [], initializeApp: (c, n) => ({ name: n }), database: () => ({ ref }), firestore, auth }
};
ctx.window = ctx; ctx.globalThis = ctx; ctx.self = ctx;
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(path.join(__dirname, '../games/Universal.js'), 'utf8'), ctx);
const st = ctx.appState, wait = (ms) => new Promise(r => setTimeout(r, ms));
const P = (plat) => `user/KEV1/platform/${plat}/game/wildlands`;
const tick = (items) => ({ items: Object.fromEntries(items.map(i => [i, { collected: true }])) });

(async () => {
    st.currentUser = { email: 'k@x.y' }; st.myFriendCode = 'KEV1';
    st.gameId = 'wildlands'; st.hydrateFromRawJson(game);

    await st.switchPlatform('steam', false); await wait(20);

    // Ticked skill points add their value to the number, untick takes it off, a typed number is the whole total
    const sp = () => st.wallet.res_skill_points, flip = (id) => st.toggleItem(id, 'collectible', 'sp');
    assert.equal(sp(), 0);
    flip('s5'); assert.equal(sp(), 5); flip('s1'); assert.equal(sp(), 6); flip('s0'); assert.equal(sp(), 6);
    flip('s1'); assert.equal(sp(), 5);
    st.setWallet('res_skill_points', '20'); assert.equal(sp(), 20);
    flip('s1'); assert.equal(sp(), 21); flip('s5'); assert.equal(sp(), 16);
    st.setWallet('res_skill_points', '0'); assert.equal(sp(), 0); st.applyStateToUI(); assert.equal(sp(), 0);
    flip('s1'); assert.equal(sp(), 0); flip('s1'); assert.equal(sp(), 0); flip('s5'); assert.equal(sp(), 5);
    await wait(20); await st.switchPlatform('xbox', false); await wait(20); assert.equal(sp(), 0);   // another platform
    await st.switchPlatform('steam', false); await wait(20); assert.equal(sp(), 5);                   // reloading adds nothing twice
    // Saves from before this: 0 picks up what is ticked, a typed number is left alone
    for (const [typed, want] of [[0, 6], [12, 12]]) {
        docs[P('xbox')] = { updatedAt: 1, wallet: { res_skill_points: typed }, collectibles: { sp: tick(['s1', 's5']) } };
        await st.switchPlatform('xbox', false); await wait(20); assert.equal(sp(), want);
        await st.switchPlatform('steam', false); await wait(20);
    }
    console.log('ok: ticked skill points add up');
    process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
