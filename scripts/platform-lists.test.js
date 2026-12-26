// node scripts/platform-lists.test.js
// A section or item marked with "platforms" only shows there, and a save keeps ticks on hidden ones.
'use strict';
const assert = require('assert'), fs = require('fs'), path = require('path'), vm = require('vm');
const none = () => null;
const app = { database: none }, auth = () => ({ onAuthStateChanged() {}, signInAnonymously: async () => {} });
const ctx = {
    firebase: { apps: [], initializeApp: () => app, database: none, firestore: none, auth },
    console: { log() {}, warn() {}, error: console.error }, setTimeout, clearTimeout, setInterval: none, URLSearchParams, URL, addEventListener() {}, dispatchEvent() {}, CustomEvent: class {},
    location: { search: '?game=wildlands', pathname: '/', href: 'https://x/' }, localStorage: { getItem: none, setItem() {} }, navigator: { userAgent: '' },
    document: { readyState: 'loading', addEventListener() {}, getElementById: none, querySelector: none, querySelectorAll: () => [], createElement: () => ({ setAttribute() {}, style: {} }), head: { appendChild() {} }, documentElement: { style: { setProperty() {}, removeProperty() {} } }, body: { prepend() {}, appendChild() {}, insertBefore() {}, style: { setProperty() {}, removeProperty() {} }, classList: { add() {}, remove() {}, toggle() {} } } }
};
ctx.window = ctx; ctx.self = ctx;
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(path.join(__dirname, '../games/Universal.js'), 'utf8'), ctx);
vm.runInContext('applyGameBackground = searchGamePosterArt = () => {}; appState.applyStateToUI = () => {};', ctx);   // screen work only
const st = ctx.appState;
const data = JSON.parse(fs.readFileSync(path.join(__dirname, '../public/games/wildlands.json'), 'utf8'));
const show = (plat) => { st.platform = plat; st.resetProgressState(); st.hydrateFromRawJson(data); return st.collectibles; };

for (const plat of ['ps', 'xbox']) {
    const c = show(plat);
    assert.ok(c.store_highlights.items.store_hl_r6_collection && c.store_collections.items.store_cl_drilling);
    assert.ok(!Object.keys(c.store_collections.items).some(id => id.startsWith('store_steam_')), plat);
}
const steam = show('steam');
assert.ok(!steam.store_highlights && steam.store_collections.items.store_cl_drilling && steam.store_collections.items.store_steam_predator);

st.applyPayload({ collectibles: { store_highlights: { items: { store_hl_r6_collection: { collected: true } } } } });
ctx.st = st;
assert.equal(vm.runInContext('slimCollectibles(st.collectibles, st._keptSaved)', ctx).store_highlights.items.store_hl_r6_collection.collected, true);
console.log('platform-lists ok');
process.exit(0);
