/* Top up Way of the Hunter 2's updates from Steam's official announcements.
 *
 * Steam already publishes every announcement THQ Nordic puts out (patch notes, DLC packs,
 * hotfixes) through ISteamNews, so this keeps games/data/collectibles/woth2.json current
 * without anyone copying Discord posts by hand. The Steam app id comes from
 * public/games/woth2.json (platforms.steam.appId), so it can never drift out of sync.
 *
 * Run by .github/workflows/woth2-news.yml (daily + Run button). No secrets needed.
 *   node scripts/woth2-news.js            append what's missing
 *   node scripts/woth2-news.js --dry-run    print what it would append, write nothing
 */
"use strict";
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const GAME_FILE = path.join(ROOT, "public", "games", "woth2.json");
const SOURCE_FILE = path.join(ROOT, "games", "data", "collectibles", "woth2.json");
const OFFICIAL_FEED = "steam_community_announcements";   // ignores third-party reposts like PlayGround.ru

const isoDate = (sec) => new Date(Number(sec) * 1000).toISOString().slice(0, 10);
const norm = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9]/g, "");

function steamAppId() {
    const d = JSON.parse(fs.readFileSync(GAME_FILE, "utf8"));
    const id = d && d.platforms && d.platforms.steam && d.platforms.steam.appId;
    if (!id) throw new Error(`no platforms.steam.appId in ${GAME_FILE}`);
    return id;
}

async function fetchNews(appId) {
    const url = `https://api.steampowered.com/ISteamNews/GetNewsForApp/v2/?appid=${encodeURIComponent(appId)}&count=100&maxlength=0`;
    const res = await fetch(url);
    if (!res.ok) throw new Error(`Steam news ${res.status} for app ${appId}`);
    const body = await res.json();
    const items = (body && body.appnews && body.appnews.newsitems) || [];
    return items.filter((i) => i && i.gid && i.title && i.feedname === OFFICIAL_FEED);
}

/** pure: which items are missing from the source's updates, oldest first */
function missingUpdates(source, news) {
    const have = new Set((source.updates || []).map((u) => norm(u.title)));
    return news
        .map((i) => ({
            id: `steam-${i.gid}`,
            title: i.title,
            date: isoDate(i.date),
            url: i.url,
            author: i.author || null,
            source: "steam"
        }))
        .filter((u) => !have.has(norm(u.title)))
        .sort((a, b) => a.date.localeCompare(b.date));
}

/** pure: add the missing updates in date order and return the new file */
function mergeUpdates(source, add) {
    if (!add.length) return source;
    const all = (source.updates || []).concat(add);
    all.sort((a, b) => String(a.date).localeCompare(String(b.date)));
    source.updates = all;
    return source;
}

async function main() {
    const dry = process.argv.includes("--dry-run");
    const appId = steamAppId();
    const news = await fetchNews(appId);
    const source = JSON.parse(fs.readFileSync(SOURCE_FILE, "utf8"));
    const add = missingUpdates(source, news);
    console.log(`[woth2-news] app ${appId}: ${news.length} official post(s), ${add.length} new`);
    add.forEach((u) => console.log(`[woth2-news] + ${u.date} ${u.title} ${u.url}`));
    if (!add.length || dry) return;
    mergeUpdates(source, add);
    fs.writeFileSync(SOURCE_FILE, JSON.stringify(source, null, 2) + "\n");
    console.log(`[woth2-news] wrote ${SOURCE_FILE}`);
}

if (process.argv.includes("--test")) {
    const assert = require("assert");
    const src = { updates: [{ id: "1.6", title: "Update 1.6 is out now", date: "2026-12-01" }] };
    const news = [
        { gid: "2", title: "The Bergara Pack Is Out Now", date: 1796308308, url: "https://example.com/b" },
        { gid: "1", title: "Update 1.6 is out now", date: 1796123626, url: "https://example.com/a" },
        { gid: "3", title: "Hotfix for Update 1.5 is out now", date: 1795083384, url: "https://example.com/c" }
    ];
    const add = missingUpdates(src, news);
    assert.deepStrictEqual(add.map((u) => u.title), ["Hotfix for Update 1.5 is out now", "The Bergara Pack Is Out Now"]);
    assert.strictEqual(add[0].date, "2026-11-19");
    assert.strictEqual(add[0].source, "steam");
    mergeUpdates(src, add);
    assert.deepStrictEqual(src.updates.map((u) => u.title), [
        "Hotfix for Update 1.5 is out now", "Update 1.6 is out now", "The Bergara Pack Is Out Now"
    ]);
    assert.deepStrictEqual(missingUpdates(src, news), []);   // idempotent
    console.log("woth2-news self-test ok");
} else {
    main().catch((e) => { console.error(e); process.exit(1); });
}
