// node scripts/ga4-userid.test.js
// GA4 User-ID uses the Firebase Auth uid only: signed-in sets it, signed-out clears it, no PII.
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const root = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');

const helperSrc = read('assets/ww-ga-userid.js');
const shell = read('assets/ww-shell.js');
const sw = read('sw.js');

assert.ok(shell.includes('assets/ww-ga-userid.js'), 'shell loads the GA4 User-ID helper');
assert.ok(shell.includes('ww-ga-userid.js') && shell.includes('?v=20270101a'), 'shell cache-busts the User-ID helper');
assert.ok(sw.includes('ww-shell-v25'), 'service worker cache version bumped');
assert.ok(sw.includes('assets/ww-ga-userid.js'), 'service worker caches the User-ID helper');
assert.ok(read('index.html').includes('ww-shell.js?v=20270101a'), 'home cache-busts the updated shell');
assert.ok(read('games/all.html').includes('ww-shell.js?v=20270101a'), 'Universal Companion cache-busts the updated shell');
assert.ok(read('games/mobile/index.html').includes('ww-shell.js?v=20270101a'), 'mobile games hub cache-busts the updated shell');
assert.ok(read('Movies.html').includes('ww-shell.js?v=20270101a'), 'cinema library cache-busts the updated shell');
assert.ok(read('tools/plu.html').includes('ww-shell.js?v=20270101a'), 'PLU codes cache-busts the updated shell');
assert.ok(read('games/wilds.html').includes('ww-ga-userid.js?v=20270101a'), 'Werewolf Wilds loads the User-ID helper');
assert.ok(!helperSrc.includes('user.email'), 'helper source never reads email');
assert.ok(!helperSrc.includes('displayName'), 'helper source never reads display name');
assert.ok(!helperSrc.includes('user.name'), 'helper source never reads a profile name');

function loadHelper(extra) {
    const calls = [];
    const listeners = {};
    const store = {};
    const sandbox = {
        console,
        setInterval,
        clearInterval,
        sessionStorage: {
            getItem: (k) => (Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null),
            setItem: (k, v) => { store[k] = String(v); },
            removeItem: (k) => { delete store[k]; }
        },
        document: {
            readyState: 'complete',
            addEventListener: () => {},
            querySelector: () => ({ src: 'https://www.googletagmanager.com/gtag/js?id=G-TEST' })
        },
        dataLayer: [],
        gtag: function () { calls.push(Array.from(arguments)); },
        addEventListener: (name, fn) => { (listeners[name] = listeners[name] || []).push(fn); },
        firebase: extra && extra.firebase
    };
    sandbox.window = sandbox;
    vm.createContext(sandbox);
    vm.runInContext(helperSrc, sandbox);
    return { sandbox, calls, listeners, store };
}

function setCalls(calls) {
    return calls.filter((c) => c[0] === 'set');
}

function assertNoPii(calls, secrets) {
    const blob = JSON.stringify(calls);
    secrets.forEach((s) => assert.ok(!blob.includes(s), 'GA calls must not include PII: ' + s));
}

// Signed-in: user_id is the Firebase uid.
{
    const { sandbox, calls } = loadHelper();
    sandbox.WWGaUserId.onUser({
        uid: 'uid-werewolf-pc',
        email: 'owner@example.com',
        displayName: 'Werewolf3788',
        name: 'Werewolf3788'
    });
    const sets = setCalls(calls);
    assert.ok(sets.length >= 1, 'signed-in user triggers gtag set');
    assert.strictEqual(sets[sets.length - 1][1].user_id, 'uid-werewolf-pc');
    assert.strictEqual(sandbox.WWGaUserId.userId, 'uid-werewolf-pc');
    assertNoPii(calls, ['owner@example.com', 'Werewolf3788', 'example.com']);
    if (sandbox.WWGaUserId._timer) clearInterval(sandbox.WWGaUserId._timer);
}

