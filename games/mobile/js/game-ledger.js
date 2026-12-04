/* game-ledger.js — one bridge between a mobile game's progress and the site's
 * collectibles / trophy tracker (public/games/<gameId>.json + games/all.html).
 *
 * How it fits together
 *  - public/games/<gameId>.json is the same tracker file a console game uses. The
 *    sync script copies every one of them into /platforms/games/<gameId> so the
 *    companion page can open it like any other game.
 *  - The companion stores/reads progress in user/{friend code}/platform/{platform}/game/{gameId}.
 *    Mobile games already save in that exact document, so this module writes its
 *    trophies/collectibles into the same document and the tracker fills in by itself.
 *
 * Usage in a game (after common.js, so window.WW exists):
 *   const ledger = GameLedger.init({
 *     game: 'hunt',                                  // Firestore doc id AND tracker file name
 *     file: '../../public/games/hunt.json',          // the tracker file
 *     snapshot: () => ({ stats: { harvests: P.harvests }, sets: { mounts: [...] } }),
 *     toast: (title, sub) => myToast(title, sub)
 *   });
 *   ledger.sync();            // call whenever progress changed
 *   ledger.render(element);   // draws the trophy case
 *
 * A trophy in the JSON carries an optional rule:
 *   "rule": { "key": "harvests", "goal": 10 }   -> earned when stats.harvests >= 10
 *   "rule": { "key": "reachedMountains" }       -> earned when the stat is true / 1
 *   "rule": { "allTrophies": true }             -> earned when every other trophy is
 * A collectible item is collected when sets[item.set] contains item.id.
 */
