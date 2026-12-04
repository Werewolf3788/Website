/* City Rush — game code. Loaded by games/mobile/idle-city.html. */
(function(){
'use strict';
var $ = function(id){ return document.getElementById(id); };
var LANE = $('lane'), SHEET = $('sheet');
var SAVE = 'cityrush_v1';

var DISTRICTS = [
  { n:'Lemonade Lane', goal:14, speed:15, gap:1.5, tip:3, who:['🧍','👩','🧑‍🦱'],
    story:'You borrow a folding table, a jug and a bag of lemons. One corner, one afternoon, and the first customer is already walking over.' },
  { n:'Old Market', goal:20, speed:12.5, gap:1.25, tip:4, who:['🧑‍🌾','👴','🧕'],
    story:'The market crowd is bigger and pickier. Keep the queue moving and the traders will start talking about the kid with the cart.' },
  { n:'Riverside Walk', goal:26, speed:11, gap:1.1, tip:5, who:['🚶','👨‍🦰','👵'],
    story:'A food cart licence, a proper awning, and joggers who order three things at once. Riverside does not wait for anyone.' },
  { n:'Station Row', goal:32, speed:9.5, gap:0.95, tip:6, who:['🧑‍💼','👩‍💻','🧑‍🎓'],
    story:'Commuters. Ninety seconds between trains and no patience at all. This is where a cart becomes a name.' },
  { n:'Uptown Terrace', goal:40, speed:8.2, gap:0.85, tip:8, who:['🎩','👗','🕴️'],
    story:'Uptown money, uptown manners, uptown queue. Rent is brutal, but one good afternoon here pays for the whole month.' },
  { n:'Grand Plaza', goal:48, speed:7, gap:0.72, tip:10, who:['🎉','🧑‍🚀','👑'],
    story:'The plaza is packed for the festival and your little cart is the only thing open. Keep serving — this is the shift they will remember.' }
];

var S = { district:0, cash:0, best:0, doubleTip:0, extraLife:0, slow:0, station3:true,
          served:0, earned:0, clears:0, streak:0, perfect:[] };
var G = null, raf = 0, last = 0;

function load(){
  try {
    var d = JSON.parse(localStorage.getItem(SAVE) || 'null');
    if (d) for (var k in S) if (typeof d[k] === 'number') S[k] = d[k];
    if (d && Array.isArray(d.perfect)) S.perfect = d.perfect.map(String);
  } catch (e) {}
}
function save(){ try { localStorage.setItem(SAVE, JSON.stringify(S)); } catch (e) {} ledgerSync(); }
function money(n){ if (n > 0) S.earned = (S.earned || 0) + n; S.cash += n; $('cash').textContent = Math.floor(S.cash); }

/* ---------------- district flow ---------------- */
function district(){ return DISTRICTS[Math.min(S.district, DISTRICTS.length - 1)]; }

function showSheet(html){ SHEET.innerHTML = html; SHEET.classList.add('on'); }
function hideSheet(){ SHEET.classList.remove('on'); }

function intro(){
  pause();
  var d = district();
  showSheet('<h2>District ' + (S.district + 1) + ' — ' + d.n + '</h2><p>' + d.story + '</p>' +
    '<p style="font-size:.78rem;color:#c4b5fd">Serve ' + d.goal + ' customers before you lose all three hearts. Tap the right counter for each order — wrong counter breaks your streak.</p>' +
    '<button class="big" id="beginBtn">Open the counter</button>');
  $('beginBtn').onclick = function(){ hideSheet(); startDistrict(); };
}

function startDistrict(){
  LANE.querySelectorAll('.cust').forEach(function(c){ c.remove(); });
  var d = district();
  G = { goal: d.goal, served: 0, lives: 3 + S.extraLife, combo: 0, spawnT: 0.6, custs: [], running: true,
        rush: 0, nextRush: 14, elapsed: 0, over: false };
  $('lives').textContent = G.lives;
  $('goal').textContent = '0 / ' + G.goal;
  $('combo').textContent = '';
  last = performance.now();
  cancelAnimationFrame(raf);
  raf = requestAnimationFrame(loop);
}

function pause(){ if (G) G.running = false; cancelAnimationFrame(raf); }

function loop(now){
  if (!G || !G.running) return;
  var dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  G.elapsed += dt;
  if (G.rush > 0) { G.rush -= dt; if (G.rush <= 0) setBanner(''); }
  if (G.elapsed >= G.nextRush) {
    G.rush = 7; G.nextRush += 22;
    setBanner('⚡ RUSH HOUR — double customers, double tips');
  }
  var d = district();
  var rate = (G.rush > 0 ? 2.1 : 1) * (1 + S.district * 0.05);
  G.spawnT -= dt;
  if (G.spawnT <= 0) { G.spawnT = d.gap / rate; spawn(d); }

  for (var i = G.custs.length - 1; i >= 0; i--) {
    var c = G.custs[i];
    if (c.state === 'served') { c.t += dt; if (c.t > 0.35) { c.el.remove(); G.custs.splice(i, 1); } continue; }
    if (c.state === 'angry') { c.t += dt; if (c.t > 0.6) { c.el.remove(); G.custs.splice(i, 1); } continue; }
    if (c.x > 0.1) c.x = Math.max(0.1, c.x - dt / c.speed);
    c.pat -= dt;
    var pct = Math.max(0, c.pat / c.maxPat * 100);
    c.el.querySelector('.pat i').style.width = pct + '%';
    c.el.classList.toggle('angry', pct < 30);
    if (c.pat <= 0) miss(c);
  }
  tidyQueue();
  for (var q = 0; q < G.custs.length; q++) if (G.custs[q].state === 'walk') place(G.custs[q]);
  raf = requestAnimationFrame(loop);
}

var RAILS = [{ y: 0.49, s: 0.78 }, { y: 0.63, s: 0.92 }, { y: 0.78, s: 1.06 }];

/* three lanes deep into the shop, and a queue where nobody stands inside anyone else */
function place(c){
  var r = RAILS[c.rail] || RAILS[0];
  c.el.style.left = (36 + c.x * (LANE.clientWidth - 80)) + 'px';
  c.el.style.top = (r.y * 100) + '%';
  c.el.style.transform = 'translate(-50%,-50%) scale(' + r.s + ')';
}
function tidyQueue(){
  for (var r = 0; r < RAILS.length; r++){
    var line = [];
    for (var i = 0; i < G.custs.length; i++){
      var c = G.custs[i];
      if (c.state === 'walk' && c.rail === r) line.push(c);
    }
    line.sort(function(a, b){ return a.x - b.x; });
    for (var k = 1; k < line.length; k++) if (line[k].x < line[k-1].x + 0.115) line[k].x = line[k-1].x + 0.115;
  }
}

function spawn(d){
  var orders = S.station3 ? ['🍋', '☕', '🍩'] : ['🍋', '☕', '🍩', '🍋'];
  var load = [0, 0, 0];
  G.custs.forEach(function(c){ if (c.state === 'walk') load[c.rail] = (load[c.rail] || 0) + 1; });
  var rail = 0;
  for (var r = 1; r < load.length; r++) if (load[r] < load[rail]) rail = r;
  var c = {
    x: 1.02 + Math.random() * 0.2, rail: rail, speed: d.speed * (0.85 + Math.random() * 0.35),
    order: orders[Math.floor(Math.random() * orders.length)],
    maxPat: (6 + Math.random() * 3) * (1 + S.slow * 0.18), state: 'walk', t: 0
  };
  c.pat = c.maxPat;
  var el = document.createElement('div');
  el.className = 'cust';
  el.innerHTML = '<div class="who">' + d.who[Math.floor(Math.random() * d.who.length)] + '</div>' +
    '<div class="ord">' + c.order + '</div><div class="pat"><i style="width:100%"></i></div>';
  LANE.appendChild(el);
  c.el = el;
  G.custs.push(c);
  tidyQueue();
  G.custs.forEach(function(k){ if (k.state === 'walk') place(k); });
}

function setBanner(t){
  var b = $('banner');
  b.textContent = t;
  b.classList.toggle('on', !!t);
}

function serve(order){
  if (!G || !G.running || G.over) return;
  var pick = null;
  G.custs.forEach(function(c){
    if (c.state !== 'walk' || c.order !== order) return;
    if (!pick || c.x < pick.x) pick = c;
  });
  if (!pick) { breakCombo(); flash(order, false); return; }
  G.combo++;
  S.served = (S.served || 0) + 1;
  if (G.combo > (S.streak || 0)) S.streak = G.combo;
  var mult = Math.min(3, 1 + G.combo * 0.12);
  var d = district();
  var tip = Math.round((d.tip + S.doubleTip) * mult * (G.rush > 0 ? 2 : 1));
  money(tip); pick.state = 'served'; pick.el.classList.add('gone');
  pick.t = 0;
  pick.el.querySelector('.ord').textContent = '+' + tip;
  G.served++;
  $('goal').textContent = G.served + ' / ' + G.goal;
  $('combo').textContent = G.combo > 1 ? 'x' + G.combo + ' streak' : '';
  flash(order, true);
  if (G.served >= G.goal) clearDistrict();
}

function flash(order, good){
  var b = document.querySelector('#floor button[data-o="' + order + '"]');
  if (!b) return;
  b.style.background = good ? '#4ade80' : '#ef4444';
  setTimeout(function(){ b.style.background = '#fcd34d'; }, 120);
}

function breakCombo(){
  if (G.combo > 2) setBanner('Streak lost');
  G.combo = 0;
  $('combo').textContent = '';
}

function miss(c){
  if (c.state !== 'walk') return;
  c.state = 'angry';
  c.t = 0;
  c.el.classList.add('gone');
  c.el.querySelector('.ord').textContent = '😤';
  G.combo = 0;
  $('combo').textContent = '';
  G.lives--;
  $('lives').textContent = Math.max(0, G.lives);
  if (G.lives <= 0) loseDistrict();
}

function clearDistrict(){
  G.over = true; G.running = false;
  pause();
  var bonus = 20 + S.district * 25;
  money(bonus);
  S.clears = (S.clears || 0) + 1;
  if (G.lives >= 3 + S.extraLife) {
    var won = String(S.district);
    if (S.perfect.indexOf(won) < 0) S.perfect.push(won);
  }
  save();
  setTimeout(function(){
    if (S.district >= DISTRICTS.length - 1) return ending();
    showSheet('<h2>District cleared — ' + district().n + '</h2>' +
      '<p>' + G.served + ' served, ' + bonus + ' bonus cash. Time for a proper upgrade before the next street.</p>' +
      '<div id="ups"></div><button class="big" id="nextBtn">Next district</button>');
    renderUpgrades();
    $('nextBtn').onclick = function(){
      S.district = Math.min(DISTRICTS.length - 1, S.district + 1);
      S.best = Math.max(S.best, S.district);
      save(); hideSheet(); intro();
    };
  }, 260);
}

function loseDistrict(){
  G.over = true; G.running = false;
  pause();
  save();
  setTimeout(function(){
    showSheet('<h2>Closing early</h2><p>The last customer walked off and the street emptied out. Nothing is lost — the cart is still yours, and the district will be just as busy in a minute.</p>' +
      '<button class="big" id="retryBtn">Try the district again</button>');
    $('retryBtn').onclick = function(){ hideSheet(); intro(); };
  }, 300);
}

var UPGRADES = [
  { k:'doubleTip', nm:'Better ingredients', sm:'+2 cash on every serve', cost:function(){ return 45 + S.doubleTip * 40; } },
  { k:'extraLife', nm:'Charm offensive', sm:'One more heart in every district', cost:function(){ return 70 + S.extraLife * 60; }, max:2 },
  { k:'slow', nm:'Comfier seating', sm:'Customers wait a bit longer', cost:function(){ return 50 + S.slow * 45; }, max:3 }
];

function renderUpgrades(){
  var html = '';
  UPGRADES.forEach(function(u, i){
    var maxed = u.max && S[u.k] >= u.max;
    var c = u.cost();
    html += '<div class="up"><div class="g"><div class="nm">' + u.nm + (maxed ? ' · maxed' : '') + '</div><div class="sm">' + u.sm + '</div></div>' +
      '<button data-u="' + i + '"' + (maxed || S.cash < c ? ' disabled' : '') + '>' + (maxed ? '✓' : c + ' 💰') + '</button></div>';
  });
  $('ups').innerHTML = html;
  [].forEach.call($('ups').querySelectorAll('[data-u]'), function(b){
    b.onclick = function(){
      var u = UPGRADES[+b.dataset.u], c = u.cost();
      if (S.cash < c) return;
      S.cash -= c; S[u.k]++;
      money(0); save(); renderUpgrades();
    };
  });
}

function ending(){
  showSheet('<h2>The plaza is yours</h2><p>Six districts, one folding table, and a queue that wraps the fountain. The city knows the cart now — and the cart knows what it is doing.</p>' +
    '<p style="font-size:.8rem">Keep playing: restart the plaza for a better score, or go back and take every district again with all the upgrades.</p>' +
    '<button class="big" id="againBtn">Back to Lemonade Lane</button>');
  $('againBtn').onclick = function(){ S.district = 0; save(); hideSheet(); intro(); };
}

/* ---------------- trophies and collectibles (site tracker) ---------------- */
// Read straight out of the same save the districts use, so the site's tracker
// stays in step with what is on this device.
var ledger = null;
function ledgerStats(){
  return {
    served: S.served || 0,
    earned: S.earned || 0,
    clears: S.clears || 0,
    best: S.best || 0,
    streak: S.streak || 0,
    upgrades: (S.doubleTip | 0) + (S.extraLife | 0) + (S.slow | 0)
  };
}
function ledgerSync(){
  if (!ledger) return;
  try { ledger.sync(); } catch (e) {}
}
function renderTrophies(){
  var box = $('trophyBox');
  if (!ledger || !box) return;
  try { ledger.render(box); } catch (e) {}
}
if (window.GameLedger) {
  ledger = GameLedger.init({
    game: 'cityrush',
    file: '../../public/games/cityrush.json',
    snapshot: function(){
      return { stats: ledgerStats(), sets: { perfect_shifts: (S.perfect || []).map(String) } };
    },
    toast: function(main, sub){
      setBanner('🏆 ' + (main || 'Trophy earned') + (sub ? ' — ' + sub : ''));
      clearTimeout(ledger.toastT);
      ledger.toastT = setTimeout(function(){
        setBanner(G && G.rush > 0 ? '⚡ RUSH HOUR — double customers, double tips' : '');
      }, 2400);
    }
  });
}
var awardsResume = false;
$('awardsBtn').onclick = function(){
  awardsResume = !!(G && G.running);
  if (G && G.running) { pause(); $('pauseBtn').textContent = '▶ Resume'; }
  showSheet('<h2>🏆 Awards</h2><p>Trophies and perfect shifts. The same awards show in the site tracker under City Rush.</p>' +
    '<div id="trophyBox"></div><button class="big" id="awardsBack">Back</button>');
  renderTrophies();
  $('awardsBack').onclick = function(){
    hideSheet();
    if (awardsResume && G && !G.over) {
      G.running = true; last = performance.now();
      $('pauseBtn').textContent = '⏸ Pause'; raf = requestAnimationFrame(loop);
    }
  };
};

$('floor').addEventListener('click', function(e){
  var b = e.target.closest('button');
  if (b && G && G.running) serve(b.dataset.o);
});
$('pauseBtn').onclick = function(){
  if (!G) return intro();
  if (G.running) { pause(); $('pauseBtn').textContent = '▶ Resume'; }
  else { G.running = true; last = performance.now(); $('pauseBtn').textContent = '⏸ Pause'; raf = requestAnimationFrame(loop); }
};
$('restartBtn').onclick = function(){ intro(); };
document.addEventListener('visibilitychange', function(){ if (document.hidden) { pause(); if (G) $('pauseBtn').textContent = '▶ Resume'; } });

load();
$('cash').textContent = Math.floor(S.cash);
$('lives').textContent = 3 + S.extraLife;
intro();
renderTrophies();
})();
