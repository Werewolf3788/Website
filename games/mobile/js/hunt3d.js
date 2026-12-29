// ============================================================================
// Werewolf Wilds — hunt3d.js
// First-person hunting simulation: player movement and stalking, wind and
// scent, shot placement, blood-trail tracking, harvesting, trophy scoring,
// a shop / skills / missions / lodge loop, day cycle, saving and full
// keyboard + mouse, touch and controller input.
// ============================================================================
import * as THREE from './three.min.js';
import { createWorld, MAP, WATER } from './hunt/world.js';
import { createAnimals, SPECIES, medalFor } from './hunt/animals.js';
import { createWeapons, WEAPONS, WEAPON_ORDER } from './hunt/weapons.js';
import { createAudio } from './hunt/audio.js';

const $ = id => document.getElementById(id);
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const lerp = (a, b, t) => a + (b - a) * t;
const rnd = (a, b) => a + Math.random() * (b - a);
const SAVE_KEY = 'ww_hunt_v1';
const IS_TOUCH = ('ontouchstart' in window) || navigator.maxTouchPoints > 0;

// ============================================================ profile
function freshSave() {
  return {
    v: 1, xp: 0, cash: 250, points: 0, owned: ['ranger'], skills: {},
    lodge: {}, codex: {}, harvests: 0, shots: 0, hits: 0, walked: 0,
    vitalKills: 0, diamondCount: 0, weaponKills: {},
    goldCount: 0, trophyClassCount: 0, ordersDone: 0, goals: [],
    bestDistance: 0, missions: [], missionPool: [], pos: { x: 0, z: 10 }, yaw: 0,
    time: 0.302, settings: { quality: IS_TOUCH ? 'medium' : 'high', sens: 1, muted: false, pad: true },
    seenHelp: false, lastPlayed: 0
  };
}
function loadSave() {
  try {
    const raw = localStorage.getItem(SAVE_KEY);
    if (!raw) return freshSave();
    const d = JSON.parse(raw);
    const base = freshSave();
    const out = Object.assign(base, d);
    out.settings = Object.assign(base.settings, d.settings || {});
    out.skills = d.skills || {};
    out.owned = Array.isArray(d.owned) && d.owned.length ? d.owned : ['ranger'];
    out.goals = Array.isArray(d.goals) ? d.goals : [];
    return out;
  } catch (e) { console.warn('hunt save read failed', e); return freshSave(); }
}
let P = loadSave();
let saveTimer = 0;
function persist() {
  P.lastPlayed = Date.now();
  try { localStorage.setItem(SAVE_KEY, JSON.stringify(P)); }
  catch (e) { console.warn('hunt save failed', e); }
  // signed in: the same save follows the player to every device (common.js throttles the writes)
  if (window.WW && WW.mode === 'cloud' && WW.user && WW.writeSave) {
    try { WW.writeSave('hunt', JSON.parse(JSON.stringify(P))); } catch (e) {}
  }
}

// ============================================================ site trophies
// The reserve's trophy and collectible list lives in public/games/hunt.json — the same
// file the site's game tracker reads — and game-ledger.js fills it in from this save.
let ledger = null;
function ledgerSnapshot() {
  const wk = P.weaponKills || {};
  const skills = P.skills || {};
  return {
    stats: {
      harvests: P.harvests | 0,
      vitals: P.vitalKills | 0,
      diamonds: P.diamondCount | 0,
      bestDistance: Math.round(P.bestDistance || 0),
      lodge: Object.keys(P.lodge || {}).length,
      weaponsUsed: Object.keys(wk).filter(k => wk[k] > 0).length,
      level: levelInfo(P.xp).level,
      skillsSpent: Object.keys(skills).reduce((n, k) => n + (skills[k] | 0), 0)
    },
    sets: {
      lodge_mounts: Object.keys(P.lodge || {}),
      weapon_mastery: Object.keys(wk).filter(k => wk[k] > 0),
      species_spotted: Object.keys(P.codex || {}).filter(k => P.codex[k] && P.codex[k].seen > 0)
    }
  };
}
function ledgerSync() { if (ledger) try { ledger.sync(); } catch (e) {} }
if (window.GameLedger) {
  ledger = GameLedger.init({
    game: 'hunt',
    file: '../../public/games/hunt.json',
    snapshot: ledgerSnapshot,
    toast: (main, sub) => toast(main, sub)
  });
}

// a newer cloud save (from another device) is adopted once sign-in resolves
if (window.WW && WW.onReady) {
  WW.onReady(() => setTimeout(async () => {
    try {
      const cloud = await WW.loadSave('hunt');
      if (!cloud || (cloud.lastPlayed || 0) <= (P.lastPlayed || 0)) return;
      P = Object.assign(P, cloud);
      P.settings = Object.assign({}, P.settings, cloud.settings || {});
      P.skills = cloud.skills || P.skills;
      P.weaponKills = cloud.weaponKills || P.weaponKills || {};
      if (!Array.isArray(P.owned) || !P.owned.length) P.owned = ['ranger'];
      try { localStorage.setItem(SAVE_KEY, JSON.stringify(P)); } catch (e) {}
      if (!running) player.pos.set(P.pos.x || 0, world.heightAt(P.pos.x || 0, P.pos.z || 10), P.pos.z || 10);
      refreshWallet(); updateAmmoHud(); renderMissionHud(); ledgerSync();
      toast('Cloud save loaded', 'Your progress is up to date on this device.');
    } catch (e) { console.warn('hunt cloud load', e); }
  }, 0));
}

// level curve
function xpReq(l) { return l <= 1 ? 0 : Math.round(420 * Math.pow(l - 1, 1.85)); }
function levelInfo(xp) {
  let l = 1;
  while (l < 99 && xp >= xpReq(l + 1)) l++;
  const cur = xp - xpReq(l), need = xpReq(l + 1) - xpReq(l);
  return { level: l, cur, need, pct: clamp(cur / need, 0, 1) };
}
const SKILLS = [
  { id: 'steady', name: 'Steady Hands', max: 3, cost: 1, desc: 'Less rifle sway while aiming (−24% per level).' },
  { id: 'quiet', name: 'Soft Step', max: 3, cost: 1, desc: 'You make less noise moving (−20% per level).' },
  { id: 'lungs', name: 'Trail Lungs', max: 3, cost: 1, desc: 'More stamina and faster recovery (+30% per level).' },
  { id: 'tracker', name: 'Tracker', max: 3, cost: 1, desc: 'Wounded animals stay marked far longer and blood glows.' },
  { id: 'eye', name: 'Eagle Eye', max: 3, cost: 1, desc: 'See weight and trophy estimates from much farther away.' }
];
const sk = id => P.skills[id] || 0;

const MISSION_POOL = [
  { kind: 'species', sp: 'whitetail', target: 3, text: 'Harvest 3 whitetail deer', cash: 320, xp: 240 },
  { kind: 'species', sp: 'boar', target: 2, text: 'Thin the sounder: harvest 2 wild boar', cash: 300, xp: 220 },
  { kind: 'species', sp: 'elk', target: 1, text: 'Harvest a Roosevelt elk', cash: 420, xp: 320 },
  { kind: 'distance', target: 150, text: 'Make a clean kill at 150 m or more', cash: 380, xp: 300 },
  { kind: 'distance', target: 250, text: 'Make a clean kill at 250 m or more', cash: 520, xp: 420 },
  { kind: 'vital', target: 3, text: 'Take 3 heart or lung shots', cash: 300, xp: 260 },
  { kind: 'medal', target: 1, text: 'Harvest a gold-rated animal', cash: 460, xp: 360 },
  { kind: 'weapon', weapon: 'longbow', target: 2, text: 'Harvest 2 animals with the longbow', cash: 480, xp: 380 },
  { kind: 'weapon', weapon: 'marsh', target: 2, text: 'Harvest 2 animals with the 12-gauge', cash: 400, xp: 300 },
  { kind: 'head', target: 2, text: 'Take 2 clean head or neck shots', cash: 420, xp: 340 },
  { kind: 'bear', target: 1, text: 'Harvest a black bear', cash: 560, xp: 450 },
  { kind: 'hare', target: 4, text: 'Harvest 4 hares — fast, close shooting', cash: 280, xp: 240 }
];

// Career goals: the long ladder behind the field orders. They never reset, each one
// pays cash, XP and a skill point, and they are what keeps you out in the reserve.
const GOALS = [
  { id: 'first', text: 'Harvest your first animal', test: s => s.harvests >= 1, cash: 100, xp: 80 },
  { id: 'h5', text: 'Harvest 5 animals', test: s => s.harvests >= 5, cash: 220, xp: 180 },
  { id: 'h15', text: 'Harvest 15 animals', test: s => s.harvests >= 15, cash: 450, xp: 350 },
  { id: 'h30', text: 'Harvest 30 animals', test: s => s.harvests >= 30, cash: 800, xp: 600 },
  { id: 'h60', text: 'Harvest 60 animals', test: s => s.harvests >= 60, cash: 1400, xp: 950 },
  { id: 'gold', text: 'Harvest a gold-rated animal', test: s => s.gold >= 1, cash: 350, xp: 260 },
  { id: 'diamond', text: 'Harvest a diamond', test: s => s.diamonds >= 1, cash: 900, xp: 700 },
  { id: 'd200', text: 'A clean kill at 200 m', test: s => s.bestDistance >= 200, cash: 400, xp: 320 },
  { id: 'd300', text: 'A clean kill at 300 m', test: s => s.bestDistance >= 300, cash: 800, xp: 620 },
  { id: 'all6', text: 'Harvest all six species', test: s => s.species >= 6, cash: 700, xp: 550 },
  { id: 'vitals10', text: '10 heart or lung shots', test: s => s.vitals >= 10, cash: 500, xp: 400 },
  { id: 'orders5', text: 'Complete 5 field orders', test: s => s.orders >= 5, cash: 600, xp: 450 },
  { id: 'trophyClass', text: 'Take a once-in-a-lifetime trophy', test: s => s.trophyClass >= 1, cash: 1200, xp: 800 }
];
function goalStats() {
  return {
    harvests: P.harvests | 0, vitals: P.vitalKills | 0, diamonds: P.diamondCount | 0,
    gold: P.goldCount | 0, bestDistance: Math.round(P.bestDistance || 0),
    species: Object.keys(P.codex || {}).filter(k => P.codex[k] && P.codex[k].harvested > 0).length,
    orders: P.ordersDone | 0, trophyClass: P.trophyClassCount | 0
  };
}
function checkGoals() {
  P.goals = Array.isArray(P.goals) ? P.goals : [];
  const s = goalStats();
  let earned = false;
  GOALS.forEach(g => {
    if (P.goals.includes(g.id) || !g.test(s)) return;
    P.goals.push(g.id);
    P.cash += g.cash; P.xp += g.xp; P.points += 1;
    toast('Career goal — ' + g.text, '+$' + g.cash + ' · +' + g.xp + ' XP · +1 skill point');
    audio.ui(true);
    earned = true;
  });
  if (earned) { refreshWallet(); persist(); }
}
function renderGoals() {
  if (!el.goalList) return;
  P.goals = Array.isArray(P.goals) ? P.goals : [];
  const s = goalStats();
  el.goalList.innerHTML = '<div class="muted" style="margin:0 0 8px">CAREER GOALS · <b class="gold">' + P.goals.length + '/' + GOALS.length + '</b> complete</div>' +
    GOALS.map(g => {
      const done = P.goals.includes(g.id);
      return '<div class="card" style="margin-bottom:8px;' + (done ? 'opacity:.5' : '') + '"><div class="t">' + (done ? '✓ ' : '') + g.text +
        '<span class="pill ' + (done ? '' : 'gold') + '">+$' + g.cash + '</span></div>' +
        '<div class="d">' + (done ? 'Complete' : '+' + g.xp + ' XP · +1 skill point') + '</div></div>';
    }).join('');
}

