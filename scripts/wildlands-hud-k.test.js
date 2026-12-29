// node scripts/wildlands-hud-k.test.js
// Compact Wildlands HUD numbers and k-suffix parsing. Integers stay integers.
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');

function parseCompactNumber(raw) {
    if (typeof raw === 'number' && Number.isFinite(raw)) return Math.max(0, Math.round(raw));
    let s = String(raw == null ? '' : raw).trim().replace(/,/g, '').replace(/\s+/g, '');
    if (!s) return 0;
    const m = /^(-?\d+(?:\.\d+)?)([kK])?$/.exec(s);
    if (!m) return 0;
    let n = Number(m[1]);
    if (!Number.isFinite(n)) return 0;
    if (m[2]) n *= 1000;
    if (n < 0) return 0;
    return Math.round(n);
}
function walletResInt(value) {
    if (typeof value === 'number' && Number.isFinite(value)) return Math.max(0, Math.round(value));
    if (value == null || value === '') return 0;
    return parseCompactNumber(value);
}
function formatCompactHud(value) {
    const n = walletResInt(value);
    if (n < 10000) return String(n);
    const rounded = Math.round((n / 1000) * 100) / 100;
    return rounded.toFixed(2).replace(/\.?0+$/, '') + 'k';
}

assert.strictEqual(formatCompactHud(1), '1');
assert.strictEqual(formatCompactHud(2625), '2625');
assert.strictEqual(formatCompactHud(9550), '9550');
assert.strictEqual(formatCompactHud(9999), '9999');
assert.strictEqual(formatCompactHud(10000), '10k');
assert.strictEqual(formatCompactHud(15000), '15k');
assert.strictEqual(formatCompactHud(12500), '12.5k');
assert.strictEqual(formatCompactHud(10100), '10.1k');
assert.strictEqual(formatCompactHud(12345), '12.35k');
assert.strictEqual(formatCompactHud(0), '0');

assert.strictEqual(parseCompactNumber('15k'), 15000);
assert.strictEqual(parseCompactNumber('15K'), 15000);
assert.strictEqual(parseCompactNumber('12.5k'), 12500);
assert.strictEqual(parseCompactNumber('10k'), 10000);
assert.strictEqual(parseCompactNumber('9550'), 9550);
assert.strictEqual(parseCompactNumber('15,000'), 15000);
assert.strictEqual(parseCompactNumber(' 12.5 K '), 12500);
assert.strictEqual(parseCompactNumber('-4'), 0);
assert.strictEqual(parseCompactNumber('abc'), 0);
assert.strictEqual(parseCompactNumber(15000), 15000);

const uni = read('games/Universal.js');
const all = read('games/all.html');
assert.ok(uni.includes('function formatCompactHud'), 'compact HUD formatter lives in Universal.js');
assert.ok(uni.includes('function parseCompactNumber'), 'k parser lives in Universal.js');
assert.ok(uni.includes("type=\"text\" inputmode=\"text\""), 'resource inputs accept the letter k');
assert.ok(!/data-res="\$\{escapeHtml\(r\.id\)\}" type="number"/.test(uni), 'resource inputs are not type=number');
assert.ok(uni.includes("parseCompactNumber(value)"), 'setWallet stores parsed integers for resource fields');
assert.ok(uni.includes("this.wallet[field] = n"), 'wallet still writes a numeric field');
assert.ok(uni.includes('Images/wildlands/hud-icons/'), 'HUD icons resolve under Images/wildlands/hud-icons');
assert.ok(uni.includes('wmAssetUrl(') && uni.includes('wmSiteRoot()'), 'HUD icons use the site-root helper');
assert.ok(uni.includes("id: 'skill_points'") && uni.includes("file: 'skill_points.png'"), 'Skill Points icon');
assert.ok(uni.includes("id: 'gasoline'") && uni.includes("file: 'gasoline.png'"), 'Gasoline icon');
assert.ok(uni.includes("id: 'medication'") && uni.includes("file: 'medicine.png'"), 'Medicine icon keeps medication save key');
assert.ok(uni.includes("id: 'comms'") && uni.includes("file: 'comms.png'"), 'Comms icon');
assert.ok(uni.includes("id: 'food'") && uni.includes("file: 'food.png'"), 'Food icon');
assert.ok(uni.includes('wl-hud-bar'), 'Wildlands HUD bar markup');
assert.ok(uni.includes("slot.closest('.wl-hud-slot')") || uni.includes("el.closest('.wl-hud-slot')"), 'HUD slot tooltips refresh with the exact integer');
assert.ok(uni.includes('@media (max-width: 900px)'), 'tablet HUD layout');
assert.ok(uni.includes('@media (max-width: 560px)'), 'phone HUD layout');
assert.ok(all.includes('Universal.js?v=20261229d'), 'tracker cache-busts Universal.js');
assert.ok(read('sw.js').includes("ww-shell-v24"), 'service worker cache version bumped');

['skill_points', 'gasoline', 'medicine', 'comms', 'food'].forEach((name) => {
    assert.ok(fs.existsSync(path.join(root, 'Images', 'wildlands', 'hud-icons', name + '.png')), 'missing HUD icon ' + name);
});

function assetUrl(scriptSrc, p) {
    return new URL(String(p).replace(/^\/+/, ''), new URL('../', scriptSrc).href).href;
}
assert.strictEqual(
    assetUrl('https://werewolf3788.github.io/Website/games/Universal.js?v=20261229d', 'Images/wildlands/hud-icons/skill_points.png'),
    'https://werewolf3788.github.io/Website/Images/wildlands/hud-icons/skill_points.png'
);
assert.strictEqual(
    assetUrl('https://entertainment-71888.web.app/games/Universal.js?v=20261229d', 'Images/wildlands/hud-icons/food.png'),
    'https://entertainment-71888.web.app/Images/wildlands/hud-icons/food.png'
);

const wild = JSON.parse(read('public/games/wildlands.json'));
assert.deepStrictEqual(wild.resources.map((r) => r.id), ['skill_points', 'gasoline', 'medication', 'comms', 'food']);
assert.deepStrictEqual(wild.resources.map((r) => r.name), ['Skill Points', 'Gasoline', 'Medicine', 'Comms', 'Food']);

console.log('wildlands-hud-k.test.js ok');
