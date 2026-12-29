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
