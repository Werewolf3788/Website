// node scripts/wildlands-story-missions.test.js
// Story mission catalog integrity, tactical metadata, platform-isolated completion keys, and UI rendering.
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const SM = require('../assets/wildlands-story-missions.js');

const root = path.join(__dirname, '..');
const wild = JSON.parse(fs.readFileSync(path.join(root, 'public', 'games', 'wildlands.json'), 'utf8'));
const cat = JSON.parse(fs.readFileSync(path.join(root, 'public', 'games', 'wildlands-story-missions.json'), 'utf8'));
const uni = fs.readFileSync(path.join(root, 'games', 'Universal.js'), 'utf8');
const smJs = fs.readFileSync(path.join(root, 'assets', 'wildlands-story-missions.js'), 'utf8');
const allHtml = fs.readFileSync(path.join(root, 'games', 'all.html'), 'utf8');
const sw = fs.readFileSync(path.join(root, 'sw.js'), 'utf8');

const provinceNames = [];
for (const it of wild.collectibles.kingslayer_files.items) {
    if (it.region && !provinceNames.includes(it.region)) provinceNames.push(it.region);
}
assert.strictEqual(provinceNames.length, 21, 'wildlands.json still lists 21 Kingslayer provinces');
assert.deepStrictEqual(SM.provincesOf(cat).map(p => p.name).slice().sort(), provinceNames.slice().sort(), 'story catalog province names match wildlands.json exactly');

const missions = SM.missionsOf(cat);
assert.ok(missions.length >= 110, 'campaign catalog is complete enough for 21 provinces plus bosses');
assert.strictEqual(new Set(missions.map(m => m.id)).size, missions.length, 'mission ids are unique');
assert.ok(missions.every(m => m.id.startsWith('sm_')), 'completion ids use the sm_ prefix');

for (const name of provinceNames) {
    const list = missions.filter(m => m.province === name && m.kind !== 'special');
    assert.ok(list.length >= 2, `${name} has story missions`);
}

