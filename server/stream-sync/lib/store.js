/* Firebase (entertainment-71888) access via the Admin SDK.
 *   users/{key}/stream_sync        settings (who to tag, tags, etc.) - see README
 *   users/{key}/stream_sync_state  what the service last did (written here)
 *   user_secrets/{key}/...         tokens and keys (never sent to the browser)
 * Admin SDK credentials: env FIREBASE_SERVICE_ACCOUNT (same as ww-discord-auth). */
"use strict";

const DB_URL = "https://entertainment-71888-default-rtdb.firebaseio.com";
const PSN_DB_URL = "https://playstation-stats-default-rtdb.firebaseio.com";

let app = null;
function init() {
    if (app) return app;
    const { initializeApp, cert, getApps } = require("firebase-admin/app");
    const raw = String(process.env.FIREBASE_SERVICE_ACCOUNT || "").trim();
    if (!raw) throw new Error("Missing env var FIREBASE_SERVICE_ACCOUNT");
    app = getApps().find((a) => a && a.name === "[DEFAULT]") || initializeApp({ credential: cert(JSON.parse(raw)), databaseURL: DB_URL });
    return app;
}
function db() {
    const { getDatabase } = require("firebase-admin/database");
    return getDatabase(init());
}
function fs() {
    const { getFirestore } = require("firebase-admin/firestore");
    return getFirestore(init());
}   // Firestore (extension channels, passes, trackers)

async function get(path) { return (await db().ref(path).once("value")).val(); }
async function update(path, obj) { await db().ref(path).update(obj); }
async function set(path, val) { await db().ref(path).set(val); }

/** Every user with users/{key}/stream_sync/enabled === true. */
async function enabledUsers() {
    const users = (await get("users")) || {};
    return Object.entries(users)
        .filter(([, u]) => u && u.stream_sync && u.stream_sync.enabled === true)
        .map(([key, u]) => ({ key, cfg: u.stream_sync, user: u }));
}

async function secrets(key) { return (await get("user_secrets/" + key)) || {}; }

/** Site users (profiles + stream_sync). Never reads user_secrets. */
async function listUsers() { return (await get("users")) || {}; }
async function saveSecret(key, field, value) { await update("user_secrets/" + key, { [field]: value }); }
async function saveState(key, obj) { await update("users/" + key + "/stream_sync_state", obj); }
async function state(key) { return (await get("users/" + key + "/stream_sync_state")) || {}; }

/** Firebase sign-in from the setup page -> site user key (same key style as the site). */
async function userFromIdToken(idToken) {
    const { getAuth } = require("firebase-admin/auth");
    const t = await getAuth(init()).verifyIdToken(String(idToken || ""));
    const key = t.email ? String(t.email).toLowerCase().replace(/\./g, "_").replace("@", "_at_") : t.uid;
    return { key, email: t.email || null, uid: t.uid };
}

async function saveSettings(key, obj) { await update("users/" + key + "/stream_sync", obj); }

/** Kick chat webhooks name the broadcaster by Kick user id. */
async function userByKickId(kickUserId) {
    const want = String(kickUserId || "");
    if (!want) return null;
    const users = (await get("users")) || {};
    for (const [key, u] of Object.entries(users)) {
        if (u && u.stream_sync && String(u.stream_sync.kick_user_id || "") === want) return key;
    }
    return null;
}

/** Find the site user whose stream_sync.<field> matches a platform login. */
async function userByLogin(field, login) {
    const want = String(login || "").toLowerCase();
    const users = (await get("users")) || {};
    for (const [key, u] of Object.entries(users)) {
        const v = u && u.stream_sync && u.stream_sync[field];
        if (v && String(v).replace(/^@/, "").toLowerCase() === want) return key;
    }
    return null;
}

/** Public read of the PlayStation database (accountId for a gamertag). */
async function psnAccountId(onlineId) {
    for (const tag of [onlineId, String(onlineId).toLowerCase()]) {
        try {
            const r = await fetch(`${PSN_DB_URL}/psn/gamertags/${encodeURIComponent(tag)}/accountId.json`);
            const v = await r.json();
            if (v) return String(v);
        } catch (e) { /* try next */ }
    }
    return null;
}

/** The few player-card fields the GitHub PSN sync writes (public read). */
const CARD_FIELDS = ["online", "currentGame", "currentGameId", "commId", "gameStatus", "lastUpdated", "currentGameArt"];
async function psnCard(onlineId, opts) {
    // opts.strict: throw when the PlayStation database can't be reached (instead of answering "nothing")
    let failed = 0;
    const tags = [onlineId, String(onlineId).toLowerCase()];
    for (const tag of tags) {
        try {
            const base = `${PSN_DB_URL}/psn/gamertags/${encodeURIComponent(tag)}`;
            const vals = await Promise.all(CARD_FIELDS.map((f) => fetch(`${base}/${f}.json`).then((r) => { if (!r.ok) throw new Error("PSN db " + r.status); return r.json(); })));
            if (vals.every((v) => v === null)) continue;
            const card = {};
            CARD_FIELDS.forEach((f, i) => { card[f] = vals[i]; });
            return card;
        } catch (e) { failed++; }
    }
    if (opts && opts.strict && failed === tags.length) throw new Error("PlayStation database unreachable");
    return null;
}

module.exports = { psnCard, fs, db, get, update, set, enabledUsers, secrets, saveSecret, saveState, state, saveSettings, userFromIdToken, userByKickId, userByLogin, psnAccountId, listUsers };
