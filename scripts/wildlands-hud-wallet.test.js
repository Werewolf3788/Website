// node scripts/wildlands-hud-wallet.test.js
// Wildlands Skills HUD: 5 icons, compact k display, k input, integer Firestore values.
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const root = path.join(__dirname, '..');
const uni = fs.readFileSync(path.join(root, 'games', 'Universal.js'), 'utf8');
const allHtml = fs.readFileSync(path.join(root, 'games', 'all.html'), 'utf8');
const sw = fs.readFileSync(path.join(root, 'sw.js'), 'utf8');
const wild = JSON.parse(fs.readFileSync(path.join(root, 'public', 'games', 'wildlands.json'), 'utf8'));

const hudIcons = {
    skill_points: 'skill_points.png',
    gasoline: 'gasoline.png',
    medication: 'medicine.png',
    comms: 'comms.png',
    food: 'food.png'
};

for (const file of Object.values(hudIcons)) {
    const p = path.join(root, 'Images', 'wildlands', 'hud-icons', file);
    assert.ok(fs.existsSync(p), `missing HUD icon ${file}`);
    const buf = fs.readFileSync(p);
    assert.strictEqual(buf[0], 0x89, `${file} is a PNG`);
    assert.ok(buf.includes(Buffer.from('IHDR')), `${file} has PNG IHDR`);
}

assert.deepStrictEqual((wild.resources || []).map(r => r.id), ['skill_points', 'gasoline', 'medication', 'comms', 'food'],
    'Wildlands resources stay in HUD order and keep existing Firestore ids');

assert.ok(uni.includes('function wmSiteRoot()'), 'HUD icons resolve through wmSiteRoot()');
assert.ok(uni.includes("Images/wildlands/hud-icons/"), 'HUD icons load from Images/wildlands/hud-icons/');
assert.ok(uni.includes('function formatCompactK('), 'compact k formatter is present');
assert.ok(uni.includes('function parseCompactNumber('), 'k parser is present');
assert.ok(uni.includes('type="text" inputmode="text"'), 'resource inputs accept the letter k');
assert.ok(uni.includes("box.title = label + ': ' + n"), 'HUD item tooltip keeps the exact integer after edits');
assert.ok(!/data-res="\$\{escapeHtml\(r\.id\)\}" type="number"/.test(uni), 'resource inputs are no longer type=number');
assert.ok(uni.includes("this.wallet[field] = n"), 'wallet still stores numeric resource amounts');
assert.ok(uni.includes("res_medication") || uni.includes("medication: { file: 'medicine.png'"), 'medication Firestore id is unchanged');
assert.ok(uni.includes("skill_points: { file: 'skill_points.png', label: 'Skill Points' }"), 'Skill Points uses the HUD icon');
assert.ok(uni.includes("medication: { file: 'medicine.png', label: 'Medicine' }"), 'Medicine uses medicine.png while keeping medication id');
assert.ok(allHtml.includes('Universal.js?v=20270101i'), 'cache-bust Universal.js after Wildlands high-res map tiles');
assert.ok(sw.includes("CACHE_NAME = 'ww-shell-v33'"), 'bump service worker cache after Wildlands high-res map tiles');

const none = () => null;
const app = { database: none };
const auth = () => ({ onAuthStateChanged() {}, signInAnonymously: async () => {} });
const ctx = {
    firebase: { apps: [], initializeApp: () => app, database: none, firestore: none, auth },
    console: { log() {}, warn() {}, error: console.error }, setTimeout, clearTimeout, setInterval: none, URLSearchParams, URL, addEventListener() {}, dispatchEvent() {}, CustomEvent: class {},
    location: { search: '?game=wildlands', pathname: '/games/all.html', href: 'https://entertainment-71888.web.app/games/all.html', hostname: 'entertainment-71888.web.app' },
    localStorage: { getItem: none, setItem() {} }, navigator: { userAgent: '' },
    document: {
        readyState: 'loading', addEventListener() {}, getElementById: none, querySelector: none, querySelectorAll: () => [],
        createElement: () => ({ setAttribute() {}, style: {} }), head: { appendChild() {} },
        documentElement: { style: { setProperty() {}, removeProperty() {} } },
        body: { prepend() {}, appendChild() {}, insertBefore() {}, style: { setProperty() {}, removeProperty() {} }, classList: { add() {}, remove() {}, toggle() {} } }
    }
};
ctx.window = ctx; ctx.self = ctx;
vm.createContext(ctx);
vm.runInContext(uni, ctx);

