// node scripts/mobile-header-ads.test.js
// Mobile tracker header grows for long titles; full-screen interstitial ads stay off.
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const allHtml = fs.readFileSync(path.join(root, 'games', 'all.html'), 'utf8');
const ads = fs.readFileSync(path.join(root, 'assets', 'ww-ads.js'), 'utf8');
const shellCss = fs.readFileSync(path.join(root, 'assets', 'ww-shell.css'), 'utf8');
const sw = fs.readFileSync(path.join(root, 'sw.js'), 'utf8');
const logGame = fs.readFileSync(path.join(root, 'games', 'mobile', 'log', 'index.html'), 'utf8');

assert.ok(!/^\s*height:\s*64px;/m.test(allHtml), 'tracker header is no longer locked to 64px');
assert.ok(allHtml.includes('min-height: 64px'), 'tracker header keeps a 64px minimum');
assert.ok(allHtml.includes('height: auto'), 'tracker header can grow for wrapped titles');
assert.ok(allHtml.includes('#companionGameTitle'), 'game title has wrapping styles');
assert.ok(allHtml.includes('@media (max-width: 1100px)'), 'phone and tablet header rules exist');
assert.ok(allHtml.includes('width: calc(100% - 16px) !important'), 'mobile tracker content uses nearly the full phone width');
assert.ok(allHtml.includes('@media (max-width: 640px)'), 'phone tracker layout rules exist');
assert.ok(allHtml.includes('data-overlays="bottom"'), 'tracker keeps bottom anchor ads and leaves the sticky header clear');
assert.ok(allHtml.includes('ww-shell.css?v=20270101a'), 'cache-bust tracker shell CSS');
assert.ok(allHtml.includes('ww-ads.js?v=20270101b'), 'cache-bust tracker ads script');
assert.ok(shellCss.includes('.site-header'), 'shared shell CSS covers tracker headers');
assert.ok(ads.includes('gameBreak: function (name, before, after)'), 'games can still call gameBreak');
assert.ok(!ads.includes("type: 'next'"), 'shared ads loader no longer requests interstitial breaks');
assert.ok(!ads.includes('preloadAdBreaks'), 'shared ads loader no longer preloads interstitial breaks');
assert.ok(ads.includes('data-ad-slot", "7536100738"') || ads.includes("data-ad-slot', '7536100738'") || ads.includes('7536100738'), 'bottom site banner slot is unchanged');
assert.ok(ads.includes('pagead2.googlesyndication.com/pagead/js/adsbygoogle.js'), 'Auto ads script still loads for in-page placements');
assert.ok(ads.includes("s.dataset.overlays = 'bottom'"), 'shared ads loader keeps overlay anchors off the sticky header');
assert.ok(!logGame.includes("type: 'next'"), 'Log game no longer shows interstitial ads');
assert.ok(logGame.includes("type: 'reward'"), 'Log game still offers rewarded ads');
assert.ok(!logGame.includes('data-ad-frequency-hint'), 'Log game no longer hints interstitial frequency');
assert.ok(sw.includes("CACHE_NAME = 'ww-shell-v32'"), 'service worker cache version bumped');

console.log('mobile header and ads ok');
