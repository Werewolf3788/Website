// node scripts/legacy-ids.test.js
// Removed Gunsmith scope ticks still mark the matching Accessory Case, and unchecking clears both.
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
vm.runInContext('applyGameBackground = searchGamePosterArt = () => {}; appState.applyStateToUI = () => {}; appState.saveProgress = () => {};', ctx);
const st = ctx.appState;
const data = JSON.parse(fs.readFileSync(path.join(__dirname, '../public/games/wildlands.json'), 'utf8'));

assert.ok(!data.collectibles.gunsmith_scopes, 'Gunsmith Scopes category is gone');
const ac = data.collectibles.accessory_cases.items.find((it) => it.id === 'ac_monte_puncu_02');
assert.deepStrictEqual(ac.legacy_ids, ['part_scope_digital_scope']);
assert.strictEqual(ac.code, 'AC-MPU-02');
assert.ok(data.collectibles.accessory_cases.items.find((it) => it.id === 'ac_san_mateo_04').location_images.length >= 4);

st.platform = 'ps';
st.resetProgressState();
st.hydrateFromRawJson(data);
assert.ok(!st.collectibles.gunsmith_scopes);
assert.ok(st.collectibles.accessory_cases.items.ac_monte_puncu_02.legacy_ids.includes('part_scope_digital_scope'));

st.applyPayload({
    collectibles: {
        gunsmith_scopes: { items: { part_scope_digital_scope: { collected: true } } },
        accessory_cases: { items: { ac_ocoro_02: { collected: true } } }
    }
});
assert.strictEqual(st.collectibles.accessory_cases.items.ac_monte_puncu_02.collected, true, 'legacy Gunsmith tick marks the Accessory Case');
assert.strictEqual(st.collectibles.accessory_cases.items.ac_ocoro_02.collected, true);
assert.strictEqual(st._keptSaved.gunsmith_scopes.part_scope_digital_scope.collected, true);

st.recalculateMetrics();
const acDone = Object.values(st.collectibles.accessory_cases.items).filter((it) => it.collected).length;
assert.strictEqual(acDone, 2, 'legacy + current ticks count once each');

st.toggleItem('ac_monte_puncu_02', 'collectible', 'accessory_cases');
assert.strictEqual(st.collectibles.accessory_cases.items.ac_monte_puncu_02.collected, false, 'uncheck clears the Accessory Case');
assert.strictEqual(st._keptSaved.gunsmith_scopes.part_scope_digital_scope.collected, false, 'uncheck also clears the legacy Gunsmith id');

st.resetProgressState();
st.hydrateFromRawJson(data);
st.applyPayload({
    collectibles: {
        gunsmith_scopes: { items: { part_scope_digital_scope: { collected: true } } },
        accessory_cases: { items: { ac_monte_puncu_02: { collected: true } } }
    }
});
st.recalculateMetrics();
const both = Object.values(st.collectibles.accessory_cases.items).filter((it) => it.collected).length;
assert.strictEqual(both, 1, 'checking both ids still counts as one Accessory Case');

ctx.st = st;
const slim = vm.runInContext('slimCollectibles(st.collectibles, st._keptSaved)', ctx);
assert.strictEqual(slim.accessory_cases.items.ac_monte_puncu_02.collected, true);
assert.strictEqual(slim.gunsmith_scopes.items.part_scope_digital_scope.collected, true, 'save still keeps the old id until the player unchecks');

console.log('legacy-ids ok');
