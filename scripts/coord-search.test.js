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
assert.deepStrictEqual(parse('-16.498, -62.993'), { lat: -16.498, long: -62.993 });
assert.deepStrictEqual(parse('-16.4989, -62.9937'), { lat: -16.4989, long: -62.9937 });
assert.deepStrictEqual(parse('-14.403, -61.6573'), { lat: -14.403, long: -61.6573 });
assert.deepStrictEqual(parse('164989629937'), { lat: -16.4989, long: -62.9937 });
assert.deepStrictEqual(parse('164989 629937'), { lat: -16.4989, long: -62.9937 });
assert.deepStrictEqual(parse('16498 62993'), { lat: -16.498, long: -62.993 });
assert.deepStrictEqual(parse('16.4989, 62.9937'), { lat: -16.4989, long: -62.9937 });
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

['Villa Verde', 'KF-VVE-04', 'Muzzle', 'ACR', 'SP-MPU-01', 'lat -14.4811 long -61.9255'].forEach((q) => {
    assert.strictEqual(CS.formatWildlandsSearchInput(q, { inputType: 'insertText' }), q, `leave text/code search untouched: ${q}`);
    assert.strictEqual(CS.formatWildlandsSearchInput(q, { inputType: 'insertFromPaste' }), q);
});
assert.strictEqual(parse('SP-MPU-01'), null);
assert.strictEqual(parse('Villa Verde'), null);
assert.strictEqual(parse('Muzzle'), null);
assert.strictEqual(parse('ACR'), null);

const pasted = CS.rankNearby(parse('164989 629937'), items);
assert.ok(pasted.length >= 1, 'pasted digit coords run proximity search');
const threeDec = CS.rankNearby(parse('-14.403, -61.6573'), items);
assert.ok(threeDec.some((r) => r.item.id === 'ac_monte_puncu_02'), '3-decimal coords find Digital Scope');

// 8-point compass, including southern/western hemisphere signs used in Bolivia.
const bolivia = { lat: -15.7318, long: -64.6113 };
assert.strictEqual(CS.compassFromTo(bolivia, { lat: -15.7274, long: -64.6113 }), 'N', '-15.7274 is north of -15.7318');
assert.strictEqual(CS.compassFromTo(bolivia, { lat: -15.7400, long: -64.6113 }), 'S');
assert.strictEqual(CS.compassFromTo(bolivia, { lat: -15.7318, long: -64.6071 }), 'E', '-64.6071 is east of -64.6113');
assert.strictEqual(CS.compassFromTo(bolivia, { lat: -15.7318, long: -64.6200 }), 'W');
assert.strictEqual(CS.compassFromTo(bolivia, { lat: -15.7274, long: -64.6071 }), 'NE');
assert.strictEqual(CS.compassFromTo(bolivia, { lat: -15.7274, long: -64.6158 }), 'NW');
assert.strictEqual(CS.compassFromTo(bolivia, { lat: -15.7400, long: -64.6071 }), 'SE');
assert.strictEqual(CS.compassFromTo(bolivia, { lat: -15.7400, long: -64.6200 }), 'SW');
assert.strictEqual(CS.compassFromTo(bolivia, bolivia), '', 'same point has no direction');
assert.ok(CS.bearingDeg(bolivia, { lat: -15.7274, long: -64.6113 }) < 1 || CS.bearingDeg(bolivia, { lat: -15.7274, long: -64.6113 }) > 359);
assert.strictEqual(CS.compass8(0), 'N');
assert.strictEqual(CS.compass8(22), 'N');
assert.strictEqual(CS.compass8(23), 'NE');
assert.strictEqual(CS.compass8(90), 'E');
assert.strictEqual(CS.compass8(180), 'S');
assert.strictEqual(CS.compass8(270), 'W');
assert.strictEqual(CS.compass8(315), 'NW');
assert.strictEqual(CS.compass8(359), 'N');
assert.strictEqual(CS.formatNearby(0.687, 'NW'), '687 m NW');
assert.strictEqual(CS.formatNearby(1.4, 'E'), '1.4 km E');

