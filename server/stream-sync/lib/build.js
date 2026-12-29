/* Pure helpers (no network): names, category matching, titles, tags, squad.
 * Kept separate so they can be unit-tested (see test/build.test.js). */
"use strict";

const TWITCH_TITLE_MAX = 140;
const YOUTUBE_TITLE_MAX = 100;
const YOUTUBE_TAGS_MAX = 500;
const YOUTUBE_DESC_MAX = 5000;
const KICK_TITLE_MAX = 140;
const PLAYING_WITH_RE = /^Playing with:\s*.*$/im;

/** "Tom Clancy's Ghost Recon (R) Wildlands" -> "Tom Clancy's Ghost Recon Wildlands" */
function cleanName(s) {
    return String(s || "")
        .replace(/[\u00AE\u2122\u00A9\u2120]/g, "")
        .replace(/[\u2019\u2018`]/g, "'")
        .replace(/\s+/g, " ")
        .trim();
}

/** Loose form for comparing names: lowercase letters/digits only, single spaces. */
function normName(s) {
    return cleanName(s).toLowerCase()
        .replace(/&/g, " and ")
        .replace(/'/g, "")
        .replace(/[^a-z0-9]+/g, " ")
        .trim();
}

const STOP = new Set(["the", "a", "an", "of", "and", "edition", "remastered", "ps4", "ps5", "game"]);
function words(s) { return normName(s).split(" ").filter((w) => w && !STOP.has(w)); }

/** 0..1 similarity between a PSN title and a platform category name. */
function similarity(a, b) {
    const na = normName(a), nb = normName(b);
    if (!na || !nb) return 0;
    if (na === nb) return 1;
    if (na.replace(/ /g, "") === nb.replace(/ /g, "")) return 0.99;
    const A = new Set(words(a)), B = new Set(words(b));
    if (!A.size || !B.size) return 0;
    let both = 0;
    A.forEach((w) => { if (B.has(w)) both++; });
    const jac = both / (A.size + B.size - both);
    const cover = both / Math.max(A.size, B.size);
    return Math.max(jac, cover * 0.95);
}

/**
 * Pick the category for a PSN game.
 * overrides: { "<psn title>": "<category name>" } (case-insensitive key match)
 * candidates: [{ id, name }] from the platform's category search.
 * Returns { id, name, score } or null when nothing is a confident match.
 */
function pickCategory(psnTitle, candidates, overrides) {
    const list = Array.isArray(candidates) ? candidates.filter((c) => c && c.id && c.name) : [];
    const want = overrideFor(psnTitle, overrides);
    if (want) {
        const hit = list.find((c) => normName(c.name) === normName(want) || String(c.id) === String(want));
        if (hit) return { id: String(hit.id), name: hit.name, score: 1 };
    }
    let best = null;
    for (const c of list) {
        const score = similarity(psnTitle, c.name);
        if (!best || score > best.score || (score === best.score && c.name.length < best.name.length)) {
            best = { id: String(c.id), name: c.name, score };
        }
    }
    return best && best.score >= 0.6 ? best : null;
}

function overrideFor(psnTitle, overrides) {
    if (!overrides || typeof overrides !== "object") return null;
    const n = normName(psnTitle);
    for (const [k, v] of Object.entries(overrides)) {
        if (normName(k) === n && v) return String(v);
    }
    return null;
}

/** Text to search a category API with. Uses the override name when there is one. */
function searchTermFor(psnTitle, overrides) {
    return overrideFor(psnTitle, overrides) || cleanName(psnTitle);
}

/** Read a PSN basicPresence object (shape varies a little) into a flat record. */
function readPresence(raw) {
    const bp = raw && (raw.basicPresence || (raw.basicPresences && raw.basicPresences[0]) || raw);
    if (!bp || typeof bp !== "object") return { online: false, title: null, titleId: null, status: null };
    const p = bp.primaryPlatformInfo || {};
    const online = String(p.onlineStatus || bp.onlineStatus || "offline").toLowerCase() !== "offline";
    const gi = (bp.gameTitleInfoList && bp.gameTitleInfoList[0]) || (p.gameTitleInfoList && p.gameTitleInfoList[0]) || {};
    const status = typeof gi.gameStatus === "string" ? gi.gameStatus.trim() : "";
    return {
        online,
        title: online && gi.titleName ? cleanName(gi.titleName) : null,
        titleId: online ? (gi.npTitleId || gi.titleId || null) : null,
        status: online && status ? status : null,
        platform: p.platform || null
    };
}

/** Same game? Prefer the PSN title id, fall back to the cleaned name. */
function sameGame(a, b) {
    if (!a || !b || !a.title || !b.title) return false;
    if (a.titleId && b.titleId && a.titleId === b.titleId) return true;
    return normName(a.title) === normName(b.title);
}

/**
 * squad: { "<psn online id>": "<twitch login>" }
 * friends: { "<psn online id>": presenceRecord }
 * Returns twitch logins of squad members in the same game as `me`, in squad order.
 */
function squadInGame(me, squad, friends) {
    if (!me || !me.title || !squad) return [];
    const out = [];
    for (const [psn, twitch] of Object.entries(squad)) {
        const f = friends && friends[psn];
        const login = String(twitch || "").replace(/^@/, "").trim();
        if (login && f && f.online && sameGame(me, f)) out.push(login);
    }
    return out;
}

function clip(s, max) {
    s = String(s || "");
    if (s.length <= max) return s;
    return s.slice(0, Math.max(0, max - 1)).trimEnd() + "\u2026";
}

/** YouTube @handle from a customUrl, pasted handle, or channel URL. Empty when it isn't a handle. */
function youtubeHandle(raw) {
    let s = String(raw || "").trim();
    if (!s) return "";
    const fromUrl = s.match(/(?:youtube\.com\/(?:@|c\/|user\/)?)@?([A-Za-z0-9._-]{3,30})/i);
    if (fromUrl) return "@" + fromUrl[1];
    s = s.replace(/^@/, "");
    return /^[A-Za-z0-9._-]{3,30}$/.test(s) ? "@" + s : "";
}

/** YouTube live title: game name + Twitch title, without repeating the game when the title already has it. */
function youtubeLiveTitle({ game, twitchTitle, max = YOUTUBE_TITLE_MAX, base = "" }) {
    const gm = cleanName(game).replace(/[<>]/g, "");
    const tt = cleanName(twitchTitle).replace(/[<>]/g, "");
    let main = "";
    if (gm && tt) {
        const already = tt.toLowerCase().includes(gm.toLowerCase()) || (normName(gm) && normName(tt).includes(normName(gm)));
        main = already ? tt : `${gm} - ${tt}`;
    } else main = tt || gm;
    const prefix = cleanName(base).replace(/[<>]/g, "");
    if (prefix) main = main ? `${prefix} | ${main}` : prefix;
    return clip(main, max);
}

/** Cost of one YouTube tag toward the 500-character list limit (spaces add quotes; tags after the first add a separator). */
function youtubeTagCost(tag, first) {
    const t = String(tag || "");
    const quoted = /\s/.test(t) ? t.length + 2 : t.length;
    return quoted + (first ? 0 : 1);
}

/** YouTube tags: keep spaces, drop duplicates / 1-char / >100-char tags, stay within 500 characters. */
function youtubeTags(list) {
    const seen = new Set(), out = [];
    let used = 0;
    for (const raw of list || []) {
        const v = cleanName(raw).replace(/[<>]/g, "").slice(0, 100);
        if (!v) continue;
        if (v.length === 1 && v.charCodeAt(0) <= 0xff) continue;
        const key = v.toLowerCase();
        if (seen.has(key)) continue;
        const cost = youtubeTagCost(v, out.length === 0);
        if (used + cost > YOUTUBE_TAGS_MAX) break;
        seen.add(key);
        out.push(v);
        used += cost;
    }
    return out;
}

/** Game name, configured tags, then who is playing (names + YouTube @handles). */
function youtubeLiveTags({ game, baseTags, gameTags, players } = {}) {
    const list = [];
    if (game) list.push(cleanName(game));
    for (const t of baseTags || []) list.push(t);
    for (const t of gameTags || []) list.push(t);
    for (const p of players || []) {
        if (!p) continue;
        if (typeof p === "string") { list.push(p); continue; }
        if (p.name) list.push(p.name);
        if (p.login && p.login !== p.name) list.push(p.login);
        const h = youtubeHandle(p.handle);
        if (h) { list.push(h); list.push(h.slice(1)); }
    }
    return youtubeTags(list);
}

/** Unique @handles from a player list, in order. */
function playingWithHandles(players) {
    const seen = new Set(), out = [];
    for (const p of players || []) {
        const h = youtubeHandle(typeof p === "string" ? p : (p && p.handle));
        if (!h || seen.has(h.toLowerCase())) continue;
        seen.add(h.toLowerCase());
        out.push(h);
    }
    return out;
}

/** Keep the streamer's description and add/replace/remove only the "Playing with:" line. */
function withPlayingWith(description, handles) {
    const cleaned = String(description || "").replace(/[<>]/g, "");
    const kept = cleaned.split(/\r?\n/).filter((line) => !PLAYING_WITH_RE.test(line.trim()));
    while (kept.length && !kept[kept.length - 1].trim()) kept.pop();
    const tags = playingWithHandles(handles);
    if (tags.length) {
        if (kept.length) kept.push("");
        kept.push("Playing with: " + tags.join(", "));
    }
    return kept.join("\n").slice(0, YOUTUBE_DESC_MAX);
}

/** Pull a YouTube handle saved on a site user (profile or stream_sync). */
function handleFromUser(user) {
    if (!user || typeof user !== "object") return "";
    const chat = user.stream_sync && user.stream_sync.chat;
    return youtubeHandle(user.youtube_handle || (chat && chat.youtube_handle) || user.youtube || "");
}

/**
 * Who is in this stream: the streamer plus squad members in the same game.
 * users: Firebase users map. squad: { "<psn>": "<twitch login>" }.
 * playingWith: twitch logins currently in the same game.
 */
function livePlayers({ cfg, user, playingWith, users } = {}) {
    const squad = (cfg && cfg.squad) || {};
    const twitchToPsn = {};
    for (const [psn, login] of Object.entries(squad)) {
        const tw = String(login || "").replace(/^@/, "").trim().toLowerCase();
        if (tw) twitchToPsn[tw] = psn;
    }
    const byTwitch = {}, byPsn = {};
    for (const u of Object.values(users || {})) {
        if (!u || typeof u !== "object") continue;
        const tw = String((u.stream_sync && u.stream_sync.twitch_login) || u.twitch_username || "").replace(/^@/, "").trim().toLowerCase();
        const psn = String((u.stream_sync && u.stream_sync.psn_online_id) || u.psn_username || u.psn_online_id || "").trim().toLowerCase();
        if (tw) byTwitch[tw] = u;
        if (psn) byPsn[psn] = u;
    }
    const displayName = (u, fallback) => String((u && (u.username || u.displayName || u.display_name)) || fallback || "").trim();
    const meLogin = String((cfg && cfg.twitch_login) || "").replace(/^@/, "").trim();
    const me = {
        login: meLogin,
        name: displayName(user, meLogin),
        handle: handleFromUser(user) || youtubeHandle(cfg && cfg.chat && cfg.chat.youtube_handle)
    };
    const out = [me];
    for (const login of playingWith || []) {
        const tw = String(login || "").replace(/^@/, "").trim();
        if (!tw) continue;
        const psn = twitchToPsn[tw.toLowerCase()];
        const found = byTwitch[tw.toLowerCase()] || (psn && byPsn[String(psn).toLowerCase()]) || null;
        const squadVal = psn ? squad[psn] : "";
        out.push({
            login: tw,
            name: displayName(found, tw),
            handle: handleFromUser(found) || youtubeHandle(squadVal)
        });
    }
    return out;
}

/** Title from the PlayStation game + status, never longer than max.
 *  format: "status" (default: game status, or the game if there's none) | "game_status" ("Game - status") | "game" */
function buildTitle({ status, game, mentions = [], max = TWITCH_TITLE_MAX, base = "", format = "status" }) {
    const st = cleanName(status), gm = cleanName(game);
    let main = format === "game" ? gm
        : format === "game_status" ? (gm && st && !st.toLowerCase().includes(gm.toLowerCase()) ? `${gm} - ${st}` : st || gm)
        : st || gm;
    if (base) main = main ? `${base} | ${main}` : base;
    if (!main) return "";
    let tail = mentions.length ? " w/ " + mentions.map((m) => "@" + m).join(" ") : "";
    if (tail.length > max / 2 && mentions.length > 1) tail = ` w/ @${mentions[0]} +${mentions.length - 1}`;
    return clip(main, max - tail.length) + tail;
}

/** YouTube live chat accepts 200 characters, so keep the announcement under that. */
const ANNOUNCE_MAX = 190;

/** The line posted in YouTube and Kick chat when the stream title changes. */
function announceText(title, max = ANNOUNCE_MAX) {
    const t = cleanName(title);
    return t ? clip("\u{1F534} " + t, max) : "";
}

/** Fingerprint used to recognise a line this service posted when a platform hands it back. */
function echoKey(text) {
    return normName(text).slice(0, 200);
}

/** Twitch tag rules: 1-25 chars, letters/numbers only, max 10, no duplicates. */
function cleanTags(list) {
    const seen = new Set(), out = [];
    for (const t of list || []) {
        const v = String(t || "").replace(/[^\p{L}\p{N}]/gu, "").slice(0, 25);
        if (!v || seen.has(v.toLowerCase())) continue;
        seen.add(v.toLowerCase());
        out.push(v);
        if (out.length === 10) break;
    }
    return out;
}

function sameTags(a, b) {
    const x = (a || []).map((t) => t.toLowerCase()).sort().join("|");
    const y = (b || []).map((t) => t.toLowerCase()).sort().join("|");
    return x === y;
}

/** Firebase key for an email, same rule as the database rules. */
function emailKey(email) {
    return String(email || "").toLowerCase().replace(/\./g, "_").replace(/@/g, "_at_");
}

module.exports = {
    TWITCH_TITLE_MAX, YOUTUBE_TITLE_MAX, YOUTUBE_TAGS_MAX, YOUTUBE_DESC_MAX, KICK_TITLE_MAX, ANNOUNCE_MAX,
    cleanName, normName, similarity, pickCategory, searchTermFor, overrideFor,
    readPresence, sameGame, squadInGame, buildTitle, announceText, echoKey, cleanTags, sameTags, clip, emailKey,
    youtubeHandle, youtubeLiveTitle, youtubeTags, youtubeLiveTags, youtubeTagCost, playingWithHandles, withPlayingWith,
    handleFromUser, livePlayers
};
