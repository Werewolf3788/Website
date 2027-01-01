// node scripts/wildlands-players.test.js
// Platform isolation and Primary 1 / Primary 2 / Secondary rendering for the Wildlands Players page.
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const GS = require('../assets/wildlands-gunsmith.js');
const P = require('../assets/wildlands-players.js');
const SCORE = require('../assets/track-score.js');

const root = path.join(__dirname, '..');
const wild = JSON.parse(fs.readFileSync(path.join(root, 'public', 'games', 'wildlands.json'), 'utf8'));
const page = fs.readFileSync(path.join(root, 'games', 'wildlands-players.html'), 'utf8');
const boot = fs.readFileSync(path.join(root, 'assets', 'wildlands-players-page.js'), 'utf8');
const playersJs = fs.readFileSync(path.join(root, 'assets', 'wildlands-players.js'), 'utf8');
const allHtml = fs.readFileSync(path.join(root, 'games', 'all.html'), 'utf8');
const firebase = fs.readFileSync(path.join(root, 'firebase.json'), 'utf8');
const sw = fs.readFileSync(path.join(root, 'sw.js'), 'utf8');
const uni = fs.readFileSync(path.join(root, 'games', 'Universal.js'), 'utf8');

assert.strictEqual(P.normalizePlatformKey('PlayStation'), 'ps');
assert.strictEqual(P.normalizePlatformKey('ps5'), 'ps');
assert.strictEqual(P.normalizePlatformKey('Steam'), 'steam');
assert.strictEqual(P.normalizePlatformKey('xbox'), 'xbox');
assert.strictEqual(P.normalizePlatformKey('pc'), 'pc');
assert.strictEqual(P.normalizePlatformKey('nintendo'), '');
assert.deepStrictEqual(P.PLATFORM_IDS, ['ps', 'xbox', 'steam', 'pc']);

const docs = {
    ps: { wallet: { level: 28 }, gunsmith: { loadout: { primary1: 'm4a1' } } },
    steam: { wallet: { level: 9 }, gunsmith: { loadout: { primary1: 'msr' } } }
};
assert.strictEqual(P.saveForPlatform(docs, 'ps').wallet.level, 28);
assert.strictEqual(P.saveForPlatform(docs, 'steam').wallet.level, 9);
assert.strictEqual(P.saveForPlatform(docs, 'xbox'), null, 'empty Xbox view must not fall back to PlayStation');
assert.strictEqual(P.saveForPlatform(docs, 'playstation').wallet.level, 28);
assert.strictEqual(P.saveForPlatform({ steam: docs.steam }, 'ps'), null, 'Steam save cannot fill a PlayStation read');

const mixed = [
    { name: 'You', platform: 'ps', isSelf: true, save: docs.ps },
    { name: 'Pal', platform: 'ps', isFriend: true, save: docs.ps },
    { name: 'SteamPal', platform: 'steam', isFriend: true, save: docs.steam },
    { name: 'XboxPal', platform: 'xbox', isFriend: true, save: { wallet: { level: 4 } } }
];
assert.deepStrictEqual(P.playersOnPlatform(mixed, 'ps').map(p => p.name), ['You', 'Pal']);
assert.deepStrictEqual(P.playersOnPlatform(mixed, 'steam').map(p => p.name), ['SteamPal']);
assert.ok(!P.playersOnPlatform(mixed, 'ps').some(p => p.platform !== 'ps'), 'PlayStation list never includes another platform');
assert.strictEqual(P.defaultPlatform({ primaryPlatform: 'steam' }), 'steam');
assert.strictEqual(P.defaultPlatform({ urlPlatform: 'xbox', primaryPlatform: 'ps' }), 'xbox');
assert.strictEqual(P.defaultPlatform({}), 'ps');

assert.strictEqual(P.canSeeTracking({ isSelf: true, scope: 'private' }), true);
assert.strictEqual(P.canSeeTracking({ isFriend: true, scope: 'friends' }), true);
assert.strictEqual(P.canSeeTracking({ isFriend: false, scope: 'friends' }), false);
assert.strictEqual(P.canSeeTracking({ isFriend: false, scope: 'public' }), true);
assert.strictEqual(P.canSeeTracking({ isFriend: true, scope: 'close', isCloseFriend: false }), false);

