"use strict";
/* Setup page help links and YouTube handle parsing live in setup.html. */
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");

const src = fs.readFileSync(path.join(__dirname, "..", "setup.html"), "utf8");

test("owner App keys card links Twitch, Kick and the YouTube hook with how-to help", () => {
    assert.match(src, /href="https:\/\/dev\.twitch\.tv\/console\/apps"[^>]*target="_blank"[^>]*rel="noopener"/);
    assert.match(src, /How to get Twitch keys/);
    assert.match(src, /https:\/\/ww-stream-sync\.onrender\.com\/auth\/twitch\/callback/);
    assert.match(src, /New Secret/);
    assert.match(src, /href="https:\/\/kick\.com\/settings\/developer"[^>]*target="_blank"[^>]*rel="noopener"/);
    assert.match(src, /How to get Kick keys/);
    assert.match(src, /https:\/\/ww-stream-sync\.onrender\.com\/auth\/kick\/callback/);
    assert.match(src, /https:\/\/ww-stream-sync\.onrender\.com\/webhooks\/kick/);
    assert.match(src, /href="https:\/\/script\.google\.com"[^>]*target="_blank"[^>]*rel="noopener"/);
    assert.match(src, /href="https:\/\/github\.com\/Werewolf3788\/Website\/blob\/Claude-Test\/server\/stream-sync\/StreamHook\.gs"[^>]*target="_blank"[^>]*rel="noopener"/);
    assert.match(src, /How to get the YouTube hook/);
    assert.match(src, /setupStreamHook\(\)/);
    assert.match(src, /youtube_hook_url/);
    assert.match(src, /youtube_hook_secret/);
});

test("YouTube card links Studio and account advanced, and strips a full handle URL", () => {
    assert.match(src, /href="https:\/\/studio\.youtube\.com"[^>]*target="_blank"[^>]*rel="noopener"/);
    assert.match(src, /href="https:\/\/www\.youtube\.com\/account_advanced"[^>]*target="_blank"[^>]*rel="noopener"/);
    assert.match(src, /How to get your Channel ID and @handle/);
    const start = src.indexOf("function ytHandleOf");
    const end = src.indexOf('$("ytSave")');
    assert.ok(start >= 0 && end > start);
    const ytHandleOf = new Function(src.slice(start, end) + "\nreturn ytHandleOf;")();
    assert.strictEqual(ytHandleOf("@Monopoly_God"), "@Monopoly_God");
    assert.strictEqual(ytHandleOf("Monopoly_God"), "@Monopoly_God");
    assert.strictEqual(ytHandleOf("https://www.youtube.com/@Monopoly_God"), "@Monopoly_God");
    assert.strictEqual(ytHandleOf("youtube.com/@Monopoly_God"), "@Monopoly_God");
    assert.strictEqual(ytHandleOf("https://youtube.com/@Monopoly_God/videos"), "@Monopoly_God");
    assert.strictEqual(ytHandleOf("https://m.youtube.com/@Monopoly_God"), "@Monopoly_God");
    assert.strictEqual(ytHandleOf("https://www.youtube.com/channel/UCabcdefghijklmnopqrstuv"), "");
});
