// node scripts/coord-search.test.js
// Coordinate parse + proximity rank for the tracker search bar.
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const CS = require('../games/coord-search.js');

const wild = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'public', 'games', 'wildlands.json'), 'utf8'));

function allItems(data) {
    const out = [];
    const groups = data.collectibles || {};
    for (const [gk, g] of Object.entries(groups)) {
        const arr = g && g.items ? (Array.isArray(g.items) ? g.items : Object.values(g.items)) : [];
        for (const it of arr) if (it && it.id) out.push(Object.assign({ group: gk }, it));
    }
    return out;
}

const items = allItems(wild);
const idsBefore = items.map((it) => it.id).sort();

// Every item whose location/guide lists a geographic pair has numeric lat/long.
const pinRe = /(-?\d+\.\d+)\s*,\s*(-?\d+\.\d+)/;
let missing = 0, withCoords = 0;
for (const it of items) {
    const text = [it.location, it.guide].filter(Boolean).join(' ');
    const m = text.match(pinRe);
    if (!m) continue;
    const lat = Number(m[1]), lng = Number(m[2]);
    if (Math.abs(lat) > 90 || Math.abs(lng) > 180) continue;
    withCoords++;
    assert.strictEqual(typeof it.lat, 'number', `${it.id} missing numeric lat`);
    assert.strictEqual(typeof it.long, 'number', `${it.id} missing numeric long`);
    assert.ok(Math.abs(it.lat - lat) < 1e-6, `${it.id} lat ${it.lat} != ${lat}`);
    assert.ok(Math.abs(it.long - lng) < 1e-6, `${it.id} long ${it.long} != ${lng}`);
}
assert.ok(withCoords >= 800, 'expected Wildlands items with coordinates');
assert.strictEqual(missing, 0);

// Item ids are unchanged from the live tracker keys used for saved progress.
const idsAfter = allItems(wild).map((it) => it.id).sort();
assert.deepStrictEqual(idsAfter, idsBefore);
assert.ok(idsAfter.includes('sp_monte_puncu_01'));
assert.ok(idsAfter.includes('in_monte_puncu_01'));

const bounds = CS.boundsOf(items);
assert.ok(bounds && bounds.n >= 800);

function parse(q) { return CS.parseSearchQuery(q, bounds); }

assert.deepStrictEqual(parse('-14.4811 -61.9255'), { lat: -14.4811, long: -61.9255 });
assert.deepStrictEqual(parse('-14.4811, -61.9255'), { lat: -14.4811, long: -61.9255 });
assert.deepStrictEqual(parse('-14.4811 / -61.9255'), { lat: -14.4811, long: -61.9255 });
assert.deepStrictEqual(parse('lat -14.4811 long -61.9255'), { lat: -14.4811, long: -61.9255 });
assert.deepStrictEqual(parse('Lat/Long -14.4811, -61.9255'), { lat: -14.4811, long: -61.9255 });
assert.deepStrictEqual(parse('long -61.9255 lat -14.4811'), { lat: -14.4811, long: -61.9255 });
assert.deepStrictEqual(parse('-61.9255 -14.4811'), { lat: -14.4811, long: -61.9255 });
assert.deepStrictEqual(parse('−14.4811, −61.9255'), { lat: -14.4811, long: -61.9255 });

assert.strictEqual(parse('SP-MPU-01'), null);
assert.strictEqual(parse('skill point #3'), null);
assert.strictEqual(parse('libertad #4'), null);
assert.strictEqual(parse('monte puncu'), null);
assert.strictEqual(parse('-14.4811'), null);
assert.strictEqual(parse('intel cache'), null);

const q = parse('-14.4811 -61.9255');
const ranked = CS.rankNearby(q, items);
assert.ok(ranked.length >= 2, 'expected nearby Wildlands hits');
assert.strictEqual(ranked[0].item.code, 'SP-MPU-01');
assert.strictEqual(ranked[0].item.id, 'sp_monte_puncu_01');
const codes = ranked.map((r) => r.item.code);
assert.ok(codes.includes('IN-MPU-01'), 'IN-MPU-01 should be in the nearby set');
assert.ok(ranked[0].km < ranked.find((r) => r.item.code === 'IN-MPU-01').km);