function ensureMissions() {
  if (!Array.isArray(P.missions)) P.missions = [];
  if (!Array.isArray(P.missionPool)) P.missionPool = [];
  while (P.missions.length < 3) {
    if (!P.missionPool.length) P.missionPool = MISSION_POOL.map((_, i) => i).sort(() => Math.random() - 0.5);
    const idx = P.missionPool.pop();
    const m = Object.assign({}, MISSION_POOL[idx % MISSION_POOL.length]);
    m.n = 0;
    P.missions.push(m);
  }
}

// ============================================================ DOM refs
const el = {
  gl: $('gl'), compass: $('compass'), clock: $('clock'), reserve: $('reserveName'),
  windArrow: $('windArrow'), windSpeed: $('windSpeed'), noiseWord: $('noiseWord'),
  stam: $('stam').firstElementChild, noise: $('noise'), noiseBar: $('noise').firstElementChild,
  stance: $('stance'), ammo: $('ammo'), wepName: $('wepName'), wepMode: $('wepMode'),
  reloadRing: $('reloadRing'), cross: $('cross'), hitmark: $('hitmark'),
  spotCard: $('spotCard'), spotSex: $('spotSex'), spotName: $('spotName'),
  spotMeta: $('spotMeta'), spotStars: $('spotStars'),
  prompt: $('prompt'), toast: $('toast'), mission: $('missionText'),
  lvl: $('lvl'), cash: $('cash'), xpbar: $('xpbar'), trophyCount: $('trophyCount'),
  scope: $('scope'), scopeInfo: $('scopeInfo'), bino: $('bino'),
  levelUp: $('levelUp'), luLevel: $('luLevel'), luPerk: $('luPerk'),
  flash: $('flash'), hurt: $('hurt'),
  start: $('start'), loadBar: $('loadBar').firstElementChild, loadHint: $('loadHint'),
  loadingTx: $('loadingTx'),
  harvest: $('harvest'), hMedal: $('hMedal'), hMedalSub: $('hMedalSub'), hTitle: $('hTitle'),
  hStats: $('hStats'), hOrgans: $('hOrgans'), hNote: $('hNote'),
  wheel: $('wheel'), wheelList: $('wheelList'),
  menu: $('menu'), shopList: $('shopList'), skillList: $('skillList'), lodgeWall: $('lodgeWall'),
  missionList: $('missionList'), codexList: $('codexList'),
  mapOv: $('mapOv'), mapC: $('mapC'), mapLegend: $('mapLegend'),
  help: $('help'), tHarvest: $('tHarvest'),
  tension: $('tension'), tensionTxt: $('tensionTxt'), tensionAnimal: $('tensionAnimal'),
  tensionBar: $('tensionBar').firstElementChild, goalList: $('goalList')
};

let toastTimer = 0;
function toast(main, sub = '') {
  el.toast.innerHTML = main + (sub ? '<small>' + sub + '</small>' : '');
  el.toast.classList.add('on');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.toast.classList.remove('on'), 2600);
}

// ============================================================ renderer
let renderer;
try {
  renderer = new THREE.WebGLRenderer({ canvas: el.gl, antialias: P.settings.quality !== 'low', powerPreference: 'high-performance' });
} catch (e) {
  el.loadHint.textContent = 'This device could not start WebGL. Try a different browser.';
  throw e;
}
renderer.shadowMap.enabled = P.settings.quality !== 'low';
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.16;
renderer.outputColorSpace = THREE.SRGBColorSpace;
const pixelCap = P.settings.quality === 'low' ? 1.15 : P.settings.quality === 'medium' ? 1.5 : 2;
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, pixelCap));
renderer.setSize((window.wwViewSize ? wwViewSize(renderer.domElement).w : window.innerWidth), (window.wwViewSize ? wwViewSize(renderer.domElement).h : window.innerHeight));

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(62, (window.wwViewSize ? wwViewSize().w : window.innerWidth) / (window.wwViewSize ? wwViewSize().h : window.innerHeight), 0.06, 2600);
camera.position.set(0, 8, 10);

el.loadingTx.textContent = 'Raising the terrain';
el.loadBar.style.width = '18%';

const world = createWorld(scene, renderer, { quality: P.settings.quality });
el.loadBar.style.width = '46%';
el.loadingTx.textContent = 'Planting the forest';

const animals = createAnimals(scene, world);
animals.spawnAll();
el.loadBar.style.width = '74%';
el.loadingTx.textContent = 'Checking the rifles';

const audio = createAudio();
const weapons = createWeapons(scene, camera, audio, P.settings.quality);
el.loadBar.style.width = '92%';

// ============================================================ player
const player = {
  pos: new THREE.Vector3(P.pos.x || 0, 0, P.pos.z || 10),
  yaw: P.yaw || 0, pitch: -0.02,
  vel: new THREE.Vector3(), speed: 0, stamina: 100, maxStamina: 100,
  stance: 'stand', noise: 0.05, health: 100, bob: 0, stepT: 0,
  aiming: false, holding: false, binoc: false, sprinting: false,
  recoilPitch: 0, recoilYaw: 0, hurtT: 0, swayT: 0
};
player.pos.y = world.heightAt(player.pos.x, player.pos.z);
let gameTime = P.time || 0.302;
const gameClock = { minutes: 7 * 60 + 15 };
syncClockFromTime();

function syncClockFromTime() {
  // time 0..1 of a day
  gameClock.minutes = Math.floor(((gameTime + 1) % 1) * 1440);
}

// wind
const wind = { dir: new THREE.Vector3(1, 0, 0), strength: 0.45, t: 0, gust: 0 };
function updateWind(dt) {
  wind.t += dt;
  const a = Math.sin(wind.t * 0.037) * 1.4 + Math.sin(wind.t * 0.011 + 2) * 0.8 + gameTime * 6.28;
  wind.dir.set(Math.sin(a), 0, Math.cos(a)).normalize();
  wind.strength = clamp(0.22 + 0.42 * (0.5 + 0.5 * Math.sin(wind.t * 0.09 + 1.3)) + 0.12 * Math.sin(wind.t * 0.61), 0.06, 1);
}

// ============================================================ collision grid
const colliders = new Map();
const CELL = 10;
function cellKey(x, z) { return ((x / CELL) | 0) + ',' + ((z / CELL) | 0); }
function addCollider(x, z, r) {
  const k = cellKey(x, z);
  if (!colliders.has(k)) colliders.set(k, []);
  colliders.get(k).push({ x, z, r });
}
world.trees.forEach(t => addCollider(t.x, t.z, 0.42 * (t.s || 1) + 0.25));
world.rocks.forEach(r => addCollider(r.x, r.z, r.r));
function blocked(x, z) {
  const cx = (x / CELL) | 0, cz = (z / CELL) | 0;
  for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
    const arr = colliders.get((cx + i) + ',' + (cz + j));
    if (!arr) continue;
    for (const c of arr) {
      const rr = c.r + 0.3;
      if ((x - c.x) * (x - c.x) + (z - c.z) * (z - c.z) < rr * rr) return true;
    }
  }
  return false;
}

// ============================================================ input
const keys = Object.create(null);
let pointerLocked = false;
let lockAt = -1e9; // browsers often report a huge first mouse delta after pointer lock engages
const touch = { move: { x: 0, y: 0 }, lookId: -1, lastX: 0, lastY: 0, sprint: false, aim: false };
const look = { dx: 0, dy: 0 };
let running = false;
let uiOpen = null;

document.addEventListener('keydown', e => {
  const k = e.key.toLowerCase();
  if (['w', 'a', 's', 'd', ' ', 'shift', 'control', 'tab'].includes(k)) e.preventDefault();
  keys[k] = true;
  if (k === 'escape') { if (uiOpen === el.harvest) { closeHarvest(); return; } if (uiOpen) closeOv(); else if (running) openMenu(); return; }
  if (!running || uiOpen) return;
  if (k === 'r') { if (weapons.reload()) toast('Reloading'); }
  if (k === 'b') toggleBino();
  if (k === 'f') callAnimal();
  if (k === 'e') tryHarvest();
  if (k === 'm') openMap();
  if (k === 'tab') openWheel();
  if (k === 'z') setStance(player.stance === 'prone' ? 'stand' : 'prone');
  if (k === 'c') setStance(player.stance === 'crouch' ? 'stand' : 'crouch');
  if (k === 'q') cycleWeapon(-1);
  if (k === '1') selectWeapon(WEAPON_ORDER[0]);
  if (k === '2') selectWeapon(WEAPON_ORDER[1]);
  if (k === '3') selectWeapon(WEAPON_ORDER[2]);
  if (k === '4') selectWeapon(WEAPON_ORDER[3]);
  if (k === '5') selectWeapon(WEAPON_ORDER[4]);
});
document.addEventListener('keyup', e => { keys[e.key.toLowerCase()] = false; });

