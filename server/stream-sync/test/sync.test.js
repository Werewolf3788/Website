"use strict";
/* End-to-end pass of lib/sync.js with Firebase, Twitch, PSN and YouTube faked. */
const test = require("node:test");
const assert = require("node:assert");
const path = require("path");

function fake(rel, exportsObj) {
    const p = require.resolve(path.join("..", "lib", rel));
    require.cache[p] = { id: p, filename: p, loaded: true, exports: exportsObj };
}

const calls = { patch: [], yt: [], ytMeta: [], announce: [], state: [], discord: 0 };
const usersDb = {};
const loginIndex = {};
const kickCalls = { update: [], chat: [] };
let psnCalls = 0;
let secretsVal = { youtube_hook_url: "https://hook", youtube_hook_secret: "s", discord_webhook: "https://discord" };
let channel = { game_id: "66082", game_name: "Games + Demos", title: "Gun with machine gun", tags: [] };
let channelThrows = false;
let presence = {
    me: { online: true, title: "Tom Clancy's Ghost Recon Wildlands", titleId: "CUSA05410_00", status: "Chapter 1 the Past" },
    friends: { OneLIVIDMAN: { online: true, title: "Tom Clancy's Ghost Recon Wildlands", titleId: "CUSA05410_00" }, Darkwing69420: { online: false } }
};

fake("store.js", {
    secrets: async () => secretsVal,
    state: async () => ({}),
    saveState: async (k, o) => { calls.state.push(o); },
    get: async (path) => usersDb[path] || null,
    userByLogin: async (field, login) => loginIndex[String(login || "").toLowerCase()] || null
});
fake("twitch.js", {
    userId: async () => "896952944",
    stream: async () => ({ id: "s1", game_name: "Games + Demos", title: "x" }),
    channel: async () => { if (channelThrows) throw new Error("Twitch GET /channels 401: invalid token"); return channel; },
    categoryByName: async () => [],
    searchCategories: async () => [{ id: "66082", name: "Games + Demos" }, { id: "496000", name: "Tom Clancy's Ghost Recon: Wildlands" }],
    updateChannel: async (k, id, patch) => { calls.patch.push(patch); channel = { ...channel, ...patch }; },
    sendChat: async () => true
});
fake("psn.js", { snapshot: async () => { psnCalls++; return { ...presence, source: "psn" }; } });
fake("chat.js", { start: () => {}, stop: () => {}, status: () => ({}), remember: () => {} });
fake("kick.js", {
    searchCategories: async () => [{ id: "12", name: "Tom Clancy's Ghost Recon: Wildlands" }],
    updateChannel: async (k, patch) => { kickCalls.update.push(patch); return true; },
    sendChat: async (k, id, text) => { kickCalls.chat.push(text); return "ok"; }
});

global.fetch = async (url, opt) => {
    if (url === "https://hook") {
        const body = JSON.parse(opt.body);
        if (body.type === "youtube_chat") { calls.announce.push(body.text); return { text: async () => "ok updated" }; }
        calls.yt.push(body.title);
        calls.ytMeta.push(body);
        return { text: async () => "ok updated" };
    }
    if (url === "https://discord") { calls.discord++; return { ok: true }; }
    throw new Error("unexpected fetch " + url);
};

const { runUser } = require("../lib/sync");
const cfg = { twitch_login: "werewolf3788", bot_login: "modem3788", source: "auto", squad: { OneLIVIDMAN: "raymystyro", Darkwing69420: "terrdog420" }, base_tags: ["English", "friends", "NoDiscNoBuy", "physicalmediaforever"] };

