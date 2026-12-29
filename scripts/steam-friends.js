/* ============================================================================
 * Steam friends: summaries + last-played games for every public friend list.
 * Used by steam-sync.js (full sync) and steam-presence.js (3-minute loop).
 *
 * GetPlayerSummaries is cheap and batched (100 IDs). GetRecentlyPlayedGames is
 * one call per friend, so it is cached for RECENT_TTL_MS and refreshed in
 * batches. Last played still shows when a friend is Invisible / Offline.
 *
 * Writes platforms/steam_users/{friendId64} for friends who are not already a
 * fully synced website user (those keep their library / achievements).
 * ============================================================================ */
"use strict";

const API = "https://api.steampowered.com";
const STATES = ["offline", "online", "busy", "away", "snooze", "looking to trade", "looking to play"];
const ID64 = /^7656119\d{10}$/;
const RECENT_TTL_MS = 20 * 60 * 1000;
const RECENT_MAX_PER_RUN = 40;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function iconUrl(appid, hash) {
    const id = String(appid || "").replace(/\D/g, "");
    const h = String(hash || "").replace(/\.jpg$/i, "");
    if (!id) return "";
    if (h) return `https://media.steampowered.com/steamcommunity/public/images/apps/${id}/${h}.jpg`;
    return `https://cdn.cloudflare.steamstatic.com/steam/apps/${id}/capsule_184x69.jpg`;
}

function headerArt(appid) {
    const id = String(appid || "").replace(/\D/g, "");
    return id ? `https://cdn.cloudflare.steamstatic.com/steam/apps/${id}/header.jpg` : "";
}

function mapRecentGame(g) {
    if (!g || !g.appid) return null;
    return {
        appid: Number(g.appid) || g.appid,
        name: g.name || `App ${g.appid}`,
        minutes2w: g.playtime_2weeks || g.minutes2w || 0,
        minutesTotal: g.playtime_forever || g.minutesTotal || 0,
        lastPlayed: g.rtime_last_played || g.lastPlayed || 0,
        icon: g.img_icon_url || g.icon || ""
    };
}

function lastPlayedFromRecent(games) {
    const list = (games || []).map(mapRecentGame).filter(Boolean);
    return list[0] || null;
}

function lastPlayedFromOwned(games) {
    const list = (games || []).filter((g) => g && g.appid);
    if (!list.length) return null;
    list.sort((a, b) => (b.rtime_last_played || 0) - (a.rtime_last_played || 0) || (b.playtime_forever || 0) - (a.playtime_forever || 0));
    const g = list[0];
    if (!(g.rtime_last_played || g.playtime_forever)) return null;
    return mapRecentGame(g);
}

function profileFromSummary(p, id) {
    p = p || {};
    const sid = String(p.steamid || id || "");
    return {
        name: p.personaname || null,
        avatar: p.avatarfull || p.avatarmedium || p.avatar || null,
        profileUrl: p.profileurl || (sid ? `https://steamcommunity.com/profiles/${sid}` : null),
        public: p.communityvisibilitystate === 3,
        state: STATES[p.personastate] || "offline",
        currentGame: p.gameextrainfo || null,
        currentGameId: p.gameid || null,
        lastLogoff: p.lastlogoff || null
    };
}

function nameKey(s) {
    return String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, "");
}

function shouldRefreshRecent(prev, now, ttl) {
    const checked = prev && (prev.recentChecked || (prev.games && prev.games.recentChecked));
    if (!checked) return true;
    return (now || Date.now()) - Number(checked) >= (ttl || RECENT_TTL_MS);
}

async function steamGet(key, path, params) {
    const qs = new URLSearchParams({ key, format: "json", ...params });
    for (let attempt = 1; attempt <= 3; attempt++) {
        const r = await fetch(`${API}/${path}/?${qs}`);
        if (r.status === 401) return { _private: true };
        if (r.status === 403) return { _err: 403 };
        if (r.status === 429 || r.status >= 500) { await sleep(2000 * attempt); continue; }
        if (!r.ok) return { _err: r.status };
        return r.json();
    }
    return { _err: 429 };
}

async function summaries(key, ids) {
    const out = {};
    const list = [...new Set((ids || []).map(String).filter((id) => ID64.test(id)))];
    for (let i = 0; i < list.length; i += 100) {
        const j = await steamGet(key, "ISteamUser/GetPlayerSummaries/v2", { steamids: list.slice(i, i + 100).join(",") });
        for (const p of (j && j.response && j.response.players) || []) out[p.steamid] = p;
        if (i + 100 < list.length) await sleep(200);
    }
    return out;
}

async function recentOrOwned(key, id) {
    const recent = await steamGet(key, "IPlayerService/GetRecentlyPlayedGames/v1", { steamid: id, count: 10 });
    if (recent && recent._private) {
        const owned = await steamGet(key, "IPlayerService/GetOwnedGames/v1", { steamid: id, include_appinfo: 1, include_played_free_games: 1 });
        if (owned && owned._private) return { public: false, recent: [], lastPlayed: null };
        const games = ((owned && owned.response && owned.response.games) || []).slice().sort((a, b) => (b.rtime_last_played || 0) - (a.rtime_last_played || 0));
        const mapped = games.slice(0, 10).map(mapRecentGame).filter(Boolean);
        return { public: Array.isArray(owned && owned.response && owned.response.games), recent: mapped, lastPlayed: lastPlayedFromOwned(games) };
    }
    const games = ((recent && recent.response && recent.response.games) || []).map(mapRecentGame).filter(Boolean);
    if (games.length) return { public: true, recent: games, lastPlayed: games[0] };
    const owned = await steamGet(key, "IPlayerService/GetOwnedGames/v1", { steamid: id, include_appinfo: 1, include_played_free_games: 1 });
    if (owned && owned._private) return { public: false, recent: [], lastPlayed: null };
    const ownedGames = (owned && owned.response && owned.response.games) || [];
    const last = lastPlayedFromOwned(ownedGames);
    const mapped = ownedGames.slice().sort((a, b) => (b.rtime_last_played || 0) - (a.rtime_last_played || 0)).slice(0, 10).map(mapRecentGame).filter(Boolean);
    return { public: Array.isArray(ownedGames) && !owned._err, recent: mapped, lastPlayed: last };
}

