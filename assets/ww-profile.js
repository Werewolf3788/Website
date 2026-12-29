/* ============================================================================
 * ww-profile.js  -  live profile / avatar sync from Firebase Realtime Database
 *
 * Source of truth:  users/{emailKey}   (avatar_url, username, colors, ...)
 * Every page that shows a member's picture or name should read through this
 * helper so a Settings save shows up everywhere without a refresh.
 *
 *   WWProfile.watch(db, key, cb)  -> unwatch()
 *   WWProfile.startOwn(db, user)     keep the signed-in member live + cache
 *   WWProfile.stopOwn()
 *   WWProfile.get(key)               last snapshot, or null
 *
 * Cache (localStorage):
 *   ww_user_avatar   signed-in member's current avatar URL
 *   ww_user_name     signed-in member's current display name
 * Events:  ww-avatar, ww-profile  (detail: { key, user, avatar, name, own })
 * ========================================================================== */
(function () {
  'use strict';
  if (window.WWProfile) return;

  var AVATAR_KEY = 'ww_user_avatar';
  var NAME_KEY = 'ww_user_name';
  var watches = {};
  var ownKey = null;
  var ownPhoto = '';
  var ownHold = null;

  function emailKey(email) {
    return String(email || '').trim().toLowerCase().replace(/@/g, '_at_').replace(/\./g, '_');
  }
  function secure(u) {
    u = String(u || '').trim();
    if (!u) return '';
    if (u.indexOf('//') === 0) return 'https:' + u;
    return u.replace(/^http:\/\//i, 'https://');
  }
  function avatarFrom(u, fallback) {
    u = u && typeof u === 'object' ? u : {};
    return secure(u.avatar_url || u.photoURL || u.photo_url || u.avatar || (u.profile && u.profile.avatar) || fallback || '');
  }
  function nameFrom(u, fallback) {
    u = u && typeof u === 'object' ? u : {};
    return String(u.username || u.display_name || fallback || '').trim();
  }

  function writeCache(avatar, name) {
    try {
      if (avatar) localStorage.setItem(AVATAR_KEY, avatar);
      else localStorage.removeItem(AVATAR_KEY);
      if (name) localStorage.setItem(NAME_KEY, name);
      else localStorage.removeItem(NAME_KEY);
    } catch (e) { /* private mode */ }
  }

  function emitOwn(user) {
    var avatar = avatarFrom(user, ownPhoto);
    var name = nameFrom(user, '');
    writeCache(avatar, name);
    var detail = { key: ownKey, user: user || {}, avatar: avatar, name: name, own: true };
    try { window.dispatchEvent(new CustomEvent('ww-avatar', { detail: detail })); } catch (e) { window.dispatchEvent(new Event('ww-avatar')); }
    try { window.dispatchEvent(new CustomEvent('ww-profile', { detail: detail })); } catch (e) {}
  }

  function emit(key, data) {
    var w = watches[key];
    if (!w) return;
    w.data = data && typeof data === 'object' ? data : {};
    w.cbs.slice().forEach(function (cb) { try { cb(w.data, key); } catch (e) { console.warn('[WWProfile]', e); } });
    try {
      window.dispatchEvent(new CustomEvent('ww-user', { detail: { key: key, user: w.data, own: key === ownKey } }));
    } catch (e) {}
    if (key === ownKey) emitOwn(w.data);
  }

  function attach(db, key) {
    var w = watches[key];
    if (w) return w;
    w = watches[key] = { db: db, cbs: [], data: null, ref: db.ref('users/' + key), handler: null };
    w.handler = function (snap) { emit(key, (snap && snap.val()) || {}); };
    w.ref.on('value', w.handler, function (err) {
      console.warn('[WWProfile] users/' + key, err && (err.code || err.message));
      if (w.data == null) emit(key, {});
    });
    return w;
  }

  function detachIfIdle(key) {
    var w = watches[key];
    if (!w || w.cbs.length || key === ownKey) return;
    try { w.ref.off('value', w.handler); } catch (e) {}
    delete watches[key];
  }

  function watch(db, key, cb) {
    key = String(key || '').trim();
    if (!db || !key || typeof cb !== 'function') return function () {};
    var w = attach(db, key);
    w.cbs.push(cb);
    if (w.data) try { cb(w.data, key); } catch (e) {}
    return function unwatch() {
      var cur = watches[key];
      if (!cur) return;
      cur.cbs = cur.cbs.filter(function (fn) { return fn !== cb; });
      detachIfIdle(key);
    };
  }

  function stopOwn() {
    if (ownHold) { try { ownHold(); } catch (e) {} ownHold = null; }
    var prev = ownKey;
    ownKey = null;
    ownPhoto = '';
    if (prev) detachIfIdle(prev);
    writeCache('', '');
    try { window.dispatchEvent(new CustomEvent('ww-avatar', { detail: { own: true, avatar: '', name: '' } })); } catch (e) { window.dispatchEvent(new Event('ww-avatar')); }
    try { window.dispatchEvent(new CustomEvent('ww-profile', { detail: { own: true, avatar: '', name: '', user: {} } })); } catch (e) {}
  }

  function startOwn(db, user) {
    if (ownHold) { try { ownHold(); } catch (e) {} ownHold = null; }
    var prev = ownKey;
    ownKey = null;
    ownPhoto = '';
    if (prev) detachIfIdle(prev);
    if (!db || !user || !user.email) {
      writeCache('', '');
      try { window.dispatchEvent(new CustomEvent('ww-avatar', { detail: { own: true, avatar: '', name: '' } })); } catch (e) { window.dispatchEvent(new Event('ww-avatar')); }
      try { window.dispatchEvent(new CustomEvent('ww-profile', { detail: { own: true, avatar: '', name: '', user: {} } })); } catch (e) {}
      return;
    }
    ownKey = emailKey(user.email);
    ownPhoto = user.photoURL || '';
    ownHold = watch(db, ownKey, function () {});
  }

  function get(key) {
    var w = watches[String(key || '')];
    return w && w.data ? w.data : null;
  }

  window.WWProfile = {
    watch: watch,
    startOwn: startOwn,
    stopOwn: stopOwn,
    get: get,
    emailKey: emailKey,
    avatarFrom: avatarFrom,
    nameFrom: nameFrom,
    secure: secure,
    AVATAR_KEY: AVATAR_KEY,
    NAME_KEY: NAME_KEY
  };
})();
