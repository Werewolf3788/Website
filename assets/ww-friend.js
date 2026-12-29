/* assets/ww-friend.js - click a friend's name or avatar anywhere to open a quick-action card.
 * View profile, message, compare tracked games, or compare mobile-game progress.
 * Bind with data-ww-friend-code / data-ww-friend-name / data-ww-friend-avatar. */
(function () {
  'use strict';
  if (window.WWFriend) return;

  var SCRIPT_SRC = (document.currentScript && document.currentScript.src) || location.href;
  var SITE_ROOT = new URL('../', SCRIPT_SRC).href;
  var TRACK_PLATS = ['ps', 'xbox', 'steam', 'pc'];
  var PLAT_NAME = { ps: 'PlayStation', xbox: 'Xbox', steam: 'Steam', pc: 'PC' };
  var MG = { farm: 'Neighborly Acre', farm_mp: 'Neighborly Acre (multiplayer)', survive: 'Tile Survival', wahoo: 'Wahoo', tycoon: 'Monopoly',
    frogger: 'Frogger', race: 'Werewolf Racing', battleship: 'Battleship', mahjong: 'Tile Match', bastion: 'Bastion Builder',
    recon: 'Squad Recon', merge: 'Merge', mines: 'Mines', idle_city: 'Idle City' };

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function rootUrl(p) { return new URL(p, SITE_ROOT).href; }
  function secure(u) {
    u = String(u || '').trim();
    if (!u) return '';
    if (u.indexOf('//') === 0) return 'https:' + u;
    return u.replace(/^http:\/\//i, 'https://');
  }
  function initial(name) { return (String(name || '?').trim()[0] || '?').toUpperCase(); }

  function loadScript(src) {
    return new Promise(function (res, rej) {
      if ([].some.call(document.scripts, function (s) { return s.src === src; })) return res();
      var s = document.createElement('script');
      s.src = src; s.onload = res; s.onerror = function () { rej(new Error('Failed to load ' + src)); };
      document.head.appendChild(s);
    });
  }

  var scoreReady = window.WWTrackScore ? Promise.resolve() : loadScript(rootUrl('assets/track-score.js')).catch(function () {});
  var catalogCache = {};

  async function loadCatalog(gameId) {
    var id = window.WWTrackScore ? WWTrackScore.catalogFileId(gameId) : String(gameId || '').toLowerCase().replace(/[^a-z0-9]+/g, '');
    if (!id) return null;
    if (catalogCache[id] !== undefined) return catalogCache[id];
    try {
      var r = await fetch(rootUrl('public/games/' + id + '.json'), { cache: 'force-cache' });
      catalogCache[id] = r.ok ? await r.json() : null;
    } catch (e) { catalogCache[id] = null; }
    return catalogCache[id];
  }

  function ww() { return window.WW || null; }

  async function waitWW(ms) {
    var t0 = Date.now();
    while (Date.now() - t0 < (ms || 8000)) {
      var W = ww();
      if (W && (W.db || W.ready)) {
        if (W.ready) { try { await W.ready; } catch (e) {} }
        return ww();
      }
      await new Promise(function (r) { setTimeout(r, 80); });
    }
    return ww();
  }

  function withTimeout(promise, ms) {
    return Promise.race([promise, new Promise(function (_, rej) { setTimeout(function () { rej(new Error('timeout')); }, ms); })]);
  }

  async function loadFirestore() {
    var W = ww();
    if (W && W.loadFirestore) return withTimeout(W.loadFirestore(), 8000);
    if (W && W.fs) return withTimeout(W.fs(), 8000);
    if (!window.firebase) throw new Error('Sign in to compare progress.');
    if (firebase.firestore) {
      var app = (firebase.apps || []).filter(function (a) { return a.options && a.options.apiKey === 'AIzaSyDeuNBGHcwU4rFyOcsfGxLHjmEdpADacmc'; })[0] || firebase.app();
      return firebase.firestore(app);
    }
    var v = firebase.SDK_VERSION || '10.12.2';
    await withTimeout(loadScript('https://www.gstatic.com/firebasejs/' + v + '/firebase-firestore' + (/^8\./.test(v) ? '' : '-compat') + '.js'), 8000);
    var app2 = firebase.app();
    return firebase.firestore(app2);
  }

  async function ownerKeyOfCode(code) {
    var W = ww();
    code = String(code || '').toUpperCase();
    if (!code) return null;
    if (W && W.ownerKeyOfCode) return W.ownerKeyOfCode(code);
    if (!W || !W.db) return null;
    try {
      var raw = (await W.db.ref('accounts/friend_codes/' + code).once('value')).val();
      var key = typeof raw === 'string' ? raw : raw && (raw.email_key || raw.emailKey || raw.user_key || raw.key);
      if (key) {
        var fc = (await W.db.ref('users/' + key + '/friend_code').once('value')).val();
        if (String(fc || '').toUpperCase() === code) return key;
      }
      var q = (await W.db.ref('users').orderByChild('friend_code').equalTo(code).limitToFirst(1).once('value')).val();
      if (q) return Object.keys(q)[0];
    } catch (e) {}
    return null;
  }

  async function readProfile(code) {
    var W = ww(), key = await ownerKeyOfCode(code), prof = {};
    if (key && W && W.db) {
      try { prof = (await W.db.ref('users/' + key).once('value')).val() || {}; } catch (e) {}
    }
    var name = prof.username || prof.display_name || '';
    var avatar = secure(prof.avatar_url || prof.photoURL || prof.photo_url || prof.avatar || (prof.profile && prof.profile.avatar) || '');
    return { key: key, prof: prof, name: name, avatar: avatar };
  }

  function myCode() {
    var W = ww();
    if (!W) return '';
    if (W.me && W.me.friendCode) return String(W.me.friendCode).toUpperCase();
    if (W.friendCode) return String(W.friendCode).toUpperCase();
    return '';
  }

  async function readTracking(code) {
    await scoreReady;
    var fs = await loadFirestore();
    if (!fs || !code) return [];
    var out = [], seen = {};
    for (var i = 0; i < TRACK_PLATS.length; i++) {
      var p = TRACK_PLATS[i], snap;
      try { snap = await fs.collection('user').doc(String(code).toUpperCase()).collection('platform').doc(p).collection('game').where('updatedAt', '>', new Date(0)).get(); }
      catch (e) { continue; }
      var docs = [];
      snap.forEach(function (doc) { docs.push(doc); });
      for (var j = 0; j < docs.length; j++) {
        var doc = docs[j], sk = p + '|' + doc.id;
        if (seen[sk]) continue;
        seen[sk] = 1;
        var d = doc.data() || {};
        var cat = await loadCatalog(doc.id);
        var sc = window.WWTrackScore ? WWTrackScore.score(d, cat) : { done: 0, total: 0, progress: null, status: 'Started', note: '' };
        var title = /^wildlands$/i.test(doc.id) ? 'Ghost Recon Wildlands' : ((cat && (cat.game || cat.title)) || doc.id);
        out.push({ id: doc.id, title: title, platform: PLAT_NAME[p] || p, status: sc.status, progress: sc.progress, note: sc.note, done: sc.done, total: sc.total });
      }
    }
    out.sort(function (a, b) { return String(a.title).localeCompare(String(b.title)); });
    return out;
  }

  async function readMobile(code) {
    var fs = await loadFirestore();
    if (!fs || !code) return {};
    var out = {};
    try {
      var snap = await fs.collection('user').doc(String(code).toUpperCase()).collection('platform').doc('mobile').collection('game').get();
      snap.forEach(function (d) { var v = d.data() || {}; if (v.progress) out[d.id] = v.progress; });
    } catch (e) {}
    return out;
  }

  function mobileLine(k, d) {
    d = d || {};
    var n = function (v) { return Number(v || 0).toLocaleString(); };
    if (k === 'farm' || k === 'farm_mp') return 'Level ' + n(d.level) + ' · $' + n(d.coins) + (d.achTotal ? ' · ' + n(d.ach) + '/' + n(d.achTotal) + ' achievements' : '');
    if (k === 'survive') return 'Power Plant Lv' + n(d.pp) + ' · ' + n(d.zones) + '/25 areas · ' + n(d.kills) + ' infected';
    if (k === 'bastion' || d.kind === 'bastion') return 'Best wave ' + n(d.best) + ' · ' + n(d.kills) + ' kills';
    if (d.kind === 'record') return 'vs friends ' + n(d.w) + '–' + n(d.l) + ' · vs bots ' + n(d.bw) + '–' + n(d.bl);
    if (d.level != null) return 'Level ' + n(d.level);
    return 'Progress saved';
  }

  /* ---------- UI ---------- */
  var host, root, lastFocus;
  function ensureUi() {
    if (host) return;
    host = document.createElement('div');
    host.id = 'ww-friend-host';
    root = host.attachShadow({ mode: 'open' });
    root.innerHTML = '<style>' +
      ':host{all:initial}' +
      '*{box-sizing:border-box;font-family:Inter,-apple-system,Segoe UI,Roboto,sans-serif}' +
      '.bg{position:fixed;inset:0;z-index:2147483600;background:rgba(0,0,0,.72);display:flex;align-items:flex-end;justify-content:center;padding:0;backdrop-filter:blur(8px)}' +
      '.bg[hidden]{display:none!important}' +
      '@media(min-width:640px){.bg{align-items:center;padding:1rem}}' +
      '.box{width:100%;max-width:440px;max-height:min(92vh,720px);overflow:auto;background:#16161e;color:#e8ecf3;border:1px solid rgba(255,255,255,.12);border-radius:1.25rem 1.25rem 0 0;padding:1.1rem 1.1rem calc(1.1rem + env(safe-area-inset-bottom));box-shadow:0 24px 60px rgba(0,0,0,.55)}' +
      '@media(min-width:640px){.box{border-radius:1.25rem;max-width:520px}}' +
      '.hd{display:flex;align-items:center;gap:.85rem;margin-bottom:1rem}' +
      '.av{width:64px;height:64px;border-radius:50%;object-fit:cover;background:#1e1e24;border:3px solid #ff5f1f;flex:none}' +
      '.ini{width:64px;height:64px;border-radius:50%;background:linear-gradient(135deg,#ff5f1f,#9e3a12);color:#fff;font-weight:800;display:flex;align-items:center;justify-content:center;flex:none;font-size:1.4rem}' +
      '.nm{font-weight:900;font-size:1.15rem;line-height:1.2}' +
      '.sub{color:#9aa4b2;font-size:.78rem;font-weight:700;margin-top:.15rem}' +
      '.x{margin-left:auto;width:44px;height:44px;border:0;border-radius:12px;background:rgba(255,255,255,.08);color:#e8ecf3;font-size:1.2rem;cursor:pointer}' +
      '.acts{display:grid;grid-template-columns:1fr 1fr;gap:.55rem}' +
      '.act{min-height:48px;border:1px solid rgba(255,255,255,.12);background:rgba(127,127,127,.14);color:#e8ecf3;border-radius:.85rem;font-weight:800;font-size:.78rem;cursor:pointer;padding:.55rem .6rem;text-align:left}' +
      '.act:hover,.act:focus{border-color:#ff5f1f;outline:none}' +
      '.act.pri{background:#ff5f1f;border-color:#ff5f1f;color:#fff}' +
      '.panel{margin-top:.9rem}' +
      '.row{display:flex;justify-content:space-between;gap:.6rem;padding:.55rem 0;border-bottom:1px solid rgba(255,255,255,.08);font-size:.82rem}' +
      '.mute{color:#9aa4b2}' +
      '.bar{height:7px;border-radius:99px;background:rgba(127,127,127,.25);overflow:hidden;margin-top:.3rem}' +
      '.bar>i{display:block;height:100%;background:#ff5f1f}' +
      '.cols{display:grid;grid-template-columns:1fr 1fr;gap:.6rem}' +
      'h3{margin:.2rem 0 .5rem;font-size:.78rem;letter-spacing:.08em;text-transform:uppercase;color:#ff5f1f}' +
      '</style><div class="bg" id="bg" hidden></div>';
    document.body.appendChild(host);
    root.getElementById('bg').addEventListener('click', function (e) { if (e.target.id === 'bg') close(); });
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && host && !root.getElementById('bg').hidden) close(); });
  }

  function close() {
    if (!root) return;
    root.getElementById('bg').hidden = true;
    root.getElementById('bg').innerHTML = '';
    if (lastFocus && lastFocus.focus) try { lastFocus.focus(); } catch (e) {}
  }

  function avatarHtml(url, name) {
    url = secure(url);
    if (url) return '<img class="av" src="' + esc(url) + '" alt="" referrerpolicy="no-referrer">';
    return '<div class="ini">' + esc(initial(name)) + '</div>';
  }
  function wireAvatarFallback(scope, name) {
    var img = scope && scope.querySelector && scope.querySelector('img.av');
    if (!img) return;
    img.onerror = function () {
      var d = document.createElement('div');
      d.className = 'ini';
      d.textContent = initial(name);
      img.replaceWith(d);
    };
  }

  function gameRows(list) {
    if (!list || !list.length) return '<div class="mute">No tracked games yet.</div>';
    return list.map(function (g) {
      return '<div class="row"><div style="min-width:0;flex:1"><b>' + esc(g.title) + '</b><div class="mute">' + esc([g.platform, g.status, g.note].filter(Boolean).join(' · ')) + '</div>' +
        (g.progress != null ? '<div class="bar"><i style="width:' + Math.min(100, g.progress) + '%"></i></div>' : '') +
        '</div><b>' + (g.progress != null ? g.progress + '%' : '') + '</b></div>';
    }).join('');
  }

  function mobileRows(map) {
    var keys = Object.keys(map || {}).filter(function (k) { return map[k]; });
    if (!keys.length) return '<div class="mute">No mobile game progress yet.</div>';
    return keys.map(function (k) {
      return '<div class="row"><div><b>' + esc(MG[k] || k) + '</b><div class="mute">' + esc(mobileLine(k, map[k])) + '</div></div></div>';
    }).join('');
  }

  async function open(info) {
    info = info || {};
    var code = String(info.code || '').toUpperCase();
    if (!code) return;
    ensureUi();
    lastFocus = document.activeElement;
    var bg = root.getElementById('bg');
    var name = info.name || code;
    bg.hidden = false;
    bg.innerHTML = '<div class="box" role="dialog" aria-modal="true" aria-labelledby="wwf-name">' +
      '<div class="hd">' + avatarHtml(info.avatar, name) +
      '<div><div class="nm" id="wwf-name">' + esc(name) + '</div><div class="sub">#' + esc(code) + '</div></div>' +
      '<button type="button" class="x" id="wwf-x" aria-label="Close">✕</button></div>' +
      '<div class="acts">' +
      '<button type="button" class="act pri" data-act="profile">View Profile</button>' +
      '<button type="button" class="act" data-act="message">Message</button>' +
      '<button type="button" class="act" data-act="games">Compare Game Progress</button>' +
      '<button type="button" class="act" data-act="mobile">Mobile Game Progress</button>' +
      '</div><div class="panel" id="wwf-panel"></div></div>';
    root.getElementById('wwf-x').onclick = close;
    bg.querySelector('.box').addEventListener('click', function (e) { e.stopPropagation(); });
    wireAvatarFallback(bg, name);
    bg.querySelectorAll('[data-act]').forEach(function (btn) {
      btn.onclick = function () { act(btn.getAttribute('data-act'), code, name); };
    });
    root.getElementById('wwf-x').focus();

    var live = await readProfile(code);
    if (root.getElementById('bg').hidden) return;
    if (live.name) { name = live.name; root.getElementById('wwf-name').textContent = live.name; }
    if (live.avatar) {
      var hd = bg.querySelector('.hd');
      var old = hd.querySelector('.av, .ini');
      if (old) { old.outerHTML = avatarHtml(live.avatar, name); wireAvatarFallback(bg, name); }
    }
    if (live.key && ww() && ww().db) {
      var avRef = ww().db.ref('users/' + live.key + '/avatar_url');
      var nmRef = ww().db.ref('users/' + live.key + '/username');
      var onAv = function (s) {
        if (root.getElementById('bg').hidden) { try { avRef.off('value', onAv); nmRef.off('value', onNm); } catch (e) {} return; }
        var url = secure(s.val() || '');
        if (!url) return;
        var hd2 = bg.querySelector('.hd');
        var old2 = hd2 && hd2.querySelector('.av, .ini');
        if (old2) { old2.outerHTML = avatarHtml(url, name); wireAvatarFallback(bg, name); }
      };
      var onNm = function (s) {
        if (root.getElementById('bg').hidden) { try { avRef.off('value', onAv); nmRef.off('value', onNm); } catch (e) {} return; }
        var n = s.val();
        if (n) { name = String(n); var el = root.getElementById('wwf-name'); if (el) el.textContent = name; }
      };
      avRef.on('value', onAv);
      nmRef.on('value', onNm);
    }
    bg.querySelectorAll('[data-act]').forEach(function (btn) {
      btn.onclick = function () { act(btn.getAttribute('data-act'), code, name); };
    });
  }

  async function act(kind, code, name) {
    var panel = root.getElementById('wwf-panel');
    if (kind === 'profile') {
      location.href = rootUrl('profile.html#' + encodeURIComponent(code));
      return;
    }
    if (kind === 'message') {
      var live = await readProfile(code);
      close();
      var W = ww();
      if (live.key && W && W.openChat) { W.openChat(live.key, live.name || name); return; }
      if (!W || !W.openChat) {
        try { await loadScript(rootUrl('assets/ww-social.js')); } catch (e) {}
        await waitWW(4000);
        W = ww();
      }
      if (live.key && W && W.openChat) W.openChat(live.key, live.name || name);
      else location.href = rootUrl('profile.html#' + encodeURIComponent(code));
      return;
    }
    if (kind === 'games') {
      panel.innerHTML = '<div class="mute">Loading tracked games…</div>';
      var mine = myCode();
      var pair;
      try { pair = await Promise.all([mine ? readTracking(mine) : Promise.resolve([]), readTracking(code)]); }
      catch (e) { panel.innerHTML = '<h3>Game progress</h3><div class="mute">Could not load tracked games right now. Sign in and try again.</div>'; return; }
      var meList = pair[0], frList = pair[1];
      var titles = {};
      meList.concat(frList).forEach(function (g) { titles[g.title + '|' + g.platform] = g; });
      var keys = Object.keys(titles).sort();
      if (!keys.length) { panel.innerHTML = '<h3>Game progress</h3><div class="mute">No tracked games to compare yet.</div>'; return; }
      panel.innerHTML = '<h3>Game progress</h3><div class="cols"><div><div class="mute" style="margin-bottom:.3rem">You</div>' +
        keys.map(function (k) {
          var g = meList.filter(function (x) { return x.title + '|' + x.platform === k; })[0];
          return g ? gameRows([g]) : '<div class="row mute">—</div>';
        }).join('') + '</div><div><div class="mute" style="margin-bottom:.3rem">' + esc(name) + '</div>' +
        keys.map(function (k) {
          var g = frList.filter(function (x) { return x.title + '|' + x.platform === k; })[0];
          return g ? gameRows([g]) : '<div class="row mute">—</div>';
        }).join('') + '</div></div>';
      return;
    }
    if (kind === 'mobile') {
      panel.innerHTML = '<div class="mute">Loading mobile games…</div>';
      var mineM = myCode();
      var mp;
      try { mp = await Promise.all([mineM ? readMobile(mineM) : Promise.resolve({}), readMobile(code)]); }
      catch (e) { panel.innerHTML = '<h3>Mobile games</h3><div class="mute">Could not load mobile game progress right now. Sign in and try again.</div>'; return; }
      panel.innerHTML = '<h3>Mobile games</h3><div class="cols"><div><div class="mute" style="margin-bottom:.3rem">You</div>' + mobileRows(mp[0]) +
        '</div><div><div class="mute" style="margin-bottom:.3rem">' + esc(name) + '</div>' + mobileRows(mp[1]) + '</div></div>' +
        '<div style="margin-top:.7rem"><a href="' + esc(rootUrl('profile.html#' + encodeURIComponent(code))) + '" style="color:#ff8a4c;font-weight:800;text-decoration:none">Open their profile</a></div>';
    }
  }

  function fromEl(el) {
    return {
      code: el.getAttribute('data-ww-friend-code'),
      name: el.getAttribute('data-ww-friend-name') || '',
      avatar: el.getAttribute('data-ww-friend-avatar') || ''
    };
  }

  document.addEventListener('click', function (e) {
    if (e.defaultPrevented || e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    var el = e.target && e.target.closest && e.target.closest('[data-ww-friend-code]');
    if (!el) return;
    var code = el.getAttribute('data-ww-friend-code');
    if (!code) return;
    e.preventDefault();
    e.stopPropagation();
    open(fromEl(el));
  }, true);

  document.addEventListener('keydown', function (e) {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    var el = e.target && e.target.closest && e.target.closest('[data-ww-friend-code]');
    if (!el) return;
    e.preventDefault();
    open(fromEl(el));
  }, true);

  window.WWFriend = { open: open, close: close };
}());
