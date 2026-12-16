/* PSN trophy lists -> game tracker files (public/games/*.json)
 *
 * The PSN sync (Playstation/psn.js) already saves every game's full trophy list in Ray's
 * playstation-stats Firestore (games/{key}, indexed by trophy-list id in meta/gameIndex), and
 * which games each crew member has trophies in (players/{onlineId}/trophyProgress/{commId}).
 * This script uses that so trophy lists never have to be pasted in by hand:
 *   - a tracker file with no trophy list (or the wrong one) gets PlayStation's list, in PSN order
 *   - a tracker file with no PSN id (commId) but the same game name gets its commId filled in
 *   - a game that 2+ crew members have played and that has no tracker yet gets a new file
 *   - a file gets the collectibles, tips, dlc list and update history from
 *     games/data/collectibles/<key>.json merged into it, so one file per game carries
 *     everything the site shows: trophies and collectibles
 *   - a collectibles source with no page of its own gets one, so a game appears even before
 *     anyone has earned a trophy in it
 * Collectible sets already written by hand are never replaced: new sections are merged in
 * beside them, so a hand-built file is only ever added to, never overwritten.
 * A source is matched by gameId first and only by game name when one file has that name.
 * A duplicated page is folded into another game's page (FOLDED_PAGES), and its old PSN
 * list never creates the old page again, so one game has one page with all its data.
 * Curated lists are left alone when they already match PlayStation's names.
 *
 * Run by .github/workflows/psn-trackers.yml (daily + on data changes + Run button).
 * It needs FIREBASE_SERVICE_RAY. Without it, only the self-test runs here.
 *   node scripts/psn-game-trackers.js            write files
 *   node scripts/psn-game-trackers.js --test     self-check only (no Firebase)
 */
"use strict";
const fs = require("fs");
const path = require("path");

const GAMES_DIR = path.join(__dirname, "..", "public", "games");
const COLLECTIBLES_DIR = path.join(__dirname, "..", "games", "data", "collectibles");
const MIN_PLAYERS_FOR_NEW = Number(process.env.TRACKER_MIN_PLAYERS || 1);   // every game a crew member played
const EXTRA_KEYS = ["tips", "dlc", "updates"];   // merged from the same source file

// Pages folded into another page so a game has one page. Their collectibles already live
// on the page named by `into`; listing their old PSN ids here keeps a duplicate from being
// created by the "new tracker" step. A folded page file is skipped if it ever reappears.
const FOLDED_PAGES = {
    rdr2: {
        into: "reddeadredemption2", commIds: ["NPWR09309_00"], keepAlias: true,
        set: {
            mode: "Solo Story + Red Dead Online (Multiplayer)",
            collectible_notes: "Trophies come from the PlayStation list; collectibles cover the single-player story and the Red Dead Online Collector role.",
            focus_note: "Story trophies plus all Red Dead Online Collector collections."
        }
    },
    wdlegion: {
        into: "watchdogslegion", commIds: ["NPWR21033_00"],
        extras: ["boroughs", "borough_liberation", "metrics", "recruitable_operatives", "categories"],
        set: { collectible_notes: "Trophies come from the PlayStation list; collectibles cover the single-player story and Online." }
    }
};
const FOLDED_KEYS = new Set(Object.keys(FOLDED_PAGES));
const FOLDED_COMM_IDS = new Set(Object.values(FOLDED_PAGES).flatMap((x) => x.commIds.map((id) => String(id).toUpperCase())));

const norm = (s) => String(s || "").toLowerCase().replace(/®|™|©/g, "").replace(/[^a-z0-9]/g, "");
const slug = (s) => String(s || "").toLowerCase().replace(/®|™|©/g, "").replace(/[^a-z0-9]+/g, "") || "game";

// PSN skeleton trophy -> tracker trophy (same shape the Game Companion files use)
function toTrackerTrophy(t, groups) {
    const g = (groups || []).find((x) => x && x.trophyGroupId === t.groupId);
    const out = { trophyId: t.trophyId, name: t.name || t.title, description: t.description || t.detail || "", rank: String(t.rank || t.type || "BRONZE").toUpperCase() };
    if (t.icon) out.icon = t.icon;
    if (g && t.groupId && t.groupId !== "default") out.dlcGroup = g.name || g.trophyGroupName;
    if (t.targetValue) out.targetValue = t.targetValue;
    return out;
}

