// node scripts/wildlands-legacy-ids.test.js
// Gunsmith Scopes merged into Accessory Cases: old part_scope_* ticks still count,
// unchecking clears the leftover id, and totals do not double-count.
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');

const wild = JSON.parse(read('public/games/wildlands.json'));
assert.ok(!wild.collectibles.gunsmith_scopes, 'Gunsmith Scopes category removed');
const scopes = wild.collectibles.accessory_cases.items.filter((it) => it.category === 'Scope');
assert.strictEqual(scopes.length, 16);
const legacy = scopes.map((it) => it.legacy_ids && it.legacy_ids[0]);
assert.deepStrictEqual(legacy.slice().sort(), [
    'part_scope_compm4', 'part_scope_digital_scope', 'part_scope_exps3', 'part_scope_exps_g33',
    'part_scope_g28', 'part_scope_micro_t_1', 'part_scope_micro_t_1_g33', 'part_scope_panoramic_sight',
    'part_scope_pk_as', 'part_scope_pks_07', 'part_scope_posp', 'part_scope_rus_red_dot_g33',
    'part_scope_russian_red_dot', 'part_scope_t5xi_tactical', 'part_scope_ta31h', 'part_scope_tars101'
].sort());
const pks = scopes.find((it) => it.id === 'ac_san_mateo_04');
assert.ok(pks && pks.legacy_ids[0] === 'part_scope_pks_07');
assert.ok(Array.isArray(pks.location_images) && pks.location_images.length >= 4, 'PKS-07 keeps Accessory Case spot photos');
assert.strictEqual(pks.lat, -14.8521);
assert.strictEqual(pks.long, -64.1083);

const uni = read('games/Universal.js');
const start = uni.indexOf('function collectibleLegacyIds');
const end = uni.indexOf('// Section 4: Authoritative Storage Gate');
assert.ok(start > 0 && end > start, 'legacy helpers present');
const helpers = {};
require('vm').runInNewContext(uni.slice(start, end) + '\nthis.collectibleLegacyIds = collectibleLegacyIds;\nthis.applyLegacyCollectibleProgress = applyLegacyCollectibleProgress;\nthis.collectiblesForSave = collectiblesForSave;', helpers);
const { applyLegacyCollectibleProgress, collectiblesForSave } = helpers;

const st = {
    collectibles: {
        accessory_cases: {
            items: {
                ac_ocoro_02: { collected: false, legacy_ids: ['part_scope_compm4'] },
                ac_barvechos_01: { collected: false, legacy_ids: [] }
            }
        }
    }
};
const migrated = applyLegacyCollectibleProgress(st, {
    collectibles: { gunsmith_scopes: { items: { part_scope_compm4: { collected: true } } } }
});
assert.strictEqual(migrated, true);
assert.strictEqual(st.collectibles.accessory_cases.items.ac_ocoro_02.collected, true, 'legacy tick marks the Accessory Case');
assert.strictEqual(st.collectibles.accessory_cases.items.ac_barvechos_01.collected, false);

const both = {
    collectibles: {
        accessory_cases: { items: { ac_ocoro_02: { collected: true, legacy_ids: ['part_scope_compm4'] } } }
    }
};
applyLegacyCollectibleProgress(both, {
    collectibles: {
        accessory_cases: { items: { ac_ocoro_02: { collected: true } } },
        gunsmith_scopes: { items: { part_scope_compm4: { collected: true } } }
    }
});
assert.strictEqual(both.collectibles.accessory_cases.items.ac_ocoro_02.collected, true);

st.collectibles.accessory_cases.items.ac_ocoro_02.collected = false;
const saved = collectiblesForSave(st);
assert.strictEqual(saved.accessory_cases.items.ac_ocoro_02.collected, false);
assert.strictEqual(saved.gunsmith_scopes.items.part_scope_compm4.collected, false, 'uncheck clears leftover Gunsmith id');

st.collectibles.accessory_cases.items.ac_ocoro_02.collected = true;
const savedOn = collectiblesForSave(st);
assert.strictEqual(savedOn.accessory_cases.items.ac_ocoro_02.collected, true, 'check saves the primary Accessory Case id');
assert.strictEqual(savedOn.gunsmith_scopes.items.part_scope_compm4.collected, false, 'legacy id is not left counted beside the primary');

console.log('wildlands-legacy-ids.test.js ok');
