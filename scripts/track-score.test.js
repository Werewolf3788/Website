// node scripts/track-score.test.js
// Profile "N/N tracked" must use earned items over the game's real total, never saved-key counts.
"use strict";
const assert = require("assert");
const { score } = require("../assets/track-score.js");

function trophies(n, earned) {
    const o = {};
    for (let i = 0; i < n; i++) o["t" + i] = { earned: i < earned, name: "T" + i };
    return o;
}
function collectibles(n, collected) {
    const items = {};
    for (let i = 0; i < n; i++) items["c" + i] = { collected: i < collected, level: 0, bonusEarned: false };
    return { skill_points: { items } };
}

// The Wildlands profile bug: 58 trophy keys in the save, collectibles counted as done
// but not in the total, Math.min hid the overflow and painted 58/58 Completed 100%.
const wildlandsSave = {
    trophies: trophies(58, 40),
    trophies_total: 58,
    collectibles: collectibles(1003, 200)
};
const wildlandsCat = { trophies: new Array(58).fill({}), collectibles_total: 1003 };
const badNumerator = 40 + 200;
assert.ok(badNumerator > 58, "fixture must overflow the old trophy-only total");

const wl = score(wildlandsSave, wildlandsCat);
assert.strictEqual(wl.total, 1061);
assert.strictEqual(wl.done, 240);
assert.strictEqual(wl.complete, false);
assert.notStrictEqual(wl.progress, 100);
assert.strictEqual(wl.note, "240/1061 tracked");
assert.strictEqual(wl.status, "In progress");

// Same save with no catalog still uses collectible keys as the denominator.
const wlNoCat = score(wildlandsSave, null);
assert.strictEqual(wlNoCat.total, 1061);
assert.strictEqual(wlNoCat.done, 240);
assert.strictEqual(wlNoCat.complete, false);

// Unearned trophy objects must not count as done just because the key exists.
const none = score({ trophies: trophies(58, 0), collectibles: collectibles(10, 0) }, { trophies: new Array(58), collectibles_total: 10 });
assert.strictEqual(none.done, 0);
assert.strictEqual(none.total, 68);
assert.strictEqual(none.complete, false);
assert.strictEqual(none.status, "Started");

// All trophies earned is still not complete while collectibles remain.
const platOnly = score({ trophies: trophies(58, 58), collectibles: collectibles(1003, 1003 - 1) }, wildlandsCat);
assert.strictEqual(platOnly.done, 58 + 1002);
assert.strictEqual(platOnly.complete, false);
assert.ok(platOnly.progress < 100);

// True 100% only when every tracked item is done.
const full = score({ trophies: trophies(58, 58), collectibles: collectibles(1003, 1003) }, wildlandsCat);
assert.strictEqual(full.complete, true);
assert.strictEqual(full.progress, 100);
assert.strictEqual(full.status, "Completed");

// Catalog total wins when the save only stored collected items.
const sparse = score({ trophies: trophies(4, 2), collectibles: { intel: { items: { a: { collected: true }, b: { collected: true } } } } }, { trophies: new Array(77), collectibles_total: 554 });
assert.strictEqual(sparse.done, 4);
assert.strictEqual(sparse.total, 77 + 554);
assert.strictEqual(sparse.complete, false);

// Removed Gunsmith ids must not double-count the matching Accessory Case.
const scopeCat = {
    trophies: [],
    collectibles_total: 1,
    collectibles: { accessory_cases: { items: [{ id: "ac_monte_puncu_02", legacy_ids: ["part_scope_digital_scope"] }] } }
};
const bothTicked = score({
    collectibles: {
        accessory_cases: { items: { ac_monte_puncu_02: { collected: true } } },
        gunsmith_scopes: { items: { part_scope_digital_scope: { collected: true } } }
    }
}, scopeCat);
assert.strictEqual(bothTicked.collectibles.done, 1);
assert.strictEqual(bothTicked.done, 1);
const legacyOnly = score({
    collectibles: { gunsmith_scopes: { items: { part_scope_digital_scope: { collected: true } } } }
}, scopeCat);
assert.strictEqual(legacyOnly.collectibles.done, 1);
assert.strictEqual(legacyOnly.done, 1);

console.log("track-score ok");
