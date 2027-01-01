// node scripts/live-avatar.test.js
// Profile pictures and names must follow Firebase RTDB live, not a one-time fetch
// or the Google photo / friends-list snapshot.
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');

const social = read('assets/ww-social.js');
const auth = read('assets/ww-auth.js');
const shell = read('assets/ww-shell.js');
const settings = read('security/setting.html');
const profile = read('profile.html');
const index = read('index.html');
const universal = read('games/Universal.js');
const common = read('games/mobile/js/common.js');
const hub = read('games/mobile/index.html');
const sw = read('sw.js');

assert.ok(social.includes("liveOwn.ref.on('value'"), 'signed-in profile uses a live RTDB listener');
assert.ok(social.includes("users/' + key + '/avatar_url'"), 'friend avatars listen to users/{key}/avatar_url');
assert.ok(social.includes("users/' + key + '/username'"), 'friend names listen to users/{key}/username');
assert.ok(social.includes("ww-friend-profile"), 'friend profile changes are broadcast site-wide');
assert.ok(social.includes("ww_user_avatar"), 'own avatar cache stays in sync with RTDB');
assert.ok(auth.includes('liveAvatar'), 'account chip prefers the RTDB avatar over the Google photo');
assert.ok(auth.includes("ww-profile"), 'account chip refreshes when the live profile changes');
assert.ok(settings.includes("db.ref('users/'+K)"), 'settings watches the signed-in user record');
assert.ok(settings.includes('accounts/public_profiles/'), 'settings save also refreshes the public profile copy');
assert.ok(profile.includes('watchOwnerProfile'), 'profile page follows the owner record live');
assert.ok(profile.includes('watchPublicProfile'), 'signed-out public profiles follow RTDB live');
assert.ok(index.includes("ww-friend-profile"), 'home My Friends updates avatars live');
assert.ok(universal.includes('watchOwnProfileLive'), 'game tracker header follows the live profile');
assert.ok(common.includes("avatarLive.avRef.on('value'"), 'mobile games keep the player avatar live');
assert.ok(hub.includes('ww-shell.js?v=20261229e'), 'mobile games hub loads the site menu bar');
assert.ok(shell.includes('ww-social.js?v=20261229d'), 'shell cache-busts the live social script');
assert.ok(sw.includes("CACHE_NAME = 'ww-shell-v32'"), 'service worker cache version bumped');
assert.ok(profile.includes('assets/ww-social.js?v=20261229d'), 'profile cache-busts ww-social.js');

console.log('live avatar sync ok');
