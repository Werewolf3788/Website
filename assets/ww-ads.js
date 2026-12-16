/* Werewolf Project - shared ad loader. Every page with ads loads this instead of Google's ad tag.
   If this visitor bought "No ads" (see no-ads.html), Google's ad script is never loaded, so no ads anywhere.
   data-* attributes on this script tag are copied onto Google's tag (e.g. data-ad-frequency-hint for game ad breaks).
   Ad-free end time: localStorage "ww_noads_until" (ms). Signed-in buyers also have it at RTDB noads/{uid}/until,
   which is copied here so a pass bought on one device works on the others after a page load. */
(function () {
  'use strict';
  var KEY = 'ww_noads_until', CLIENT = 'ca-pub-2509348249117288';
  var DB = 'https://entertainment-71888-default-rtdb.firebaseio.com/';
  var me = document.currentScript;
  var until = function () { return +localStorage.getItem(KEY) || 0; };
  var paid = Date.now() < until();

  window.WWAds = {
    adFree: function () { return Date.now() < until(); },
    until: until,
    // only ever moves the end time forward
    extend: function (t) { if (t > until()) localStorage.setItem(KEY, String(t)); },
    // H5 Games Ads: an interstitial at a natural pause (game over, level done). Google's frequency hint caps how often one shows.
    // before/after: pause or mute the game while the ad shows. Checks the pass at call time, since a pass synced from the account can arrive after load.
    gameBreak: function (name, before, after) {
      if (WWAds.adFree()) return;
      var o = { type: 'next', name: name };
      if (before) o.beforeAd = before;
      if (after) o.afterAd = after;
      window.adsbygoogle.push(o);
    }
  };

  window.adsbygoogle = window.adsbygoogle || [];
  if (paid) {
    // games call adBreak/adConfig -> adsbygoogle.push(o); answer "no ad" so the game carries on
    window.adsbygoogle.push = function (o) {
      if (o && o.adBreakDone) setTimeout(function () { o.adBreakDone({ breakStatus: 'frequencyCapped' }); });
      return 0;
    };
    document.documentElement.classList.add('ww-noads');
    var st = document.createElement('style');
    st.textContent = '.ww-noads ins.adsbygoogle{display:none!important}';
    document.head.appendChild(st);
  } else {
    var s = document.createElement('script');
    s.async = true; s.crossOrigin = 'anonymous';
    s.src = 'https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=' + CLIENT;
    if (me) for (var k in me.dataset) s.dataset[k] = me.dataset[k];
    // mobile games get H5 game ad breaks; a page that sets its own hint (the Log game) also runs its own adConfig
    var h5 = /\/games\/mobile\//.test(location.pathname) && !s.dataset.adFrequencyHint;
    if (h5) s.dataset.adFrequencyHint = '60s';
    document.head.appendChild(s);
    if (h5) window.adsbygoogle.push({ preloadAdBreaks: 'on' });

    // "Site banner" display unit at the end of every page that loads this file
    var banner = function () {
      if (document.querySelector('ins.adsbygoogle[data-ad-slot="7536100738"]')) return;
      // full-screen pages (games) lock scrolling; a banner there would sit hidden under the game, which AdSense forbids
      var lock = function (el) { var o = getComputedStyle(el); return o.overflow === 'hidden' || o.overflowY === 'hidden'; };
      if (lock(document.documentElement) || lock(document.body)) return;
      var ins = document.createElement('ins');
      ins.className = 'adsbygoogle';
      ins.style.display = 'block';
      ins.setAttribute('data-ad-client', CLIENT);
      ins.setAttribute('data-ad-slot', '7536100738');
      ins.setAttribute('data-ad-format', 'auto');
      ins.setAttribute('data-full-width-responsive', 'true');
      document.body.appendChild(ins);
      window.adsbygoogle.push({});
    };
    if (document.body) banner(); else addEventListener('DOMContentLoaded', banner);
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
