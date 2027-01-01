// node scripts/ga4-userid.test.js
// GA4 User-ID follows Firebase Auth: signed-in visitors send only the uid,
// signed-out visitors clear it, and email/name/photo never go to Analytics.
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const root = path.join(__dirname, '..');
const src = fs.readFileSync(path.join(root, 'assets', 'ww-ga-userid.js'), 'utf8');
const shell = fs.readFileSync(path.join(root, 'assets', 'ww-shell.js'), 'utf8');
const sw = fs.readFileSync(path.join(root, 'sw.js'), 'utf8');
const home = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const tracker = fs.readFileSync(path.join(root, 'games', 'all.html'), 'utf8');
const movies = fs.readFileSync(path.join(root, 'Movies.html'), 'utf8');
const plu = fs.readFileSync(path.join(root, 'plu.html'), 'utf8');
const mobile = fs.readFileSync(path.join(root, 'games', 'mobile', 'frogger.html'), 'utf8');

assert.ok(shell.includes('ww-ga-userid.js?v=20270101a'), 'shared shell loads the GA4 User-ID script');
assert.ok(home.includes('ww-ga-userid.js?v=20270101a'), 'home loads the GA4 User-ID script');
assert.ok(tracker.includes('ww-ga-userid.js?v=20270101a'), 'Universal Companion loads the GA4 User-ID script');
assert.ok(movies.includes('ww-ga-userid.js?v=20270101a'), 'cinema library loads the GA4 User-ID script');
assert.ok(plu.includes('ww-ga-userid.js?v=20270101a'), 'PLU codes load the GA4 User-ID script');
assert.ok(mobile.includes('ww-ga-userid.js?v=20270101a'), 'mobile games load the GA4 User-ID script');
assert.ok(sw.includes("CACHE_NAME = 'ww-shell-v33'"), 'service worker cache version bumped');
assert.ok(sw.includes('assets/ww-ga-userid.js?v=20270101a'), 'service worker caches the User-ID script');
assert.ok(src.includes("gtag('set', { user_id:"), 'User-ID is a gtag set/config parameter');
assert.ok(!/user_id:\s*(user\.)?(email|displayName|name|photo)/.test(src), 'source never maps profile PII onto user_id');
assert.ok(!src.includes('user.email') && !src.includes('user.displayName') && !src.includes('user.photoURL'), 'source never reads email, name, or photo for Analytics');

function makeStorage() {
    const data = {};
    return {
        getItem: (k) => (Object.prototype.hasOwnProperty.call(data, k) ? data[k] : null),
        setItem: (k, v) => { data[k] = String(v); },
        removeItem: (k) => { delete data[k]; }
    };
}

function loadHook(opts = {}) {
    const calls = [];
    const listeners = {};
    const localStorage = makeStorage();
    if (opts.cacheUid) {
        localStorage.setItem('ww_auth_user_v1', JSON.stringify({
            uid: opts.cacheUid,
            name: 'Ray',
            email: 'ray@example.com',
            photo: 'https://example.com/ray.png'
        }));
    }
    const dataLayer = [];
    dataLayer.push = Array.prototype.push;
    const document = {
        readyState: 'complete',
        head: { appendChild() {} },
        addEventListener() {},
        querySelector() { return null; },
        querySelectorAll() { return []; },
        createElement() { return { setAttribute() {}, addEventListener() {} }; }
    };
    const window = {
        dataLayer,
        localStorage,
        document,
        firebase: opts.firebase || undefined,
        addEventListener(type, fn) { (listeners[type] = listeners[type] || []).push(fn); },
        setInterval: () => 1,
        clearInterval() {},
        setTimeout: (fn) => { if (opts.runTimers) fn(); return 1; }
    };
    window.gtag = function () {
        calls.push(Array.from(arguments));
        dataLayer.push(arguments);
    };
    window.window = window;
    const context = {
        window,
        document,
        localStorage,
        firebase: opts.firebase,
        console,
        setInterval: window.setInterval,
        clearInterval: window.clearInterval,
        setTimeout: window.setTimeout,
        Promise
    };
    vm.runInNewContext(src, context, { filename: 'ww-ga-userid.js' });
    return { window, calls, listeners, localStorage };
}

function userIdSets(calls) {
    return calls.filter((c) => c[0] === 'set' && c[1] && Object.prototype.hasOwnProperty.call(c[1], 'user_id'));
}

function assertNoPii(calls) {
    const blob = JSON.stringify(calls);
    assert.ok(!blob.includes('@'), 'Analytics calls never include an email address');
    assert.ok(!blob.includes('example.com'), 'Analytics calls never include a photo URL or email domain');
    assert.ok(!/"Ray"/.test(blob) && !blob.includes('displayName'), 'Analytics calls never include a display name');
}

