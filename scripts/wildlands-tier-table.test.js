// node scripts/wildlands-tier-table.test.js
// Full Tier One Mode progression table: 50 → 1, gear, difficulty lockouts, collapsed start.
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const T = require('../assets/wildlands-tier.js');
const TT = require('../assets/wildlands-tier-table.js');

const root = path.join(__dirname, '..');
const allHtml = fs.readFileSync(path.join(root, 'games', 'all.html'), 'utf8');
const tableJs = fs.readFileSync(path.join(root, 'assets', 'wildlands-tier-table.js'), 'utf8');

const WIKI = {
    50: [0, 0, 20, 0, ''],
    49: [1000, 5, 25, 0, 'Jaws (Mask Accessory)'],
    48: [1150, 10, 30, 1000, ''],
    47: [1400, 15, 35, 1000, ''],
    46: [1750, 20, 40, 1000, ''],
    45: [2200, 25, 44, 0, 'Wingnut (Headgear)'],
    44: [2750, 30, 48, 1250, ''],
    43: [3400, 35, 52, 1250, ''],
    42: [4150, 40, 56, 1250, ''],
    41: [5000, 45, 60, 1250, ''],
    40: [5950, 50, 64, 0, 'Desert Tech HTI BDC (Sniper Rifle)'],
    39: [7000, 55, 68, 1500, ''],
    38: [8150, 60, 72, 1500, ''],
    37: [9400, 65, 76, 1500, ''],
    36: [10750, 70, 80, 1500, ''],
    35: [12200, 75, 84, 0, 'Red Shemagh (Mask Accessory)'],
    34: [13750, 80, 88, 1750, ''],
    33: [15400, 85, 92, 1750, ''],
    32: [17150, 90, 96, 1750, ''],
    31: [19000, 95, 100, 1750, ''],
    30: [20950, 100, 104, 0, 'Old Glory (Tattoo)'],
    29: [23000, 105, 108, 2000, ''],
    28: [25150, 110, 112, 2000, ''],
    27: [27400, 115, 116, 2000, ''],
    26: [29750, 120, 120, 2000, ''],
    25: [32200, 125, 124, 0, 'Galea (Face Paint)'],
    24: [34750, 130, 128, 2250, ''],
    23: [37400, 135, 132, 2250, ''],
    22: [40150, 140, 136, 2250, ''],
    21: [43000, 146, 140, 2250, ''],
    20: [45950, 151, 144, 0, 'Wolf Skin (Weapon Paint)'],
    19: [49000, 155, 148, 2500, ''],
    18: [52150, 160, 152, 2500, ''],
    17: [55400, 165, 156, 2500, ''],
    16: [58750, 170, 160, 2500, ''],
    15: [62200, 175, 164, 0, 'Operator Mask / Bandana'],
    14: [65750, 180, 168, 2750, ''],
    13: [69400, 185, 172, 2750, ''],
    12: [73150, 190, 176, 2750, ''],
    11: [77000, 195, 180, 2750, ''],
    10: [80950, 200, 184, 0, '1%er (Tattoo)'],
    9: [85000, 205, 188, 3000, ''],
    8: [89150, 210, 192, 3000, ''],
    7: [93400, 215, 196, 3000, ''],
    6: [97750, 220, 200, 3000, ''],
    5: [102200, 225, 204, 0, 'LVOA-C Bad News (Assault Rifle)'],
    4: [106570, 230, 208, 3250, ''],
    3: [111400, 235, 212, 3250, ''],
    2: [116150, 240, 216, 3250, ''],
    1: [121000, 245, 220, 0, 'Grey Python (Weapon Paint)']
};

assert.strictEqual(TT.ROWS.length, 50, 'progression table has all 50 tiers');
assert.deepStrictEqual(TT.ROWS.map(r => r.tier), Array.from({ length: 50 }, (_, i) => 50 - i), 'rows run from Tier 50 down to Tier 1');

