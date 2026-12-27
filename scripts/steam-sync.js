/* ============================================================================
 * File: steam-sync.js
 * Location: /scripts/steam-sync.js
 * Description: Steam sync for Kevin's DB (entertainment-71888 RTDB).
 *   INPUT : /users/{emailKey}.steam_id  (17-digit SteamID64, a profile link,
 *           or a custom /id/ name; custom names are resolved here)
 *   OUTPUT: /steam_users/{steamId64}
 *             profile  { name, avatar, profileUrl, public, state, currentGame }
 *             friends  { public, count, list:[steamId64...] }
 *             games    { public, count, recent:[...] }
 *             library  { appid: { n, t, l, i } } n=name t=minutes played l=last played (unix) i=icon hash
 *             ach      { appid: { n, got, total, pct, checked, u:[[apiName, unlockUnix]...] } }  achievements for the
 *                      games they play (recent first, then most played); u = unlocked only
 *             achTotals { games, got, total, perfect }
 *           /steam_games/{appid} = { name, schema_at, ach:{ apiName: { n, d, i, g, h } } }   shared names/descriptions/icons
 *             updated_at
 *           /steam_vanity/{customName} = steamId64
 *   Steam only returns friends / games when the player's Steam privacy
 *   settings make them public. Nothing secret is written.
 *   Keys   : Steam Web API only needs any valid key to read a public profile,
 *            owned/recent games, achievements, and currently-playing status.
 *            Each user's own key from /user_secrets/{emailKey}.steam_api_key is
 *            tried first; then STEAM_API_KEY, the owner's saved key, and any
 *            other steam_api_key already in /user_secrets. A member with a
 *            Steam ID is never skipped just because they left their own key blank.
 *            A key Steam rejects sets /users/{emailKey}.steam_api_key_valid = false.
 *   Secrets: STEAM_API_KEY (optional if any user_secrets key exists), plus
 *            GCP_SA_KEY_WEBSITE (preferred) or FIREBASE_AUTH_SECRET to reach Kevin's DB.
 * ============================================================================ */
"use strict";

const KEVIN_RTDB_URL = "https://entertainment-71888-default-rtdb.firebaseio.com";
const friendGames = require("./friend-games.js");   // also saves every player's games to Firestore under their friend code
const API = "https://api.steampowered.com";
const KEY_RX = /^[0-9A-F]{32}$/;
const steamKeyOf = (v) => { const k = String(v || "").trim().toUpperCase(); return KEY_RX.test(k) ? k : null; };
let SITE_KEY = steamKeyOf(process.env.STEAM_API_KEY);
const SHARED_KEYS = [];
const BAD_SHARED = new Set();
function rememberSharedKey(v) {
    const k = steamKeyOf(v);
    if (k && !SHARED_KEYS.includes(k)) SHARED_KEYS.push(k);
}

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
const VANITY_RX = /^[A-Za-z0-9_-]{2,32}$/;
const RECENT_WINDOW_SEC = 14 * 24 * 3600;

