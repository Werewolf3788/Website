/* assets/now-playing.js - the ONE reader for "what is this friend playing right now".
 * Used by: index.html (My Friends), profile.html, games/mobile (js/common.js), games/all.html (Universal.js).
 * Add a new platform HERE and every page shows it. New pages that list friends must use this too.
 *
 * WWNowPlaying.read(db, who) -> Promise<[{ src, platform, icon, title, status, live?, last?, art?, mobile? }]>, plus .avatars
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
 *               Live currentGame when they are in a game; otherwise Last Played from profile.lastPlayed / games.recent
 *               (works while Invisible, and for Steam friends who have no website account).
 */
(function () {
  var STATS = 'https://playstation-stats-default-rtdb.firebaseio.com';
  var MOBILE_FRESH_MS = 150000;
  var safe = function (s) { return String(s).replace(/[.$#\[\]\/]/g, '_'); };
  var normName = function (s) { return String(s || '').toLowerCase().replace(/https?:\/\/steamcommunity\.com\/(id|profiles)\//, '').replace(/[^a-z0-9]+/g, ''); };
  function steamArt(appid, icon) {
    if (icon && /^https?:/i.test(icon)) return String(icon).replace(/^http:\/\//i, 'https://');
    if (appid) return 'https://cdn.cloudflare.steamstatic.com/steam/apps/' + appid + '/header.jpg';
    return '';
  }
  // only the few small fields, never the whole player card (cards hold every trophy)
  function fields(path, names) {
    return Promise.all(names.map(function (n) {
      return fetch(STATS + path + '/' + n + '.json?t=' + Date.now()).then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; });
    })).then(function (vals) { var o = {}, any = false; names.forEach(function (n, i) { o[n] = vals[i]; if (vals[i] != null) any = true; }); return any ? o : null; });
  }
  async function dbGet(db, path) { try { return (await db.ref(path).once('value')).val(); } catch (e) { return null; } }

  async function resolveSteamId(db, raw) {
    var sid = String(raw || '').trim(); if (!sid) return '';
    var m = sid.match(/\b(7656119\d{10})\b/) || sid.match(/steamcommunity\.com\/id\/([^\/?#\s]+)/i);
    if (m) sid = m[1];
    if (/^7656119\d{10}$/.test(sid)) return sid;
    var vn = await dbGet(db, 'platforms/steam_vanity/' + safe(sid.toLowerCase()));
    if (typeof vn !== 'string' && /\s/.test(sid)) vn = await dbGet(db, 'platforms/steam_vanity/' + safe(sid.replace(/\s+/g, '').toLowerCase()));
    if (typeof vn !== 'string') vn = await dbGet(db, 'platforms/steam_vanity/' + safe(sid.replace(/\s+/g, '_').toLowerCase()));
    return typeof vn === 'string' ? vn : '';
  }

  function lastPlayedOf(profile, games, rec) {
    var last = (profile && profile.lastPlayed) || (rec && rec.lastPlayed) || null;
    if (last && (last.name || last.appid)) return last;
    var recent = (games && games.recent) || (rec && rec.recent) || [];
    return recent[0] || null;
  }

  function steamPlay(profile, games, rec) {
    var current = (profile && profile.currentGame) || (rec && rec.currentGame) || '';
    var state = (profile && profile.state) || (rec && rec.state) || '';
    var gameId = (profile && profile.currentGameId) || (rec && rec.currentGameId) || '';
    if (current && state !== 'offline') {
      return { src: 'steam', platform: 'Steam', icon: '\uD83D\uDCBB', title: current, status: '', live: true, last: false, art: steamArt(gameId) };
    }
    var last = lastPlayedOf(profile, games, rec);
    if (!last || !(last.name || last.appid)) return null;
    return { src: 'steam', platform: 'Steam', icon: '\uD83D\uDCBB', title: last.name || ('App ' + last.appid), status: 'Last played', live: false, last: true, art: steamArt(last.appid, last.icon), appid: last.appid || null };
  }

  async function mobile(db, who, now) {
    var pr = who.code ? await dbGet(db, 'mobilegames/rooms/presence/' + String(who.code).toUpperCase()) : null;
    if (!(pr && pr.title && pr.t && now - pr.t < MOBILE_FRESH_MS)) pr = who.nowPlaying;
    if (!(pr && pr.title && pr.t && now - pr.t < MOBILE_FRESH_MS)) return null;
    return { src: 'mobile', platform: 'Mobile games', icon: '\uD83C\uDFB2', title: pr.title, status: pr.status || '', live: true, mobile: pr };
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
      return { src: 'psn', platform: ps.displayPlatform || ps.platform || 'PlayStation', icon: '\uD83C\uDFAE', title: ps.currentGame, status: gs.toLowerCase() === String(ps.currentGame).toLowerCase() ? '' : gs, live: true };
    }
    return null;
  }
  async function xbox(who, av) {
    var tag = String(who.xbox || '').trim(); if (!tag) return null;
    var xc = await fields('/psn/xbox_cards/' + encodeURIComponent(safe(tag)), ['presenceState', 'presenceText', 'gamerPicture']);
    if (xc) av.push(xc.gamerPicture);
    var t = xc && String(xc.presenceText || '').replace(/^playing\s+/i, '').trim();
    if (!t || !/online/i.test(xc.presenceState || '') || /^(home|online)$/i.test(t)) return null;
    return { src: 'xbox', platform: 'Xbox', icon: '\uD83D\uDFE2', title: t, status: '', live: true };
  }
  async function steam(db, who, av) {
    var sid = await resolveSteamId(db, who.steam);
    if (!sid && who.steamFriend) sid = String(who.steamFriend);
    if (!sid) return null;
    var sp = await dbGet(db, 'platforms/steam_users/' + sid + '/profile');
    var games = await dbGet(db, 'platforms/steam_users/' + sid + '/games');
    if (sp) av.push(sp.avatar);
    return steamPlay(sp, games, who.steamSummary);
  }

  function personNames(p) {
    p = p || {};
    var out = [];
    var add = function (x) { var n = normName(x); if (n && out.indexOf(n) < 0) out.push(n); };
    add(p.name); add(p.vanity); add(p.persona);
    var url = String(p.profileUrl || '');
    var m = url.match(/steamcommunity\.com\/id\/([^\/?#]+)/i);
    if (m) add(decodeURIComponent(m[1]));
    return out;
  }

  function matchSteamFriend(people, who) {
    who = who || {};
    var list = [];
    if (Array.isArray(people)) list = people;
    else if (people && typeof people === 'object') list = Object.keys(people).map(function (id) { var row = people[id] || {}; row.id = row.id || id; return row; });
    var wantId = String(who.steam || '').match(/\b(7656119\d{10})\b/);
    if (wantId) {
      for (var i = 0; i < list.length; i++) if (String(list[i].id) === wantId[1]) return list[i];
    }
    var wants = [];
    [who.steam, who.name, who.username, who.displayName, who.handle].forEach(function (x) { var n = normName(x); if (n && wants.indexOf(n) < 0) wants.push(n); });
    if (!wants.length) return null;
    for (var j = 0; j < list.length; j++) {
      var names = personNames(list[j]);
      for (var k = 0; k < wants.length; k++) if (names.indexOf(wants[k]) >= 0) return list[j];
    }
    return null;
  }

  async function loadSteamFriends(db, ownerSteam) {
    var sid = await resolveSteamId(db, ownerSteam);
    if (!sid) return { id: '', public: false, list: [], people: [] };
    var fr = await dbGet(db, 'platforms/steam_users/' + sid + '/friends') || {};
    var ids = Array.isArray(fr.list) ? fr.list : [];
    var peopleMap = fr.people && typeof fr.people === 'object' ? fr.people : {};
    var people = [];
    for (var i = 0; i < ids.length; i++) {
      var id = ids[i], row = peopleMap[id];
      if (!row) {
        var profile = await dbGet(db, 'platforms/steam_users/' + id + '/profile') || {};
        var games = await dbGet(db, 'platforms/steam_users/' + id + '/games') || {};
        row = {
          id: id, name: profile.name, avatar: profile.avatar, profileUrl: profile.profileUrl, vanity: profile.vanity,
          state: profile.state, currentGame: profile.currentGame, currentGameId: profile.currentGameId,
          lastPlayed: profile.lastPlayed || (games.recent && games.recent[0]) || null, recent: games.recent || []
        };
      }
      row.id = row.id || id;
      row.play = steamPlay(row, { recent: row.recent }, row);
      people.push(row);
    }
    people.sort(function (a, b) {
      var al = a.play && a.play.live ? 2 : a.play ? 1 : 0, bl = b.play && b.play.live ? 2 : b.play ? 1 : 0;
      return (bl - al) || String(a.name || '').localeCompare(String(b.name || ''));
    });
    return { id: sid, public: !!fr.public, list: ids, people: people };
  }

  async function findSteamProfile(db, who) {
    who = who || {};
    var sid = await resolveSteamId(db, who.steam);
    if (sid) {
      var profile = await dbGet(db, 'platforms/steam_users/' + sid + '/profile');
      var games = await dbGet(db, 'platforms/steam_users/' + sid + '/games');
      if (profile || games) return { id: sid, profile: profile || {}, games: games || {}, play: steamPlay(profile, games) };
    }
    var names = [who.username, who.name, who.displayName, who.handle];
    for (var n = 0; n < names.length && !sid; n++) sid = await resolveSteamId(db, names[n]);
    if (sid) {
      var vp = await dbGet(db, 'platforms/steam_users/' + sid + '/profile');
      var vg = await dbGet(db, 'platforms/steam_users/' + sid + '/games');
      if (vp || vg) return { id: sid, profile: vp || {}, games: vg || {}, play: steamPlay(vp, vg), matched: true };
    }
    if (who.ownerSteam) {
      var friends = await loadSteamFriends(db, who.ownerSteam);
      var hit = matchSteamFriend(friends.people, who);
      if (hit) {
        var hp = await dbGet(db, 'platforms/steam_users/' + hit.id + '/profile') || hit;
        var hg = await dbGet(db, 'platforms/steam_users/' + hit.id + '/games') || { recent: hit.recent || [] };
        return { id: hit.id, profile: hp, games: hg, play: steamPlay(hp, hg, hit), matched: true };
      }
    }
    return null;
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
    },
    resolveSteamId: resolveSteamId,
    loadSteamFriends: loadSteamFriends,
    matchSteamFriend: matchSteamFriend,
    findSteamProfile: findSteamProfile,
    steamPlay: steamPlay,
    steamArt: steamArt,
    normName: normName
  };
})();