const commaRanked = CS.rankNearby(parse('-14.4811, -61.9255'), items);
assert.strictEqual(commaRanked[0].item.code, 'SP-MPU-01');

const fromText = CS.itemCoords({ location: 'At Experimental Farm 01 · 📍 -14.501, -61.9223' });
assert.deepStrictEqual(fromText, { lat: -14.501, long: -61.9223 });
const fromGuide = CS.itemCoords({ guide: 'White ! intel cache. 📍 Lat/Long -14.4892, -61.9548.' });
assert.deepStrictEqual(fromGuide, { lat: -14.4892, long: -61.9548 });

function typeDigits(seq) {
    let v = '';
    const steps = [];
    for (const ch of seq) {
        const typed = v + ch;
        v = CS.formatWildlandsSearchInput(typed, { inputType: 'insertText', prevValue: v });
        steps.push(v);
    }
    return { value: v, steps };
}
function backspace(v) {
    const next = v.slice(0, -1);
    return CS.formatWildlandsSearchInput(next, { inputType: 'deleteContentBackward', prevValue: v });
}

const typed4 = typeDigits('164989629937');
assert.strictEqual(typed4.steps[0], '-1');
assert.strictEqual(typed4.steps[1], '-16.');
assert.strictEqual(typed4.steps[2], '-16.4');
assert.strictEqual(typed4.steps[5], '-16.4989, -');
assert.strictEqual(typed4.steps[6], '-16.4989, -6');
assert.strictEqual(typed4.steps[7], '-16.4989, -62.');
assert.strictEqual(typed4.value, '-16.4989, -62.9937');

const typedLatOnly = typeDigits('148519');
assert.strictEqual(typedLatOnly.steps[5], '-14.8519, -');
assert.strictEqual(CS.formatWildlandsSearchInput('148519', { inputType: 'insertFromPaste' }), '-14.8519, -');

const typedPair = typeDigits('148519 648621');
assert.strictEqual(typedPair.value, '-14.8519, -64.8621');

const typedSpace4 = typeDigits('164989 629937');
assert.strictEqual(typedSpace4.value, '-16.4989, -62.9937');

const typed3 = typeDigits('16498 62993');
assert.ok(typed3.steps.includes('-16.498, -'), 'space after 3-decimal lat inserts ", -"');
assert.strictEqual(typed3.value, '-16.498, -62.993');

assert.strictEqual(CS.formatWildlandsSearchInput('164989', { inputType: 'insertText' }), '-16.4989, -');
assert.strictEqual(CS.formatWildlandsSearchInput('16498', { inputType: 'insertText' }), '-16.498');

// Backspace must not trap on an auto-inserted "." or ", -", and the field can clear to "".
let cleared = '-16.4989, -62.9937';
const seen = [];
while (cleared) {
    cleared = backspace(cleared);
    seen.push(cleared);
    assert.ok(seen.length < 40, 'backspace should reach empty');
}
assert.strictEqual(cleared, '');
assert.ok(seen.includes('-16.4989, -62.9'), 'long keeps remaining decimal digits while deleting');
assert.ok(seen.includes('-16.4989, -62'), 'deleting the last long decimal does not re-append "."');
assert.ok(seen.includes('-16.4989'), 'deleting longitude does not re-append ", -"');
assert.ok(seen.includes('-16'), 'deleting the last lat decimal does not re-append "."');
assert.ok(!seen.includes('-16.4989, -'), 'backspace from lat-only does not restore ", -"');

assert.strictEqual(CS.formatWildlandsSearchInput('', { inputType: 'deleteContentBackward', prevValue: '-' }), '');
assert.strictEqual(CS.formatWildlandsSearchInput('-16', { inputType: 'deleteContentBackward', prevValue: '-16.' }), '-16');
assert.strictEqual(CS.formatWildlandsSearchInput('-16.4989', { inputType: 'deleteContentBackward', prevValue: '-16.4989, -' }), '-16.4989');

