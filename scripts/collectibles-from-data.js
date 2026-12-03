/* Raw game data -> collectibles sources
 *
 * Some games already have a detailed data file in games/data (far_cry_6_data.json,
 * farcry_new_dawn.json). This turns any of them into a collectibles source at
 * games/data/collectibles/<gameId>.json, the same shape wildlands.json uses:
 *   data.collectibles  (a list or { type: [items] })  -> one section per type
 *   data.treasure_hunts                               -> a section
 *   data.triada_blessings_and_hunts.relics             -> a section
 * The title in game_meta names the game; its slug becomes the gameId.
 *
 * Every JSON in games/data is inspected except the PSN sync's own game.json, so a new
 * game data file becomes a collectibles list on the site without any code change.
 * A source that already exists is left alone: hand-written collectibles always win,
 * so the importer can run every day without ever overwriting a curated file.
 *
 * Run by .github/workflows/psn-trackers.yml before psn-game-trackers.js.
 *   node scripts/collectibles-from-data.js            write missing sources
 *   node scripts/collectibles-from-data.js --test     self-check only
 */
"use strict";
const fs = require("fs");
const path = require("path");

const DATA_DIR = path.join(__dirname, "..", "games", "data");
const OUT_DIR = path.join(DATA_DIR, "collectibles");
const slug = (s) => String(s || "").toLowerCase().replace(/®|™|©/g, "").replace(/[^a-z0-9]+/g, "") || "game";
const titleOf = (key) => String(key).replace(/[_-]+/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
const text = (v) => (Array.isArray(v) ? v.join(" ") : typeof v === "string" ? v : "");

/** pure: one item of any shape -> the tracker's item shape, leaving out what is not known */
function toItem(x, i, type) {
    if (typeof x === "string") return { id: `${type}_${i + 1}`, name: x, region: "", location: "", guide: "" };
    const name = x.name || x.track_name || x.relic_name || x.title || `${titleOf(type)} ${i + 1}`;
    return {
        id: String(x.id || `${type}_${i + 1}`),
        name,
        region: text(x.region),
        location: text(x.location || x.hub_location),
        guide: text(x.guide || x.solution || x.solution_steps || x.summary)
    };
}

/** pure: the sections a raw data file describes */
function sectionsFrom(data) {
    const out = {};
    const add = (key, name, list) => {
        if (!Array.isArray(list) || !list.length) return;
        out[slug(key)] = { quest_name: name || titleOf(key), region: "", description: "", total: list.length, items: list.map((x, i) => toItem(x, i, slug(key))) };
    };

    const c = data.collectibles;
    if (Array.isArray(c)) add("collectibles", "Collectibles", c);
    else if (c && typeof c === "object") for (const [type, list] of Object.entries(c)) add(type, titleOf(type), list);

    add("treasure_hunts", "Treasure Hunts", data.treasure_hunts);
    const triada = data.triada_blessings_and_hunts;
    if (triada && Array.isArray(triada.relics)) add("triada_relics", `${triada.quest_line || "Triada"} Relics`, triada.relics);
    return out;
}

/** pure: the source a raw data file becomes, or null when it has no collectibles */
function sourceFrom(data, file) {
    const meta = data.game_meta || {};
    const game = meta.title || data.title || titleOf(String(file).replace(/\.json$/i, "").replace(/_?data$/i, ""));
    const collectibles = sectionsFrom(data);
    if (!Object.keys(collectibles).length) return null;
    return {
        gameId: slug(game),
        game,
        note: "Made automatically from games/data/" + file + " by scripts/collectibles-from-data.js. Hand-written sources are never overwritten.",
        collectibles
    };
}

function selfTest() {
    const assert = require("assert");
    const s = sourceFrom({
        game_meta: { title: "Far Cry 6" },
        collectibles: { mythical_animals: [{ id: "mamutito", name: "Mamutito", region: "Isla Santuario", location: "stone arena" }] },
        triada_blessings_and_hunts: { quest_line: "Triada Blessings", relics: [{ relic_name: "Ida's Triada Relic", region: "Madrugada", location: "La Triada", solution: "Scale cliffs" }] }
    }, "far_cry_6_data.json");
    assert.strictEqual(s.gameId, "farcry6");
    assert.strictEqual(Object.keys(s.collectibles).length, 2);
    const m = s.collectibles[slug("mythical_animals")];
    assert.strictEqual(m.total, 1);
    assert.strictEqual(m.items[0].name, "Mamutito");
    assert.strictEqual(s.collectibles[slug("triada_relics")].items[0].guide, "Scale cliffs");
    assert.strictEqual(sourceFrom({ game_meta: { title: "Empty" } }, "empty.json"), null);
    assert.strictEqual(slug("Far Cry 6"), "farcry6");

    const nd = sourceFrom({ game_meta: { title: "Far Cry New Dawn" }, treasure_hunts: [{ id: "x", name: "Hunt", location: "Cave", solution_steps: ["step one", "step two"] }] }, "farcry_new_dawn.json");
    assert.strictEqual(nd.gameId, "farcrynewdawn");
    const th = nd.collectibles[slug("treasure_hunts")];
    assert.strictEqual(th.total, 1);
    assert.strictEqual(th.items[0].guide, "step one step two");   // steps become readable text
    console.log("collectibles-from-data self-test ok");
}

function main() {
    if (!fs.existsSync(DATA_DIR)) return console.log("no games/data directory");
    fs.mkdirSync(OUT_DIR, { recursive: true });
    let written = 0;
    for (const f of fs.readdirSync(DATA_DIR).filter((n) => n.endsWith(".json") && n !== "game.json")) {
        let data;
        try { data = JSON.parse(fs.readFileSync(path.join(DATA_DIR, f), "utf8")); } catch (e) { console.warn(`skipping ${f}: ${e.message}`); continue; }
        const src = sourceFrom(data, f);
        if (!src) { console.log(`[data] ${f}: no collectibles in it`); continue; }
        const out = path.join(OUT_DIR, `${src.gameId}.json`);
        if (fs.existsSync(out)) { console.log(`[data] ${src.gameId}: a source already exists, left alone`); continue; }
        fs.writeFileSync(out, JSON.stringify(src, null, 2) + "\n");
        written++;
        console.log(`[data] wrote games/data/collectibles/${src.gameId}.json (${Object.keys(src.collectibles).length} sections)`);
    }
    console.log(`[data] done, ${written} new source(s).`);
}

if (require.main === module) {
    if (process.argv.includes("--test")) selfTest();
    else main();
}
module.exports = { sectionsFrom, sourceFrom, toItem };
