// Self-check: node scripts/platform-progress.test.js
// Runs games/Universal.js with fake Firebase and checks each platform keeps its own progress.
const fs = require('fs'), path = require('path'), vm = require('vm'), assert = require('assert');
const SID = '76561190000000000', APP = 460930;
const game = {
    gameId: 'wildlands', game: 'Wildlands', commId: 'NPWR1', platforms: { steam: { appId: APP } },
    trophies: [{ trophyId: 0, name: 'Platinum', rank: 'PLATINUM' }, { trophyId: 1, name: 'The Whole Story', rank: 'GOLD' }, { trophyId: 2, name: 'Fearless', rank: 'BRONZE' }],
    collectibles: { docs: { trophy_completes: [{ trophy: 'The Whole Story' }], items: [{ id: 'd1', name: 'a' }, { id: 'd2', name: 'b' }] }, guns: { items: [{ id: 'm40', name: 'M40A5' }, { id: 'ak', name: 'AK' }] }, hl: { platforms: ['ps', 'xbox'], items: [{ id: 'h1', name: 'Highlight' }] }, store: { items: [{ id: 'p0', name: 'Both' }, { id: 'p1', name: 'Steam pack', platforms: ['steam', 'pc'] }] }, sp: { items: [{ id: 's1', name: 'Skill Point #1 (+1)' }, { id: 's5', name: 'Skill Point #2 (+5)' }, { id: 's0', name: 'Skill Point #3' }] } },
    resources: [{ id: 'skill_points', name: 'Skill Points', from_collectibles: 'sp' }]
};
const rt = {
    '/platforms/steam_vanity/kev': SID,
    [`/platforms/steam_users/${SID}/ach/${APP}`]: { total: 2, got: 1, u: [['A2', 1]] },
    [`/platforms/steam_games/${APP}/ach`]: { A1: { n: 'The Whole Story' }, A2: { n: 'Fearless' } },
    '/psn/gamertags/kev/liveTrophyProgress/NPWR1': { 1: { trophyId: 1, earned: true } }
};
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
const earned = () => Object.values(st.trophies).filter(t => t.earned).map(t => t.name).sort().join();
const got = () => Object.values(st.collectibles).flatMap(g => Object.entries(g.items).filter(([, i]) => i.collected).map(([id]) => id)).sort().join();

(async () => {
    st.currentUser = { email: 'k@x.y' }; st.myFriendCode = 'KEV1'; st.psnGamertag = 'kev'; st.steamId = 'kev';
    docs[P('ps')] = { updatedAt: 1, trophies: { trophy_wildlands_0: { earned: true } }, collectibles: { guns: tick(['ak']) } };
    st.gameId = 'wildlands'; st.hydrateFromRawJson(game);

    // 1. PlayStation shows its own, then switching to a Steam save that doesn't exist yet shows only Steam's
    await st.switchPlatform('ps', false); await wait(20);
    assert.equal(earned(), 'Platinum,The Whole Story'); assert.equal(got(), 'ak,d1,d2');
    await st.switchPlatform('steam', false); await wait(20);
    assert.equal(earned(), 'Fearless'); assert.equal(got(), '');

    // 2. A tick made on Steam stays on Steam
    st.toggleItem('m40', 'collectible', 'guns'); await wait(1000);
    await st.switchPlatform('ps', false); await wait(20);
    assert.equal(got(), 'ak,d1,d2');
    await st.switchPlatform('xbox', false); await wait(20);
    assert.equal(earned(), ''); assert.equal(got(), '');
    await st.switchPlatform('steam', false); await wait(20);
    assert.equal(got(), 'm40');

    // 3. A Steam save an older version filled with PlayStation trophies cleans itself, in the database too
    docs[P('steam')] = { updatedAt: 1, sync: { keep: 1 }, campaignRank: 30, campaignRankSource: 'psn', trophies: { trophy_wildlands_0: { earned: true }, trophy_wildlands_1: { earned: true } }, collectibles: { docs: tick(['d1', 'd2']), guns: tick(['m40', 'ak']) } };
    await st.switchPlatform('ps', false); await st.switchPlatform('steam', false); await wait(1000);
    assert.equal(earned(), 'Fearless'); assert.equal(got(), 'ak,m40'); assert.equal(st.campaignRank, null);
    assert.equal(docs[P('steam')].trophies.trophy_wildlands_0.earned, false);
    assert.equal(docs[P('steam')].collectibles.docs.items.d1.collected, false);

    // 4. Same on Xbox through the saved "PSN ticked this" flag, once: a later tick by hand stays
    docs[P('xbox')] = { updatedAt: 1, trophies: { trophy_wildlands_1: { earned: true, psnSynced: true } }, collectibles: {} };
    await st.switchPlatform('xbox', false); await wait(1000);
    assert.equal(earned(), '');
    st.toggleItem('trophy_wildlands_1', 'trophy'); await wait(20);
    await st.switchPlatform('ps', false); await st.switchPlatform('xbox', false); await wait(20);
    assert.equal(earned(), 'The Whole Story');

    // 5. Start over clears this platform only
    await st.switchPlatform('steam', false); const ps = JSON.stringify(docs[P('ps')]);
    await st.startPlatformOver(); await wait(20);
    assert.equal(got(), ''); assert.equal(earned(), 'Fearless'); assert.equal(docs[P('steam')].sync.keep, 1);
    assert.equal(JSON.stringify(docs[P('ps')]), ps);

    // 6. A friend: their save on the platform you're viewing wins, else their latest one
    docs['user/RAY1/platform/ps/game/g'] = { updatedAt: 9 }; docs['user/RAY1/platform/steam/game/g'] = { updatedAt: 5 };
    const read = vm.runInContext('readFriendSave', ctx);
    assert.equal((await read(['RAY1'], ['ps', 'steam'], 'g', 'steam')).platform, 'steam');
    assert.equal((await read(['RAY1'], ['ps', 'steam'], 'g', 'xbox')).platform, 'ps');

    // 7. Ticked skill points add their value to the number, untick takes it off, a typed number is the whole total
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
    // 8. Items marked with "platforms" only exist there, and a tick on a hidden one survives a save
    const has = () => ['h1', 'p0', 'p1'].filter(id => Object.values(st.collectibles).some(g => g.items[id])).join();
    assert.equal(has(), 'p0,p1');
    docs[P('xbox')] = { updatedAt: 1, collectibles: { store: tick(['p1']) } };
    await st.switchPlatform('xbox', false); await wait(20); assert.equal(has(), 'h1,p0');
    st.toggleItem('p0', 'collectible', 'store'); await wait(1000);
    assert.equal(docs[P('xbox')].collectibles.store.items.p1.collected, true);
    await st.switchPlatform('ps', false); await wait(20); assert.equal(has(), 'h1,p0');
    console.log('ok: each platform keeps its own progress, ticked skill points add up');
    process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
