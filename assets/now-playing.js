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
 * WWNowPlaying.squadStatus(db, who) -> Promise<{ online, kind, label, game }>
 *   Squad Co-Op Ledger visibility: a friend is online only when they are on PlayStation,
 *   active in a mobile game, or recently marking the game tracker (last 15 minutes).
 *
 * Where each status is written:
 *   mobile      mobilegames/rooms/presence/{CODE}            games/mobile/js/common.js (live, refreshed every minute)
 *   PlayStation playstation-stats /psn/gamertags/{tag}         Playstation/psn.js       (presence.yml, every few minutes)
 *   Xbox        playstation-stats /psn/xbox_cards/{tag}        Xbox/xbox.js             (presence.yml)
 *   Steam       platforms/steam_users/{id64}/profile           scripts/steam-sync.js    (presence.yml)
 *               + games.lastPlayed / games.recent for Invisible / Offline friends
 *   tracker     users/{key}/trackerPresence                    games/Universal.js       (on mark/unmark, throttled)
 */
(function () {
  var STATS = 'https://playstation-stats-default-rtdb.firebaseio.com';
  var MOBILE_FRESH_MS = 150000;
  var TRACKER_FRESH_MS = 15 * 60 * 1000;
  var safe = function (s) { return String(s).replace(/[.$#\[\]\/]/g, '_'); };
  // only the few small fields, never the whole player card (cards hold every trophy)
  function fields(path, names) {
    return Promise.all(names.map(function (n) {
      return fetch(STATS + path + '/' + n + '.json?t=' + Date.now()).then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; });
    })).then(function (vals) { var o = {}, any = false; names.forEach(function (n, i) { o[n] = vals[i]; if (vals[i] != null) any = true; }); return any ? o : null; });
  }
  async function dbGet(db, path) { try { return (await db.ref(path).once('value')).val(); } catch (e) { return null; } }
  function nowMs() {
    var W = window.WW;
    return W && typeof W.now === 'function' ? W.now() : Date.now() + ((W && W.offset) || 0);
  }
  function tsMs(v) {
    if (v == null || v === '') return 0;
    if (typeof v === 'object' && typeof v.toMillis === 'function') return v.toMillis();
    var n = Number(v);
    return n > 0 ? n : 0;
  }
  function isIdleGame(name) {
    return !name || /^(idle|standby|dashboard)$/i.test(String(name).trim());
  }
  function psnIsOnline(ps) {
    if (!ps) return false;
    if (ps.online === true || ps.online === 'true') return true;
    var st = String(ps.onlineStatus || (ps.rawPresence && ps.rawPresence.primaryPlatformInfo && ps.rawPresence.primaryPlatformInfo.onlineStatus) || '').toLowerCase();
    return st === 'online';
  }
  function mobileRecordActive(pr, now) {
    if (!pr || typeof pr !== 'object') return false;
    var t = tsMs(pr.t || pr.lastActiveAt);
    if (t && now - t >= MOBILE_FRESH_MS) return false;
    if (pr.platform === 'mobile' || pr.kind === 'mobile') return true;
    return !!(pr.title || pr.game);
  }
  function profileMobileActive(profile, now) {
    if (!profile || typeof profile !== 'object') return null;
    if (profile.mobileGameActive || profile.activeMobileGame) {
      var g = profile.activeMobileGame || (profile.mobileGameActive === true ? 'Mobile game' : profile.mobileGameActive);
      return { title: String(g || 'Mobile game'), t: now, platform: 'mobile' };
    }
    if (mobileRecordActive(profile.presence, now) && (profile.presence.platform === 'mobile' || profile.presence.kind === 'mobile' || profile.presence.title || profile.presence.game)) {
      return profile.presence;
    }
    if (mobileRecordActive(profile.now_playing, now) || mobileRecordActive(profile.nowPlaying, now)) {
      return profile.now_playing || profile.nowPlaying;
    }
    return null;
  }
  function trackerIsActive(tp, now) {
    if (!tp || typeof tp !== 'object') return false;
    var t = tsMs(tp.lastActiveAt || tp.t);
    return !!(t && now - t < TRACKER_FRESH_MS);
  }

  async function mobile(db, who, now) {
    var pr = who.code ? await dbGet(db, 'mobilegames/rooms/presence/' + String(who.code).toUpperCase()) : null;
    if (!(pr && pr.title && pr.t && now - pr.t < MOBILE_FRESH_MS)) pr = who.nowPlaying;
    if (!(pr && pr.title && pr.t && now - pr.t < MOBILE_FRESH_MS)) {
      var extra = profileMobileActive({ now_playing: who.nowPlaying, nowPlaying: who.nowPlaying, mobileGameActive: who.mobileGameActive, activeMobileGame: who.activeMobileGame, presence: who.presence }, now);
      if (extra && (extra.title || extra.game)) pr = { title: extra.title || extra.game, t: extra.t || now, status: extra.status || '', game: extra.game };
    }
    if (!(pr && pr.title && pr.t && now - pr.t < MOBILE_FRESH_MS)) return null;
    return { src: 'mobile', platform: 'Mobile games', icon: '\uD83C\uDFB2', title: pr.title, status: pr.status || '', mobile: pr };
  }
  async function psnCard(who, av) {
    var tag = String(who.psn || '').trim(); if (!tag) return null;
    var tries = [tag]; if (tag.toLowerCase() !== tag) tries.push(tag.toLowerCase());
    for (var i = 0; i < tries.length; i++) {
      var ps = await fields('/psn/gamertags/' + encodeURIComponent(safe(tries[i])), ['online', 'onlineStatus', 'currentGame', 'gameStatus', 'currentGameActivity', 'displayPlatform', 'platform', 'avatar', 'avatarUrl']);
      if (!ps) continue;
      if (av) av.push(ps.avatar || ps.avatarUrl);
      return ps;
    }
    return null;
  }
  async function psn(who, av) {
    var ps = await psnCard(who, av);
    if (!ps) return null;
    if (!psnIsOnline(ps) || isIdleGame(ps.currentGame)) return null;
    var gs = String(ps.gameStatus || ps.currentGameActivity || '').trim();
    return { src: 'psn', platform: ps.displayPlatform || ps.platform || 'PlayStation', icon: '\uD83C\uDFAE', title: ps.currentGame, status: gs.toLowerCase() === String(ps.currentGame).toLowerCase() ? '' : gs };
  }
  async function xbox(who, av) {
    var tag = String(who.xbox || '').trim(); if (!tag) return null;
    var xc = await fields('/psn/xbox_cards/' + encodeURIComponent(safe(tag)), ['presenceState', 'presenceText', 'gamerPicture']);
    if (xc) av.push(xc.gamerPicture);
    var t = xc && String(xc.presenceText || '').replace(/^playing\s+/i, '').trim();
    if (!t || !/online/i.test(xc.presenceState || '') || /^(home|online)$/i.test(t)) return null;
    return { src: 'xbox', platform: 'Xbox', icon: '\uD83D\uDFE2', title: t, status: '' };
  }
  function nameKey(s) { return String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ''); }
  function steamArt(appid, icon) {
    var id = String(appid || '').replace(/\D/g, '');
    if (icon && /^https?:/i.test(icon)) return String(icon).replace(/^http:\/\//i, 'https://');
    if (icon && id) return 'https://media.steampowered.com/steamcommunity/public/images/apps/' + id + '/' + String(icon).replace(/\.jpg$/i, '') + '.jpg';
    return id ? 'https://cdn.cloudflare.steamstatic.com/steam/apps/' + id + '/header.jpg' : '';
  }
  function lastGameOf(games) {
    if (!games || typeof games !== 'object') return null;
    if (games.lastPlayed && games.lastPlayed.name) return games.lastPlayed;
    var recent = games.recent;
    if (Array.isArray(recent) && recent[0] && recent[0].name) return recent[0];
    if (recent && typeof recent === 'object') {
      var rows = Object.values(recent).filter(Boolean);
      if (rows[0] && rows[0].name) return rows[0];
    }
    return null;
  }
  async function resolveSteamId(db, raw) {
    var sid = String(raw || '').trim(); if (!sid) return '';
    var m = sid.match(/\b(7656119\d{10})\b/) || sid.match(/steamcommunity\.com\/id\/([^\/?#\s]+)/i);
    if (m) sid = m[1];
    if (!/^7656119\d{10}$/.test(sid)) { var vn = await dbGet(db, 'platforms/steam_vanity/' + safe(sid.toLowerCase())); sid = typeof vn === 'string' ? vn : ''; }
    return /^7656119\d{10}$/.test(sid) ? sid : '';
  }
  function cardFromRecord(id, rec) {
    rec = rec || {};
    var pr = rec.profile || rec;
    var games = rec.games || {};
    var last = lastGameOf(games);
    var live = !!(pr.currentGame && pr.state && pr.state !== 'offline');
    return {
      id: String(id),
      name: pr.name || '',
      avatar: pr.avatar || '',
      profileUrl: pr.profileUrl || ('https://steamcommunity.com/profiles/' + id),
      state: pr.state || 'offline',
      currentGame: pr.currentGame || '',
      currentGameId: pr.currentGameId || '',
      lastPlayed: last,
      recent: Array.isArray(games.recent) ? games.recent : [],
      live: live
    };
  }
  async function steamRecord(db, sid) {
    var rec = await dbGet(db, 'platforms/steam_users/' + sid);
    if (rec && (rec.profile || rec.games)) return rec;
    var profile = await dbGet(db, 'platforms/steam_users/' + sid + '/profile');
    var games = await dbGet(db, 'platforms/steam_users/' + sid + '/games');
    if (!profile && !games) return null;
    return { profile: profile || {}, games: games || {} };
  }
  async function steamFriends(db, ownerSteam) {
    var sid = await resolveSteamId(db, ownerSteam); if (!sid) return [];
    var fr = await dbGet(db, 'platforms/steam_users/' + sid + '/friends');
    var list = (fr && Array.isArray(fr.list)) ? fr.list : [];
    var cards = await Promise.all(list.map(async function (id) {
      var rec = await steamRecord(db, id);
      return rec ? cardFromRecord(id, rec) : { id: String(id), name: '', avatar: '', state: 'offline', currentGame: '', lastPlayed: null, recent: [], live: false };
    }));
    cards.sort(function (a, b) {
      return (b.live - a.live) || ((b.lastPlayed && b.lastPlayed.name ? 1 : 0) - (a.lastPlayed && a.lastPlayed.name ? 1 : 0)) || String(a.name).localeCompare(String(b.name));
    });
    return cards;
  }
  function matchSteamFriend(cards, who) {
    who = who || {};
    var sid = String(who.steam || '').match(/\b(7656119\d{10})\b/);
    if (sid) {
      var byId = (cards || []).filter(function (c) { return c && c.id === sid[1]; })[0];
      if (byId) return byId;
    }
    var keys = [who.displayName, who.username, who.name, who.handle].map(nameKey).filter(Boolean);
    if (!keys.length) return null;
    return (cards || []).filter(function (c) { return c && keys.indexOf(nameKey(c.name)) >= 0; })[0] || null;
  }
  async function steam(db, who, av) {
    var sid = await resolveSteamId(db, who.steam); if (!sid) return null;
    var rec = await steamRecord(db, sid);
    var sp = rec && rec.profile;
    if (sp) av.push(sp.avatar);
    if (sp && sp.currentGame && sp.state !== 'offline') {
      return { src: 'steam', platform: 'Steam', icon: '\uD83D\uDCBB', title: sp.currentGame, status: '', kind: 'now', live: true, appid: sp.currentGameId || '', art: steamArt(sp.currentGameId) };
    }
    var last = lastGameOf(rec && rec.games);
    if (!last || !last.name) return null;
    return { src: 'steam', platform: 'Steam', icon: '\uD83D\uDCBB', title: last.name, status: 'Last played', kind: 'last', live: false, appid: last.appid || '', art: steamArt(last.appid, last.icon) };
  }

  async function squadStatus(db, who) {
    who = who || {};
    var now = nowMs();
    var profile = who.profile || {};
    var plays = [];
    try { plays = await window.WWNowPlaying.read(db, who); } catch (e) { plays = []; }
    plays = plays.filter(function (p) { return p && p.kind !== 'last'; });
    var psnPlay = plays.filter(function (p) { return p.src === 'psn'; })[0];
    var mobilePlay = plays.filter(function (p) { return p.src === 'mobile'; })[0];
    var ps = null;
    try { ps = await psnCard(who); } catch (e) { ps = null; }
    var psnOnline = !!(psnPlay || psnIsOnline(ps) || (ps && !isIdleGame(ps.currentGame)));
    if (psnOnline) {
      var game = (psnPlay && psnPlay.title) || (!isIdleGame(ps && ps.currentGame) ? ps.currentGame : '');
      return { online: true, kind: 'ps', game: game || '', label: game ? ('Online on PS · ' + game) : 'Online on PS' };
    }
    var mob = mobilePlay || profileMobileActive(Object.assign({}, profile, {
      now_playing: who.nowPlaying || profile.now_playing,
      mobileGameActive: who.mobileGameActive != null ? who.mobileGameActive : profile.mobileGameActive,
      activeMobileGame: who.activeMobileGame != null ? who.activeMobileGame : profile.activeMobileGame,
      presence: who.presence || profile.presence
    }), now);
    if (!mob && who.code) {
      try {
        var pr = await dbGet(db, 'mobilegames/rooms/presence/' + String(who.code).toUpperCase());
        if (mobileRecordActive(pr, now)) mob = pr;
      } catch (e) {}
    }
    if (mob) {
      var mt = (mobilePlay && mobilePlay.title) || mob.title || mob.game || '';
      return { online: true, kind: 'mobile', game: mt, label: mt ? ('Active on mobile · ' + mt) : 'Active on mobile' };
    }
    var tp = who.trackerPresence || profile.trackerPresence;
    if (!tp && who.userKey) tp = await dbGet(db, 'users/' + who.userKey + '/trackerPresence');
    if (!tp && who.lastActiveAt) tp = { lastActiveAt: who.lastActiveAt, activeGame: who.activeGame };
    if (trackerIsActive(tp, now)) {
      var tg = tp.activeGame || '';
      return { online: true, kind: 'tracker', game: tg, label: tg ? ('Active on tracker · ' + tg) : 'Active on tracker' };
    }
    return { online: false, kind: '', game: '', label: '' };
  }

  window.WWNowPlaying = {
    MOBILE_FRESH_MS: MOBILE_FRESH_MS,
    TRACKER_FRESH_MS: TRACKER_FRESH_MS,
    psnIsOnline: psnIsOnline,
    trackerIsActive: trackerIsActive,
    nameKey: nameKey,
    resolveSteamId: resolveSteamId,
    steamFriends: steamFriends,
    matchSteamFriend: matchSteamFriend,
    steamRecord: steamRecord,
    cardFromRecord: cardFromRecord,
    lastGameOf: lastGameOf,
    steamArt: steamArt,
    read: async function (db, who) {
      who = who || {};
      var now = nowMs();
      var av = [];
      var all = await Promise.all([mobile(db, who, now), psn(who, av), xbox(who, av), steam(db, who, av)].map(function (p) { return p.catch(function () { return null; }); }));
      var plays = all.filter(Boolean);
      plays.avatars = av.filter(Boolean);   // platform pictures, for friends with no site avatar
      return plays;
    },
    squadStatus: squadStatus
  };
})();
