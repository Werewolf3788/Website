// node scripts/wildlands-tier.test.js
// Tier One Mode unlocks at level 30, counts down from 50, and stays on one platform save.
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const T = require('../assets/wildlands-tier.js');
const P = require('../assets/wildlands-players.js');
const GS = require('../assets/wildlands-gunsmith.js');
const SCORE = require('../assets/track-score.js');

const root = path.join(__dirname, '..');
const uni = fs.readFileSync(path.join(root, 'games', 'Universal.js'), 'utf8');
const allHtml = fs.readFileSync(path.join(root, 'games', 'all.html'), 'utf8');
const page = fs.readFileSync(path.join(root, 'games', 'wildlands-players.html'), 'utf8');
const profile = fs.readFileSync(path.join(root, 'profile.html'), 'utf8');
const sw = fs.readFileSync(path.join(root, 'sw.js'), 'utf8');
const wild = JSON.parse(fs.readFileSync(path.join(root, 'public', 'games', 'wildlands.json'), 'utf8'));

assert.strictEqual(T.canActivate({ level: 29 }), false);
assert.strictEqual(T.canActivate({ level: 30 }), true);
assert.strictEqual(T.isActive({}), false, 'old saves without tier_one stay inactive');
assert.strictEqual(T.read({ level: 30 }).label, 'LEVEL 30');

const wallet = { level: 30 };
T.applyWalletField(wallet, 'tier_one', 1);
assert.strictEqual(wallet.tier_one, true);
assert.strictEqual(wallet.tier, 50, 'activating starts at Tier 50');
T.applyWalletField(wallet, 'tier', 49);
T.applyWalletField(wallet, 'tier_points', 31);
const info = T.read(wallet);
assert.strictEqual(info.active, true);
assert.strictEqual(info.tier, 49);
assert.strictEqual(info.need, 1150, 'Tier 49 needs 1150 points to reach Tier 48');
assert.strictEqual(info.label, 'TIER 49');
assert.strictEqual(info.supplies, 5);
assert.strictEqual(info.tierPointsBonus, 25);
T.applyWalletField(wallet, 'tier_one', 0);
assert.strictEqual(T.isActive(wallet), false);
assert.strictEqual(wallet.tier, 49, 'deactivating keeps the saved Tier');

const locked = { level: 12 };
T.applyWalletField(locked, 'tier_one', 1);
assert.strictEqual(T.isActive(locked), false, 'Tier One cannot activate below level 30');

const you = { name: 'Kevin', platform: 'ps', save: { wallet: { level: 30, tier_one: true, tier: 49, tier_points: 31 } } };
const pal = { name: 'Squadmate', platform: 'ps', save: { wallet: { level: 30, tier_one: true, tier: 49, tier_points: 10 } } };
const off = { name: 'Casual', platform: 'ps', save: { wallet: { level: 30, tier_one: false, tier: 40 } } };
const steam = { name: 'SteamPal', platform: 'steam', save: { wallet: { level: 30, tier_one: true, tier: 20 } } };
const squad = T.squadSummary([you, pal, off]);
assert.strictEqual(squad.count, 2, 'squad average uses only members with Tier One active');
assert.strictEqual(squad.average, 49);
assert.strictEqual(squad.displayTier, 49);
assert.strictEqual(squad.supplies, 5);
assert.strictEqual(squad.tierPoints, 25);
assert.ok(!T.squadSummary(P.playersOnPlatform([you, steam], 'ps')).members.some(m => m.name === 'SteamPal'), 'Steam Tier stays off the PlayStation squad summary');

const summary = P.summarizeSave(you.save, wild, SCORE, GS, 'ps');
assert.strictEqual(summary.wallet.tier.active, true);
assert.strictEqual(summary.wallet.tier.tier, 49);
const card = P.playerCardHtml(Object.assign({ code: 'SELF1', isSelf: true, summary }, you), wild, GS, { trackScore: SCORE });
assert.ok(card.includes('TIER 49'), 'player card shows the active Tier badge');
assert.ok(card.includes('31/1150'), 'player card shows optional Tier points');
const squadHtml = P.squadTierHtml([you, pal, off], T);
assert.ok(squadHtml.includes('Current Squad Tier') && squadHtml.includes('TIER 49'), 'squad summary shows the average Tier');
assert.ok(squadHtml.includes('+5%') && squadHtml.includes('+25%'), 'squad summary shows supplies and Tier points bonuses');

assert.ok(uni.includes("field === 'tier_one'"), 'tracker saves Tier One on the platform wallet');
assert.ok(uni.includes('Activate Tier One Mode'), 'tracker shows the Activate toggle');
assert.ok(uni.includes('Deactivate Tier One Mode'), 'tracker can deactivate Tier One Mode');
assert.ok(allHtml.includes('wildlands-tier.js'), 'tracker loads the Tier One helper');
assert.ok(page.includes('squadTierHost'), 'players page has a squad Tier summary');
assert.ok(page.includes('wildlands-tier.js'), 'players page loads the Tier One helper');
assert.ok(profile.includes('wildlands-tier.js'), 'profile loads the Tier One helper');
assert.ok(sw.includes("CACHE_NAME = 'ww-shell-v26'"), 'service worker cache bumped');

console.log('wildlands tier ok');
