// node scripts/category-cube-grid.test.js
// Collapsed tracker categories render as cube tiles; opening one spans the full grid.
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const root = path.join(__dirname, '..');
const uni = fs.readFileSync(path.join(root, 'games', 'Universal.js'), 'utf8');
const allHtml = fs.readFileSync(path.join(root, 'games', 'all.html'), 'utf8');
const sw = fs.readFileSync(path.join(root, 'sw.js'), 'utf8');
const wild = JSON.parse(fs.readFileSync(path.join(root, 'public', 'games', 'wildlands.json'), 'utf8'));

assert.ok(uni.includes('function wrapCategoryCubeGrid(container)'), 'tracker wraps categories in a cube grid');
assert.ok(uni.includes("grid.className = 'cat-cube-grid'"), 'cube grid class is applied after render');
assert.ok(uni.includes('.cat-cube-grid > .category-section.section-collapsed'), 'closed categories use the cube tile layout');
assert.ok(uni.includes('aspect-ratio: 1 / 1'), 'closed category tiles stay square-ish');
assert.ok(uni.includes('grid-template-columns: 1fr') && uni.includes('justify-items: center'), 'cube contents stay centered in the tile');
assert.ok(uni.includes('.cat-cube-grid > .category-section:not(.section-collapsed) { grid-column: 1 / -1; }'), 'open categories span the full grid width');
assert.ok(uni.includes('grid-template-columns: repeat(2, minmax(0, 1fr))'), 'phones show two cube columns');
assert.ok(uni.includes('@media (min-width: 700px)') && uni.includes('repeat(3, minmax(0, 1fr))'), 'tablets show three cube columns');
assert.ok(uni.includes('@media (min-width: 980px)') && uni.includes('repeat(4, minmax(0, 1fr))'), 'wide tablets show four cube columns');
assert.ok(uni.includes('@media (min-width: 1280px)') && uni.includes('repeat(5, minmax(0, 1fr))'), 'desktops show five cube columns');
assert.ok(uni.includes("if (ch.classList && ch.classList.contains('uni-search-wrap')) return;"), 'search bar stays outside the cube grid so sticky search still works');
assert.ok(uni.includes('.cat-cube-grid .category-section .category-section'), 'nested folders keep the normal full-width header');
assert.ok(uni.includes("sec.classList.contains('wl-sm-group')"), 'Story Missions province folders keep their own header layout');
assert.ok(uni.includes('function decorateCategoryIcons(root)'), 'headers get a category icon');
assert.ok(uni.includes('kingslayer_file.png'), 'Kingslayer Files cubes use the in-game file icon');
assert.ok(uni.includes('weapon_case.png'), 'Weapons cubes use the weapon case icon');
assert.ok(uni.includes('accessory_case.png'), 'Accessory Cases cubes use the accessory case icon');
assert.ok(uni.includes('bonus_medal.png'), 'Bonus Medal cubes use the bonus medal icon');
assert.ok(uni.includes('skill_point.png'), 'Skill Point cubes use the skill point icon');
assert.ok(uni.includes('intel_minor.png') && uni.includes('intel_major.png'), 'Intel cubes use the intel file icons');
assert.ok(uni.includes('skill_weapon.svg') && uni.includes('skill_drone.svg') && uni.includes('skill_item.svg'), 'skill tree cubes use distinct skill icons');
assert.ok(uni.includes('icons/trophy.svg') && uni.includes('icons/controls.svg') && uni.includes('icons/map.svg'), 'Trophies, Controls, and Map cubes use matching icons');
assert.ok(uni.includes('storySection + cubeLeadHtml + pinnedHtml + html + openPanelsHtml + worldMapHtml(data)'), 'collapsed cube categories stay together and the map stays at the bottom');
assert.ok(uni.includes('mapSec.classList.remove(\'section-collapsed\')'), 'search expands the Interactive Map when there are matches');
assert.ok(uni.includes('data-cat-key="${escapeHtml(cKey)}"'), 'collectible sections remember their category key');
assert.ok(!uni.includes('🗂️ ${escapeHtml(humanize(cKey))}'), 'collectible headers no longer use the generic folder emoji');
assert.ok(uni.includes("querySelectorAll('.category-section').forEach(s => s.classList.remove('section-collapsed'))"), 'Expand all still opens every category');
assert.ok(uni.includes("querySelectorAll('.category-section').forEach(s => s.classList.add('section-collapsed'))"), 'Collapse all still closes every category');
assert.ok(uni.includes('if (hasMatch) s.classList.remove(\'section-collapsed\')'), 'search still expands matching categories');
assert.ok(allHtml.includes('Universal.js?v=20270101j'), 'cache-bust Universal.js after the category cube grid');
assert.ok(sw.includes("CACHE_NAME = 'ww-shell-v33'"), 'service worker cache bumped after the category cube grid');
assert.ok(fs.existsSync(path.join(root, 'Images', 'wildlands', 'icons', 'kingslayer_file.png')), 'Kingslayer Files icon asset exists');
assert.ok(fs.existsSync(path.join(root, 'Images', 'wildlands', 'icons', 'weapon_case.png')), 'Weapons icon asset exists');
assert.ok(fs.existsSync(path.join(root, 'Images', 'wildlands', 'icons', 'accessory_case.png')), 'Accessory Cases icon asset exists');
assert.ok(fs.existsSync(path.join(root, 'Images', 'wildlands', 'icons', 'bonus_medal.png')), 'Bonus Medal icon asset exists');
assert.ok(fs.existsSync(path.join(root, 'Images', 'wildlands', 'icons', 'intel_minor.png')), 'Intel icon asset exists');
assert.ok(fs.existsSync(path.join(root, 'Images', 'wildlands', 'icons', 'skill_drone.svg')), 'Drone Skills icon asset exists');
assert.ok(fs.existsSync(path.join(root, 'Images', 'wildlands', 'icons', 'trophy.svg')), 'Trophies icon asset exists');
assert.ok(fs.existsSync(path.join(root, 'Images', 'wildlands', 'icons', 'controls.svg')), 'Controls icon asset exists');
assert.ok(fs.existsSync(path.join(root, 'Images', 'wildlands', 'icons', 'map.svg')), 'Map icon asset exists');