test("first pass fixes category, title, tags, YouTube and sends one Discord alert", async () => {
    const out = await runUser({ key: "k", cfg });
    assert.strictEqual(calls.patch.length, 1);
    assert.deepStrictEqual(calls.patch[0], { game_id: "496000", title: "Chapter 1 the Past w/ @raymystyro", tags: ["English", "friends", "NoDiscNoBuy", "physicalmediaforever"] });
    assert.deepStrictEqual(calls.yt, ["Tom Clancy's Ghost Recon Wildlands | Chapter 1 the Past w/ @raymystyro"]);
    assert.ok(calls.ytMeta[0].tags.includes("Tom Clancy's Ghost Recon Wildlands"));
    assert.ok(calls.ytMeta[0].tags.includes("raymystyro"));
    assert.deepStrictEqual(calls.ytMeta[0].playing_with, []);
    assert.strictEqual(calls.discord, 1);
    assert.deepStrictEqual(out.squad, ["raymystyro"]);
});

test("second pass with nothing changed does nothing", async () => {
    await runUser({ key: "k", cfg });
    assert.strictEqual(calls.patch.length, 1);
    assert.strictEqual(calls.yt.length, 1);
    assert.strictEqual(calls.discord, 1);
});

test("PS5 flips category back to Games + Demos -> corrected again, title left alone", async () => {
    channel = { ...channel, game_id: "66082" };
    await runUser({ key: "k", cfg });
    assert.deepStrictEqual(calls.patch[1], { game_id: "496000" });
});

test("status changes -> new title everywhere", async () => {
    presence = { ...presence, me: { ...presence.me, status: "Chapter 2" } };
    await runUser({ key: "k", cfg });
    assert.deepStrictEqual(calls.patch[2], { title: "Chapter 2 w/ @raymystyro" });
    assert.strictEqual(calls.yt[1], "Tom Clancy's Ghost Recon Wildlands | Chapter 2 w/ @raymystyro");
});

test("not on PlayStation (PC / OBS): Twitch title is copied to YouTube, Twitch itself left alone", async () => {
    presence = { me: { online: false }, friends: {} };
    channel = { ...channel, title: "PC grind night | Elden Ring", game_name: "Elden Ring" };
    const before = calls.patch.length;
    const out = await runUser({ key: "k", cfg });
    assert.strictEqual(out.mode, "copy Twitch");
    assert.strictEqual(calls.patch.length, before);
    assert.strictEqual(calls.yt.at(-1), "PC grind night | Elden Ring");
});

test("source set to PlayStation only: nothing copied when not on PlayStation", async () => {
    channel = { ...channel, title: "Another title" };
    const yt = calls.yt.length;
    await runUser({ key: "k", cfg: { ...cfg, source: "playstation" } });
    assert.strictEqual(calls.yt.length, yt);
});

test("the PlayStation title still reaches YouTube when Twitch can't be read", async () => {
    presence = { me: { online: true, title: "Tom Clancy's Ghost Recon Wildlands", titleId: "CUSA05410_00", status: "Chapter 3" }, friends: {} };
    channelThrows = true;
    const yt = calls.yt.length;
    const out = await runUser({ key: "k2", cfg });
    channelThrows = false;
    assert.strictEqual(out.mode, "PlayStation");
    assert.strictEqual(out.title, "Chapter 3");
    assert.match(out.twitch_read_error, /401/);
    assert.strictEqual(calls.yt.length, yt + 1);              // YouTube still updated
    assert.strictEqual(calls.yt.at(-1), "Tom Clancy's Ghost Recon Wildlands | Chapter 3");
});

test("the PlayStation title and category reach Kick", async () => {
    secretsVal = { ...secretsVal, kick_refresh: "r" };
    const out = await runUser({ key: "k3", cfg });
    assert.deepStrictEqual(kickCalls.update.at(-1), { stream_title: "Chapter 3", category_id: 12 });
    assert.strictEqual(out.kick, "updated");
    secretsVal = { youtube_hook_url: "https://hook", youtube_hook_secret: "s", discord_webhook: "https://discord" };
});

test("source: twitch copies the Twitch name out and never asks PlayStation", async () => {
    channel = { ...channel, title: "Ghost Recon with the boys", game_name: "Tom Clancy's Ghost Recon Wildlands" };
    const patches = calls.patch.length, yt = calls.yt.length, psn = psnCalls;
    const out = await runUser({ key: "k4", cfg: { twitch_login: "werewolf3788", bot_login: "modem3788", source: "twitch" } });
    assert.strictEqual(out.mode, "copy Twitch");
    assert.strictEqual(out.title, "Ghost Recon with the boys");
    assert.strictEqual(calls.patch.length, patches);
    assert.strictEqual(calls.yt.length, yt + 1);
    assert.strictEqual(calls.yt.at(-1), "Tom Clancy's Ghost Recon Wildlands | Ghost Recon with the boys");
    assert.strictEqual(psnCalls, psn);
});