// commIds a tracker file is known by (same rule as the Game Companion's psnIdsOfCatalogGame)
function commIdsOf(d) {
    const ids = new Set();
    const walk = (v, depth) => {
        if (v == null || depth > 5) return;
        if (typeof v === "string") (v.match(/NPWR\d+_\d+/gi) || []).forEach((m) => ids.add(m.toUpperCase()));
        else if (typeof v === "object") Object.values(v).forEach((x) => walk(x, depth + 1));
    };
    [d.commId, d.psn_communication_id, d.platforms && d.platforms.playstation].forEach((x) => walk(x, 0));
    return ids;
}
function allTrophies(d) {
    const out = [].concat(d.trophies || [], d.general_trophies || []);
    Object.values(d.missions || {}).forEach((m) => { if (m && Array.isArray(m.trophies)) out.push(...m.trophies); });
    return out.filter(Boolean);
}

/** pure: what to do with one tracker file given PlayStation's list. -> 'ok' | 'fill' | 'replace' */
function decide(file, psnList) {
    const have = allTrophies(file);
    if (!psnList || !psnList.length) return "ok";
    if (!have.length) return "fill";
    if (have.every((t) => t.unverified)) return "replace";   // guide-made list (no PSN order/grades yet)
    if (Array.isArray(file.general_trophies) || Object.values(file.missions || {}).some((m) => m && Array.isArray(m.trophies))) return "ok";   // split by mission: hand-built, leave it
    const psnNames = new Set(psnList.map((t) => norm(t.name)));
    const hits = have.filter((t) => psnNames.has(norm(t.name))).length;
    return hits < Math.ceil(have.length / 2) ? "replace" : "ok";   // most names unknown to PSN = wrong list
}

/** pure: merge PlayStation's list into a tracker file, keeping guide extras (tips, videos) by name */
function mergeTrophies(file, psnList) {
    const old = {};
    (file.trophies || []).forEach((t) => { if (t && t.name) old[norm(t.name)] = t; });
    file.trophies = psnList.map((t) => {
        const o = old[norm(t.name)] || {};
        const keep = {};
        Object.keys(o).forEach((k) => { if (!(k in t) && !["trophyId", "rank", "description", "name", "detail", "type", "unverified"].includes(k)) keep[k] = o[k]; });
        return Object.assign({}, t, keep);
    });
    return file;
}

/** game extras from games/data/collectibles/<key>.json: by gameId, and by game name for unique names */
function loadCollectibles() {
    const byId = {};
    const byName = {};
    if (!fs.existsSync(COLLECTIBLES_DIR)) return { byId, byName };
    for (const f of fs.readdirSync(COLLECTIBLES_DIR).filter((n) => n.endsWith(".json"))) {
        let d;
        try {
            d = JSON.parse(fs.readFileSync(path.join(COLLECTIBLES_DIR, f), "utf8"));
        } catch (e) {
            console.warn(`[trackers] skipping unreadable collectibles file ${f}: ${e.message}`);
            continue;
        }
        if (!d) continue;
        byId[norm(d.gameId || f.replace(/\.json$/, ""))] = d;
        if (d.game) (byName[norm(d.game)] = byName[norm(d.game)] || []).push(d);
    }
    return { byId, byName };
}

/** pure: how many items a collectible section stands for. Files use `total` (wildlands),
 *  `total_count` (hand-built Far Cry), any other total_* key, old `count`, or just items. */
function sectionCount(s) {
    if (!s) return 0;
    if (Number(s.total)) return Number(s.total);
    if (Number(s.total_count)) return Number(s.total_count);
    const t = Object.keys(s).find((k) => /^total/i.test(k) && Number(s[k]));
    if (t) return Number(s[t]);
    if (Number(s.count)) return Number(s.count);
    return Array.isArray(s.items) ? s.items.length : 0;
}

/** pure: a collectibles value as a dict of sections, converting the old list of categories too */
function asSheet(cols) {
    if (!cols) return {};
    if (!Array.isArray(cols)) return cols;
    const out = {};
    for (const c of cols) {
        if (!c) continue;
        const key = c.id || slug(c.quest_name || c.name);
        if (key) out[key] = c;
    }
    return out;
}

/** pure: the sections of a collectibles value, whether a dict of sets or the old list of categories */
function sectionList(cols) {
    return Object.values(asSheet(cols)).filter(Boolean);
}

