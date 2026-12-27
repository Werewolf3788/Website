// node scripts/steam-sync.test.js  -  helpers used when Steam hides playtime or the user pasted a display name
const assert = require("assert");
const { vanityCandidates, lastUnlockUnix, applyHiddenPlaytime, recentFromLibrary, playedRecently } = require("./steam-sync.js");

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

console.log("steam-sync helpers ok");