/** Steam ID / vanity candidates from whatever the member typed in Settings. */
function steamIdCandidates(raw) {
    let v = String(raw || "").trim();
    if (!v) return { id: null, vanities: [] };
    const prof = v.match(/steamcommunity\.com\/profiles\/(\d{17})/i);
    if (prof) return { id: prof[1], vanities: [] };
    const digits = v.match(/\b(7656119\d{10})\b/);
    if (digits) return { id: digits[1], vanities: [] };
    const custom = v.match(/steamcommunity\.com\/id\/([^\/?#]+)/i);
    if (custom) v = decodeURIComponent(custom[1]).trim();
    const vanities = [];
    const add = (s) => { const t = String(s || "").trim(); if (VANITY_RX.test(t) && !vanities.includes(t)) vanities.push(t); };
    add(v);
    add(v.replace(/\s+/g, ""));
    add(v.replace(/[^A-Za-z0-9_-]/g, ""));
    return { id: null, vanities };
}

function steamIdFromUser(u) {
    const gaming = (u && u.gaming_platforms) || {};
    return String((u && (u.steam_id || gaming.steam_id)) || "").trim();
}

function lastUnlockUnix(entry) {
    let max = 0;
    for (const row of (entry && entry.u) || []) {
        const t = Array.isArray(row) ? Number(row[1]) || 0 : 0;
        if (t > max) max = t;
    }
    return max;
}

/** When Steam hides playtime, last-played is 0. Use the latest achievement unlock so recent games still sort first. */
function fillLastPlayedFromAchievements(library, ach) {
    for (const [appid, game] of Object.entries(library || {})) {
        if (!game || game.l) continue;
        const unlocked = lastUnlockUnix(ach && ach[appid]);
        if (unlocked) game.l = unlocked;
    }
}

function recentFromLibrary(library, steamRecent) {
    const fromSteam = (steamRecent?.response?.games || []).map((g) => ({
        appid: g.appid, name: g.name || `App ${g.appid}`,
        minutes2w: g.playtime_2weeks || 0, minutesTotal: g.playtime_forever || 0
    }));
    if (fromSteam.length) return fromSteam;
    const cutoff = Math.floor(Date.now() / 1000) - RECENT_WINDOW_SEC;
    return Object.entries(library || {})
        .filter(([, g]) => g && (g.l || 0) >= cutoff)
        .sort((a, b) => (b[1].l || 0) - (a[1].l || 0))
        .slice(0, 10)
        .map(([appid, g]) => ({ appid: Number(appid) || appid, name: g.n || `App ${appid}`, minutes2w: 0, minutesTotal: g.t || 0 }));
}

async function rememberVanity(vanityCache, names, id) {
    for (const name of names) {
        const k = safeKey(name);
        if (!k) continue;
        vanityCache[k] = id;
        await dbSet(`platforms/steam_vanity/${k}`, id);
    }
}

/** Turn whatever the user typed into a SteamID64, or null. */
async function toSteamId64(raw, vanityCache, key) {
    const parsed = steamIdCandidates(raw);
    if (parsed.id) return parsed.id;
    const tried = new Set();
    for (const vanity of parsed.vanities) {
        const k = safeKey(vanity);
        if (vanityCache[k]) {
            await rememberVanity(vanityCache, parsed.vanities.concat(safeKey(raw)), vanityCache[k]);
            return vanityCache[k];
        }
        if (tried.has(k)) continue;
        tried.add(k);
        const j = await steam(key, "ISteamUser/ResolveVanityURL/v1", { vanityurl: vanity });
        const id = j?.response?.success === 1 ? j.response.steamid : null;
        if (id) {
            await rememberVanity(vanityCache, parsed.vanities.concat(safeKey(raw), vanity), id);
            return id;
        }
    }
    return null;
}

const STATES = ["offline", "online", "busy", "away", "snooze", "looking to trade", "looking to play"];

/* Any valid Steam Web API key can read a public profile. Prefer the member's own key, then shared keys. */
const OWNER_KEY = (process.env.OWNER_EMAIL_KEY || "raykevin71888_at_gmail_com").trim();
async function withKey(acct, fn) {
    const order = [];
    if (acct.key && !acct.badKey) order.push(["own", acct.key]);
    for (const key of SHARED_KEYS) {
        if (!key || BAD_SHARED.has(key) || key === acct.key) continue;
        order.push(["shared", key]);
    }
    for (const [kind, key] of order) {
        try { return await fn(key); }
        catch (e) {
            if (!(e instanceof BadKeyError)) throw e;
            if (kind === "own") {
                acct.badKey = true;
                console.warn(`[STEAM] ${acct.emailKey}: own API key rejected by Steam.`);
                await dbSet(`users/${acct.emailKey}/steam_api_key_valid`, false).catch(() => {});
            } else {
                BAD_SHARED.add(key);
                console.warn("[STEAM] A shared Steam API key was rejected; trying the next available key.");
            }
        }
    }
    throw new Error("no working Steam API key (own key missing or rejected, and no shared key available).");
}

/** Same data, saved for every member who entered this Steam account: Firestore user/{friendCode}/platform/steam. */
async function saveToFriendCodes(id, accounts, users, p, library, ach, achTotals, owned, recent) {
    const codes = [...new Set(accounts.filter((a) => a.id === id).map((a) => friendGames.friendCodeOf(users[a.emailKey])).filter(Boolean))];
    if (!codes.length) return;
    const recentIds = new Set((Array.isArray(recent) ? recent : recent?.response?.games || []).map((g) => String(g.appid)));
    const rows = Object.entries(library).map(([appid, v]) => ({ appid, ...v }))
        .sort((x, y) => (recentIds.has(y.appid) - recentIds.has(x.appid)) || ((y.l || 0) - (x.l || 0)) || ((y.t || 0) - (x.t || 0)));
    const games = [];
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
        }
        games.push({
            title: r.n, hours: (r.t || 0) / 60, lastPlayed: r.l ? r.l * 1000 : null,
            earned: a.total ? a.got : null, total: a.total || null, progress: a.total ? (a.got / a.total) * 100 : null,
            art: `https://cdn.cloudflare.steamstatic.com/steam/apps/${r.appid}/library_600x900.jpg`,
            playing: !!p.gameid && String(p.gameid) === String(r.appid), list, extra: { appid: r.appid }
        });
    }
    if (p.gameid && !library[p.gameid]) games.unshift({ title: p.gameextrainfo || `App ${p.gameid}`, playing: true, extra: { appid: String(p.gameid) },
        art: `https://cdn.cloudflare.steamstatic.com/steam/apps/${p.gameid}/library_600x900.jpg` });
    const profile = {
        name: p.personaname || null, avatar: p.avatarfull || p.avatarmedium || null, id,
        online: !!p.personastate, state: STATES[p.personastate] || "offline", currentGame: p.gameextrainfo || null,
        stats: { games: owned?.response?.game_count || rows.length, achievements: achTotals.got, perfect: achTotals.perfect }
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
    // Shared keys: GitHub STEAM_API_KEY, then the owner's saved key, then any other key already in user_secrets.
    rememberSharedKey(SITE_KEY);
    rememberSharedKey((secrets[OWNER_KEY] || {}).steam_api_key);
    rememberSharedKey((secrets._site || {}).steam_api_key);
    for (const row of Object.values(secrets)) rememberSharedKey(row && row.steam_api_key);
    SITE_KEY = SHARED_KEYS[0] || null;
    console.log(`[STEAM] Shared Steam API key ${SITE_KEY ? "available" : "NOT available"} (${SHARED_KEYS.length} usable key(s) in the pool).`);

    // 1. Collect every Steam account entered in Settings. A personal key is optional.
    const accounts = [];
    for (const [emailKey, u] of Object.entries(users)) {
        const steamRaw = steamIdFromUser(u);
        if (!u || !steamRaw) continue;
        const own = steamKeyOf((secrets[emailKey] || {}).steam_api_key);
        const acct = { emailKey, key: own, badKey: false };
        if (!acct.key && !SHARED_KEYS.length) { console.warn(`[STEAM] ${emailKey}: no Steam API key to use (save one in Settings, or set STEAM_API_KEY).`); continue; }
        try {
            acct.id = await withKey(acct, (k) => toSteamId64(steamRaw, vanityCache, k));
            if (acct.id) accounts.push(acct);
            else console.warn(`[STEAM] ${emailKey}: "${steamRaw}" is not a Steam ID or custom name.`);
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
            fillLastPlayedFromAchievements(library, prevAch);
            let achFetched = 0;
            if (gamesPublic) {
                const recentIds = new Set((recent?.response?.games || []).map((g) => String(g.appid)));
                const cutoff = Math.floor(Date.now() / 1000) - RECENT_WINDOW_SEC;
                for (const [appid, game] of Object.entries(library)) if ((game.l || 0) >= cutoff) recentIds.add(String(appid));
                // playtime can be hidden by the player's privacy settings (all zeros); then just go through the library
                const ownedList = owned?.response?.games || [];
                const anyPlaytime = ownedList.some((g) => (g.playtime_forever || 0) > 0);
                const played = ownedList.filter((g) => !anyPlaytime || (g.playtime_forever || 0) > 0 || recentIds.has(String(g.appid)))
                    .sort((x, y) => (recentIds.has(String(y.appid)) - recentIds.has(String(x.appid))) || ((library[y.appid]?.l || 0) - (library[x.appid]?.l || 0)) || (y.playtime_forever - x.playtime_forever))
                    .slice(0, ACH_MAX_GAMES);
                for (const g of played) {
                    if (achFetched >= ACH_MAX_PER_RUN) break;
                    const key = String(g.appid), prev = prevAch[key], recentlyPlayed = recentIds.has(key);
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
            fillLastPlayedFromAchievements(library, ach);
            const recentGames = recentFromLibrary(library, recent);

            await dbSet(`platforms/steam_users/${id}`, {
                profile: {
                    name: p.personaname || null,
                    avatar: p.avatarfull || p.avatarmedium || p.avatar || null,
                    profileUrl: p.profileurl || `https://steamcommunity.com/profiles/${id}`,
                    public: isPublic,
                    state: STATES[p.personastate] || "offline",
                    currentGame: p.gameextrainfo || null,
                    currentGameId: p.gameid || null,
                    lastLogoff: p.lastlogoff || null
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
            await saveToFriendCodes(id, accounts, users, p, library, ach, achTotals, owned, recentGames).catch((e) => console.warn(`[STEAM] friend-code save for ${id}: ${e.message}`));
            console.log(`[STEAM] ${p.personaname || id}: ${friendIds.length} friends, ${Object.keys(library).length} games, ${achTotals.got}/${achTotals.total} achievements in ${achTotals.games} games (${achFetched} fetched)${isPublic ? "" : " (profile not public)"}${acct.key && !acct.badKey ? " [own key]" : ""}.`);
            await sleep(300);
        } catch (e) {
            failed++;
            console.warn(`[STEAM] ${id}: ${e.message}`);
        }
    }
    console.log(`[STEAM] Done. Synced ${ok}, failed ${failed}.`);
    if (failed && !ok) process.exit(1);
}

if (require.main === module) {
    main().then(() => process.exit(0)).catch((e) => { console.error(`[STEAM] ${e.stack || e.message}`); process.exit(1); });
}

module.exports = { steamIdCandidates, steamIdFromUser, fillLastPlayedFromAchievements, recentFromLibrary, lastUnlockUnix, safeKey };
