/* ============================================================================
   Werewolf Project - GA4 User-ID from Firebase Auth
   File: assets/ww-ga-userid.js   (loaded by assets/ww-shell.js on every page)

   Signed-in visitors send Firebase Auth uid as GA4 user_id so the same person
   on a PC, tablet, and phone counts as one user. Signed-out visitors send
   user_id null and fall back to normal device / browser counting.

   Only the anonymous uid is sent. Email, display name, and other PII never go
   to Google Analytics. Works whether Auth or gtag becomes ready first.
   ========================================================================== */
(function (root) {
    'use strict';
    if (root.WWGaUserId) return;

    var PROJECT_ID = 'entertainment-71888';
    var API_KEY = 'AIzaSyDeuNBGHcwU4rFyOcsfGxLHjmEdpADacmc';
    var HAD_KEY = 'ww_ga_userid_set';
    var lastApplied;          // undefined = never applied this page
    var pendingUid;           // undefined = auth not resolved yet
    var authBound = false;
    var tries = 0;

    function storageGet() {
        try { return root.sessionStorage && root.sessionStorage.getItem(HAD_KEY); } catch (e) { return null; }
    }
    function storageSet(on) {
        try {
            if (!root.sessionStorage) return;
            if (on) root.sessionStorage.setItem(HAD_KEY, '1');
            else root.sessionStorage.removeItem(HAD_KEY);
        } catch (e) { /* private mode */ }
    }

    function gaPresent() {
        if (typeof root.gtag === 'function') return true;
        if (root.dataLayer && typeof root.dataLayer.push === 'function') return true;
        try {
            return !!(root.document && root.document.querySelector &&
                root.document.querySelector('script[src*="googletagmanager.com/gtag/js"]'));
        } catch (e) { return false; }
    }

    function ensureGtag() {
        if (!gaPresent()) return false;
        root.dataLayer = root.dataLayer || [];
        if (typeof root.gtag !== 'function') {
            root.gtag = function () { root.dataLayer.push(arguments); };
        }
        return true;
    }

    function uidOnly(user) {
        if (!user || user.uid == null || user.uid === '') return null;
        return String(user.uid);
    }

    function apply(uid) {
        var next = uid ? String(uid) : null;
        pendingUid = next;
        if (!ensureGtag()) return false;
        if (lastApplied === next) return true;
        // Never-signed-in visitors: do not send user_id at all.
        if (next == null && lastApplied === undefined && !storageGet()) {
            lastApplied = null;
            api.userId = null;
            return true;
        }
        try {
            root.gtag('set', { user_id: next });
        } catch (e) { return false; }
        lastApplied = next;
        api.userId = next;
        storageSet(!!next);
        return true;
    }

    function onUser(user) {
        apply(uidOnly(user));
    }

    function siteAuth() {
        try {
            var fb = root.firebase;
            if (!fb || !fb.auth || !fb.apps || !fb.apps.length) return null;
            var i, app, opt;
            for (i = 0; i < fb.apps.length; i++) {
                app = fb.apps[i];
                opt = (app && app.options) || {};
                if (opt.projectId === PROJECT_ID || opt.apiKey === API_KEY) return fb.auth(app);
            }
        } catch (e) { /* Firebase not ready */ }
        return null;
    }

    function bindAuth() {
        if (authBound) return true;
        var auth = siteAuth();
        if (!auth || typeof auth.onAuthStateChanged !== 'function') return false;
        authBound = true;
        auth.onAuthStateChanged(function (user) { onUser(user); });
        return true;
    }

    function onWwAuth() {
        var live = null;
        try {
            var auth = siteAuth();
            if (auth) live = auth.currentUser || null;
        } catch (e) { live = null; }
        if (siteAuth()) {
            onUser(live);
            return;
        }
        // Auth SDK not ready: wait. Do not read cached email / name from ww-auth.
    }

    function tick() {
        tries += 1;
        bindAuth();
        if (pendingUid !== undefined) apply(pendingUid);
        if ((authBound && (lastApplied !== undefined || pendingUid === undefined)) || tries > 80) {
            if (api._timer) {
                clearInterval(api._timer);
                api._timer = null;
            }
        }
    }

    function start() {
        bindAuth();
        if (pendingUid !== undefined) apply(pendingUid);
        if (!api._timer) api._timer = setInterval(tick, 250);
        tick();
    }

    var api = {
        userId: null,
        apply: apply,
        onUser: onUser,
        bindAuth: bindAuth,
        start: start,
        _timer: null
    };
    root.WWGaUserId = api;

    if (root.addEventListener) root.addEventListener('ww-auth', onWwAuth);

    if (root.document) {
        if (root.document.readyState === 'loading') {
            root.document.addEventListener('DOMContentLoaded', start);
        } else {
            start();
        }
    } else {
        start();
    }
})(typeof window !== 'undefined' ? window : global);
