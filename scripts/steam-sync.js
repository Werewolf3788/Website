/* ============================================================================
 * File: steam-sync.js
 * Location: /scripts/steam-sync.js
 * Description: Steam sync for Kevin's DB (entertainment-71888 RTDB).
 *   INPUT : /users/{emailKey}.steam_id  (17-digit SteamID64, a profile link,
 *           or a custom /id/ name; custom names are resolved here)
 *   OUTPUT: /steam_users/{steamId64}
 *             profile  { name, avatar, profileUrl, public, state, currentGame, lastPlayed }
 *             friends  { public, count, list:[steamId64...], people:{ steamId64: summary } }
 *             games    { public, count, recent:[...] }
 *           Steam friends who are not site members are also stored at
 *           /steam_users/{friendSteamId64} as a light presence record
 *           (profile + last played + recent games) so the website can show
 *           Now Playing / Last Played even when they have no site account.
 *           Recently played lookups are cached ~20 minutes so the 3-minute
 *           Presence Loop can still refresh live GetPlayerSummaries every run.
 *             library  { appid: { n, t, l, i } } n=name t=minutes played l=last played (unix) i=icon hash
 *             ach      { appid: { n, got, total, pct, checked, u:[[apiName, unlockUnix]...] } }  achievements for the
 *                      games they play (recent first, then most played); u = unlocked only
 *             achTotals { games, got, total, perfect }
 *           /steam_games/{appid} = { name, schema_at, ach:{ apiName: { n, d, i, g, h } } }   shared names/descriptions/icons
 *             updated_at
 *           /steam_vanity/{customName} = steamId64
 *   Steam only returns friends / games when the player's Steam privacy
 *   settings make them public. Nothing secret is written.
 *   Keys   : each user's own key from /user_secrets/{emailKey}.steam_api_key
 *            (private, set on the Settings page) is used for that user first.
 *            Anyone without a working personal key uses a shared key: the
 *            STEAM_API_KEY repo secret, the owner's saved key, /user_secrets/_site,
 *            or any other valid steam_api_key already stored in /user_secrets.
 *            Steam Web API only needs one valid key to read public profiles,
 *            owned/recent games, achievements, and currently-playing status.
 *            A key Steam rejects sets /users/{emailKey}.steam_api_key_valid = false.
 *   Secrets: STEAM_API_KEY (optional if any user saved a key), plus
 *            GCP_SA_KEY_WEBSITE (preferred) or FIREBASE_AUTH_SECRET to reach Kevin's DB.
 * ============================================================================ */
"use strict";

const KEVIN_RTDB_URL = "https://entertainment-71888-default-rtdb.firebaseio.com";
const friendGames = require("./friend-games.js");   // also saves every player's games to Firestore under their friend code
const steamArtLib = require("./steam-art.js");
const API = "https://api.steampowered.com";
let SITE_KEY = (process.env.STEAM_API_KEY || "").trim().toUpperCase();
const KEY_RX = /^[0-9A-F]{32}$/;

/* ---------- Database access (Admin SDK first, REST + legacy secret fallback) ---------- */
let adminDb = null;
function initAdmin() {
    const raw = (process.env.GCP_SA_KEY_WEBSITE || "").trim();
    if (!raw) return;
    try {
        const { initializeApp, cert } = require("firebase-admin/app");
        const { getDatabase } = require("firebase-admin/database");
        const creds = raw.startsWith("{") ? JSON.parse(raw) : JSON.parse(Buffer.from(raw, "base64").toString("utf-8"));
        if (typeof creds.private_key === "string") creds.private_key = creds.private_key.replace(/\\n/g, "\n");
        adminDb = getDatabase(initializeApp({ credential: cert(creds), databaseURL: KEVIN_RTDB_URL }, "kevinSteam"));
        console.log("[DB] Using Admin SDK.");
    } catch (e) {
        console.warn(`[DB] Admin SDK unavailable (${e.message}); using REST.`);
    }
}
const authQ = () => (process.env.FIREBASE_AUTH_SECRET ? `?auth=${encodeURIComponent(process.env.FIREBASE_AUTH_SECRET.trim())}` : "");

async function dbGet(path) {
    if (adminDb) return (await adminDb.ref(path).once("value")).val();
    const r = await fetch(`${KEVIN_RTDB_URL}/${path}.json${authQ()}`);
    const j = await r.json();
    if (j && j.error) throw new Error(`${path}: ${j.error}`);
    return j;
}
async function dbSet(path, value) {
    if (adminDb) return adminDb.ref(path).set(value);
    const r = await fetch(`${KEVIN_RTDB_URL}/${path}.json${authQ()}`, { method: "PUT", body: JSON.stringify(value) });
    if (!r.ok) throw new Error(`${path}: HTTP ${r.status} ${await r.text()}`);
}
async function dbPatch(path, value) {
    if (adminDb) return adminDb.ref(path).update(value);
    const r = await fetch(`${KEVIN_RTDB_URL}/${path}.json${authQ()}`, { method: "PATCH", body: JSON.stringify(value) });
    if (!r.ok) throw new Error(`${path}: HTTP ${r.status} ${await r.text()}`);
}