// mouse look
el.gl.addEventListener('mousedown', e => {
  if (!running || uiOpen) return;
  if (!pointerLocked && e.pointerType !== 'touch') {
    el.gl.requestPointerLock && el.gl.requestPointerLock();
    return;
  }
  if (e.button === 0) shoot();
  if (e.button === 2) player.aiming = true;
});
document.addEventListener('mouseup', e => { if (e.button === 2) player.aiming = false; });
document.addEventListener('contextmenu', e => { if (!uiOpen) e.preventDefault(); });
document.addEventListener('mousemove', e => {
  if (!running || uiOpen || !pointerLocked) return;
  if (performance.now() - lockAt < 200) return; // swallow the spurious jump when the cursor is captured
  const s = 0.0022 * (P.settings.sens || 1);
  look.dx += e.movementX * s;
  look.dy += e.movementY * s;
});
document.addEventListener('pointerlockchange', () => { pointerLocked = document.pointerLockElement === el.gl; if (pointerLocked) lockAt = performance.now(); });

if (IS_TOUCH) {
  document.body.classList.add('touch');
  const zone = $('lookZone');
  zone.addEventListener('pointerdown', e => {
    if (uiOpen) return;
    touch.lookId = e.pointerId; touch.lastX = e.clientX; touch.lastY = e.clientY;
    zone.setPointerCapture(e.pointerId);
  });
  zone.addEventListener('pointermove', e => {
    if (e.pointerId !== touch.lookId || uiOpen) return;
    const s = 0.0048 * (P.settings.sens || 1);
    look.dx += (e.clientX - touch.lastX) * s;
    look.dy += (e.clientY - touch.lastY) * s;
    touch.lastX = e.clientX; touch.lastY = e.clientY;
  });
  const endLook = e => { if (e.pointerId === touch.lookId) touch.lookId = -1; };
  zone.addEventListener('pointerup', endLook);
  zone.addEventListener('pointercancel', endLook);

  // joystick
  const stick = $('stick'), knob = stick.querySelector('i');
  let stickId = -1;
  const stickMove = (e) => {
    const r = stick.getBoundingClientRect();
    let dx = (e.clientX - (r.left + r.width / 2)) / (r.width / 2);
    let dy = (e.clientY - (r.top + r.height / 2)) / (r.height / 2);
    const m = Math.hypot(dx, dy);
    if (m > 1) { dx /= m; dy /= m; }
    touch.move.x = dx; touch.move.y = -dy;
    knob.style.transform = 'translate(' + (dx * 34) + 'px,' + (dy * 34) + 'px)';
  };
  stick.addEventListener('pointerdown', e => {
    stickId = e.pointerId; stick.classList.add('on'); stickMove(e); stick.setPointerCapture(e.pointerId);
  });
  stick.addEventListener('pointermove', e => { if (e.pointerId === stickId) stickMove(e); });
  const stickEnd = e => {
    if (e.pointerId !== stickId) return;
    stickId = -1; stick.classList.remove('on');
    touch.move.x = 0; touch.move.y = 0; knob.style.transform = '';
  };
  stick.addEventListener('pointerup', stickEnd);
  stick.addEventListener('pointercancel', stickEnd);

  // buttons
  const buttons = document.querySelectorAll('#tbtns button, #ttop button');
  buttons.forEach(b => {
    const act = b.dataset.b;
    const down = (e) => {
      e.preventDefault(); if (uiOpen) return;
      b.classList.add('on');
      if (act === 'fire') shoot();
      else if (act === 'aim') { player.aiming = !player.aiming; touch.aim = player.aiming; }
      else if (act === 'sprint') { touch.sprint = !touch.sprint; b.classList.toggle('on', touch.sprint); }
      else if (act === 'crouch') setStance(player.stance === 'stand' ? 'crouch' : player.stance === 'crouch' ? 'prone' : 'stand');
      else if (act === 'reload') { if (weapons.reload()) toast('Reloading'); }
      else if (act === 'bino') toggleBino();
      else if (act === 'call') callAnimal();
      else if (act === 'harvest') tryHarvest();
      else if (act === 'map') openMap();
      else if (act === 'wheel') openWheel();
    };
    b.addEventListener('pointerdown', down);
    b.addEventListener('pointerup', () => b.classList.remove('on'));
    b.addEventListener('pointercancel', () => b.classList.remove('on'));
  });
  // aim button should stay lit while aiming
  setInterval(() => {
    const aimB = document.querySelector('#tbtns button[data-b="aim"]');
    if (aimB) aimB.classList.toggle('on', player.aiming);
  }, 200);
}

// controller
let padPrev = {};
function pollPad() {
  if (!P.settings.pad || !navigator.getGamepads) return;
  const pads = navigator.getGamepads();
  const pad = pads && Array.from(pads).find(p => p && p.connected);
  if (!pad) return;
  const ax = pad.axes[0] || 0, ay = pad.axes[1] || 0;
  if (Math.abs(ax) > 0.14) touch.move.x = ax;
  if (Math.abs(ay) > 0.14) touch.move.y = -ay;
  const rx = pad.axes[2] || 0, ry = pad.axes[3] || 0;
  if (Math.abs(rx) > 0.14 || Math.abs(ry) > 0.14) {
    look.dx += rx * 0.045; look.dy += ry * 0.035;
  }
  const gp = pad.buttons;
  const pressed = i => gp[i] && gp[i].pressed;
  const edge = (i, fn) => { if (pressed(i) && !padPrev[i]) fn(); padPrev[i] = pressed(i); };
  if (uiOpen || !running) return;
  if (pressed(7)) player.aiming = true; else if (pressed(6)) player.aiming = true;
  edge(5, shoot); edge(2, () => weapons.reload()); edge(3, toggleBino);
  edge(1, callAnimal); edge(0, () => setStance(player.stance === 'stand' ? 'crouch' : 'stand'));
  edge(4, tryHarvest); edge(9, openMenu);
}

// ============================================================ stance / movement
function setStance(s) {
  player.stance = s;
  audio.ui(false);
  el.stance.textContent = s === 'stand' ? 'Standing' : s === 'crouch' ? 'Crouching' : 'Prone';
  const t = $('tbtns') && document.querySelector('#tbtns button[data-b="crouch"]');
  if (t) t.textContent = s === 'stand' ? 'CROUCH' : s === 'crouch' ? 'PRONE' : 'STAND';
}
function eyeHeight() { return player.stance === 'prone' ? 0.62 : player.stance === 'crouch' ? 1.18 : 1.68; }

function movePlayer(dt) {
  let mx = touch.move.x, mz = touch.move.y;
  if (keys['w']) mz += 1; if (keys['s']) mz -= 1;
  if (keys['d']) mx += 1; if (keys['a']) mx -= 1;
  const mag = Math.hypot(mx, mz);
  if (mag > 1) { mx /= mag; mz /= mag; }
  const moving = Math.hypot(mx, mz) > 0.08;

  const wantSprint = (keys['shift'] || touch.sprint) && player.stance === 'stand' && !player.aiming && player.stamina > 2;
  player.sprinting = wantSprint && moving;
  let base = player.stance === 'prone' ? 0.95 : player.stance === 'crouch' ? 1.85 : 3.65;
  if (player.sprinting) base = 7.1;
  if (player.aiming) base *= 0.55;
  if (player.binoc) base *= 0.8;
  const target = moving ? base : 0;
  player.speed = lerp(player.speed, target, clamp(dt * 9, 0, 1));

  if (moving) {
    const fx = -Math.sin(player.yaw), fz = -Math.cos(player.yaw);
    const rx = Math.cos(player.yaw), rz = -Math.sin(player.yaw);
    const vx = (fx * mz + rx * mx), vz = (fz * mz + rz * mx);
    const len = Math.hypot(vx, vz) || 1;
    const nx = player.pos.x + (vx / len) * player.speed * dt;
    const nz = player.pos.z + (vz / len) * player.speed * dt;
    const lim = 436;
    if (Math.abs(nx) < lim && Math.abs(nz) < lim && world.heightAt(nx, nz) > WATER - 0.25 && !blocked(nx, nz)) {
      P.walked += Math.hypot(nx - player.pos.x, nz - player.pos.z);
      player.pos.x = nx; player.pos.z = nz;
    } else {
      // slide along the obstacle
      if (!blocked(nx, player.pos.z) && world.heightAt(nx, player.pos.z) > WATER - 0.25) player.pos.x = nx;
      else if (!blocked(player.pos.x, nz) && world.heightAt(player.pos.x, nz) > WATER - 0.25) player.pos.z = nz;
    }
    player.bob += dt * (player.sprinting ? 10 : player.stance === 'prone' ? 3 : 6);
    // footsteps
    player.stepT -= dt * player.speed;
    if (player.stepT <= 0) {
      player.stepT = 2.2;
      const wet = world.heightAt(player.pos.x, player.pos.z) < WATER + 0.35;
      audio.step(player.stance === 'stand', wet);
      if (player.sprinting && (P.settings.quality === 'high')) haptic(8);
    }
  }
  player.pos.y = world.heightAt(player.pos.x, player.pos.z);

  // stamina
  const maxSt = 100 * (1 + sk('lungs') * 0.3);
  player.maxStamina = maxSt;
  if (player.sprinting) player.stamina = Math.max(0, player.stamina - dt * 17);
  else if (player.holding) player.stamina = Math.max(0, player.stamina - dt * 13);
  else player.stamina = Math.min(maxSt, player.stamina + dt * (11 + sk('lungs') * 3));
  if (player.stamina <= 0) { player.holding = false; }

  // noise the animals can hear
  let baseNoise = player.stance === 'prone' ? 0.05 : player.stance === 'crouch' ? 0.15 : 0.3;
  baseNoise *= 0.55 + (player.speed / 7.1) * 1.9;
  if (!moving) baseNoise = player.stance === 'stand' ? 0.04 : 0.02;
  player.noise = clamp(baseNoise * (1 - sk('quiet') * 0.2), 0, 1.3);

  // health regen
  if (player.health < 100) player.health = Math.min(100, player.health + dt * 4);
  if (player.hurtT > 0) {
    player.hurtT -= dt;
    el.hurt.style.opacity = clamp(player.hurtT * 1.6, 0, 1);
  }
}

