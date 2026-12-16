/* PSN trophy lists -> game tracker files (public/games/*.json)
 *
 * The PSN sync (Playstation/psn.js) already saves every game's full trophy list in Ray's
 * playstation-stats Firestore (games/{key}, indexed by trophy-list id in meta/gameIndex), and
 * which games each crew member has trophies in (players/{onlineId}/trophyProgress/{commId}).
 * This script uses that so trophy lists never have to be pasted in by hand:
 *   - a tracker file with no trophy list (or the wrong one) gets PlayStation's list, in PSN order
 *   - a tracker file with no PSN id (commId) but the same game name gets its commId filled in
 *   - a game that 2+ crew members have played and that has no tracker yet gets a new file
 * Curated lists are left alone when they already match PlayStation's names.
 *
 * Run by .github/workflows/psn-trackers.yml (daily + Run button). Needs FIREBASE_SERVICE_RAY.
 *   node scripts/psn-game-trackers.js            write files
 *   node scripts/psn-game-trackers.js --test     self-check only (no Firebase)
 */
"use strict";
const fs = require("fs");
const path = require("path");

const GAMES_DIR = path.join(__dirname, "..", "public", "games");
const MIN_PLAYERS_FOR_NEW = Number(process.env.TRACKER_MIN_PLAYERS || 2);   // "games we played"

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
    const known = new Set();
    let changed = 0;
    const write = (x, why) => { fs.writeFileSync(x.p, JSON.stringify(x.d, null, 2) + "\n"); changed++; console.log(`[trackers] ${why}: ${x.f}`); };

    for (const x of files) {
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
    }

    // new trackers for games 2+ crew members played
    const taken = new Set(files.map((x) => x.f.replace(/\.json$/, "")));
    for (const [id, who] of Object.entries(playedBy)) {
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
            collectible_notes: "Made automatically from the PlayStation trophy list. Collectibles, missions and guides can be added to this file later.",
            trophies: list
        };
        write({ p: path.join(GAMES_DIR, `${key}.json`), f: `${key}.json`, d: JSON.parse(JSON.stringify(d)) }, `new tracker (${[...who].join(", ")})`);
    }
    console.log(`[trackers] done, ${changed} file(s) changed.`);
}

if (process.argv.includes("--test")) selfTest();
else main().catch((e) => { console.error(e); process.exit(1); });

module.exports = { decide, mergeTrophies, commIdsOf, toTrackerTrophy };
