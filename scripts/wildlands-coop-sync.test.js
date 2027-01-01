// node scripts/wildlands-coop-sync.test.js
// Co-op Sync rooms, platform isolation, mark propagation, pause/leave, and echo prevention.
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
assert.strictEqual(C.normalizePlatform('steam'), 'steam');
assert.strictEqual(C.normalizePlatform('nintendo'), '');
assert.ok(C.isValidCode(C.generateCode(() => 0.2)));
assert.strictEqual(C.normalizeCode('ab-c12!'), 'ABC12');
assert.ok(C.roomPath('ps', 'ABCD23').includes('/ps/ABCD23'));
assert.ok(!C.roomPath('steam', 'ABCD23').includes('/ps/'));
assert.ok(C.isSyncGroup('intel') && C.isSyncGroup('major_intel') && C.isSyncGroup('weapons_by_province'));
assert.ok(C.isSyncGroup('accessory_cases') && C.isSyncGroup('skill_points') && C.isSyncGroup('bonus_medal_locations'));
assert.ok(C.isSyncGroup('kingslayer_files'));
assert.ok(!C.isSyncGroup('weapon_skills'), 'skill ranks are not co-op synced');
assert.ok(C.isStoryMissionId('sm_koani_the_truck_depot'));
assert.ok(!C.isStoryMissionId('kill_koani'));

const cross = C.canJoinSession({ currentPlatform: 'ps', sessionPlatform: 'steam', game: 'wildlands' });
assert.strictEqual(cross.ok, false);
assert.ok(/Steam/.test(cross.why) && /never cross platforms/.test(cross.why));
assert.strictEqual(C.canJoinSession({ currentPlatform: 'ps', sessionPlatform: 'ps', game: 'wildlands' }).ok, true);

assert.strictEqual(C.shouldPublish({ inSession: true, paused: false, applyingRemote: false, marked: true, type: 'collectible', group: 'intel', itemId: 'in_1' }), true);
assert.strictEqual(C.shouldPublish({ inSession: true, paused: true, applyingRemote: false, marked: true, type: 'collectible', group: 'intel', itemId: 'in_1' }), false);
assert.strictEqual(C.shouldPublish({ inSession: true, paused: false, applyingRemote: true, marked: true, type: 'collectible', group: 'intel', itemId: 'in_1' }), false, 'remote apply must not echo');
assert.strictEqual(C.shouldPublish({ inSession: true, paused: false, applyingRemote: false, marked: false, type: 'collectible', group: 'intel', itemId: 'in_1' }), false, 'unchecks stay personal');

const seen = new Set();
const ev = { id: 'e1', uid: 'ray', name: 'Ray', platform: 'ps', kind: 'mark', type: 'collectible', group: 'intel', itemId: 'in_p_n_de_agua_verde_01', title: 'Intel Cache #1', at: Date.now() };
assert.strictEqual(C.shouldApplyEvent({ event: ev, selfUid: 'kevin', paused: false, inSession: true, currentPlatform: 'ps', sessionPlatform: 'ps', seen, alreadyDone: false }).ok, true);
assert.strictEqual(C.shouldApplyEvent({ event: ev, selfUid: 'ray', paused: false, inSession: true, currentPlatform: 'ps', sessionPlatform: 'ps', seen, alreadyDone: false }).why, 'self');
assert.strictEqual(C.shouldApplyEvent({ event: Object.assign({}, ev, { platform: 'steam' }), selfUid: 'kevin', paused: false, inSession: true, currentPlatform: 'ps', sessionPlatform: 'ps', seen, alreadyDone: false }).why, 'platform');
assert.strictEqual(C.shouldApplyEvent({ event: ev, selfUid: 'kevin', paused: true, inSession: true, currentPlatform: 'ps', sessionPlatform: 'ps', seen, alreadyDone: false }).why, 'inactive');
assert.strictEqual(C.shouldApplyEvent({ event: ev, selfUid: 'kevin', paused: false, inSession: false, currentPlatform: 'ps', sessionPlatform: 'ps', seen, alreadyDone: false }).why, 'inactive');
assert.strictEqual(C.shouldApplyEvent({ event: ev, selfUid: 'kevin', paused: false, inSession: true, currentPlatform: 'ps', sessionPlatform: 'ps', seen, alreadyDone: true }).why, 'already');
seen.add('e1');
assert.strictEqual(C.shouldApplyEvent({ event: ev, selfUid: 'kevin', paused: false, inSession: true, currentPlatform: 'ps', sessionPlatform: 'ps', seen, alreadyDone: false }).why, 'seen');

