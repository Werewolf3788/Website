// node scripts/tracker-ux.test.js
// Guard the tracker UX/SEO upgrade: dropdown markup, 85vw, SEO files, PSN auto-jump gate.
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');

const all = read('games/all.html');
const uni = read('games/Universal.js');
assert.ok(all.includes('width: 85vw'), 'desktop tracker uses 85vw');
assert.ok(all.includes('max-width: 85vw'), 'desktop tracker max-width 85vw');
assert.ok(all.includes('guestSyncBanner'), 'guest sign-in banner');
assert.ok(all.includes('application/ld+json'), 'tracker JSON-LD');
assert.ok(all.includes('twitter:card'), 'twitter card');
assert.ok(uni.includes('game-dropdown-list'), 'game dropdown list');
assert.ok(uni.includes('max-height: 144px') || all.includes('max-height: 144px'), 'dropdown shows about 3 rows');
assert.ok(uni.includes('psnAutoJumpOk'), 'PSN auto-jump eligibility flag');
assert.ok(uni.includes('userHasSharedSquadNpsso'), 'squad NPSSO sharing check');
assert.ok(uni.includes('Hide Completed') || all.includes('Hide Completed'), 'hide completed toggle');
assert.ok(uni.includes('Show on map'), 'show on map button');
assert.ok(uni.includes('mergeGuestProgressIntoState'), 'guest progress merge');
assert.ok(uni.includes('metric-chip'), 'clickable collectible chips');
assert.ok(uni.includes('collectibleGroupLabel'), 'full collectible category labels');
assert.ok(uni.includes('data-filter-cat'), 'chips jump to a category');
assert.ok(!uni.includes(".split(' ')[0]"), 'summary chips are not chopped to the first word');
assert.ok(fs.existsSync(path.join(root, 'robots.txt')), 'robots.txt');
assert.ok(fs.existsSync(path.join(root, 'sitemap.xml')), 'sitemap.xml');
assert.ok(fs.existsSync(path.join(root, 'llms.txt')), 'llms.txt');
assert.ok(read('llms.txt').includes('wildlands'), 'llms.txt lists Wildlands');
assert.ok(read('sitemap.xml').includes('games/all?game=wildlands'), 'sitemap lists Wildlands tracker');
assert.ok(read('games/index.html').includes('Ghost Recon Wildlands'), 'crawlable game index');
console.log('tracker-ux.test.js ok');
