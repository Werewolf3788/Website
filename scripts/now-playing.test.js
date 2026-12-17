// node scripts/now-playing.test.js  -  self-check for assets/now-playing.js (one fake friend playing on all four platforms)
const assert = require("assert");
global.window = {};
const card = { online: true, currentGame: "Hunt", presenceState: "Online", presenceText: "Playing Halo", gamerPicture: "x" };
global.fetch = async (u) => ({ ok: true, json: async () => card[u.split("/").pop().split(".")[0]] ?? null });
require("../assets/now-playing.js");
const db = { ref: (p) => ({ once: async () => ({ val: () => p.startsWith("mobilegames") ? { title: "Frog", t: Date.now() } : p.includes("steam_users") ? { currentGame: "Portal", state: "online" } : null }) }) };
window.WWNowPlaying.read(db, { code: "abc", psn: "X", xbox: "Y", steam: "https://steamcommunity.com/profiles/76561198000000000" }).then((r) => {
    assert.deepStrictEqual(r.map((p) => p.src + ":" + p.title), ["mobile:Frog", "psn:Hunt", "xbox:Halo", "steam:Portal"]);
    console.log("now-playing ok");
});