function applyLook(dt) {
  const s = 0.0022 * (P.settings.sens || 1);
  player.yaw -= look.dx;
  player.pitch = clamp(player.pitch - look.dy, -1.35, 1.2);
  look.dx = 0; look.dy = 0;
  // camera recoil decay
  player.recoilPitch *= Math.exp(-dt * 8);
  player.recoilYaw *= Math.exp(-dt * 8);
  const swayScale = 1 - (player.holding ? 0.85 : 0) - sk('steady') * 0.16;
  player.swayT += dt * (0.9 + (player.aiming ? 0.25 : 0));
  const sway = player.aiming ? (0.0016 * swayScale) : 0.0005;
  const sx = Math.sin(player.swayT * 1.9) * sway + Math.sin(player.swayT * 4.7) * sway * 0.4;
  const sy = Math.cos(player.swayT * 2.4) * sway * 0.85;
  const bobX = Math.sin(player.bob) * (player.sprinting ? 0.012 : 0.005) * (player.aiming ? 0.22 : 1);
  const bobY = Math.abs(Math.cos(player.bob)) * (player.sprinting ? 0.011 : 0.0045) * (player.aiming ? 0.22 : 1);
  camera.rotation.order = 'YXZ';
  camera.rotation.y = player.yaw + player.recoilYaw;
  camera.rotation.x = player.pitch + player.recoilPitch + sy;
  camera.rotation.z = bobX * 0.5 + sx * 0.4;
  camera.position.set(player.pos.x + bobX * 0.2, player.pos.y + eyeHeight() + bobY, player.pos.z);
}

function haptic(ms) { if (navigator.vibrate) { try { navigator.vibrate(ms); } catch (e) { } } }

// ============================================================ shooting
let gunshotNoise = 0;
let lastShotT = 0;
function shoot() {
  if (!running || uiOpen) return;
  if (player.binoc) return;
  const w = weapons.weapon;
  const now = performance.now();
  if (now - lastShotT < 90) return;
  const res = weapons.fire({
    animals,
    onHit(hitRes, hit, zone) {
      P.hits++;
      audio.swoosh(clamp(1 - hit.distance / 200, 0, 1));
      hitmarker(hitRes.dead ? 'kill' : 'hit');
      haptic(hitRes.dead ? 26 : 12);
      if (hitRes.dead) {
        onKill(hit.animal, zone);
      } else {
        const label = zoneLabel(zone);
        toast('Hit — ' + label, 'It is running. Follow the blood trail.');
        trackAnimal(hit.animal);
        missionEvent({ zone, animal: hit.animal, distance: hit.distance, weapon: weapons.state.id, wounded: true });
      }
    },
    onTerrain(p) { },
    onEmpty() { audio.empty(); toast('Empty — press R to reload'); }
  });
  if (res && res.ok) {
    P.shots++;
    gunshotNoise = 1.6;
    player.recoilPitch += (w.kind === 'bow' ? 0.004 : w.kind === 'shotgun' || w.kind === 'muzzle' ? 0.028 : 0.02);
    player.recoilYaw += rnd(-0.004, 0.004);
    lastShotT = now;
    audio.setWind(wind.strength, false);
    if (w.kind === 'bolt' || w.kind === 'semi') audio.bolt();
  } else if (res && res.reason === 'empty') {
    toast('Empty — press R to reload');
  }
  updateAmmoHud();
}

weapons.setArrowCallbacks((res, hit, zone) => {
  P.hits++;
  hitmarker(res.dead ? 'kill' : 'hit');
  if (res.dead) onKill(hit.animal, zone);
  else { trackAnimal(hit.animal); toast('Arrow hit — ' + zoneLabel(zone), 'It is running. Follow the blood trail.'); }
}, () => { });

function zoneLabel(z) {
  return { head: 'head shot', neck: 'neck shot', vitals: 'heart–lung shot', shoulder: 'shoulder', body: 'body shot', gut: 'gut shot', leg: 'leg shot' }[z] || z;
}
function hitmarker(kind) {
  el.hitmark.classList.add('on');
  el.cross.classList.toggle('hit', kind === 'hit');
  el.cross.classList.toggle('kill', kind === 'kill');
  setTimeout(() => {
    el.hitmark.classList.remove('on');
    el.cross.classList.remove('hit', 'kill');
  }, 260);
}

const tracked = { animal: null, t: 0 };
function trackAnimal(a) {
  tracked.animal = a; tracked.t = 75 + sk('tracker') * 45;
  const d = Math.hypot(a.pos.x - player.pos.x, a.pos.z - player.pos.z);
  toast('Blood trail marked', Math.round(d) + ' m ' + compassWord(bearingTo(a.pos)));
}
function bearingTo(p) {
  const dx = p.x - player.pos.x, dz = p.z - player.pos.z;
  return Math.atan2(dx, -dz);
}
function compassWord(b) {
  let d = (b * 180 / Math.PI + 360) % 360;
  return ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'][Math.round(d / 45) % 8];
}

// ============================================================ harvesting
let harvestAnimal = null;
let promptAnimal = null;
function nearestHarvestable() {
  let best = null, bd = 5.2;
  const fx = -Math.sin(player.yaw), fz = -Math.cos(player.yaw);
  for (const a of animals.list) {
    if (!a.harvestable) continue;
    const dx = a.pos.x - player.pos.x, dz = a.pos.z - player.pos.z;
    const d = Math.hypot(dx, dz);
    if (d > bd) continue;
    const dot = (dx * fx + dz * fz) / (d || 1);
    if (dot < 0.25 && d > 2.4) continue;
    best = a; bd = d;
  }
  return best;
}
function updateHarvestPrompt() {
  const a = nearestHarvestable();
  if (a !== promptAnimal) {
    promptAnimal = a;
    if (a) {
      el.prompt.innerHTML = 'Press <b>E</b> to harvest the ' + SPECIES[a.spId].name.toLowerCase();
      el.prompt.classList.add('on');
      if (IS_TOUCH) { el.tHarvest.style.display = 'block'; }
    } else {
      el.prompt.classList.remove('on');
      el.tHarvest.style.display = 'none';
    }
  }
}
function tryHarvest() {
  const a = promptAnimal || nearestHarvestable();
  if (!a) { toast('Nothing to harvest here', 'Stand beside a downed animal.'); return; }
  openHarvest(a);
}

function openHarvest(a) {
  harvestAnimal = a;
  player.aiming = false; player.binoc = false;
  const sp = SPECIES[a.spId];
  const score = a.score();
  const medal = medalFor(a.spId, score);
  const vital = a.killZone === 'vitals';
  const head = a.killZone === 'head' || a.killZone === 'neck';
  // it never knew you were there: a reward for the stalk, not just the shot
  const unseen = !a.alerted && (a.killDistance || 0) >= 30;
  const rare = !!a.trophyClass;
  let cash = Math.round((38 + score * 0.55) * medal.cash * (vital ? 1.2 : head ? 1.05 : 1));
  let xp = Math.round((28 + score * 0.48) * medal.xp * (vital ? 1.15 : 1));
  if (unseen) { cash = Math.round(cash * 1.3); xp = Math.round(xp * 1.2); }
  if (rare) { cash = Math.round(cash * 1.5); xp = Math.round(xp * 1.4); }
  a.reward = { cash, xp };

  el.hMedal.textContent = medal.name;
  el.hMedal.style.color = medal.color;
  el.hMedalSub.textContent = (rare ? 'Trophy class · ' : '') + (unseen ? 'unseen approach' : vital ? 'vital harvest' : head ? 'quick kill' : 'trophy rating');
  el.hTitle.textContent = (a.sex === 'male' ? '♂ ' : '♀ ') + sp.name;

  el.hStats.innerHTML = [
    ['Weight', a.weight.toFixed(1) + ' kg'],
    ['Trophy score', score.toFixed(1)],
    ['Shot', a.killZone ? zoneLabel(a.killZone) : '—'],
    ['Distance', Math.round(a.killDistance) + ' m'],
    ['Weapon', a.killedBy ? WEAPONS[a.killedBy].name : '—'],
    ['Shots on target', a.shots]
  ].map(([k, v]) => '<div class="box"><small>' + k + '</small><b>' + v + '</b></div>').join('');
  el.hOrgans.innerHTML = [
    vital ? '<span class="pill gold">✓ Heart / lungs</span>' : '',
    head ? '<span class="pill gold">✓ Brain or spine</span>' : '',
    !vital && !head ? '<span class="pill red">✕ Not a vital shot</span>' : '',
    unseen ? '<span class="pill gold">✓ Unseen approach ×1.3</span>' : '',
    rare ? '<span class="pill gold">★ Once-in-a-lifetime ×1.5</span>' : '',
    a.shots > 1 ? '<span class="pill red">' + a.shots + ' shots</span>' : '<span class="pill">One shot</span>'
  ].join('');
  el.hNote.textContent = vital && a.shots < 2
    ? 'Textbook placement. The meat is clean and the trophy keeps its full value — this is how the big ones should fall.'
    : vital
      ? 'The vitals were hit, but it took ' + a.shots + ' rounds. A cleaner first shot would have protected the trophy value.'
      : head
      ? 'Instant and humane, though a head mount loses a little value compared with a heart shot.'
      : a.killZone === 'gut' || a.killZone === 'leg'
        ? 'A messy shot. The animal suffered and the meat is spoiled; the score and payout show it. Aim behind the shoulder next time.'
        : 'A solid body shot. The vitals sit further forward — behind the front leg, a hand’s width up.';

  applyHarvestRewards(a, score, medal, cash, xp);
  showOv(el.harvest);
  audio.ui(true);
  setTimeout(() => { if (IS_TOUCH) el.tHarvest.style.display = 'none'; }, 50);
}

