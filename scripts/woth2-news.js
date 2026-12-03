/* Top up Way of the Hunter 2's updates from Steam's official announcements.
 *
 * Steam already publishes every announcement THQ Nordic puts out (patch notes, DLC packs,
 * hotfixes) through ISteamNews, so this keeps games/data/collectibles/woth2.json current
 * without anyone copying Discord posts by hand. The Steam app id comes from
 * public/games/woth2.json (platforms.steam.appId), so it can never drift out of sync.
 *
 * One entry per release: duplicates for the same date and version number are merged first
 * (keeping the official URL, and any curated version/summary), so a curated "Update 1.4"
 * and Steam's "Update 1.4: Meet the Common Impala!" stay a single entry.
 *
 * Run by .github/workflows/woth2-news.yml (daily + Run button). No secrets needed.
 *   node scripts/woth2-news.js            merge duplicates, append what's missing
 *   node scripts/woth2-news.js --dry-run    print what it would do, write nothing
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
const versionOf = (s) => (String(s || "").match(/\b(\d+\.\d+(?:\.\d+)?)\b/) || [])[1] || "";
const releaseKey = (u) => (u && u.date && versionOf(u.title) ? `${u.date}|${versionOf(u.title)}` : "");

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

/** pure: merge updates that describe the same release, keeping the official URL and any curated extras */
function pruneUpdates(source) {
    const out = [];
    const at = new Map();
    for (const u of source.updates || []) {
        const k = releaseKey(u);
        if (!k || !at.has(k)) { if (k) at.set(k, out.length); out.push(u); continue; }
        const i = at.get(k);
        const a = out[i];
        const base = a.url || !u.url ? a : u;   // prefer the entry that has a link
        const other = base === a ? u : a;
        const merged = Object.assign({}, other, base);
        for (const f of ["version", "summary"]) if (!merged[f] && other[f]) merged[f] = other[f];
        out[i] = merged;
    }
    const changed = JSON.stringify(out) !== JSON.stringify(source.updates || []);
    source.updates = out;
    return changed;
}

/** pure: which items are missing from the source's updates, oldest first */
function missingUpdates(source, news) {
    const have = source.updates || [];
    const haveTitles = new Set(have.map((u) => norm(u.title)));
    const haveReleases = new Set(have.map(releaseKey).filter(Boolean));
    return news
        .map((i) => ({
            id: `steam-${i.gid}`,
            title: i.title,
            date: isoDate(i.date),
            url: i.url,
            author: i.author || null,
            source: "steam"
        }))
        .filter((u) => {
            if (haveTitles.has(norm(u.title))) return false;
            return !haveReleases.has(releaseKey(u));   // same day and same version = already covered
        })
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
    const before = JSON.stringify(source.updates || []);
    const pruned = pruneUpdates(source);
    const add = missingUpdates(source, news);
    console.log(`[woth2-news] app ${appId}: ${news.length} official post(s), ${add.length} new`);
    if (pruned) console.log(`[woth2-news] merged duplicate releases: ${JSON.parse(before).length} -> ${source.updates.length}`);
    add.forEach((u) => console.log(`[woth2-news] + ${u.date} ${u.title} ${u.url}`));
    if ((!add.length && !pruned) || dry) return;
    mergeUpdates(source, add);
    fs.writeFileSync(SOURCE_FILE, JSON.stringify(source, null, 2) + "\n");
    console.log(`[woth2-news] wrote ${SOURCE_FILE}`);
}

if (process.argv.includes("--test")) {
    const assert = require("assert");
    const at = (d) => Date.parse(`${d}T12:00:00Z`) / 1000;   // a real epoch for that day
    const src = { updates: [
        { id: "1.4", title: "Update 1.4", date: "2026-10-28" },
        { id: "1.4-hotfix", title: "Update 1.4 hotfix", date: "2026-11-04", version: "217135" },
        { id: "1.5", title: "Update 1.5", date: "2026-11-16" },
        { id: "1.6", title: "Update 1.6", date: "2026-12-01", version: "221763", summary: "HUD and group spooking" }
    ] };
    const news = [
        { gid: "5", title: "The Bergara Pack Is Out Now", date: at("2026-12-03"), url: "https://example.com/e" },
        { gid: "4", title: "Update 1.6 is out now", date: at("2026-12-01"), url: "https://example.com/d" },
        { gid: "3", title: "Hotfix for Update 1.5 is out now", date: at("2026-11-19"), url: "https://example.com/c" },
        { gid: "2", title: "Update 1.6 is out now (repost)", date: at("2026-12-01"), url: "https://example.com/b" },
        { gid: "1", title: "Update 1.4: Meet the Common Impala!", date: at("2026-10-28"), url: "https://example.com/a" }
    ];

    // same release, one entry: the curated 1.6 keeps its version and summary, gains Steam's URL
    assert.deepStrictEqual(missingUpdates(src, news).map((u) => u.title), ["Hotfix for Update 1.5 is out now", "The Bergara Pack Is Out Now"]);
    mergeUpdates(src, missingUpdates(src, news));
    assert.strictEqual(src.updates.filter((u) => u.title === "Update 1.6").length, 1);
    assert.deepStrictEqual(missingUpdates(src, news), []);   // idempotent

    // a duplicate that is already in the file gets merged, keeping the URL and the curated extras
    const dup = { updates: [
        { id: "1.4", title: "Update 1.4", date: "2026-10-28", version: "217135", summary: "Common Impala" },
        { id: "steam-1", title: "Update 1.4: Meet the Common Impala!", date: "2026-10-28", url: "https://example.com/1_4" }
    ] };
    assert.strictEqual(pruneUpdates(dup), true);
    assert.strictEqual(dup.updates.length, 1);
    assert.strictEqual(dup.updates[0].url, "https://example.com/1_4");
    assert.strictEqual(dup.updates[0].version, "217135");
    assert.strictEqual(dup.updates[0].summary, "Common Impala");
    assert.strictEqual(pruneUpdates(dup), false);   // already merged

    // no version number in the title = never merged, kept as separate history
    const hist = { updates: [{ title: "Hunter Log #11", date: "2026-11-26" }, { title: "Hunter Log #11", date: "2026-11-26" }] };
    assert.strictEqual(pruneUpdates(hist), false);
    assert.strictEqual(hist.updates.length, 2);
    assert.strictEqual(versionOf("Hotfix for version 1.4"), "1.4");
    console.log("woth2-news self-test ok");
} else {
    main().catch((e) => { console.error(e); process.exit(1); });
}
