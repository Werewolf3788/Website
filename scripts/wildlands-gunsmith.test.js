// node scripts/wildlands-gunsmith.test.js
// Wildlands Gunsmith catalog, owned/found links, incremental save shape, and profile card.
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const GS = require('../assets/wildlands-gunsmith.js');

const root = path.join(__dirname, '..');
const wild = JSON.parse(fs.readFileSync(path.join(root, 'public', 'games', 'wildlands.json'), 'utf8'));
const uni = fs.readFileSync(path.join(root, 'games', 'Universal.js'), 'utf8');
const gsJs = fs.readFileSync(path.join(root, 'assets', 'wildlands-gunsmith.js'), 'utf8');
const allHtml = fs.readFileSync(path.join(root, 'games', 'all.html'), 'utf8');
const profile = fs.readFileSync(path.join(root, 'profile.html'), 'utf8');
const sw = fs.readFileSync(path.join(root, 'sw.js'), 'utf8');

const cat = GS.catalog(wild);
assert.ok(cat.weapons.length >= 50, 'deduped weapon list is populated');
assert.ok(cat.weapons.length < (wild.collectibles.weapons_by_province.items.length + wild.collectibles.recommended_weapons.items.length), 'recommended duplicates collapse into province weapons');
assert.strictEqual(cat.weapons.filter(w => w.id === GS.familyKey('M4A1')).length, 1, 'M4A1 appears once');
assert.ok(cat.weapons.find(w => w.id === GS.familyKey('M4A1')).ids.includes('wc_flor_de_oro_01'));
assert.ok(cat.weapons.find(w => w.id === GS.familyKey('M4A1')).ids.includes('wpn_m4a1'));
assert.ok(cat.weapons.find(w => w.id === GS.familyKey('MK17') || w.id === GS.familyKey('Mk 17')), 'MK17 / Mk 17 share a family');
assert.strictEqual(cat.weapons.filter(w => w.id === 'psg').length, 1, 'PSG and PSG 9mm share a family');
assert.ok(!cat.weapons.some(w => /splinter cell pack weapon|fallen ghosts exclusive/i.test(w.name)), 'unnamed DLC placeholders stay out of the picker');
assert.ok(cat.weapons.some(w => w.name === 'U100' && w.classId === 'lmg'), 'named DLC U100 is in the picker');
assert.deepStrictEqual(GS.CLASSES.map(c => c.label), ['Assault Rifles', 'Sniper Rifles', 'SMGs', 'LMGs', 'Shotguns', 'Handguns']);

const m4 = cat.weapons.find(w => w.id === GS.familyKey('M4A1'));
const scopes = GS.partsFor(cat, m4, 'scope');
assert.ok(scopes.length >= 3, 'assault rifles have compatible scopes');
assert.ok(scopes.every(p => p.fits.indexOf('ar') >= 0), 'scope list is class-filtered');
const digital = cat.parts.find(p => p.name === 'Digital Scope');
assert.ok(digital && digital.ids.includes('ac_monte_puncu_02'), 'Digital Scope stays linked to the Accessory Case id');

const suppressor = cat.parts.find(p => p.slot === 'muzzle' && /suppressor/i.test(p.name) && p.fits.indexOf('lmg') >= 0);
assert.ok(suppressor, 'LMG suppressor exists in Accessory Cases');
const mods = GS.partMods(suppressor);
assert.ok(mods.noise > 0 && mods.damage < 0 && mods.pen < 0, 'suppressor trades noise reduction for damage and penetration');

const st = {
    collectibles: {
        weapons_by_province: { items: { wc_flor_de_oro_01: { collected: true } } },
        recommended_weapons: { items: { wpn_m4a1: { collected: false } } },
        accessory_cases: { items: { ac_monte_puncu_02: { collected: true, legacy_ids: ['part_scope_digital_scope'] } } }
    }
};
assert.strictEqual(GS.weaponOwned(st, m4), true, 'province tick marks the family owned');
assert.strictEqual(GS.partFound(st, digital), true, 'Accessory Case tick marks the Gunsmith part found');
assert.strictEqual(GS.partFound({ collectibles: { accessory_cases: { items: {} } }, _keptSaved: { gunsmith_scopes: { part_scope_digital_scope: { collected: true } } } }, digital), true, 'legacy Gunsmith scope tick still counts as found');

