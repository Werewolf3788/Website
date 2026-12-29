/* ============================================================================
 * File: steam-sync.js
 * Location: /scripts/steam-sync.js
 * Description: Steam sync for Kevin's DB (entertainment-71888 RTDB).
 *   INPUT : /users/{emailKey}.steam_id  (17-digit SteamID64, a profile link,
 *           or a custom /id/ name; custom names are resolved here)
 *   OUTPUT: /steam_users/{steamId64}
 *             profile  { name, avatar, profileUrl, public, state, currentGame }
 *             friends  { public, count, list:[steamId64...] }
 *             games    { public, count, recent:[...], lastPlayed }
 *           Steam friends who are not website users are also written to
 *           /steam_users/{friendId64} with profile + last-played games.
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
 *            (private, set on the Settings page) is used for that user first;
 *            the STEAM_API_KEY repo secret (or the owner's saved key) is the
 *            fallback for every member who entered a Steam ID, so friends still
 *            sync when they have not pasted their own key. A key Steam rejects
 *            sets /users/{emailKey}.steam_api_key_valid = false.
 *   Secrets: STEAM_API_KEY (optional if users saved their own), plus
 *            GCP_SA_KEY_WEBSITE (preferred) or FIREBASE_AUTH_SECRET to reach Kevin's DB.
 * ============================================================================ */
"use strict";