let cumulative = 0;
for (const row of TT.ROWS) {
    const wiki = WIKI[row.tier];
    const src = T.TIERS[row.tier];
    assert.ok(wiki, 'wiki row exists for Tier ' + row.tier);
    assert.strictEqual(row.points, wiki[0], 'Tier ' + row.tier + ' points match the wiki');
    assert.strictEqual(row.suppliesBonus, wiki[1], 'Tier ' + row.tier + ' supplies bonus matches the wiki');
    assert.strictEqual(row.tierPointsBonus, wiki[2], 'Tier ' + row.tier + ' Tier Points bonus matches the wiki');
    assert.strictEqual(row.pack, wiki[3], 'Tier ' + row.tier + ' supply pack matches the wiki');
    assert.strictEqual(row.gear, wiki[4], 'Tier ' + row.tier + ' gear unlock matches the requested milestone list');
    assert.strictEqual(src.points, row.points, 'table points stay aligned with WWWildlandsTier.TIERS');
    assert.strictEqual(src.supplies, row.suppliesBonus);
    assert.strictEqual(src.tierPoints, row.tierPointsBonus);
    cumulative += row.points;
    assert.strictEqual(row.cumulative, cumulative, 'Tier ' + row.tier + ' cumulative points add up');
    assert.strictEqual(row.prestige, row.tier === 50 ? 3000 : 300, 'Tier ' + row.tier + ' prestige credits');
    if (row.tier > 1) {
        assert.strictEqual(row.next, row.tier - 1);
        assert.strictEqual(row.nextPoints, WIKI[row.tier - 1][0], 'next-tier points for Tier ' + row.tier);
    } else {
        assert.strictEqual(row.next, null);
        assert.strictEqual(row.nextPoints, 0);
    }
}

assert.strictEqual(TT.rowFor(47).nextPoints, 1750, 'Tier 47 working toward 46 needs 1,750');
assert.ok(TT.nextReward(47).reward.includes('300 Prestige Credits'));
assert.ok(TT.nextReward(47).reward.includes('Supply Pack (+1,000 resources)'));
assert.strictEqual(TT.rowFor(45).nextPoints, 2750, 'Tier 45 working toward 44 needs 2,750');
assert.ok(TT.nextReward(45).reward.includes('Supply Pack (+1,250 resources)'));
assert.strictEqual(T.bonusesFor(48).supplies, 10);
assert.strictEqual(T.bonusesFor(48).tierPoints, 30);
assert.strictEqual(T.bonusesFor(46).supplies, 20);
assert.strictEqual(T.bonusesFor(46).tierPoints, 40);

assert.strictEqual(TT.GEAR[49], 'Jaws (Mask Accessory)');
assert.strictEqual(TT.GEAR[45], 'Wingnut (Headgear)');
assert.strictEqual(TT.GEAR[40], 'Desert Tech HTI BDC (Sniper Rifle)');
assert.strictEqual(TT.GEAR[35], 'Red Shemagh (Mask Accessory)');
assert.strictEqual(TT.GEAR[30], 'Old Glory (Tattoo)');
assert.strictEqual(TT.GEAR[25], 'Galea (Face Paint)');
assert.strictEqual(TT.GEAR[20], 'Wolf Skin (Weapon Paint)');
assert.strictEqual(TT.GEAR[15], 'Operator Mask / Bandana');
assert.strictEqual(TT.GEAR[10], '1%er (Tattoo)');
assert.strictEqual(TT.GEAR[5], 'LVOA-C Bad News (Assault Rifle)');
assert.strictEqual(TT.GEAR[1], 'Grey Python (Weapon Paint)');

assert.strictEqual(TT.difficultyFor(50).label, 'No lock');
assert.strictEqual(TT.difficultyFor(46).label, 'No lock');
assert.strictEqual(TT.difficultyFor(45).label, 'Regular');
assert.strictEqual(TT.difficultyFor(41).label, 'Regular');
assert.strictEqual(TT.difficultyFor(40).label, 'Advanced');
assert.strictEqual(TT.difficultyFor(36).label, 'Advanced');
assert.strictEqual(TT.difficultyFor(35).label, 'Extreme');
assert.strictEqual(TT.difficultyFor(35).radarClouds, false);
assert.strictEqual(TT.difficultyFor(1).label, 'Extreme');
assert.ok(TT.lockoutFor(45).note.includes('Regular'));
assert.ok(TT.lockoutFor(40).note.includes('Advanced'));
assert.ok(TT.lockoutFor(35).note.includes('Extreme') && TT.lockoutFor(35).note.includes('radar clouds disabled'));
assert.strictEqual(TT.rowFor(45).lockout.includes('Regular'), true);
assert.strictEqual(TT.rowFor(40).lockout.includes('Advanced'), true);
assert.strictEqual(TT.rowFor(35).radarClouds, false);