/** pure: union two collectibles values, so a set already written by hand is never replaced */
function mergeSections(have, add) {
    if (!have) return add || {};
    if (!add) return have;
    return Object.assign({}, asSheet(have), asSheet(add));
}

/** pure: put collectibles, tips, dlc and updates on the file, leaving the trophy data untouched.
 *  `sources` holds exactly one source, keyed by this file's gameId (see sourceFor). */
function applyCollectibles(file, sources) {
    const src = sources[norm(file.gameId)];
    if (!src) return false;
    let changed = false;

    const cols = src.collectibles;
    if (cols && sectionList(cols).length) {
        const merged = mergeSections(file.collectibles, cols);
        if (JSON.stringify(file.collectibles || null) !== JSON.stringify(merged)) {
            file.collectibles = merged;
            file.collectibles_total = sectionList(merged).reduce((n, s) => n + sectionCount(s), 0);
            changed = true;
        }
    }

    for (const k of EXTRA_KEYS) {
        const v = src[k];
        if (!Array.isArray(v) || !v.length) continue;
        if (JSON.stringify(file[k] || null) === JSON.stringify(v)) continue;
        file[k] = v;
        changed = true;
    }
    return changed;
}

/** pure: count a file's collectibles when it has sets but no total, so the site shows a number.
 *  Only a derived total is added; the sets themselves are never touched. */
function countTotal(file) {
    const list = sectionList(file.collectibles);
    if (!list.length) return false;
    const total = list.reduce((n, s) => n + sectionCount(s), 0);
    if (!total || Number(file.collectibles_total)) return false;
    file.collectibles_total = total;
    return true;
}

/** Fold a duplicated page into the page that now carries the game: merge its collectibles,
 *  tips and page extras, write the surviving page and remove or hide the duplicate file.
 *  Returns how many pages were folded. A folded page that reappears is folded again, so the
 *  split never survives a run. */
function foldPages(files) {
    let changed = 0;
    for (const [key, fold] of Object.entries(FOLDED_PAGES)) {
        const alias = files.find((x) => x.f === `${key}.json`);
        if (!alias) continue;
        const target = files.find((x) => x.f === `${fold.into}.json`);
        if (!target) { console.log(`[trackers] ${alias.f}: no ${fold.into}.json to fold into, left alone`); continue; }
        if (alias.d.alias_of === target.d.gameId) continue;   // already folded, left as hidden data

        target.d.collectibles = mergeSections(target.d.collectibles, alias.d.collectibles);
        target.d.collectibles_total = sectionList(target.d.collectibles).reduce((n, s) => n + sectionCount(s), 0);
        const tips = target.d.tips || [];
        for (const tip of alias.d.tips || []) if (!tips.includes(tip)) tips.push(tip);
        if (tips.length) target.d.tips = tips;
        for (const k of fold.extras || []) if (!(k in target.d) && k in alias.d) target.d[k] = alias.d[k];
        for (const [k, v] of Object.entries(fold.set || {})) target.d[k] = v;

        fs.writeFileSync(target.p, JSON.stringify(target.d, null, 2) + "\n");
        if (fold.keepAlias) {
            // keep the old file only as data for a custom page (e.g. the RDO catalogue);
            // alias_of makes the site sync skip it, so it is not a second game page.
            alias.d.alias_of = target.d.gameId;
            alias.d.alias_note = `Old ${key} page, kept only as data for custom pages. The game's page is ${fold.into}.json.`;
            fs.writeFileSync(alias.p, JSON.stringify(alias.d, null, 2) + "\n");
        } else {
            fs.unlinkSync(alias.p);
            files.splice(files.indexOf(alias), 1);
        }
        changed++;
        console.log(`[trackers] folded ${alias.f} into ${target.f} (${target.d.collectibles_total} collectibles)${fold.keepAlias ? "; kept as a hidden alias" : ""}`);
    }
    return changed;
}

/** pure: which source belongs to one tracker file, or null when it is not safe to guess.
 *  gameId first; the game name only when this is the only file with that name. */
function sourceFor(file, files, sets) {
    const byId = sets.byId[norm(file.gameId)];
    if (byId) return byId;
    const name = norm(file.game || file.title);
    const same = files.filter((x) => norm(x.d.game || x.d.title) === name);
    if (same.length > 1) return null;   // two modes share the name: the source must name its gameId
    return (sets.byName[name] || [])[0] || null;
}

