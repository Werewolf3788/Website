// node scripts/now-playing.test.js  -  self-check for assets/now-playing.js (one fake friend playing on all four platforms)
const assert = require("assert");
global.window = {};
const card = { online: true, currentGame: "Hunt", presenceState: "Online", presenceText: "Playing Halo", gamerPicture: "x" };
global.fetch = async (u) => ({ ok: true, json: async () => card[u.split("/").pop().split(".")[0]] ?? null });
require("../assets/now-playing.js");
const db = { ref: (p) => ({ once: async () => ({ val: () => p.startsWith("mobilegames") ? { title: "Frog", t: Date.now() } : p.includes("steam_users") ? { currentGame: "Portal", state: "online" } : null }) }) };
window.WWNowPlaying.read(db, { code: "abc", psn: "X", xbox: "Y", steam: "https://steamcommunity.com/profiles/76561198000000000" }).then(async (r) => {
    assert.deepStrictEqual(r.map((p) => p.src + ":" + p.title), ["mobile:Frog", "psn:Hunt", "xbox:Halo", "steam:Portal"]);

    const offlineDb = { ref: () => ({ once: async () => ({ val: () => null }) }) };
    global.fetch = async () => ({ ok: true, json: async () => null });
    const offline = await window.WWNowPlaying.squadStatus(offlineDb, { code: "ZZZ", psn: "", userKey: "nobody" });
    assert.strictEqual(offline.online, false);

    global.fetch = async (u) => ({ ok: true, json: async () => ({ online: true, currentGame: "Dashboard" }[u.split("/").pop().split(".")[0]] ?? null) });
    const psIdle = await window.WWNowPlaying.squadStatus(offlineDb, { psn: "IdlePal" });
    assert.strictEqual(psIdle.online, true);
    assert.strictEqual(psIdle.kind, "ps");
    assert.strictEqual(psIdle.label, "Online on PS");

    global.fetch = async () => ({ ok: true, json: async () => null });
    const trackerDb = { ref: (p) => ({ once: async () => ({ val: () => p.includes("trackerPresence") ? { lastActiveAt: Date.now() - 60000, activeGame: "Wildlands" } : null }) }) };
    const tracker = await window.WWNowPlaying.squadStatus(trackerDb, { userKey: "friend_key" });
    assert.strictEqual(tracker.online, true);
    assert.strictEqual(tracker.kind, "tracker");
    assert.ok(tracker.label.includes("Active on tracker"));

    const staleDb = { ref: (p) => ({ once: async () => ({ val: () => p.includes("trackerPresence") ? { lastActiveAt: Date.now() - 16 * 60 * 1000, activeGame: "Wildlands" } : null }) }) };
    const stale = await window.WWNowPlaying.squadStatus(staleDb, { userKey: "friend_key" });
    assert.strictEqual(stale.online, false);

    const mobileDb = { ref: (p) => ({ once: async () => ({ val: () => p.startsWith("mobilegames") ? { title: "Frog", t: Date.now(), platform: "mobile" } : null }) }) };
    const mobile = await window.WWNowPlaying.squadStatus(mobileDb, { code: "abc" });
    assert.strictEqual(mobile.online, true);
    assert.strictEqual(mobile.kind, "mobile");

    console.log("now-playing ok");
});
