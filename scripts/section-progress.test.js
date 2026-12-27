// node scripts/section-progress.test.js
// Collapsible tracker headers show found/total next to the dropdown, without a duplicated (total) title.
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const uni = fs.readFileSync(path.join(root, 'games', 'Universal.js'), 'utf8');
const allHtml = fs.readFileSync(path.join(root, 'games', 'all.html'), 'utf8');
const sw = fs.readFileSync(path.join(root, 'sw.js'), 'utf8');

assert.ok(uni.includes('function categoryHeaderHtml(titleHtml)'), 'shared header helper exists');
assert.ok(uni.includes('<span class="sec-progress"></span><span>▾</span>'), 'found/total sits next to the dropdown arrow');
assert.ok(uni.includes("badge.innerText = total ? `${done}/${total}` : '';"), 'headers update to found/total');
assert.ok(uni.includes("badge.classList.toggle('is-complete', total > 0 && done === total);"), 'complete folders highlight when found equals total');
assert.ok(uni.includes("let badge = header.querySelector(':scope > .sec-progress');"), 'every collapsible header gets a progress badge');
assert.ok(!uni.includes('🗂️ ${escapeHtml(humanize(cKey))} (${items.length})'), 'collectible titles no longer duplicate the total');
assert.ok(!uni.includes('📌 ${escapeHtml(humanize(cKey))} (${items.length})'), 'pinned titles no longer duplicate the total');
assert.ok(!uni.includes('Story Operations & Quests (${rawMissions.length})'), 'mission titles no longer duplicate the total');
assert.ok(!uni.includes('Trophies & Achievements (${trophyEntries.length})'), 'trophy titles no longer duplicate the total');
assert.ok(!uni.includes('${escapeHtml(label)} (${Object.keys(grp.items).length})'), 'region subfolders no longer duplicate the total');
assert.ok(!uni.includes('${escapeHtml(sf)} (${total})'), 'nested subfolders no longer duplicate the total');
assert.ok(uni.includes('.sec-progress.is-complete'), 'complete progress badge has a high-contrast style');
assert.ok(allHtml.includes('.sec-progress.is-complete'), 'all.html styles the complete progress badge');
assert.ok(allHtml.includes('Universal.js?v=20261227k'), 'cache-bust Universal.js after Wildlands high-res map tiles');
assert.ok(sw.includes("CACHE_NAME = 'ww-shell-v17'"), 'bump service worker cache after Wildlands high-res map tiles');
assert.ok(uni.includes('.wm-count { margin-left: auto; flex: 0 0 auto;'), 'map counter contrast fix from main is preserved');
assert.ok(uni.includes('.wm-meter { flex: 1 1 120px;'), 'wallet meters keep the renamed progress class');

console.log('section progress ok');