/* ---------- Steam API ---------- */
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
class BadKeyError extends Error {}
async function steam(key, path, params) {
    const qs = new URLSearchParams({ key, format: "json", ...params });
    for (let attempt = 1; attempt <= 3; attempt++) {
        const r = await fetch(`${API}/${path}/?${qs}`);
        if (r.status === 403) throw new BadKeyError(`${path}: Steam rejected the API key.`);
        if (r.status === 401) return { _private: true };                      // friends/games hidden by the player
        if (r.status === 429 || r.status >= 500) { await sleep(2000 * attempt); continue; }
        if (!r.ok) throw new Error(`${path}: HTTP ${r.status}`);
        return r.json();
    }
    throw new Error(`${path}: Steam kept failing (rate limit or outage).`);
}

/** Like steam(), but a 400/403/404 (no achievements for this game, or hidden) is returned as { _err } instead of throwing. */
async function steamSoft(key, path, params) {
    const qs = new URLSearchParams({ key, format: "json", ...params });
    for (let attempt = 1; attempt <= 3; attempt++) {
        const r = await fetch(`${API}/${path}/?${qs}`);
        if (r.status === 401) return { _private: true };
        if (r.status === 400 || r.status === 403 || r.status === 404) return { _err: r.status };
        if (r.status === 429 || r.status >= 500) { await sleep(2000 * attempt); continue; }
        if (!r.ok) return { _err: r.status };
        return r.json();
    }
    return { _err: 429 };
}