assert.strictEqual(CS.formatWildlandsSearchInput('-16.4989, -62.9937', { inputType: 'insertFromPaste' }), '-16.4989, -62.9937');
assert.strictEqual(CS.formatWildlandsSearchInput('16.4989, 62.9937', { inputType: 'insertFromPaste' }), '-16.4989, -62.9937');
assert.strictEqual(CS.formatWildlandsSearchInput('164989 629937', { inputType: 'insertFromPaste' }), '-16.4989, -62.9937');
assert.strictEqual(CS.formatWildlandsSearchInput('164989629937', { inputType: 'insertFromPaste' }), '-16.4989, -62.9937');
assert.strictEqual(CS.formatWildlandsSearchInput('16498 62993', { inputType: 'insertFromPaste' }), '-16.498, -62.993');
assert.strictEqual(CS.formatWildlandsSearchInput('148519 648621', { inputType: 'insertFromPaste' }), '-14.8519, -64.8621');

['Villa Verde', 'KF-VVE-04', 'KF-PNV-03', 'AC-SMT-01', 'Folded', 'Muzzle', 'ACR', 'SP-MPU-01', 'lat -14.4811 long -61.9255'].forEach((q) => {
    assert.strictEqual(CS.formatWildlandsSearchInput(q, { inputType: 'insertText' }), q, `leave text/code search untouched: ${q}`);
    assert.strictEqual(CS.formatWildlandsSearchInput(q, { inputType: 'insertFromPaste' }), q);
});
assert.strictEqual(parse('SP-MPU-01'), null);
assert.strictEqual(parse('Villa Verde'), null);
assert.strictEqual(parse('Folded'), null);
assert.strictEqual(parse('AC-SMT-01'), null);
assert.strictEqual(parse('KF-PNV-03'), null);
assert.strictEqual(parse('Muzzle'), null);
assert.strictEqual(parse('ACR'), null);

assert.strictEqual(CS.caretAfterCoordDigits('-16.4989', 6), 8);
assert.strictEqual(CS.caretAfterCoordDigits('-16.4989, -62.9937', 12), 18);
assert.strictEqual(CS.coordCaretAfterFormat('164989', '-16.4989, -', 6), '-16.4989, -'.length);
assert.strictEqual(CS.coordCaretAfterFormat('-16.4989', '-16.4989', 4), 3);

const pasted = CS.rankNearby(parse('164989 629937'), items);
assert.ok(pasted.length >= 1, 'pasted digit coords run proximity search');
const threeDec = CS.rankNearby(parse('-14.403, -61.6573'), items);
assert.ok(threeDec.some((r) => r.item.id === 'ac_monte_puncu_02'), '3-decimal coords find Digital Scope');
assert.ok(!items.some((it) => String(it.id).startsWith('part_scope_')), 'Gunsmith scope duplicates are gone');
assert.ok(!wild.collectibles.gunsmith_scopes, 'Gunsmith Scopes category removed');

// Compass: southern/western hemisphere bearings stay geographically correct.
const bolivia = { lat: -15.7318, long: -64.6113 };
assert.strictEqual(CS.compass8(CS.bearingDeg(bolivia, { lat: -15.7274, long: -64.6113 })), 'N');
assert.strictEqual(CS.compass8(CS.bearingDeg(bolivia, { lat: -15.7360, long: -64.6113 })), 'S');
assert.strictEqual(CS.compass8(CS.bearingDeg(bolivia, { lat: -15.7318, long: -64.6071 })), 'E');
assert.strictEqual(CS.compass8(CS.bearingDeg(bolivia, { lat: -15.7318, long: -64.6160 })), 'W');
assert.strictEqual(CS.compass8(CS.bearingDeg(bolivia, { lat: -15.7274, long: -64.6071 })), 'NE');
assert.strictEqual(CS.compass8(CS.bearingDeg(bolivia, { lat: -15.7360, long: -64.6071 })), 'SE');
assert.strictEqual(CS.compass8(CS.bearingDeg(bolivia, { lat: -15.7360, long: -64.6160 })), 'SW');
assert.strictEqual(CS.compass8(CS.bearingDeg(bolivia, { lat: -15.7274, long: -64.6160 })), 'NW');
assert.ok(CS.bearingDeg(bolivia, { lat: -15.7274, long: -64.6113 }) < 1 || CS.bearingDeg(bolivia, { lat: -15.7274, long: -64.6113 }) > 359);
assert.ok(Math.abs(CS.bearingDeg(bolivia, { lat: -15.7318, long: -64.6071 }) - 90) < 1);