const save = {
    wallet: { level: 26, res_skill_points: 14, pf_role: 'Overwatch', pf_longshot: '307' },
    gunsmith: {
        favorites: ['m4a1'],
        equipped: { m4a1: { scope: 'ac_monte_puncu_02' }, hti: { muzzle: '' } },
        loadout: { primary1: 'm4a1', primary2: 'hti', secondary: '' }
    },
    collectibles: {
        weapons_by_province: { items: { wc_flor_de_oro_01: { collected: true } } },
        accessory_cases: { items: { ac_monte_puncu_02: { collected: true } } }
    }
};
const summary = P.summarizeSave(save, wild, SCORE, GS, 'ps');
assert.ok(summary.counts.weapons_by_province.done >= 1, 'weapon cases count from this platform save');
assert.ok(summary.counts.accessory_cases.total > 0, 'accessory cases are in the catalog');
assert.ok(summary.counts.kingslayer_files.total >= 200, 'Kingslayer Files stay in the full tracker');
assert.ok(summary.counts.skill_points.total > 0, 'skill point medals are counted');
assert.ok(summary.skills.rankTotal > 0, 'skill ranks are counted');
assert.ok(summary.provinces.length >= 20, 'province breakdown covers Bolivia');
assert.ok(summary.groups.some(g => g.id === 'store_highlights'), 'PlayStation store highlights stay on PlayStation');
const steamSummary = P.summarizeSave(save, wild, SCORE, GS, 'steam');
assert.ok(!steamSummary.groups.some(g => g.id === 'store_highlights'), 'PlayStation store highlights stay off Steam');
assert.ok(summary.weapons.total >= 50, 'owned/found weapon list uses the Gunsmith catalog');
assert.ok(summary.weapons.owned.indexOf('M4A1') >= 0, 'province tick marks M4A1 owned');

const you = { name: 'Kevin', code: 'SELF1', platform: 'ps', isSelf: true, isFriend: false, save, summary };
const pal = { name: 'Squadmate', code: 'FRND1', platform: 'ps', isSelf: false, isFriend: true, save: Object.assign({}, save, { gunsmith: { loadout: { primary1: 'msr', primary2: '', secondary: '' } } }) };
pal.summary = P.summarizeSave(pal.save, wild, SCORE, GS, 'ps');
const html = P.playerCardHtml(you, wild, GS, { trackScore: SCORE });
assert.ok(html.includes('data-platform="ps"'), 'card is tagged with the platform on screen');
assert.ok(html.includes('Primary 1') && html.includes('Primary 2') && html.includes('Secondary'), 'card shows all three loadout slots');
assert.ok(html.includes('M4A1'), 'Primary 1 weapon name renders');
assert.ok(html.includes('Digital Scope'), 'equipped Gunsmith part renders');
assert.ok(html.includes('Damage'), 'calculated weapon stats render');
assert.ok(html.includes('Kingslayer Files'), 'Kingslayer Files stay on the card');
assert.ok(html.includes('Accessory cases') || html.includes('Accessory Cases'), 'accessory cases stay on the card');
assert.ok(html.includes('Skill point'), 'skill points stay on the card');
assert.ok(html.includes('Bonus medals'), 'bonus medals stay on the card');
assert.ok(html.includes('Province breakdown'), 'province progress stays on the card');
assert.ok(html.includes('Owned / found weapons'), 'owned weapons stay on the card');
assert.ok(html.includes('Ghost profile'), 'Ghost profile stats stay on the card');
assert.ok(html.includes('Overwatch'), 'saved Ghost profile fields render');
assert.ok(html.includes('You'), 'signed-in player is labeled as you');

const palHtml = P.playerCardHtml(pal, wild, GS, { trackScore: SCORE });
assert.ok(palHtml.includes('Friend'), 'friend cards are labeled as friends');
assert.ok(palHtml.includes('MSR') || palHtml.includes('Msr') || palHtml.toLowerCase().includes('msr'), 'friend Primary 1 renders');

const compare = P.compareHtml([you, pal], wild, GS);
assert.ok(compare.includes('Kevin (you)') && compare.includes('Squadmate'), 'compare table keeps you next to friends');
assert.ok(compare.includes('Primary 1') && compare.includes('Sidearm'), 'compare table includes loadout slots');

assert.ok(page.includes('wildlands-players.js'), 'players page loads the shared renderer');
assert.ok(page.includes('platformTabs'), 'players page has a platform switcher');
assert.ok(page.includes('You + friends'), 'players page shows you and friends together');
assert.ok(boot.includes('You and friends on'), 'page paints your card next to friends on the selected platform');
assert.ok(boot.includes(".doc(plat)"), 'page reads one Firestore platform doc at a time');
assert.ok(boot.includes("collection('game').doc('wildlands')"), 'page reads the Wildlands save');
assert.ok(!/collection\('platform'\)\.doc\('ps'\)[\s\S]{0,80}collection\('platform'\)\.doc\('steam'\)/.test(boot), 'page must not read two platforms in one save lookup');
assert.ok(boot.includes('primary_platform'), 'default platform follows the signed-in tracker platform');
assert.ok(playersJs.includes('playersOnPlatform'), 'renderer filters the roster by platform');
assert.ok(allHtml.includes('wildlands-players.html'), 'tracker links to the players page');
assert.ok(uni.includes('wildlandsPlayersLink'), 'tracker shows the players link on Wildlands');
assert.ok(firebase.includes('/wildlands/players'), 'Firebase Hosting rewrite serves the players page');
assert.ok(sw.includes("CACHE_NAME = 'ww-shell-v25'"), 'service worker cache bumped');
assert.ok(page.includes('width: 85vw') || page.includes('85vw'), 'desktop players layout uses 85vw');

console.log('wildlands players ok');