function applyHarvestRewards(a, score, medal, cash, xp) {
  P.cash += cash;
  const before = levelInfo(P.xp).level;
  P.xp += xp;
  const after = levelInfo(P.xp);
  if (after.level > before) {
    P.points += (after.level - before);
    showLevelUp(after.level);
  }
  P.harvests++;
  if (medal.id === 'diamond') P.diamondCount = (P.diamondCount || 0) + 1;
  if (medal.id === 'gold') P.goldCount = (P.goldCount || 0) + 1;
  if (a.trophyClass) P.trophyClassCount = (P.trophyClassCount || 0) + 1;
  const usedWeapon = a.killedBy || 'ranger';
  P.weaponKills = P.weaponKills || {};
  P.weaponKills[usedWeapon] = (P.weaponKills[usedWeapon] || 0) + 1;
  // codex
  const cx = P.codex[a.spId] || (P.codex[a.spId] = { seen: 0, harvested: 0, best: 0, bestWeight: 0 });
  cx.harvested++;
  cx.best = Math.max(cx.best, score);
  cx.bestWeight = Math.max(cx.bestWeight, a.weight);
  // lodge
  const old = P.lodge[a.spId];
  if (!old || score > old.score) {
    P.lodge[a.spId] = {
      score: Math.round(score * 10) / 10, medal: medal.id, medalName: medal.name,
      weight: Math.round(a.weight), distance: Math.round(a.killDistance),
      weapon: a.killedBy || 'ranger', sex: a.sex, date: Date.now()
    };
    toast('New lodge record', SPECIES[a.spId].name + ' · ' + score.toFixed(1));
  }
  P.bestDistance = Math.max(P.bestDistance, a.killDistance || 0);
  missionEvent({ animal: a, distance: a.killDistance || 0, medal: medal.id, zone: a.killZone, weapon: usedWeapon, harvested: true });
  persist();
  refreshWallet();
  ledgerSync();
  checkGoals();
}

function closeHarvest() {
  if (harvestAnimal) {
    const a = harvestAnimal;
    a.harvestable = false;
    animals.group.remove(a.root);
    setTimeout(() => {
      const i = animals.list.indexOf(a);
      if (i >= 0) animals.list.splice(i, 1);
    }, 50);
    if (tracked.animal === a) { tracked.animal = null; tracked.t = 0; }
  }
  harvestAnimal = null;
  closeOv();
}

function onKill(a, zone) {
  const sp = SPECIES[a.spId];
  const score = a.score();
  const medal = medalFor(a.spId, score);
  a.spotDead = true;
  toast('Down: ' + sp.name, (medal.name !== 'No medal' ? medal.name + ' · ' : '') + 'score ' + score.toFixed(1) + ' · ' + Math.round(a.killDistance) + ' m');
  P.codex[a.spId] = P.codex[a.spId] || { seen: 0, harvested: 0, best: 0, bestWeight: 0 };
  P.codex[a.spId].seen = Math.max(P.codex[a.spId].seen, 1);
  if (zone === 'vitals') P.vitalKills = (P.vitalKills || 0) + 1;
  ledgerSync();
  trackAnimal(a);
  audio.heartbeat();
  haptic([12, 40, 20]);
  if (zone === 'vitals') setTimeout(() => toast('Textbook shot', 'Straight through the heart and lungs.'), 1200);
}

function showLevelUp(level) {
  el.luLevel.textContent = level;
  const nextPerk = SKILLS.find(s => sk(s.id) < s.max);
  el.luPerk.textContent = '+1 skill point' + (nextPerk ? ' · ' + nextPerk.name + ' available' : '');
  el.levelUp.classList.add('on');
  audio.ui(true);
  setTimeout(() => el.levelUp.classList.remove('on'), 2600);
  persist();
}

// ============================================================ missions
function missionEvent(ev) {
  let changed = false;
  P.missions.forEach((m, i) => {
    if (m.done) return;
    let inc = 0;
    if (m.kind === 'species' && ev.harvested && ev.animal && ev.animal.spId === m.sp) inc = 1;
    if (m.kind === 'bear' && ev.harvested && ev.animal && ev.animal.spId === 'bear') inc = 1;
    if (m.kind === 'hare' && ev.harvested && ev.animal && ev.animal.spId === 'hare') inc = 1;
    if (m.kind === 'distance' && ev.harvested && ev.distance >= m.target) inc = 1;
    if (m.kind === 'medal' && ev.harvested && medalRank(ev.medal) >= medalRank(m.text.includes('diamond') ? 'diamond' : 'gold')) inc = 1;
    if (m.kind === 'vital' && ev.zone === 'vitals' && ev.harvested) inc = 1;
    if (m.kind === 'head' && (ev.zone === 'head' || ev.zone === 'neck') && ev.harvested) inc = 1;
    if (m.kind === 'weapon' && ev.harvested && ev.weapon === m.weapon) inc = 1;
    if (inc) {
      m.n = Math.min(m.target, (m.n || 0) + inc);
      changed = true;
      if (m.n >= m.target) {
        m.done = true;
        P.cash += m.cash; P.xp += m.xp; P.points += 1;
        P.ordersDone = (P.ordersDone || 0) + 1;
        toast('Field order complete', m.text + ' · +$' + m.cash + ' · +' + m.xp + ' XP');
        audio.ui(true);
        setTimeout(() => { replaceMission(i); }, 400);
      }
      renderMissionHud();
    }
  });
  if (changed) { persist(); checkGoals(); }
}
function medalRank(m) { return { none: 0, bronze: 1, silver: 2, gold: 3, diamond: 4 }[m] || 0; }
function replaceMission(i) {
  P.missions[i] = null;
  P.missions = P.missions.filter(Boolean);
  ensureMissions();
  renderMissionHud(); persist();
}
function renderMissionHud() {
  const m = P.missions.find(x => x && !x.done) || P.missions[0];
  if (!m) { el.mission.textContent = '—'; return; }
  el.mission.innerHTML = m.text + ' <b>' + (m.n || 0) + '/' + m.target + '</b>';
}

// ============================================================ spotting
let spotT = 0, spotAnimal = null, spotHideT = 0;
function updateSpotting(dt) {
  spotT -= dt; spotHideT -= dt;
  if (spotT > 0) return;
  spotT = 0.16;
  const ray = new THREE.Raycaster();
  const dir = new THREE.Vector3(); camera.getWorldDirection(dir);
  ray.set(camera.position, dir);
  ray.far = player.binoc ? 420 : 260;
  const hit = animals.raycast(ray, ray.far);
  if (hit) {
    const a = hit.animal;
    const d = hit.distance;
    const eyeBoost = sk('eye') * 45;
    const canId = player.binoc || d < 110 + eyeBoost || a.spotted;
    if (canId) {
      a.spotted = true;
      const sp = SPECIES[a.spId];
      const stars = clamp(Math.round((a.score() / (sp.baseScore * 1.55)) * 5), 1, 5);
      el.spotSex.textContent = (a.sex === 'male' ? 'Male' : 'Female') + ' · ' + sp.tag;
      el.spotName.textContent = sp.name;
      const wErr = sk('eye') ? 0.05 : 0.14;
      const wEst = a.weight * (1 - wErr + Math.random() * wErr * 2);
      el.spotMeta.textContent = Math.round(d) + ' m · ~' + wEst.toFixed(1) + ' kg' + (a.trophyClass ? ' · ★ TROPHY CLASS' : '') + (player.binoc ? ' · ' + a.state : '');
      el.spotStars.textContent = '★★★★★'.slice(0, stars) + '☆☆☆☆☆'.slice(0, 5 - stars);
      el.spotCard.classList.add('on');
      spotHideT = 3.4;
      if (spotAnimal !== a) {
        spotAnimal = a;
        const cx = P.codex[a.spId] || (P.codex[a.spId] = { seen: 0, harvested: 0, best: 0, bestWeight: 0 });
        if (!a.seenCounted) { a.seenCounted = true; cx.seen++; }
      }
    }
  }
  if (spotHideT <= 0) el.spotCard.classList.remove('on');
}

// ============================================================ calls, binocs
function callAnimal() {
  if (!running || uiOpen) return;
  const idx = Math.floor(Math.random() * animals.list.length);
  const near = animals.list
    .filter(a => !a.dead && Math.hypot(a.pos.x - player.pos.x, a.pos.z - player.pos.z) < 170)
    .sort((a, b) => Math.hypot(a.pos.x - player.pos.x, a.pos.z - player.pos.z) - Math.hypot(b.pos.x - player.pos.x, b.pos.z - player.pos.z));
  const target = near[0];
  const kind = target ? target.sp.tag.toLowerCase() : 'deer';
  audio.call(target && target.spId === 'elk' ? 'elk' : target && target.spId === 'boar' ? 'boar' : target && target.spId === 'bear' ? 'bear' : target && target.spId === 'fox' ? 'fox' : target && target.spId === 'hare' ? 'hare' : 'deer');
  toast('You call into the trees', target ? 'Something answers to the ' + compassWord(bearingTo(target.pos)) : 'Only the wind answers.');
  // curious animals turn and come closer
  animals.list.forEach(a => {
    if (a.dead) return;
    const d = Math.hypot(a.pos.x - player.pos.x, a.pos.z - player.pos.z);
    if (d < 150) {
      a.alert = Math.max(0, a.alert - 0.25);
      if (a.state === 'wander' || a.state === 'graze') {
        a.heading = bearingTo(a.pos) + Math.PI + rnd(-0.5, 0.5);
        a.state = 'wander'; a.stateT = rnd(3, 6);
        a.curious = 6;
      }
    }
  });
}
function toggleBino() {
  if (!running || uiOpen) return;
  player.binoc = !player.binoc;
  player.aiming = false;
  el.bino.classList.toggle('on', player.binoc);
  audio.ui(player.binoc);
  if (player.binoc) toast('Binoculars', 'Identify animals without spooking them.');
}

// ============================================================ menus
function showOv(node) {
  uiOpen = node;
  node.classList.add('show');
  if (document.pointerLockElement) document.exitPointerLock();
  player.aiming = false;
  touch.move.x = touch.move.y = 0;
}
function closeOv() {
  document.querySelectorAll('.ov.show').forEach(n => n.classList.remove('show'));
  uiOpen = null;
  if (running && !IS_TOUCH && el.gl.requestPointerLock) el.gl.requestPointerLock();
}
function openMenu() { renderMenu(); renderAwards(); showOv(el.menu); }
function renderAwards() {
  if (!ledger) return;
  ledger.render($('awardsList'));
  if (ledger.ready) ledger.sync();
}
function openWheel() { renderWheel(); showOv(el.wheel); }
function openHelp() { showOv(el.help); }
function openMap() { drawMap(); showOv(el.mapOv); }

