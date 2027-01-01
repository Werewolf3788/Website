// node scripts/mobile-games-nav.test.js
// Mobile games pages load the same site menu bar as the rest of the site.
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const mobile = path.join(root, 'games', 'mobile');
const pages = fs.readdirSync(mobile).filter((f) => f.endsWith('.html')).map((f) => path.join(mobile, f));
pages.push(path.join(mobile, 'log', 'index.html'));

assert.ok(pages.length >= 20, 'expected the mobile games hub and individual games');

for (const file of pages) {
    const html = fs.readFileSync(file, 'utf8');
    const rel = path.relative(root, file);
    assert.ok(html.includes('sitenav.js?v=20261229e'), rel + ' loads the shared site-nav script');
    assert.ok(html.includes('sitenav.css?v=20261229c'), rel + ' loads the shared site-nav styles');
}

const nav = fs.readFileSync(path.join(mobile, 'js', 'sitenav.js'), 'utf8');
const css = fs.readFileSync(path.join(mobile, 'css', 'sitenav.css'), 'utf8');
const shell = fs.readFileSync(path.join(root, 'assets', 'ww-shell.js'), 'utf8');
const sw = fs.readFileSync(path.join(root, 'sw.js'), 'utf8');

assert.ok(nav.includes("assets/ww-shell.js?v=' + V") && nav.includes("V = '20261229e'"), 'site-nav loads the shared shell');
assert.ok(css.includes('100dvh - var(--ww-mg-top)'), 'canvas games get an explicit play-area height');
assert.ok(nav.includes('window !== window.top'), 'embedded Bastion frames skip a second menu');
assert.ok(css.includes('--ww-mg-top'), 'game layout reserves the top bar');
assert.ok(css.includes('--ww-mg-bottom'), 'game layout reserves the phone bottom bar');
assert.ok(css.includes('html.ww-mg-canvas'), 'fullscreen canvas games keep a play area between the bars');
assert.ok(css.includes('html.ww-mg-fit #app'), 'column games shrink to fit under the menu');
assert.ok(shell.includes('MOBILE_GAME'), 'shell leaves mobile-game auto-update rules alone');
assert.ok(sw.includes("CACHE_NAME = 'ww-shell-v32'"), 'service worker cache version bumped');
assert.ok(sw.includes('assets/ww-shell.js?v=20261229e'), 'service worker caches the new shell script');

console.log('mobile games nav ok');