const smtQ = parse('-15.7318, -64.6113');
const smtRanked = CS.rankNearby(smtQ, items);
assert.strictEqual(smtRanked.length, 4, 'San Mateo screenshot query finds 4 nearby items');
assert.deepStrictEqual(smtRanked.map((r) => r.item.code), ['KF-SMT-10', 'SP-SMT-02', 'KF-SMT-05', 'MI-SMT-03']);
assert.strictEqual(smtRanked[0].item.id, 'ksf_san_mateo_10');
assert.strictEqual(CS.formatKm(smtRanked[0].km), '687 m');
assert.strictEqual(smtRanked[0].dir, 'NW');
assert.strictEqual(smtRanked[1].dir, 'NW');
assert.strictEqual(smtRanked[2].dir, 'S');
assert.strictEqual(smtRanked[3].dir, 'N');
assert.strictEqual(CS.formatNearby(smtRanked[0].km, smtRanked[0].dir), '687 m NW');
for (let i = 1; i < smtRanked.length; i++) {
    assert.ok(smtRanked[i - 1].km <= smtRanked[i].km, 'nearby hits stay closest-first');
}

const uni = fs.readFileSync(path.join(__dirname, '..', 'games', 'Universal.js'), 'utf8');
const allHtml = fs.readFileSync(path.join(__dirname, '..', 'games', 'all.html'), 'utf8');
const sw = fs.readFileSync(path.join(__dirname, '..', 'sw.js'), 'utf8');
assert.ok(uni.includes('formatWildlandsSearchInput'), 'Wildlands search formats digit coords');
assert.ok(uni.includes("id=\"universalSearchInput\""), 'tracker still has the main search box');
assert.ok(uni.includes('coordNearbySection'), 'coord search builds one nearby results list');
assert.ok(uni.includes('ensureCoordNearbySection'), 'nearby list is inserted for coordinate hits');
assert.ok(uni.includes('restoreCoordNearby'), 'cards return to category folders after coord search');
assert.ok(uni.includes('setCoordCategoryLabel'), 'nearby cards keep a category label');
assert.ok(uni.includes('formatNearby'), 'distance badges include compass direction');
assert.ok(uni.includes('#coordNearbyGrid { grid-template-columns: 1fr; }'), 'nearby hits stack closest-first in one column');
assert.ok(uni.includes('.coord-near[hidden]'), 'hidden distance badges stay off normal cards');
assert.ok(uni.includes("legacy_ids"), 'legacy_ids stay hydrated');
assert.ok(allHtml.includes('Universal.js?v=20261231a'), 'cache-bust Universal.js after Wildlands HUD k-input');
assert.ok(allHtml.includes('coord-search.js?v=20261227a'), 'cache-bust coord-search.js after nearby compass list');
assert.ok(sw.includes("ww-shell-v24"), 'service worker cache bumped for tablet refresh');
assert.ok(uni.includes('wmScrollMapIntoView'), 'coord search and View on map scroll the map below the sticky search');
assert.ok(uni.includes('wmFocus(g, id)'), 'coord search focuses the closest pin on the map');
const applyCoord = uni.slice(uni.indexOf('function applyCoordSearch'), uni.indexOf('function runUniversalSearch'));
assert.ok(applyCoord.includes('wmFocus(g, id)'), 'applyCoordSearch focuses the matched map pin');
assert.ok(applyCoord.includes('wmScrollMapIntoView'), 'applyCoordSearch keeps the world map in view');
assert.ok(applyCoord.indexOf('wmFocus(g, id)') < applyCoord.indexOf('nearby.scrollIntoView'), 'applyCoordSearch prefers the map over scrolling to the nearby list');

console.log(`coord-search ok: ${ranked.length} nearby, closest ${ranked[0].item.code} (${CS.formatKm(ranked[0].km)}); SMT ${smtRanked.map((r) => `${r.item.code} ${CS.formatNearby(r.km, r.dir)}`).join(', ')}`);
