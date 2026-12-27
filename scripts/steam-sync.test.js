// node scripts/steam-sync.test.js  -  vanity parsing, hidden playtime, shared-key helpers
const assert = require("assert");
const s = require("./steam-sync.js");

assert.deepStrictEqual(s.steamIdCandidates("76561198000141002"), { id: "76561198000141002", vanities: [] });
assert.deepStrictEqual(s.steamIdCandidates("https://steamcommunity.com/profiles/76561198000141002/"), { id: "76561198000141002", vanities: [] });
assert.deepStrictEqual(s.steamIdCandidates("PhoenixDarkfire").vanities, ["PhoenixDarkfire"]);
assert.deepStrictEqual(s.steamIdCandidates("Phoenix Darkfire").vanities, ["PhoenixDarkfire"]);
assert.ok(s.steamIdCandidates("https://steamcommunity.com/id/Phoenix Darkfire/").vanities.includes("PhoenixDarkfire"));
assert.strictEqual(s.steamIdFromUser({ steam_id: "Werewolf3788" }), "Werewolf3788");
assert.strictEqual(s.steamIdFromUser({ gaming_platforms: { steam_id: "Elucidatorvah" } }), "Elucidatorvah");

const library = { 460930: { n: "Wildlands", t: 0, l: 0 }, 480: { n: "Spacewar", t: 10, l: 100 } };
s.fillLastPlayedFromAchievements(library, { 460930: { u: [["a", 50], ["b", 1798252217]] } });
assert.strictEqual(library[460930].l, 1798252217);
assert.strictEqual(library[480].l, 100);

const recent = s.recentFromLibrary(
    { 460930: { n: "Wildlands", t: 0, l: Math.floor(Date.now() / 1000) - 3600 }, 1: { n: "Old", t: 0, l: 1 } },
    { response: { games: [] } }
);
assert.strictEqual(recent[0].name, "Wildlands");
assert.strictEqual(s.recentFromLibrary({}, { response: { games: [{ appid: 480, name: "Spacewar", playtime_2weeks: 4, playtime_forever: 9 }] } })[0].appid, 480);

console.log("steam-sync helpers ok");