function closeButtons() {
  document.querySelectorAll('.ov [data-close]').forEach(b => b.onclick = () => closeOv());
}
closeButtons();

function selectWeapon(id) {
  if (!WEAPONS[id]) return;
  if (!P.owned.includes(id)) { toast('Not in your locker', 'Buy it at the outfitter.'); return; }
  weapons.select(id);
  updateAmmoHud();
  persist();
}
function cycleWeapon(dir) {
  const owned = WEAPON_ORDER.filter(id => P.owned.includes(id));
  const i = owned.indexOf(weapons.state.id);
  selectWeapon(owned[(i + dir + owned.length) % owned.length]);
}

function refreshWallet() {
  const li = levelInfo(P.xp);
  el.lvl.textContent = li.level;
  el.xpbar.style.width = (li.pct * 100).toFixed(1) + '%';
  el.cash.textContent = P.cash.toLocaleString();
  el.trophyCount.textContent = Object.keys(P.lodge).length;
}
function updateAmmoHud() {
  const w = weapons.weapon;
  el.wepName.textContent = w.name;
  el.ammo.innerHTML = weapons.ammo + '<small>/' + w.capacity + '</small>';
  el.wepMode.textContent = (w.kind === 'bolt' ? 'Bolt action' : w.kind === 'semi' ? 'Semi-auto' : w.kind === 'pump' ? 'Pump' : w.kind === 'bow' ? 'Bow' : 'Muzzleloader') + (w.scope ? ' · ' + w.scope + '×' : ' · iron sights');
  el.scopeInfo.textContent = w.scope + '× · HOLD SPACE TO STEADY';
}

function renderWheel() {
  el.wheelList.innerHTML = WEAPON_ORDER.map(id => {
    const w = WEAPONS[id]; const owned = P.owned.includes(id); const sel = weapons.state.id === id;
    return '<div class="card ' + (sel ? 'sel' : '') + '">' +
      '<div class="t">' + w.name + (sel ? '<span class="pill gold">Equipped</span>' : owned ? '<span class="pill">Owned</span>' : '<span class="pill">$' + w.price.toLocaleString() + '</span>') + '</div>' +
      '<div class="d">' + w.desc + '</div>' +
      '<div class="stat"><span>Power</span><i>' + '▮'.repeat(w.stats.power) + '▯'.repeat(5 - w.stats.power) + '</i></div>' +
      '<div class="stat"><span>Range</span><i>' + '▮'.repeat(w.stats.range) + '▯'.repeat(5 - w.stats.range) + '</i></div>' +
      '<div class="stat"><span>Quiet</span><i>' + '▮'.repeat(w.stats.quiet) + '▯'.repeat(5 - w.stats.quiet) + '</i></div>' +
      '<div class="stat"><span>Ammo</span><i>' + w.capacity + ' × ' + w.ammoName + '</i></div>' +
      '<div class="row" style="margin-top:8px"><button class="b ' + (owned ? '' : 'alt') + '" data-wep="' + id + '" ' + (!owned ? 'disabled' : '') + '>' + (owned ? 'Equip' : 'Locked') + '</button></div>' +
      '</div>';
  }).join('');
  el.wheelList.querySelectorAll('[data-wep]').forEach(b => b.onclick = () => { selectWeapon(b.dataset.wep); renderWheel(); });
}

function renderMenu() {
  const li = levelInfo(P.xp);
  $('mLvl').textContent = 'Level ' + li.level + ' · ' + li.cur + '/' + li.need + ' XP';
  $('mCash').textContent = '$' + P.cash.toLocaleString();
  $('mHarvests').textContent = P.harvests + ' harvested · ' + (P.shots ? Math.round(P.hits / P.shots * 100) : 0) + '% accuracy';
  renderShop(); renderSkills(); renderLodge(); renderGoals(); renderMissions(); renderCodex(); renderSettings();
}
function renderShop() {
  el.shopList.innerHTML = WEAPON_ORDER.map(id => {
    const w = WEAPONS[id]; const owned = P.owned.includes(id); const lvl = levelInfo(P.xp).level;
    const can = !owned && P.cash >= w.price && lvl >= w.level;
    return '<div class="card">' +
      '<div class="t">' + w.name + (owned ? '<span class="pill gold">In locker</span>' : '<span class="pill">$' + w.price.toLocaleString() + '</span>') + '</div>' +
      '<div class="d">' + w.desc + '</div>' +
      '<div class="stat"><span>Required level</span><i>' + w.level + '</i></div>' +
      '<div class="stat"><span>Power / range</span><i>' + w.stats.power + ' / ' + w.stats.range + '</i></div>' +
      '<div class="row" style="margin-top:8px">' +
      (owned ? '<button class="b alt" data-buy="' + id + '" disabled>Owned</button>'
        : '<button class="b" data-buy="' + id + '" ' + (can ? '' : 'disabled') + '>' + (lvl < w.level ? 'Level ' + w.level + ' needed' : P.cash < w.price ? 'Need $' + (w.price - P.cash).toLocaleString() : 'Buy') + '</button>') +
      '</div></div>';
  }).join('');
  el.shopList.querySelectorAll('[data-buy]').forEach(b => b.onclick = () => {
    const id = b.dataset.buy, w = WEAPONS[id];
    if (P.owned.includes(id) || P.cash < w.price || levelInfo(P.xp).level < w.level) return;
    P.cash -= w.price; P.owned.push(id); weapons.state.ammo[id] = w.capacity;
    toast('Added to your locker', w.name + ' — equip it from the loadout.'); audio.ui(true);
    persist(); refreshWallet(); renderMenu();
  });
}
function renderSkills() {
  el.skillList.innerHTML = '<div class="muted" style="margin-bottom:6px">Skill points: <b class="gold">' + P.points + '</b> · earned one per level</div>' +
    SKILLS.map(s => {
      const lv = sk(s.id);
      return '<div class="skill"><div class="n"><b>' + s.name + '</b><small>' + s.desc + '</small>' +
        '<span class="pips">' + Array.from({ length: s.max }).map((_, i) => '<i class="' + (i < lv ? 'on' : '') + '"></i>').join('') + '</span></div>' +
        '<button class="b alt" data-skill="' + s.id + '" ' + (P.points > 0 && lv < s.max ? '' : 'disabled') + '>' + (lv >= s.max ? 'Maxed' : 'Upgrade') + '</button></div>';
    }).join('');
  el.skillList.querySelectorAll('[data-skill]').forEach(b => b.onclick = () => {
    const s = SKILLS.find(x => x.id === b.dataset.skill);
    if (!s || P.points <= 0 || sk(s.id) >= s.max) return;
    P.points--; P.skills[s.id] = sk(s.id) + 1;
    audio.ui(true); persist(); renderSkills(); ledgerSync();
  });
}
function renderLodge() {
  const entries = Object.entries(P.lodge);
  const all = Object.keys(SPECIES);
  el.lodgeWall.innerHTML = all.map(sp => {
    const l = P.lodge[sp]; const s = SPECIES[sp];
    if (!l) return '<div class="mount empty"><div class="em">🕸️</div><div class="nm">' + s.name + '</div><div class="dt">not yet mounted</div></div>';
    return '<div class="mount"><div class="em">' + (sp === 'whitetail' ? '🦌' : sp === 'elk' ? '🫎' : sp === 'bear' ? '🐻' : sp === 'boar' ? '🐗' : sp === 'fox' ? '🦊' : '🐇') + '</div>' +
      '<div class="nm">' + s.name + '</div><div class="sc">' + l.score.toFixed(1) + '</div>' +
      '<div class="dt">' + l.medalName + ' · ' + l.weight + ' kg</div>' +
      '<div class="dt">' + l.distance + ' m · ' + (WEAPONS[l.weapon] ? WEAPONS[l.weapon].short : l.weapon) + '</div></div>';
  }).join('');
}
function renderMissions() {
  el.missionList.innerHTML = P.missions.filter(Boolean).map(m =>
    '<div class="card" style="margin-bottom:8px"><div class="t">' + m.text + '<span class="pill gold">$' + m.cash + '</span></div>' +
    '<div class="d">' + (m.n || 0) + ' / ' + m.target + ' · +' + m.xp + ' XP</div>' +
    '<div class="barRow" style="margin-top:6px"><span class="bar" style="flex:1"><i style="width:' + ((m.n || 0) / m.target * 100) + '%"></i></span></div></div>'
  ).join('') || '<div class="muted">No orders right now.</div>';
}
function renderCodex() {
  el.codexList.innerHTML = Object.entries(SPECIES).map(([id, s]) => {
    const c = P.codex[id] || { seen: 0, harvested: 0, best: 0 };
    return '<div class="card" style="margin-bottom:8px"><div class="t">' + s.name + '<span class="pill">' + (c.harvested ? 'Harvested ' + c.harvested : 'Not harvested') + '</span></div>' +
      '<div class="d">' + s.desc + '</div>' +
      '<div class="stat"><span>Seen</span><i>' + (c.seen || 0) + '</i></div>' +
      '<div class="stat"><span>Best score</span><i>' + (c.best ? c.best.toFixed(1) : '—') + '</i></div>' +
      '<div class="stat"><span>Typical weight</span><i>' + s.mass[0] + '–' + s.mass[1] + ' kg</i></div></div>';
  }).join('');
}
function renderSettings() {
  $('setQuality').textContent = 'Quality: ' + P.settings.quality[0].toUpperCase() + P.settings.quality.slice(1);
  $('setSens').textContent = 'Look: ' + P.settings.sens.toFixed(1) + '×';
  $('setMute').textContent = P.settings.muted ? '🔇 Sound off' : '🔊 Sound on';
  $('setPad').textContent = '🎮 Controller: ' + (P.settings.pad ? 'on' : 'off');
}

