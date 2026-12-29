/* ============================================================================
 * Light Steam presence refresh: current game + online state only.
 * Used by .github/workflows/presence.yml so friends' Steam "now playing"
 * stays fresh between the full library/achievement sync.
 * Writes platforms/steam_users/{id}/profile/{state,currentGame,currentGameId,online?}
 * and patches Firestore user/{code}/platform/steam profile.currentGame + games.*.now
 * ============================================================================ */
"use strict";

const friendGames = require("./friend-games.js");
const steamFriends = require("./steam-friends.js");
const KEVIN_RTDB_URL = "https://entertainment-71888-default-rtdb.firebaseio.com";
const API = "https://api.steampowered.com";
let SITE_KEY = (process.env.STEAM_API_KEY || "").trim().toUpperCase();
const KEY_RX = /^[0-9A-F]{32}$/;
const OWNER_KEY = (process.env.OWNER_EMAIL_KEY || "raykevin71888_at_gmail_com").trim();
const STATES = ["offline", "online", "busy", "away", "snooze", "looking to trade", "looking to play"];

let adminDb = null, fs = null;
function initAdmin() {
    const raw = (process.env.GCP_SA_KEY_WEBSITE || "").trim();
    if (!raw) return;
    try {
        const { initializeApp, cert, getApps } = require("firebase-admin/app");
        const { getDatabase } = require("firebase-admin/database");
        const { getFirestore } = require("firebase-admin/firestore");
        const creds = raw.startsWith("{") ? JSON.parse(raw) : JSON.parse(Buffer.from(raw, "base64").toString("utf-8"));
        if (typeof creds.private_key === "string") creds.private_key = creds.private_key.replace(/\\n/g, "\n");
        const app = getApps().find((a) => a.name === "kevinSteamPresence") ||
            initializeApp({ credential: cert(creds), databaseURL: KEVIN_RTDB_URL, projectId: creds.project_id || "entertainment-71888" }, "kevinSteamPresence");
        adminDb = getDatabase(app);
        fs = getFirestore(app);
        friendGames.useDb(fs);
    } catch (e) { console.warn("[presence] Admin SDK unavailable:", e.message); }
}
const authQ = () => (process.env.FIREBASE_AUTH_SECRET ? `?auth=${encodeURIComponent(process.env.FIREBASE_AUTH_SECRET.trim())}` : "");
async function dbGet(path) {
    if (adminDb) return (await adminDb.ref(path).once("value")).val();
    const r = await fetch(`${KEVIN_RTDB_URL}/${path}.json${authQ()}`);
    const j = await r.json();
    if (j && j.error) throw new Error(`${path}: ${j.error}`);
    return j;
}
async function dbUpdate(path, value) {
    if (adminDb) return adminDb.ref(path).update(value);
    const r = await fetch(`${KEVIN_RTDB_URL}/${path}.json${authQ()}`, { method: "PATCH", body: JSON.stringify(value) });
    if (!r.ok) throw new Error(`${path}: HTTP ${r.status}`);
}
async function dbSet(path, value) {
    if (adminDb) return adminDb.ref(path).set(value);
    const r = await fetch(`${KEVIN_RTDB_URL}/${path}.json${authQ()}`, { method: "PUT", body: JSON.stringify(value) });
    if (!r.ok) throw new Error(`${path}: HTTP ${r.status}`);
}

async function summaries(key, ids) {
    const out = {};
    for (let i = 0; i < ids.length; i += 100) {
        const qs = new URLSearchParams({ key, format: "json", steamids: ids.slice(i, i + 100).join(",") });
        const r = await fetch(`${API}/ISteamUser/GetPlayerSummaries/v2/?${qs}`);
        if (!r.ok) throw new Error("GetPlayerSummaries HTTP " + r.status);
        const j = await r.json();
        for (const p of j?.response?.players || []) out[p.steamid] = p;
    }
    return out;
}

