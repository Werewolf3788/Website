/* ============================================================================
 * track-progress.js  -  one place to count a Game Companion save.
 * Lives in: /assets/track-progress.js
 *
 * Profile rows used to treat the trophy map as the whole game (Wildlands: 58
 * trophies) while still adding collected items into "done". Extra collectibles
 * then pushed done past 58, Math.min clamped the row to 58/58, and the game
 * showed Completed / 100% even when trophies were not platinum.
 *
 * Numerator: items actually earned / completed / collected.
 * Denominator: every saved trophy, medal, mission and collectible, using
 * trophies_total and each collectible group's total when those are larger
 * than the keys currently on the save.
 * ========================================================================== */
(function (root) {
  'use strict';

  function num(v) { var n = Number(v); return isFinite(n) ? n : 0; }

  function isDone(x) {
    if (x === true || x === 1) return true;
    if (!x || typeof x !== 'object') return false;
    return !!(x.earned || x.completed || x.collected);
  }

  function countMap(obj) {
    var total = 0, done = 0;
    if (!obj || typeof obj !== 'object') return { total: 0, done: 0 };
    Object.keys(obj).forEach(function (k) {
      var x = obj[k];
      if (x == null) return;
      total++;
      if (isDone(x)) done++;
    });
    return { total: total, done: done };
  }

  function countCollectibles(groups) {
    var total = 0, done = 0;
    if (!groups || typeof groups !== 'object') return { total: 0, done: 0 };
    Object.keys(groups).forEach(function (gk) {
      if (gk === 'gunsmith_scopes') return; // merged into Wildlands Accessory Cases
      var g = groups[gk];
      if (!g || typeof g !== 'object') return;
      var items = g.items && typeof g.items === 'object' ? g.items : null;
      var keys = items ? Object.keys(items) : [];
      var groupDone = 0;
      keys.forEach(function (id) {
        if (items[id] && items[id].collected) groupDone++;
      });
      var groupTotal = Math.max(keys.length, num(g.total));
      total += groupTotal;
      done += groupDone;
    });
    return { total: total, done: done };
  }

  function progress(doc) {
    var d = doc && typeof doc === 'object' ? doc : {};
    var trophies = countMap(d.trophies);
    var medals = countMap(d.medals);
    var missions = countMap(d.missions);
    var collectibles = countCollectibles(d.collectibles);
    var catalogTrophies = num(d.trophies_total);
    if (catalogTrophies > trophies.total) trophies.total = catalogTrophies;
    if (num(d.trophies_earned) > trophies.done && trophies.done === 0 && trophies.total) {
      trophies.done = Math.min(num(d.trophies_earned), trophies.total);
    }
    var total = trophies.total + medals.total + missions.total + collectibles.total;
    var done = trophies.done + medals.done + missions.done + collectibles.done;
    if (!total && d.sync && (d.sync.total || d.sync.earned != null)) {
      total = num(d.sync.total);
      done = num(d.sync.earned);
    }
    if (done > total) done = total;
    var pct = total ? Math.round(done / total * 100) : null;
    if (pct != null && pct > 100) pct = 100;
    var complete = total > 0 && done >= total && pct === 100;
    if (!complete && pct === 100) pct = 99;
    return {
      done: done,
      total: total,
      progress: pct,
      complete: complete,
      status: complete ? 'Completed' : (done ? 'In progress' : (total ? 'Started' : '')),
      note: total ? (done + '/' + total + ' tracked') : '',
      trophies: trophies,
      collectibles: collectibles
    };
  }

  var api = { progress: progress, isDone: isDone };
  root.WWTrack = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : global);