const approaches = new Set(SM.APPROACHES);
const fails = new Set(SM.FAILS);
for (const m of missions) {
    assert.ok(m.title && m.province, `${m.id} has title and province`);
    assert.ok(approaches.has(m.approach), `${m.id} has a valid approach`);
    assert.ok(Array.isArray(m.fails) && m.fails.length, `${m.id} lists fail conditions`);
    m.fails.forEach(f => assert.ok(fails.has(f), `${m.id} fail ${f} is known`));
    assert.ok(m.dontFail && /^Don't Fail:/.test(m.dontFail), `${m.id} has a Don't Fail line`);
    assert.ok(m.brief && m.brief.length > 20, `${m.id} has a tactical brief`);
    assert.ok(m.loadout && m.loadout.primary && m.loadout.secondary && m.loadout.rebel, `${m.id} has loadout recommendations`);
    assert.ok(Array.isArray(m.loadout.gadgets) && m.loadout.gadgets.length, `${m.id} lists gadgets`);
}

const stealth = missions.filter(m => m.approach === 'stealth_required');
assert.ok(stealth.length >= 8, 'instant-fail stealth missions are catalogued');
stealth.forEach(m => assert.ok(m.fails.includes('instant_fail_detection'), `${m.title} stealth-required also carries Instant Fail: Detection`));
assert.ok(missions.some(m => m.title === 'The Truck Depot' && m.approach === 'stealth_required'));
assert.ok(missions.some(m => m.title === 'The Politician' && m.approach === 'stealth_required'));
assert.ok(missions.some(m => m.title === 'Radio Santa Blanca' && m.approach === 'stealth_required'));
assert.ok(missions.some(m => m.title === 'El Cardenal' && m.fails.includes('timed') && m.fails.includes('keep_alive')));
assert.ok(missions.some(m => m.title === 'The Bank Heist' && m.fails.includes('escort_defend')));
assert.ok(missions.some(m => m.unidad && m.province === 'Flor de Oro'), 'Unidad bases are flagged');
assert.ok(missions.some(m => m.kind === 'boss' && m.title === 'El Sueño'));
assert.ok(missions.some(m => m.title === 'The Jungle Moved'));
assert.ok(missions.some(m => m.pack === 'Last Rites' && m.title === 'The Price of Freedom' && m.fails.includes('keep_alive')));

const plats = ['ps', 'steam', 'xbox', 'pc'];
const keys = plats.map(p => SM.completionKey(p, 'sm_koani_the_truck_depot'));
assert.strictEqual(new Set(keys).size, 4, 'completion keys stay isolated per platform');
assert.ok(keys[0].includes('/platform/ps/'));
assert.ok(keys[1].includes('/platform/steam/'));
assert.ok(!keys[0].includes('steam'));

const st = { missions: {}, gameData: { gameId: 'wildlands', storyMissions: cat } };
SM.hydrate(st, cat);
assert.ok(st.missions.sm_koani_the_truck_depot, 'hydrate registers story mission ids');
st.missions.sm_koani_the_truck_depot.completed = true;
assert.strictEqual(SM.provinceProgress(st, cat, 'Koani').done, 1);
assert.ok(SM.campaignProgress(st, cat).total >= 100);
assert.strictEqual(SM.isDone(st, 'sm_koani_the_truck_depot'), true);

SM.UI.province = 'Koani';
SM.UI.approach = 'stealth_required';
SM.UI.fail = '';
SM.UI.q = '';
SM.UI.incomplete = false;
assert.ok(SM.matches(missions.find(m => m.title === 'The Truck Depot'), st));
assert.ok(!SM.matches(missions.find(m => m.title === 'Boston Reed'), st));
SM.UI.province = '';
SM.UI.approach = '';
SM.UI.fail = 'keep_alive';
assert.ok(SM.matches(missions.find(m => m.title === "Amaru's Rescue"), st));
SM.UI.fail = '';
SM.UI.incomplete = true;
assert.ok(!SM.matches(missions.find(m => m.title === 'The Truck Depot'), st), 'incomplete filter hides ticked missions');
SM.UI.incomplete = false;
SM.UI.q = 'politician drone';
assert.ok(SM.matches(missions.find(m => m.title === 'The Politician'), st));
SM.UI.q = '';

const html = SM.innerHtml(st, cat);
assert.ok(html.includes('Story Missions'));
assert.ok(html.includes('Stealth Required (No Alert)'));
assert.ok(html.includes('Instant Fail: Detection'));
assert.ok(html.includes('Keep Target Alive'));
assert.ok(html.includes('Unidad Base'));
assert.ok(html.includes('Incomplete only'));
assert.ok(html.includes('The Truck Depot'));
assert.ok(html.includes('id="wlSmProvince"'));
assert.ok(html.includes('class="wl-sm-input"'), 'filter fields use a compact input class, not the 260px search flex');
assert.ok(smJs.includes('scroll-margin-top'), 'Story Missions jump clears the sticky search bar');
assert.ok(smJs.includes('uni-search-wrap:has(.wl-sm-jump)'), 'sticky jump bar stays opaque over mission cards');
assert.ok(html.includes('data-sm-approach="stealth_required"'));
assert.ok(html.includes('data-sm-fail="instant_fail_detection"'));
assert.ok(/Koani[\s\S]*sec-progress/.test(html));
assert.ok(html.includes(SM.campaignProgress(st, cat).label));

const section = SM.sectionHtml(st);
assert.ok(section.includes('id="wlStoryMissions"'));
assert.ok(section.includes('section-collapsed'), 'Story Missions starts closed on page load');
assert.ok(section.includes('category-header'), 'Story Missions uses the tracker collapsible header');
assert.ok(html.includes('wl-sm-group section-collapsed') || html.includes('section-collapsed" data-sm-group'), 'province groups start collapsed');
assert.ok(html.includes('data-search='), 'story cards are searchable from the tracker search bar');
SM.UI.q = 'truck depot';
const filtered = SM.innerHtml(st, cat);
assert.ok(!filtered.includes('data-sm-group="Koani"') || !/data-sm-group="Koani"[^>]*section-collapsed/.test(filtered), 'filters expand matching province groups');
SM.UI.q = '';
assert.ok(SM.jumpHtml().includes('href="#wlStoryMissions"'));
assert.ok(typeof SM.openSection === 'function', 'Story Missions jump can expand the closed section');
assert.ok(smJs.includes('section-collapsed > .section-content'), 'collapsed Story Missions hide their cards');

assert.ok(uni.includes('WWWildlandsStoryMissions.sectionHtml'), 'tracker renders the Story Missions section');
assert.ok(uni.includes('WWWildlandsStoryMissions.attach'), 'tracker loads the story mission catalog');
assert.ok(uni.includes("if (!this.missions[mId]) this.missions[mId] = { completed: false };"), 'saved mission ticks restore even if the catalog hydrates late');
assert.ok(uni.includes('WWWildlandsStoryMissions.jumpHtml'), 'tracker header can jump to Story Missions');
assert.ok(uni.includes("metric-label\">Story Missions"), 'Wildlands HUD Missions box opens the Story Missions guide');
assert.ok(allHtml.includes('wildlands-story-missions.js?v=20270101e'), 'cache-bust Story Missions script');
assert.ok(allHtml.includes('Universal.js?v=20270101j'), 'cache-bust Universal.js after Story Missions');
assert.ok(allHtml.includes('wildlands-tier.js?v=20270101b'), 'Tier One helper from main stays loaded');
assert.ok(allHtml.includes('wildlandsPlayersLink'), 'Players / Squad Loadouts link from main stays on the tracker');
assert.ok(sw.includes("CACHE_NAME = 'ww-shell-v33'"), 'service worker cache bumped');
assert.ok(smJs.includes('platform/${plat}/game/wildlands'), 'completion keys stay on the per-platform Wildlands save');

console.log('wildlands story missions ok:', missions.length, 'missions,', provinceNames.length, 'provinces');