const slim = GS.slimSave({
    favorites: ['m4a1', 'm4a1', 'hti'],
    equipped: { m4a1: { scope: 'ac_monte_puncu_02', paint: 'nope' }, catalogDump: wild.collectibles },
    weapons: wild.collectibles.weapons_by_province
});
assert.deepStrictEqual(slim.favorites, ['m4a1', 'hti']);
assert.deepStrictEqual(slim.equipped, { m4a1: { scope: 'ac_monte_puncu_02' } });
assert.deepStrictEqual(slim.loadout, { primary1: '', primary2: '', secondary: '' }, 'old saves gain empty loadout slots');
assert.ok(!JSON.stringify(slim).includes('weapons_by_province'), 'save never stores the weapon catalog');
assert.strictEqual(GS.profileCardHtml({ favorites: [] }, wild), '', 'profile hides the empty favorite-weapon section');
const card = GS.profileCardHtml({ favorites: ['m4a1'], equipped: { m4a1: { scope: 'ac_monte_puncu_02' } } }, wild);
assert.ok(card.includes('Favorite Weapon'), 'profile card titles favorite weapons');
assert.ok(card.includes('M4A1'), 'profile card names the favorite weapon');
assert.ok(card.includes('Digital Scope'), 'profile card lists the equipped part');
const slotted = GS.slimSave({ favorites: ['m4a1'], loadout: { primary1: 'm4a1', primary2: 'hti', secondary: 'p12', extra: 'nope' } });
assert.deepStrictEqual(slotted.loadout, { primary1: 'm4a1', primary2: 'hti', secondary: 'p12' });
assert.deepStrictEqual(GS.resolveLoadout({ favorites: ['m4a1', 'hti'] }, cat), { primary1: 'm4a1', primary2: 'hti', secondary: '' }, 'legacy favorites fill Primary 1 and Primary 2');
const loadoutCard = GS.loadoutCardHtml(cat, { loadout: { primary1: 'm4a1', primary2: 'hti', secondary: '' }, equipped: { m4a1: { scope: 'ac_monte_puncu_02' } } }, null);
assert.ok(loadoutCard.includes('Primary 1') && loadoutCard.includes('Primary 2') && loadoutCard.includes('Secondary'), 'squad loadout names all three slots');
assert.ok(loadoutCard.includes('M4A1') && loadoutCard.includes('Digital Scope'), 'Primary 1 shows the weapon and equipped Gunsmith part');
assert.ok(allHtml.includes('wildlandsPlayersLink'), 'tracker links to the Wildlands Players page');

assert.ok(uni.includes('gunsmith:'), 'tracker save payload includes gunsmith');
assert.ok(gsJs.includes("saveProgress(['gunsmith', 'wallet'])"), 'signed-in Gunsmith writes only loadout fields');
assert.ok(uni.includes('WWWildlandsGunsmith.sectionHtml'), 'Wildlands tracker renders the Gunsmith section');
assert.ok(gsJs.includes('category-section section-collapsed" id="wlGunsmithSection"'), 'Gunsmith starts collapsed so it does not flood the tracker');
assert.ok(allHtml.includes('wildlands-gunsmith.js?v=20270101b'), 'cache-bust Gunsmith script');
assert.ok(allHtml.includes('Universal.js?v=20270101g'), 'cache-bust Universal.js after Wildlands high-res map tiles');
assert.ok(allHtml.includes('width: 85vw'), 'desktop tracker layout uses 85vw');
assert.ok(profile.includes('wildlands-gunsmith.js?v=20270101b'), 'profile loads the Gunsmith renderer');
assert.ok(profile.includes('wlGunsmithCard(t.gs)'), 'profile tracking rows show favorite weapons');
assert.ok(profile.includes('gs:t.gs || null'), 'public profile copy can include favorite weapons');
assert.ok(profile.includes('width:85vw'), 'profile desktop layout uses 85vw');
assert.ok(sw.includes("CACHE_NAME = 'ww-shell-v31'"), 'service worker cache bumped');
assert.ok(!wild.collectibles.gunsmith_scopes, 'removed Gunsmith Scopes category stays gone');
assert.ok(wild.collectibles.accessory_cases.items.find(it => it.id === 'ac_monte_puncu_02'), 'Accessory Case ids are unchanged');

console.log('wildlands gunsmith ok:', cat.weapons.length, 'weapons,', cat.parts.length, 'parts');
