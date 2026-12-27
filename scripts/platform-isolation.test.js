// node scripts/platform-isolation.test.js
// Guard platform isolation on the game tracker: each platform reads/writes only
// user/{friend_code}/platform/{platform}/game/{gamename}, and switching platforms
// cannot leave the previous platform's ticks on screen.
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');

const uni = read('games/Universal.js');
const all = read('games/all.html');

assert.ok(uni.includes('function normalizePlatformKey'), 'platform keys are normalized in one place');
assert.ok(uni.includes("if (v.startsWith('play') || v === 'psn' || v === 'ps5' || v === 'ps4') return 'ps'"), 'PlayStation aliases map to ps');
assert.ok(!/validPlatforms\.includes\(normalized\) \? normalized : 'ps'/.test(uni), 'unknown platforms do not fall back to ps');
assert.ok(uni.includes('resetProgressState'), 'platform switch clears in-memory progress');
assert.ok(uni.includes('cancelPendingSaves'), 'pending save timers are cancelled on switch');
assert.ok(uni.includes('this.resetProgressState(); // unmarked catalog'), 'hydrate rebuilds a blank catalog');
assert.ok(uni.includes('No saved progress on'), 'empty platform docs render a clean UI');
assert.ok(uni.includes('No local progress on'), 'empty guest platforms refresh the status line');
assert.ok(uni.includes('Loading ${this.platform.toUpperCase()} progress'), 'platform switch replaces the previous status line');
assert.ok(uni.includes('Do not write a doc'), 'viewing an empty platform does not auto-create a save');
assert.ok(uni.includes("if (this.platform === 'ps') psnReady.then"), 'live PSN listener starts only on PlayStation');
assert.ok(uni.includes("appState.platform !== 'ps') return;   // PSN only counts on the PlayStation save"), 'PSN trophy sync stays on PlayStation');
assert.ok(uni.includes("if (st.platform !== 'steam') { st.steamAchNames = []; st._steamAchKey = null; return; }"), 'Steam achievements stay on Steam');
assert.ok(uni.includes('wantKey !== appState.saveKey() || appState.platform !== \'ps\''), 'late PSN reads cannot apply after a platform switch');
assert.ok(uni.includes("if (st.platform !== 'steam' || st._steamAchKey !== key) return;"), 'late Steam reads cannot apply after a platform switch');
assert.ok(uni.includes('Squad badges follow the platform on screen'), 'squad badges read the platform on screen');
assert.ok(uni.includes("readFriendSave([code], [viewPlat], gameName)"), 'squad reads only the current platform save');
assert.ok(uni.includes('Never fall back to another'), 'squad save reader refuses cross-platform fallback');
assert.ok(!uni.includes('use the one they updated most recently'), 'squad no longer picks the newest save across platforms');
assert.ok(!uni.includes('kills logged on another platform'), 'kill logs stay on the platform on screen');
assert.ok(uni.includes("readFriendSave([f.code], [viewPlat], canonicalFor(gKey, g))"), 'all-games list stays on the platform on screen');
assert.ok(uni.includes('this.friendsProgress = []'), 'platform switch drops the previous squad marks');
assert.ok(uni.includes('Live profile picture wins over the copy saved when the friend was added'), 'squad avatars prefer the live profile picture');
assert.ok(uni.includes('profile.avatar_url, profile.avatarUrl, profile.avatar'), 'avatar resolver checks the live profile fields first');
assert.ok(uni.includes('.doc(platform)'), 'writes use the normalized platform key');
assert.ok(!uni.includes(".doc(this.platform)\n            .collection(\"game\")") || uni.includes('normalizePlatformKey(this.platform)'), 'load/save normalize platform before Firestore');
assert.ok(all.includes('id="platformSelector"'), 'tracker still has the platform selector');
assert.ok(all.includes('Universal.js?v=20261227a'), 'tracker cache-busts the isolation fix');
const profile = read('profile.html');
assert.ok(profile.includes("t.platform, furtherAlong)"), 'profile tracking keeps each platform as its own row');
assert.ok(!profile.includes("t.progress == null ? 'x' : t.progress"), 'profile tracking does not collapse the same game across platforms');
const social = read('assets/ww-social.js');
assert.ok(social.includes('prof.avatar_url || prof.avatarUrl || prof.avatar || prof.photoURL || f.avatar_url'), 'messenger friends use the live profile avatar');

// Runtime check of the normalizer, copied from Universal.js so Node can run it
// without booting Firebase.
const VALID_PLATFORMS = ['ps', 'xbox', 'steam', 'pc'];
function normalizePlatformKey(p) {
    const v = String(p || '').toLowerCase().trim();
    if (!v) return '';
    if (v.startsWith('play') || v === 'psn' || v === 'ps5' || v === 'ps4') return 'ps';
    if (v === 'microsoft' || v === 'windows') return 'pc';
    return VALID_PLATFORMS.includes(v) ? v : '';
}
assert.strictEqual(normalizePlatformKey('Steam'), 'steam');
assert.strictEqual(normalizePlatformKey('playstation'), 'ps');
assert.strictEqual(normalizePlatformKey('PS5'), 'ps');
assert.strictEqual(normalizePlatformKey('xbox'), 'xbox');
assert.strictEqual(normalizePlatformKey('pc'), 'pc');
assert.strictEqual(normalizePlatformKey(''), '');
assert.strictEqual(normalizePlatformKey('switch'), '');
assert.notStrictEqual(normalizePlatformKey('steam'), 'ps');

console.log('platform-isolation.test.js ok');