const st = { collectibles: { intel: { items: { in_1: { collected: false, name: 'Intel Cache #3' } } } }, missions: { sm_koani_the_truck_depot: { completed: false, mission_name: 'The Truck Depot' } } };
assert.strictEqual(C.applyMarkToState(st, { type: 'collectible', group: 'intel', itemId: 'in_1' }), true);
assert.strictEqual(st.collectibles.intel.items.in_1.collected, true);
assert.strictEqual(C.applyMarkToState(st, { type: 'collectible', group: 'intel', itemId: 'in_1' }), false, 'already marked items are left alone');
st.collectibles.intel.items.in_1.collected = false;
assert.strictEqual(C.applyMarkToState(st, { type: 'mission', itemId: 'sm_koani_the_truck_depot' }), true);
assert.strictEqual(st.missions.sm_koani_the_truck_depot.completed, true);
assert.ok(C.toastText({ title: 'Intel Cache #3', name: 'Ray' }).includes('Intel Cache #3 (from Ray)'));
assert.ok(C.badgeText({ code: 'ABCD23', platform: 'ps', paused: false, members: { a: { name: 'Kevin' }, b: { name: 'Ray' } } }).includes('PlayStation'));
assert.ok(C.panelHtml({ signedIn: true, platform: 'ps' }).includes('Start a Co-op Session'));
assert.ok(C.panelHtml({ signedIn: true, platform: 'ps', code: 'ABCD23', members: { a: { name: 'Kevin' } } }).includes('Leave Session'));
assert.ok(C.panelHtml({ signedIn: false, platform: 'steam' }).includes('Sign in'));

function makeClient(db, who) {
    const applied = [];
    const echoes = [];
    const state = {
        collectibles: { intel: { items: { in_1: { collected: false, name: 'Intel Cache #3' } } } },
        missions: {}
    };
    C.bind({
        db,
        getContext: () => who,
        isDone: (mark) => C.isItemDone(state, mark),
        applyRemote: (event) => {
            const changed = C.applyMarkToState(state, event);
            if (changed) applied.push(event);
            return changed;
        },
        toast: () => {}
    });
    return { state, applied, echoes, who };
}

