// node scripts/wildlands-map-icons.test.js
// Wildlands map pins use the transparent category icons and stay icon-only.
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const uni = fs.readFileSync(path.join(root, 'games', 'Universal.js'), 'utf8');
const allHtml = fs.readFileSync(path.join(root, 'games', 'all.html'), 'utf8');
const sw = fs.readFileSync(path.join(root, 'sw.js'), 'utf8');
const wild = JSON.parse(fs.readFileSync(path.join(root, 'public', 'games', 'wildlands.json'), 'utf8'));

const icons = {
    bonus_medal_locations: 'bonus-medal.png',
    accessory_cases: 'accessory-case.png',
    weapons_by_province: 'weapon-case.png',
    skill_points: 'skill-point.png',
    kingslayer_files: 'kingslayer-file.png',
    major_intel: 'major-intel.png',
    intel: 'intel.png'
};

for (const file of new Set(Object.values(icons))) {
    const p = path.join(root, 'Images', 'wildlands', 'map-icons', file);
    assert.ok(fs.existsSync(p), `missing map icon ${file}`);
    const buf = fs.readFileSync(p);
    assert.strictEqual(buf[0], 0x89, `${file} is a PNG`);
    assert.ok(buf.includes(Buffer.from('IHDR')), `${file} has PNG IHDR`);
}

assert.ok(uni.includes("WM_MAP_ICON_DIR = '/Images/wildlands/map-icons/'"), 'pins load icons from /Images/wildlands/map-icons/');
for (const [group, file] of Object.entries(icons)) {
    assert.ok(uni.includes(`${group}: '${file}'`), `${group} maps to ${file}`);
}
assert.ok(uni.includes("gunsmith_scopes: 'accessory-case.png'"), 'gunsmith parts use the accessory case icon');
assert.ok(uni.includes("if (/major[_\\s-]*intel/.test(s)) return 'major-intel.png';"), 'Major Intel fallback uses the yellow folder icon');
assert.ok(uni.includes("if (/intel/.test(s)) return 'intel.png';"), 'regular Intel fallback keeps the white ! icon');
assert.ok(uni.includes('wm-pin-fallback'), 'unknown categories keep an icon-only fallback pin');
assert.ok(uni.includes('drop-shadow'), 'icon pins have a dark drop-shadow');
assert.ok(!/wm-pin[^>]*>\$\{escapeHtml\(\(it\.name/.test(uni), 'pins do not render item names beside the icon');
assert.ok(uni.includes('title="${title}"'), 'pins keep a native title tooltip');
assert.ok(uni.includes('wmShowPop'), 'clicking a pin still opens the info card');

const layers = (wild.world_map && wild.world_map.layers) || [];
assert.ok(layers.length >= 7, 'Wildlands world map still has its collectible layers');
for (const layer of layers) {
    assert.ok(icons[layer.group], `layer ${layer.group} has a mapped icon`);
}

assert.ok(allHtml.includes('Universal.js?v=20270101f'), 'cache-bust Universal.js after Wildlands high-res map tiles');
assert.ok(sw.includes("CACHE_NAME = 'ww-shell-v30'"), 'bump service worker cache after Wildlands high-res map tiles');
assert.ok(uni.includes('.wm-count { margin-left: auto; flex: 0 0 auto;'), 'map counter is a padded high-contrast pill');
assert.ok(uni.includes('color: #f8fafc;'), 'map counter text is near-white');
assert.ok(uni.includes('.wm-meter { flex: 1 1 120px;'), 'wallet progress bars no longer share the map toolbar class');
assert.ok(!uni.includes('.wm-bar > span { display: block; height: 100%; background: linear-gradient(90deg, #f59e0b, #22c55e); }'), 'map toolbar count span is not painted with the progress gradient');

console.log('wildlands map icons ok');