async function patchFirestore(code, p) {
    if (!fs || !code) return;
    const ref = fs.collection("user").doc(code).collection("platform").doc("steam");
    const snap = await ref.get();
    if (!snap.exists) return;
    const d = snap.data() || {}, games = Object.assign({}, d.games || {});
    const playingId = p.gameid ? String(p.gameid) : "";
    const title = p.gameextrainfo || "";
    let changed = false;
    for (const [id, g] of Object.entries(games)) {
        const now = !!(title && (String(g.t || "").toLowerCase() === title.toLowerCase() || (playingId && String((g.extra && g.extra.appid) || "") === playingId)));
        if (!!g.now !== now) { games[id] = Object.assign({}, g, { now }); changed = true; }
    }
    const profile = Object.assign({}, d.profile || {}, {
        online: !!p.personastate,
        state: STATES[p.personastate] || "offline",
        currentGame: title || null
    });
    if (changed || (d.profile || {}).currentGame !== profile.currentGame || !!(d.profile || {}).online !== profile.online) {
        await ref.set({ profile, games, updatedAt: Date.now() }, { merge: true });
    }
}

async function main() {
    initAdmin();
    const users = (await dbGet("users")) || {};
    let secrets = {};
    try { secrets = (await dbGet("user_secrets")) || {}; } catch (e) {}
    if (!SITE_KEY) {
        for (const c of [(secrets[OWNER_KEY] || {}).steam_api_key, (secrets._site || {}).steam_api_key]) {
            const k = String(c || "").trim().toUpperCase();
            if (KEY_RX.test(k)) { SITE_KEY = k; break; }
        }
    }
    if (!SITE_KEY) { console.warn("[presence] no Steam API key"); return; }
    const ids = [], byId = {};
    for (const [emailKey, u] of Object.entries(users)) {
        if (!u || !u.steam_id) continue;
        let id = String(u.steam_id).trim();
        const m = id.match(/\b(7656119\d{10})\b/);
        if (m) id = m[1];
        else {
            const vanity = id.replace(/\/+$/, "").split("/").pop().toLowerCase().replace(/[.$#\[\]\/]/g, "_");
            const resolved = await dbGet("platforms/steam_vanity/" + vanity).catch(() => null);
            id = typeof resolved === "string" ? resolved : "";
        }
        if (!/^7656119\d{10}$/.test(id)) continue;
        if (!byId[id]) { byId[id] = []; ids.push(id); }
        byId[id].push({ emailKey, code: friendGames.friendCodeOf(u) });
    }
    if (!ids.length) { console.log("[presence] no Steam IDs"); return; }
    const players = await summaries(SITE_KEY, ids);
    let n = 0;
    for (const id of ids) {
        const p = players[id]; if (!p) continue;
        await dbUpdate(`platforms/steam_users/${id}/profile`, {
            name: p.personaname || null,
            avatar: p.avatarfull || p.avatarmedium || p.avatar || null,
            public: p.communityvisibilitystate === 3,
            state: STATES[p.personastate] || "offline",
            currentGame: p.gameextrainfo || null,
            currentGameId: p.gameid || null,
            lastLogoff: p.lastlogoff || null
        });
        for (const a of byId[id]) await patchFirestore(a.code, p).catch((e) => console.warn("[presence] firestore", a.code, e.message));
        n++;
        console.log(`[presence] ${p.personaname || id}: ${p.gameextrainfo || STATES[p.personastate] || "offline"}`);
    }
    console.log(`[presence] updated ${n} Steam profile(s)`);
    await steamFriends.syncFriends({
        key: SITE_KEY,
        dbGet, dbSet, dbUpdate,
        ownerIds: ids,
        fullUserIds: new Set(ids),
        refreshRecent: true,
        recentMax: steamFriends.RECENT_MAX_PER_RUN,
        log: (m) => console.log(m.replace("[steam-friends]", "[presence]"))
    }).catch((e) => console.warn("[presence] friends", e.message));
}

main().then(() => process.exit(0)).catch((e) => { console.error("[presence]", e.stack || e.message); process.exit(1); });