const start = uni.indexOf('const WL_CATEGORY_ICONS');
const end = uni.indexOf('function categoryIconMarkup');
assert.ok(start > 0 && end > start, 'icon helpers can be evaluated');
const ctx = {
    URL,
    isWildlandsTracker: () => true,
    wmSiteRoot: () => 'https://example.test/',
    stripCollectibleEmoji: (label) => String(label || '').replace(/^[^\p{L}\p{N}]+/u, '').trim()
};
vm.createContext(ctx);
vm.runInContext(uni.slice(start, end) + '\nthis.categoryIconSrc = categoryIconSrc; this.inferCategoryKey = inferCategoryKey; this.categoryFallbackEmoji = categoryFallbackEmoji;', ctx);

assert.ok(ctx.categoryIconSrc('kingslayer_files', wild).includes('kingslayer_file.png'), 'Kingslayer Files resolve to the file icon');
assert.ok(ctx.categoryIconSrc('accessory_cases', wild).includes('accessory_case.png'), 'Accessory Cases resolve to the case icon');
assert.ok(ctx.categoryIconSrc('bonus_medal_locations', wild).includes('bonus_medal.png'), 'Bonus Medals resolve to the medal icon');
assert.ok(ctx.categoryIconSrc('intel', wild).includes('intel_minor.png'), 'Intel resolves to the minor intel icon');
assert.ok(ctx.categoryIconSrc('major_intel', wild).includes('intel_major.png'), 'Major Intel resolves to the major intel icon');
assert.ok(ctx.categoryIconSrc('drone_skills', wild).includes('skill_drone.svg'), 'Drone Skills resolve to the drone skill icon');
assert.ok(ctx.categoryIconSrc('weapon_skills', wild).includes('skill_weapon.svg'), 'Weapon Skills resolve to the weapon skill icon');
assert.ok(ctx.categoryIconSrc('trophies', wild).includes('trophy.svg'), 'Trophies resolve to the trophy icon');
assert.ok(ctx.categoryIconSrc('controls', wild).includes('controls.svg'), 'Controls resolve to the controls icon');
assert.ok(ctx.categoryIconSrc('world_map', wild).includes('map.svg'), 'Interactive Map resolves to the map icon');
assert.ok(ctx.categoryIconSrc('dlc_weapons', wild).includes('weapon_case.png'), 'DLC Weapons resolve to the weapon case icon');
assert.ok(ctx.categoryIconSrc('gunsmith', wild).includes('weapon_case.png'), 'Gunsmith resolves to the weapon case icon');
assert.strictEqual(ctx.categoryFallbackEmoji('trophies', 'Trophies & Achievements'), '🏆');
assert.strictEqual(ctx.categoryFallbackEmoji('controls', 'Controls'), '🎮');
assert.strictEqual(ctx.categoryFallbackEmoji('', 'Unknown Pack'), '📦');

console.log('category cube grid ok');
