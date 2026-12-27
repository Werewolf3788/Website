// node scripts/platform-isolation.test.js
// Platform saves must never bleed: switching to Steam cannot keep PlayStation ticks,
// empty platform docs stay at 0, and PSN/Steam sync only apply on their own platform.
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const src = fs.readFileSync(path.join(__dirname, '..', 'games', 'Universal.js'), 'utf8');

function normalizePlatformKey(p) {
    const v = String(p || '').toLowerCase().trim();
    if (!v) return '';
    if (v.startsWith('play') || v === 'psn' || v === 'ps5' || v === 'ps4') return 'ps';
    return ['ps', 'xbox', 'steam', 'pc'].includes(v) ? v : '';
}

// --- source contracts ---
assert.ok(src.includes('function normalizePlatformKey(p)'), 'normalizePlatformKey must exist');
assert.ok(src.includes("return ['ps', 'xbox', 'steam', 'pc'].includes(v) ? v : '';"), 'unknown platforms must not fall back to ps');
assert.ok(!/validPlatforms\.includes\(normalized\) \? normalized : 'ps'/.test(src), 'switchPlatform must not fall back to ps');
assert.ok(src.includes('resetProgressState: function()'), 'resetProgressState must exist');
assert.ok(src.includes('function cancelPendingProgressWork(st)'), 'pending saves/listeners must be cancellable');
assert.ok(/switchPlatform: async function[\s\S]*cancelPendingProgressWork\(this\)[\s\S]*this\.platform = normalized/.test(src),
    'switchPlatform must cancel pending work before changing this.platform');
assert.ok(/loadProgress = async function[\s\S]*this\.resetProgressState\(\);[\s\S]*hydrateFromRawJson/.test(src),
    'loadProgress must reset in-memory progress before reading the platform doc');
assert.ok(src.includes('No save yet for'), 'empty platform docs must render a clean catalog');
assert.ok(!/if \(!doc\.exists\)[\s\S]{0,200}saveProgress/.test(src), 'opening an empty platform must not auto-write a save');
assert.ok(src.includes("appState.platform !== 'ps'"), 'PSN sync must stay gated to PlayStation');
assert.ok(src.includes("st.platform !== 'steam'"), 'Steam achievement sync must stay gated to Steam');
assert.ok(src.includes('if (wantKey !== appState.saveKey()) return;') || src.includes("wantKey !== appState.saveKey()"),
    'async PSN sync must abort if the platform changed during the fetch');
assert.ok(src.includes("readFriendSave([code], viewPlat, gameName)"),
    'squad badges must read only the platform currently on screen');
assert.ok(src.includes('async function readFriendSave(keys, platform, gameName)'),
    'friend saves must be read for one platform at a time');
