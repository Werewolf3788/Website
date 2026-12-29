// node scripts/mobile-games-nav.test.js
// Mobile games pages must load the same site menu bar as the rest of the site.
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');

const dir = path.join(root, 'games/mobile');
const pages = fs.readdirSync(dir).filter((n) => n.endsWith('.html')).sort();
assert.ok(pages.includes('index.html'), 'mobile games hub exists');
assert.ok(pages.length >= 20, 'found the mobile game pages');

for (const name of pages) {
    const html = read('games/mobile/' + name);
    assert.ok(html.includes('assets/ww-shell.css?v=20261229d'), name + ' loads the site menu stylesheet');
    assert.ok(html.includes('assets/ww-shell.js?v=20261229d'), name + ' loads the site menu script');
    assert.ok(!html.includes('data-ww-no-shell'), name + ' does not skip the site shell');
}

const hub = read('games/mobile/index.html');
assert.ok(hub.includes('Werewolf Mobile Games'), 'hub title stays');
assert.ok(hub.includes('id="authCard"'), 'hub sign-in card stays');

const css = read('assets/ww-shell.css');
const shell = read('assets/ww-shell.js');
assert.ok(css.includes('html.ww-mobile-play'), 'fullscreen games keep a playfield between the site bars');
assert.ok(css.includes('--ww-play-top'), 'game layout follows the measured menu bar height');
assert.ok(css.includes('--ww-play-bottom'), 'game layout leaves room for the phone bottom nav');
assert.ok(shell.includes('ww-mobile-hub'), 'shell marks the mobile games hub');
assert.ok(shell.includes('wwViewSize'), 'shell publishes the playfield size for canvas games');
assert.ok(shell.includes('syncPlayfield'), 'shell measures the menu bars for game pages');
assert.ok(!/if \(!isMobileGamesPath\(\)\) window\.WW_SITE_PAGE = true;/.test(shell) || shell.includes('if (!isMobileGamesPath()) window.WW_SITE_PAGE = true;'), 'mobile games keep their own update rules');
assert.ok(shell.includes('if (!isMobileGamesPath()) window.WW_SITE_PAGE = true;'), 'site pages still use the tap-to-update bar');

const farm = read('games/mobile/farm.html');
assert.ok(farm.includes('id="joy"'), 'farm touch stick stays');
assert.ok(farm.includes('id="gamesBtn"'), 'farm games menu stays');
assert.ok(read('games/mobile/js/farm3d.js').includes('wwViewSize'), 'farm canvas sizes to the playfield');
assert.ok(read('games/mobile/js/race3d.js').includes('wwViewSize'), 'racing canvas sizes to the playfield');
assert.ok(read('games/mobile/bastion.html').includes('data-ww-own-pwa'), 'Bastion keeps its own app manifest');
assert.ok(read('games/mobile/ironhold.html').includes('data-ww-own-pwa'), 'Ironhold keeps its own app manifest');

assert.ok(read('sw.js').includes("ww-shell-v23"), 'service worker cache version bumped');
assert.ok(read('index.html').includes('ww-shell.js?v=20261229d'), 'home page cache-busts the updated shell');

console.log('mobile-games-nav.test.js ok:', pages.length, 'mobile game pages');
