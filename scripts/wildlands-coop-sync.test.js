// node scripts/wildlands-coop-sync.test.js
// Co-op Sync friend picker, Firestore save paths, platform isolation, and mark propagation.
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const C = require('../assets/wildlands-coop-sync.js');

const root = path.join(__dirname, '..');
const uni = fs.readFileSync(path.join(root, 'games', 'Universal.js'), 'utf8');
const allHtml = fs.readFileSync(path.join(root, 'games', 'all.html'), 'utf8');
const sw = fs.readFileSync(path.join(root, 'sw.js'), 'utf8');
const rules = JSON.parse(fs.readFileSync(path.join(root, 'database.rules.json'), 'utf8'));
const coopJs = fs.readFileSync(path.join(root, 'assets', 'wildlands-coop-sync.js'), 'utf8');

assert.strictEqual(C.normalizePlatform('PlayStation'), 'ps');
assert.strictEqual(C.normalizePlatform('ps5'), 'ps');
assert.strictEqual(C.normalizePlatform('steam'), 'steam');
assert.strictEqual(C.normalizePlatform('nintendo'), '');
assert.ok(C.isSyncGroup('intel') && C.isSyncGroup('major_intel') && C.isSyncGroup('weapons_by_province'));
assert.ok(C.isSyncGroup('accessory_cases') && C.isSyncGroup('skill_points') && C.isSyncGroup('bonus_medal_locations'));
assert.ok(C.isSyncGroup('kingslayer_files'));
assert.ok(!C.isSyncGroup('weapon_skills'), 'skill ranks are not co-op synced');
assert.ok(C.isStoryMissionId('sm_koani_the_truck_depot'));
assert.ok(!C.isStoryMissionId('kill_koani'));
assert.strictEqual(C.savePath('TLWWTSNU', 'ps'), 'user/TLWWTSNU/platform/ps/game/wildlands');
assert.strictEqual(C.coopPath('TLWWTSNU', 'ps'), 'user/TLWWTSNU/platform/ps/game/wildlands_coop');
assert.ok(!C.savePath('TLWWTSNU', 'steam').includes('/ps/'));

const squad = [
    { code: 'RAYCODE1', name: 'Raymystryo', hasSave: true, platform: 'ps', playingWildlands: true },
    { code: 'DESDCODE', name: 'Desdemona Tiger', hasSave: true, platform: 'ps' },
    { code: 'PHNXCODE', name: 'Phoenix Darkfire', hasSave: false, platform: 'ps' }
];
const picks = C.friendsOnPlatform(squad, 'ps', 'TLWWTSNU');
assert.strictEqual(picks[0].name, 'Raymystryo', 'PLAYING NOW squadmates sort first');
assert.ok(picks.some(f => f.name === 'Desdemona Tiger'));
assert.ok(C.panelHtml({ signedIn: true, platform: 'ps', friendCode: 'TLWWTSNU', friends: squad }).includes('Raymystryo'));
assert.ok(C.panelHtml({ signedIn: true, platform: 'ps', friendCode: 'TLWWTSNU', friends: squad }).includes('playing now'));
assert.ok(C.panelHtml({ signedIn: true, platform: 'ps', collapsed: true }).includes('Co-op Sync'));
assert.ok(!C.panelHtml({ signedIn: true, platform: 'ps', collapsed: true }).includes('Playing with on'));
assert.ok(C.panelHtml({ signedIn: false, platform: 'steam' }).includes('Sign in'));

assert.strictEqual(C.shouldPublish({ hasPartners: true, paused: false, applyingRemote: false, marked: true, type: 'collectible', group: 'intel', itemId: 'in_1' }), true);
assert.strictEqual(C.shouldPublish({ hasPartners: true, paused: true, applyingRemote: false, marked: true, type: 'collectible', group: 'intel', itemId: 'in_1' }), false);
assert.strictEqual(C.shouldPublish({ hasPartners: true, paused: false, applyingRemote: true, marked: true, type: 'collectible', group: 'intel', itemId: 'in_1' }), false, 'remote apply must not echo');
assert.strictEqual(C.shouldPublish({ hasPartners: false, paused: false, applyingRemote: false, marked: true, type: 'collectible', group: 'intel', itemId: 'in_1' }), false);
assert.strictEqual(C.shouldPublish({ hasPartners: true, paused: false, applyingRemote: false, marked: false, type: 'collectible', group: 'intel', itemId: 'in_1' }), false, 'unchecks stay personal');

