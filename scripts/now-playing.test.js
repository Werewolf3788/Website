// node scripts/now-playing.test.js  -  self-check for assets/now-playing.js (one fake friend playing on all four platforms)
const assert = require("assert");
global.window = {};
const card = { online: true, currentGame: "Hunt", presenceState: "Online", presenceText: "Playing Halo", gamerPicture: "x" };
global.fetch = async (u) => ({ ok: true, json: async () => card[u.split("/").pop().split(".")[0]] ?? null });
require("../assets/now-playing.js");

const steamDb = {
    "platforms/steam_vanity/phoenixdarkfire": "76561198000000000",
    "platforms/steam_users/76561198000000000/profile": { currentGame: "Portal", state: "online", name: "CaptainDrake", profileUrl: "https://steamcommunity.com/id/PhoenixDarkfire/" },
    "platforms/steam_users/76561198000000000/games": { recent: [{ appid: 1086940, name: "Baldur's Gate 3" }] },
    "platforms/steam_users/76561198999999999/profile": { name: "InvisiblePal", state: "offline", lastPlayed: { appid: 1086940, name: "Baldur's Gate 3", icon: "https://cdn.cloudflare.steamstatic.com/steam/apps/1086940/header.jpg" } },
    "platforms/steam_users/76561198999999999/games": { recent: [{ appid: 1086940, name: "Baldur's Gate 3" }] },
    "platforms/steam_users/76561198111111111/friends": {
        public: true,
        list: ["76561198000000000", "76561198999999999"],
        people: {
            "76561198000000000": { id: "76561198000000000", name: "CaptainDrake", vanity: "PhoenixDarkfire", profileUrl: "https://steamcommunity.com/id/PhoenixDarkfire/", state: "offline", lastPlayed: { appid: 1086940, name: "Baldur's Gate 3" } },
            "76561198999999999": { id: "76561198999999999", name: "InvisiblePal", state: "offline", lastPlayed: { appid: 1086940, name: "Baldur's Gate 3" } }
        }
    }
};
const db = { ref: (p) => ({ once: async () => ({ val: () => {
    if (p.startsWith("mobilegames")) return { title: "Frog", t: Date.now() };
    if (Object.prototype.hasOwnProperty.call(steamDb, p)) return steamDb[p];
    if (p.includes("steam_users/76561198000000000/profile")) return steamDb["platforms/steam_users/76561198000000000/profile"];
    return null;
} }) }) };

window.WWNowPlaying.read(db, { code: "abc", psn: "X", xbox: "Y", steam: "https://steamcommunity.com/profiles/76561198000000000" }).then(async (r) => {
    assert.deepStrictEqual(r.map((p) => p.src + ":" + p.title), ["mobile:Frog", "psn:Hunt", "xbox:Halo", "steam:Portal"]);
    const spaced = await window.WWNowPlaying.read(db, { steam: "Phoenix Darkfire" });
    assert.deepStrictEqual(spaced.map((p) => p.src + ":" + p.title), ["steam:Portal"]);

    const invisible = await window.WWNowPlaying.read(db, { steam: "76561198999999999" });
    assert.deepStrictEqual(invisible.map((p) => p.src + ":" + p.title + ":" + p.status), ["steam:Baldur's Gate 3:Last played"]);
    assert.strictEqual(invisible[0].last, true);

    const hit = window.WWNowPlaying.matchSteamFriend(steamDb["platforms/steam_users/76561198111111111/friends"].people, { name: "Phoenix Darkfire", username: "Phoenix Darkfire" });
    assert.strictEqual(hit.id, "76561198000000000");

    const found = await window.WWNowPlaying.findSteamProfile(db, { name: "Phoenix Darkfire", username: "Phoenix Darkfire", ownerSteam: "76561198111111111" });
    assert.ok(found && found.id === "76561198000000000");

    const friends = await window.WWNowPlaying.loadSteamFriends(db, "76561198111111111");
    assert.strictEqual(friends.people.length, 2);
    assert.ok(friends.people.some((f) => f.play && f.play.last && f.play.title === "Baldur's Gate 3"));
    console.log("now-playing ok");
});