assert.strictEqual(ctx.formatCompactK(1), '1');
assert.strictEqual(ctx.formatCompactK(2625), '2625');
assert.strictEqual(ctx.formatCompactK(9550), '9550');
assert.strictEqual(ctx.formatCompactK(9999), '9999');
assert.strictEqual(ctx.formatCompactK(10000), '10k');
assert.strictEqual(ctx.formatCompactK(15000), '15k');
assert.strictEqual(ctx.formatCompactK(12500), '12.5k');
assert.strictEqual(ctx.formatCompactK(10100), '10.1k');
assert.strictEqual(ctx.formatCompactK(0), '0');

assert.strictEqual(ctx.parseCompactNumber('15k'), 15000);
assert.strictEqual(ctx.parseCompactNumber('15K'), 15000);
assert.strictEqual(ctx.parseCompactNumber('12.5k'), 12500);
assert.strictEqual(ctx.parseCompactNumber('10k'), 10000);
assert.strictEqual(ctx.parseCompactNumber('9550'), 9550);
assert.strictEqual(ctx.parseCompactNumber('15,000'), 15000);
assert.strictEqual(ctx.parseCompactNumber(' 12.5K '), 12500);
assert.strictEqual(ctx.parseCompactNumber(15000), 15000);
assert.strictEqual(ctx.parseCompactNumber(''), 0);
assert.strictEqual(ctx.parseCompactNumber('abc'), 0);
assert.strictEqual(ctx.parseCompactNumber('-3'), 0);

ctx.appState.wallet = { credits: 0, level: 1, xp: 0, xpNext: null, gameDay: 1, gameTime: '06:00', res_skill_points: 2625 };
ctx.appState.applyStateToUI = () => {};
ctx.appState.saveProgress = () => {};
ctx.appState.setWallet('res_gasoline', '15k');
assert.strictEqual(ctx.appState.wallet.res_gasoline, 15000, 'typing 15k stores the exact integer 15000');
assert.strictEqual(typeof ctx.appState.wallet.res_gasoline, 'number');
ctx.appState.setWallet('res_medication', '12.5k');
assert.strictEqual(ctx.appState.wallet.res_medication, 12500, 'typing 12.5k stores the exact integer 12500');
ctx.appState.setWallet('res_food', '15,000');
assert.strictEqual(ctx.appState.wallet.res_food, 15000);
ctx.appState.setWallet('res_comms', '9550');
assert.strictEqual(ctx.appState.wallet.res_comms, 9550);
assert.strictEqual(ctx.appState.wallet.res_skill_points, 2625, 'existing saved integers stay intact');

const firebaseIcon = ctx.wmHudIconUrl('skill_points.png');
assert.ok(firebaseIcon.includes('/Images/wildlands/hud-icons/skill_points.png'), 'Firebase HUD icon URL uses /Images/...');
assert.ok(!firebaseIcon.includes('/Website/Images/'), 'Firebase HUD icon URL has no GitHub Pages prefix');

ctx.location = { search: '?game=wildlands', pathname: '/Website/games/all.html', href: 'https://werewolf3788.github.io/Website/games/all.html', hostname: 'werewolf3788.github.io' };
ctx.document.querySelector = () => ({ src: 'https://werewolf3788.github.io/Website/games/Universal.js?v=20261229a' });
const pagesIcon = ctx.wmHudIconUrl('food.png');
assert.ok(pagesIcon.includes('/Website/Images/wildlands/hud-icons/food.png'), 'GitHub Pages HUD icon URL uses /Website/Images/...');

console.log('wildlands hud wallet ok');
