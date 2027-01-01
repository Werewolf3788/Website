/* ============================================================================
   Werewolf Project - GA4 User-ID from Firebase Auth
   File: assets/ww-ga-userid.js

   Signed-in visitors are counted as one GA4 user across PC, tablet, and phone.
   The only identifier sent is the Firebase Auth uid. Email, name, photo, and
   other profile fields are never passed to Google Analytics.

   Works whether Firebase Auth or gtag is ready first:
     - queues user_id on dataLayer until gtag.js arrives
     - waits for Firebase Auth (page SDK, ww-auth, or loads Auth itself)
     - signed in  -> gtag('set', { user_id: uid })
     - signed out -> gtag('set', { user_id: null }) after a signed-in session
     - never signed in -> user_id is left unset
   ========================================================================== */
(function (root) {
    'use strict';
    if (root.WWGaUserId) return;

    var AUTH_CACHE_KEY = 'ww_auth_user_v1';
    var SIGNED_FLAG = 'ww_ga_userid_signed_v1';
    var SDK = 'https://www.gstatic.com/firebasejs/8.10.1/';
    var CFG = {
        apiKey: 'AIzaSyDeuNBGHcwU4rFyOcsfGxLHjmEdpADacmc',
        authDomain: 'entertainment-71888.firebaseapp.com',
        databaseURL: 'https://entertainment-71888-default-rtdb.firebaseio.com',
        projectId: 'entertainment-71888',
        storageBucket: 'entertainment-71888.firebasestorage.app',
        messagingSenderId: '660524340277',
        appId: '1:660524340277:web:ef8f4ed04fa985a4f88d7c'
    };

    var applied = undefined;     // undefined = never applied, null = cleared, string = uid
    var hadSignedIn = false;
    var authBound = false;
    var loadingSdk = false;

    function readFlag() {
        try { return root.localStorage && localStorage.getItem(SIGNED_FLAG) === '1'; } catch (e) { return false; }
    }
    function writeFlag(on) {
        try {
            if (!root.localStorage) return;
            if (on) localStorage.setItem(SIGNED_FLAG, '1');
            else localStorage.removeItem(SIGNED_FLAG);
        } catch (e) { /* private mode */ }
    }
    hadSignedIn = readFlag();

    function uidOnly(user) {
        if (!user) return null;
        var uid = user.uid;
        if (typeof uid !== 'string') return null;
        uid = uid.trim();
        // Firebase uids are opaque tokens. Reject anything that looks like PII.
        if (!uid || uid.length > 128) return null;
        if (uid.indexOf('@') !== -1) return null;
        if (/\s/.test(uid)) return null;
        return uid;
    }

    function ensureGtag() {
        root.dataLayer = root.dataLayer || [];
        if (typeof root.gtag !== 'function') {
            root.gtag = function () { root.dataLayer.push(arguments); };
        }
    }

    function measurementIds() {
        var ids = [];
        var seen = {};
        function add(id) {
            if (!id || seen[id]) return;
            if (!/^G-[A-Z0-9]+$/.test(id)) return;
            seen[id] = true;
            ids.push(id);
        }
        try {
            var scripts = document.querySelectorAll('script[src*="gtag/js"]');
            for (var i = 0; i < scripts.length; i++) {
                var m = String(scripts[i].src || '').match(/[?&]id=(G-[A-Z0-9]+)/);
                if (m) add(m[1]);
            }
        } catch (e) { /* no document */ }
        try {
            var dl = root.dataLayer || [];
            for (var j = 0; j < dl.length; j++) {
                var row = dl[j];
                if (row && row[0] === 'config' && typeof row[1] === 'string') add(row[1]);
            }
        } catch (e2) { /* ignore */ }
        return ids;
    }

    var applying = false;
    function sendUserId(value) {
        if (applying) return;
        applying = true;
        try {
            ensureGtag();
            // Configuration parameter only — never an event property or user_properties field.
            root.gtag('set', { user_id: value });
            var ids = measurementIds();
            for (var i = 0; i < ids.length; i++) {
                root.gtag('config', ids[i], { user_id: value, send_page_view: false });
            }
        } finally {
            applying = false;
        }
    }

    function applyUid(uid) {
        if (uid) {
            if (applied === uid) return uid;
            sendUserId(uid);
            applied = uid;
            hadSignedIn = true;
            writeFlag(true);
            return uid;
        }
        // Never signed in: do not send user_id at all.
        if (!hadSignedIn && applied === undefined) return null;
        if (applied === null) return null;
        sendUserId(null);
        applied = null;
        hadSignedIn = false;
        writeFlag(false);
        return null;
    }

    function sync(user) {
        return applyUid(uidOnly(user));
    }

    function cachedUid() {
        try {
            var cached = JSON.parse((root.localStorage && localStorage.getItem(AUTH_CACHE_KEY)) || 'null');
            return uidOnly(cached);
        } catch (e) { return null; }
    }

    function entertainmentApp() {
        var fb = root.firebase;
        if (!fb) return null;
        var apps = fb.apps || [];
        for (var i = 0; i < apps.length; i++) {
            var opts = apps[i] && apps[i].options;
            if (opts && opts.apiKey === CFG.apiKey) return apps[i];
        }
        return null;
    }

    function bindAuth(auth) {
        if (!auth || authBound) return !!authBound;
        authBound = true;
        try {
            if (auth.currentUser) sync(auth.currentUser);
        } catch (e) { /* currentUser may not be restored yet */ }
        try {
            auth.onAuthStateChanged(function (user) { sync(user); });
        } catch (e2) {
            authBound = false;
            return false;
        }
        return true;
    }

    function attachExistingAuth() {
        var fb = root.firebase;
        if (!fb || typeof fb.auth !== 'function') return false;
        var app = entertainmentApp();
        if (!app) return false;
        try { return bindAuth(fb.auth(app)); }
        catch (e) { return false; }
    }

    function loadScript(src) {
        return new Promise(function (resolve, reject) {
            var existing = document.querySelector('script[src="' + src + '"]');
            if (existing) {
                if (existing.getAttribute('data-ww-loaded') === '1' || root.firebase) { resolve(); return; }
                existing.addEventListener('load', function () { resolve(); });
                existing.addEventListener('error', function () { reject(new Error('load failed: ' + src)); });
                return;
            }
            var s = document.createElement('script');
            s.src = src;
            s.onload = function () { s.setAttribute('data-ww-loaded', '1'); resolve(); };
            s.onerror = function () { reject(new Error('load failed: ' + src)); };
            document.head.appendChild(s);
        });
    }

    function ensureFirebaseAuth() {
        if (attachExistingAuth()) return Promise.resolve(true);
        if (loadingSdk) return Promise.resolve(false);
        loadingSdk = true;
        var start = Promise.resolve();
        if (!root.firebase) start = loadScript(SDK + 'firebase-app.js');
        return start.then(function () {
            if (!root.firebase) throw new Error('Firebase SDK unavailable');
            if (!root.firebase.auth) return loadScript(SDK + 'firebase-auth.js');
        }).then(function () {
            var app = entertainmentApp();
            if (!app) app = (root.firebase.apps && root.firebase.apps.length)
                ? root.firebase.initializeApp(CFG, 'ww-ga-userid')
                : root.firebase.initializeApp(CFG);
            return bindAuth(root.firebase.auth(app));
        }).catch(function () {
            loadingSdk = false;
            return false;
        });
    }

    function hookDataLayer() {
        ensureGtag();
        var dl = root.dataLayer;
        if (!dl || dl.__wwGaUserIdHooked) return;
        var origPush = dl.push;
        dl.push = function () {
            var result = origPush.apply(dl, arguments);
            try {
                if (applying || applied === undefined) return result;
                for (var i = 0; i < arguments.length; i++) {
                    var row = arguments[i];
                    if (row && row[0] === 'config') {
                        // A later config must keep the current User-ID (or the signed-out null).
                        ensureGtag();
                        root.gtag('set', { user_id: applied });
                        break;
                    }
                }
            } catch (e) { /* never break analytics */ }
            return result;
        };
        dl.__wwGaUserIdHooked = true;
    }

    function start() {
        hookDataLayer();
        var early = cachedUid();
        if (early) applyUid(early);

        root.addEventListener('ww-auth', function (e) {
            var profile = e && e.detail ? e.detail.user : null;
            // ww-auth's profile object includes email/name; only uid is used.
            sync(profile && profile.uid ? { uid: profile.uid } : null);
        });

        if (attachExistingAuth()) return;

        var tries = 0;
        var timer = root.setInterval(function () {
            tries++;
            if (attachExistingAuth() || tries > 40) {
                root.clearInterval(timer);
                if (!authBound) ensureFirebaseAuth();
            }
        }, 50);

        // Pages with GA4 but no Firebase SDK (for example PLU codes) still need Auth.
        root.setTimeout(function () {
            if (!authBound) ensureFirebaseAuth();
        }, 1200);
    }

    root.WWGaUserId = {
        sync: sync,
        uidOnly: uidOnly,
        get userId() { return applied === undefined ? null : applied; },
        get bound() { return authBound; }
    };

    start();
})(typeof window !== 'undefined' ? window : globalThis);
