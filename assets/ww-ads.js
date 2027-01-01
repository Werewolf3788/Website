/* Werewolf Project - shared ad loader. Every page with ads loads this instead of Google's ad tag.
   Overlay ads are the problem this file guards against: Google's tag always gets data-overlays="bottom"
   so a top anchor cannot cover the header if Overlay formats are still on in AdSense.
   Vignette (full-screen) ads cannot be turned off from the page; turn those off in AdSense:
   Ads > By site > Edit > Overlay formats > Vignette ads, and Top anchor.
   Inline "Sponsored" sections sit in the normal page flow, never sticky and never first at the top.
   Auto ads can stay on, or be turned off in AdSense if you only want these manual inline slots.
   If this visitor bought "No ads" (see no-ads.html), Google's ad script is never loaded, so no ads anywhere.
   data-* attributes on this script tag are copied onto Google's tag (e.g. data-ad-frequency-hint for game ad breaks).
   Ad-free end time: localStorage "ww_noads_until" (ms). Signed-in buyers also have it at RTDB noads/{uid}/until,
   which is copied here so a pass bought on one device works on the others after a page load. */
(function () {
  'use strict';
  var KEY = 'ww_noads_until', CLIENT = 'ca-pub-2509348249117288';
  // Existing AdSense display unit. Leave blank to keep the inline section invisible until a real slot ID is pasted in.
  var ADSENSE_BANNER_SLOT_ID = '7536100738';
  var DB = 'https://entertainment-71888-default-rtdb.firebaseio.com/';
  var me = document.currentScript;
  var until = function () { return +localStorage.getItem(KEY) || 0; };
  var paid = Date.now() < until();

  window.WWAds = {
    adFree: function () { return Date.now() < until(); },
    until: until,
    slotId: ADSENSE_BANNER_SLOT_ID,
    // only ever moves the end time forward
    extend: function (t) { if (t > until()) localStorage.setItem(KEY, String(t)); },
    // Full-screen H5 interstitials are off. Games still call this at a pause; resume immediately so play is never blocked.
    // Inline banners still come from the Sponsored section below. Overlay / vignette ads are dashboard settings.
    gameBreak: function (name, before, after) {
      if (after) after();
    }
  };

  function injectStyles() {
    if (document.getElementById('ww-ad-slot-css')) return;
    var st = document.createElement('style');
    st.id = 'ww-ad-slot-css';
    st.textContent = [
      '.ww-ad-slot{display:flex;flex-direction:column;align-items:center;gap:6px;box-sizing:border-box;',
      'width:min(728px,calc(100% - 24px));margin:18px auto;padding:8px 10px 10px;',
      'background:rgba(15,23,42,.72);border:1px solid rgba(148,163,184,.22);border-radius:12px;',
      'position:static;float:none;clear:both}',
      '.ww-ad-slot .ww-ad-label{font:700 10px/1 system-ui,-apple-system,sans-serif;letter-spacing:.14em;',
      'text-transform:uppercase;color:#94a3b8}',
      '.ww-ad-slot ins.adsbygoogle{display:block;width:100%;max-width:100%;min-height:0}',
      '@media (max-width:640px){',
      '.ww-ad-slot{width:min(320px,calc(100% - 16px));margin:12px auto;padding:6px 8px 8px}',
      '.ww-ad-slot ins.adsbygoogle{width:320px;max-width:100%;height:100px}',
      '}',
      '.ww-noads .ww-ad-slot,.ww-noads ins.adsbygoogle{display:none!important}'
    ].join('');
    document.head.appendChild(st);
  }

  function pageLocked() {
    var lock = function (el) {
      if (!el) return false;
      var o = getComputedStyle(el);
      return o.overflow === 'hidden' || o.overflowY === 'hidden';
    };
    return lock(document.documentElement) || lock(document.body);
  }

  function insertBefore(node, slot) {
    if (node && node.parentNode) node.parentNode.insertBefore(slot, node);
  }

  function placeSlot(slot) {
    var marked = document.querySelector('[data-ww-ad-anchor]');
    if (marked) { insertBefore(marked, slot); return; }

    var cinema = document.getElementById('cinema');
    var games = document.getElementById('games');
    if (cinema && games && cinema.parentNode === games.parentNode) {
      insertBefore(games, slot);
      return;
    }

    var hubGames = document.querySelector('body > .games');
    var hubBottom = document.querySelector('body > .bottom');
    if (hubGames && hubBottom && hubGames.parentNode === hubBottom.parentNode) {
      insertBefore(hubBottom, slot);
      return;
    }

    var main = document.querySelector('main');
    if (main && main.parentNode) {
      if (main.nextSibling) main.parentNode.insertBefore(slot, main.nextSibling);
      else main.parentNode.appendChild(slot);
      return;
    }

    document.body.appendChild(slot);
  }

  function mountInlineSlot() {
    if (!ADSENSE_BANNER_SLOT_ID) return;
    if (document.querySelector('.ww-ad-slot, ins.adsbygoogle[data-ad-slot="' + ADSENSE_BANNER_SLOT_ID + '"]')) return;
    // Full-screen games lock scrolling; a banner there would sit hidden under the game, which AdSense forbids.
    if (pageLocked()) return;

    injectStyles();
    var mobile = window.matchMedia && window.matchMedia('(max-width: 640px)').matches;
    var wrap = document.createElement('aside');
    wrap.className = 'ww-ad-slot';
    wrap.setAttribute('aria-label', 'Advertisement');
    var label = document.createElement('div');
    label.className = 'ww-ad-label';
    label.textContent = 'Sponsored';
    var ins = document.createElement('ins');
    ins.className = 'adsbygoogle';
    ins.setAttribute('data-ad-client', CLIENT);
    ins.setAttribute('data-ad-slot', ADSENSE_BANNER_SLOT_ID);
    ins.setAttribute('data-ad-format', 'horizontal');
    if (mobile) {
      ins.style.display = 'inline-block';
      ins.style.width = '320px';
      ins.style.height = '100px';
      ins.setAttribute('data-full-width-responsive', 'false');
    } else {
      ins.style.display = 'block';
      ins.setAttribute('data-full-width-responsive', 'true');
    }
    wrap.appendChild(label);
    wrap.appendChild(ins);
    placeSlot(wrap);
    // Never leave the slot as the first thing on the page.
    if (wrap.parentNode === document.body && document.body.firstElementChild === wrap) {
      document.body.appendChild(wrap);
    }
    window.adsbygoogle.push({});
  }

  window.adsbygoogle = window.adsbygoogle || [];
  if (paid) {
    // games call adBreak/adConfig -> adsbygoogle.push(o); answer "no ad" so the game carries on
    window.adsbygoogle.push = function (o) {
      if (o && o.adBreakDone) setTimeout(function () { o.adBreakDone({ breakStatus: 'frequencyCapped' }); });
      return 0;
    };
    document.documentElement.classList.add('ww-noads');
    injectStyles();
  } else {
    var s = document.createElement('script');
    s.async = true; s.crossOrigin = 'anonymous';
    s.src = 'https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=' + CLIENT;
    if (me) for (var k in me.dataset) s.dataset[k] = me.dataset[k];
    // Safety fallback: keep overlay anchors off the top even if a page forgot the attribute.
    s.dataset.overlays = 'bottom';
    document.head.appendChild(s);

    if (document.body) mountInlineSlot();
    else addEventListener('DOMContentLoaded', mountInlineSlot);
  }

  // pick up a pass saved on the signed-in account (pages that load Firebase sign-in)
  addEventListener('load', function () {
    setTimeout(function () {
      var apps = (window.firebase && firebase.apps) || [];
      apps.forEach(function (app) {
        var u = app.auth && app.auth().currentUser;
        if (!u) return;
        u.getIdToken().then(function (tok) {
          return fetch(DB + 'noads/' + u.uid + '/until.json?auth=' + tok);
        }).then(function (r) { return r.json(); }).then(function (t) {
          if (typeof t === 'number') WWAds.extend(t);
        }).catch(function () {});
      });
    }, 3000);
  });
})();