function selfTest() {
    const assert = require("assert");
    const psn = [{ trophyId: 0, name: "Plat", rank: "PLATINUM" }, { trophyId: 1, name: "A", rank: "BRONZE" }, { trophyId: 2, name: "B", rank: "GOLD" }];
    assert.strictEqual(decide({}, psn), "fill");
    assert.strictEqual(decide({ trophies: [{ name: "A" }, { name: "B" }] }, psn), "ok");
    assert.strictEqual(decide({ trophies: [{ name: "X" }, { name: "Y" }, { name: "A" }] }, psn), "replace");
    assert.strictEqual(decide({ general_trophies: [{ name: "X" }] }, psn), "ok");
    assert.strictEqual(decide({ trophies: [{ name: "A", unverified: true }, { name: "B", unverified: true }] }, psn), "replace");
    const m = mergeTrophies({ trophies: [{ trophyId: 9, name: "A", tip: "do it" }] }, psn);
    assert.deepStrictEqual(m.trophies[1], { trophyId: 1, name: "A", rank: "BRONZE", tip: "do it" });
    assert.deepStrictEqual([...commIdsOf({ platforms: { playstation: { commId: "npwr123_00" } } })], ["NPWR123_00"]);
    assert.strictEqual(toTrackerTrophy({ trophyId: 3, name: "D", detail: "x", type: "silver", groupId: "001" }, [{ trophyGroupId: "001", name: "DLC 1" }]).dlcGroup, "DLC 1");

    // a hand-built dict of sections is added to, never replaced
    const sources = { farcry5: {
        tips: ["buy the map after starting the mission"],
        collectibles: {
            vietnam_lighters: { quest_name: "Vietnam Lighters", total: 12, items: [{}, {}, {}] },
            comic_books: { quest_name: "Comic Books", total: 12, items: [] }
        },
        dlc: [{ id: "pulsar-pack" }],
        updates: [{ id: "1.6" }]
    } };
    const f = { gameId: "farcry5", collectibles: { baseball_cards: { quest_name: "Cougars Baseball Cards", total: 9 } }, trophies: [{ name: "A" }] };
    assert.strictEqual(applyCollectibles(f, sources), true);
    assert.strictEqual(Object.keys(f.collectibles).length, 3);   // hand-built set kept, 2 added
    assert.strictEqual(f.collectibles_total, 33);                 // 9 + 12 + 12
    assert.strictEqual(f.trophies[0].name, "A");                   // trophies untouched
    assert.deepStrictEqual(f.tips, ["buy the map after starting the mission"]);
    assert.strictEqual(applyCollectibles(f, sources), false);      // a second run changes nothing
    assert.strictEqual(applyCollectibles({ gameId: "unknown" }, sources), false);   // never a game's data on another
    assert.strictEqual(sectionCount({ total: 5, items: [{}, {}] }), 5);
    assert.strictEqual(sectionCount({ count: 7 }), 7);              // old category shape uses count
    assert.strictEqual(sectionCount({ total_count: 9, items: [] }), 9);   // hand-built Far Cry shape
    assert.strictEqual(sectionCount({ total_bones: 30, items: [{}] }), 30);
    assert.strictEqual(sectionCount({ items: [{}, {}] }), 2);
    assert.strictEqual(sectionCount(undefined), 0);

    // a hand-built list is kept too, and list + dict become one dict of sections
    const g = { gameId: "farcry5", collectibles: [{ id: "golden_age", count: 5 }] };
    assert.strictEqual(applyCollectibles(g, { farcry5: { collectibles: { comic_books: { total: 12, items: [] } } } }), true);
    assert.strictEqual(Object.keys(g.collectibles).length, 2);
    assert.strictEqual(g.collectibles_total, 17);
    assert.strictEqual(g.collectibles.golden_age.count, 5);         // hand-built entry untouched

    // a hand-built file with no total gets counted, and a total set by hand is kept
    const h = { gameId: "farcry5", collectibles: { a: { total_count: 9, items: [] }, b: { total_count: 12, items: [{}, {}] } } };
    assert.strictEqual(countTotal(h), true);
    assert.strictEqual(h.collectibles_total, 21);
    assert.strictEqual(countTotal(h), false);
    const kept = { gameId: "x", collectibles: { a: { total: 3 } }, collectibles_total: 999 };
    assert.strictEqual(countTotal(kept), false);
    assert.strictEqual(kept.collectibles_total, 999);

    // two pages with the same name are not matched by name; a folded page is in FOLDED_PAGES
    const files = [{ f: "rdr2.json", d: { game: "Red Dead Redemption 2", gameId: "RDR2" } }, { f: "reddeadredemption2.json", d: { game: "Red Dead Redemption 2", gameId: "reddeadredemption2" } }];
    const sets = { byId: { reddeadredemption2: { gameId: "reddeadredemption2" } }, byName: { reddeadredemption2: [{ gameId: "reddeadredemption2" }] } };
    assert.strictEqual(sourceFor(files[0].d, files, sets), null);            // Online: left alone
    assert.strictEqual(sourceFor(files[1].d, files, sets).gameId, "reddeadredemption2");   // story: merged
    assert.strictEqual(sourceFor({ game: "Ghost of Tsushima", gameId: "ghostoftsushima" }, files, sets), null);
    // a folded page can never be recreated by its old PSN list
    assert.strictEqual(FOLDED_KEYS.has("rdr2"), true);
    assert.strictEqual(FOLDED_KEYS.has("wdlegion"), true);
    assert.strictEqual(FOLDED_COMM_IDS.has("NPWR09309_00"), true);
    assert.strictEqual(FOLDED_COMM_IDS.has("NPWR21033_00"), true);
    console.log("psn-game-trackers self-test ok");
}

