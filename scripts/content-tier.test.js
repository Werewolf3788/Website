// node scripts/content-tier.test.js
// Tracker cards pick a content tier from JSON flags and section keys, not from save data.
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const src = fs.readFileSync(path.join(__dirname, '..', 'games', 'Universal.js'), 'utf8');
const start = src.indexOf('// Content tier classification');
const end = src.indexOf('// End content tier classification');
assert.ok(start >= 0 && end > start, 'Universal.js must keep the content-tier classifier block');

const vm = require('vm');
const sandbox = {
    toArr: (v) => !v ? [] : (Array.isArray(v) ? v : (typeof v === 'object' ? Object.values(v) : [v])),
    appState: { gameData: null }
};
vm.createContext(sandbox);
vm.runInContext(src.slice(start, end), sandbox);
const {
    classifyCollectibleTier, classifyContentTier, classifyTrophyTier, classifyGuideTier,
    gameContentTiers, contentTierLegendHtml
} = sandbox;

const wild = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'public', 'games', 'wildlands.json'), 'utf8'));
sandbox.appState.gameData = wild;

function itemsOf(group) {
    if (!group || !group.items) return [];
    return Array.isArray(group.items) ? group.items : Object.values(group.items);
}

assert.strictEqual(classifyCollectibleTier('skill_points', 'missing', { id: 'x', name: 'Skill Point' }), 'main');
assert.strictEqual(classifyContentTier({}, wild.collectibles.skill_points, 'skill_points'), 'main');
assert.strictEqual(classifyContentTier({}, wild.collectibles.last_rites, 'last_rites'), 'free_update');
assert.strictEqual(classifyContentTier({}, wild.collectibles.the_jungle_moved, 'the_jungle_moved'), 'free_update');
assert.strictEqual(classifyContentTier({}, wild.collectibles.store_collections, 'store_collections'), 'store');
assert.strictEqual(classifyContentTier({}, wild.collectibles.store_highlights, 'store_highlights'), 'store');
assert.strictEqual(classifyContentTier({}, wild.collectibles.dlc_weapons, 'dlc_weapons'), 'paid_dlc');

const lastRites = itemsOf(wild.collectibles.last_rites);
assert.ok(lastRites.length >= 7);
lastRites.forEach((it) => {
    assert.strictEqual(classifyCollectibleTier('last_rites', it.id, it), 'free_update', it.id);
});

const jungle = itemsOf(wild.collectibles.the_jungle_moved);
jungle.forEach((it) => {
    const want = it.paid_dlc === true ? 'paid_dlc' : 'free_update';
    assert.strictEqual(classifyCollectibleTier('the_jungle_moved', it.id, it), want, it.id);
});
assert.ok(jungle.some((it) => it.id === 'jm_premium_pack' && it.paid_dlc === true));

itemsOf(wild.collectibles.store_collections).forEach((it) => {
    assert.strictEqual(classifyCollectibleTier('store_collections', it.id, it), 'store', it.id);
});
itemsOf(wild.collectibles.store_highlights).forEach((it) => {
    assert.strictEqual(classifyCollectibleTier('store_highlights', it.id, it), 'store', it.id);
});
itemsOf(wild.collectibles.dlc_weapons).forEach((it) => {
    assert.strictEqual(classifyCollectibleTier('dlc_weapons', it.id, it), 'paid_dlc', it.id);
});
itemsOf(wild.collectibles.kingslayer_files).forEach((it) => {
    assert.strictEqual(classifyCollectibleTier('kingslayer_files', it.id, it), 'main', it.id);
});
const santaMuerte = itemsOf(wild.collectibles.kingslayer_files).find((it) => it.id === 'ksf_espiritu_santo_10');
assert.ok(santaMuerte && /expansion/i.test(santaMuerte.name));
assert.strictEqual(classifyCollectibleTier('kingslayer_files', santaMuerte.id, santaMuerte), 'main');

const narco = (wild.trophies || []).find((t) => /Narco Road/i.test(t.description || ''));
const ghosts = (wild.trophies || []).find((t) => /Fallen Ghosts/i.test(t.description || ''));
const base = (wild.trophies || []).find((t) => t.trophyId === 1 || t.trophyId === '1') || wild.trophies[0];
assert.ok(narco && ghosts && base);
assert.strictEqual(classifyTrophyTier(narco), 'paid_dlc');
assert.strictEqual(classifyTrophyTier(ghosts), 'paid_dlc');
assert.strictEqual(classifyTrophyTier(base), 'main');

const guides = Object.fromEntries((wild.guides || []).map((g) => [g.id, g]));
assert.strictEqual(classifyGuideTier(guides.last_rites), 'free_update');
assert.strictEqual(classifyGuideTier(guides.the_jungle_moved), 'free_update');
assert.strictEqual(classifyGuideTier(guides.store_collections_howto), 'store');

const tiers = gameContentTiers(wild);
assert.ok(tiers.has('main') && tiers.has('free_update') && tiers.has('paid_dlc') && tiers.has('store'));
assert.ok(contentTierLegendHtml(wild).includes('Free Update'));
assert.ok(contentTierLegendHtml(wild).includes('Paid DLC'));
assert.ok(contentTierLegendHtml(wild).includes('Store'));

const farcry = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'public', 'games', 'farcry5.json'), 'utf8'));
assert.strictEqual(gameContentTiers(farcry).size, 1, 'single-tier games should not need a legend');
assert.strictEqual(contentTierLegendHtml(farcry), '');

const fs25 = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'public', 'games', 'fs25.json'), 'utf8'));
assert.strictEqual(classifyContentTier({}, fs25.collectibles.kinlaig, 'kinlaig'), 'paid_dlc');
assert.strictEqual(classifyContentTier({}, fs25.collectibles.riverbend_springs, 'riverbend_springs'), 'main');

assert.ok(src.includes('data-content-tier='), 'cards must expose the content tier');
assert.ok(src.includes('content-tier-pill'), 'non-main cards must show a tier pill');
assert.ok(!/slimCollectibles[\s\S]{0,400}contentTier/.test(src), 'content tiers must not be written into saves');

const html = fs.readFileSync(path.join(__dirname, '..', 'games', 'all.html'), 'utf8');
assert.ok(/Universal\.js\?v=20261227a/.test(html), 'all.html must cache-bust the updated Universal.js');

console.log('content-tier: wildlands sections, mixed Jungle Moved pack, DLC trophies, and legend rules passed');
