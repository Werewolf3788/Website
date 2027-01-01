// node scripts/wildlands-map-bottom.test.js
// Wildlands interactive map sits at the bottom of the tracker, and coord search
// still scrolls the focused pin clear of the sticky search bar.
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const root = path.join(__dirname, '..');
const uniPath = path.join(root, 'games', 'Universal.js');
const uni = fs.readFileSync(uniPath, 'utf8');
const allHtml = fs.readFileSync(path.join(root, 'games', 'all.html'), 'utf8');
const wild = JSON.parse(fs.readFileSync(path.join(root, 'public', 'games', 'wildlands.json'), 'utf8'));

execFileSync(process.execPath, ['--check', uniPath], { stdio: 'pipe' });

assert.ok(wild.world_map && wild.world_map.image_url, 'Wildlands still has an interactive world map');
assert.ok(uni.includes('id="worldMapSection"'), 'tracker still renders the Interactive Map section');
assert.ok(uni.includes("categoryHeaderHtml('🗺️ Interactive Map')"), 'map section keeps the Interactive Map heading');

const render = 'container.innerHTML = searchBar + storySection + cubeLeadHtml + pinnedHtml + html + openPanelsHtml + worldMapHtml(data);';
assert.ok(uni.includes(render), 'Wildlands tracker renders the map after Story Missions, Gunsmith, and checklist sections');
assert.ok(!uni.includes('searchBar + storySection + worldMapHtml(data) + pinnedHtml + html'), 'map is no longer injected above the checklist');

const storyAt = uni.indexOf('WWWildlandsStoryMissions.sectionHtml');
const gunsmithAt = uni.indexOf('WWWildlandsGunsmith.sectionHtml');
const mapAt = uni.indexOf(render);
assert.ok(storyAt > 0 && gunsmithAt > 0 && mapAt > storyAt && mapAt > gunsmithAt, 'map HTML is assembled after Story Missions and Gunsmith helpers');

assert.ok(uni.includes('function wmEnsureMapScrollRoom()'), 'bottom map gets extra scroll room so it can sit under the sticky search');
assert.ok(uni.includes('id="wmScrollPad"') || uni.includes("pad.id = 'wmScrollPad'"), 'scroll pad is created under the map');
assert.ok(uni.includes('#wmScrollPad { height: 0; pointer-events: none; }'), 'scroll pad stays invisible');
assert.ok(uni.includes('function wmWhenScrollSettled(cb)'), 'pin visibility waits until the page finishes scrolling to the bottom map');
assert.ok(uni.includes('function wmRevealFocusedPin(pin)'), 'focused pin is rechecked after scrolling to the bottom map');
assert.ok(uni.includes('wmWhenScrollSettled(() => wmRevealFocusedPin(pin))'), 'View on map and coord search wait for the bottom-map scroll');
assert.ok(uni.includes('wmStickyClearance() + 8'), 'focused pin is kept below the sticky header and search bar');
assert.ok(uni.includes("document.getElementById('ww-bottom-nav')"), 'phone bottom nav is kept clear of the focused pin');
assert.ok(uni.includes('function wmScrollMapIntoView()'), 'coord search still scrolls the map into view');
assert.ok(uni.includes('function wmKeepPinClear(pin)'), 'focused pin is still panned clear of the legend and popup');
assert.ok(uni.includes('wmFocus(g, id)'), 'coord search still focuses the closest pin');
assert.ok(uni.includes('📍 View on map'), 'item cards still jump to the map');
assert.ok(uni.includes('wm-pin.unidad'), 'Unidad pins keep their purple ring');
assert.ok(uni.includes('class="loc-photo"'), 'spot photos still render on item cards');
assert.ok(uni.includes('setupWorldMap(data)'), 'zoom, pan, and pin clicks still bind after render');
assert.ok(allHtml.includes('Universal.js?v=20270101j'), 'cache-bust Universal.js after moving the Wildlands map to the bottom');
assert.ok(allHtml.includes('coord-search.js?v=20261227b'), 'coord search helper stays loaded');

console.log('wildlands map bottom ok');