(async () => {
    const db = C.createMemoryDb({});
    const kevin = { uid: 'kevin', name: 'Kevin', friendCode: 'KEVIN1', platform: 'ps', wildlands: true };
    const ray = { uid: 'ray', name: 'Ray', friendCode: 'RAY1', platform: 'ps', wildlands: true };
    const steamPal = { uid: 'steam1', name: 'SteamPal', friendCode: 'STEAM1', platform: 'steam', wildlands: true };

    const k = makeClient(db, kevin);
    const code = await C.startSession();
    assert.ok(C.isValidCode(code), 'start creates a short join code');
    assert.ok(db.get('wildlands_coop/rooms/ps/' + code + '/meta'), 'PlayStation room is stored under ps');
    assert.strictEqual(db.get('wildlands_coop/rooms/ps/' + code + '/meta').platform, 'ps');
    assert.ok(!db.get('wildlands_coop/rooms/steam/' + code), 'PlayStation session is not written under Steam');

    const r = makeClient(db, ray);
    await C.joinSession(code);
    assert.ok(db.get('wildlands_coop/rooms/ps/' + code + '/members/ray'), 'Ray joins the PlayStation room');

    const s = makeClient(db, steamPal);
    let steamJoinErr = '';
    try { await C.joinSession(code); } catch (e) { steamJoinErr = e.message; }
    assert.ok(/PlayStation/.test(steamJoinErr) && /never cross platforms/.test(steamJoinErr), 'Steam cannot join a PlayStation session');
    assert.ok(!db.get('wildlands_coop/rooms/ps/' + code + '/members/steam1'), 'rejected join writes no Steam member into the PS room');

    // Re-bind Ray as the actor who marks, then Kevin as the listener.
    makeClient(db, ray);
    await C.joinSession(code);
    const published = await C.publishMark({ type: 'collectible', group: 'intel', itemId: 'in_1', title: 'Intel Cache #3' });
    assert.strictEqual(published, true);

    makeClient(db, kevin);
    await C.joinSession(code);
    // Kevin joined after the mark, so historical events must not rewrite his save.
    assert.strictEqual(k.state.collectibles.intel.items.in_1.collected, false, 'joining does not import marks from before you were in the session');

    // Live mark while both are in session.
    const liveDb = C.createMemoryDb({});
    const kevinLive = { uid: 'kevin', name: 'Kevin', friendCode: 'KEVIN1', platform: 'ps', wildlands: true };
    const rayLive = { uid: 'ray', name: 'Ray', friendCode: 'RAY1', platform: 'ps', wildlands: true };
    const k2 = makeClient(liveDb, kevinLive);
    const liveCode = await C.startSession();
    const r2 = makeClient(liveDb, rayLive);
    await C.joinSession(liveCode);

    makeClient(liveDb, kevinLive);
    // Re-attach Kevin's listeners by joining again after Ray is in.
    await C.leaveSession();
    const k3 = makeClient(liveDb, kevinLive);
    await C.joinSession(liveCode);

    makeClient(liveDb, rayLive);
    await C.joinSession(liveCode);
    await C.publishMark({ type: 'collectible', group: 'intel', itemId: 'in_1', title: 'Intel Cache #3' });

    // Drive Kevin's listener by rebinding and handling the stored event the way child_added would.
    const events = liveDb.get('wildlands_coop/rooms/ps/' + liveCode + '/events') || {};
    const eventIds = Object.keys(events);
    assert.ok(eventIds.length >= 1, 'mark is written to the shared event stream');
    const kApply = makeClient(liveDb, kevinLive);
    await C.joinSession(liveCode);
    kApply.state.collectibles.intel.items.in_1.collected = false;
    C._runtime.session.joinedAt = 0;
    C._runtime.seen = new Set();
    const firstId = eventIds[0];
    const applied = C.handleRemoteEvent(firstId, events[firstId]);
    assert.strictEqual(applied, true, 'squadmate mark applies to your own checklist');
    assert.strictEqual(kApply.state.collectibles.intel.items.in_1.collected, true);
    const echo = C.handleRemoteEvent(firstId, events[firstId]);
    assert.strictEqual(echo, false, 'the same event is not applied twice');
    const before = Object.keys(liveDb.get('wildlands_coop/rooms/ps/' + liveCode + '/events') || {}).length;
    C._runtime.applyingRemote = true;
    const echoedPublish = await C.publishMark({ type: 'collectible', group: 'intel', itemId: 'in_1', title: 'Intel Cache #3' });
    C._runtime.applyingRemote = false;
    assert.strictEqual(echoedPublish, false, 'applying a remote mark does not publish it again');
    assert.strictEqual(Object.keys(liveDb.get('wildlands_coop/rooms/ps/' + liveCode + '/events') || {}).length, before);

    await C.setPaused(true);
    const pausedPublish = await C.publishMark({ type: 'collectible', group: 'intel', itemId: 'in_1', title: 'Intel Cache #3' });
    assert.strictEqual(pausedPublish, false, 'paused members do not publish marks');
    kApply.state.collectibles.intel.items.in_1.collected = false;
    C._runtime.seen = new Set();
    const pausedApply = C.handleRemoteEvent('fresh', Object.assign({}, events[firstId], { id: 'fresh', uid: 'kevin', at: Date.now() }));
    assert.strictEqual(pausedApply, false, 'paused members do not take incoming marks');
    await C.setPaused(false);

    await C.leaveSession();
    assert.ok(!C._runtime.session, 'leave clears the local session');
    const afterLeave = await C.publishMark({ type: 'collectible', group: 'intel', itemId: 'in_1', title: 'Intel Cache #3' });
    assert.strictEqual(afterLeave, false, 'leaving stops publishing');

    // Cross-platform event is ignored even if it lands in memory.
    const iso = makeClient(liveDb, kevinLive);
    await C.joinSession(liveCode);
    iso.state.collectibles.intel.items.in_1.collected = false;
    C._runtime.session.joinedAt = 0;
    const foreign = C.handleRemoteEvent('steam-ev', { uid: 'steam1', name: 'SteamPal', platform: 'steam', kind: 'mark', type: 'collectible', group: 'intel', itemId: 'in_1', title: 'Intel Cache #3', at: Date.now() });
    assert.strictEqual(foreign, false, 'Steam events never mark a PlayStation save');
    assert.strictEqual(iso.state.collectibles.intel.items.in_1.collected, false);

    const friends = await (async () => {
        makeClient(liveDb, rayLive);
        await C.joinSession(liveCode);
        makeClient(liveDb, kevinLive);
        await C.leaveSession();
        return C.refreshFriendSessions([{ friend_code: 'RAY1', name: 'Ray' }]);
    })();
    assert.ok(friends.some(f => f.code === liveCode && f.name === 'Ray'), 'active friend sessions on the same platform are discoverable');

    assert.ok(rules.rules.wildlands_coop, 'RTDB rules include the Co-op Sync rooms');
    assert.ok(JSON.stringify(rules.rules.wildlands_coop).includes('ps|xbox|steam|pc'), 'rules lock rooms to one platform key');
    assert.ok(uni.includes('WWWildlandsCoopSync'), 'tracker wires Co-op Sync');
    assert.ok(uni.includes('publishWildlandsCoopMark'), 'local Wildlands marks publish into the session');
    assert.ok(allHtml.includes('id="wildlandsCoopSync"'), 'tracker page has the Co-op Sync panel');
    assert.ok(allHtml.includes('wildlands-coop-sync.js?v=20270101a'), 'cache-bust Co-op Sync script');
    assert.ok(allHtml.includes('Universal.js?v=20270101f'), 'cache-bust Universal.js after Co-op Sync');
    assert.ok(sw.includes("CACHE_NAME = 'ww-shell-v30'"), 'service worker cache bumped');
    assert.ok(coopJs.includes('never cross platforms') || coopJs.includes('Marks never cross platforms'), 'join errors explain platform isolation');

    console.log('wildlands co-op sync ok');
})().catch(err => {
    console.error(err);
    process.exit(1);
});
