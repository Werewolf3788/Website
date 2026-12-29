// node scripts/wildlands-map-tiles.test.js
// Guides4Gamers 7680×7680 tile pyramid for the Wildlands world map.
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');

const tilesRoot = path.join(root, 'Images', 'wildlands', 'map-tiles');
let count = 0;
for (let z = 0; z <= 4; z++) {
    const n = 1 << z;
    for (let x = 0; x < n; x++) {
        for (let y = 0; y < n; y++) {
            const file = path.join(tilesRoot, String(z), String(x), y + '.webp');
            assert.ok(fs.existsSync(file), 'missing tile ' + z + '/' + x + '/' + y);
            count++;
        }
    }
}
assert.strictEqual(count, 341, 'tile pyramid has 341 WebP tiles');
assert.ok(fs.existsSync(path.join(root, 'Images', 'wildlands', 'bolivia_world.jpg')), 'overview fallback exists');

const uni = read('games/Universal.js');
const all = read('games/all.html');
assert.ok(uni.includes('id="wmTiles"'), 'tile layer is in the map markup');
assert.ok(uni.includes('pointer-events: none'), 'tile layer ignores pointer events');
assert.ok(uni.includes('Images/wildlands/map-tiles/'), 'tiles resolve under Images/wildlands/map-tiles');
assert.ok(uni.includes('wmAssetUrl(') && uni.includes('wmSiteRoot()'), 'tile URLs use the GitHub Pages site-root helper');
assert.ok(uni.includes('Math.ceil(Math.log2(px / WM_TILE_PX))'), 'zoom level follows rendered map size');
assert.ok(uni.includes('const WM_MAX_ZOOM = 16'), 'map can zoom in far enough for 7680 detail');
assert.ok(uni.includes('wmUpdateTiles()'), 'tiles refresh on zoom/pan/resize');
assert.ok(all.includes('Universal.js?v=20261229b'), 'tracker cache-busts Universal.js');
assert.ok(read('sw.js').includes("ww-shell-v20"), 'service worker cache version bumped');

function siteRoot(scriptSrc) { return new URL('../', scriptSrc).href; }
function assetUrl(scriptSrc, p) { return new URL(String(p).replace(/^\/+/, ''), siteRoot(scriptSrc)).href; }
assert.strictEqual(
    assetUrl('https://werewolf3788.github.io/Website/games/Universal.js?v=20261229b', 'Images/wildlands/map-tiles/4/15/15.webp'),
    'https://werewolf3788.github.io/Website/Images/wildlands/map-tiles/4/15/15.webp'
);
assert.strictEqual(
    assetUrl('https://entertainment-71888.web.app/games/Universal.js?v=20261229b', '/Images/wildlands/bolivia_world.jpg'),
    'https://entertainment-71888.web.app/Images/wildlands/bolivia_world.jpg'
);

function tileZ(renderedMapWidthPx, dpr) {
    const px = Math.max(1, Number(renderedMapWidthPx) || 1) * Math.min(dpr || 1, 2);
    return Math.min(4, Math.max(0, Math.ceil(Math.log2(px / 480))));
}
assert.strictEqual(tileZ(400, 1), 0);
assert.strictEqual(tileZ(640, 1), 1);
assert.strictEqual(tileZ(640, 2), 2);
assert.strictEqual(tileZ(640 * 16, 2), 4);

const wild = JSON.parse(read('public/games/wildlands.json'));
assert.strictEqual(wild.world_map.image_url, '/Images/wildlands/bolivia_world.jpg');
let pins = 0;
for (const layer of wild.world_map.layers) {
    for (const it of wild.collectibles[layer.group].items) {
        if (it.map_x != null && it.map_y != null) pins++;
    }
}
assert.strictEqual(pins, 805, 'all 805 map pins stay in place');

console.log('wildlands-map-tiles.test.js ok');
