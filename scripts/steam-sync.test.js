// node scripts/steam-sync.test.js  -  helpers used when Steam hides playtime or the user pasted a display name
const assert = require("assert");
const { vanityCandidates, lastUnlockUnix, applyHiddenPlaytime, recentFromLibrary, playedRecently,
    lastPlayedFromRecent, lastPlayedFromOwned, vanityFromProfileUrl, summaryFromPlayer,
    needsRecentRefresh, pickFriendsToRefresh, mapRecentGames } = require("./steam-sync.js");

assert.deepStrictEqual(vanityCandidates("Elucidatorvah"), ["Elucidatorvah"]);
assert.deepStrictEqual(vanityCandidates("Phoenix Darkfire"), ["PhoenixDarkfire", "Phoenix_Darkfire"]);
assert.deepStrictEqual(vanityCandidates("https://steamcommunity.com/id/Phoenix Darkfire/"), ["PhoenixDarkfire", "Phoenix_Darkfire"]);
assert.deepStrictEqual(vanityCandidates("not a valid name!!!"), []);

assert.strictEqual(lastUnlockUnix({ u: [["a", 10], ["b", 40], ["c", 20]] }), 40);
assert.strictEqual(lastUnlockUnix({}), 0);

const library = { 460930: { n: "Wildlands", t: 0, l: 0 }, 550: { n: "L4D2", t: 0, l: 100 } };
applyHiddenPlaytime(library, { 460930: { u: [["GRWildlands_Ach_7", 1798252217]] } });
assert.strictEqual(library[460930].l, 1798252217);
assert.strictEqual(library[550].l, 100);

const recent = recentFromLibrary({
    1: { n: "Old", t: 10, l: 1 },
    460930: { n: "Wildlands", t: 0, l: Math.floor(Date.now() / 1000) - 3600 }
});
assert.deepStrictEqual(recent.map((g) => g.name), ["Wildlands"]);

const recentIds = new Set();
assert.strictEqual(playedRecently(460930, { rtime_last_played: 0 }, recentIds, { 460930: { u: [["x", Math.floor(Date.now() / 1000) - 60]] } }), true);
assert.strictEqual(playedRecently(550, { rtime_last_played: 0 }, recentIds, { 550: { u: [["x", 1]] } }), false);

assert.strictEqual(vanityFromProfileUrl("https://steamcommunity.com/id/PhoenixDarkfire/"), "PhoenixDarkfire");
const mapped = mapRecentGames([{ appid: 1086940, name: "Baldur's Gate 3", playtime_2weeks: 120, playtime_forever: 800, img_icon_url: "abc" }]);
assert.strictEqual(mapped[0].name, "Baldur's Gate 3");
assert.ok(mapped[0].icon.includes("1086940"));
assert.strictEqual(lastPlayedFromRecent(mapped).name, "Baldur's Gate 3");
assert.strictEqual(lastPlayedFromOwned([
    { appid: 1, name: "Old", rtime_last_played: 10, playtime_forever: 5 },
    { appid: 1086940, name: "Baldur's Gate 3", rtime_last_played: 99, playtime_forever: 800 }
]).name, "Baldur's Gate 3");
const sum = summaryFromPlayer({ steamid: "76561198000141002", personaname: "CaptainDrake", profileurl: "https://steamcommunity.com/id/PhoenixDarkfire/", communityvisibilitystate: 3, personastate: 0 });
assert.strictEqual(sum.vanity, "PhoenixDarkfire");
assert.strictEqual(sum.state, "offline");
assert.strictEqual(needsRecentRefresh({ recentAt: Date.now() - 1000 }), false);
assert.strictEqual(needsRecentRefresh({ recentAt: Date.now() - 21 * 60 * 1000 }), true);
assert.deepStrictEqual(pickFriendsToRefresh(["a", "b", "c"], { a: { recentAt: Date.now() }, b: { recentAt: 1 }, c: { recentAt: 2 } }, 2), ["b", "c"]);

console.log("steam-sync helpers ok");