const ACH_MAX_GAMES = 40;                     // games checked per player (recent first, then most played)
const ACH_MAX_PER_RUN = 25;                   // fresh lookups per player per run, so a run stays short
const ACH_REUSE_MS = 24 * 3600 * 1000;        // a game not played lately is re-checked once a day
const ACH_NONE_REUSE_MS = 7 * 24 * 3600 * 1000; // "this game has no achievements" is re-checked weekly
const SCHEMA_REUSE_MS = 7 * 24 * 3600 * 1000;
const FRIEND_RECENT_REUSE_MS = 20 * 60 * 1000; // last-played cache; live summaries still refresh every run
const FRIEND_RECENT_PER_RUN = 30;             // cap recently-played lookups so the 3-minute loop stays short
const fbKey = (x) => String(x).replace(/[.$#\[\]\/]/g, "_");   // Firebase-safe key, case kept

/** Names, descriptions and icons for a game's achievements, shared by every player (/steam_games/{appid}). */
async function rememberSchema(acct, appid, gameName, playerList) {
    const cur = await dbGet(`platforms/steam_games/${appid}/schema_at`).catch(() => null);
    if (cur && Date.now() - Number(cur) < SCHEMA_REUSE_MS) return;
    const map = {};
    for (const a of playerList) map[fbKey(a.apiname)] = { n: String(a.name || a.apiname), d: String(a.description || "") };
    try {
        const j = await withKey(acct, (k) => steamSoft(k, "ISteamUserStats/GetSchemaForGame/v2", { appid, l: "english" }));
        for (const a of j?.game?.availableGameStats?.achievements || []) {
            const k = fbKey(a.name);
            const base = map[k] || { n: String(a.displayName || a.name), d: String(a.description || "") };
            base.i = String(a.icon || "").split("/").pop().replace(/\.jpg$/i, "");
            base.g = String(a.icongray || "").split("/").pop().replace(/\.jpg$/i, "");
            base.h = a.hidden ? 1 : 0;
            map[k] = base;
        }
    } catch (e) { /* names from the player's own list are still saved */ }
    await dbSet(`platforms/steam_games/${appid}`, { name: String(gameName || `App ${appid}`), schema_at: Date.now(), ach: map });
}

const ID64 = /^7656119\d{10}$/;
const safeKey = (s) => String(s || "").toLowerCase().replace(/[.$#\[\]\/]/g, "_");
const RECENT_UNLOCK_SEC = 14 * 24 * 3600;

/** Vanity / persona strings to try. Steam custom URLs cannot contain spaces, but people often paste the display name. */
function vanityCandidates(raw) {
    let v = String(raw || "").trim();
    if (!v) return [];
    const custom = v.match(/steamcommunity\.com\/id\/([^\/?#]+)/i);
    if (custom) v = decodeURIComponent(custom[1]).trim();
    const out = [];
    const add = (s) => { s = String(s || "").trim(); if (/^[A-Za-z0-9_-]{2,32}$/.test(s) && !out.includes(s)) out.push(s); };
    add(v);
    if (/\s/.test(v)) { add(v.replace(/\s+/g, "")); add(v.replace(/\s+/g, "_")); }
    return out;
}

function lastUnlockUnix(entry) {
    let max = 0;
    for (const row of (entry && entry.u) || []) {
        const t = Array.isArray(row) ? Number(row[1]) || 0 : 0;
        if (t > max) max = t;
    }
    return max;
}

/** Steam hides playtime when "Always keep my total playtime private" is on (zeros). Use achievement unlock times so recent games still sort and refresh. */
function applyHiddenPlaytime(library, ach) {
    for (const [appid, g] of Object.entries(library || {})) {
        if (!g || g.l) continue;
        const t = lastUnlockUnix(ach && ach[appid]);
        if (t) g.l = t;
    }
}

function recentFromLibrary(library, days = 14) {
    const cut = Math.floor(Date.now() / 1000) - days * 86400;
    return Object.entries(library || {})
        .filter(([, g]) => (g && (g.l || 0) >= cut))
        .sort((a, b) => ((b[1].l || 0) - (a[1].l || 0)) || ((b[1].t || 0) - (a[1].t || 0)))
        .slice(0, 10)
        .map(([appid, g]) => recentGameRow(appid, g.n, 0, g.t, g.l, g.i));
}

function steamIconUrl(appid, hash) {
    const id = String(appid || "").trim();
    const h = String(hash || "").trim();
    if (id && h) return `https://media.steampowered.com/steamcommunity/public/images/apps/${id}/${h}.jpg`;
    if (id) return `https://cdn.cloudflare.steamstatic.com/steam/apps/${id}/header.jpg`;
    return "";
}

function recentGameRow(appid, name, minutes2w, minutesTotal, lastPlayed, icon) {
    const id = Number(appid) || 0;
    return {
        appid: id,
        name: String(name || (id ? `App ${id}` : "Unknown")),
        minutes2w: Number(minutes2w) || 0,
        minutesTotal: Number(minutesTotal) || 0,
        lastPlayed: Number(lastPlayed) || 0,
        icon: steamIconUrl(id, icon)
    };
}

function mapRecentGames(list) {
    return (list || []).map((g) => recentGameRow(g.appid, g.name, g.playtime_2weeks, g.playtime_forever, g.rtime_last_played, g.img_icon_url));
}

function lastPlayedFromRecent(recent) {
    const g = (recent || [])[0];
    if (!g || !(g.name || g.appid)) return null;
    const row = recentGameRow(g.appid, g.name, g.minutes2w, g.minutesTotal, g.lastPlayed, "");
    if (g.icon) row.icon = g.icon;
    return row;
}

function lastPlayedFromOwned(games) {
    const rows = (games || []).filter((g) => g && (g.rtime_last_played || g.playtime_forever))
        .sort((a, b) => ((b.rtime_last_played || 0) - (a.rtime_last_played || 0)) || ((b.playtime_forever || 0) - (a.playtime_forever || 0)));
    const g = rows[0];
    return g ? recentGameRow(g.appid, g.name, g.playtime_2weeks, g.playtime_forever, g.rtime_last_played, g.img_icon_url) : null;
}

function vanityFromProfileUrl(url) {
    const m = String(url || "").match(/steamcommunity\.com\/id\/([^\/?#]+)/i);
    return m ? decodeURIComponent(m[1]) : "";
}

function summaryFromPlayer(p, extra) {
    p = p || {}; extra = extra || {};
    const id = String(p.steamid || extra.id || "");
    return {
        id,
        name: p.personaname || extra.name || null,
        avatar: p.avatarfull || p.avatarmedium || p.avatar || extra.avatar || null,
        profileUrl: p.profileurl || extra.profileUrl || (id ? `https://steamcommunity.com/profiles/${id}` : null),
        vanity: vanityFromProfileUrl(p.profileurl || extra.profileUrl) || extra.vanity || "",
        public: p.communityvisibilitystate === 3 || extra.public === true,
        state: STATES[p.personastate] || extra.state || "offline",
        currentGame: p.gameextrainfo || null,
        currentGameId: p.gameid || null,
        lastLogoff: p.lastlogoff || extra.lastLogoff || null
    };
}

function needsRecentRefresh(prev, now = Date.now()) {
    const at = Number(prev && (prev.recentAt || prev.checked)) || 0;
    return !at || (now - at) >= FRIEND_RECENT_REUSE_MS;
}

function pickFriendsToRefresh(ids, cache, limit = FRIEND_RECENT_PER_RUN, now = Date.now()) {
    return [...new Set(ids || [])]
        .map((id) => ({ id, at: Number((cache && cache[id] && (cache[id].recentAt || cache[id].checked)) || 0) }))
        .filter((row) => needsRecentRefresh({ recentAt: row.at }, now))
        .sort((a, b) => a.at - b.at)
        .slice(0, limit)
        .map((row) => row.id);
}

function isFullSteamRecord(rec) {
    return !!(rec && (rec.library || rec.ach || (rec.friends && rec.friends.list)));
}

function playedRecently(appid, game, recentIds, ach) {
    if (recentIds && recentIds.has(String(appid))) return true;
    const last = Math.max(Number(game && game.rtime_last_played) || 0, lastUnlockUnix(ach && ach[String(appid)]));
    return last > 0 && (Date.now() / 1000 - last) < RECENT_UNLOCK_SEC;
}

/** Turn whatever the user typed into a SteamID64, or null. */
async function toSteamId64(raw, vanityCache, key) {
    let v = String(raw || "").trim();
    if (!v) return null;
    const prof = v.match(/steamcommunity\.com\/profiles\/(\d{17})/i);
    if (prof) return prof[1];
    const digits = v.match(/\b(7656119\d{10})\b/);
    if (digits) return digits[1];
    const names = vanityCandidates(v);
    if (!names.length) return null;
    for (const name of names) {
        const k = safeKey(name);
        if (vanityCache[k]) return vanityCache[k];
        const j = await steam(key, "ISteamUser/ResolveVanityURL/v1", { vanityurl: name });
        const id = j?.response?.success === 1 ? j.response.steamid : null;
        if (id) {
            vanityCache[k] = id;
            vanityCache[safeKey(v)] = id;
            await dbSet(`platforms/steam_vanity/${k}`, id);
            if (safeKey(v) !== k) await dbSet(`platforms/steam_vanity/${safeKey(v)}`, id);
            return id;
        }
    }
    return null;
}

const STATES = ["offline", "online", "busy", "away", "snooze", "looking to trade", "looking to play"];

/* Key policy: a member's own key is tried first; every tracked Steam account can fall back to any shared key.
 * Close-friend status is unrelated: Steam Web API keys are not per-profile secrets. */
const OWNER_KEY = (process.env.OWNER_EMAIL_KEY || "raykevin71888_at_gmail_com").trim();
let KEY_POOL = [];
const badShared = new Set();
function rememberSteamKeys(secrets) {
    const add = (raw) => {
        const k = String(raw || "").trim().toUpperCase();
        if (KEY_RX.test(k) && !KEY_POOL.includes(k)) KEY_POOL.push(k);
    };
    KEY_POOL = [];
    add(SITE_KEY);
    add((secrets[OWNER_KEY] || {}).steam_api_key);
    add((secrets._site || {}).steam_api_key);
    for (const s of Object.values(secrets || {})) add(s && s.steam_api_key);
    if (!SITE_KEY && KEY_POOL[0]) SITE_KEY = KEY_POOL[0];
}
async function withKey(acct, fn) {
    const order = [];
    if (acct.key && !acct.badKey) order.push(["own", acct.key]);
    for (const key of KEY_POOL) if (key !== acct.key && !badShared.has(key)) order.push(["site", key]);
    for (const [kind, key] of order) {
        if (!key) continue;
        try { return await fn(key); }
        catch (e) {
            if (!(e instanceof BadKeyError)) throw e;
            if (kind === "own") {
                acct.badKey = true;
                console.warn(`[STEAM] ${acct.emailKey}: own API key rejected by Steam.`);
                await dbSet(`users/${acct.emailKey}/steam_api_key_valid`, false).catch(() => {});
            } else {
                badShared.add(key);
                console.warn("[STEAM] A shared API key was rejected; trying the next available key.");
            }
        }
    }
    throw new Error("no working Steam API key (own key missing or rejected, and no shared key available).");
}

/** Same data, saved for every member who entered this Steam account: Firestore user/{friendCode}/platform/steam. */
async function saveToFriendCodes(id, accounts, users, p, library, ach, achTotals, owned, recent) {
    const codes = [...new Set(accounts.filter((a) => a.id === id).map((a) => friendGames.friendCodeOf(users[a.emailKey])).filter(Boolean))];
    if (!codes.length) return;
    const recentIds = new Set([
        ...(recent?.response?.games || []).map((g) => String(g.appid)),
        ...recentFromLibrary(library).map((g) => String(g.appid))
    ]);
    const rows = Object.entries(library).map(([appid, v]) => ({ appid, ...v }))
        .sort((x, y) => (recentIds.has(y.appid) - recentIds.has(x.appid)) || ((y.l || 0) - (x.l || 0)) || ((y.t || 0) - (x.t || 0)));
    const games = [];
    const artCache = {};
    const recentUnlocks = [];
    for (const r of rows) {
        const a = ach[r.appid] || {};
        let list;   // left out when this game has no achievement data; then the saved list stays
        if (a.total) {   // every achievement of the game (locked ones too), with names and icons
            const names = (await dbGet(`platforms/steam_games/${r.appid}/ach`).catch(() => null)) || {};
            const got = new Map((a.u || []).map(([api, t]) => [api, t]));
            const icon = (f) => (f ? `https://cdn.cloudflare.steamstatic.com/steamcommunity/public/images/apps/${r.appid}/${f}.jpg` : "");
            const ids = [...new Set([...Object.keys(names), ...got.keys()])];
            list = ids.map((api) => { const d = names[api] || {}, e = got.has(api);
                return { id: api, n: d.n || api, d: d.d || "", i: icon(e ? d.i : (d.g || d.i)), e, t: e && got.get(api) ? got.get(api) * 1000 : null, h: !!d.h }; });
            list.filter((t) => t.e && t.t).forEach((t) => recentUnlocks.push({ n: t.n, i: t.i, g: r.n, r: "", t: t.t, d: t.d || "", rare: null }));
        }
        let art = (await dbGet(`platforms/steam_games/${r.appid}/art`).catch(() => null)) || "";
        if (!art) { art = await steamArtLib.steamArt(r.appid, artCache); if (art) await dbSet(`platforms/steam_games/${r.appid}/art`, art).catch(() => {}); }
        games.push({
            title: r.n, hours: (r.t || 0) / 60, lastPlayed: r.l ? r.l * 1000 : null,
            earned: a.total ? a.got : null, total: a.total || null, progress: a.total ? (a.got / a.total) * 100 : null,
            art,
            playing: !!p.gameid && String(p.gameid) === String(r.appid), list, extra: { appid: r.appid }
        });
    }
    if (p.gameid && !library[p.gameid]) {
        let art = (await dbGet(`platforms/steam_games/${p.gameid}/art`).catch(() => null)) || await steamArtLib.steamArt(p.gameid, artCache);
        games.unshift({ title: p.gameextrainfo || `App ${p.gameid}`, playing: true, extra: { appid: String(p.gameid) }, art });
    }
    recentUnlocks.sort((a, b) => (b.t || 0) - (a.t || 0));
    const profile = {
        name: p.personaname || null, avatar: p.avatarfull || p.avatarmedium || null, id,
        online: !!p.personastate, state: STATES[p.personastate] || "offline", currentGame: p.gameextrainfo || null,
        stats: { games: owned?.response?.game_count || rows.length, achievements: achTotals.got, perfect: achTotals.perfect },
        recent: recentUnlocks.slice(0, 12)
    };
    for (const code of codes) {
        const r = await friendGames.savePlatform(code, "steam", profile, games);
        console.log(`[STEAM]   -> user/${code}/platform/steam (${r.written || 0} doc(s) written)`);
    }
}

async function main() {
    initAdmin();
    const users = (await dbGet("users")) || {};
    let secrets = {};
    try { secrets = (await dbGet("user_secrets")) || {}; } catch (e) { console.warn(`[DB] user_secrets: ${e.message}`); }
    const vanityCache = (await dbGet("platforms/steam_vanity").catch(() => null)) || {};
    rememberSteamKeys(secrets);
    console.log(`[STEAM] Shared key pool: ${KEY_POOL.length} key(s) available.`);

    // 1. Collect every Steam account entered in Settings, with that user's own key if saved
    const accounts = [];
    for (const [emailKey, u] of Object.entries(users)) {
        if (!u || !u.steam_id) continue;
        const own = String((secrets[emailKey] || {}).steam_api_key || "").trim().toUpperCase();
        const acct = { emailKey, key: KEY_RX.test(own) ? own : null, badKey: false };
        if (!acct.key && !KEY_POOL.length) { console.warn(`[STEAM] ${emailKey}: no Steam API key to use (save one in Settings, or set STEAM_API_KEY / any user_secrets steam_api_key).`); continue; }
        try {
            acct.id = await withKey(acct, (k) => toSteamId64(u.steam_id, vanityCache, k));
            if (acct.id) accounts.push(acct);
            else console.warn(`[STEAM] ${emailKey}: "${u.steam_id}" is not a Steam ID or custom name.`);
        } catch (e) { console.warn(`[STEAM] ${emailKey}: ${e.message}`); }
        if (acct.key && !acct.badKey && u.steam_api_key_valid === false) await dbSet(`users/${emailKey}/steam_api_key_valid`, true).catch(() => {});
    }
    const byId = new Map();
    for (const a of accounts) if (!byId.has(a.id) || (a.key && !a.badKey)) byId.set(a.id, a);   // one sync per Steam account
    console.log(`[STEAM] ${byId.size} Steam account(s) to sync (${accounts.filter((a) => a.key && !a.badKey).length} with their own key).`);
    if (!byId.size) return;

    // 2. Profiles: batched with a shared key when there is one, otherwise per user
    const profiles = {};
    const all = [...byId.keys()];
    if (SITE_KEY && all.length) {
        for (let i = 0; i < all.length; i += 100) {
            const j = await steam(SITE_KEY, "ISteamUser/GetPlayerSummaries/v2", { steamids: all.slice(i, i + 100).join(",") }).catch(() => null);
            for (const p of j?.response?.players || []) profiles[p.steamid] = p;
        }
    }

    // 3. Friends + games per account
    let ok = 0, failed = 0;
    for (const [id, acct] of byId) {
        try {
            let p = profiles[id];
            if (!p) p = (await withKey(acct, (k) => steam(k, "ISteamUser/GetPlayerSummaries/v2", { steamids: id })))?.response?.players?.[0] || {};
            const isPublic = p.communityvisibilitystate === 3;
            const fr = await withKey(acct, (k) => steam(k, "ISteamUser/GetFriendList/v1", { steamid: id, relationship: "friend" }));
            const friendIds = (fr?.friendslist?.friends || []).map((f) => f.steamid);
            const owned = await withKey(acct, (k) => steam(k, "IPlayerService/GetOwnedGames/v1", { steamid: id, include_appinfo: 1, include_played_free_games: 1 }));
            const recent = await withKey(acct, (k) => steam(k, "IPlayerService/GetRecentlyPlayedGames/v1", { steamid: id, count: 10 }));

            const library = {};
            for (const g of owned?.response?.games || []) {
                library[g.appid] = { n: g.name || `App ${g.appid}`, t: g.playtime_forever || 0, l: g.rtime_last_played || 0, i: g.img_icon_url || "" };
            }
            const gamesPublic = !owned?._private && Array.isArray(owned?.response?.games);

            // Achievements for the games they actually play. Earlier results are kept when a lookup fails.
            const prevAch = (await dbGet(`platforms/steam_users/${id}/ach`).catch(() => null)) || {};
            const ach = { ...prevAch };
            let achFetched = 0;
            if (gamesPublic) {
                const recentIds = new Set((recent?.response?.games || []).map((g) => String(g.appid)));
                // playtime can be hidden by the player's privacy settings (all zeros); then just go through the library
                const ownedList = owned?.response?.games || [];
                const anyPlaytime = ownedList.some((g) => (g.playtime_forever || 0) > 0);
                const played = ownedList.filter((g) => !anyPlaytime || (g.playtime_forever || 0) > 0 || playedRecently(g.appid, g, recentIds, prevAch))
                    .sort((x, y) => (playedRecently(y.appid, y, recentIds, prevAch) - playedRecently(x.appid, x, recentIds, prevAch))
                        || (lastUnlockUnix(prevAch[String(y.appid)]) - lastUnlockUnix(prevAch[String(x.appid)]))
                        || ((y.playtime_forever || 0) - (x.playtime_forever || 0)))
                    .slice(0, ACH_MAX_GAMES);
                for (const g of played) {
                    if (achFetched >= ACH_MAX_PER_RUN) break;
                    const key = String(g.appid), prev = prevAch[key], recentlyPlayed = playedRecently(g.appid, g, recentIds, prevAch);
                    const age = prev && prev.checked ? Date.now() - prev.checked : Infinity;
                    if (!recentlyPlayed && age < (prev && prev.none ? ACH_NONE_REUSE_MS : ACH_REUSE_MS)) continue;
                    achFetched++;
                    const name = g.name || `App ${g.appid}`;
                    const j = await withKey(acct, (k) => steamSoft(k, "ISteamUserStats/GetPlayerAchievements/v1", { steamid: id, appid: g.appid, l: "english" }));
                    const list = j?.playerstats?.achievements;
                    if (!Array.isArray(list) || j?.playerstats?.success === false) {
                        ach[key] = { n: name, got: 0, total: 0, pct: 0, none: 1, checked: Date.now() };   // no achievements, or hidden
                    } else {
                        const got = list.filter((a) => a.achieved === 1);
                        ach[key] = {
                            n: name, got: got.length, total: list.length,
                            pct: list.length ? Math.round((got.length * 1000) / list.length) / 10 : 0,
                            checked: Date.now(),
                            u: got.map((a) => [fbKey(a.apiname), a.unlocktime || 0])
                        };
                        await rememberSchema(acct, g.appid, name, list);
                    }
                    await sleep(250);
                }
            }
            const achTotals = { games: 0, got: 0, total: 0, perfect: 0 };
            for (const a of Object.values(ach)) {
                if (!a || !a.total) continue;
                achTotals.games++; achTotals.got += a.got || 0; achTotals.total += a.total;
                if (a.got === a.total) achTotals.perfect++;
            }
            applyHiddenPlaytime(library, ach);
            const recentGames = (recent?.response?.games || []).length
                ? mapRecentGames(recent.response.games)
                : recentFromLibrary(library);
            if (!(recent?.response?.games || []).length && recentGames.length) {
                console.log(`[STEAM] ${p.personaname || id}: Steam hid recent playtime; using achievement unlock times for ${recentGames.length} recent game(s).`);
            }

            const lastPlayed = lastPlayedFromRecent(recentGames) || lastPlayedFromOwned(owned?.response?.games);
            await dbSet(`platforms/steam_users/${id}`, {
                profile: {
                    name: p.personaname || null,
                    avatar: p.avatarfull || p.avatarmedium || p.avatar || null,
                    profileUrl: p.profileurl || `https://steamcommunity.com/profiles/${id}`,
                    vanity: vanityFromProfileUrl(p.profileurl) || "",
                    public: isPublic,
                    state: STATES[p.personastate] || "offline",
                    currentGame: p.gameextrainfo || null,
                    currentGameId: p.gameid || null,
                    lastLogoff: p.lastlogoff || null,
                    lastPlayed
                },
                friends: { public: !fr?._private && !!fr?.friendslist, count: friendIds.length, list: friendIds },
                games: {
                    public: gamesPublic,
                    count: owned?.response?.game_count || 0,
                    recent: recentGames
                },
                library,
                ach,
                achTotals,
                updated_at: Date.now()
            });
            ok++;
            await saveToFriendCodes(id, accounts, users, p, library, ach, achTotals, owned, recent).catch((e) => console.warn(`[STEAM] friend-code save for ${id}: ${e.message}`));
            console.log(`[STEAM] ${p.personaname || id}: ${friendIds.length} friends, ${Object.keys(library).length} games, ${achTotals.got}/${achTotals.total} achievements in ${achTotals.games} games (${achFetched} fetched)${isPublic ? "" : " (profile not public)"}${acct.key && !acct.badKey ? " [own key]" : ""}.`);
            await sleep(300);
        } catch (e) {
            failed++;
            console.warn(`[STEAM] ${id}: ${e.message}`);
        }
    }
    await syncSteamFriends(byId).catch((e) => console.warn(`[STEAM] friend presence: ${e.message}`));
    console.log(`[STEAM] Done. Synced ${ok}, failed ${failed}.`);
    if (failed && !ok) process.exit(1);
}

async function fetchPlayerSummaries(ids, acct) {
    const out = {};
    const list = [...new Set((ids || []).filter((id) => ID64.test(id)))];
    for (let i = 0; i < list.length; i += 100) {
        const chunk = list.slice(i, i + 100);
        const j = await withKey(acct || { key: null, badKey: false }, (k) => steam(k, "ISteamUser/GetPlayerSummaries/v2", { steamids: chunk.join(",") })).catch(() => null);
        for (const p of j?.response?.players || []) out[p.steamid] = p;
        await sleep(150);
    }
    return out;
}

async function fetchFriendRecent(id, acct, prev) {
    const recent = await withKey(acct, (k) => steam(k, "IPlayerService/GetRecentlyPlayedGames/v1", { steamid: id, count: 8 }));
    let games = mapRecentGames(recent?.response?.games);
    let lastPlayed = lastPlayedFromRecent(games);
    let publicGames = !recent?._private && Array.isArray(recent?.response?.games);
    if (!games.length) {
        const owned = await withKey(acct, (k) => steam(k, "IPlayerService/GetOwnedGames/v1", { steamid: id, include_appinfo: 1, include_played_free_games: 1 }));
        if (!owned?._private && Array.isArray(owned?.response?.games)) {
            publicGames = true;
            lastPlayed = lastPlayedFromOwned(owned.response.games);
            games = (owned.response.games || [])
                .filter((g) => g && (g.rtime_last_played || 0) > 0)
                .sort((a, b) => (b.rtime_last_played || 0) - (a.rtime_last_played || 0))
                .slice(0, 8)
                .map((g) => recentGameRow(g.appid, g.name, g.playtime_2weeks, g.playtime_forever, g.rtime_last_played, g.img_icon_url));
            if (!lastPlayed) lastPlayed = lastPlayedFromRecent(games);
        }
    }
    if (!games.length && prev && Array.isArray(prev.recent) && prev.recent.length) {
        games = prev.recent;
        lastPlayed = prev.lastPlayed || lastPlayedFromRecent(games);
        publicGames = prev.public !== false;
    }
    return { public: publicGames, recent: games, lastPlayed, recentAt: Date.now() };
}

async function saveFriendPresence(id, summary, recentPack, fullIds) {
    const prev = (await dbGet(`platforms/steam_users/${id}`).catch(() => null)) || {};
    const profile = {
        ...(prev.profile || {}),
        name: summary.name,
        avatar: summary.avatar,
        profileUrl: summary.profileUrl,
        vanity: summary.vanity || "",
        public: summary.public,
        state: summary.state,
        currentGame: summary.currentGame,
        currentGameId: summary.currentGameId,
        lastLogoff: summary.lastLogoff,
        lastPlayed: recentPack.lastPlayed || (prev.profile && prev.profile.lastPlayed) || prev.lastPlayed || null
    };
    const games = {
        ...(prev.games || {}),
        public: recentPack.public,
        recent: recentPack.recent || (prev.games && prev.games.recent) || [],
        recentAt: recentPack.recentAt || (prev.games && prev.games.recentAt) || 0
    };
    if (fullIds.has(id) || isFullSteamRecord(prev)) {
        await dbPatch(`platforms/steam_users/${id}`, { profile, games, lastPlayed: profile.lastPlayed, updated_at: Date.now() });
        return;
    }
    await dbSet(`platforms/steam_users/${id}`, {
        profile,
        games,
        lastPlayed: profile.lastPlayed,
        friendOnly: true,
        updated_at: Date.now()
    });
}

async function syncSteamFriends(byId) {
    const owners = [...byId.entries()];
    if (!owners.length) return;
    const fullIds = new Set(byId.keys());
    const ownerFriends = new Map();
    const allFriends = [];
    for (const [id] of owners) {
        const fr = (await dbGet(`platforms/steam_users/${id}/friends`).catch(() => null)) || {};
        const list = Array.isArray(fr.list) ? fr.list.filter((x) => ID64.test(x)) : [];
        ownerFriends.set(id, { public: !!fr.public, count: list.length, list });
        allFriends.push(...list);
    }
    const unique = [...new Set(allFriends)];
    if (!unique.length) {
        console.log("[STEAM] No public Steam friends to refresh.");
        return;
    }
    const keyAcct = owners[0][1];
    const summaries = await fetchPlayerSummaries(unique, keyAcct);
    const cache = {};
    for (const fid of unique) {
        const rec = (await dbGet(`platforms/steam_users/${fid}`).catch(() => null)) || {};
        cache[fid] = {
            recentAt: (rec.games && rec.games.recentAt) || rec.recentAt || 0,
            recent: (rec.games && rec.games.recent) || [],
            lastPlayed: (rec.profile && rec.profile.lastPlayed) || rec.lastPlayed || null,
            public: rec.games ? rec.games.public : undefined
        };
        if (fullIds.has(fid) && rec.games && Array.isArray(rec.games.recent) && rec.games.recent.length) {
            cache[fid].recentAt = rec.updated_at || Date.now();
        }
    }
    const refresh = pickFriendsToRefresh(unique, cache);
    console.log(`[STEAM] Friend presence: ${unique.length} unique friend(s), ${refresh.length} recently-played lookup(s) this run.`);
    const recentById = {};
    for (const fid of unique) {
        recentById[fid] = {
            public: cache[fid].public !== false,
            recent: cache[fid].recent || [],
            lastPlayed: cache[fid].lastPlayed || lastPlayedFromRecent(cache[fid].recent),
            recentAt: cache[fid].recentAt || 0
        };
    }
    for (const fid of refresh) {
        try {
            recentById[fid] = await fetchFriendRecent(fid, keyAcct, cache[fid]);
        } catch (e) {
            console.warn(`[STEAM] recent games ${fid}: ${e.message}`);
        }
        await sleep(200);
    }
    for (const fid of unique) {
        if (fullIds.has(fid)) continue;   // site members already have a full steam_users record from their own sync
        const p = summaries[fid] || { steamid: fid };
        const summary = summaryFromPlayer(p, { id: fid });
        try { await saveFriendPresence(fid, summary, recentById[fid] || {}, fullIds); }
        catch (e) { console.warn(`[STEAM] save friend ${fid}: ${e.message}`); }
    }
    for (const [id, fr] of ownerFriends) {
        const people = {};
        for (const fid of fr.list) {
            const rec = (await dbGet(`platforms/steam_users/${fid}`).catch(() => null)) || {};
            const profile = rec.profile || {};
            const recent = (rec.games && rec.games.recent) || [];
            people[fid] = {
                id: fid,
                name: profile.name || null,
                avatar: profile.avatar || null,
                profileUrl: profile.profileUrl || `https://steamcommunity.com/profiles/${fid}`,
                vanity: profile.vanity || vanityFromProfileUrl(profile.profileUrl) || "",
                public: profile.public === true,
                state: profile.state || "offline",
                currentGame: profile.currentGame || null,
                currentGameId: profile.currentGameId || null,
                lastPlayed: profile.lastPlayed || rec.lastPlayed || lastPlayedFromRecent(recent),
                recent: recent.slice(0, 6),
                recentAt: (rec.games && rec.games.recentAt) || 0
            };
        }
        await dbPatch(`platforms/steam_users/${id}/friends`, { people });
        const playing = Object.values(people).filter((f) => f.currentGame).length;
        const last = Object.values(people).filter((f) => !f.currentGame && f.lastPlayed && f.lastPlayed.name).length;
        console.log(`[STEAM] ${id}: ${fr.list.length} Steam friends, ${playing} playing now, ${last} with last played.`);
    }
}

if (require.main === module) {
    main().then(() => process.exit(0)).catch((e) => { console.error(`[STEAM] ${e.stack || e.message}`); process.exit(1); });
}

module.exports = {
    vanityCandidates, lastUnlockUnix, applyHiddenPlaytime, recentFromLibrary, playedRecently, safeKey,
    steamIconUrl, recentGameRow, mapRecentGames, lastPlayedFromRecent, lastPlayedFromOwned,
    vanityFromProfileUrl, summaryFromPlayer, needsRecentRefresh, pickFriendsToRefresh, isFullSteamRecord
};
