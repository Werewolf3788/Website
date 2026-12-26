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
assert.deepStrictEqual(parse('-16.4989, -62.9937'), { lat: -16.4989, long: -62.9937 });
assert.deepStrictEqual(parse('-16.498, -62.993'), { lat: -16.498, long: -62.993 });
assert.deepStrictEqual(parse('-14.403, -61.6573'), { lat: -14.403, long: -61.6573 });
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

const threeDec = CS.rankNearby(parse('-14.403, -61.6573'), items);
assert.ok(threeDec.length >= 1, '3-decimal coords should proximity-search');
assert.ok(threeDec[0].km < 0.05, '3-decimal query should land on the matching item');

const fromText = CS.itemCoords({ location: 'At Experimental Farm 01 · 📍 -14.501, -61.9223' });
assert.deepStrictEqual(fromText, { lat: -14.501, long: -61.9223 });
const fromGuide = CS.itemCoords({ guide: 'White ! intel cache. 📍 Lat/Long -14.4892, -61.9548.' });
assert.deepStrictEqual(fromGuide, { lat: -14.4892, long: -61.9548 });

function typeCoord(seq) {
    let v = '';
    for (const ch of seq) {
        const prev = v;
        v += ch;
        v = CS.formatWildlandsCoordInput(v, { previousValue: prev, inputType: 'insertText' });
    }
    return v;
}
function backspaceCoord(value) {
    const prev = String(value);
    const next = prev.slice(0, -1);
    return CS.formatWildlandsCoordInput(next, { previousValue: prev, inputType: 'deleteContentBackward' });
}

assert.strictEqual(typeCoord('1'), '-1');
assert.strictEqual(typeCoord('16'), '-16.');
assert.strictEqual(typeCoord('164989'), '-16.4989');
assert.strictEqual(typeCoord('164989629937'), '-16.4989, -62.9937');
assert.strictEqual(typeCoord('164989 629937'), '-16.4989, -62.9937');
assert.strictEqual(typeCoord('16498 62993'), '-16.498, -62.993');
assert.strictEqual(typeCoord('16498,62993'), '-16.498, -62.993');

assert.strictEqual(CS.formatWildlandsCoordInput('-16.4989, -62.9937', { inputType: 'insertFromPaste' }), '-16.4989, -62.9937');
assert.strictEqual(CS.formatWildlandsCoordInput('16.4989, 62.9937', { inputType: 'insertFromPaste' }), '-16.4989, -62.9937');
assert.strictEqual(CS.formatWildlandsCoordInput('164989 629937', { inputType: 'insertFromPaste' }), '-16.4989, -62.9937');
assert.strictEqual(CS.formatWildlandsCoordInput('164989629937', { inputType: 'insertFromPaste' }), '-16.4989, -62.9937');
assert.strictEqual(CS.formatWildlandsCoordInput('16498 62993', { inputType: 'insertFromPaste' }), '-16.498, -62.993');
assert.deepStrictEqual(parse(CS.formatWildlandsCoordInput('164989 629937', { inputType: 'insertFromPaste' })), { lat: -16.4989, long: -62.9937 });
assert.deepStrictEqual(parse(CS.formatWildlandsCoordInput('16498 62993', { inputType: 'insertFromPaste' })), { lat: -16.498, long: -62.993 });

assert.strictEqual(CS.formatWildlandsCoordInput('Villa Verde'), 'Villa Verde');
assert.strictEqual(CS.formatWildlandsCoordInput('KF-VVE-04'), 'KF-VVE-04');
assert.strictEqual(CS.formatWildlandsCoordInput('Muzzle'), 'Muzzle');
assert.strictEqual(CS.formatWildlandsCoordInput('ACR'), 'ACR');
assert.strictEqual(CS.formatWildlandsCoordInput('SP-MPU-01'), 'SP-MPU-01');
assert.strictEqual(typeCoord('Villa Verde'), 'Villa Verde');
assert.strictEqual(typeCoord('KF-VVE-04'), 'KF-VVE-04');
assert.strictEqual(CS.formatWildlandsCoordInput('#4'), '#4');
assert.strictEqual(CS.formatWildlandsCoordInput('4'), '4');

let typed = typeCoord('164989');
assert.strictEqual(typed, '-16.4989');
typed = backspaceCoord(typed);
assert.strictEqual(typed, '-16.498');
typed = '-16.';
typed = backspaceCoord(typed);
assert.strictEqual(typed, '-16');
assert.notStrictEqual(CS.formatWildlandsCoordInput('-16', { previousValue: '-16.', inputType: 'deleteContentBackward' }), '-16.');
typed = '-16.4989, -';
typed = backspaceCoord(typed);
assert.strictEqual(typed, '-16.4989, ');
assert.ok(!typed.endsWith(', -'), 'backspace must not re-append ", -"');
assert.strictEqual(CS.formatWildlandsCoordInput('', { previousValue: '-', inputType: 'deleteContentBackward' }), '');
assert.strictEqual(CS.formatWildlandsCoordInput('', { previousValue: '-16.', deleting: true }), '');
assert.strictEqual(CS.formatWildlandsCoordInput('-16.4989, -62.9937'.slice(0, -1), { previousValue: '-16.4989, -62.9937' }), '-16.4989, -62.993');

assert.strictEqual(CS.caretAfterCoordDigits('-16.4989', 6), 8);
assert.strictEqual(CS.caretAfterCoordDigits('-16.4989, -62.9937', 12), 18);
assert.strictEqual(CS.coordCaretAfterFormat('-16.498 ', '-16.498, -', 8), '-16.498, -'.length);
assert.strictEqual(CS.formatWildlandsCoordInput('-16.498, -6', { inputType: 'insertText' }), '-16.498, -6');
assert.strictEqual(typeCoord('16498 62993'), '-16.498, -62.993');

console.log(`coord-search ok: ${ranked.length} nearby, closest ${ranked[0].item.code} (${CS.formatKm(ranked[0].km)})`);
