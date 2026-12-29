"use strict";
/* StreamHook.gs is Apps Script, so these checks read the source: the YouTube
 * update must apply title, tags and the Playing with line, and keep categoryId. */
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");

const src = fs.readFileSync(path.join(__dirname, "..", "StreamHook.gs"), "utf8");

test("YouTube hook applies title, tags and description on the live video", () => {
    assert.match(src, /function setYouTubeMeta_/);
    assert.match(src, /data\.type === "youtube_title"\) return out\(setYouTubeMeta_\(data\)\)/);
    assert.match(src, /sn\.tags = tags/);
    assert.match(src, /sn\.description = nextDesc/);
    assert.match(src, /withPlayingWith_/);
    assert.match(src, /Playing with:/);
    assert.match(src, /categoryId/);
    assert.match(src, /YouTube\.Videos\.update/);
});

test("Playing with helper rewrites only that description line", () => {
    const start = src.indexOf("function ytHandle_");
    const end = src.indexOf("function sameTags_");
    assert.ok(start >= 0 && end > start);
    const fn = new Function(src.slice(start, end) + "\nreturn withPlayingWith_;")();
    assert.strictEqual(fn("Hello friends", ["@Monopoly_God", "TJLive"]), "Hello friends\n\nPlaying with: @Monopoly_God, @TJLive");
    assert.strictEqual(fn("Hello friends\n\nPlaying with: @Old", ["Monopoly_God"]), "Hello friends\n\nPlaying with: @Monopoly_God");
    assert.strictEqual(fn("Hello friends\n\nPlaying with: @Old", []), "Hello friends");
});
