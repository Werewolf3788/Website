// node scripts/wildlands-map-tiles.test.js
// High-res Wildlands map: 341 WebP tiles, path layout, and the zoomable tile layer.
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const root = path.join(__dirname, '..');
const uniPath = path.join(root, 'games', 'Universal.js');
const uni = fs.readFileSync(uniPath, 'utf8');
const allHtml = fs.readFileSync(path.join(root, 'games', 'all.html'), 'utf8');
const sw = fs.readFileSync(path.join(root, 'sw.js'), 'utf8');
const firebase = JSON.parse(fs.readFileSync(path.join(root, 'firebase.json'), 'utf8'));
const wild = JSON.parse(fs.readFileSync(path.join(root, 'public', 'games', 'wildlands.json'), 'utf8'));

execFileSync(process.execPath, ['--check', uniPath], { stdio: 'pipe' });

const overview = path.join(root, 'Images', 'wildlands', 'bolivia_world.jpg');
assert.ok(fs.existsSync(overview), 'bolivia_world.jpg overview exists');
const jpg = fs.readFileSync(overview);
assert.strictEqual(jpg[0], 0xff);
assert.strictEqual(jpg[1], 0xd8);
function jpegSize(buf) {
    let i = 2;
    while (i < buf.length - 8) {
        if (buf[i] !== 0xff) { i++; continue; }
        const marker = buf[i + 1];
        if (marker === 0xc0 || marker === 0xc1 || marker === 0xc2) {
            return { h: buf.readUInt16BE(i + 5), w: buf.readUInt16BE(i + 7), progressive: marker === 0xc2 };
        }
        if (marker === 0xd8 || marker === 0xd9 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd9)) { i += 2; continue; }
        i += 2 + buf.readUInt16BE(i + 2);
    }
    return null;
}
const dim = jpegSize(jpg);
assert.ok(dim && dim.w === 1024 && dim.h === 1024, 'overview is 1024×1024');
assert.ok(dim.progressive, 'overview is a progressive JPEG');

const tileRoot = path.join(root, 'Images', 'wildlands', 'map-tiles');
let count = 0;
for (let z = 0; z <= 4; z++) {
    const n = 1 << z;
    for (let x = 0; x < n; x++) {
        for (let y = 0; y < n; y++) {
            const rel = `${z}/${x}/${y}.webp`;
            const p = path.join(tileRoot, rel);
            assert.ok(fs.existsSync(p), `missing tile ${rel}`);
            const buf = fs.readFileSync(p);
            assert.ok(buf.slice(0, 4).toString() === 'RIFF' && buf.slice(8, 12).toString() === 'WEBP', `${rel} is WebP`);
            count++;
        }
    }
}
assert.strictEqual(count, 341, 'tile pyramid has 341 files');
const found = [];
(function walk(dir) {
    for (const name of fs.readdirSync(dir)) {
        const p = path.join(dir, name);
        if (fs.statSync(p).isDirectory()) walk(p);
        else if (name.endsWith('.webp')) found.push(p);
    }
})(tileRoot);
assert.strictEqual(found.length, 341, 'no extra WebP tiles outside the z/x/y layout');

assert.strictEqual(wild.world_map.image_url, '/Images/wildlands/bolivia_world.jpg');
let pins = 0;
for (const g of Object.values(wild.collectibles || {})) {
    const items = g && g.items ? (Array.isArray(g.items) ? g.items : Object.values(g.items)) : [];
    for (const it of items) if (it && it.map_x != null && it.map_y != null) pins++;
}
assert.strictEqual(pins, 805, 'all 805 Wildlands map pins keep their coordinates');

assert.ok(uni.includes("WM_TILE_DIR = '/Images/wildlands/map-tiles/'"), 'tiles load from /Images/wildlands/map-tiles/');
assert.ok(uni.includes('id="wmTiles"'), 'tile container is rendered on the Wildlands map');
assert.ok(uni.includes('pointer-events: none'), 'tile layer does not steal pin taps');
assert.ok(uni.includes('Math.ceil(Math.log2(raw))'), 'zoom level uses the rendered-width log2 formula');
assert.ok(uni.includes('WM_TILE_MAX_Z = 4'), 'tile zoom tops out at native z=4');
assert.ok(uni.includes('WM_MAX_ZOOM = 16'), 'map zoom still goes to 16× so 7680 detail is reachable');
assert.ok(uni.includes('wmUpdateTiles()'), 'tiles refresh on zoom/pan/resize');
assert.ok(uni.includes("WM_TILE_DIR + z + '/' + x + '/' + y"), 'tile URLs follow {z}/{x}/{y}.webp');
assert.ok(uni.includes('width: min(100%, 80vh)'), 'Wildlands map stays square so tiles are not stretched');
assert.ok(uni.includes('wm-tile'), 'tiles are drawn as background layers behind the pins');
assert.ok(uni.includes('const bleed = 1 / s'), 'tile bleed stays one screen pixel after zoom scaling');
assert.ok(!uni.includes('tileW + 1'), 'tiles are not oversized by a full CSS pixel inside the scaled map');
assert.ok(uni.includes('wmMapImageSrc(wm.image_url)'), 'overview image is cache-busted');
assert.ok(allHtml.includes('Universal.js?v=20270101d'), 'cache-bust Universal.js after high-res map tiles');
assert.ok(sw.includes("CACHE_NAME = 'ww-shell-v28'"), 'bump service worker cache after high-res map tiles');

const headers = (firebase.hosting && firebase.hosting.headers) || [];
assert.ok(headers.some((h) => h.source === '/Images/wildlands/map-tiles/**'), 'Firebase Hosting caches the Wildlands tile pyramid');
assert.ok(!(firebase.hosting.ignore || []).some((p) => String(p).includes('Images')), 'Images/ is hosted');

function tileZoom(renderedMapWidthPx, dpr) {
    const raw = (renderedMapWidthPx * Math.min(dpr || 1, 2)) / 480;
    if (!(raw > 0)) return 0;
    return Math.min(4, Math.max(0, Math.ceil(Math.log2(raw))));
}
assert.strictEqual(tileZoom(480, 1), 0);
assert.strictEqual(tileZoom(481, 1), 1);
assert.strictEqual(tileZoom(7680, 1), 4);
assert.strictEqual(tileZoom(20000, 2), 4);

console.log('wildlands map tiles ok:', count, 'tiles,', pins, 'pins');
