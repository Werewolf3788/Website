/* ============================================================================
 * ww-friend-card.js  -  click a friend's name, avatar or squad badge anywhere
 * and get a quick-action card: profile, message, game compare, mobile progress.
 *
 * Mark the clickable node with:
 *   data-ww-friend-open data-code="FRIENDCODE" data-key="userKey"
 *   data-name="Display Name" data-avatar="https://..."
 * code or key is enough; the card fills in the rest.
 * ========================================================================== */
(function () {
  'use strict';
  if (window.WWFriendCard) return;

  var SCRIPT_SRC = (document.currentScript && document.currentScript.src) ||
    ([].map.call(document.scripts, function (s) { return s.src; }).filter(function (s) { return /ww-friend-card\.js/.test(s); })[0]) ||
    location.href;
  var SITE_ROOT = /\/assets\/ww-friend-card\.js/.test(SCRIPT_SRC) ? new URL('../', SCRIPT_SRC).href : new URL('/', location.href).href;

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function secure(u) {
    u = String(u || '').trim();
    if (!u) return '';
    if (u.indexOf('//') === 0) return 'https:' + u;
    return u.replace(/^http:\/\//i, 'https://');
  }
  function initial(n) { return String(n || '?').trim().charAt(0).toUpperCase() || '?'; }
  function rootUrl(p) { return new URL(p, SITE_ROOT).href; }

  function loadScript(src) {
    return new Promise(function (res, rej) {
      if ([].some.call(document.scripts, function (s) { return s.src === src; })) return res();
      var s = document.createElement('script');
      s.src = src; s.onload = res;
      s.onerror = function () { rej(new Error('Failed to load ' + src)); };
      document.head.appendChild(s);
    });
  }

  function socialWW() {
    var W = window.WW;
    return W && W.loadFirestore && W.ownerKeyOfCode ? W : null;
  }
  function mobileWW() {
    var W = window.WW;
    return W && W.fs && W.db && !W.loadFirestore ? W : null;
  }

  async function readySocial() {
    var W = socialWW();
    if (W && W.ready) { try { await W.ready; } catch (e) {} }
    return socialWW();
  }

  async function getDb() {
    var W = socialWW() || mobileWW() || window.WW;
    if (W && W.db) return W.db;
    if (window.firebase && firebase.database) return firebase.database();
    return null;
  }

  async function getFs() {
    var S = socialWW();
    if (S) return S.loadFirestore();
    var M = mobileWW();
    if (M && M.fs) return M.fs();
    if (window.firebase && firebase.firestore) return firebase.firestore();
    var v = (window.firebase && firebase.SDK_VERSION) || '10.12.2';
    await loadScript('https://www.gstatic.com/firebasejs/' + v + '/firebase-firestore' + (/^8\./.test(v) ? '' : '-compat') + '.js');
    return firebase.firestore();
  }

  async function ensureTrack() {
    if (window.WWTrack) return window.WWTrack;
    await loadScript(rootUrl('assets/track-progress.js?v=20261227c'));
    return window.WWTrack;
  }

  function me() {
    var S = socialWW();
    if (S && S.me) return { key: S.me.key, code: String(S.me.friendCode || '').toUpperCase(), name: S.me.name || S.me.username || 'You' };
    var M = mobileWW();
    if (M && M.user) {
      var key = M.playKey || (M.user.email && M.emailKey ? M.emailKey(M.user.email) : '');
      return { key: key, code: String(M.friendCode || '').toUpperCase(), name: M.nick || M.user.displayName || 'You' };
    }
    return null;
  }

  async function ownerKeyOfCode(code) {
    code = String(code || '').toUpperCase();
    if (!code) return null;
    var S = socialWW();
    if (S) return S.ownerKeyOfCode(code);
    var db = await getDb();
    if (!db) return null;
    try {
      var raw = (await db.ref('accounts/friend_codes/' + code).once('value')).val();
      var key = typeof raw === 'string' ? raw.trim() : (raw && (raw.email_key || raw.emailKey || raw.user_key || raw.key)) || '';
      if (key && key.indexOf('@') > -1) key = key.toLowerCase().replace(/\./g, '_').replace('@', '_at_');
      if (key) {
        var fc = (await db.ref('users/' + key + '/friend_code').once('value')).val();
        if (String(fc || '').toUpperCase() === code) return key;
      }
    } catch (e) {}
    try {
      var q = (await db.ref('users').orderByChild('friend_code').equalTo(code).limitToFirst(1).once('value')).val();
      if (q) return Object.keys(q)[0];
    } catch (e) {}
    return null;
  }

  async function readUser(key) {
    if (!key) return {};
    var db = await getDb();
    if (!db) return {};
    if (window.WWProfile) {
      var cached = WWProfile.get(key);
      if (cached) return cached;
    }
    try { return (await db.ref('users/' + key).once('value')).val() || {}; } catch (e) { return {}; }
  }

  function canSeeTracking(prof, myCode) {
    var scope = (prof && prof.tracking_scope) || 'friends';
    if (scope === 'public' || scope === 'friends') return true;
    if (scope === 'close') return !!(myCode && prof.friends && prof.friends[myCode] && prof.friends[myCode].close_friend === true);
    return false;
  }

  var CSS = [
    '#ww-fc-back{position:fixed;inset:0;background:rgba(0,0,0,.62);z-index:2147483600;display:flex;align-items:flex-end;justify-content:center;padding:12px;padding-bottom:calc(12px + env(safe-area-inset-bottom))}',
    '@media(min-width:640px){#ww-fc-back{align-items:center}}',
    '#ww-fc{width:min(440px,100%);max-height:min(88vh,720px);overflow:auto;background:#14141b;color:#e8ecf3;border:1px solid rgba(255,255,255,.14);border-radius:18px;box-shadow:0 24px 60px rgba(0,0,0,.7);font-family:Inter,-apple-system,Segoe UI,Roboto,sans-serif}',
    '#ww-fc *{box-sizing:border-box}',
    '#ww-fc .hd{display:flex;align-items:center;gap:12px;padding:16px 16px 12px;border-bottom:1px solid rgba(255,255,255,.1)}',
    '#ww-fc .av{width:56px;height:56px;border-radius:50%;object-fit:cover;flex:none;background:linear-gradient(135deg,#ff5f1f,#9e3a12);color:#fff;font-weight:800;display:flex;align-items:center;justify-content:center;font-size:1.3rem}',
    '#ww-fc .nm{font-weight:800;font-size:1.1rem;line-height:1.2}',
    '#ww-fc .sub{color:#9aa4b2;font-size:.78rem;margin-top:.15rem}',
    '#ww-fc .x{margin-left:auto;width:40px;height:40px;border:0;border-radius:10px;background:rgba(255,255,255,.08);color:#e8ecf3;font-size:1.1rem;cursor:pointer}',
    '#ww-fc .acts{display:grid;grid-template-columns:1fr 1fr;gap:8px;padding:14px}',
    '#ww-fc .acts button{min-height:48px;border:1px solid rgba(255,255,255,.14);background:rgba(255,255,255,.06);color:#e8ecf3;border-radius:12px;font-weight:800;font-size:.88rem;cursor:pointer;padding:10px}',
    '#ww-fc .acts button:hover,#ww-fc .acts button:focus{background:rgba(255,95,31,.28);outline:none}',
    '#ww-fc .acts button.primary{background:#ff5f1f;border-color:#ff5f1f;color:#fff}',
    '#ww-fc .pane{padding:0 14px 16px}',
    '#ww-fc .pane h3{margin:0 0 8px;font-size:.78rem;letter-spacing:.08em;text-transform:uppercase;color:#ff5f1f}',
    '#ww-fc .row{display:grid;grid-template-columns:1fr auto auto;gap:8px;align-items:center;padding:8px 0;border-top:1px solid rgba(255,255,255,.08);font-size:.82rem}',
    '#ww-fc .mute{color:#9aa4b2}',
    '#ww-fc .bar{height:6px;border-radius:99px;background:rgba(255,255,255,.1);overflow:hidden;margin-top:4px}',
    '#ww-fc .bar>i{display:block;height:100%;background:#22c55e}',
    '[data-ww-friend-open]{cursor:pointer}'
  ].join('');

  var back = null, lastFocus = null, state = null;

  function ensureCss() {
    if (document.getElementById('ww-fc-css')) return;
    var s = document.createElement('style');
    s.id = 'ww-fc-css';
    s.textContent = CSS;
    document.head.appendChild(s);
  }

  var liveOff = null;
  function close() {
    if (liveOff) { try { liveOff(); } catch (e) {} liveOff = null; }
    if (!back) return;
    back.remove();
    back = null;
    document.removeEventListener('keydown', onKey, true);
    if (lastFocus && lastFocus.focus) try { lastFocus.focus(); } catch (e) {}
    lastFocus = null;
    state = null;
  }

  function onKey(e) {
    if (e.key === 'Escape') { e.preventDefault(); close(); }
  }

  function avatarHtml(url, name) {
    url = secure(url);
    if (url) return '<img class="av" src="' + esc(url) + '" alt="" referrerpolicy="no-referrer" onerror="this.outerHTML=\'<div class=&quot;av&quot;>' + esc(initial(name)) + '</div>\'">';
    return '<div class="av">' + esc(initial(name)) + '</div>';
  }

  function paintShell(info) {
    ensureCss();
    if (back) back.remove();
    back = document.createElement('div');
    back.id = 'ww-fc-back';
    back.setAttribute('role', 'presentation');
    back.innerHTML = '<div id="ww-fc" role="dialog" aria-modal="true" aria-labelledby="ww-fc-name">' +
      '<div class="hd">' + avatarHtml(info.avatar, info.name) +
      '<div><div class="nm" id="ww-fc-name">' + esc(info.name || info.code || 'Friend') + '</div>' +
      '<div class="sub">' + esc(info.code ? '#' + info.code : '') + '</div></div>' +
      '<button type="button" class="x" aria-label="Close">✕</button></div>' +
      '<div class="acts">' +
      '<button type="button" class="primary" data-act="profile">View Profile</button>' +
      '<button type="button" data-act="message">Message</button>' +
      '<button type="button" data-act="compare">Compare Game Progress</button>' +
      '<button type="button" data-act="mobile">Mobile Game Progress</button>' +
      '</div><div class="pane" id="ww-fc-pane" hidden></div></div>';
    document.body.appendChild(back);
    back.addEventListener('click', function (e) { if (e.target === back) close(); });
    back.querySelector('.x').onclick = close;
    back.querySelector('.acts').onclick = onAct;
    document.addEventListener('keydown', onKey, true);
    setTimeout(function () { var b = back && back.querySelector('.acts button'); if (b) b.focus(); }, 0);
  }

  async function fillIdentity(info) {
    if (!info.key && info.code) info.key = await ownerKeyOfCode(info.code);
    var prof = await readUser(info.key);
    if (prof.username || prof.display_name) info.name = prof.username || prof.display_name;
    if (!info.code && prof.friend_code) info.code = String(prof.friend_code).toUpperCase();
    var av = secure(prof.avatar_url || prof.photoURL || prof.photo_url || prof.avatar || info.avatar);
    if (av) info.avatar = av;
    info.prof = prof;
    if (back) {
      var hd = back.querySelector('.hd');
      if (hd) {
        var old = hd.querySelector('.av');
        if (old) old.outerHTML = avatarHtml(info.avatar, info.name);
        var nm = hd.querySelector('.nm'); if (nm) nm.textContent = info.name || info.code || 'Friend';
        var sub = hd.querySelector('.sub'); if (sub) sub.textContent = info.code ? '#' + info.code : '';
      }
    }
    return info;
  }

  function pane() { return back && back.querySelector('#ww-fc-pane'); }

  function showPane(html) {
    var p = pane(); if (!p) return;
    p.hidden = false;
    p.innerHTML = html;
  }

  async function loadGames(code) {
    var Track = await ensureTrack();
    var fs = await getFs();
    var plats = { ps: 'PlayStation', xbox: 'Xbox', steam: 'Steam', pc: 'PC' };
    var out = [];
    for (var p of Object.keys(plats)) {
      var snap;
      try { snap = await fs.collection('user').doc(code).collection('platform').doc(p).collection('game').where('updatedAt', '>', new Date(0)).get(); }
      catch (e) { continue; }
      snap.forEach(function (doc) {
        var d = doc.data() || {};
        var c = Track.progress(d);
        if (!c.total && !c.done) return;
        var title = /^wildlands$/i.test(doc.id) ? 'Ghost Recon Wildlands' : doc.id;
        out.push({ id: doc.id, title: title, platform: plats[p], done: c.done, total: c.total, progress: c.progress, status: c.status });
      });
    }
    out.sort(function (a, b) { return String(a.title).localeCompare(b.title); });
    return out;
  }

  function gameKey(g) { return String(g.title || '').toLowerCase() + '|' + g.platform; }

  async function showCompare() {
    var info = state; if (!info) return;
    showPane('<div class="mute">Loading game progress…</div>');
    var mine = me();
    if (!mine || !mine.code) { showPane('<div class="mute">Sign in to compare progress.</div>'); return; }
    if (!canSeeTracking(info.prof || {}, mine.code) && info.key !== mine.key) {
      showPane('<div class="mute">This friend keeps game tracking private.</div>');
      return;
    }
    try {
      var pair = await Promise.all([loadGames(mine.code), loadGames(info.code)]);
      var myMap = {}, their = pair[1], mineG = pair[0];
      mineG.forEach(function (g) { myMap[gameKey(g)] = g; });
      var keys = {};
      mineG.concat(their).forEach(function (g) { keys[gameKey(g)] = g; });
      var rows = Object.keys(keys).sort().map(function (k) {
        var a = myMap[k], b = their.filter(function (g) { return gameKey(g) === k; })[0];
        var title = (b || a).title, plat = (b || a).platform;
        var left = a ? (a.done + '/' + a.total + ' · ' + a.progress + '%') : '—';
        var right = b ? (b.done + '/' + b.total + ' · ' + b.progress + '%') : '—';
        return '<div class="row"><div><b>' + esc(title) + '</b><div class="mute">' + esc(plat) + '</div></div>' +
          '<div>You<br><b>' + esc(left) + '</b></div><div>' + esc(info.name) + '<br><b>' + esc(right) + '</b></div></div>';
      }).join('');
      showPane('<h3>Game progress</h3>' + (rows || '<div class="mute">No tracked games to compare yet.</div>'));
    } catch (e) {
      showPane('<div class="mute">Could not load game progress.</div>');
    }
  }

  var MG = { farm: 'Neighborly Acre', farm_mp: 'Neighborly Acre (multiplayer)', survive: 'Tile Survival', wahoo: 'Wahoo', tycoon: 'Monopoly',
    frogger: 'Frogger', race: 'Werewolf Racing', battleship: 'Battleship', mahjong: 'Tile Match', bastion: 'Bastion Builder' };

  function mobileLine(k, d) {
    d = d || {};
    if (d.line) return String(d.line);
    if (k === 'farm' || k === 'farm_mp') return 'Level ' + (d.level || 0) + ' · $' + (d.coins || 0);
    if (k === 'survive') return 'Power Plant Lv' + (d.pp || 0) + ' · ' + (d.zones || 0) + '/25 areas';
    if (d.kind === 'record') return 'vs friends ' + (d.w || 0) + '–' + (d.l || 0);
    if (d.best != null) return 'Best ' + d.best;
    return d.title || k;
  }

  async function loadMobile(code) {
    var fs = await getFs();
    var out = {};
    try {
      var snap = await fs.collection('user').doc(code).collection('platform').doc('mobile').collection('game').get();
      snap.forEach(function (doc) {
        var v = doc.data() || {};
        if (v.progress) out[doc.id] = v.progress;
      });
    } catch (e) {}
    return out;
  }

  async function showMobile() {
    var info = state; if (!info) return;
    showPane('<div class="mute">Loading mobile games…</div>');
    var mine = me();
    try {
      var theirs = await loadMobile(info.code);
      var mineP = mine && mine.code ? await loadMobile(mine.code) : {};
      var keys = {};
      Object.keys(theirs).concat(Object.keys(mineP)).forEach(function (k) { keys[k] = 1; });
      var rows = Object.keys(keys).sort().map(function (k) {
        var a = mineP[k], b = theirs[k];
        return '<div class="row"><div><b>' + esc((b && b.title) || (a && a.title) || MG[k] || k) + '</b>' +
          '<div class="mute">You: ' + esc(a ? mobileLine(k, a) : '—') + '</div>' +
          '<div class="mute">' + esc(info.name) + ': ' + esc(b ? mobileLine(k, b) : '—') + '</div></div></div>';
      }).join('');
      showPane('<h3>Mobile games</h3>' + (rows || '<div class="mute">No mobile game progress yet.</div>') +
        '<div style="margin-top:10px"><a href="' + esc(rootUrl('games/mobile/')) + '" style="color:#67e8f9;font-weight:700">Open mobile games</a></div>');
    } catch (e) {
      showPane('<div class="mute">Could not load mobile game progress.</div>');
    }
  }

  async function onAct(e) {
    var btn = e.target.closest('button[data-act]');
    if (!btn || !state) return;
    var act = btn.getAttribute('data-act');
    if (act === 'profile') {
      location.href = rootUrl('profile.html#' + encodeURIComponent(state.code || ''));
      return;
    }
    if (act === 'message') {
      await fillIdentity(state);
      var S = await readySocial();
      if (S && S.openChat && state.key) { close(); S.openChat(state.key, state.name); return; }
      location.href = rootUrl('profile.html#' + encodeURIComponent(state.code || ''));
      return;
    }
    if (act === 'compare') { await fillIdentity(state); showCompare(); return; }
    if (act === 'mobile') { await fillIdentity(state); showMobile(); return; }
  }

  async function open(info) {
    info = info || {};
    info.code = String(info.code || '').toUpperCase();
    info.name = info.name || info.code || 'Friend';
    lastFocus = document.activeElement;
    state = info;
    paintShell(info);
    fillIdentity(info).then(function () {
      if (!info.key) return;
      getDb().then(function (db) {
        if (!db || !window.WWProfile || state !== info) return;
        if (liveOff) { try { liveOff(); } catch (e) {} }
        liveOff = WWProfile.watch(db, info.key, function (u) {
          if (state !== info) return;
          if (u.username || u.display_name) info.name = u.username || u.display_name;
          var av = secure(u.avatar_url || info.avatar);
          if (av) info.avatar = av;
          info.prof = u;
          if (!back) return;
          var hd = back.querySelector('.hd');
          if (!hd) return;
          var old = hd.querySelector('.av');
          if (old) old.outerHTML = avatarHtml(info.avatar, info.name);
          var nm = hd.querySelector('.nm'); if (nm) nm.textContent = info.name || info.code || 'Friend';
        });
      }).catch(function () {});
    }).catch(function () {});
  }

  function fromEl(el) {
    return {
      code: el.getAttribute('data-code') || '',
      key: el.getAttribute('data-key') || '',
      name: el.getAttribute('data-name') || el.textContent.trim(),
      avatar: el.getAttribute('data-avatar') || ''
    };
  }

  document.addEventListener('click', function (e) {
    var t = e.target.closest && e.target.closest('[data-ww-friend-open]');
    if (!t) return;
    var nested = e.target.closest && e.target.closest('button, input, select, textarea, a');
    if (nested && nested !== t && t.contains(nested) && !nested.hasAttribute('data-ww-friend-open')) return;
    e.preventDefault();
    e.stopPropagation();
    open(fromEl(t));
  }, true);

  window.WWFriendCard = { open: open, close: close };
})();
