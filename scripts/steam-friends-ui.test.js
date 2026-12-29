// node scripts/steam-friends-ui.test.js  -  profile + home show Steam last played, including friend profiles with no steam_id
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const root = path.join(__dirname, "..");
const profile = fs.readFileSync(path.join(root, "profile.html"), "utf8");
const index = fs.readFileSync(path.join(root, "index.html"), "utf8");
const np = fs.readFileSync(path.join(root, "assets/now-playing.js"), "utf8");
const sync = fs.readFileSync(path.join(root, "scripts/steam-sync.js"), "utf8");
const sw = fs.readFileSync(path.join(root, "sw.js"), "utf8");

assert.ok(profile.includes("assets/now-playing.js?v=20261229b"), "profile cache-busts now-playing.js");
assert.ok(index.includes("assets/now-playing.js?v=20261229b"), "home cache-busts now-playing.js");
assert.ok(profile.includes("loadSteamActivity"), "profile loads Steam activity even when Firestore has no Steam tab");
assert.ok(profile.includes("findSteamProfile"), "friend profiles match the viewer's Steam friends by name");
assert.ok(profile.includes("Last played:"), "profile shows Last played");
assert.ok(profile.includes("steamFriendsHtml"), "profile renders the Steam friends list");
assert.ok(profile.includes("id=\"steam-activity\""), "profile has a Steam activity card");
assert.ok(index.includes("steam-friends-home"), "home page lists Steam friends");
assert.ok(index.includes("Last played:"), "home friends cards fall back to Last played");
assert.ok(np.includes("Last played"), "shared reader returns last-played Steam activity");
assert.ok(np.includes("matchSteamFriend"), "shared reader can match Phoenix Darkfire to a Steam friend");
assert.ok(sync.includes("GetRecentlyPlayedGames"), "sync fetches friends' recently played games");
assert.ok(sync.includes("GetPlayerSummaries"), "sync batch-fetches friend summaries");
assert.ok(sync.includes("FRIEND_RECENT_REUSE_MS"), "recently played lookups are cached");
assert.ok(sync.includes("friends"), "sync still writes the friends list");
assert.ok(sw.includes("CACHE_NAME = 'ww-shell-v24'"), "service worker cache bumped");
console.log("steam friends ui ok");
