// node scripts/profile-overhaul.test.js
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');

const profile = read('profile.html');
const index = read('index.html');
const steam = read('scripts/steam-sync.js');
const np = read('assets/now-playing.js');

assert.ok(profile.includes('assets/now-playing.js'), 'profile loads the shared now-playing reader');
assert.ok(profile.includes('WWNowPlaying.read'), 'profile friends now-playing uses WWNowPlaying.read');
assert.ok(index.includes('WWNowPlaying.read'), 'home My Friends uses WWNowPlaying.read');
assert.ok(profile.includes('trophyStripHtml'), 'PSNProfiles-style latest unlocks');
assert.ok(profile.includes('Animal Rank Tracker'), 'COTW animal rank tracker');
assert.ok(profile.includes('Favorite Wildlands weapon'), 'profile favorite Wildlands weapon card');
assert.ok(profile.includes('d.wildlandsGunsmith'), 'profile reads gunsmith save from the Wildlands game doc');
assert.ok(profile.includes('gsHas(saved)'), 'empty favorite weapons stay hidden');
assert.ok(profile.includes('greatone'), 'Great One rank');
assert.ok(profile.includes('/cotw/great-one'), 'Great One photo posts to the server upload path');
assert.ok(!profile.includes('firebase.storage'), 'photos are not sent to Firebase Storage');
assert.ok(profile.includes('No friends with tracked games yet') || profile.includes('f.games && f.games.length'), 'friends with no tracked games are hidden');
assert.ok(profile.includes('visibleGame'), 'low-progress games can be filtered');
assert.ok(profile.includes('progress) >= 2') || profile.includes('progress >= 2'), 'hide games under 2%');
assert.ok(profile.includes('WEEK_MS'), 'in-progress badge uses a 7-day window');
assert.ok(profile.includes('orderPlats'), 'platforms ordered by activity');
assert.ok(profile.includes('posterFail'), 'Steam poster fallbacks');
assert.ok(profile.includes('friendTrophyMaps(g, g.id)'), 'lightbox loads friends on every platform');
assert.ok(profile.includes("pl.p:'steam'") || profile.includes("p:'steam'"), 'Steam friends included in trophy lightbox');
assert.ok(steam.includes('steamArt'), 'Steam sync stores a working poster URL');
assert.ok(steam.includes('SITE_KEY'), 'Steam sync can fall back to the owner key');
assert.ok(np.includes("src: 'steam'"), 'shared reader still reports Steam');
assert.ok(fs.existsSync(path.join(root, '.github/workflows/presence.yml')), 'presence workflow');
assert.ok(fs.existsSync(path.join(root, 'server/discord-auth/cotw-photo.js')), 'GitHub photo upload endpoint');
console.log('profile-overhaul ok');
