/* assets/track-score.js - one counter for Game Companion saves on profile / friend compare.
 * Numerator: only earned trophies, completed missions, earned medals, collected items.
 * Denominator: the game catalog total when we have it, otherwise every saved key
 * (including unearned / uncollected entries). Never treats "keys present" as done. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.WWTrackScore = factory();
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  function num(n) { n = Number(n); return isNaN(n) ? 0 : n; }
  function vals(o) {
    if (!o) return [];
    if (Array.isArray(o)) return o.filter(Boolean);
    if (typeof o === 'object') return Object.values(o);
    return [];
  }
  function keys(o) {
    if (!o || typeof o !== 'object') return 0;
    return Array.isArray(o) ? o.filter(Boolean).length : Object.keys(o).length;
  }
  function flag(x, names) {
    if (x === true || x === 1) return true;
    if (!x || typeof x !== 'object') return false;
    for (var i = 0; i < names.length; i++) if (x[names[i]]) return true;
    return false;
  }
  function catalogItemCount(cat) {
    if (!cat) return 0;
    if (num(cat.collectibles_total) > 0) return num(cat.collectibles_total);
    var c = cat.collectibles, n = 0;
    if (!c) return 0;
    if (Array.isArray(c)) {
      c.forEach(function (g) { n += keys(g && (g.items || g)); });
      return n;
    }
    Object.keys(c).forEach(function (k) {
      var g = c[k];
      n += keys(g && g.items ? g.items : g);
    });
    return n;
  }
  function catalogCollectibleItems(cat) {
    var out = [];
    var c = cat && cat.collectibles;
    if (!c || typeof c !== 'object') return out;
    Object.keys(c).forEach(function (k) {
      var items = c[k] && c[k].items != null ? c[k].items : c[k];
      vals(items).forEach(function (it) { if (it && it.id) out.push(it); });
    });
    return out;
  }
  function saveCollectibles(d, catalog) {
    var total = 0, done = 0;
    var c = d && d.collectibles;
    var skip = {}, aliases = [], seen = {};
    catalogCollectibleItems(catalog).forEach(function (it) {
      var lids = Array.isArray(it.legacy_ids) ? it.legacy_ids.filter(Boolean) : [];
      if (!lids.length) return;
      aliases.push(it);
      lids.forEach(function (id) { skip[id] = true; });
    });
    function savedCollected(id) {
      if (!c || typeof c !== 'object') return false;
      var hit = false;
      Object.keys(c).forEach(function (k) {
        var items = c[k] && c[k].items != null ? c[k].items : c[k];
        if (items && items[id] && items[id].collected) hit = true;
      });
      return hit;
    }
    if (c && typeof c === 'object') {
      Object.keys(c).forEach(function (k) {
        var items = c[k] && c[k].items != null ? c[k].items : c[k];
        if (items && typeof items === 'object' && !Array.isArray(items)) {
          Object.keys(items).forEach(function (id) {
            var it = items[id];
            if (!it || typeof it !== 'object' || skip[id]) return;
            total++;
            if (it.collected) { done++; seen[id] = true; }
          });
        } else {
          vals(items).forEach(function (it) {
            if (!it || typeof it !== 'object') return;
            if (it.id && skip[it.id]) return;
            total++;
            if (it.collected) { done++; if (it.id) seen[it.id] = true; }
          });
        }
      });
    }
    aliases.forEach(function (it) {
      if (seen[it.id] || savedCollected(it.id)) return;
      if ((it.legacy_ids || []).some(savedCollected)) done++;
    });
    return { total: total, done: done };
  }
  function catalogFileId(gameId) {
    return String(gameId || '').toLowerCase().replace(/[^a-z0-9]+/g, '');
  }

  function score(d, catalog) {
    d = d || {};
    var trophies = d.trophies, medals = d.medals, missions = d.missions;
    var tDone = vals(trophies).filter(function (x) { return flag(x, ['earned', 'completed']); }).length;
    var mDone = vals(medals).filter(function (x) { return flag(x, ['earned', 'completed']); }).length;
    var sDone = vals(missions).filter(function (x) { return flag(x, ['completed', 'earned']); }).length;
    var col = saveCollectibles(d, catalog);

    var tTotal = Math.max(keys(trophies), num(d.trophies_total), num(d.sync && d.sync.total), catalog && Array.isArray(catalog.trophies) ? catalog.trophies.length : 0);
    var mTotal = Math.max(keys(medals), catalog && Array.isArray(catalog.medals) ? catalog.medals.length : 0);
    var sTotal = Math.max(keys(missions), catalog && catalog.missions ? keys(catalog.missions) : 0);
    var cTotal = Math.max(col.total, catalogItemCount(catalog));

    // Platform sync can report earned/total even when the checklist maps are empty.
    if (!tTotal && d.sync) {
      tTotal = num(d.sync.total);
      tDone = Math.max(tDone, num(d.sync.earned));
    }

    var total = tTotal + mTotal + sTotal + cTotal;
    var done = tDone + mDone + sDone + col.done;
    if (total && done > total) done = total;
    var complete = total > 0 && done >= total;
    var progress = total ? Math.round(done / total * 100) : null;
    if (progress != null && progress >= 100 && !complete) progress = 99;
    if (progress != null && progress > 100) progress = 100;
    return {
      done: done,
      total: total,
      progress: progress,
      complete: complete,
      status: complete ? 'Completed' : (done ? 'In progress' : 'Started'),
      note: total ? (done + '/' + total + ' tracked') : '',
      trophies: { done: tDone, total: tTotal },
      collectibles: { done: col.done, total: cTotal }
    };
  }

  return { score: score, catalogFileId: catalogFileId, catalogItemCount: catalogItemCount };
}));