// Signed-out after a signed-in session: clear user_id with null.
{
    const { sandbox, calls } = loadHelper();
    sandbox.WWGaUserId.onUser({ uid: 'uid-ray-phone', email: 'ray@example.com', displayName: 'Ray' });
    sandbox.WWGaUserId.onUser(null);
    const sets = setCalls(calls);
    assert.strictEqual(sets[sets.length - 1][1].user_id, null);
    assert.strictEqual(sandbox.WWGaUserId.userId, null);
    assertNoPii(calls, ['ray@example.com', 'Ray']);
    if (sandbox.WWGaUserId._timer) clearInterval(sandbox.WWGaUserId._timer);
}

// Never signed in: do not send user_id.
{
    const { sandbox, calls } = loadHelper();
    sandbox.WWGaUserId.onUser(null);
    assert.strictEqual(setCalls(calls).length, 0, 'anonymous first visit does not send user_id');
    if (sandbox.WWGaUserId._timer) clearInterval(sandbox.WWGaUserId._timer);
}

// Auth resolves before gtag exists: uid is applied once gtag appears.
{
    const calls = [];
    const store = {};
    const sandbox = {
        console, setInterval, clearInterval,
        sessionStorage: {
            getItem: (k) => (Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null),
            setItem: (k, v) => { store[k] = String(v); },
            removeItem: (k) => { delete store[k]; }
        },
        document: { readyState: 'complete', addEventListener: () => {}, querySelector: () => null },
        addEventListener: () => {}
    };
    sandbox.window = sandbox;
    vm.createContext(sandbox);
    vm.runInContext(helperSrc, sandbox);
    sandbox.WWGaUserId.onUser({ uid: 'uid-late-gtag', email: 'late@example.com' });
    assert.strictEqual(calls.length, 0, 'no gtag yet');
    sandbox.dataLayer = [];
    sandbox.gtag = function () { calls.push(Array.from(arguments)); };
    sandbox.WWGaUserId.onUser({ uid: 'uid-late-gtag', email: 'late@example.com' });
    const sets = setCalls(calls);
    assert.ok(sets.length >= 1, 'uid is applied after gtag loads');
    assert.strictEqual(sets[sets.length - 1][1].user_id, 'uid-late-gtag');
    assertNoPii(calls, ['late@example.com']);
    if (sandbox.WWGaUserId._timer) clearInterval(sandbox.WWGaUserId._timer);
}

// gtag ready first, then Firebase Auth signs in / out.
{
    let authCb = null;
    const firebase = {
        apps: [{ options: { projectId: 'entertainment-71888', apiKey: 'AIzaSyDeuNBGHcwU4rFyOcsfGxLHjmEdpADacmc' } }],
        auth: function () {
            return {
                currentUser: null,
                onAuthStateChanged: (cb) => { authCb = cb; }
            };
        }
    };
    const { sandbox, calls } = loadHelper({ firebase });
    assert.ok(typeof authCb === 'function', 'helper binds Firebase Auth');
    authCb({ uid: 'uid-tablet', email: 'friend@example.com', displayName: 'OneLIVIDMAN' });
    assert.strictEqual(setCalls(calls).pop()[1].user_id, 'uid-tablet');
    authCb(null);
    assert.strictEqual(setCalls(calls).pop()[1].user_id, null);
    assertNoPii(calls, ['friend@example.com', 'OneLIVIDMAN']);
    if (sandbox.WWGaUserId._timer) clearInterval(sandbox.WWGaUserId._timer);
}

// Overlay / other Firebase projects must not become GA4 User-ID.
{
    let authCb = null;
    const firebase = {
        apps: [{ options: { projectId: 'playstation-stats', apiKey: 'other-key' } }],
        auth: function () {
            return {
                currentUser: { uid: 'anon-overlay' },
                onAuthStateChanged: (cb) => { authCb = cb; cb({ uid: 'anon-overlay' }); }
            };
        }
    };
    const { sandbox, calls } = loadHelper({ firebase });
    assert.strictEqual(authCb, null, 'non-site Firebase apps are ignored');
    assert.strictEqual(setCalls(calls).length, 0, 'anonymous overlay auth is not sent as user_id');
    if (sandbox.WWGaUserId._timer) clearInterval(sandbox.WWGaUserId._timer);
}

console.log('ga4-userid.test.js ok');
