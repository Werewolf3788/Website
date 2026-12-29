// node scripts/wildlands-gunsmith.test.js
// Gunsmith loadout: deduped weapons, incremental save shape, profile card, cache bump.
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const root = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');

const wild = JSON.parse(read('public/games/wildlands.json'));
const uni = read('games/Universal.js');
const profile = read('profile.html');
const all = read('games/all.html');
const sw = read('sw.js');

assert.ok(wild.gunsmith_loadout, 'gunsmith_loadout data');
assert.deepStrictEqual(wild.gunsmith_loadout.slot_order, ['Scope', 'Barrel', 'Stock', 'Trigger', 'Magazine', 'Underbarrel', 'Rail', 'Muzzle']);
assert.ok(wild.gunsmith_loadout.stats.some((s) => s.id === 'noise_reduction'), 'noise reduction stat');
assert.ok(wild.gunsmith_loadout.part_stats['Muzzle: Suppressor'].noise_reduction > 0, 'suppressor raises noise reduction');
assert.ok(wild.gunsmith_loadout.part_stats['Muzzle: Suppressor'].damage < 0, 'suppressor trades damage');
assert.strictEqual(wild.collectibles.weapons_by_province.items[0].id, 'wc_barvechos_01', 'weapon case ids unchanged');
assert.strictEqual(wild.collectibles.accessory_cases.items[0].id, 'ac_barvechos_01', 'accessory case ids unchanged');
assert.ok(!wild.collectibles.gunsmith_scopes, 'legacy Gunsmith Scopes stay merged');

assert.ok(uni.includes('id="gunsmithLoadoutSection"'), 'gunsmith section markup');
assert.ok(uni.includes('file.gunsmith_loadout'), 'live RTDB ledger still picks up gunsmith data from the game file');
assert.ok(uni.includes('All Weapons'), 'all weapons filter');
assert.ok(uni.includes('Owned / Found'), 'owned/found filter');
assert.ok(uni.includes('Assault Rifles') && uni.includes('SMGs') && uni.includes('LMGs'), 'class filters');
assert.ok(uni.includes('Favorite Weapon'), 'favorite weapon card');
assert.ok(uni.includes('persistGunsmith'), 'incremental gunsmith save');
assert.ok(uni.includes('wildlands_gunsmith_'), 'guest localStorage fallback');
assert.ok(uni.includes(".set({ wildlandsGunsmith: save"), 'Firestore merge writes only the gunsmith field');
assert.ok(!uni.includes('wildlandsGunsmith: this.wildlandsGunsmith'), 'full catalog save does not dump gunsmith on every tick');
assert.ok(uni.includes('Still need'), 'missing parts show a find hint');
assert.ok(uni.includes('gs-stat-bar'), 'stat bars');
assert.ok(all.includes('Universal.js?v=20261229d'), 'tracker cache-busts Universal.js');
assert.ok(sw.includes('ww-shell-v24'), 'service worker cache bumped');

assert.ok(profile.includes('Favorite Wildlands weapon'), 'profile favorite card');
assert.ok(profile.includes('user/{key}/platform/{p}/game/{name}') || profile.includes("collection('game')"), 'profile still reads Game Companion saves');
assert.ok(profile.includes('gs: /wildlands/i.test(doc.id) && gsHas(d.wildlandsGunsmith)'), 'profile hides empty gunsmith');
assert.ok(profile.includes('gs:t.gs || null'), 'public tracking copy can include favorites');
assert.ok(profile.includes('canSee(\'tracking\')'), 'profile still honours tracking privacy');

const start = uni.indexOf('function weaponFamilyKey');
const end = uni.indexOf('function gunsmithCollectibleOwned');
assert.ok(start > 0 && end > start, 'gunsmith helpers present');
const ctx = { console };
vm.runInNewContext(uni.slice(start, end) + '\nthis.weaponFamilyKey = weaponFamilyKey;\nthis.normalizeGunsmithSave = normalizeGunsmithSave;\nthis.gunsmithSaveIsEmpty = gunsmithSaveIsEmpty;\nthis.isGenericWeaponName = isGenericWeaponName;', ctx);

assert.strictEqual(ctx.weaponFamilyKey('MK17'), ctx.weaponFamilyKey('Mk 17'));
assert.strictEqual(ctx.weaponFamilyKey('Whisper pistol'), ctx.weaponFamilyKey('Whisper'));
assert.strictEqual(ctx.weaponFamilyKey('PSG 9mm'), ctx.weaponFamilyKey('PSG'));
assert.ok(ctx.isGenericWeaponName('Splinter Cell Pack weapon'));
assert.ok(ctx.gunsmithSaveIsEmpty({}));
const saved = ctx.normalizeGunsmithSave({
    favorites: ['wc_flor_de_oro_01'],
    weapons: {
        wc_flor_de_oro_01: { name: 'M4A1', class: 'Assault Rifle', parts: { Scope: 'ac_ocoro_02', Muzzle: 'ac_barvechos_03' } },
        junk: { name: 'Nope', parts: {} }
    }
});
assert.deepStrictEqual(saved.favorites, ['wc_flor_de_oro_01']);
assert.strictEqual(saved.weapons.wc_flor_de_oro_01.parts.Scope, 'ac_ocoro_02');
assert.ok(!saved.weapons.junk, 'unequipped unfavorited weapons are not stored');
assert.ok(!ctx.gunsmithSaveIsEmpty(saved));

console.log('wildlands-gunsmith.test.js ok');
