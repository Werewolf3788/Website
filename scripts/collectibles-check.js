/* Is every collectible source actually on the site?
 *
 * Checks that each section in games/data/collectibles/<gameId>.json exists in the tracker
 * file with the SAME gameId (public/games/<gameId>.json), and that every trophy a section
 * says it completes is really in that file's trophy list. Matching by gameId and never by
 * game name is the point: Red Dead Online and the Red Dead story share a name, so a name
 * match would check one game's data against the other.
 *
 * Run after psn-game-trackers.js has merged the sources, so it catches a source that never
 * landed or a trophy name that drifted, instead of the site quietly showing stale data.
 *
 *   node scripts/collectibles-check.js      exits 1 if anything is missing
 */
"use strict";
const fs = require("fs");
const path = require("path");
const { loadCollectibles } = require("./psn-game-trackers.js");

const GAMES_DIR = path.join(__dirname, "..", "public", "games");
const norm = (s) => String(s || "").toLowerCase().replace(/®|™|©/g, "").replace(/[^a-z0-9]/g, "");

const files = fs.readdirSync(GAMES_DIR).filter((f) => f.endsWith(".json")).map((f) => {
    try { return { f, d: JSON.parse(fs.readFileSync(path.join(GAMES_DIR, f), "utf8")) }; } catch (e) { return null; }
}).filter(Boolean);

const { byId } = loadCollectibles();
let problems = 0;
for (const src of Object.values(byId)) {
    const target = files.find((x) => norm(x.d.gameId) === norm(src.gameId));
    if (!target) { console.log(`${src.gameId}: no tracker file with this gameId`); problems++; continue; }
    const have = target.d.collectibles || {};
    const haveKeys = Array.isArray(have) ? have.map((c) => c && (c.id || c.quest_name)).filter(Boolean) : Object.keys(have);
    const wantKeys = Array.isArray(src.collectibles) ? src.collectibles.map((c) => c && (c.id || c.quest_name)).filter(Boolean) : Object.keys(src.collectibles || {});
    const missing = wantKeys.filter((k) => !haveKeys.includes(k));
    if (missing.length) { console.log(`${target.f}: missing collectible sections ${missing.join(", ")}`); problems++; }

    const names = new Set((target.d.trophies || []).map((t) => norm(t.name)));
    for (const sec of Object.values(src.collectibles || {})) {
        for (const tc of (sec && sec.trophy_completes) || []) {
            if (!names.has(norm(tc.trophy))) { console.log(`${target.f}: trophy "${tc.trophy}" is not in the trophy list`); problems++; }
        }
    }
}

if (problems) { console.log(`collectibles check: ${problems} problem(s)`); process.exitCode = 1; }
else console.log(`collectibles check: every source is on the site (${Object.keys(byId).length} game(s))`);
