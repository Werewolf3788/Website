// node scripts/mobile-header-ads.test.js
// Guard mobile tracker title wrapping and the no-vignette AdSense helper.
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');

const all = read('games/all.html');
const css = read('assets/ww-shell.css');
const shell = read('assets/ww-shell.js');
const sw = read('sw.js');
const noVignette = read('assets/ads-no-vignette.js');

assert.ok(all.includes('width: 85vw'), 'desktop tracker keeps 85vw');
assert.ok(all.includes('max-width: 85vw'), 'desktop tracker keeps max-width 85vw');
assert.ok(all.includes('min-height: 64px'), 'tracker header can grow past the old fixed bar');
assert.ok(all.includes('height: auto'), 'tracker header height follows the wrapped title');
assert.ok(!/\.site-header \{[\s\S]*?(?<!min-)height: 64px;/.test(all), 'tracker header is no longer locked to 64px');
assert.ok(all.includes('#companionGameTitle'), 'game title stays in the header');
assert.ok(all.includes('overflow-wrap: anywhere'), 'long game titles wrap instead of overflowing');
assert.ok(all.includes('@media (max-width: 1100px)'), 'tablet header wrap rules');
assert.ok(all.includes('overflow-x: clip'), 'mobile overflow clip keeps the sticky header working');
assert.ok(css.includes('html.ww-shell-on .site-header'), 'shared shell lets the tracker header grow');
assert.ok(shell.includes('syncBarHeight'), 'sticky offsets follow the real header height');
assert.ok(shell.includes('--ww-bar-h'), 'header height is published as --ww-bar-h');
assert.ok(all.includes('ww-shell.js?v=20261229d'), 'tracker cache-busts the shell script');
assert.ok(all.includes('ww-shell.css?v=20261229d'), 'tracker cache-busts the shell stylesheet');
assert.ok(sw.includes("ww-shell-v23"), 'service worker cache version bumped');
assert.ok(sw.includes('assets/ads-no-vignette.js'), 'service worker caches the vignette helper');

assert.ok(noVignette.includes('data-google-vignette'), 'vignette helper uses the documented AdSense attribute');
assert.ok(all.includes('ads-no-vignette.js?v=20261229c'), 'tracker loads the vignette helper');
assert.ok(all.includes('adsbygoogle.js?client=ca-pub-2509348249117288'), 'tracker still loads AdSense Auto ads');
assert.ok(!all.includes('data-overlays="bottom"'), 'top anchor ads stay available');

const htmlFiles = [];
function walk(dir) {
    for (const name of fs.readdirSync(dir)) {
        if (name === 'node_modules' || name === '.git') continue;
        const p = path.join(dir, name);
        const st = fs.statSync(p);
        if (st.isDirectory()) walk(p);
        else if (name.endsWith('.html')) htmlFiles.push(p);
    }
}
walk(root);

const adPages = [];
for (const file of htmlFiles) {
    const text = fs.readFileSync(file, 'utf8');
    if (!text.includes('pagead2.googlesyndication.com/pagead/js/adsbygoogle.js')) continue;
    adPages.push(path.relative(root, file));
    assert.ok(text.includes('ads-no-vignette.js'), path.relative(root, file) + ' loads the vignette helper');
    assert.ok(!text.includes('data-overlays="bottom"'), path.relative(root, file) + ' does not force bottom-only anchors');
    assert.ok(!/ins[^>]*adsbygoogle/.test(text), path.relative(root, file) + ' has no separate interstitial slot');
}
assert.ok(adPages.length >= 25, 'found the AdSense pages');
assert.ok(adPages.includes('games/all.html'), 'tracker is in the AdSense audit');
assert.ok(adPages.includes('index.html'), 'home page is in the AdSense audit');

console.log('mobile-header-ads.test.js ok:', adPages.length, 'AdSense pages');
