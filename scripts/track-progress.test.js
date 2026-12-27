// node scripts/track-progress.test.js
// Profile tracking counts: earned items over the real total, never a false 100%.
'use strict';
const assert = require('assert');
const WWTrack = require('../assets/track-progress.js');

function trophies(n, earned) {
  const o = {};
  for (let i = 0; i < n; i++) o['t' + i] = { earned: i < earned, name: 'Trophy ' + i };
  return o;
}
function collectibles(n, collected) {
  const items = {};
  for (let i = 0; i < n; i++) items['c' + i] = { collected: i < collected };
  return { skill_points: { total: n, items } };
}

// Old profile bug: 58 trophy keys as the total, collectibles added only to done,
// then Math.min clamped the row to 58/58 Completed even without a platinum.
const wildlands = {
  trophies: trophies(58, 20),
  trophies_total: 58,
  trophies_earned: 20,
  collectibles: collectibles(1003, 50)
};
const wl = WWTrack.progress(wildlands);
assert.strictEqual(wl.total, 58 + 1003, 'Wildlands denominator is trophies plus collectibles');
assert.strictEqual(wl.done, 20 + 50, 'Wildlands numerator counts earned trophies and collected items');
assert.ok(wl.progress < 100, 'incomplete Wildlands is not 100%');
assert.strictEqual(wl.complete, false);
assert.notStrictEqual(wl.status, 'Completed');
assert.strictEqual(wl.note, '70/1061 tracked');

// All 58 trophies earned, collectibles unfinished: still not Completed.
const platNoCollect = WWTrack.progress({
  trophies: trophies(58, 58),
  trophies_total: 58,
  collectibles: collectibles(1003, 10)
});
assert.strictEqual(platNoCollect.complete, false);
assert.ok(platNoCollect.progress < 100);
assert.strictEqual(platNoCollect.done, 68);
assert.strictEqual(platNoCollect.total, 1061);

// Unearned trophies stored as earned:false must not count.
const locked = WWTrack.progress({ trophies: { a: { earned: false }, b: { earned: true } }, trophies_total: 2 });
assert.strictEqual(locked.done, 1);
assert.strictEqual(locked.total, 2);
assert.strictEqual(locked.complete, false);

// Sparse trophy map: trophies_total is the real catalog size.
const sparse = WWTrack.progress({
  trophies: { onlyEarned: { earned: true } },
  trophies_total: 58,
  trophies_earned: 1
});
assert.strictEqual(sparse.total, 58);
assert.strictEqual(sparse.done, 1);
assert.strictEqual(sparse.complete, false);

// Collectible group.total larger than saved item keys.
const sparseCol = WWTrack.progress({
  collectibles: { intel: { total: 216, items: { a: { collected: true }, b: { collected: false } } } }
});
assert.strictEqual(sparseCol.total, 216);
assert.strictEqual(sparseCol.done, 1);

// True 100% only when every tracked item is done.
const full = WWTrack.progress({
  trophies: trophies(2, 2),
  trophies_total: 2,
  collectibles: collectibles(3, 3)
});
assert.strictEqual(full.done, 5);
assert.strictEqual(full.total, 5);
assert.strictEqual(full.progress, 100);
assert.strictEqual(full.complete, true);
assert.strictEqual(full.status, 'Completed');

// PSN sync fallback when the tracker save has no checklist yet.
const syncOnly = WWTrack.progress({ sync: { earned: 12, total: 40 } });
assert.strictEqual(syncOnly.done, 12);
assert.strictEqual(syncOnly.total, 40);
assert.strictEqual(syncOnly.complete, false);

// Leftover Wildlands Gunsmith Scopes must not inflate totals after the merge into Accessory Cases.
const mergedScopes = WWTrack.progress({
  collectibles: {
    accessory_cases: { items: { ac_ocoro_02: { collected: true } } },
    gunsmith_scopes: { total: 16, items: { part_scope_compm4: { collected: true } } }
  }
});
assert.strictEqual(mergedScopes.collectibles.done, 1, 'legacy Gunsmith tick is not double-counted');
assert.strictEqual(mergedScopes.collectibles.total, 1, 'removed Gunsmith group is not in the denominator');

console.log('track-progress.test.js ok');