const KEVIN_RTDB_URL = "https://entertainment-71888-default-rtdb.firebaseio.com";
const friendGames = require("./friend-games.js");   // also saves every player's games to Firestore under their friend code
const { steamArt } = require("./steam-art.js");
const steamFriends = require("./steam-friends.js");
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
async function dbUpdate(path, value) {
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

/** Turn whatever the user typed into a SteamID64, or null. */
async function toSteamId64(raw, vanityCache, key) {
    let v = String(raw || "").trim();
    if (!v) return null;
    const prof = v.match(/steamcommunity\.com\/profiles\/(\d{17})/i);
    if (prof) return prof[1];
    const digits = v.match(/\b(7656119\d{10})\b/);
    if (digits) return digits[1];
    const custom = v.match(/steamcommunity\.com\/id\/([^\/?#\s]+)/i);
    if (custom) v = custom[1];
    if (!/^[A-Za-z0-9_-]{2,32}$/.test(v)) return null;
    const k = safeKey(v);
    if (vanityCache[k]) return vanityCache[k];
    const j = await steam(key, "ISteamUser/ResolveVanityURL/v1", { vanityurl: v });
    const id = j?.response?.success === 1 ? j.response.steamid : null;
    if (id) { vanityCache[k] = id; await dbSet(`platforms/steam_vanity/${k}`, id); }
    return id;
}

const STATES = ["offline", "online", "busy", "away", "snooze", "looking to trade", "looking to play"];

/* Key policy: a member's own key is used first. The site owner's key (SITE_KEY) is the fallback for every
 * member who saved a Steam ID, so friends who never pasted a key still sync. Close friends still share it. */
const OWNER_KEY = (process.env.OWNER_EMAIL_KEY || "raykevin71888_at_gmail_com").trim();
let siteBad = false;
async function withKey(acct, fn) {
    const order = acct.key ? [["own", acct.key], ["site", SITE_KEY]] : [["site", SITE_KEY]];
    for (const [kind, key] of order) {
        if (!key || (kind === "own" && acct.badKey) || (kind === "site" && siteBad)) continue;
        try { return await fn(key); }
        catch (e) {
            if (!(e instanceof BadKeyError)) throw e;
            if (kind === "own") {
                acct.badKey = true;
                console.warn(`[STEAM] ${acct.emailKey}: own API key rejected by Steam.`);
                await dbSet(`users/${acct.emailKey}/steam_api_key_valid`, false).catch(() => {});
            } else { siteBad = true; console.warn("[STEAM] The owner's API key was rejected; falling back to members' own keys."); }
        }
    }
    throw new Error("no working Steam API key (owner's key not available to this member, and own key missing or rejected).");
}

/** Same data, saved for every member who entered this Steam account: Firestore user/{friendCode}/platform/steam. */
async function saveToFriendCodes(id, accounts, users, p, library, ach, achTotals, owned, recent) {
    const codes = [...new Set(accounts.filter((a) => a.id === id).map((a) => friendGames.friendCodeOf(users[a.emailKey])).filter(Boolean))];
    if (!codes.length) return;
    const recentIds = new Set((recent?.response?.games || []).map((g) => String(g.appid)));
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
            art: await steamArt(r.appid),
            playing: !!p.gameid && String(p.gameid) === String(r.appid), list, extra: { appid: r.appid }
        });
    }
    if (p.gameid && !library[p.gameid]) games.unshift({ title: p.gameextrainfo || `App ${p.gameid}`, playing: true, extra: { appid: String(p.gameid) },
        art: await steamArt(p.gameid) });
    const recentUnlocks = [];
    for (const g of games) {
        for (const t of g.list || []) {
            if (t && t.e && t.t) recentUnlocks.push({ n: t.n || "Achievement", i: t.i || "", g: g.title, d: t.d || "", t: t.t, r: "" });
        }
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
    // Owner's key: STEAM_API_KEY secret if set, else the owner's own saved key in /user_secrets (or /user_secrets/_site)
    if (!SITE_KEY) {
        for (const c of [(secrets[OWNER_KEY] || {}).steam_api_key, (secrets._site || {}).steam_api_key]) {
            const k = String(c || "").trim().toUpperCase();
            if (KEY_RX.test(k)) { SITE_KEY = k; break; }
        }
    }
    // Close friends of the owner (owner's friends list, close_friend ticked) share the owner's key
    const closeKeys = new Set([OWNER_KEY]);
    for (const [code, f] of Object.entries((users[OWNER_KEY] || {}).friends || {})) {
        if (!f || f.close_friend !== true) continue;
        const c = String(f.friend_code || code).toUpperCase();
        for (const [ek, u] of Object.entries(users)) if (u && String(u.friend_code || "").toUpperCase() === c) closeKeys.add(ek);
    }
    console.log(`[STEAM] Owner key ${SITE_KEY ? "available" : "NOT available"}; ${closeKeys.size - 1} close friend(s).`);

    // 1. Collect every Steam account entered in Settings, with that user's own key if saved
    const accounts = [];
    for (const [emailKey, u] of Object.entries(users)) {
        if (!u || !u.steam_id) continue;
        const own = String((secrets[emailKey] || {}).steam_api_key || "").trim().toUpperCase();
        const acct = { emailKey, key: KEY_RX.test(own) ? own : null, badKey: false, close: closeKeys.has(emailKey) };
        if (!acct.key && !SITE_KEY) { console.warn(`[STEAM] ${emailKey}: no Steam API key to use (save your own in Settings, or add the owner's key).`); continue; }
        try {
            acct.id = await withKey(acct, (k) => toSteamId64(u.steam_id, vanityCache, k));
            if (acct.id) accounts.push(acct);
            else console.warn(`[STEAM] ${emailKey}: "${u.steam_id}" is not a Steam ID or custom name.`);
        } catch (e) { console.warn(`[STEAM] ${emailKey}: ${e.message}`); }
        if (acct.key && !acct.badKey && u.steam_api_key_valid === false) await dbSet(`users/${emailKey}/steam_api_key_valid`, true).catch(() => {});
    }
    const byId = new Map();
    for (const a of accounts) if (!byId.has(a.id) || a.close || (a.key && !a.badKey)) byId.set(a.id, a);   // one sync per Steam account
    console.log(`[STEAM] ${byId.size} Steam account(s) to sync (${accounts.filter((a) => a.key && !a.badKey).length} with their own key).`);
    if (!byId.size) return;

    // 2. Profiles: batched with the site key when there is one, otherwise per user
    const profiles = {};
    const all = [...byId.keys()];
    const batchIds = SITE_KEY ? all : [];
    if (SITE_KEY && batchIds.length) {
        for (let i = 0; i < batchIds.length; i += 100) {
            const j = await steam(SITE_KEY, "ISteamUser/GetPlayerSummaries/v2", { steamids: batchIds.slice(i, i + 100).join(",") }).catch(() => null);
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
            const recentMapped = (recent?.response?.games || []).map((g) => {
                const lib = library[g.appid] || {};
                return {
                    appid: g.appid, name: g.name || lib.n || `App ${g.appid}`,
                    minutes2w: g.playtime_2weeks || 0, minutesTotal: g.playtime_forever || lib.t || 0,
                    lastPlayed: lib.l || 0, icon: g.img_icon_url || lib.i || ""
                };
            });
            let lastPlayed = recentMapped[0] || null;
            if (!lastPlayed && gamesPublic) {
                const ownedSorted = (owned?.response?.games || []).slice().sort((a, b) => (b.rtime_last_played || 0) - (a.rtime_last_played || 0));
                lastPlayed = steamFriends.lastPlayedFromOwned(ownedSorted);
            }

            // Achievements for the games they actually play. Earlier results are kept when a lookup fails.
            const prevAch = (await dbGet(`platforms/steam_users/${id}/ach`).catch(() => null)) || {};
            const ach = { ...prevAch };
            let achFetched = 0;
            if (gamesPublic) {
                const recentIds = new Set((recent?.response?.games || []).map((g) => String(g.appid)));
                // playtime can be hidden by the player's privacy settings (all zeros); then just go through the library
                const ownedList = owned?.response?.games || [];
                const anyPlaytime = ownedList.some((g) => (g.playtime_forever || 0) > 0);
                const played = ownedList.filter((g) => !anyPlaytime || (g.playtime_forever || 0) > 0)
                    .sort((x, y) => (recentIds.has(String(y.appid)) - recentIds.has(String(x.appid))) || (y.playtime_forever - x.playtime_forever))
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
                    recent: recentMapped,
                    lastPlayed,
                    recentChecked: Date.now()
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
    console.log(`[STEAM] Done. Synced ${ok}, failed ${failed}.`);
    const siteKey = SITE_KEY || [...byId.values()].map((a) => a.key).find(Boolean);
    if (siteKey) {
        await steamFriends.syncFriends({
            key: siteKey,
            dbGet, dbSet, dbUpdate,
            ownerIds: [...byId.keys()],
            fullUserIds: new Set(byId.keys()),
            refreshRecent: true,
            recentMax: 80,
            log: (m) => console.log(m.replace("[steam-friends]", "[STEAM]"))
        }).catch((e) => console.warn(`[STEAM] friends: ${e.message}`));
    }
    if (failed && !ok) process.exit(1);
}

main().then(() => process.exit(0)).catch((e) => { console.error(`[STEAM] ${e.stack || e.message}`); process.exit(1); });
