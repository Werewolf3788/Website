// node scripts/wildlands-unidad.test.js
// Unidad camps, F.O.B.s, M.O.B.s, and Observation Posts get a purple map ring and card badge.
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const root = path.join(__dirname, '..');
const uni = fs.readFileSync(path.join(root, 'games', 'Universal.js'), 'utf8');
const wild = JSON.parse(fs.readFileSync(path.join(root, 'public', 'games', 'wildlands.json'), 'utf8'));

assert.ok(uni.includes('function isUnidadSite(it, group)'), 'Unidad detector exists');
assert.ok(uni.includes('wm-pin.unidad'), 'Unidad map pins get a purple ring');
assert.ok(uni.includes('game-item-card.unidad'), 'Unidad item cards get a purple highlight');
assert.ok(uni.includes('unidad-badge'), 'Unidad cards and map popups show a purple badge');
assert.ok(uni.includes('Unidad</span>'), 'map legend includes Unidad');

const none = () => null;
const app = { database: none };
const ctx = {
    firebase: { apps: [], initializeApp: () => app, database: none, firestore: none, auth: () => ({ onAuthStateChanged() {}, setPersistence() {} }) },
    console: { log() {}, warn() {}, error: console.error }, setTimeout, clearTimeout, setInterval: none, URLSearchParams, URL,
    addEventListener() {}, dispatchEvent() {}, CustomEvent: class {},
    location: { search: '?game=wildlands', pathname: '/games/all.html', href: 'https://x/games/all.html' },
    localStorage: { getItem: none, setItem() {} }, navigator: { userAgent: '' },
    document: { readyState: 'loading', addEventListener() {}, getElementById: none, querySelector: none, querySelectorAll: () => [], createElement: () => ({ setAttribute() {}, style: {} }), head: { appendChild() {} }, documentElement: { style: { setProperty() {}, removeProperty() {} } }, body: { prepend() {}, appendChild() {}, insertBefore() {}, style: { setProperty() {}, removeProperty() {} }, classList: { add() {}, remove() {}, toggle() {} } } }
};
ctx.window = ctx; ctx.self = ctx;
vm.createContext(ctx);
vm.runInContext(uni, ctx);

assert.strictEqual(ctx.isUnidadSite({ location: 'Just east of F.O.B. Buitre' }, 'weapons_by_province'), true);
assert.strictEqual(ctx.isUnidadSite({ location: 'At Observation Post' }, 'skill_points'), true);
assert.strictEqual(ctx.isUnidadSite({ location: 'South of M.O.B. Condor' }, 'kingslayer_files'), true);
assert.strictEqual(ctx.isUnidadSite({ name: 'The Meeting', location: 'East of Unidad Military Hospital' }, 'kingslayer_files'), true);
assert.strictEqual(ctx.isUnidadSite({ name: 'The Heist', location: 'Just west of Pucamayu', guide: 'A Unidad report about the attack of a convoy.' }, 'kingslayer_files'), false, 'lore that only mentions Unidad in the write-up stays unmarked');
assert.strictEqual(ctx.isUnidadSite({ name: 'Jaguar MOB Security Audit Report', location: 'At Huma Chua' }, 'kingslayer_files'), false, 'a file named after a MOB stays unmarked when the pickup is not at that base');
assert.strictEqual(ctx.isUnidadSite({ name: 'Unidad Fleet', location: 'In-game Store → Highlights · 800 credits' }, 'store_highlights'), false);
assert.strictEqual(ctx.isUnidadSite({ name: 'Unidad Helicopter', location: 'In-game Store → Collections → Unidad Fleet' }, 'store_collections'), false);
assert.strictEqual(ctx.isUnidadSite({ location: 'Just west of Combat Outpost' }, 'weapons_by_province'), false, 'Santa Blanca combat outposts stay unmarked');
assert.strictEqual(ctx.isUnidadSite({ location: 'At Ocoro Base' }, 'weapons_by_province'), false, 'generic cartel bases stay unmarked');

let mapped = 0, unidadMapped = 0;
Object.entries(wild.collectibles || {}).forEach(([g, grp]) => {
    const items = Array.isArray(grp.items) ? grp.items : Object.values(grp.items || {});
    items.forEach(it => {
        if (!it || it.map_x == null) return;
        mapped++;
        if (ctx.isUnidadSite(it, g)) unidadMapped++;
    });
});
assert.ok(mapped > 100, 'Wildlands catalog still has mapped collectibles');
assert.ok(unidadMapped >= 20, 'mapped Unidad / F.O.B. / Observation Post sites are detected');
assert.ok(unidadMapped < mapped, 'Unidad highlighting does not paint every pin purple');

console.log('wildlands unidad ok:', unidadMapped, 'mapped Unidad sites of', mapped);
