/* assets/now-playing.js - the ONE reader for "what is this friend playing right now".
 * Used by: index.html (My Friends), profile.html, games/mobile (js/common.js), games/all.html (Universal.js).
 * Add a new platform HERE and every page shows it. New pages that list friends must use this too.
 *
 * WWNowPlaying.read(db, who) -> Promise<[{ src, platform, icon, title, status, mobile? }]>, plus .avatars (platform pictures)
 *   db  : firebase.database() of entertainment-71888 (signed in)
 *   who : { code, psn, xbox, steam, nowPlaying }   friend code, PSN online ID, Xbox gamertag, Steam id/link/name,
 *         and users/{key}/now_playing (older mirror of the mobile status)
 * Privacy (tracking_scope / privacy.activity) stays with each page; call this only when the friend allows it.
 *
 * Where each status is written:
 *   mobile      mobilegames/rooms/presence/{CODE}            games/mobile/js/common.js (live, refreshed every minute)
 *   PlayStation playstation-stats /psn/gamertags/{tag}         Playstation/psn.js       (presence.yml, every few minutes)
 *   Xbox        playstation-stats /psn/xbox_cards/{tag}        Xbox/xbox.js             (presence.yml)
 *   Steam       platforms/steam_users/{id64}/profile           scripts/steam-sync.js    (presence.yml)
 */
(function () {
  var STATS = 'https://playstation-stats-default-rtdb.firebaseio.com';
  var MOBILE_FRESH_MS = 150000;
  var safe = function (s) { return String(s).replace(/[.$#\[\]\/]/g, '_'); };
  // only the few small fields, never the whole player card (cards hold every trophy)
  function fields(path, names) {
    return Promise.all(names.map(function (n) {
      return fetch(STATS + path + '/' + n + '.json?t=' + Date.now()).then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; });
    })).then(function (vals) { var o = {}, any = false; names.forEach(function (n, i) { o[n] = vals[i]; if (vals[i] != null) any = true; }); return any ? o : null; });
  }
  async function dbGet(db, path) { try { return (await db.ref(path).once('value')).val(); } catch (e) { return null; } }

  async function mobile(db, who, now) {
    var pr = who.code ? await dbGet(db, 'mobilegames/rooms/presence/' + String(who.code).toUpperCase()) : null;
    if (!(pr && pr.title && pr.t && now - pr.t < MOBILE_FRESH_MS)) pr = who.nowPlaying;
    if (!(pr && pr.title && pr.t && now - pr.t < MOBILE_FRESH_MS)) return null;
    return { src: 'mobile', platform: 'Mobile games', icon: '\uD83C\uDFB2', title: pr.title, status: pr.status || '', mobile: pr };
  }
  async function psn(who, av) {
    var tag = String(who.psn || '').trim(); if (!tag) return null;
    var tries = [tag]; if (tag.toLowerCase() !== tag) tries.push(tag.toLowerCase());
    for (var i = 0; i < tries.length; i++) {
      var ps = await fields('/psn/gamertags/' + encodeURIComponent(safe(tries[i])), ['online', 'currentGame', 'gameStatus', 'currentGameActivity', 'displayPlatform', 'platform', 'avatar', 'avatarUrl']);
      if (!ps) continue;
      av.push(ps.avatar || ps.avatarUrl);
      if (!(ps.online === true || ps.online === 'true') || !ps.currentGame || /^(idle|standby|dashboard)$/i.test(String(ps.currentGame))) return null;
      var gs = String(ps.gameStatus || ps.currentGameActivity || '').trim();
      return { src: 'psn', platform: ps.displayPlatform || ps.platform || 'PlayStation', icon: '\uD83C\uDFAE', title: ps.currentGame, status: gs.toLowerCase() === String(ps.currentGame).toLowerCase() ? '' : gs };
    }
    return null;
  }
  async function xbox(who, av) {
    var tag = String(who.xbox || '').trim(); if (!tag) return null;
    var xc = await fields('/psn/xbox_cards/' + encodeURIComponent(safe(tag)), ['presenceState', 'presenceText', 'gamerPicture']);
    if (xc) av.push(xc.gamerPicture);
    var t = xc && String(xc.presenceText || '').replace(/^playing\s+/i, '').trim();
    if (!t || !/online/i.test(xc.presenceState || '') || /^(home|online)$/i.test(t)) return null;
    return { src: 'xbox', platform: 'Xbox', icon: '\uD83D\uDFE2', title: t, status: '' };
  }
  async function steam(db, who, av) {
    var sid = String(who.steam || '').trim(); if (!sid) return null;
    var m = sid.match(/\b(7656119\d{10})\b/) || sid.match(/steamcommunity\.com\/id\/([^\/?#\s]+)/i);
    if (m) sid = m[1];
    if (!/^7656119\d{10}$/.test(sid)) {
      var vn = await dbGet(db, 'platforms/steam_vanity/' + safe(sid.toLowerCase()));
      if (typeof vn !== 'string' && /\s/.test(sid)) vn = await dbGet(db, 'platforms/steam_vanity/' + safe(sid.replace(/\s+/g, '').toLowerCase()));
      sid = typeof vn === 'string' ? vn : '';
    }
    if (!sid) return null;
    var sp = await dbGet(db, 'platforms/steam_users/' + sid + '/profile');
    if (sp) av.push(sp.avatar);
    if (!sp || !sp.currentGame) return null;
    // Steam can keep currentGame set for a short time after the client reports offline; still show it.
    return { src: 'steam', platform: 'Steam', icon: '\uD83D\uDCBB', title: sp.currentGame, status: '' };
  }

  window.WWNowPlaying = {
    read: async function (db, who) {
      who = who || {};
      var W = window.WW, now = W && typeof W.now === 'function' ? W.now() : Date.now() + ((W && W.offset) || 0);
      var av = [];
      var all = await Promise.all([mobile(db, who, now), psn(who, av), xbox(who, av), steam(db, who, av)].map(function (p) { return p.catch(function () { return null; }); }));
      var plays = all.filter(Boolean);
      plays.avatars = av.filter(Boolean);   // platform pictures, for friends with no site avatar
      return plays;
    }
  };
})();