$('menuTabs').addEventListener('click', e => {
  const b = e.target.closest('button[data-tab]'); if (!b) return;
  document.querySelectorAll('#menuTabs button').forEach(x => x.classList.toggle('sel', x === b));
  document.querySelectorAll('.tabpane').forEach(p => p.classList.toggle('sel', p.id === 'tab-' + b.dataset.tab));
  audio.ui(false);
});
$('setQuality').onclick = () => {
  P.settings.quality = P.settings.quality === 'high' ? 'medium' : P.settings.quality === 'medium' ? 'low' : 'high';
  renderSettings();
  const pix = P.settings.quality === 'low' ? 1.15 : P.settings.quality === 'medium' ? 1.5 : 2;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, pix));
  renderer.shadowMap.enabled = P.settings.quality !== 'low';
  world.sun.castShadow = renderer.shadowMap.enabled;
  scene.traverse(o => { if (o.material) o.material.needsUpdate = true; });
  persist(); toast('Graphics: ' + P.settings.quality, 'Applied immediately.');
};
$('setSens').onclick = () => {
  const steps = [0.6, 0.8, 1, 1.3, 1.7];
  const i = steps.indexOf(P.settings.sens);
  P.settings.sens = steps[(i + 1) % steps.length] || 1;
  renderSettings(); persist();
};
$('setMute').onclick = () => {
  P.settings.muted = !P.settings.muted; audio.setMuted(P.settings.muted);
  renderSettings(); persist();
};
$('setPad').onclick = () => { P.settings.pad = !P.settings.pad; renderSettings(); persist(); };
$('btnResume').onclick = () => closeOv();
$('btnRespawn').onclick = () => {
  player.pos.set(0, world.heightAt(0, 8), 8); player.yaw = 0;
  closeOv(); toast('Back at camp', 'The trail is yours again.');
};
$('btnNew').onclick = () => {
  if (!confirm('Start a new hunter? This clears your level, cash, weapons and lodge on this device.')) return;
  P = freshSave(); persist(); player.pos.set(0, world.heightAt(0, 10), 10);
  weapons.select('ranger'); animals.reset();
  closeOv(); refreshWallet(); updateAmmoHud(); renderMissionHud();
  toast('A new hunter', 'Good luck out there.');
};
$('wheelLodgeBtn').onclick = () => { openMenu(); document.querySelector('#menuTabs button[data-tab="lodge"]').click(); };
$('wheelPauseBtn').onclick = () => openMenu();
$('lodgeChip').onclick = () => { if (!running) return; openMenu(); document.querySelector('#menuTabs button[data-tab="lodge"]').click(); };
$('menuChip').onclick = () => { if (!running) return; openMenu(); };
$('hDone').onclick = () => closeHarvest();