const seen = new Set();
const ev = { id: 'e1', uid: 'ray', name: 'Raymystryo', fromCode: 'RAYCODE1', platform: 'ps', kind: 'mark', type: 'collectible', group: 'intel', itemId: 'in_1', title: 'Intel Cache #1', at: Date.now() };
assert.strictEqual(C.shouldApplyInbox({ event: ev, selfUid: 'kevin', paused: false, currentPlatform: 'ps', friends: squad, seen, alreadyDone: false }).ok, true);
assert.strictEqual(C.shouldApplyInbox({ event: ev, selfUid: 'ray', paused: false, currentPlatform: 'ps', friends: squad, seen, alreadyDone: false }).why, 'self');
assert.strictEqual(C.shouldApplyInbox({ event: Object.assign({}, ev, { platform: 'steam' }), selfUid: 'kevin', paused: false, currentPlatform: 'ps', friends: squad, seen, alreadyDone: false }).why, 'platform');
assert.strictEqual(C.shouldApplyInbox({ event: Object.assign({}, ev, { fromCode: 'STRANGER1' }), selfUid: 'kevin', paused: false, currentPlatform: 'ps', friends: squad, seen, alreadyDone: false }).why, 'stranger');
assert.strictEqual(C.shouldApplyInbox({ event: ev, selfUid: 'kevin', paused: true, currentPlatform: 'ps', friends: squad, seen, alreadyDone: false }).why, 'inactive');
assert.strictEqual(C.shouldApplyInbox({ event: ev, selfUid: 'kevin', paused: false, currentPlatform: 'ps', friends: squad, seen, alreadyDone: true }).why, 'already');

const st = { collectibles: { intel: { items: { in_1: { collected: false, name: 'Intel Cache #3' } } } }, missions: { sm_koani_the_truck_depot: { completed: false } } };
assert.strictEqual(C.applyMarkToState(st, { type: 'collectible', group: 'intel', itemId: 'in_1' }), true);
assert.strictEqual(st.collectibles.intel.items.in_1.collected, true);
assert.deepStrictEqual(C.markPatch({ type: 'mission', itemId: 'sm_koani_the_truck_depot' }), { missions: { sm_koani_the_truck_depot: { completed: true } } });
assert.ok(C.toastText({ title: 'Intel Cache #3', name: 'Raymystryo' }).includes('Intel Cache #3 (from Raymystryo)'));

function makeClient(fs, who, state) {
    const applied = [];
    C.bind({
        fs: C.wrapFirestore(fs),
        getContext: () => who,
        isDone: (mark) => C.isItemDone(state, mark),
        applyRemote: (event) => {
            const changed = C.applyMarkToState(state, event);
            if (changed) applied.push(event);
            return changed;
        },
        toast: () => {}
    });
    return { state, applied, who };
}

