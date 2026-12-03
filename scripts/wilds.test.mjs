// node scripts/wilds.test.mjs
import assert from 'node:assert/strict';
import { hitZone, wound, rate, blankSave, applyHarvest, mergeSaves } from '../games/wilds-core.js';
assert.equal(hitZone('deer', [0.28, 0.98, 5], [0, 0, -1]).zone, 'vitals');
assert.equal(hitZone('deer', [-0.4, 1.1, 5], [0, 0, -1]).zone, 'body');
assert.equal(hitZone('deer', [0, 3, 5], [0, 0, -1]), null);
assert.equal(hitZone('turkey', [0.31, 0.78, 3], [0, 0, -1]).zone, 'head');
assert.equal(wound('deer', 'shotgun', 'vitals', 3).bleed, Infinity);
assert.equal(wound('deer', 'rifle', 'vitals').bleed, 6);
assert.equal(rate('deer', 140, true, 1, 'vitals').medal, 'Diamond');
const s = blankSave();
const h = { species: 'deer', rightWeapon: true, shots: 1, zone: 'vitals', distance: 160, medal: 'Gold', score: 70, unaware: true, ran: 50, wounded: true };
assert.deepEqual(applyHarvest(s, h, 1).sort(), ['bigbuck', 'clean', 'first', 'long', 'tracker']);
const m = mergeSaves({ ...s, updatedAt: 5 }, { ...blankSave(), updatedAt: 9, harvests: { deer: 0, turkey: 3 } });
assert.equal(m.trophies.first, 1); assert.equal(m.harvests.deer, 1); assert.equal(m.harvests.turkey, 3);
assert.deepEqual(mergeSaves(null, null), blankSave());
console.log('wilds ok');