(function () {
  'use strict';
  if (window.__wwGameLedger) return;
  window.__wwGameLedger = true;

  var esc = function (s) {
    return String(s == null ? '' : s).replace(/[&<>\"]/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '\"': '&quot;' }[c];
    });
  };
  var read = function (k) { try { return JSON.parse(localStorage.getItem(k)) || null; } catch (e) { return null; } };
  var write = function (k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} };

  function styles() {
    if (document.getElementById('gl-css')) return;
    var st = document.createElement('style');
    st.id = 'gl-css';
    st.textContent =
      '.gl-wrap{font:13px/1.4 system-ui,sans-serif;color:#e8e6df}' +
      '.gl-top{display:flex;justify-content:space-between;align-items:center;margin:0 0 10px;font-weight:700;font-size:.8rem;letter-spacing:.04em;color:#e8c37a}' +
      '.gl-sec{margin:14px 0 6px;font-weight:800;font-size:.72rem;letter-spacing:.12em;text-transform:uppercase;color:#9aa08f}' +
      '.gl-row{display:flex;gap:10px;align-items:flex-start;padding:8px 10px;border-radius:10px;background:rgba(255,255,255,.04);border:1px solid rgba(255,255,255,.07);margin-bottom:6px}' +
      '.gl-row.on{border-color:rgba(232,195,122,.5);background:rgba(232,195,122,.09)}' +
      '.gl-row.locked{opacity:.52}' +
      '.gl-ic{font-size:18px;line-height:1;flex:none;width:22px;text-align:center;filter:grayscale(1);opacity:.6}' +
      '.gl-row.on .gl-ic{filter:none;opacity:1}' +
      '.gl-body{flex:1;min-width:0}.gl-body b{display:block;font-size:.82rem}.gl-body small{display:block;color:#a9ae9f;font-size:.72rem;margin-top:2px}' +
      '.gl-pct{flex:none;font-variant-numeric:tabular-nums;font-size:.72rem;color:#c9c6b8}' +
      '.gl-bar{height:4px;border-radius:3px;background:rgba(255,255,255,.12);margin-top:5px;overflow:hidden}' +
      '.gl-bar i{display:block;height:100%;background:linear-gradient(90deg,#b98c37,#f0d99a)}' +
      '.gl-empty{color:#a9ae9f;font-size:.8rem;padding:6px 0}';
    document.head.appendChild(st);
  }

  function GameLedger() {}
  GameLedger.init = function (opts) {
    opts = opts || {};
    var game = String(opts.game || 'game').toLowerCase();
    var L = {
      game: game,
      file: opts.file || ('../../public/games/' + game + '.json'),
      snapshot: opts.snapshot || function () { return {}; },
      toast: opts.toast || function () {},
      onChange: opts.onChange || function () {},
      def: null, trophies: [], sections: [], earned: read('ww_ledger_' + game) || {},
      earnedAt: {}, synced: 0, ready: false, error: null, _last: '', _lastPush: 0
    };

    function state() {
      var s;
      try { s = L.snapshot() || {}; } catch (e) { s = {}; }
      return { stats: s.stats || {}, sets: s.sets || {} };
    }
    function statValue(snap, rule) {
      if (!rule || !rule.key) return 0;
      var v = snap.stats[rule.key];
      if (typeof v === 'boolean') return v ? 1 : 0;
      v = Number(v);
      return isFinite(v) ? v : 0;
    }
    function goalOf(t) { return Number(t.rule && t.rule.goal) || 1; }

    L.progressOf = function (t) {
      if (t.rule && t.rule.allTrophies) {
        var others = L.trophies.filter(function (o) { return !(o.rule && o.rule.allTrophies); });
        var done = others.filter(function (o) { return L.earned[o.id]; }).length;
        return { value: done, goal: others.length };
      }
      var v = statValue(state(), t.rule);
      return { value: Math.min(v, goalOf(t)), goal: goalOf(t) };
    };
    L.isEarned = function (t) {
      if (L.earned[t.id]) return true;
      if (t.rule && t.rule.allTrophies) {
        var others = L.trophies.filter(function (o) { return !(o.rule && o.rule.allTrophies); });
        return others.length > 0 && others.every(function (o) { return L.earned[o.id]; });
      }
      return statValue(state(), t.rule) >= goalOf(t) && !!t.rule;
    };
    L.itemCollected = function (item) {
      var set = state().sets[item.set || ''];
      return !!(set && set.indexOf(item.id) >= 0);
    };
    L.counts = function () {
      var te = L.trophies.filter(L.isEarned).length;
      var items = 0, got = 0;
      L.sections.forEach(function (sec) {
        (sec.items || []).forEach(function (it) { items++; if (L.itemCollected(it)) got++; });
      });
      return { trophies: te, trophyTotal: L.trophies.length, items: got, itemTotal: items };
    };

    // Firestore: user/{friend code}/platform/mobile/game/{game}
    function payload() {
      var c = L.counts();
      var trophies = {}, collectibles = {};
      L.trophies.forEach(function (t) {
        if (L.isEarned(t)) trophies[t.id] = { earned: true, earnedAt: L.earnedAt[t.id] || Date.now() };
      });
      L.sections.forEach(function (sec) {
        var items = {};
        (sec.items || []).forEach(function (it) { if (L.itemCollected(it)) items[it.id] = { collected: true }; });
        collectibles[sec.key] = { items: items };
      });
      return {
        gameId: game, platform: 'mobile',
        trophies: trophies, collectibles: collectibles,
        trophies_earned: c.trophies, trophies_total: c.trophyTotal,
        trophies_percent: c.trophyTotal ? Math.round(c.trophies / c.trophyTotal * 100) : 0,
        ledgerAt: Date.now()
      };
    }
    function push() {
      var body = JSON.stringify(payload());
      if (body === L._last && Date.now() - L._lastPush < 60000) return;
      L._last = body;
      L._lastPush = Date.now();
      try {
        if (window.WW && WW.mobileDoc) {
          WW.mobileDoc(game).then(function (d) { return d && d.set(JSON.parse(body), { merge: true }); })
            .catch(function (e) { console.warn('ledger sync', e && (e.code || e.message)); });
        }
      } catch (e) { console.warn('ledger sync', e); }
    }
    function pull() {
      if (!(window.WW && WW.mobileDoc)) return;
      try {
        WW.mobileDoc(game).then(function (d) { return d && d.get(); }).then(function (snap) {
          if (!snap || !snap.exists) return;
          var d = snap.data() || {}, changed = false;
          Object.keys(d.trophies || {}).forEach(function (id) {
            if (d.trophies[id] && d.trophies[id].earned && !L.earned[id]) {
              L.earned[id] = true; L.earnedAt[id] = d.trophies[id].earnedAt || Date.now(); changed = true;
            }
          });
          if (changed) { write('ww_ledger_' + game, L.earned); L.changed(); }
        }).catch(function () {});
      } catch (e) {}
    }

    L.sync = function (silent) {
      if (!L.def) return;
      var fresh = [];
      L.trophies.forEach(function (t) {
        if (!L.earned[t.id] && L.isEarned(t)) {
          L.earned[t.id] = true; L.earnedAt[t.id] = Date.now(); fresh.push(t);
        }
      });
      if (fresh.length) {
        write('ww_ledger_' + game, L.earned);
        fresh.forEach(function (t) {
          try { L.toast((t.gameIcon || t.icon || '🏆') + ' ' + t.name, t.description || ''); } catch (e) {}
          L.onChange(t);
          try {
            if (window.WW && WW.db && WW.db.ref) {
              WW.db.ref('social/achFeed').push({
                n: (WW.nick || (WW.user && WW.user.displayName) || 'A hunter'), a: t.id, t: t.name,
                i: t.gameIcon || t.icon || '🏆', d: t.description || '', g: L.def.game || game,
                av: WW.avatar || '', ts: firebase.database.ServerValue.TIMESTAMP
              });
            }
          } catch (e) {}
        });
      }
      push();
    };
    L.changed = function () {
      L.synced++;
      if (L.onChange) L.onChange(null);
    };

    L.loading = fetch(L.file, { cache: 'force-cache' })
      .then(function (r) { if (!r.ok) throw new Error('tracker file ' + r.status); return r.json(); })
      .then(function (def) {
        L.def = def;
        L.trophies = (def.trophies || []).slice().sort(function (a, b) { return (a.trophyId || 0) - (b.trophyId || 0); });
        L.trophies.forEach(function (t, i) {
          t.id = String(t.trophyId != null ? t.trophyId : i);
        });
        L.sections = Object.keys(def.collectibles || {}).map(function (k) {
          var sec = def.collectibles[k] || {};
          return {
            key: k, name: sec.quest_name || k, region: sec.region || '',
            description: sec.description || '',
            // the section key is also the snapshot set that lists what is collected
            items: (sec.items || []).map(function (it) { return Object.assign({}, it, { set: it.set || k }); })
          };
        });
        L.ready = true;
        pull();
        setTimeout(function () { L.sync(true); }, 1200);
        return L;
      })
      .catch(function (e) { L.error = e; console.warn('GameLedger: ' + (e && e.message)); return L; });

    L.render = function (target) {
      var el = typeof target === 'string' ? document.getElementById(target) : target;
      if (!el) return;
      if (!L.ready) {
        el.innerHTML = '<div class="gl-empty">' + (L.error ? 'Trophy list unavailable offline.' : 'Loading trophies…') + '</div>';
        if (L.loading) L.loading.then(function () { if (L.ready) L.render(el); });
        return;
      }
      styles();
      var c = L.counts(), html = '';
      html += '<div class="gl-wrap"><div class="gl-top"><span>🏆 ' + c.trophies + ' / ' + c.trophyTotal + ' trophies</span><span>' +
        '🎖 ' + c.items + ' / ' + c.itemTotal + ' collectibles</span></div>';
      html += '<div class="gl-sec">Trophies</div>';
      L.trophies.forEach(function (t) {
        var on = L.isEarned(t), p = L.progressOf(t);
        html += '<div class="gl-row ' + (on ? 'on' : 'locked') + '"><span class="gl-ic">' + esc(t.gameIcon || t.icon || '🏆') + '</span>' +
          '<div class="gl-body"><b>' + esc(t.name) + '</b><small>' + esc(t.description || '') + '</small>' +
          (on ? '' : (p.goal > 1 ? '<div class="gl-bar"><i style="width:' + Math.round(p.value / p.goal * 100) + '%"></i></div>' : '')) +
          '</div><span class="gl-pct">' + (on ? 'Earned' : (p.goal > 1 ? p.value + '/' + p.goal : '—')) + '</span></div>';
      });
      L.sections.forEach(function (sec) {
        var got = (sec.items || []).filter(L.itemCollected).length;
        html += '<div class="gl-sec">' + esc(sec.name) + ' · ' + got + '/' + sec.items.length + '</div>';
        if (sec.description) html += '<div class="gl-empty" style="padding:0 0 6px">' + esc(sec.description) + '</div>';
        sec.items.forEach(function (it) {
          var on = L.itemCollected(it);
          html += '<div class="gl-row ' + (on ? 'on' : 'locked') + '"><span class="gl-ic">' + (on ? '★' : '☆') + '</span>' +
            '<div class="gl-body"><b>' + esc(it.name) + '</b>' + (it.location ? '<small>' + esc(it.location) + '</small>' : '') + '</div>' +
            '<span class="gl-pct">' + (on ? 'Collected' : '—') + '</span></div>';
        });
      });
      html += '</div>';
      el.innerHTML = html;
    };

    window.GameLedger[game] = L;
    return L;
  };

  window.GameLedger = GameLedger;
  GameLedger.version = '1.0.0';
})();