(async () => {
    const mem = C.createMemoryFs({});
    const kevin = { uid: 'kevin', name: 'Kevin', friendCode: 'KEVIN001', platform: 'ps', wildlands: true, friends: [{ code: 'RAYCODE1', name: 'Raymystryo', hasSave: true, platform: 'ps' }] };
    const ray = { uid: 'ray', name: 'Raymystryo', friendCode: 'RAYCODE1', platform: 'ps', wildlands: true, friends: [{ code: 'KEVIN001', name: 'Kevin', hasSave: true, platform: 'ps' }] };
    const steamPal = { uid: 'steam1', name: 'SteamPal', friendCode: 'STEAM001', platform: 'steam', wildlands: true, friends: [{ code: 'KEVIN001', name: 'Kevin', hasSave: true, platform: 'steam' }] };

    const kState = { collectibles: { intel: { items: { in_1: { collected: false, name: 'Intel Cache #3' } } } }, missions: {} };
    const rState = { collectibles: { intel: { items: { in_1: { collected: false, name: 'Intel Cache #3' } } } }, missions: {} };
    makeClient(mem, kevin, kState);
    await C.togglePartner('RAYCODE1');
    assert.deepStrictEqual(C._runtime.partners, ['RAYCODE1']);
    const published = await C.publishMark({ type: 'collectible', group: 'intel', itemId: 'in_1', title: 'Intel Cache #3' });
    assert.strictEqual(published, true);
    const raySave = mem.get('user/RAYCODE1/platform/ps/game/wildlands');
    assert.ok(raySave && raySave.collectibles.intel.items.in_1.collected, 'selected friend PlayStation save is marked in Firestore');
    assert.ok(!mem.get('user/RAYCODE1/platform/steam/game/wildlands'), 'PlayStation marks never write a Steam save');
    const coop = mem.get('user/KEVIN001/platform/ps/game/wildlands_coop');
    assert.ok(coop && coop.outbox && coop.outbox.RAYCODE1, 'pending marks are queued on the marker Firestore coop doc');

    const r = makeClient(mem, ray, rState);
    await C.listenInbox();
    assert.strictEqual(r.state.collectibles.intel.items.in_1.collected, true, 'friend client applies the queued Firestore mark to its own checklist');

    makeClient(mem, steamPal, { collectibles: { intel: { items: { in_1: { collected: false } } } }, missions: {} });
    let steamErr = '';
    try { await C.togglePartner('KEVIN001'); } catch (e) { steamErr = e.message; }
    // SteamPal is on Steam; Kevin is not on SteamPal's same-platform friend filter only if platform mismatches.
    // friendsOnPlatform keeps friends whose platform is empty or matches. SteamPal listed Kevin with platform steam,
    // so the pick is allowed, but a PlayStation outbox must not apply on Steam.
    C._runtime.seen = new Set();
    const steamApply = C.handleInboxEvent('KEVIN001', 'ps-mark', { uid: 'kevin', name: 'Kevin', fromCode: 'KEVIN001', platform: 'ps', kind: 'mark', type: 'collectible', group: 'intel', itemId: 'in_1', at: Date.now() });
    assert.strictEqual(steamApply, false, 'PlayStation inbox marks never apply on Steam');

    makeClient(mem, kevin, kState);
    await C.setPaused(true);
    const paused = await C.publishMark({ type: 'collectible', group: 'intel', itemId: 'in_1', title: 'Intel Cache #3' });
    assert.strictEqual(paused, false, 'paused members do not publish marks');
    await C.setPaused(false);

    assert.ok(!rules.rules.wildlands_coop, 'RTDB rules no longer carry Co-op Sync rooms');
    assert.ok(!coopJs.includes('wildlands_coop/rooms') && !coopJs.includes('wildlands_coop/inbox') && !coopJs.includes('wildlands_coop/active'), 'client no longer reads or writes RTDB wildlands_coop paths');
    assert.ok(!/\brtdb\b/.test(coopJs), 'Co-op Sync module does not use Realtime Database');
    assert.ok(coopJs.includes("game/' + SAVE_DOC") || coopJs.includes('game/wildlands'), 'marks target the Firestore Wildlands save');
    assert.ok(uni.includes('WWWildlandsCoopSync.bind'), 'tracker wires Co-op Sync');
    assert.ok(uni.includes('firestore,'), 'tracker binds Co-op Sync to Firestore');
    assert.ok(!uni.includes('WWWildlandsCoopSync.bind({\n        rtdb'), 'tracker does not bind Co-op Sync to RTDB');
    assert.ok(uni.includes('playingWildlands'), 'friend picker uses Squad PLAYING NOW data');
    assert.ok(uni.includes('publishWildlandsCoopMark'), 'local Wildlands marks publish into the selected friends');
    assert.ok(allHtml.includes('id="wildlandsCoopSync"'), 'tracker page has the Co-op Sync panel');
    assert.ok(allHtml.includes('wildlands-coop-sync.js?v=20270101c'), 'cache-bust Co-op Sync script');
    assert.ok(allHtml.includes('Universal.js?v=20270101i'), 'cache-bust Universal.js after Co-op Sync');
    assert.ok(sw.includes("CACHE_NAME = 'ww-shell-v33'"), 'service worker cache bumped');
    assert.ok(coopJs.includes('never cross platforms') || coopJs.includes('Marks never cross platforms'), 'copy explains platform isolation');

    console.log('wildlands co-op sync ok');
})().catch(err => {
    console.error(err);
    process.exit(1);
});
