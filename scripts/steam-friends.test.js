// node scripts/steam-friends.test.js
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const sf = require('./steam-friends.js');

assert.strictEqual(sf.nameKey('Phoenix Darkfire'), 'phoenixdarkfire');
assert.strictEqual(sf.nameKey('PHOENIX DARKFIRE'), 'phoenixdarkfire');
assert.strictEqual(sf.nameKey('Phoenix_Darkfire'), 'phoenixdarkfire');

const recent = sf.lastPlayedFromRecent([
    { appid: 1086940, name: "Baldur's Gate 3", playtime_2weeks: 120, playtime_forever: 5400, img_icon_url: 'abc' }
]);
assert.strictEqual(recent.name, "Baldur's Gate 3");
assert.strictEqual(recent.appid, 1086940);
assert.strictEqual(recent.minutes2w, 120);
assert.ok(sf.iconUrl(1086940, 'abc').includes('/1086940/abc.jpg'));

const owned = sf.lastPlayedFromOwned([
    { appid: 10, name: 'Older', rtime_last_played: 100, playtime_forever: 9 },
    { appid: 1086940, name: "Baldur's Gate 3", rtime_last_played: 200, playtime_forever: 50, img_icon_url: 'zz' }
]);
assert.strictEqual(owned.name, "Baldur's Gate 3");
assert.strictEqual(owned.lastPlayed, 200);

assert.strictEqual(sf.shouldRefreshRecent({}, Date.now()), true);
assert.strictEqual(sf.shouldRefreshRecent({ games: { recentChecked: Date.now() } }, Date.now()), false);
assert.strictEqual(sf.shouldRefreshRecent({ games: { recentChecked: Date.now() - 21 * 60 * 1000 } }, Date.now()), true);

const profile = sf.profileFromSummary({
    steamid: '76561198216291811', personaname: 'Phoenix Darkfire', avatarfull: 'https://avatars.example/p.jpg',
    communityvisibilitystate: 1, personastate: 0, profileurl: 'https://steamcommunity.com/id/phoenixdrkflame/'
}, '76561198216291811');
assert.strictEqual(profile.name, 'Phoenix Darkfire');
assert.strictEqual(profile.state, 'offline');
assert.strictEqual(profile.currentGame, null);

assert.strictEqual(sf.isFullUser({ library: { 1: {} }, friendOnly: false }), true);
assert.strictEqual(sf.isFullUser({ friendOnly: true, profile: {} }), false);

const root = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
assert.ok(read('scripts/steam-sync.js').includes('steamFriends.syncFriends'), 'full sync refreshes Steam friends');
assert.ok(read('scripts/steam-presence.js').includes('steamFriends.syncFriends'), 'presence loop refreshes Steam friends');
assert.ok(read('scripts/steam-sync.js').includes('lastPlayed'), 'full sync stores lastPlayed');
assert.ok(read('assets/now-playing.js').includes("kind: 'last'"), 'shared reader reports last played');
assert.ok(read('assets/now-playing.js').includes('matchSteamFriend'), 'shared reader can match a Steam friend by name');
assert.ok(read('profile.html').includes('Last played:'), 'profile shows last played');
assert.ok(read('profile.html').includes('fromViewerFriends'), 'friend profiles can use the viewer Steam friends list');
assert.ok(read('profile.html').includes('matchSteamFriend'), 'profile matches Steam friends by name');
assert.ok(read('index.html').includes('Steam friends'), 'home lists Steam friends');
assert.ok(read('index.html').includes('Last played:'), 'home shows last played');
assert.ok(read('games/mobile/js/common.js').includes('WWNowPlaying.read'), 'mobile friends use the shared reader');
assert.ok(read('database.rules.json').includes('"steam_users"'), 'steam_users path stays in the rules');
assert.ok(read('sw.js').includes('ww-shell-v19'), 'service worker cache bumped');
assert.ok(read('profile.html').includes('now-playing.js?v=20261229a'), 'profile cache-busts now-playing');
assert.ok(read('index.html').includes('now-playing.js?v=20261229a'), 'home cache-busts now-playing');

(async () => {
    const store = {
        'platforms/steam_users/76561199538340970/friends': { public: true, list: ['76561198216291811'] },
        'platforms/steam_users/76561198216291811': null
    };
    const writes = {};
    global.fetch = async (url) => {
        const u = String(url);
        if (u.includes('GetPlayerSummaries')) {
            return { ok: true, status: 200, json: async () => ({ response: { players: [{
                steamid: '76561198216291811', personaname: 'Phoenix Darkfire', avatarfull: 'https://avatars.example/phoenix.jpg',
                communityvisibilitystate: 1, personastate: 0, profileurl: 'https://steamcommunity.com/id/phoenixdrkflame/'
            }] } }) };
        }
        if (u.includes('GetRecentlyPlayedGames')) {
            return { ok: true, status: 200, json: async () => ({ response: { total_count: 1, games: [{
                appid: 1086940, name: "Baldur's Gate 3", playtime_2weeks: 80, playtime_forever: 4200, img_icon_url: 'bg3'
            }] } }) };
        }
        return { ok: true, status: 200, json: async () => ({ response: {} }) };
    };
    const result = await sf.syncFriends({
        key: 'A'.repeat(32),
        ownerIds: ['76561199538340970'],
        fullUserIds: new Set(['76561199538340970']),
        dbGet: async (p) => store[p] == null ? null : store[p],
        dbSet: async (p, v) => { writes[p] = v; store[p] = v; },
        dbUpdate: async (p, v) => { writes[p] = Object.assign({}, writes[p] || store[p] || {}, v); },
        refreshRecent: true,
        log: () => {}
    });
    assert.strictEqual(result.friends, 1);
    const saved = writes['platforms/steam_users/76561198216291811'];
    assert.ok(saved, 'friend-only Steam record is written');
    assert.strictEqual(saved.profile.name, 'Phoenix Darkfire');
    assert.strictEqual(saved.profile.state, 'offline');
    assert.strictEqual(saved.games.lastPlayed.name, "Baldur's Gate 3");
    assert.strictEqual(saved.friendOnly, true);
    console.log('steam-friends ok');
})().catch((e) => { console.error(e); process.exit(1); });