const miles = TT.filteredRows('milestones').map(r => r.tier);
assert.deepStrictEqual(miles, [50, 49, 45, 40, 35, 30, 25, 20, 15, 10, 5, 1]);
assert.ok(TT.filteredRows('milestones', 48).some(r => r.tier === 48), 'milestone filter keeps the current supply-only Tier visible');
assert.strictEqual(TT.nextMilestone(47).tier, 45);
assert.strictEqual(TT.nextMilestone(45).gear, 'Desert Tech HTI BDC (Sniper Rifle)');
assert.strictEqual(TT.nextMilestone(1), null);

const closed = TT.panelHtml({ level: 30, tier_one: true, tier: 45, tier_points: 100 });
assert.ok(closed.includes('section-collapsed'), 'progression table starts collapsed');
assert.ok(closed.includes('aria-expanded="false"'), 'collapsed toggle is announced closed');
assert.ok(closed.includes('hidden'), 'collapsed body stays hidden on page load');
assert.ok(!closed.includes('<table'), 'collapsed panel does not build the 50-row table yet');
assert.ok(!closed.includes('wl-tier-prog-row'), 'collapsed panel does not emit tier rows');

const open = TT.panelHtml({ level: 30, tier_one: true, tier: 45, tier_points: 100 }, { open: true, filter: 'all' });
assert.ok(open.includes('aria-expanded="true"'));
assert.strictEqual((open.match(/wl-tier-prog-row/g) || []).length, 50, 'expanded table lists all 50 tiers');
assert.ok(open.includes('data-tier="45"') && open.includes('is-current'), 'current Tier is highlighted');
assert.ok(open.includes('data-tier="50"') && open.includes('is-cleared'), 'tiers from 50 down to current are marked cleared');
assert.ok(open.includes('wl-tier-prog-card'), 'phone layout includes compact tier cards');
assert.ok(open.includes('Next milestone: Tier 40'), 'next milestone unlock is shown');
assert.ok(open.includes('All 50 Tiers') && open.includes('Gear &amp; Difficulty Milestones'));
assert.ok(open.includes('Jaws (Mask Accessory)') && open.includes('Grey Python (Weapon Paint)'));
assert.ok(open.includes('radar clouds disabled'));
assert.ok(open.includes('3,000 Prestige Credits'));
assert.ok(open.includes('Supply Pack (+1,000 resources)'));

const mileHtml = TT.tableHtml({ level: 30, tier_one: true, tier: 45 }, 'milestones');
assert.strictEqual((mileHtml.match(/wl-tier-prog-row/g) || []).length, 12, 'milestone filter keeps gear and difficulty rows');
assert.ok(!mileHtml.includes('data-tier="48"'), 'milestone filter hides supply-only tiers');

assert.ok(allHtml.includes('wildlands-tier-table.js?v=20270101b'), 'tracker loads the progression table helper');
assert.ok(allHtml.includes('wildlands-tier.js?v=20270101b'), 'existing Tier One helper stays loaded');
assert.ok(tableJs.includes('section-collapsed'), 'table helper marks the panel collapsed by default');
assert.ok(tableJs.includes('overflow-x:auto'), 'desktop table container can scroll horizontally');
assert.ok(tableJs.includes('max-width:640px'), 'phone layout stays inside the viewport');
assert.ok(tableJs.includes('scheduleMount'), 'panel mounts after the Tier One box is inserted');
assert.ok(tableJs.includes('wl-tier-prog-cards'), 'phone layout uses compact cards instead of a wide table');

console.log('wildlands tier table ok:', TT.ROWS.length, 'tiers');