async function main() {
    const { initializeApp, cert } = require("firebase-admin/app");
    const { getFirestore } = require("firebase-admin/firestore");
    const raw = String(process.env.FIREBASE_SERVICE_RAY || "").trim();
    if (!raw) throw new Error("FIREBASE_SERVICE_RAY is not set");
    const creds = raw.startsWith("{") ? JSON.parse(raw) : JSON.parse(Buffer.from(raw, "base64").toString("utf-8"));
    if (typeof creds.private_key === "string") creds.private_key = creds.private_key.replace(/\\n/g, "\n");
    const db = getFirestore(initializeApp({ credential: cert(creds) }, "trackers"));

    // crew = the PlayStation accounts the PSN sync pulls (CORE_PACK in Playstation/psn.js)
    const psnSrc = fs.readFileSync(path.join(__dirname, "..", "Playstation", "psn.js"), "utf8");
    const crew = [...psnSrc.matchAll(/\{\s*key:\s*"[^"]+",\s*tag:\s*"([^"]+)"/g)].map((m) => m[1]);
    const playedBy = {};   // commId -> Set(tags)
    for (const tag of crew) {
        const refs = await db.collection("players").doc(tag.replace(/[.$#\[\]\/]/g, "_")).collection("trophyProgress").listDocuments();
        refs.forEach((r) => { const id = String(r.id).toUpperCase(); (playedBy[id] = playedBy[id] || new Set()).add(tag); });
    }
    const index = ((await db.collection("meta").doc("gameIndex").get()).data() || {}).entries || {};
    const skeletonCache = {};
    async function skeleton(commId) {
        if (commId in skeletonCache) return skeletonCache[commId];
        const e = index[commId];
        const snap = e && e.key ? await db.collection("games").doc(e.key).get() : null;
        return (skeletonCache[commId] = snap && snap.exists ? snap.data() : null);
    }
    const listOf = (sk) => (Array.isArray(sk && sk.trophies) ? sk.trophies : Object.values((sk && sk.trophies) || {})).filter(Boolean)
        .sort((a, b) => a.trophyId - b.trophyId).map((t) => toTrackerTrophy(t, sk.groups));

    // existing tracker files
    const files = fs.readdirSync(GAMES_DIR).filter((f) => f.endsWith(".json")).map((f) => {
        const p = path.join(GAMES_DIR, f);
        try { return { p, f, d: JSON.parse(fs.readFileSync(p, "utf8")) }; } catch (e) { return null; }
    }).filter(Boolean);
    let changed = foldPages(files);   // merge a duplicated page before anything uses the list
    const known = new Set();
    FOLDED_COMM_IDS.forEach((id) => known.add(id));   // a folded page is never recreated
    const collectibleSets = loadCollectibles();
    const write = (x, why) => { fs.writeFileSync(x.p, JSON.stringify(x.d, null, 2) + "\n"); changed++; console.log(`[trackers] ${why}: ${x.f}`); };

    for (const x of files) {
        const fileKey = x.f.replace(/\.json$/, "");
        if (FOLDED_KEYS.has(fileKey)) { console.log(`[trackers] ${x.f}: folded into ${FOLDED_PAGES[fileKey].into}, left alone`); continue; }
        let ids = commIdsOf(x.d);
        if (!ids.size) {   // no PSN id yet: find it by the game's name among games the crew played
            const want = norm(x.d.game || x.d.title);
            for (const id of Object.keys(playedBy)) {
                const sk = await skeleton(id);
                if (sk && want && norm(sk.name) === want) {
                    x.d.commId = id;
                    x.d.platforms = Object.assign({}, x.d.platforms, { playstation: Object.assign({}, (x.d.platforms || {}).playstation, { commId: id }) });
                    ids = new Set([id]);
                    write(x, `added PSN id ${id}`);
                    break;
                }
            }
        }
        ids.forEach((id) => known.add(id));
        const id = [...ids][0];
        const sk = id ? await skeleton(id) : null;
        const list = sk ? listOf(sk) : [];
        const act = decide(x.d, list);
        if (act !== "ok") { mergeTrophies(x.d, list); write(x, `${act === "fill" ? "added" : "replaced"} trophy list (${list.length})`); }
        const src = sourceFor(x.d, files, collectibleSets);
        if (src && applyCollectibles(x.d, { [norm(x.d.gameId)]: src })) write(x, `added collectibles (${Object.keys(x.d.collectibles || {}).length} sets, ${x.d.collectibles_total} items)`);
        if (countTotal(x.d)) write(x, `counted collectibles (${x.d.collectibles_total} items)`);
    }

    // new trackers for games a crew member played
    const taken = new Set(files.map((x) => x.f.replace(/\.json$/, "")));
    for (const [id, who] of Object.entries(playedBy)) {
        if (FOLDED_COMM_IDS.has(id)) continue;   // this list's page was folded into another one
        if (known.has(id) || who.size < MIN_PLAYERS_FOR_NEW) continue;
        const sk = await skeleton(id);
        const list = sk ? listOf(sk) : [];
        if (!sk || !list.length) continue;
        let key = slug(sk.name);
        if (taken.has(key)) key = `${key}${id.replace(/\D/g, "").slice(-4)}`;
        taken.add(key);
        const d = {
            schema_version: 1, game: sk.name, gameId: key, commId: id,
            platforms: { playstation: { commId: id, titleId: sk.titleId || sk.cusaId || undefined, conceptId: sk.conceptId || undefined } },
            image_url: sk.posterArt || undefined,
            overallProgress: 0,
            collectible_notes: "Trophies come from the PlayStation list; collectibles come from games/data/collectibles.",
            trophies: list
        };
        const own = collectibleSets.byId[norm(d.gameId)];
        if (own) applyCollectibles(d, { [norm(d.gameId)]: own });
        write({ p: path.join(GAMES_DIR, `${key}.json`), f: `${key}.json`, d: JSON.parse(JSON.stringify(d)) }, `new tracker (${[...who].join(", ")})`);
    }

    // a collectibles source with no page of its own gets one, so the game is on the site
    const havePage = new Set(files.map((x) => norm(x.d.gameId)));
    for (const src of Object.values(collectibleSets.byId)) {
        const key = norm(src.gameId);
        if (!key || havePage.has(key)) continue;
        if (FOLDED_KEYS.has(key)) continue;   // its page was folded into another game's page
        const d = {
            schema_version: 1, game: src.game, gameId: slug(src.gameId),
            note: "Collectibles only so far. The trophy list is filled in automatically once the PSN sync has the game.",
            collectibles: {}, collectibles_total: 0
        };
        applyCollectibles(d, { [key]: src });
        havePage.add(key);
        write({ p: path.join(GAMES_DIR, `${slug(src.gameId)}.json`), f: `${slug(src.gameId)}.json`, d }, "new page from a collectibles source");
    }

    console.log(`[trackers] done, ${changed} file(s) changed.`);
}

if (require.main === module) {
    if (process.argv.includes("--test")) selfTest();
    else main().catch((e) => { console.error(e); process.exit(1); });
}

module.exports = { decide, mergeTrophies, commIdsOf, toTrackerTrophy, loadCollectibles, applyCollectibles, sectionCount, mergeSections, asSheet, sourceFor, countTotal, foldPages };