// ============================================================ map
let mapBase = null;
function buildMapBase() {
  const S = 420;
  const c = document.createElement('canvas'); c.width = c.height = S;
  const g = c.getContext('2d');
  const img = g.createImageData(S, S);
  const n = new THREE.Vector3();
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const wx = -MAP / 2 + (x / S) * MAP, wz = -MAP / 2 + (y / S) * MAP;
      const h = world.heightAt(wx, wz);
      let r, gg, b;
      if (h < WATER) { r = 24; gg = 52; b = 58; }
      else {
        const t = clamp((h - 2) / 44, 0, 1);
        r = lerp(96, 128, t); gg = lerp(118, 132, t); b = lerp(72, 118, t);
        if (h > 32) { r += 30; gg += 24; b += 18; }
        const sl = world.slopeAt(wx, wz);
        if (sl > 0.4) { r += 18; gg += 14; b += 8; }
      }
      const k = (y * S + x) * 4;
      img.data[k] = r; img.data[k + 1] = gg; img.data[k + 2] = b; img.data[k + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  // vignette + grid
  const grd = g.createRadialGradient(S / 2, S / 2, S * 0.32, S / 2, S / 2, S * 0.7);
  grd.addColorStop(0, 'rgba(0,0,0,0)'); grd.addColorStop(1, 'rgba(0,0,0,.55)');
  g.fillStyle = grd; g.fillRect(0, 0, S, S);
  g.strokeStyle = 'rgba(255,255,255,.06)'; g.lineWidth = 1;
  for (let i = 1; i < 6; i++) {
    g.beginPath(); g.moveTo(S * i / 6, 0); g.lineTo(S * i / 6, S); g.stroke();
    g.beginPath(); g.moveTo(0, S * i / 6); g.lineTo(S, S * i / 6); g.stroke();
  }
  mapBase = c;
}
function drawMap() {
  if (!mapBase) buildMapBase();
  const cv = el.mapC, g = cv.getContext('2d'), W = cv.width;
  g.clearRect(0, 0, W, W);
  g.drawImage(mapBase, 0, 0, W, W);
  const toPx = (x, z) => [((x + MAP / 2) / MAP) * W, ((z + MAP / 2) / MAP) * W];
  // camp
  let [cx, cy] = toPx(0, 8);
  g.fillStyle = '#e8c37a'; g.beginPath(); g.moveTo(cx, cy - 10); g.lineTo(cx + 9, cy + 7); g.lineTo(cx - 9, cy + 7); g.closePath(); g.fill();
  g.fillStyle = '#0d120f'; g.font = 'bold 13px system-ui'; g.textAlign = 'center'; g.fillText('CAMP', cx, cy + 24);
  // spotted animals
  animals.list.forEach(a => {
    if (!a.spotted && !a.harvestable) return;
    const [x, y] = toPx(a.pos.x, a.pos.z);
    g.fillStyle = a.harvestable ? '#f87171' : '#f5e6c8';
    g.beginPath(); g.arc(x, y, a.harvestable ? 5 : 3.4, 0, 7); g.fill();
  });
  // tracked
  if (tracked.animal && !tracked.animal.dead) {
    const [x, y] = toPx(tracked.animal.pos.x, tracked.animal.pos.z);
    g.strokeStyle = '#f87171'; g.lineWidth = 2; g.beginPath(); g.arc(x, y, 10, 0, 7); g.stroke();
  }
  // player arrow
  const [px, py] = toPx(player.pos.x, player.pos.z);
  g.save(); g.translate(px, py); g.rotate(-player.yaw);
  g.fillStyle = '#22c55e'; g.beginPath(); g.moveTo(0, -12); g.lineTo(9, 9); g.lineTo(0, 4); g.lineTo(-9, 9); g.closePath(); g.fill();
  g.restore();
  el.mapLegend.textContent = 'You (green) · camp (gold) · spotted animals (pale) · downed animals (red). Water is dark blue. The reserve is 900 m across.';
}

// ============================================================ compass HUD
const cctx = el.compass.getContext('2d');
function drawCompass() {
  const W = el.compass.width, H = el.compass.height;
  cctx.clearRect(0, 0, W, H);
  const heading = ((-player.yaw * 180 / Math.PI) % 360 + 360) % 360;
  const span = 110;
  const grad = cctx.createLinearGradient(0, 0, W, 0);
  grad.addColorStop(0, 'rgba(0,0,0,0)'); grad.addColorStop(.5, 'rgba(0,0,0,.34)'); grad.addColorStop(1, 'rgba(0,0,0,0)');
  cctx.fillStyle = grad; cctx.fillRect(0, 0, W, H);
  for (let d = -span; d <= span; d += 5) {
    const deg = heading + d;
    const x = W / 2 + (d / span) * (W / 2);
    const norm = ((deg % 360) + 360) % 360;
    const cardinal = Math.round(norm / 45) * 45 % 360;
    const isCard = Math.abs(norm - cardinal) < 2.5 && cardinal % 90 === 0;
    const is45 = Math.abs(norm - cardinal) < 2.5;
    cctx.strokeStyle = isCard ? 'rgba(255,255,255,.85)' : is45 ? 'rgba(232,195,122,.5)' : 'rgba(255,255,255,.2)';
    cctx.lineWidth = isCard ? 2 : 1;
    cctx.beginPath();
    cctx.moveTo(x, H - (isCard ? 24 : is45 ? 15 : 10));
    cctx.lineTo(x, H - 6);
    cctx.stroke();
    if (isCard) {
      cctx.fillStyle = '#f3e9cf'; cctx.font = '700 26px Georgia, serif'; cctx.textAlign = 'center';
      cctx.fillText(['N', 'E', 'S', 'W'][(cardinal / 90) % 4], x, H - 30);
    }
  }
  // markers: camp + tracked animal
  const markers = [];
  const campB = Math.atan2(-player.pos.x, -(8 - player.pos.z));
  markers.push({ b: campB, icon: '▲', col: '#e8c37a', label: 'camp' });
  if (tracked.animal) markers.push({ b: bearingTo(tracked.animal.pos), icon: '●', col: '#f87171', label: 'blood' });
  const pb = -player.yaw;
  markers.forEach(m => {
    let dd = ((m.b - pb) * 180 / Math.PI + 540) % 360 - 180;
    if (Math.abs(dd) > span) dd = ((dd + 540) % 360 - 180) * 0.99;
    if (Math.abs(dd) > span) return;
    const x = W / 2 + (dd / span) * (W / 2);
    cctx.fillStyle = m.col; cctx.font = '13px system-ui'; cctx.textAlign = 'center';
    cctx.fillText(m.icon, x, 16);
  });
  // centre pointer
  cctx.fillStyle = '#e8c37a';
  cctx.beginPath(); cctx.moveTo(W / 2, H - 2); cctx.lineTo(W / 2 - 7, H - 12); cctx.lineTo(W / 2 + 7, H - 12); cctx.closePath(); cctx.fill();

}

// ============================================================ HUD update
let hudT = 0;
let twigT = 3, twigFlash = 0, branchToastT = 0, scentWarnT = 0;

// The animal you are closest to, and how close it is to bolting. This is the
// stalking read-out: what it is doing, whether it has noticed you, and how much
// of your scent the wind is carrying to its nose.
function updateTension() {
  if (!el.tension) return;
  branchToastT -= 0.1; scentWarnT -= 0.1;
  let best = null, bd = 1e9;
  for (const a of animals.list) {
    if (a.dead) continue;
    const d = Math.hypot(a.pos.x - player.pos.x, a.pos.z - player.pos.z);
    if (d < bd) { bd = d; best = a; }
  }
  const show = !!best && bd < 155;
  el.tension.classList.toggle('on', show);
  if (!show) { el.tension.classList.remove('hot', 'spook'); return; }
  const sp = SPECIES[best.spId];
  const lvl = clamp(best.alert / 1.15, 0, 1);
  let txt = 'Unaware';
  if (best.state === 'flee') txt = 'Bolting — the chance is gone';
  else if (best.state === 'spook') txt = 'Trotting off, looking back';
  else if (best.state === 'alert') txt = 'It has seen you — freeze';
  else if (lvl > 0.5) txt = 'Nervous';
  else if (lvl > 0.22) txt = 'It suspects something';
  el.tensionTxt.textContent = txt;
  el.tensionAnimal.textContent = sp.name + (best.trophyClass ? ' ★' : '') + ' · ' + Math.round(bd) + ' m · ' +
    (best.state === 'bed' ? 'bedded down' : best.state === 'graze' ? 'feeding' : best.state === 'alert' ? 'staring at you' : 'moving');
  el.tensionBar.style.width = (lvl * 100).toFixed(0) + '%';
  el.tension.classList.toggle('hot', lvl > 0.42);
  el.tension.classList.toggle('spook', best.state === 'flee' || best.state === 'spook');
  // wind check: your scent blowing straight at it is the quietest way to be found out
  if (bd < 135 && scentWarnT <= 0) {
    const dx = best.pos.x - player.pos.x, dz = best.pos.z - player.pos.z;
    const dot = (dx * wind.dir.x + dz * wind.dir.z) / (bd || 1);
    if (dot > 0.45 && wind.strength > 0.35) {
      scentWarnT = 45;
      toast('Wind is against you', 'Your scent is drifting to the ' + sp.tag.toLowerCase() + '. Circle around it.');
    }
  }
}

function updateHud(dt) {
  hudT -= dt;
  if (hudT > 0) return;
  hudT = 0.1;
  el.stam.style.width = (player.stamina / player.maxStamina * 100).toFixed(1) + '%';
  el.noiseBar.style.width = clamp(player.noise * 100, 3, 100) + '%';
  el.noise.classList.toggle('hot', player.noise > 0.62);
  el.noiseWord.textContent = player.noise > 0.85 ? 'Loud' : player.noise > 0.5 ? 'Rustling' : player.noise > 0.2 ? 'Quiet' : 'Silent';
  el.stance.textContent = player.stance === 'stand' ? 'Standing' : player.stance === 'crouch' ? 'Crouching' : 'Prone';
  // clock
  const mins = Math.floor(gameClock.minutes) % 1440;
  const hh = String(Math.floor(mins / 60)).padStart(2, '0'), mm = String(mins % 60).padStart(2, '0');
  el.clock.textContent = hh + ':' + mm;
  el.reserve.textContent = 'Wolf Creek Reserve · ' + hh + ':' + mm;
  // wind
  const wb = Math.atan2(wind.dir.x, -wind.dir.z);
  let ddeg = ((wb + player.yaw) * 180 / Math.PI + 540) % 360 - 180;
  el.windArrow.style.transform = 'rotate(' + (90 + ddeg) + 'deg)';
  el.windSpeed.textContent = (wind.strength * 4.6).toFixed(1);
  // ammo / reload
  el.ammo.innerHTML = weapons.ammo + '<small>/' + weapons.weapon.capacity + '</small>';
  el.reloadRing.style.display = weapons.isReloading() ? 'block' : 'none';
  // scope / crosshair
  el.scope.classList.toggle('on', weapons.state.scoped);
  el.cross.classList.toggle('hide', weapons.state.scoped || player.binoc);
  if (player.aiming && !player.binoc && weapons.weapon.scope === 0) el.cross.style.transform = 'scale(.72)';
  else el.cross.style.transform = '';
  drawCompass();
  updateHarvestPrompt();
  updateTension();
}

// ============================================================ main loop
const clockObj = new THREE.Clock();
let frameT = 0, birdT = 8, sunT = 0;
let lastFpsSample = performance.now(), frames = 0;

function frame() {
  requestAnimationFrame(frame);
  const dtRaw = Math.min(clockObj.getDelta(), 0.05);
  const dt = dtRaw;

  if (running && !uiOpen) {
    pollPad();
    applyLook(dt);
    movePlayer(dt);
  } else {
    // keep the scene alive behind menus
    player.speed = 0;
  }

  // day cycle: one in-game minute every 2 seconds
  gameTime += dt / 2880;
  gameClock.minutes = ((gameTime % 1) * 1440 + 1440) % 1440;
  sunT -= dt;
  if (sunT <= 0) { sunT = 0.25; world.applyTime(gameTime % 1); }
  updateWind(dt);
  gunshotNoise = Math.max(0, gunshotNoise - dt * 1.1);

  // sprinting through brush snaps twigs — the loudest thing you can do short of firing
  twigFlash = Math.max(0, twigFlash - dt * 1.6);
  if (running && !uiOpen && player.sprinting) {
    twigT -= dt;
    if (twigT <= 0) {
      twigT = rnd(4.5, 9);
      twigFlash = 1;
      if (branchToastT <= 0) { branchToastT = 55; toast('A twig snaps underfoot', 'Slow down — everything within earshot heard that.'); }
    }
  }

  // animals
  const moving = player.speed > 0.25;
  animals.update(dt, {
    playerPos: player.pos, stance: player.stance, moving,
    noise: Math.min(1.3, player.noise + twigFlash * 0.85), windDir: wind.dir, windStrength: wind.strength,
    gunshot: gunshotNoise, hour: gameClock.minutes / 60,
    onAlert(a) {
      if (Math.hypot(a.pos.x - player.pos.x, a.pos.z - player.pos.z) < 60) {
        audio.swoosh(0.5); haptic(6);
      }
    },
    onBearHit(a) {
      player.health -= 34; player.hurtT = 0.7; haptic([30, 50, 40]); audio.heartbeat();
      toast('The bear charged', 'You are hurt. Back off and finish it cleanly.');
      if (player.health <= 0) {
        player.health = 100;
        player.pos.set(0, world.heightAt(0, 8), 8);
        P.cash = Math.max(0, P.cash - 250);
        refreshWallet(); persist();
        toast('You were mauled', 'The camp patched you up. $250 lost in fees.');
      }
    }
  });
  animals.tickRespawn(dt, player.pos);

  weapons.update(dt, {
    aiming: player.aiming && !player.binoc && !uiOpen,
    moving, holdBreath: player.holding,
    stance: player.stance
  });
  if (player.binoc) { camera.fov += (19 - camera.fov) * clamp(dt * 8, 0, 1); camera.updateProjectionMatrix(); }

  // hold breath while scoped
  player.holding = (keys[' '] || false) && player.aiming && player.stamina > 1;

  if (running) {
    updateSpotting(dt);
    updateHud(dt);
    if (tracked.t > 0) {
      tracked.t -= dt;
      if (tracked.animal && tracked.animal.dead) {
        const d = Math.hypot(tracked.animal.pos.x - player.pos.x, tracked.animal.pos.z - player.pos.z);
        if (d > 6 && Math.random() < dt * 0.12) audio.heartbeat();
      }
      if (tracked.t <= 0) { toast('The trail went cold', 'Look for crows and blood near where it ran.'); tracked.animal = null; }
    }
  }

  world.update(dt, camera);
  audio.setWind(wind.strength, gameTime < 0.25 || gameTime > 0.8);
  birdT -= dt;
  if (birdT <= 0) { birdT = rnd(4, 13); if (gameTime > 0.24 && gameTime < 0.78) audio.bird(); }

  // save every 12 seconds
  saveTimer += dt;
  if (saveTimer > 12) { saveTimer = 0; P.pos = { x: player.pos.x, z: player.pos.z }; P.yaw = player.yaw; P.time = gameTime % 1; persist(); }

  renderer.render(scene, camera);
  frames++;
  if (performance.now() - lastFpsSample > 4000) { frames = 0; lastFpsSample = performance.now(); }
}

// ============================================================ boot
function resize() {
  const vs = window.wwViewSize ? wwViewSize(renderer.domElement) : { w: window.innerWidth, h: window.innerHeight };
  camera.aspect = vs.w / vs.h;
  camera.updateProjectionMatrix();
  renderer.setSize(vs.w, vs.h);
  const pix = P.settings.quality === 'low' ? 1.15 : P.settings.quality === 'medium' ? 1.5 : 2;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, pix));
  el.compass.width = Math.min(1240, Math.round(window.innerWidth * 1.5));
}
window.addEventListener('resize', resize);
resize();

// start screen wording
(function initStart() {
  const hasSave = P.harvests > 0 || P.cash !== 250 || P.xp > 0;
  $('btnPlay').textContent = hasSave ? 'Continue hunt' : 'Begin the hunt';
  $('loadingTx').textContent = 'The reserve is ready';
  el.loadBar.style.width = '100%';
  el.loadHint.textContent = hasSave
    ? 'Level ' + levelInfo(P.xp).level + ' hunter · ' + P.harvests + ' harvests · $' + P.cash.toLocaleString()
    : (IS_TOUCH ? 'Left stick to walk, drag the right side to look.' : 'Click to lock the mouse. WASD to walk, right mouse to aim.');
})();

$('btnPlay').onclick = () => {
  audio.resume();
  audio.setMuted(P.settings.muted);
  el.start.style.display = 'none';
  running = true;
  weapons.select(P.owned.includes(weapons.state.id) ? weapons.state.id : 'ranger');
  refreshWallet(); updateAmmoHud(); renderMissionHud(); setStance('stand');
  player.pos.set(P.pos.x, world.heightAt(P.pos.x, P.pos.z), P.pos.z);
  player.yaw = P.yaw || 0;
  if (!IS_TOUCH && el.gl.requestPointerLock) el.gl.requestPointerLock();
  toast('Wolf Creek, first light', IS_TOUCH ? 'Tap FIRE to shoot. Walk quietly.' : 'WASD to walk · right mouse to aim · Tab for your loadout');
  if (!P.seenHelp) { P.seenHelp = true; setTimeout(openHelp, 700); }
  persist();
};
$('btnLodge').onclick = () => { openMenu(); document.querySelector('#menuTabs button[data-tab="lodge"]').click(); };
$('btnHelp').onclick = () => openHelp();

el.prompt.onclick = () => tryHarvest();

ensureMissions();
refreshWallet(); updateAmmoHud(); renderMissionHud();
world.applyTime(gameTime % 1);
frame();

// small debug/test handle (used by the site owner to jump to an animal while testing)
window.__hunt = { player, animals, world, camera, weapons, shoot, openHarvest, P, setStance, selectWeapon };
