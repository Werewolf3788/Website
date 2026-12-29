// Site menu bar for every games/mobile page (same shell as the rest of the site).
// Loads assets/ww-shell.js so phones get the bottom bar and desktop gets the top menu.
(function () {
  'use strict';
  if (window.__wwMobileSiteNav) return;
  window.__wwMobileSiteNav = true;

  // Nested in Bastion's iframe: the parent page already has the site menu.
  try { if (window !== window.top) return; } catch (e) { return; }
  if (/[?&]embed=1(?:&|$)/.test(location.search)) return;

  var path = location.pathname.replace(/\/index\.html$/, '/');
  var m = path.match(/^(.*\/)games\/mobile(?:\/|$)/);
  var root = m ? m[1] : '/';
  var V = '20261229a';
  var html = document.documentElement;
  var page = (path.split('/').pop() || '').replace(/\.html$/, '');
  if (!page || page === 'mobile') page = 'index';
  if (/\/games\/mobile\/log(?:\/|$)/.test(path)) page = 'log';

  var FIT = { frogger: 1, mahjong: 1, bricks: 1, merge: 1, mines: 1, 'idle-city': 1 };
  var CANVAS = { farm: 1, survive: 1, race: 1, flight: 1, recon: 1, bastion: 1, log: 1 };
  html.classList.add('ww-mg');
  html.classList.add('ww-mg-' + page);
  if (page === 'index') html.classList.add('ww-mg-hub');
  else if (FIT[page]) html.classList.add('ww-mg-fit');
  else if (CANVAS[page]) html.classList.add('ww-mg-canvas');
  else html.classList.add('ww-mg-scroll');
  if (page === 'ironhold') html.classList.add('ww-mg-iron');
  if (page === 'bastion' || page === 'ironhold') html.setAttribute('data-ww-own-pwa', '');

  function addCss(href) {
    if (document.querySelector('link[href*="' + href.split('?')[0].split('/').pop() + '"]')) return;
    var l = document.createElement('link');
    l.rel = 'stylesheet';
    l.href = href;
    document.head.appendChild(l);
  }
  function addScript(src, defer) {
    return new Promise(function (ok, bad) {
      var s = document.createElement('script');
      s.src = src;
      if (defer) s.defer = true;
      s.onload = ok;
      s.onerror = function () { bad(new Error(src)); };
      document.head.appendChild(s);
    });
  }

  addCss(root + 'games/mobile/css/sitenav.css?v=' + V);
  addCss(root + 'assets/ww-shell.css?v=20261228a');

  window.WW_MG_SIZE = function (el) {
    var node = el || document.querySelector('canvas#gl, canvas#c, #view canvas, canvas');
    var top = 0, bot = 0;
    if (html.classList.contains('ww-shell-on')) {
      var bar = document.getElementById('ww-topbar');
      top = bar ? Math.round(bar.getBoundingClientRect().height) || 60 : 60;
      if (html.classList.contains('ww-bn-mode')) {
        var bn = document.getElementById('ww-bottom-nav');
        bot = bn ? Math.round(bn.getBoundingClientRect().height) || 66 : 66;
      }
    }
    if (node && node.clientWidth > 1 && node.clientHeight > 1) {
      var r = node.getBoundingClientRect();
      if (r.height < window.innerHeight - 1 || r.top > 1) {
        return { w: node.clientWidth, h: node.clientHeight, el: node, rect: r };
      }
    }
    var parent = node && node.parentElement;
    if (parent && parent.id === 'view' && parent.clientWidth > 1 && parent.clientHeight > 1) {
      return { w: parent.clientWidth, h: parent.clientHeight, el: node, rect: parent.getBoundingClientRect() };
    }
    return {
      w: window.innerWidth,
      h: Math.max(1, window.innerHeight - top - bot),
      el: node,
      rect: { left: 0, top: top, width: window.innerWidth, height: Math.max(1, window.innerHeight - top - bot) }
    };
  };

  function kickResize() {
    try { window.dispatchEvent(new Event('resize')); } catch (e) {
      var ev = document.createEvent('Event'); ev.initEvent('resize', true, true); window.dispatchEvent(ev);
    }
  }

  function bootShell() {
    if (window.__wwShell) { kickResize(); return; }
    addScript(root + 'assets/ww-shell.js?v=' + V, true).then(function () {
      var n = 0;
      (function wait() {
        if (document.getElementById('ww-topbar') || document.querySelector('[data-ww-nav-slot] .ww-menu') || n++ > 40) {
          kickResize();
          return;
        }
        setTimeout(wait, 50);
      })();
    }).catch(function () {});
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bootShell);
  else bootShell();

  window.addEventListener('ww-shell-rendered', kickResize);
})();
