"use strict";
/* StreamHook.gs is Apps Script, so this checks the live-update path in the source:
 * title, tags and the Playing with line are applied, and categoryId is kept. */
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");

const src = fs.readFileSync(path.join(__dirname, "..", "StreamHook.gs"), "utf8");

test("YouTube hook applies title, tags and description on the live video", () => {
    assert.match(src, /function setYouTubeLive_/);
    assert.match(src, /data\.type === "youtube_title"/);
    assert.match(src, /setYouTubeLive_\(data\)/);
    assert.match(src, /snippet\.tags = nextTags/);
    assert.match(src, /snippet\.description = nextDesc/);
    assert.match(src, /playing_with/);
    assert.match(src, /Playing with:/);
    assert.match(src, /categoryId/);
    assert.match(src, /YouTube\.Videos\.update\(\{ id: v\.id, snippet: snippet \}, "snippet"\)/);
});

test("Playing with line is rewritten in place and the rest of the description stays", () => {
    assert.match(src, /function withPlayingWith_/);
    assert.match(src, /\^Playing with:/);
});

test("setup page offers the site bot, own bot, and own account, plus a YouTube handle field", () => {
    const html = fs.readFileSync(path.join(__dirname, "..", "setup.html"), "utf8");
    assert.match(html, /value="site_bot"/);
    assert.match(html, /Site bot/);
    assert.match(html, /My own bot/);
    assert.match(html, /My own Twitch account/);
    assert.match(html, /\/mod modem3788/);
    assert.match(html, /falls back|haven't connected one, chat uses the site bot/);
    assert.match(html, /id="ytHandle"/);
    assert.match(html, /customUrl/);
    assert.match(html, /youtube_handle/);
    assert.doesNotMatch(html, /twitch_bot_refresh.*modem3788|OWNER_BOT/);
});

test("setup page links and how-to guides cover Twitch, Kick, and YouTube keys", () => {
    const html = fs.readFileSync(path.join(__dirname, "..", "setup.html"), "utf8");
    const blank = 'target="_blank" rel="noopener"';
    assert.match(html, new RegExp(`href="https://dev\\.twitch\\.tv/console/apps" ${blank}`));
    assert.match(html, /How to get Twitch keys/);
    assert.match(html, /https:\/\/ww-stream-sync\.onrender\.com\/auth\/twitch\/callback/);
    assert.match(html, /New Secret/);
    assert.match(html, new RegExp(`href="https://kick\\.com/settings/developer" ${blank}`));
    assert.match(html, /How to get Kick keys/);
    assert.match(html, /https:\/\/ww-stream-sync\.onrender\.com\/auth\/kick\/callback/);
    assert.match(html, /https:\/\/ww-stream-sync\.onrender\.com\/webhooks\/kick/);
    assert.match(html, new RegExp(`href="https://script\\.google\\.com" ${blank}`));
    assert.match(html, new RegExp(`href="https://github\\.com/Werewolf3788/Website/blob/main/server/stream-sync/StreamHook\\.gs" ${blank}`));
    assert.match(html, /How to get the YouTube hook/);
    assert.match(html, /setupStreamHook\(\)/);
    assert.match(html, /Manage deployments/);
    assert.match(html, /youtube_hook_url/);
    assert.match(html, /youtube_hook_secret/);
    assert.match(html, new RegExp(`href="https://studio\\.youtube\\.com" ${blank}`));
    assert.match(html, new RegExp(`href="https://www\\.youtube\\.com/account_advanced" ${blank}`));
    assert.match(html, /How to get your Channel ID and @handle/);
});

test("setup page strips a pasted youtube.com/@handle URL down to @handle", () => {
    const html = fs.readFileSync(path.join(__dirname, "..", "setup.html"), "utf8");
    const m = html.match(/function ytHandleOf\(raw\) \{[\s\S]*?\n\}/);
    assert.ok(m, "ytHandleOf is on the setup page");
    const ytHandleOf = new Function(`${m[0]}; return ytHandleOf;`)();
    assert.strictEqual(ytHandleOf("https://www.youtube.com/@Monopoly_God"), "@Monopoly_God");
    assert.strictEqual(ytHandleOf("youtube.com/@Monopoly_God"), "@Monopoly_God");
    assert.strictEqual(ytHandleOf("https://www.youtube.com/@Monopoly_God/videos"), "@Monopoly_God");
    assert.strictEqual(ytHandleOf("@Monopoly_God"), "@Monopoly_God");
    assert.strictEqual(ytHandleOf("https://www.youtube.com/channel/UCxxxxxxxxxxxxxxxxxxxxxx"), "");
});