test("a new title is announced in YouTube and Kick chat, and the same title is not repeated", async () => {
    secretsVal = { youtube_hook_url: "https://hook", youtube_hook_secret: "s", kick_refresh: "r" };
    presence = { me: { online: true, title: "Tom Clancy's Ghost Recon Wildlands", titleId: "CUSA05410_00", status: "Chapter 9" }, friends: {} };
    channel = { game_id: "496000", game_name: "Tom Clancy's Ghost Recon Wildlands", title: "old", tags: [] };
    const cfgK = { twitch_login: "werewolf3788", bot_login: "modem3788", source: "auto", kick_user_id: "123" };
    const yt = calls.announce.length, kc = kickCalls.chat.length;
    const out = await runUser({ key: "k5", cfg: cfgK });
    assert.deepStrictEqual(calls.announce.slice(yt), ["\u{1F534} Chapter 9"]);      // posted in the YouTube chat
    assert.deepStrictEqual(kickCalls.chat.slice(kc), ["\u{1F534} Chapter 9"]);      // and in the Kick chat
    assert.deepStrictEqual(out.announce, { youtube: "ok updated", kick: "ok" });
    await runUser({ key: "k5", cfg: cfgK });                                        // nothing changed
    assert.strictEqual(calls.announce.length, yt + 1);
    assert.strictEqual(kickCalls.chat.length, kc + 1);
});

test("announce_title: false stops chat announcements", async () => {
    secretsVal = { youtube_hook_url: "https://hook", youtube_hook_secret: "s", kick_refresh: "r" };
    presence = { me: { online: true, title: "Tom Clancy's Ghost Recon Wildlands", titleId: "CUSA05410_00", status: "Chapter 10" }, friends: {} };
    const yt = calls.announce.length, kc = kickCalls.chat.length;
    await runUser({ key: "k6", cfg: { twitch_login: "werewolf3788", bot_login: "modem3788", source: "auto", kick_user_id: "123", announce_title: false } });
    assert.strictEqual(calls.announce.length, yt);
    assert.strictEqual(kickCalls.chat.length, kc);
    secretsVal = { youtube_hook_url: "https://hook", youtube_hook_secret: "s", discord_webhook: "https://discord" };
});

test("YouTube tags and Playing with use a squad member's linked @handle", async () => {
    loginIndex.raymystyro = "ray_at_gmail_com";
    usersDb["users/ray_at_gmail_com"] = { username: "Ray", youtube_handle: "@Monopoly_God", stream_sync: { twitch_login: "raymystyro" } };
    presence = {
        me: { online: true, title: "Tom Clancy's Ghost Recon Wildlands", titleId: "CUSA05410_00", status: "Chapter 11" },
        friends: { OneLIVIDMAN: { online: true, title: "Tom Clancy's Ghost Recon Wildlands", titleId: "CUSA05410_00" } }
    };
    channel = { game_id: "496000", game_name: "Tom Clancy's Ghost Recon Wildlands", title: "old", tags: [] };
    const out = await runUser({ key: "k7", cfg });
    assert.deepStrictEqual(out.squad, ["raymystyro"]);
    assert.ok(calls.ytMeta.at(-1).tags.includes("Ray"));
    assert.ok(calls.ytMeta.at(-1).tags.includes("@Monopoly_God"));
    assert.deepStrictEqual(calls.ytMeta.at(-1).playing_with, ["@Monopoly_God"]);
    assert.strictEqual(calls.yt.at(-1), "Tom Clancy's Ghost Recon Wildlands | Chapter 11 w/ @raymystyro");
    delete loginIndex.raymystyro;
    delete usersDb["users/ray_at_gmail_com"];
});