// Never signed in: user_id stays unset.
{
    const { calls, window } = loadHook();
    assert.strictEqual(userIdSets(calls).length, 0, 'anonymous first visit does not send user_id');
    window.WWGaUserId.sync(null);
    assert.strictEqual(userIdSets(calls).length, 0, 'confirmed signed-out first visit still leaves user_id unset');
}

// Signed in: only the Firebase uid is sent, even if the user object has PII.
{
    const { window, calls } = loadHook();
    window.WWGaUserId.sync({
        uid: 'firebaseUidRay123',
        email: 'ray@example.com',
        displayName: 'Ray',
        photoURL: 'https://example.com/ray.png'
    });
    const sets = userIdSets(calls);
    assert.ok(sets.length >= 1, 'signed-in user sets user_id');
    assert.strictEqual(sets[sets.length - 1][1].user_id, 'firebaseUidRay123');
    assert.strictEqual(window.WWGaUserId.userId, 'firebaseUidRay123');
    assertNoPii(calls);
}

// Cached signed-in uid is applied before Auth finishes, still without PII.
{
    const { calls } = loadHook({ cacheUid: 'cachedUidOwner' });
    const sets = userIdSets(calls);
    assert.ok(sets.length >= 1, 'returning signed-in cache sets user_id immediately');
    assert.strictEqual(sets[0][1].user_id, 'cachedUidOwner');
    assertNoPii(calls);
}

// Sign-out clears user_id with null, not the string "null".
{
    const { window, calls } = loadHook();
    window.WWGaUserId.sync({ uid: 'firebaseUidOwner' });
    window.WWGaUserId.sync(null);
    const sets = userIdSets(calls);
    assert.strictEqual(sets[sets.length - 1][1].user_id, null, 'sign-out clears user_id with null');
    assert.notStrictEqual(sets[sets.length - 1][1].user_id, 'null');
    assert.strictEqual(window.WWGaUserId.userId, null);
}

// Auth can resolve before gtag exists: the hook queues on dataLayer.
{
    const calls = [];
    const localStorage = makeStorage();
    const dataLayer = [];
    const document = {
        readyState: 'complete',
        head: { appendChild() {} },
        addEventListener() {},
        querySelector() { return null; },
        querySelectorAll() { return []; },
        createElement() { return { setAttribute() {}, addEventListener() {} }; }
    };
    const window = {
        dataLayer,
        localStorage,
        document,
        addEventListener() {},
        setInterval: () => 1,
        clearInterval() {},
        setTimeout: () => 1
    };
    vm.runInNewContext(src, {
        window, document, localStorage, console,
        setInterval: window.setInterval, clearInterval: window.clearInterval, setTimeout: window.setTimeout, Promise
    }, { filename: 'ww-ga-userid.js' });
    window.WWGaUserId.sync({ uid: 'uidBeforeGtag' });
    const queued = dataLayer.filter((row) => row && row[0] === 'set' && row[1] && row[1].user_id === 'uidBeforeGtag');
    assert.ok(queued.length >= 1, 'user_id is queued when Auth is ready before gtag');
}

// Auth after GA4: onAuthStateChanged still sets the uid.
{
    let authCb = null;
    const firebase = {
        apps: [{ options: { apiKey: 'AIzaSyDeuNBGHcwU4rFyOcsfGxLHjmEdpADacmc' } }],
        auth() {
            return {
                currentUser: null,
                onAuthStateChanged(cb) { authCb = cb; }
            };
        }
    };
    firebase.auth.currentUser = null;
    const { calls, window } = loadHook({ firebase });
    assert.ok(typeof authCb === 'function', 'hook binds Firebase onAuthStateChanged');
    authCb({ uid: 'lateUid', email: 'owner@example.com', displayName: 'Owner' });
    const sets = userIdSets(calls);
    assert.strictEqual(sets[sets.length - 1][1].user_id, 'lateUid');
    assertNoPii(calls);
    authCb(null);
    assert.strictEqual(userIdSets(calls).slice(-1)[0][1].user_id, null);
    assert.strictEqual(window.WWGaUserId.bound, true);
}

// ww-auth events may include email/name; only uid is forwarded.
{
    const { window, calls, listeners } = loadHook();
    const handlers = listeners['ww-auth'] || [];
    assert.ok(handlers.length >= 1, 'hook listens for the shared ww-auth event');
    handlers[0]({ detail: { user: { uid: 'eventUid', email: 'ray@example.com', name: 'Ray' } } });
    assert.strictEqual(userIdSets(calls).slice(-1)[0][1].user_id, 'eventUid');
    assertNoPii(calls);
}

// Email-shaped values are rejected so PII cannot be used as user_id.
{
    const { window, calls } = loadHook();
    window.WWGaUserId.sync({ uid: 'person@example.com', email: 'person@example.com' });
    assert.strictEqual(userIdSets(calls).length, 0, 'email is never accepted as user_id');
}

console.log('ga4 user-id ok');
