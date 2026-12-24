// Auto-update for every page in games/mobile (plain script, include it on each page).
// Installed apps and phone browsers don't always have a refresh button, so the page watches for a new deploy itself:
// the deploy workflow writes version.json (the commit it shipped) at the site root, and this script checks it every
// minute and whenever the app comes back to the screen. When it changes, the page reloads with the new version.
//   A page reloads by itself ONLY if it says it is safe: it sets window.WW_BUSY and that returns false
//   (e.g. Bastion outside a battle, Monopoly / Wahoo when you are not in a running game, the hub). Every other
//   page, and any game in progress, just shows a small "Update ready" bar to tap: an update never resets a game.
//   - window.WW_BEFORE_RELOAD (optional, may return a promise): lets a game save before the reload.
//   After an update each game shows a one-time "What's new" popup from games/mobile/changelog.json
//   (add an entry there with every game change), or a short "Updated" toast when there is no note for it.
//   Site pages (loaded by assets/ww-shell.js, window.WW_SITE_PAGE): a page that is open never reloads by itself.
//   It shows the "Update ready" bar; the new version loads when you tap the bar or open another page.
(function () {
  'use strict';
  if (window.__wwAutoUpdate) return; window.__wwAutoUpdate = true;
  var m = location.pathname.match(/^(.*\/)games\/mobile\//), root = window.WW_SITE_ROOT || (m ? m[1] : '/');
  var URL_V = root + 'version.json', current = null, pending = null, lastInput = Date.now(), bar = null, reloading = false;

  // no WW_BUSY on the page = we can't tell whether a game is running, so treat it as busy and never reload by ourselves
  function busy() {
    try {
      if (typeof window.WW_BUSY === 'function') return !!window.WW_BUSY();
      if (!window.WW_SITE_PAGE) return true;
      var a = document.activeElement;   // site pages: busy only while typing
      return !!(a && (a.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)));
    } catch (e) { return true; }
  }
  ['pointerdown', 'keydown', 'touchstart', 'wheel'].forEach(function (ev) { addEventListener(ev, function () { lastInput = Date.now(); }, { passive: true, capture: true }); });

  function check() {
    if (reloading) return;
    fetch(URL_V + '?t=' + Date.now(), { cache: 'no-store' }).then(function (r) { return r.ok ? r.json() : null; }).then(function (d) {
      if (!d || !d.v) return;
      if (current === null) { current = d.v; return; }      // the version this page was loaded with
      if (d.v !== current) { pending = d.v; maybeReload(); }
    }).catch(function () {});
  }

  function reload() {
    if (reloading) return; reloading = true;
    var go = function () {
      try {
        var u = new URL(location.href); u.searchParams.set('v', String(pending).slice(0, 7));
        location.replace(u.toString());
      } catch (e) { location.reload(); }
    };
    var p = null; try { p = window.WW_BEFORE_RELOAD && window.WW_BEFORE_RELOAD(); } catch (e) {}
    if (p && p.then) { var t = setTimeout(go, 3000); p.then(function () { clearTimeout(t); setTimeout(go, 300); }, function () { clearTimeout(t); go(); }); }
    else setTimeout(go, 600);
  }

  function showBar() {
    if (bar) return;
    bar = document.createElement('button');
    bar.type = 'button';
    bar.textContent = '🔄 Update ready · tap to load it';
    bar.style.cssText = 'position:fixed;left:50%;transform:translateX(-50%);bottom:calc(14px + env(safe-area-inset-bottom));z-index:99999;border:0;border-radius:999px;padding:10px 16px;font:700 14px system-ui,sans-serif;background:#22c55e;color:#04210f;box-shadow:0 6px 20px rgba(0,0,0,.45);cursor:pointer';
    bar.onclick = reload;
    document.body.appendChild(bar);
  }

  function maybeReload() {
    if (!pending || reloading) return;
    if (document.hidden) return;                               // reload when the app comes back to the screen
    if (!window.WW_SITE_PAGE && !busy() && Date.now() - lastInput > 8000) return reload();
    showBar();
  }

  document.addEventListener('visibilitychange', function () {
    if (document.hidden) return;
    // Mobile games that said they are idle may load the new version on return.
    // Site pages (tracker, map, profile, home) stay as they are until the user taps the bar.
    if (pending && !window.WW_SITE_PAGE && !busy()) return reload();
    check();
  });
  addEventListener('pageshow', function (e) { if (e.persisted) check(); });
  setInterval(check, 60000);
  setInterval(maybeReload, 4000);
  check();

  // What's new: once per update, list what changed in this game (games/mobile/changelog.json). Game pages only.
  // If the page just reloaded itself for an update and there is no note for this game, a short toast still says so.
  if (!m || window.WW_SITE_PAGE) return;
  var page = (location.pathname.split('/').pop() || '').replace(/\.html$/, '');
  if (!page || page === 'mobile') page = 'index';
  var justUpdated = /[?&]v=/.test(location.search);
  if (justUpdated) try { var u = new URL(location.href); u.searchParams.delete('v'); history.replaceState(history.state, '', u.toString()); } catch (e) {}   // toast once, not on every refresh
  function onBody(f) { if (document.body) f(); else addEventListener('DOMContentLoaded', f); }
  function esc(t) { return String(t).replace(/[&<>]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]; }); }
  function toast() {
    onBody(function () {
      var t = document.createElement('div');
      t.textContent = '✅ Updated to the newest version';
      t.style.cssText = 'position:fixed;left:50%;transform:translateX(-50%);top:calc(12px + env(safe-area-inset-top));z-index:2147483050;border-radius:999px;padding:9px 16px;font:700 14px system-ui,sans-serif;background:#16a34a;color:#fff;box-shadow:0 6px 20px rgba(0,0,0,.45);pointer-events:none';
      document.body.appendChild(t); setTimeout(function () { t.remove(); }, 4000);
    });
  }
  fetch(root + 'games/mobile/changelog.json', { cache: 'no-store' }).then(function (r) { return r.ok ? r.json() : null; }).then(function (j) {
    var KEY = 'mg_changelog_seen_' + page, list = (j && j.entries) || [];
    if (!list.length) { if (justUpdated) toast(); return; }
    var ids = list.map(function (e) { return +e.id || 0; }).sort(function (a, b) { return b - a; });
    var seen = +(localStorage.getItem(KEY) || localStorage.getItem('mg_changelog_seen') || 0);   // per game, so one game's popup doesn't hide another's
    localStorage.setItem(KEY, String(ids[0]));
    if (!seen) seen = ids[2] || 0;                              // first time on this device: show the two newest notes
    var fresh = list.filter(function (e) { return (+e.id || 0) > seen && (e.game === 'all' || e.game === page || (page === 'index' && e.game)); });
    if (!fresh.length) { if (justUpdated) toast(); return; }
    var items = []; fresh.forEach(function (e) { (e.items || []).forEach(function (it) { items.push(it); }); });
    var box = document.createElement('div');
    box.style.cssText = 'position:fixed;inset:0;z-index:2147483050;background:rgba(0,0,0,.6);display:flex;align-items:center;justify-content:center;padding:14px;font:14px/1.45 system-ui,sans-serif';
    box.innerHTML = '<div style="background:#1e293b;color:#e2e8f0;border:2px solid #22c55e;border-radius:16px;padding:16px 18px;width:min(94vw,440px);max-height:80vh;overflow:auto;box-shadow:0 14px 40px #000a">' +
      '<div style="font-weight:800;font-size:18px;margin-bottom:6px">🆕 What\u2019s new' + (fresh[0].date ? ' <small style="font-weight:500;opacity:.7">· ' + esc(fresh[0].date) + '</small>' : '') + '</div>' +
      '<ul style="margin:0;padding-left:20px">' + items.slice(0, 30).map(function (t) { return '<li>' + esc(t) + '</li>'; }).join('') + '</ul>' +
      '<button style="margin-top:12px;width:100%;background:#16a34a;color:#fff;border:0;border-radius:10px;padding:11px;font:700 15px system-ui,sans-serif;cursor:pointer">Got it</button></div>';
    var close = function () { box.remove(); };
    box.querySelector('button').onclick = close; box.addEventListener('pointerdown', function (e) { if (e.target === box) close(); });
    addEventListener('keydown', function k(e) { if (!box.isConnected) return removeEventListener('keydown', k, true); if (e.key === 'Escape' || e.key === 'Enter') close(); e.stopPropagation(); }, true);
    onBody(function () { document.body.appendChild(box); });
  }).catch(function () { if (justUpdated) toast(); });
})();
