/* ============================================================================
 * ww-social.js  -  Shared social core + site-wide instant messenger
 * Lives in:  /assets/ww-social.js   (next to ww-auth.js; ww-shell.js loads it on every page)
 *
 * What it does on EVERY page that loads it:
 *   1. Boots Firebase (reuses the page's app if one exists) and watches sign-in
 *   2. Publishes this user's online presence
 *   3. Shows a floating chat button, unread badge, toast pop-ups and (if allowed)
 *      browser notifications whenever a friend messages you - on any page.
 *
 * Exposes  window.WW  =  { ready, me, db, auth, firebase, config, emailKey, esc,
 *                          loadFirestore(), openChat(key, name), liveProfiles }
 *
 * Profile pictures and names are live: after sign-in this file keeps an RTDB
 * on('value') listener on users/{me} and on each friend's avatar_url / username.
 * Updates rewrite WW.me, localStorage ww_user_avatar, and fire ww-avatar /
 * ww-profile / ww-friend-profile so every page can refresh without a reload.
 *
 * Uses the same Firebase project/app as ww-auth.js, so the sign-in is shared.
 * Friends come from the existing system: users/{key}/friends/{code} and friend_codes/{CODE}.
 * ========================================================================== */
(function () {
  'use strict';
  if (window.WW) return;

  var SCRIPT_SRC = (document.currentScript && document.currentScript.src) || location.href;

  var CONFIG = {
    firebase: {
      apiKey: 'AIzaSyDeuNBGHcwU4rFyOcsfGxLHjmEdpADacmc',
      authDomain: 'entertainment-71888.firebaseapp.com',
      databaseURL: 'https://entertainment-71888-default-rtdb.firebaseio.com',
      projectId: 'entertainment-71888',
      storageBucket: 'entertainment-71888.firebasestorage.app',
      messagingSenderId: '660524340277',
      appId: '1:660524340277:web:ef8f4ed04fa985a4f88d7c'
    },
    fallbackSdk: '10.12.2',
    // Optional: a dedicated sign-in page. Blank = the profile page offers Google sign-in.
    loginUrl: '',
    discordAuthUrl: 'https://ww-discord-auth.onrender.com',   // blank = no Discord button
    profileUrl: new URL('profile.html', SCRIPT_SRC).href
  };

  /* ---------- tiny helpers ---------- */
  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  // raykevin71888@gmail.com  ->  raykevin71888_at_gmail_com   (same scheme as users/{emailKey})
  function emailKey(email) {
    return String(email || '').trim().toLowerCase().replace(/@/g, '_at_').replace(/\./g, '_');
  }
  function loadScript(src) {
    return new Promise(function (res, rej) {
      var s = document.createElement('script');
      s.src = src; s.onload = res;
      s.onerror = function () { rej(new Error('Failed to load ' + src)); };
      document.head.appendChild(s);
    });
  }

  var WW = { config: CONFIG, esc: esc, emailKey: emailKey, me: null };
  window.WW = WW;

  // Script URL that matches whatever Firebase version is already on the page (ww-auth.js uses 8.x namespaced, others use 10.x compat).
  function sdkUrl(name) {
    var v = (window.firebase && firebase.SDK_VERSION) || CONFIG.fallbackSdk;
    return 'https://www.gstatic.com/firebasejs/' + v + '/firebase-' + name + (/^8\./.test(v) ? '' : '-compat') + '.js';
  }
  function waitFor(test, ms) {
    return new Promise(function (res) {
      var t0 = Date.now();
      (function tick() { if (test() || Date.now() - t0 > ms) return res(test()); setTimeout(tick, 80); })();
    });
  }

  var codeCache = {};
  var fsPromise = null;
  WW.loadFirestore = function () {
    if (!fsPromise) {
      fsPromise = (firebase.firestore ? Promise.resolve() : loadScript(sdkUrl('firestore')))
        .then(function () { return firebase.firestore(WW.app); });
    }
    return fsPromise;
  };

  /* ---------- Firebase boot ---------- */
  var readyResolve, readyReject;
  WW.ready = new Promise(function (res, rej) { readyResolve = res; readyReject = rej; });
  WW.ready.catch(function () {}); // avoid unhandled-rejection noise on pages that don't await it

  // friend_codes/{CODE} is the owner's key as plain text (newer records) or an object (older ones).
  WW.pickAvatar = function () {
    for (var i = 0; i < arguments.length; i++) {
      var v = arguments[i];
      if (Array.isArray(v)) { var nested = WW.pickAvatar.apply(WW, v); if (nested) return nested; continue; }
      var s = String(v || '').trim();
      if (!s) continue;
      if (s.indexOf('//') === 0) s = 'https:' + s;
      s = s.replace(/^http:\/\//i, 'https://');
      if (/^(https:\/\/|data:image\/|\/)/i.test(s)) return s;
    }
    return '';
  };
  WW.liveProfiles = {};
  WW.loadFriendAvatar = async function (key, code) {
    if (key && WW.liveProfiles[key] && WW.liveProfiles[key].avatar) return WW.liveProfiles[key].avatar;
    var u = {}, pub = {};
    if (key) { try { u = (await WW.db.ref('users/' + key).once('value')).val() || {}; } catch (e) {} }
    var av = WW.pickAvatar(u.avatar_url, u.photoURL, u.photo_url, u.avatar);
    if (!av && code) {
      try { pub = (await WW.db.ref('accounts/public_profiles/' + String(code).toUpperCase().replace(/[.$#\[\]\/]/g, '')).once('value')).val() || {}; } catch (e) {}
      av = WW.pickAvatar(pub.avatar);
    }
    return av;
  };

  /* ---------- live RTDB profile / avatar ---------- */
  var liveOwn = { ref: null, cb: null };
  var liveFriends = { listRef: null, listCb: null, watches: {} };
  var ownUser = null;

  function syncAvatarCache(av) {
    try {
      if (av) {
        if (localStorage.getItem('ww_user_avatar') !== av) localStorage.setItem('ww_user_avatar', av);
      } else localStorage.removeItem('ww_user_avatar');
    } catch (e) {}
    window.dispatchEvent(new Event('ww-avatar'));
  }

  function paintOwnAvatar(av) {
    if (!av) return;
    var header = document.getElementById('headerUserAvatar');
    if (header && header.getAttribute('src') !== av) header.src = av;
  }

  function applyOwnProfile(u, user) {
    if (!WW.me) return;
    u = u || {};
    var prevAv = WW.me.avatar || '', prevName = WW.me.name || '', prevUser = WW.me.username || '', prevCode = WW.me.friendCode || '';
    WW.me.friendCode = String(u.friend_code || WW.me.friendCode || '').toUpperCase();
    WW.me.username = u.username || '';
    WW.me.avatar = WW.pickAvatar(u.avatar_url, u.photoURL, u.photo_url, u.avatar, user && user.photoURL, WW.me.photoURL) || '';
    WW.me.name = WW.me.username || (user && user.displayName) || (WW.me.email ? WW.me.email.split('@')[0] : WW.me.name);
    WW.me.primary_color = u.primary_color || '';
    WW.me.secondary_color = u.secondary_color || '';
    WW.me.profile = u;
    WW.liveProfiles[WW.me.key] = { key: WW.me.key, code: WW.me.friendCode, username: WW.me.username, name: WW.me.name, avatar: WW.me.avatar };
    var changed = prevAv !== (WW.me.avatar || '') || prevName !== (WW.me.name || '') || prevUser !== (WW.me.username || '') || prevCode !== (WW.me.friendCode || '');
    if (prevAv !== (WW.me.avatar || '')) syncAvatarCache(WW.me.avatar || '');
    paintOwnAvatar(WW.me.avatar);
    if (changed) window.dispatchEvent(new CustomEvent('ww-profile', { detail: { me: WW.me, profile: u, own: true } }));
  }

  function stopOwnLive() {
    if (liveOwn.ref && liveOwn.cb) { try { liveOwn.ref.off('value', liveOwn.cb); } catch (e) {} }
    liveOwn.ref = liveOwn.cb = null;
  }

  function startOwnLive(user) {
    stopOwnLive();
    if (!WW.me || !WW.db) return;
    ownUser = user || ownUser;
    liveOwn.ref = WW.db.ref('users/' + WW.me.key);
    liveOwn.cb = function (snap) { applyOwnProfile(snap.val() || {}, ownUser); };
    liveOwn.ref.on('value', liveOwn.cb, function (e) { console.warn('[WW] live profile', e && e.message); });
  }

  function paintFriendDom(code, state) {
    if (!code || !state) return;
    var safe = String(code).replace(/\\/g, '').replace(/"/g, '');
    document.querySelectorAll('[data-ww-friend-code="' + safe + '"]').forEach(function (el) {
      if (state.avatar) el.setAttribute('data-ww-friend-avatar', state.avatar);
      if (state.name || state.username) el.setAttribute('data-ww-friend-name', state.name || state.username);
      var img = el.tagName === 'IMG' ? el : el.querySelector('img');
      if (img && state.avatar && img.getAttribute('src') !== state.avatar) img.src = state.avatar;
    });
  }

  function stopFriendWatch(key) {
    var w = liveFriends.watches[key];
    if (!w) return;
    w.refs.forEach(function (r, i) { try { r.off('value', w.cbs[i]); } catch (e) {} });
    delete liveFriends.watches[key];
  }

  function watchFriend(key, code) {
    if (!key || !WW.db || liveFriends.watches[key]) return;
    var state = WW.liveProfiles[key] || { key: key, code: String(code || '').toUpperCase(), username: '', name: '', avatar: '' };
    state.code = String(code || state.code || '').toUpperCase();
    WW.liveProfiles[key] = state;
    var refs = [], cbs = [];
    function bump() {
      state.name = state.username || state.name || state.code;
      paintFriendDom(state.code, state);
      friends = null;
      window.dispatchEvent(new CustomEvent('ww-friend-profile', { detail: state }));
      if (UI && !UI.panel.hidden && !openOther && tab === 'site') renderList();
    }
    var avRef = WW.db.ref('users/' + key + '/avatar_url');
    var avCb = function (s) {
      var next = WW.pickAvatar(s.val());
      if (next === state.avatar && state._avReady) return;
      state.avatar = next || state.avatar;
      state._avReady = true;
      bump();
    };
    var nmRef = WW.db.ref('users/' + key + '/username');
    var nmCb = function (s) {
      var n = s.val();
      var next = n ? String(n) : '';
      if (next === state.username && state._nmReady) return;
      if (next) state.username = next;
      state._nmReady = true;
      bump();
    };
    avRef.on('value', avCb, function () {});
    nmRef.on('value', nmCb, function () {});
    refs.push(avRef, nmRef); cbs.push(avCb, nmCb);
    liveFriends.watches[key] = { refs: refs, cbs: cbs, state: state };
  }

  function stopFriendsLive() {
    if (liveFriends.listRef && liveFriends.listCb) { try { liveFriends.listRef.off('value', liveFriends.listCb); } catch (e) {} }
    Object.keys(liveFriends.watches).forEach(stopFriendWatch);
    liveFriends.listRef = liveFriends.listCb = null;
  }

  function startFriendsLive() {
    stopFriendsLive();
    if (!WW.me || !WW.db) return;
    liveFriends.listRef = WW.db.ref('users/' + WW.me.key + '/friends');
    liveFriends.listCb = function (snap) {
      var v = snap.val() || {};
      var jobs = Object.keys(v).map(function (k) {
        var f = v[k] && typeof v[k] === 'object' ? v[k] : {};
        var code = String(f.friend_code || k).toUpperCase();
        return WW.ownerKeyOfCode(code).then(function (key) {
          if (!key || !WW.me || key === WW.me.key) return null;
          watchFriend(key, code);
          return key;
        }).catch(function () { return null; });
      });
      Promise.all(jobs).then(function (keys) {
        var keep = {};
        keys.forEach(function (key) { if (key) keep[key] = true; });
        Object.keys(liveFriends.watches).forEach(function (key) { if (!keep[key]) stopFriendWatch(key); });
        friends = null;
      });
    };
    liveFriends.listRef.on('value', liveFriends.listCb, function (e) { console.warn('[WW] live friends', e && e.message); });
  }

  function stopLiveProfiles() {
    stopOwnLive();
    stopFriendsLive();
    WW.liveProfiles = {};
    ownUser = null;
  }
  WW.ownerKeyOfCode = async function (code) {
    code = String(code || '').toUpperCase(); if (!code) return null;
    if (codeCache[code]) return codeCache[code];
    var db = WW.db, mine = function (k) { return db.ref('users/' + k + '/friend_code').once('value').then(function (s) { return String(s.val() || '').toUpperCase() === code; }).catch(function () { return false; }); };
    var key = null;
    try {
      var raw = (await db.ref('accounts/friend_codes/' + code).once('value')).val();
      // newer records store the user key as plain text; older ones store an object ({ email_key, email, username, avatar_url, ... })
      var toKey = function (x) { x = typeof x === 'string' ? x.trim() : ''; return x.indexOf('@') > -1 ? x.toLowerCase().replace(/\./g, '_').replace('@', '_at_') : x; };
      var cands = typeof raw === 'string' ? [raw] : raw && typeof raw === 'object' ? [raw.email_key, raw.emailKey, raw.user_key, raw.userKey, raw.key, raw.owner, raw.email, raw.uid].map(toKey) : [];
      cands = cands.filter(function (c, i, a) { return c && /^[^.$#\[\]\/]+$/.test(c) && a.indexOf(c) === i; });
      for (var ci = 0; ci < cands.length && !key; ci++) if (await mine(cands[ci])) key = cands[ci];   // the stored value really is that person's user key
    } catch (e) {}
    if (!key) {                                                                          // stored value missing or a login id instead of the user key: find the user who owns this code
      try {
        var q = (await db.ref('users').orderByChild('friend_code').equalTo(code).limitToFirst(1).once('value')).val();
        if (q) key = Object.keys(q)[0];
      } catch (e) {}
    }
    if (key) codeCache[code] = key;
    return key;
  };

  async function boot() {
    // ww-auth.js (loaded by ww-shell.js) brings the Firebase SDK; give it a moment before loading our own.
    await waitFor(function () { return window.firebase; }, 1800);
    if (!window.firebase) await loadScript('https://www.gstatic.com/firebasejs/' + CONFIG.fallbackSdk + '/firebase-app-compat.js');
    var need = [];
    if (!firebase.auth) need.push('auth');
    if (!firebase.database) need.push('database');
    await Promise.all(need.map(function (n) { return loadScript(sdkUrl(n)); }));

    // Reuse the app that already has this project's key, so the session is shared with the rest of the site.
    var app = (firebase.apps || []).filter(function (a) { return a.options && a.options.apiKey === CONFIG.firebase.apiKey; })[0];
    if (!app) app = firebase.apps.length ? firebase.initializeApp(CONFIG.firebase, 'ww-social') : firebase.initializeApp(CONFIG.firebase);
    WW.app = app;
    WW.firebase = firebase;
    WW.auth = firebase.auth(app);
    WW.db = firebase.database(app);

    WW.auth.onAuthStateChanged(async function (user) {
      try {
        if (!user || !user.email) { stopLiveProfiles(); WW.me = null; try { localStorage.removeItem('ww_user_avatar'); window.dispatchEvent(new Event('ww-avatar')); } catch (e) {} teardownMessenger(); readyResolve(WW); return; }
        var key = emailKey(user.email);
        var me = { uid: user.uid, email: user.email, key: key, photoURL: user.photoURL || '', friendCode: '', username: '', name: '', avatar: '' };
        try {
          var u = (await WW.db.ref('users/' + key).once('value')).val() || {};
          me.friendCode = String(u.friend_code || '').toUpperCase();
          me.username = u.username || '';
          me.avatar = WW.pickAvatar(u.avatar_url, user.photoURL) || '';
          me.primary_color = u.primary_color || '';
          me.profile = u;
        } catch (e) { /* rules may hide it; fine */ }
        me.name = me.username || user.displayName || user.email.split('@')[0];
        try { var av = me.avatar || user.photoURL || ''; if (av && localStorage.getItem('ww_user_avatar') !== av) { localStorage.setItem('ww_user_avatar', av); window.dispatchEvent(new Event('ww-avatar')); } } catch (e) {}
        WW.me = me;
        startOwnLive(user);
        startFriendsLive();
        startPresence(me);
        readyResolve(WW);
        startMessenger();
      } catch (e) { console.warn('[WW] auth handler', e); readyResolve(WW); }
    });
  }

  function startPresence(me) {
    var ServerValue = firebase.database.ServerValue;
    WW.db.ref('.info/connected').on('value', function (s) {
      if (!s.val()) return;
      var r = WW.db.ref('accounts/presence/' + me.key);
      r.onDisconnect().set({ online: false, ts: ServerValue.TIMESTAMP }).then(function () {
        r.set({ online: true, ts: ServerValue.TIMESTAMP });
      }).catch(function () {});
    });
  }

  /* =========================================================================
   * MESSENGER (Shadow DOM so it never clashes with page CSS)
   * Data:
   *   messages/{threadId}/{pushId} = { from, text, ts }          threadId = sorted keys joined by "__"
   *   userThreads/{me}/{other}     = { name, last, ts, unread, lastFrom }
   *   friend_codes/{CODE}          = emailKey   (existing, maintained by Settings)
   * ======================================================================= */
  var UI = null;                       // {host, root, els...}
  var threadsRef = null, threadsCb = null, msgsRef = null, msgsCb = null;
  var threads = {}, seen = {}, firstThreads = true;
  var friends = null;                  // [{key,name,code}]
  var openOther = null, openName = '';

  var CSS = [
    ':host{all:initial}',
    '*{box-sizing:border-box;font-family:Inter,-apple-system,Segoe UI,Roboto,sans-serif}',
    '.fab{position:fixed;right:16px;bottom:calc(16px + var(--ww-fab-lift,0px) + env(safe-area-inset-bottom));width:56px;height:56px;border-radius:50%;border:0;background:#ff5f1f;color:#fff;font-size:24px;cursor:pointer;box-shadow:0 8px 24px rgba(0,0,0,.5);z-index:2147483000;display:flex;align-items:center;justify-content:center}',
    '.fab:active{transform:scale(.96)}',
    '.badge{position:absolute;top:-4px;right:-4px;min-width:22px;height:22px;padding:0 6px;border-radius:11px;background:#ef4444;color:#fff;font-size:12px;font-weight:800;display:flex;align-items:center;justify-content:center;border:2px solid #0b0b10}',
    '.panel{position:fixed;right:16px;bottom:calc(84px + var(--ww-fab-lift,0px) + env(safe-area-inset-bottom));width:380px;max-width:calc(100vw - 24px);height:560px;max-height:calc(100vh - 110px);background:#14141b;color:#e8ecf3;border:1px solid rgba(255,255,255,.14);border-radius:18px;box-shadow:0 24px 60px rgba(0,0,0,.7);z-index:2147483001;display:flex;flex-direction:column;overflow:hidden}',
    '.panel[hidden],.badge[hidden],[hidden]{display:none!important}',
    '@media(max-width:640px){.panel{inset:0;right:0;bottom:0;width:100%;max-width:100%;height:100%;max-height:100%;border-radius:0}}',
    '.hd{display:flex;align-items:center;gap:8px;padding:12px 14px;border-bottom:1px solid rgba(255,255,255,.1);padding-top:calc(12px + env(safe-area-inset-top))}',
    '.hd .t{flex:1;font-weight:800;font-size:15px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
    '.ib{background:rgba(255,255,255,.08);border:0;color:#e8ecf3;width:36px;height:36px;border-radius:10px;font-size:16px;cursor:pointer}',
    '.ib:hover{background:rgba(255,95,31,.35)}',
    '.list{flex:1;overflow-y:auto}',
    '.sec{padding:10px 14px 4px;font-size:11px;font-weight:800;text-transform:uppercase;letter-spacing:.08em;color:#9aa4b2}',
    '.row{display:flex;align-items:center;gap:12px;padding:10px 14px;cursor:pointer;border-bottom:1px solid rgba(255,255,255,.05)}',
    '.row:hover{background:rgba(255,255,255,.05)}',
    '.av{width:40px;height:40px;border-radius:50%;background:linear-gradient(135deg,#ff5f1f,#9e3a12);color:#fff;font-weight:800;display:flex;align-items:center;justify-content:center;flex:none;position:relative;overflow:hidden}',
    '.av img{width:100%;height:100%;object-fit:cover;display:block}',
    '.dot{position:absolute;right:-1px;bottom:-1px;width:12px;height:12px;border-radius:50%;background:#10b981;border:2px solid #14141b}',
    '.meta{min-width:0;flex:1}',
    '.nm{font-weight:700;font-size:14px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
    '.pv{font-size:12px;color:#9aa4b2;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
    '.un{background:#ef4444;color:#fff;border-radius:10px;padding:1px 7px;font-size:11px;font-weight:800}',
    '.empty{padding:28px 18px;text-align:center;color:#9aa4b2;font-size:13px}',
    '.tabs{display:flex;gap:6px;padding:8px 12px;border-bottom:1px solid rgba(255,255,255,.1)}',
    '.tab{flex:1;border:1px solid rgba(255,255,255,.14);background:transparent;color:inherit;border-radius:999px;padding:6px 10px;font-weight:700;font-size:13px;cursor:pointer}',
    '.tab.on{background:#ff5f1f;border-color:#ff5f1f;color:#fff}.tab.dc.on{background:#5865f2;border-color:#5865f2}',
    '.m .who{display:block;font-size:11px;font-weight:700;opacity:.75;margin-bottom:2px}.m img{max-width:100%;max-height:220px;border-radius:8px;display:block;margin-top:4px}.m a{color:#93c5fd;word-break:break-all}.m.me a{color:#fff}',
    '.m .cp{display:inline-block;margin:3px 0 3px 6px;vertical-align:middle;background:rgba(255,255,255,.14);color:inherit;border:1px solid rgba(255,255,255,.25);border-radius:8px;padding:2px 8px;font-size:12px;font-weight:700;cursor:pointer;white-space:nowrap}.m .cp:hover{background:rgba(255,255,255,.25)}.m .cp.ok{background:#10b981;border-color:#10b981;color:#fff}',
    '.m .emb{border-left:3px solid #5865f2;padding-left:8px;margin-top:4px;font-size:13px;opacity:.9}',
    '.empty a{display:inline-block;margin-top:10px;background:#5865f2;color:#fff;border-radius:10px;padding:8px 14px;font-weight:700;text-decoration:none;font-size:13px}',
    '.addf{padding:12px 14px;border-bottom:1px solid rgba(255,255,255,.1);display:flex;flex-direction:column;gap:8px}',
    '.addf .mine{display:flex;align-items:center;gap:8px;font-size:13px;color:#9aa4b2}.addf .mine b{color:#ff8a4c;font-family:ui-monospace,Consolas,monospace;font-size:14px;letter-spacing:.04em}',
    '.addf .mine button,.rq button{border:1px solid rgba(255,255,255,.2);background:rgba(255,255,255,.08);color:inherit;border-radius:8px;padding:4px 10px;font-weight:700;font-size:12px;cursor:pointer}',
    '.addf .in{display:flex;gap:8px}.addf input{font-size:15px;padding:8px 10px;text-transform:uppercase}',
    '.addf .msg{font-size:12px;min-height:0}.addf .msg.ok{color:#34d399}.addf .msg.bad{color:#f87171}',
    '.rq{display:flex;align-items:center;gap:8px;padding:8px 14px;border-bottom:1px solid rgba(255,255,255,.05)}.rq .nm{flex:1}.rq .acc{background:#ff5f1f;border-color:#ff5f1f;color:#fff}',
    '.chat{flex:1;display:flex;flex-direction:column;min-height:0}',
    '.msgs{flex:1;overflow-y:auto;padding:12px;display:flex;flex-direction:column;gap:6px}',
    '.m{max-width:80%;padding:8px 12px;border-radius:14px;font-size:14px;line-height:1.35;white-space:pre-wrap;word-break:break-word;background:rgba(255,255,255,.09);align-self:flex-start}',
    '.m.me{align-self:flex-end;background:#ff5f1f;color:#fff}',
    '.m small{display:block;opacity:.6;font-size:10px;margin-top:2px}',
    'form{display:flex;gap:8px;padding:10px;border-top:1px solid rgba(255,255,255,.1);padding-bottom:calc(10px + env(safe-area-inset-bottom))}',
    'input{flex:1;min-width:0;background:rgba(255,255,255,.08);border:1px solid rgba(255,255,255,.12);color:#fff;border-radius:12px;padding:10px 12px;font-size:16px;outline:none}',
    'input:focus{border-color:#ff5f1f}',
    '.send{background:#ff5f1f;color:#fff;border:0;border-radius:12px;padding:0 16px;font-weight:800;cursor:pointer}',
    '.toasts{position:fixed;top:calc(12px + env(safe-area-inset-top));right:12px;display:flex;flex-direction:column;gap:8px;z-index:2147483002;width:320px;max-width:calc(100vw - 24px)}',
    '.toast{background:#14141b;color:#e8ecf3;border:1px solid rgba(255,95,31,.55);border-left:4px solid #ff5f1f;border-radius:12px;padding:10px 12px;box-shadow:0 12px 30px rgba(0,0,0,.6);cursor:pointer;animation:in .25s ease}',
    '.toast b{display:block;font-size:13px}.toast span{font-size:13px;color:#c7cfda;display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
    '@keyframes in{from{transform:translateY(-10px);opacity:0}to{transform:none;opacity:1}}',
    '@media(prefers-color-scheme:light){.panel,.toast{background:#fff;color:#12151c;border-color:rgba(0,0,0,.15)}.hd,form{border-color:rgba(0,0,0,.1)}.row{border-color:rgba(0,0,0,.06)}.row:hover{background:rgba(0,0,0,.04)}.m{background:rgba(0,0,0,.07)}.m.me{background:#ff5f1f}.ib{background:rgba(0,0,0,.07);color:#12151c}input{background:rgba(0,0,0,.05);border-color:rgba(0,0,0,.15);color:#12151c}.toast span{color:#445}.dot{border-color:#fff}}'
  ].join('\n');

  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }

  /* Message text with clickable links + a one-tap "Copy" button for each link
   * (for people whose Ctrl+C doesn't work). Built with DOM nodes, never innerHTML. */
  var URL_RE = /\bhttps?:\/\/[^\s<>"']+/gi;
  function copyText(text) {
    if (navigator.clipboard && window.isSecureContext) {
      return navigator.clipboard.writeText(text).then(function () { return true; }, function () { return legacyCopy(text); });
    }
    return Promise.resolve(legacyCopy(text));
  }
  function legacyCopy(text) {
    try {
      var ta = document.createElement('textarea');
      ta.value = text; ta.setAttribute('readonly', ''); ta.style.position = 'fixed'; ta.style.top = '-1000px';
      document.body.appendChild(ta); ta.select(); ta.setSelectionRange(0, text.length);
      var ok = document.execCommand('copy'); ta.remove(); return !!ok;
    } catch (e) { return false; }
  }
  function appendRichText(b, text) {
    text = String(text || ''); var last = 0, m; URL_RE.lastIndex = 0;
    while ((m = URL_RE.exec(text))) {
      var url = m[0].replace(/[.,!?;:)\]]+$/, ''); // don't swallow trailing punctuation
      if (m.index > last) b.appendChild(document.createTextNode(text.slice(last, m.index)));
      var a = el('a', null, url); a.href = url; a.target = '_blank'; a.rel = 'noopener noreferrer';
      var c = el('button', 'cp', '📋 Copy'); c.type = 'button'; c.title = 'Copy link';
      (function (u, btn, link) {
        btn.onclick = function (e) {
          e.stopPropagation();
          copyText(u).then(function (ok) {
            if (ok) { btn.textContent = '✓ Copied'; btn.classList.add('ok'); }
            else { // last resort: highlight the link so it can be right-click / long-press copied
              var r = document.createRange(); r.selectNodeContents(link);
              var sel = (UI && UI.root.getSelection) ? UI.root.getSelection() : window.getSelection();
              try { sel.removeAllRanges(); sel.addRange(r); } catch (_) {}
              btn.textContent = 'Right-click → Copy';
            }
            setTimeout(function () { btn.textContent = '📋 Copy'; btn.classList.remove('ok'); }, 2200);
          });
        };
      })(url, c, a);
      b.appendChild(a); b.appendChild(c);
      last = m.index + url.length; URL_RE.lastIndex = last;
    }
    if (last < text.length) b.appendChild(document.createTextNode(text.slice(last)));
  }

  function startMessenger() {
    if (UI || !WW.me) return;
    var host = document.createElement('div');
    host.id = 'ww-social-host';
    var root = host.attachShadow({ mode: 'open' });
    var style = document.createElement('style'); style.textContent = CSS; root.appendChild(style);

    var fab = el('button', 'fab'); fab.setAttribute('aria-label', 'Messages'); fab.textContent = '💬';
    var badge = el('span', 'badge'); badge.hidden = true; fab.appendChild(badge);

    var panel = el('div', 'panel'); panel.hidden = true;
    var hd = el('div', 'hd');
    var back = el('button', 'ib', '‹'); back.hidden = true; back.setAttribute('aria-label', 'Back');
    var title = el('div', 't', 'Messages');
    var view = el('button', 'ib', '👤'); view.hidden = true; view.title = 'View profile';
    var bell = el('button', 'ib', '🔔'); bell.title = 'Enable desktop notifications';
    var close = el('button', 'ib', '✕'); close.setAttribute('aria-label', 'Close');
    hd.append(back, title, view, bell, close);

    var list = el('div', 'list');
    var chat = el('div', 'chat'); chat.hidden = true;
    var msgs = el('div', 'msgs');
    var form = document.createElement('form');
    var input = document.createElement('input'); input.placeholder = 'Message…'; input.maxLength = 1000; input.autocomplete = 'off';
    var send = el('button', 'send', 'Send'); send.type = 'submit';
    form.append(input, send);
    chat.append(msgs, form);
    var tabs = el('div', 'tabs'), tSite = el('button', 'tab on', '💬 Site'), tDisc = el('button', 'tab dc', '🎮 Discord');
    tabs.append(tSite, tDisc); if (!CONFIG.discordAuthUrl) tabs.hidden = true;
    tSite.onclick = function () { setTab('site'); }; tDisc.onclick = function () { setTab('discord'); };
    panel.append(hd, tabs, list, chat);

    var toasts = el('div', 'toasts');
    root.append(fab, panel, toasts);
    document.body.appendChild(host);

    UI = { host: host, fab: fab, badge: badge, panel: panel, title: title, back: back, view: view, bell: bell,
           list: list, chat: chat, msgs: msgs, form: form, input: input, toasts: toasts, tabs: tabs, tSite: tSite, tDisc: tDisc };

    fab.onclick = function () { panel.hidden ? openPanel() : closePanel(); };
    close.onclick = closePanel;
    back.onclick = showList;
    view.onclick = function () { if (openOther) location.href = CONFIG.profileUrl + '?u=' + encodeURIComponent(openOther); };
    bell.onclick = askNotify;
    if (!('Notification' in window) || Notification.permission !== 'default') bell.hidden = true;
    form.onsubmit = function (e) {
      e.preventDefault();
      var t = input.value; input.value = '';
      if (DC.open) sendDiscord(t); else if (openOther) sendMsg(openOther, openName, t);
    };

    watchThreads();
    watchRequests();
    syncFriendChips();
  }

  function teardownMessenger() {
    if (threadsRef && threadsCb) threadsRef.off('value', threadsCb);
    if (msgsRef && msgsCb) msgsRef.off('child_added', msgsCb);
    threadsRef = msgsRef = null; threads = {}; seen = {}; firstThreads = true; friends = null; openOther = null;
    if (reqRef) { try { reqRef.off(); } catch (e) {} reqRef = null; } reqs = {}; firstReqs = true; addBox = null;
    if (UI) { UI.host.remove(); UI = null; }
  }

  function totalUnread() {
    return Object.keys(threads).reduce(function (n, k) { return n + (threads[k].unread || 0); }, 0);
  }

  function refreshBadge() {
    if (!UI) return;
    var n = totalUnread() + pendingReqs().length;
    UI.badge.hidden = n === 0;
    UI.badge.textContent = n > 99 ? '99+' : String(n);
    var base = document.title.replace(/^\(\d+\)\s*/, '');
    document.title = n ? '(' + n + ') ' + base : base;
  }

  function watchThreads() {
    threadsRef = WW.db.ref('social/userThreads/' + WW.me.key);
    threadsCb = function (snap) {
      threads = snap.val() || {};
      refreshBadge();
      Object.keys(threads).forEach(function (k) {
        var t = threads[k], prev = seen[k] ? seen[k].unread || 0 : 0;
        var viewing = UI && !UI.panel.hidden && openOther === k;
        if (!firstThreads && (t.unread || 0) > prev && t.lastFrom !== WW.me.key) {
          if (viewing) { markRead(k); }
          else notify(k, t);
        }
        seen[k] = { unread: t.unread || 0 };
      });
      firstThreads = false;
      if (UI && !UI.panel.hidden && !openOther) renderList();
    };
    threadsRef.on('value', threadsCb);
  }

  function notify(k, t) {
    toast(k, t.name || 'New message', t.last || '');
    if ('Notification' in window && Notification.permission === 'granted' && document.hidden) {
      try {
        var n = new Notification(t.name || 'New message', { body: t.last || '', tag: 'ww-' + k });
        n.onclick = function () { window.focus(); openChat(k, t.name); n.close(); };
      } catch (e) {}
    }
  }

  function toast(k, name, text, isRequest) {
    if (!UI) return;
    var t = el('div', 'toast'); t.append(el('b', null, name), el('span', null, text));
    t.onclick = function () { t.remove(); if (isRequest) WW.openAddFriend(); else openChat(k, name); };
    UI.toasts.appendChild(t);
    setTimeout(function () { t.remove(); }, 7000);
  }

  function askNotify() {
    if (!('Notification' in window)) return;
    Notification.requestPermission().then(function (p) { if (p !== 'default' && UI) UI.bell.hidden = true; });
  }

  function initial(name) { return (String(name || '?').trim()[0] || '?').toUpperCase(); }
  function ago(ts) {
    if (!ts) return '';
    var m = Math.floor((Date.now() - ts) / 60000);
    if (m < 1) return 'now'; if (m < 60) return m + 'm';
    var h = Math.floor(m / 60); if (h < 24) return h + 'h';
    return Math.floor(h / 24) + 'd';
  }

  async function loadFriends() {
    if (friends) return friends;
    var out = [];
    try {
      var v = (await WW.db.ref('users/' + WW.me.key + '/friends').once('value')).val() || {};
      await Promise.all(Object.keys(v).map(async function (k) {
        var f = v[k] && typeof v[k] === 'object' ? v[k] : {};
        var code = String(f.friend_code || k).toUpperCase();
        var key = await WW.ownerKeyOfCode(code);
        if (key && key !== WW.me.key) {
          var live = WW.liveProfiles[key] || {};
          var av = live.avatar || await WW.loadFriendAvatar(key, code);
          out.push({ key: key, code: code, name: live.username || live.name || f.username || code, avatar: av || WW.pickAvatar(f.avatar_url) });
        }
      }));
    } catch (e) { console.warn('[WW] friends', e); }
    friends = out.sort(function (a, b) { return a.name.localeCompare(b.name); });
    return friends;
  }

  /* ---------- friends by friend code (same records as Settings) ----------
   *   users/{me}/friends/{CODE}                = { friend_code, username, avatar_url, added_at }
   *   accounts/friend_requests/{theirKey}/{MY} = { from_key, from_code, username, avatar_url, at, status }  */
  var reqRef = null, reqs = {}, firstReqs = true, addBox = null;
  function pendingReqs() {
    return Object.keys(reqs).filter(function (c) { var r = reqs[c]; return r && r.from_key && /^[A-Z0-9]{8}$/.test(c); })
      .map(function (c) { return { code: c, username: reqs[c].username || '', avatar: reqs[c].avatar_url || '', key: reqs[c].from_key }; });
  }
  function watchRequests() {
    reqRef = WW.db.ref('accounts/friend_requests/' + WW.me.key);
    reqRef.on('value', async function (s) {
      var v = s.val() || {}, mine = {};
      try { mine = (await WW.db.ref('users/' + WW.me.key + '/friends').once('value')).val() || {}; } catch (e) {}
      Object.keys(v).forEach(function (c) { if (mine[c]) delete v[c]; });   // already friends: nothing to accept
      if (!firstReqs) Object.keys(v).forEach(function (c) { if (!reqs[c] && UI) toast(null, '👥 Friend request', (v[c].username || c) + ' wants to be friends', true); });
      reqs = v; firstReqs = false; refreshBadge();
      if (UI && !UI.panel.hidden && !openOther && tab === 'site') renderList();
    }, function (e) { console.warn('[WW] friend requests', e && e.message); });
  }
  function cleanCode(raw) {
    var t = String(raw || '').toUpperCase(), m = t.match(/\b[A-Z0-9]{8}\b/) || t.replace(/[^A-Z0-9]/g, '').match(/^[A-Z0-9]{8}$/);
    return m ? m[0] : t.replace(/[^A-Z0-9]/g, '');
  }
  WW.addFriend = async function (raw) {
    var code = cleanCode(raw), me = WW.me;
    if (!me) return { ok: false, msg: 'Sign in first, then add your friend.' };
    if (!/^[A-Z0-9]{8}$/.test(code)) return { ok: false, msg: 'A friend code is 8 letters and numbers. Check it and try again.' };
    if (code === me.friendCode) return { ok: false, msg: 'That is your own code. Send it to a friend instead.' };
    var db = WW.db;
    if ((await db.ref('users/' + me.key + '/friends/' + code).once('value')).exists()) return { ok: false, msg: 'Already on your friends list.' };
    var raw0 = (await db.ref('accounts/friend_codes/' + code).once('value')).val();
    if (raw0 == null || raw0 === '') return { ok: false, msg: 'No player has the code ' + code + '. Check it with your friend (0 vs O, 1 vs I).' };
    var fk = await WW.ownerKeyOfCode(code);
    if (fk === me.key) return { ok: false, msg: 'That is your own code.' };
    var prof = {}; if (fk) { try { prof = (await db.ref('users/' + fk).once('value')).val() || {}; } catch (e) {} }
    var snap = raw0 && typeof raw0 === 'object' ? raw0 : {};
    var f = { friend_code: code, username: String(prof.username || snap.username || snap.display_name || code).slice(0, 32), avatar_url: String(prof.avatar_url || snap.avatar_url || ''), added_at: Date.now() };
    await db.ref('users/' + me.key + '/friends/' + code).set(f);
    var sent = false;
    if (fk && me.friendCode) {
      try {
        if (reqs[code]) await db.ref('accounts/friend_requests/' + me.key + '/' + code).remove();   // they asked first: this accepts it
        else if (!(await db.ref('users/' + fk + '/friends/' + me.friendCode).once('value')).exists()) {
          await db.ref('accounts/friend_requests/' + fk + '/' + me.friendCode).set({ from_key: me.key, from_code: me.friendCode, username: me.name || me.friendCode, avatar_url: me.avatar || '', at: Date.now(), status: 'pending' });
          sent = true;
        }
      } catch (e) { console.warn('[WW] friend request', e && e.message); }
    }
    friends = null;
    return { ok: true, msg: 'Added ' + f.username + '.' + (sent ? ' A friend request was sent so you show up on their list too.' : '') };
  };
  async function acceptRequest(code) {
    var r = reqs[code]; if (!r) return;
    try {
      var owner = await WW.ownerKeyOfCode(code);
      if (owner && owner !== r.from_key) { await declineRequest(code); return; }
      await WW.db.ref('users/' + WW.me.key + '/friends/' + code).set({ friend_code: code, username: String(r.username || code).slice(0, 32), avatar_url: String(r.avatar_url || ''), added_at: Date.now() });
      await WW.db.ref('accounts/friend_requests/' + WW.me.key + '/' + code).remove();
      friends = null;
    } catch (e) { console.warn('[WW] accept', e && e.message); }
  }
  async function declineRequest(code) {
    try { await WW.db.ref('accounts/friend_requests/' + WW.me.key + '/' + code).remove(); } catch (e) {}
  }
  function friendBox() {
    if (addBox) return addBox;
    var box = el('div', 'addf'), mine = el('div', 'mine'), code = WW.me.friendCode;
    mine.append(document.createTextNode('Your friend code: '), el('b', null, code || '…'));
    if (code) { var cp = el('button', null, '📋 Copy'); cp.type = 'button'; cp.onclick = function () { copyText(code).then(function () { cp.textContent = '✓ Copied'; setTimeout(function () { cp.textContent = '📋 Copy'; }, 2000); }); }; mine.appendChild(cp); }
    var row = el('form', 'in'), inp = document.createElement('input'), go = el('button', 'send', 'Add friend'), msg = el('div', 'msg');
    row.style.cssText = 'padding:0;border:0'; inp.placeholder = "Friend's code (8 letters/numbers)"; inp.maxLength = 40; inp.autocomplete = 'off'; go.type = 'submit';
    row.append(inp, go);
    row.onsubmit = async function (e) {
      e.preventDefault(); if (!inp.value.trim()) return;
      go.disabled = true; go.textContent = 'Adding…'; msg.className = 'msg'; msg.textContent = '';
      var r; try { r = await WW.addFriend(inp.value); } catch (err) { r = { ok: false, msg: /permission/i.test(String(err && (err.code || err.message))) ? 'The database refused the save. Sign out, sign in again and retry.' : 'Could not add that friend. Try again.' }; }
      go.disabled = false; go.textContent = 'Add friend'; msg.className = 'msg ' + (r.ok ? 'ok' : 'bad'); msg.textContent = r.msg;
      if (r.ok) { inp.value = ''; var keep = addBox; renderList().then(function () { if (keep) keep.querySelector('.msg').textContent = r.msg; }); }
    };
    box.append(mine, row, msg); addBox = box; UI.addInput = inp; return box;
  }
  // header chips on every page ("👥 #CODE") open the messenger straight at the add-friend box
  WW.openAddFriend = function () {
    if (!UI) return;
    if (UI.panel.hidden) openPanel();
    if (tab !== 'site') setTab('site'); else if (openOther) showList();
    setTimeout(function () { if (UI && UI.addInput) UI.addInput.focus(); }, 60);
  };
  function syncFriendChips() {
    var code = WW.me && WW.me.friendCode;
    document.querySelectorAll('[data-ww-fcode]').forEach(function (n) { n.textContent = code ? '#' + code : 'Add friend'; });
  }
  window.addEventListener('ww-shell-rendered', function () { setTimeout(syncFriendChips, 0); });
  document.addEventListener('ww-acct-mounted', syncFriendChips);
  document.addEventListener('click', function (e) {
    var t = e.target.closest && e.target.closest('[data-ww-friend]');
    if (!t) return; e.preventDefault();
    if (WW.me && UI) WW.openAddFriend(); else if (window.WWAuth) window.WWAuth.signIn();
  });

  async function renderList() {
    if (!UI) return;
    var fr = await loadFriends();
    if (!UI || tab !== 'site') return;
    var L = UI.list; L.textContent = '';
    L.appendChild(friendBox());
    var pr = pendingReqs();
    if (pr.length) {
      L.appendChild(el('div', 'sec', 'Friend requests'));
      pr.forEach(function (r) {
        var row = el('div', 'rq'), av = el('div', 'av'), nm = el('div', 'nm');
        paintAvatar(av, r.username || r.code, r.avatar);
        if (!r.avatar) WW.loadFriendAvatar(r.key, r.code).then(function (url) { if (url) paintAvatar(av, r.username || r.code, url); }).catch(function () {});
        nm.append(el('div', 'nm', r.username || r.code), el('div', 'pv', r.code));
        var ok = el('button', 'acc', 'Accept'), no = el('button', null, 'Decline'); ok.type = no.type = 'button';
        ok.onclick = function () { ok.disabled = no.disabled = true; acceptRequest(r.code); };
        no.onclick = function () { ok.disabled = no.disabled = true; declineRequest(r.code); };
        row.append(av, nm, ok, no); L.appendChild(row);
      });
    }
    var keys = Object.keys(threads).sort(function (a, b) { return (threads[b].ts || 0) - (threads[a].ts || 0); });
    if (keys.length) {
      L.appendChild(el('div', 'sec', 'Conversations'));
      keys.forEach(function (k) {
        var frMatch = fr.filter(function (f) { return f.key === k; })[0];
        L.appendChild(rowFor(k, threads[k].name || k, threads[k].last, threads[k].ts, threads[k].unread, codeForKey(k), frMatch && frMatch.avatar));
      });
    }
    var rest = fr.filter(function (f) { return !threads[f.key]; });
    if (rest.length) {
      L.appendChild(el('div', 'sec', 'Friends'));
      rest.forEach(function (f) { L.appendChild(rowFor(f.key, f.name, 'Say hi', 0, 0, f.code, f.avatar)); });
    }
    if (!keys.length && !rest.length) L.appendChild(el('div', 'empty', 'No friends to message yet. Add one with their friend code above.'));
    // presence dots
    L.querySelectorAll('.av').forEach(function (av) {
      var k = av.dataset.key;
      WW.db.ref('accounts/presence/' + k + '/online').once('value').then(function (s) {
        if (s.val() === true) av.appendChild(el('span', 'dot'));
      }).catch(function () {});
    });
  }

  function codeForKey(key) {
    var f = (friends || []).filter(function (x) { return x.key === key; })[0];
    return f ? f.code : '';
  }
  function avatarForKey(key) {
    if (WW.liveProfiles[key] && WW.liveProfiles[key].avatar) return WW.liveProfiles[key].avatar;
    var f = (friends || []).filter(function (x) { return x.key === key; })[0];
    return f ? (f.avatar || '') : '';
  }
  function paintAvatar(av, name, url) {
    var dot = av.querySelector('.dot');
    av.textContent = '';
    if (url) {
      var img = document.createElement('img'); img.alt = ''; img.referrerPolicy = 'no-referrer'; img.src = url;
      img.onerror = function () { av.textContent = initial(name); if (dot) av.appendChild(dot); };
      av.appendChild(img);
    } else av.textContent = initial(name);
    if (dot) av.appendChild(dot);
  }
  function rowFor(key, name, preview, ts, unread, code, avatar) {
    var r = el('div', 'row');
    var av = el('div', 'av'); av.dataset.key = key;
    paintAvatar(av, name, avatar);
    if (!avatar) WW.loadFriendAvatar(key, code).then(function (url) { if (url) paintAvatar(av, name, url); }).catch(function () {});
    var meta = el('div', 'meta'); meta.append(el('div', 'nm', name), el('div', 'pv', preview || ''));
    r.append(av, meta);
    if (unread) r.appendChild(el('span', 'un', String(unread)));
    else if (ts) r.appendChild(el('span', 'pv', ago(ts)));
    r.onclick = function () { openChat(key, name); };
    if (code) {
      var openCard = function (e) {
        e.preventDefault(); e.stopPropagation();
        if (window.WWFriend) WWFriend.open({ code: code, name: name, avatar: avatar || avatarForKey(key) });
        else openChat(key, name);
      };
      av.style.cursor = 'pointer';
      av.onclick = openCard;
      meta.querySelector('.nm').style.cursor = 'pointer';
      meta.querySelector('.nm').onclick = openCard;
    }
    return r;
  }

  function showList() {
    if (msgsRef && msgsCb) msgsRef.off('child_added', msgsCb);
    msgsRef = null; openOther = null;
    stopDiscord();
    UI.chat.hidden = true; UI.list.hidden = false; UI.back.hidden = true; UI.view.hidden = true;
    UI.tabs.hidden = !CONFIG.discordAuthUrl;
    UI.title.textContent = 'Messages';
    if (tab === 'discord') renderDiscord(); else renderList();
  }

  /* ---------- Discord pill: the bridged Discord server's channels (through the login server's bot) ---------- */
  var tab = 'site', DC = { chans: null, guild: null, me: null, open: null, last: '', timer: null, busy: false };
  function setTab(t) { tab = t; UI.tSite.classList.toggle('on', t === 'site'); UI.tDisc.classList.toggle('on', t === 'discord'); showList(); }
  async function bridge(path, body) {
    var u = (WW.auth || firebase.auth()).currentUser; if (!u) return { status: 401, error: 'signin' };
    body = body || {}; body.idToken = await u.getIdToken();
    try {
      var r = await fetch(CONFIG.discordAuthUrl + '/bridge/' + path, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(body) });
      var j = {}; try { j = await r.json(); } catch (e) {} j.status = r.status; return j;
    } catch (e) { return { status: 0, error: 'offline' }; }
  }
  function discordProblem(j) {
    var box = el('div', 'empty'), a;
    if (j.error === 'notlinked') { box.textContent = 'Connect your Discord account to read and send the server’s messages here, without installing Discord.'; box.appendChild(document.createElement('br')); a = el('a', null, 'Connect Discord in Settings'); a.href = new URL('../security/setting.html', SCRIPT_SRC).href; box.appendChild(a); }
    else if (j.error === 'notmember') { box.textContent = 'Your Discord account is connected, but it is not in ' + (j.guild || 'the server') + ' yet.'; box.appendChild(document.createElement('br')); a = el('a', null, 'Join the server'); a.href = j.invite; a.target = '_blank'; a.rel = 'noopener'; box.appendChild(a); }
    else if (j.error === 'nobot') box.textContent = 'Discord setup step 1 of 3 is missing: the bot token. Add a row named discord_bot_token to the Keys sheet.';
    else if (j.error === 'noserver') box.textContent = 'Discord setup step 2 of 3 is missing: which server to use. Put a never-expiring invite link for the server in the Firebase database at accounts/discord_bridge/invite.';
    else if (j.error === 'botnotin') box.textContent = 'Discord setup step 3 of 3 is missing: the bot is not in ' + (j.guild || 'the server') + ' yet. Invite the bot to the server.';
    else if (j.error === 'signin') box.textContent = 'Sign in again to use Discord here.';
    else box.textContent = 'Could not reach Discord right now. Try again in a minute.';
    return box;
  }
  async function renderDiscord() {
    var L = UI.list; L.textContent = '';
    if (!DC.chans) {
      L.appendChild(el('div', 'empty', 'Loading Discord… the first load can take up to a minute.'));
      var j = await bridge('channels'); if (!UI || tab !== 'discord' || !UI.chat.hidden) return; L.textContent = '';
      if (j.status !== 200) { L.appendChild(discordProblem(j)); return; }
      DC.chans = j.channels || []; DC.guild = j.guild; DC.me = j.me;
    }
    L.appendChild(el('div', 'sec', (DC.guild && DC.guild.name) || 'Discord'));
    if (!DC.chans.length) L.appendChild(el('div', 'empty', 'The bot cannot see any channels yet.'));
    DC.chans.forEach(function (c) {
      var r = el('div', 'row'), av = el('div', 'av', '#'); av.style.background = '#5865f2';
      var meta = el('div', 'meta'); meta.append(el('div', 'nm', c.name), el('div', 'pv', 'Discord channel')); r.append(av, meta);
      r.onclick = function () { openDiscord(c); }; L.appendChild(r);
    });
  }
  function stopDiscord() { clearInterval(DC.timer); DC.timer = null; DC.open = null; DC.last = ''; }
  function openDiscord(c) {
    if (msgsRef && msgsCb) msgsRef.off('child_added', msgsCb); msgsRef = null; openOther = null; stopDiscord();
    DC.open = c; UI.list.hidden = true; UI.chat.hidden = false; UI.tabs.hidden = true; UI.back.hidden = false; UI.view.hidden = true;
    UI.title.textContent = '# ' + c.name; UI.msgs.textContent = ''; UI.msgs.appendChild(el('div', 'empty', 'Loading…'));
    pollDiscord(true); DC.timer = setInterval(function () { if (UI && !UI.panel.hidden && !document.hidden) pollDiscord(false); }, 4000);
    setTimeout(function () { UI.input.focus(); }, 50);
  }
  async function pollDiscord(first) {
    if (!DC.open || DC.busy) return; DC.busy = true; var ch = DC.open.id;
    var j = await bridge('messages', { channel: ch, after: DC.last }); DC.busy = false;
    if (!UI || !DC.open || DC.open.id !== ch) return;
    if (first) UI.msgs.textContent = '';
    if (j.status !== 200) { if (first) UI.msgs.appendChild(discordProblem(j)); return; }
    (j.messages || []).forEach(function (m) {
      if (DC.last && BigInt(m.id) <= BigInt(DC.last)) return; DC.last = m.id;
      var mine = !!DC.me && (m.did === DC.me.did || (m.hook && m.name === DC.me.name));
      var b = el('div', 'm' + (mine ? ' me' : ''));
      b.appendChild(el('span', 'who', m.name + (m.ts ? ' · ' + new Date(m.ts).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : '')));
      if (m.text) appendRichText(b, m.text);
      (m.embeds || []).forEach(function (e) { var d = el('div', 'emb'); if (e.title) d.appendChild(el('b', null, e.title)); if (e.text) d.appendChild(el('div', null, e.text)); b.appendChild(d); });
      (m.files || []).forEach(function (f) {
        if (!/^https:\/\//.test(f.url)) return;
        if (f.img) { var i = document.createElement('img'); i.src = f.url; i.alt = f.name; i.loading = 'lazy'; i.referrerPolicy = 'no-referrer'; b.appendChild(i); }
        else { var a = el('a', null, '📎 ' + f.name); a.href = f.url; a.target = '_blank'; a.rel = 'noopener'; a.style.display = 'block'; b.appendChild(a); }
      });
      UI.msgs.appendChild(b);
    });
    if (first && !UI.msgs.childNodes.length) UI.msgs.appendChild(el('div', 'empty', 'No messages here yet.'));
    if ((j.messages || []).length) UI.msgs.scrollTop = UI.msgs.scrollHeight;
  }
  async function sendDiscord(text) {
    text = String(text || '').trim().slice(0, 1500); if (!text || !DC.open) return;
    var j = await bridge('send', { channel: DC.open.id, text: text });
    if (j.status !== 200) UI.msgs.appendChild(el('div', 'm', j.error === 'slow' ? 'Slow down a little: one message a second.' : 'That message could not be sent to Discord.'));
    pollDiscord(false);
  }

  function openPanel() {
    UI.panel.hidden = false;
    if (!openOther) showList();
  }
  function closePanel() { if (UI) UI.panel.hidden = true; }

  function threadId(a, b) { return [a, b].sort().join('__'); }

  function markRead(other) {
    if (!threads[other] || !threads[other].unread) return;
    WW.db.ref('social/userThreads/' + WW.me.key + '/' + other + '/unread').set(0).catch(function () {});
  }

  function openChat(otherKey, name) {
    if (!UI || !WW.me || !otherKey || otherKey === WW.me.key) return;
    if (msgsRef && msgsCb) msgsRef.off('child_added', msgsCb);
    stopDiscord(); UI.tabs.hidden = true;
    openOther = otherKey; openName = name || (threads[otherKey] && threads[otherKey].name) || otherKey;
    UI.panel.hidden = false; UI.list.hidden = true; UI.chat.hidden = false;
    UI.back.hidden = false; UI.view.hidden = false; UI.title.textContent = openName;
    UI.msgs.textContent = '';
    msgsRef = WW.db.ref('social/messages/' + threadId(WW.me.key, otherKey)).limitToLast(100);
    msgsCb = function (snap) {
      var m = snap.val() || {};
      var b = el('div', 'm' + (m.from === WW.me.key ? ' me' : ''));
      appendRichText(b, m.text || '');
      UI.msgs.appendChild(b);
      UI.msgs.scrollTop = UI.msgs.scrollHeight;
      if (m.from !== WW.me.key) markRead(otherKey);
    };
    msgsRef.on('child_added', msgsCb);
    markRead(otherKey);
    setTimeout(function () { UI.input.focus(); }, 50);
  }

  async function sendMsg(otherKey, otherName, text) {
    text = String(text || '').trim().slice(0, 1000);
    if (!text) return;
    var TS = firebase.database.ServerValue.TIMESTAMP, me = WW.me, preview = text.slice(0, 80);
    try {
      await WW.db.ref('social/messages/' + threadId(me.key, otherKey)).push({ from: me.key, text: text, ts: TS });
      await Promise.all([
        WW.db.ref('social/userThreads/' + me.key + '/' + otherKey).update({ name: otherName, last: preview, ts: TS, unread: 0, lastFrom: me.key }),
        WW.db.ref('social/userThreads/' + otherKey + '/' + me.key).transaction(function (cur) {
          cur = cur || {};
          return { name: me.name, last: preview, ts: Date.now(), unread: (cur.unread || 0) + 1, lastFrom: me.key };
        })
      ]);
    } catch (e) {
      console.warn('[WW] send failed', e);
      if (UI) UI.msgs.appendChild(el('div', 'm', (e && /permission/i.test(e.code + ' ' + e.message)) ? 'Messaging is blocked by the database rules (messages / userThreads / presence not published yet).' : 'Message failed to send. Check your connection and try again.'));
    }
  }

  function openChatPublic(key, name) {
    // If the messenger isn't up yet (page still booting), wait for it.
    WW.ready.then(function () { setTimeout(function () { openChat(key, name); }, 0); });
  }
  WW.openChat = openChatPublic;
  WW.signInDiscord = function () {
    if (window.WWAuth && WWAuth.signInDiscord) return WWAuth.signInDiscord();
    if (CONFIG.discordAuthUrl) location.href = CONFIG.discordAuthUrl + '/login?next=' + encodeURIComponent(location.href.split('#')[0]);
  };

  /* ---------- go ---------- */
  function start() {
    try { var at = document.createElement('script'); at.src = new URL('ww-ach-toast.js', SCRIPT_SRC).href; at.defer = true; document.head.appendChild(at); } catch (e) {}
    boot().catch(function (e) { console.warn('[WW]', e.message || e); readyReject(e); });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
