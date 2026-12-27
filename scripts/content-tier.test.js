// node scripts/content-tier.test.js
// Guard tracker card color tiers: classify from JSON flags and section keys,
// keep item ids unchanged, and cache-bust the updated tracker scripts.
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
const Tier = require('../games/content-tier.js');

const wildlands = JSON.parse(read('public/games/wildlands.json'));
const cols = wildlands.collectibles;

assert.strictEqual(Tier.itemTier(cols.last_rites.items[0], 'last_rites', cols.last_rites), 'free_update');
assert.strictEqual(Tier.collectibleSectionTier('last_rites', cols.last_rites), 'free_update');
assert.strictEqual(Tier.itemTier(cols.store_collections.items[0], 'store_collections', cols.store_collections), 'store');
assert.strictEqual(Tier.itemTier(cols.store_highlights.items[0], 'store_highlights', cols.store_highlights), 'store');
assert.strictEqual(Tier.collectibleSectionTier('store_collections', cols.store_collections), 'store');
assert.strictEqual(Tier.collectibleSectionTier('store_highlights', cols.store_highlights), 'store');
assert.strictEqual(Tier.itemTier(cols.dlc_weapons.items[0], 'dlc_weapons', cols.dlc_weapons), 'paid_dlc');
assert.strictEqual(Tier.collectibleSectionTier('dlc_weapons', cols.dlc_weapons), 'paid_dlc');
assert.strictEqual(Tier.itemTier(cols.skill_points.items[0], 'skill_points', cols.skill_points), 'main');
assert.strictEqual(Tier.collectibleSectionTier('skill_points', cols.skill_points), '');
const bonusType = cols.collectible_types.items.find((it) => /bonus medal/i.test(it.name || ''));
assert.ok(bonusType, 'collectible types still lists bonus medals');
assert.strictEqual(Tier.itemTier(bonusType, 'collectible_types', cols.collectible_types), 'main', 'a DLC mention in a main-game overview stays main');

const jungle = cols.the_jungle_moved.items;
const premium = jungle.find((it) => it.id === 'jm_premium_pack');
const hunt = jungle.find((it) => it.id === 'jm_the_jungle_moved');
assert.ok(premium && hunt, 'jungle moved keeps original item ids');
assert.strictEqual(Tier.itemTier(hunt, 'the_jungle_moved', cols.the_jungle_moved), 'free_update');
assert.strictEqual(Tier.itemTier(premium, 'the_jungle_moved', cols.the_jungle_moved), 'paid_dlc');
assert.strictEqual(Tier.collectibleSectionTier('the_jungle_moved', cols.the_jungle_moved), '', 'mixed jungle section has no single header tier');

assert.strictEqual(cols.last_rites.items[0].id, 'lr_operation_lazarus');
assert.strictEqual(cols.store_collections.items[0].id, 'store_cl_ghost_raccoon');
assert.strictEqual(cols.store_highlights.items[0].id, 'store_hl_weapons_collection_2');

const narco = (wildlands.trophies || []).find((t) => /Narco Road/i.test(t.description || ''));
const ghosts = (wildlands.trophies || []).find((t) => /Fallen Ghosts/i.test(t.description || ''));
const mainTrophy = (wildlands.trophies || []).find((t) => t.trophyId === 0);
assert.ok(narco && ghosts && mainTrophy, 'wildlands trophies still present');
assert.strictEqual(Tier.trophyTier(narco), 'paid_dlc');
assert.strictEqual(Tier.trophyTier(ghosts), 'paid_dlc');
assert.strictEqual(Tier.trophyTier(mainTrophy), 'main');

const lastRitesGuide = (wildlands.guides || []).find((g) => g.id === 'last_rites');
const storeGuide = (wildlands.guides || []).find((g) => g.id === 'store_collections_howto');
assert.strictEqual(Tier.guideTier(lastRitesGuide), 'free_update');
assert.strictEqual(Tier.guideTier(storeGuide), 'store');

const wildTiers = Tier.tiersPresent(wildlands);
assert.deepStrictEqual(wildTiers, ['main', 'free_update', 'paid_dlc', 'store']);

const fc5 = JSON.parse(read('public/games/farcry5.json'));
const fc5Dlc = (fc5.trophies || []).find((t) => /\bDLC\b/i.test(`${t.name} ${t.description}`));
assert.ok(fc5Dlc, 'Far Cry 5 has DLC trophies');
assert.strictEqual(Tier.trophyTier(fc5Dlc), 'paid_dlc');
assert.ok(Tier.tiersPresent(fc5).includes('paid_dlc'));

const se5 = JSON.parse(read('public/games/sniperelite5.json'));
assert.strictEqual(Tier.missionTier('mission_10_dlc', se5.missions.mission_10_dlc), 'paid_dlc');
assert.strictEqual(Tier.missionTier('mission_1', se5.missions.mission_1 || Object.values(se5.missions)[0]), 'main');

const cotw = JSON.parse(read('public/games/cotw.json'));
assert.deepStrictEqual(Tier.tiersPresent(cotw), ['main'], 'single-tier games skip extra colors');
const fs25 = JSON.parse(read('public/games/fs25.json'));
assert.deepStrictEqual(Tier.tiersPresent(fs25), ['main'], 'the verb store in a trophy joke is not a Store pack');
assert.strictEqual(Tier.trophyTier((fs25.trophies || []).find((t) => /cotton/i.test(t.name || ''))), 'main');

const all = read('games/all.html');
const uni = read('games/Universal.js');
assert.ok(all.includes('content-tier.js?v=20261227a'), 'tracker loads content-tier.js');
assert.ok(all.includes('Universal.js?v=20261227f'), 'tracker cache-busts Universal.js');
assert.ok(uni.includes('contentTierLegendHtml'), 'legend renderer');
assert.ok(uni.includes('content-tier-pill'), 'tier pills');
assert.ok(uni.includes('tier-free_update'), 'free update card class');
assert.ok(uni.includes('tier-paid_dlc'), 'paid DLC card class');
assert.ok(uni.includes('tier-store'), 'store card class');
assert.ok(uni.includes('completed.tier-store'), 'marked store cards keep store color');
assert.ok(!uni.includes('store_cl_ghost_raccoon'), 'no per-item store hardcoding in Universal.js');

console.log('content-tier.test.js ok');