assert.ok(!/readFriendSave\([^)]*\[(?:'ps'|\"ps\")/.test(src),
    'squad reads must not pass every platform at once');
assert.ok(src.includes("const steamView = viewPlat === 'steam' || viewPlat === 'pc'"),
    'friend Steam achievements must follow the platform on screen, not the friend save platform');
assert.ok(src.includes("viewPlat === 'ps' || (!viewPlat && friendPlat === 'ps')"),
    'friend PSN trophies must follow the PlayStation view');
assert.ok(src.includes('!f.hidden && f.hasSave'),
    'card badges must only show friends with a save on the platform on screen');
assert.ok(src.includes('profile.avatar_url, profile.photoURL, profile.photo_url, profile.avatar, fObj.avatar_url'),
    'squad avatars must prefer the live profile picture over the stale friends-list copy');
assert.ok(src.includes(".doc(platKey)") || src.includes(".doc(plat)"), 'Firestore paths must use the normalized platform key');

assert.strictEqual(normalizePlatformKey('Steam'), 'steam');
assert.strictEqual(normalizePlatformKey('PlayStation'), 'ps');
assert.strictEqual(normalizePlatformKey('ps5'), 'ps');
assert.strictEqual(normalizePlatformKey('xbox'), 'xbox');
assert.strictEqual(normalizePlatformKey('pc'), 'pc');
assert.strictEqual(normalizePlatformKey(''), '');
assert.strictEqual(normalizePlatformKey('nintendo'), '');

// --- in-memory model of the old vs new load path ---
function catalog() {
    return {
        drone: { items: { d1: { collected: false, level: 0 }, d2: { collected: false, level: 0 } } }
    };
}
function hydrateAdditive(state, data) {
    // Mirrors Universal.js hydrateFromRawJson: existing items keep their ticks.
    for (const g of Object.keys(data)) {
        if (!state.collectibles[g]) state.collectibles[g] = { items: {} };
        for (const id of Object.keys(data[g].items)) {
            if (!state.collectibles[g].items[id]) state.collectibles[g].items[id] = { collected: false, level: 0 };
        }
    }
}
function applySave(state, save) {
    if (!save || !save.collectibles) return;
    for (const g of Object.keys(save.collectibles)) {
        const items = (save.collectibles[g] && save.collectibles[g].items) || {};
        for (const id of Object.keys(items)) {
            if (state.collectibles[g] && state.collectibles[g].items[id]) {
                state.collectibles[g].items[id].collected = !!items[id].collected;
                state.collectibles[g].items[id].level = Number(items[id].level) || 0;
            }
        }
    }
}
function collectedCount(state) {
    let n = 0;
    Object.values(state.collectibles).forEach(g => Object.values(g.items).forEach(it => { if (it.collected) n++; }));
    return n;
}

const game = catalog();
const psSave = { collectibles: { drone: { items: { d1: { collected: true, level: 3 }, d2: { collected: true, level: 0 } } } } };

// Old path: hydrate without clearing, Steam doc missing → PlayStation ticks remain.
const leaked = { collectibles: {} };
hydrateAdditive(leaked, game);
applySave(leaked, psSave);
hydrateAdditive(leaked, game);          // loadProgress re-hydrated the same game
// Steam doc.exists === false: applyStateToUI only
assert.strictEqual(collectedCount(leaked), 2, 'old load path leaks PlayStation ticks onto an empty Steam view');

// New path: reset, hydrate clean catalog, empty Steam doc stays at 0.
const isolated = { collectibles: {} };
hydrateAdditive(isolated, game);
applySave(isolated, psSave);
isolated.collectibles = {};             // resetProgressState
hydrateAdditive(isolated, game);
assert.strictEqual(collectedCount(isolated), 0, 'empty Steam doc must show 0 after a platform switch');
assert.strictEqual(isolated.collectibles.drone.items.d1.level, 0, 'skill ranks must reset with the platform');

// New path with a real Steam save only applies that save.
const steamSave = { collectibles: { drone: { items: { d1: { collected: false, level: 0 }, d2: { collected: true, level: 1 } } } } };
isolated.collectibles = {};
hydrateAdditive(isolated, game);
applySave(isolated, steamSave);
assert.strictEqual(isolated.collectibles.drone.items.d1.collected, false);
assert.strictEqual(isolated.collectibles.drone.items.d2.collected, true);
assert.strictEqual(isolated.collectibles.drone.items.d2.level, 1);

// Switching back to PlayStation restores only the PlayStation save.
isolated.collectibles = {};
hydrateAdditive(isolated, game);
applySave(isolated, psSave);
assert.strictEqual(collectedCount(isolated), 2);
assert.strictEqual(isolated.collectibles.drone.items.d1.level, 3);

// Squad view: a Steam-only friend must not appear on PlayStation cards, and vice versa.
function squadOnPlatform(friends, viewPlat) {
    return friends.filter(f => f.saves && f.saves[viewPlat]).map(f => f.name);
}
const squad = [
    { name: 'DT', saves: { steam: { weapons: true } } },
    { name: 'Ray', saves: { ps: { weapons: true } } }
];
assert.deepStrictEqual(squadOnPlatform(squad, 'ps'), ['Ray'], 'PlayStation cards must not list a Steam-only friend');
assert.deepStrictEqual(squadOnPlatform(squad, 'steam'), ['DT'], 'Steam cards must not list a PlayStation-only friend');

function pickFriendAvatar() {
    for (const v of arguments) {
        const s = String(v || '').trim().replace(/^http:\/\//i, 'https://');
        if (/^(https:\/\/|data:image\/|\/)/i.test(s)) return s;
    }
    return '';
}
assert.strictEqual(
    pickFriendAvatar('https://cdn.example/live.png', '', 'https://cdn.example/stale.png'),
    'https://cdn.example/live.png',
    'live profile avatar must win over the friends-list snapshot'
);
assert.strictEqual(pickFriendAvatar('', 'https://cdn.example/stale.png'), 'https://cdn.example/stale.png');

console.log('platform-isolation ok');
