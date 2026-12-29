"use strict";
/* Shared site bot: other streamers post as modem3788 using the owner's token, never their own copy of it. */
const test = require("node:test");
const assert = require("node:assert");
const path = require("path");

function fake(rel, exportsObj) {
    const p = require.resolve(path.join("..", "lib", rel));
    require.cache[p] = { id: p, filename: p, loaded: true, exports: exportsObj };
}

const OWNER = "raykevin71888_at_gmail_com";
const FAN = "fan_at_gmail_com";
const secrets = {
    [OWNER]: {
        twitch_client_id: "cid",
        twitch_client_secret: "csecret",
        twitch_bot_refresh: "OWNER_BOT_REFRESH",
        twitch_broadcaster_refresh: "OWNER_BROAD_REFRESH"
    },
    [FAN]: { twitch_broadcaster_refresh: "FAN_BROAD_REFRESH" }
};
const saved = [];

fake("store.js", {
    secrets: async (k) => secrets[k] || {},
    get: async (p) => (p === "users/" + OWNER + "/stream_sync" ? { bot_login: "modem3788" } : null),
    saveSecret: async (k, f, v) => { saved.push([k, f, v]); if (!secrets[k]) secrets[k] = {}; secrets[k][f] = v; }
});

const chats = [];
global.fetch = async (url, opt) => {
    const u = String(url);
    if (u.includes("/oauth2/token")) {
        const body = String(opt && opt.body || "");
        if (body.includes("client_credentials")) return { ok: true, json: async () => ({ access_token: "app", expires_in: 3600 }) };
        if (body.includes("OWNER_BOT_REFRESH")) return { ok: true, json: async () => ({ access_token: "site-bot-token", expires_in: 3600, refresh_token: "OWNER_BOT_REFRESH" }) };
        if (body.includes("FAN_BOT_REFRESH")) return { ok: true, json: async () => ({ access_token: "fan-bot-token", expires_in: 3600, refresh_token: "FAN_BOT_REFRESH" }) };
        if (body.includes("FAN_BROAD_REFRESH")) return { ok: true, json: async () => ({ access_token: "fan-broad-token", expires_in: 3600, refresh_token: "FAN_BROAD_REFRESH" }) };
        if (body.includes("OWNER_BROAD_REFRESH")) return { ok: true, json: async () => ({ access_token: "owner-broad-token", expires_in: 3600, refresh_token: "OWNER_BROAD_REFRESH" }) };
        return { ok: false, status: 400, json: async () => ({ message: "bad refresh" }) };
    }
    if (u.includes("/helix/users?login=")) {
        const login = decodeURIComponent(u.split("login=")[1] || "");
        const id = login === "modem3788" ? "bot-id" : login === "fanbot" ? "fan-bot-id" : "other";
        return { ok: true, status: 200, json: async () => ({ data: [{ id, login }] }) };
    }
    if (u.includes("/helix/chat/messages")) {
        chats.push({ auth: opt.headers.Authorization, body: JSON.parse(opt.body) });
        return { ok: true, status: 200, json: async () => ({ data: [{ is_sent: true }] }) };
    }
    throw new Error("unexpected fetch " + u);
};

process.env.STREAM_SYNC_APP_OWNER_KEY = OWNER;
const twitch = require("../lib/twitch");

test("siteBotPublic reports availability and login, never the refresh token", async () => {
    const info = await twitch.siteBotPublic();
    assert.deepStrictEqual(info, { available: true, login: "modem3788" });
    assert.doesNotMatch(JSON.stringify(info), /OWNER_BOT_REFRESH|csecret|token/i);
});

test("a streamer with no personal bot falls back to the site bot", async () => {
    chats.length = 0;
    const ok = await twitch.sendChat(FAN, "fan-broad-id", "", "hello", "bot");
    assert.strictEqual(ok, true);
    assert.strictEqual(chats.length, 1);
    assert.strictEqual(chats[0].auth, "Bearer site-bot-token");
    assert.strictEqual(chats[0].body.sender_id, "bot-id");
    assert.ok(!saved.some((row) => row[0] === FAN && row[1] === "twitch_bot_refresh"));
});

test("site_bot always uses modem3788 even if the streamer has their own bot", async () => {
    secrets[FAN].twitch_bot_refresh = "FAN_BOT_REFRESH";
    chats.length = 0;
    await twitch.sendChat(FAN, "fan-broad-id", "fanbot", "hello", "site_bot");
    assert.strictEqual(chats[0].auth, "Bearer site-bot-token");
    assert.strictEqual(chats[0].body.sender_id, "bot-id");
});

test("my own bot is used when that account is connected", async () => {
    chats.length = 0;
    await twitch.sendChat(FAN, "fan-broad-id", "fanbot", "hello", "bot");
    assert.strictEqual(chats[0].auth, "Bearer fan-bot-token");
    assert.strictEqual(chats[0].body.sender_id, "fan-bot-id");
});

test("streamer post_as never uses the site bot", async () => {
    chats.length = 0;
    await twitch.sendChat(FAN, "fan-broad-id", "fanbot", "hello", "streamer");
    assert.strictEqual(chats[0].auth, "Bearer fan-broad-token");
    assert.strictEqual(chats[0].body.sender_id, "fan-broad-id");
});