function isFullUser(rec) {
    return !!(rec && rec.library && rec.friendOnly !== true);
}

/**
 * Refresh Steam friends of the given owner SteamID64s.
 * opts: { key, dbGet, dbSet, dbUpdate, ownerIds, fullUserIds, refreshRecent, recentMax, log }
 */
async function syncFriends(opts) {
    const key = opts.key;
    const dbGet = opts.dbGet;
    const dbSet = opts.dbSet;
    const dbUpdate = opts.dbUpdate;
    const log = opts.log || console.log;
    const ownerIds = [...new Set((opts.ownerIds || []).map(String).filter((id) => ID64.test(id)))];
    const fullUserIds = opts.fullUserIds instanceof Set ? opts.fullUserIds : new Set(opts.fullUserIds || ownerIds);
    const refreshRecent = opts.refreshRecent !== false;
    const recentMax = opts.recentMax == null ? RECENT_MAX_PER_RUN : opts.recentMax;
    if (!key || !ownerIds.length) return { friends: 0, summaries: 0, recent: 0 };

    const friendIds = [];
    const seen = new Set();
    for (const owner of ownerIds) {
        const fr = await dbGet(`platforms/steam_users/${owner}/friends`).catch(() => null);
        const list = (fr && (fr.list || fr)) || [];
        const ids = Array.isArray(list) ? list : [];
        for (const id of ids) {
            const sid = String(id);
            if (!ID64.test(sid) || seen.has(sid)) continue;
            seen.add(sid);
            friendIds.push(sid);
        }
    }
    if (!friendIds.length) {
        log("[steam-friends] no public Steam friends to refresh");
        return { friends: 0, summaries: 0, recent: 0 };
    }

    const players = await summaries(key, friendIds);
    let summaryN = 0, recentN = 0, fetchedRecent = 0;
    const now = Date.now();

    for (const id of friendIds) {
        const prev = (await dbGet(`platforms/steam_users/${id}`).catch(() => null)) || {};
        const full = fullUserIds.has(id) || isFullUser(prev);
        const p = players[id];
        const profile = p ? profileFromSummary(p, id) : (prev.profile || { name: null, state: "offline" });

        let games = prev.games || {};
        const stale = refreshRecent && shouldRefreshRecent(prev, now) && fetchedRecent < recentMax;
        if (stale) {
            fetchedRecent++;
            try {
                const got = await recentOrOwned(key, id);
                games = {
                    public: !!got.public,
                    count: (got.recent || []).length,
                    recent: got.recent || [],
                    lastPlayed: got.lastPlayed || null,
                    recentChecked: now
                };
                recentN++;
            } catch (e) {
                log(`[steam-friends] recent ${id}: ${e.message}`);
            }
            await sleep(220);
        } else if (!games.lastPlayed && Array.isArray(games.recent) && games.recent.length) {
            games = Object.assign({}, games, { lastPlayed: lastPlayedFromRecent(games.recent) });
        }

        if (full) {
            if (p) {
                await dbUpdate(`platforms/steam_users/${id}/profile`, profile);
                summaryN++;
            }
            if (stale && games.recent) {
                await dbUpdate(`platforms/steam_users/${id}/games`, {
                    public: games.public != null ? games.public : (prev.games && prev.games.public),
                    count: (prev.games && prev.games.count) || games.count || 0,
                    recent: (games.recent || []).map((g) => ({
                        appid: g.appid, name: g.name, minutes2w: g.minutes2w || 0, minutesTotal: g.minutesTotal || 0,
                        lastPlayed: g.lastPlayed || 0, icon: g.icon || ""
                    })),
                    lastPlayed: games.lastPlayed || null,
                    recentChecked: games.recentChecked || now
                });
            }
            continue;
        }

        await dbSet(`platforms/steam_users/${id}`, {
            profile,
            games: {
                public: !!games.public,
                count: games.count || (games.recent || []).length,
                recent: games.recent || [],
                lastPlayed: games.lastPlayed || lastPlayedFromRecent(games.recent) || null,
                recentChecked: games.recentChecked || (prev.games && prev.games.recentChecked) || 0
            },
            friendOnly: true,
            updated_at: now
        });
        summaryN++;
        const last = (games.lastPlayed && games.lastPlayed.name) || "";
        log(`[steam-friends] ${profile.name || id}: ${profile.currentGame || last || profile.state || "offline"}`);
    }

    log(`[steam-friends] ${friendIds.length} friend(s), ${summaryN} summar${summaryN === 1 ? "y" : "ies"}, ${recentN} recently-played lookup(s)`);
    return { friends: friendIds.length, summaries: summaryN, recent: recentN };
}

module.exports = {
    STATES, RECENT_TTL_MS, RECENT_MAX_PER_RUN, ID64,
    iconUrl, headerArt, mapRecentGame, lastPlayedFromRecent, lastPlayedFromOwned,
    profileFromSummary, nameKey, shouldRefreshRecent, summaries, recentOrOwned, syncFriends, isFullUser
};
