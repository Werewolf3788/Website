// node scripts/live-profile.test.js
// Avatar / profile pictures stay live from RTDB users/{key}, not a one-time Google photo or friend snapshot.
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');

const helper = read('assets/ww-profile.js');
const social = read('assets/ww-social.js');
const auth = read('assets/ww-auth.js');
const shell = read('assets/ww-shell.js');
const profile = read('profile.html');
const index = read('index.html');
const settings = read('security/setting.html');
const universal = read('games/Universal.js');
const common = read('games/mobile/js/common.js');
const farm = read('games/mobile/js/farm3d.js');
const card = read('assets/ww-friend-card.js');
const toast = read('assets/ww-msg-toast.js');
const media = read('tools/media_subs.html');
const sw = read('sw.js');

assert.ok(helper.includes("db.ref('users/' + key)"), 'shared helper listens on users/{key}');
assert.ok(helper.includes(".on('value'"), 'shared helper uses a live RTDB listener');
assert.ok(helper.includes('ww_user_avatar'), 'shared helper keeps the avatar cache in sync');
assert.ok(helper.includes('ww-profile'), 'shared helper broadcasts live profile updates');

assert.ok(social.includes('WWProfile.startOwn'), 'site social core starts the live own-profile listener');
assert.ok(social.includes("WWProfile.watch"), 'messenger friend rows watch live profiles');
assert.ok(social.includes('WWProfile.watch(WW.db, key'), 'social core watches the signed-in users/{key} record live');

assert.ok(auth.includes('ww_user_avatar'), 'account chip prefers the RTDB avatar cache');
assert.ok(auth.includes("ww-profile"), 'account chip updates when the live profile changes');

assert.ok(shell.includes('assets/ww-profile.js'), 'shell loads the live profile helper');
assert.ok(shell.includes('ww-profile'), 'shell menu avatar reacts to live profile updates');

assert.ok(profile.includes('assets/ww-profile.js'), 'profile page loads the live helper');
assert.ok(profile.includes('watchLiveProfile'), 'profile page keeps the viewed member live');
assert.ok(profile.includes("accounts/public_profiles/"), 'public profile copies stay live for signed-out visitors');

assert.ok(index.includes('watchFriendCards'), 'home friends list updates avatars live');
assert.ok(settings.includes('watchFriendProfiles'), 'settings friends list updates avatars live');
assert.ok(settings.includes("accounts/public_profiles/"), 'saving settings refreshes the public avatar copy');

assert.ok(universal.includes('ownProfileRef'), 'game tracker keeps the signed-in profile live');
assert.ok(universal.includes('watchFriendProfiles'), 'game tracker squad cards update friend avatars live');
assert.ok(universal.includes('profile.avatar_url || fObj.avatar_url'), 'squad cards prefer the live profile avatar over the friend snapshot');

assert.ok(common.includes('WWProfile.watch') || common.includes("ref.on('value'"), 'mobile games keep the signed-in avatar live');
assert.ok(farm.includes("avatar_url').on('value'") || farm.includes('WWProfile.watch'), 'farm keeps the farmer picture live');
assert.ok(card.includes('WWProfile.watch'), 'friend card stays live while it is open');
assert.ok(toast.includes('WWProfile.watch'), 'in-game message toasts read live avatars');
assert.ok(media.includes('onValue'), 'media subscriptions page listens live for owner avatars');

assert.ok(sw.includes('ww-shell-v25'), 'service worker cache version bumped');
assert.ok(sw.includes('assets/ww-profile.js'), 'service worker caches the live profile helper');
assert.ok(read('games/all.html').includes('Universal.js?v=20261231a'), 'tracker cache-busts Universal.js');
assert.ok(read('index.html').includes('ww-shell.js?v=20270101a'), 'home cache-busts the shell');
assert.ok(read('games/mobile/index.html').includes('common.js?v=20261229d'), 'mobile hub cache-busts common.js');

console.log('live-profile ok');