const shot = CS.rankNearby(CS.parseSearchQuery('-15.7318, -64.6113', bounds), items);
assert.strictEqual(shot.length, 4, 'screenshot query finds 4 nearby collectibles');
assert.deepStrictEqual(shot.map((r) => r.item.code), ['KF-SMT-10', 'SP-SMT-02', 'KF-SMT-05', 'MI-SMT-03']);
assert.ok(shot[0].km < shot[1].km && shot[1].km < shot[2].km && shot[2].km < shot[3].km, 'nearby list is closest-first');
assert.strictEqual(CS.formatKm(shot[0].km), '687 m');
assert.strictEqual(shot[0].dir, 'NW');
assert.strictEqual(shot[1].dir, 'NW');
assert.strictEqual(shot[2].dir, 'S');
assert.strictEqual(shot[3].dir, 'N');
assert.strictEqual(CS.formatNearby(shot[0].km, shot[0].dir), '687 m NW');
assert.strictEqual(shot[0].item.id, 'ksf_san_mateo_10');
assert.strictEqual(shot[1].item.id, 'sp_san_mateo_02');
assert.strictEqual(shot[3].item.id, 'mi_san_mateo_03');

const uni = fs.readFileSync(path.join(__dirname, '..', 'games', 'Universal.js'), 'utf8');
const allHtml = fs.readFileSync(path.join(__dirname, '..', 'games', 'all.html'), 'utf8');
assert.ok(uni.includes('formatWildlandsSearchInput'), 'Wildlands search formats digit coords');
assert.ok(uni.includes('id="universalSearchInput"'), 'tracker still has the main search box');
assert.ok(uni.includes('coordNearbySection'), 'coord search lists nearby cards closest-first in one section');
assert.ok(uni.includes('nearbyDistanceLabel'), 'nearby badges include compass direction');
assert.ok(uni.includes('nearbyCategoryChipHtml'), 'nearby cards keep a category label');
assert.ok(uni.includes('#${i + 1} · ${dist}'), 'nearby badges keep rank, distance, and direction');
assert.ok(allHtml.includes('Universal.js?v=20270101j'), 'cache-bust Universal.js after the category cube grid');
assert.ok(allHtml.includes('coord-search.js?v=20261227b'), 'cache-bust coord-search.js after compass direction');
assert.ok(!uni.includes('if (closest) closest.c.scrollIntoView({ behavior: \'smooth\', block: \'center\' })'), 'coord search does not scroll the nearby card over the map');
assert.ok(uni.includes('function wmScrollMapIntoView()'), 'coord search and View on map share a map-into-view helper');
assert.ok(uni.includes('wmFocus(g, id)'), 'coord search focuses the closest matched pin on the world map');
assert.ok(uni.includes('wmScrollMapIntoView()'), 'View on map scrolls the map container below the sticky search bar');
assert.ok(uni.includes('function wmStickyClearance()'), 'map scroll accounts for the sticky header and search bar');
assert.ok(uni.includes('function wmKeepPinClear(pin)'), 'focused pin is panned clear of the legend and popup');
assert.ok(uni.includes('function wmEnsureMapScrollRoom()'), 'bottom map can scroll fully under the sticky search bar');
assert.ok(uni.includes('function wmRevealFocusedPin(pin)'), 'coord search rechecks pin visibility after the page scrolls to the bottom map');
assert.ok(uni.includes('wmStickyClearance() + 8'), 'focused pin stays below the sticky search bar');
assert.ok(uni.includes('container.innerHTML = searchBar + storySection + cubeLeadHtml + pinnedHtml + html + openPanelsHtml + worldMapHtml(data);'), 'Wildlands map renders after the checklist sections');
assert.ok(uni.includes('uni-search-tools-toggle'), 'phone search bar has a compact Tools toggle');
assert.ok(uni.includes('body.ww-search-focus .uni-search-tools'), 'focused phone search hides the bulky tools row');
assert.ok(uni.includes('function syncTrackerStickyTop()'), 'sticky search follows the real tracker header height');

console.log(`coord-search ok: ${ranked.length} nearby, closest ${ranked[0].item.code} (${CS.formatKm(ranked[0].km)})`);
