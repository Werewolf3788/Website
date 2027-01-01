// Sawdust Valley: chop trees, saw planks, build chairs, ship them by truck.
const KEY = 'sawdustValley';
const V = (x, z) => new THREE.Vector3(x, 0, z);

// ---------- save state ----------
const s = {
  coins: 0, earned: 0,
  lv: { axe: 1, bag: 1, jack: 0, mill: 1, belt1: 0, belt2: 0, dock: 0, truck: 1 },
  piles: { millIn: 0, millOut: 0, shopIn: 0, shopOut: 0, dock: 0 },
  carry: { type: null, n: 0 }, ground: [], px: 0, pz: -9,
};
try {
  const d = JSON.parse(localStorage.getItem(KEY));
  if (d) { Object.assign(s, d, { lv: { ...s.lv, ...d.lv }, piles: { ...s.piles, ...d.piles } }); }
} catch (e) {}

// ---------- scene ----------
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
document.body.prepend(renderer.domElement);
const scene = new THREE.Scene();
scene.background = new THREE.Color('#8fd0ef');
scene.fog = new THREE.Fog('#8fd0ef', 30, 60);
const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 200);
scene.add(new THREE.HemisphereLight('#ffffff', '#6b8f4e', 1.6));
const sun = new THREE.DirectionalLight('#fff4d6', 2.2);
sun.position.set(-8, 20, 10); sun.castShadow = true;
sun.shadow.mapSize.set(1024, 1024);
Object.assign(sun.shadow.camera, { left: -16, right: 16, top: 16, bottom: -16, far: 60 });
scene.add(sun, sun.target);

const mats = {};
const mat = c => mats[c] || (mats[c] = new THREE.MeshLambertMaterial({ color: c }));
function box(w, h, d, c, x = 0, y = 0, z = 0, parent = scene) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat(c));
  m.position.set(x, y, z); m.castShadow = m.receiveShadow = true; parent.add(m); return m;
}
function cyl(r, h, c, x = 0, y = 0, z = 0, parent = scene, seg = 8) {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, h, seg), mat(c));
  m.position.set(x, y, z); m.castShadow = true; parent.add(m); return m;
}
function disc(r, c, x, z, opacity = 1, y = 0.03) {
  const m = new THREE.Mesh(new THREE.CircleGeometry(r, 24), new THREE.MeshBasicMaterial({ color: c, transparent: opacity < 1, opacity }));
  m.rotation.x = -Math.PI / 2; m.position.set(x, y, z); scene.add(m); return m;
}
function label(lines, x, y, z, w = 3) {
  const cv = document.createElement('canvas'); cv.width = 256; cv.height = 128;
  const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace;
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false }));
  sp.scale.set(w, w / 2, 1); sp.position.set(x, y, z); sp.renderOrder = 10; scene.add(sp);
  sp.set = (txt, bg = '#000a') => {
    if (sp.txt === txt + bg) return; sp.txt = txt + bg;
    const c = cv.getContext('2d'); c.clearRect(0, 0, 256, 128);
    const ls = txt.split('\n');
    c.fillStyle = bg; c.beginPath(); c.roundRect(8, 64 - ls.length * 24, 240, ls.length * 48, 20); c.fill();
    c.fillStyle = '#fff'; c.font = 'bold 38px system-ui'; c.textAlign = 'center'; c.textBaseline = 'middle';
    ls.forEach((l, i) => c.fillText(l, 128, 64 + (i - (ls.length - 1) / 2) * 44));
    tex.needsUpdate = true;
  };
  sp.set(lines); return sp;
}

// ground, yard and road
const grass = new THREE.Mesh(new THREE.PlaneGeometry(120, 120), mat('#78c25a'));
grass.rotation.x = -Math.PI / 2; grass.receiveShadow = true; scene.add(grass);
box(18, 0.02, 20, '#d9b77e', -1, 0.01, 0);
box(3, 0.03, 120, '#5b5b5b', -9, 0.02, 0);
for (let z = -58; z < 60; z += 4) box(0.2, 0.04, 1.8, '#f5f5f5', -9, 0.03, z);

// ---------- items (logs, planks, chairs) ----------
function item(type, parent) {
  const g = new THREE.Group();
  if (type === 'log') { const m = cyl(0.2, 1, '#8b5a2b', 0, 0.2, 0, g); m.rotation.z = Math.PI / 2; cyl(0.15, 1.02, '#d9a86c', 0, 0.2, 0, g).rotation.z = Math.PI / 2; }
  if (type === 'plank') box(1, 0.12, 0.32, '#e8bb78', 0, 0.06, 0, g);
  if (type === 'chair') {
    box(0.5, 0.08, 0.5, '#b0683a', 0, 0.32, 0, g); box(0.5, 0.45, 0.08, '#b0683a', 0, 0.58, -0.21, g);
    for (const [x, z] of [[-.21, -.21], [.21, -.21], [-.21, .21], [.21, .21]]) box(0.07, 0.3, 0.07, '#7a4b26', x, 0.14, z, g);
  }
  parent.add(g); return g;
}
const LAYER = { log: [3, 0.42, 0.4], plank: [2, 0.36, 0.13], chair: [2, 0.6, 0.72] }; // per layer, spacing, height
function layout(type, i) {
  const [per, sp, h] = LAYER[type];
  return [0, Math.floor(i / per) * h, (i % per - (per - 1) / 2) * sp];
}

// a pile on the ground, with a count label
const piles = {};
function pile(key, type, x, z, rot = 0) {
  const g = new THREE.Group(); g.position.set(x, 0, z); g.rotation.y = rot; scene.add(g);
  piles[key] = { g, type, shown: 0, lab: label('', x, 2.6, z, 2) };
}
function syncPile(key) {
  const p = piles[key], n = Math.min(s.piles[key], 24);
  while (p.shown < n) { const m = item(p.type, p.g); m.position.set(...layout(p.type, p.shown++)); }
  while (p.shown > n) { p.g.remove(p.g.children[--p.shown]); }
  p.lab.set(s.piles[key] ? String(s.piles[key]) : ''); p.lab.visible = s.piles[key] > 0;
}

// ---------- buildings ----------
const MILL = V(0, -6), SHOP = V(0, 0), DOCK = V(-3.5, 6);
const pads = [
  { key: 'millIn', kind: 'drop', type: 'log', pos: V(-3, -6), col: '#8b5a2b' },
  { key: 'millOut', kind: 'take', type: 'plank', pos: V(3, -6), col: '#e8bb78' },
  { key: 'shopIn', kind: 'drop', type: 'plank', pos: V(3, 0), col: '#e8bb78' },
  { key: 'shopOut', kind: 'take', type: 'chair', pos: V(-3, 0), col: '#b0683a' },
  { key: 'dock', kind: 'drop', type: 'chair', pos: DOCK, col: '#b0683a' },
];
for (const p of pads) { disc(1.2, '#ffffff', p.pos.x, p.pos.z, 0.5); disc(1, p.col, p.pos.x, p.pos.z, 0.6, 0.05); pile(p.key, p.type, p.pos.x, p.pos.z); }

// sawmill
box(2.4, 0.9, 1.6, '#6d7a82', MILL.x, 0.45, MILL.z);
box(2.6, 0.15, 1.8, '#4d575d', MILL.x, 0.95, MILL.z);
const blade = cyl(0.7, 0.05, '#cfd8dc', MILL.x, 1.1, MILL.z, scene, 16); blade.rotation.x = Math.PI / 2;
for (const x of [-1.2, 1.2]) for (const z of [-0.8, 0.8]) box(0.15, 2.6, 0.15, '#7a4b26', MILL.x + x, 1.3, MILL.z + z);
box(2.8, 0.15, 2, '#c0392b', MILL.x, 2.6, MILL.z);
label('SAWMILL', MILL.x, 3.4, MILL.z, 2.6);
// workshop
box(2.4, 0.9, 1.4, '#a0662f', SHOP.x, 0.45, SHOP.z);
const hammer = new THREE.Group(); hammer.position.set(SHOP.x + 0.4, 1, SHOP.z); scene.add(hammer);
box(0.08, 0.7, 0.08, '#7a4b26', 0, 0.35, 0, hammer); box(0.3, 0.16, 0.16, '#777', 0, 0.7, 0, hammer);
for (const x of [-1.2, 1.2]) for (const z of [-0.7, 0.7]) box(0.15, 2.6, 0.15, '#7a4b26', SHOP.x + x, 1.3, SHOP.z + z);
box(2.8, 0.15, 1.8, '#2e86c1', SHOP.x, 2.6, SHOP.z);
label('WORKSHOP', SHOP.x, 3.4, SHOP.z, 2.6);
// dock
box(2.6, 0.3, 3, '#a0662f', -6.3, 0.15, 6);
label('DOCK', -6.3, 2.6, 4, 2);

// conveyors (built when bought)
const belts = [
  { lvKey: 'belt1', from: 'millOut', to: 'shopIn', type: 'plank', a: V(3, -4.8), b: V(3, -1.2), moving: [], t: 0 },
  { lvKey: 'belt2', from: 'shopOut', to: 'dock', type: 'chair', a: V(-3, 1.2), b: V(-3, 4.8), moving: [], t: 0 },
];
for (const b of belts) {
  b.mesh = new THREE.Group(); scene.add(b.mesh);
  const len = b.a.distanceTo(b.b), mid = b.a.clone().lerp(b.b, 0.5);
  box(0.9, 0.3, len, '#333', mid.x, 0.35, mid.z, b.mesh);
  for (let i = 0; i < 4; i++) box(0.12, 0.35, 0.12, '#888', mid.x - 0.4, 0.17, b.a.z + i * len / 3, b.mesh), box(0.12, 0.35, 0.12, '#888', mid.x + 0.4, 0.17, b.a.z + i * len / 3, b.mesh);
}

// ---------- trees ----------
const trees = [];
for (let i = 0; i < 24; i++) {
  const x = -10 + (i % 6) * 4 + Math.sin(i * 7.3) * 0.8, z = -24 + Math.floor(i / 6) * 3.4 + Math.cos(i * 3.1) * 0.6;
  cyl(0.32, 0.3, '#6b4020', x, 0.15, z);
  const g = new THREE.Group(); g.position.set(x, 0, z); scene.add(g);
  cyl(0.28, 1.6, '#7a4b26', 0, 0.8, 0, g);
  const pine = i % 3 === 0, leaf = ['#2f7d2a', '#3c9a35', '#2b6e2e'][i % 3];
  if (pine) { for (const [y, r] of [[1.6, 1.1], [2.3, 0.85], [2.9, 0.55]]) { const c = new THREE.Mesh(new THREE.ConeGeometry(r, 1.1, 7), mat(leaf)); c.position.y = y; c.castShadow = true; g.add(c); } }
  else { const c = new THREE.Mesh(new THREE.IcosahedronGeometry(1.1, 0), mat(leaf)); c.position.y = 2.3; c.castShadow = true; g.add(c); }
  trees.push({ g, pos: V(x, z), hp: 1, state: 'up', t: 0, by: null });
}

// ---------- workers ----------
function worker(shirt) {
  const g = new THREE.Group(); scene.add(g);
  const body = new THREE.Group(); g.add(body);
  box(0.5, 0.5, 0.3, '#3b4a6b', 0, 0.25, 0, body);
  cyl(0.3, 0.6, shirt, 0, 0.8, 0, body);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.25, 10, 8), mat('#f2c79b')); head.position.y = 1.35; head.castShadow = true; body.add(head);
  const hat = new THREE.Mesh(new THREE.SphereGeometry(0.27, 10, 6, 0, 6.3, 0, 1.6), mat('#f5c400')); hat.position.y = 1.4; body.add(hat);
  const axe = new THREE.Group(); axe.position.set(0.38, 0.9, 0); body.add(axe);
  box(0.06, 0.8, 0.06, '#a0662f', 0, 0.3, 0, axe); const head2 = box(0.08, 0.22, 0.3, '#9aa5ab', 0, 0.62, 0.12, axe);
  const stack = new THREE.Group(); stack.position.set(0, 0.75, 0.5); body.add(stack);
  return { g, body, axe, axeHead: head2, stack, shown: 0, shownType: null, vel: new THREE.Vector3() };
}
function syncStack(w, type, n) {
  if (w.shownType !== type) { while (w.stack.children.length) w.stack.remove(w.stack.children[0]); w.shown = 0; w.shownType = type; }
  n = Math.min(n, 16);
  while (w.shown < n) { const m = item(type, w.stack); m.position.y = w.shown++ * LAYER[type][2]; }
  while (w.shown > n) w.stack.remove(w.stack.children[--w.shown]);
}
const player = worker('#2e86c1');
player.g.position.set(s.px, 0, s.pz);
const jacks = [];
const dockers = [];

// ---------- truck ----------
const truck = { g: new THREE.Group(), state: 'arriving', z: -45, load: 0, wait: 0, cargo: new THREE.Group() };
scene.add(truck.g);
box(1.8, 1.3, 1.4, '#d9412b', 0, 1, 1.6, truck.g); box(1.6, 0.5, 0.1, '#bde3f5', 0, 1.35, 2.31, truck.g);
box(1.9, 0.3, 3.4, '#555', 0, 0.55, -0.9, truck.g);
for (const x of [-0.95, 0.95]) for (const z of [1.6, -0.2, -2]) cyl(0.35, 0.3, '#222', x, 0.35, z, truck.g, 12).rotation.z = Math.PI / 2;
truck.g.add(truck.cargo); truck.cargo.position.set(0, 0.7, -0.9);
truck.g.position.set(-9, 0, truck.z);
s.piles.dock += s.truckLoad || 0; s.truckLoad = 0; // cargo on a truck at reload goes back on the dock

// ---------- upgrades ----------
const cost = (base, mult, lvl) => Math.round(base * mult ** lvl);
const ups = [
  { k: 'axe', name: 'Sharper axe', z: -16, max: 10, cost: () => cost(15, 1.6, s.lv.axe - 1) },
  { k: 'bag', name: 'Carry more', z: -12.5, max: 10, cost: () => cost(20, 1.7, s.lv.bag - 1) },
  { k: 'jack', name: 'Lumberjack', z: -9, max: 4, cost: () => cost(60, 2.2, s.lv.jack) },
  { k: 'mill', name: 'Faster mill', z: -5.5, max: 10, cost: () => cost(40, 1.8, s.lv.mill - 1) },
  { k: 'belt1', name: 'Mill belt', z: -2, max: 1, cost: () => 120 },
  { k: 'belt2', name: 'Shop belt', z: 1.5, max: 1, cost: () => 200 },
  { k: 'dock', name: 'Dock crew', z: 5, max: 3, cost: () => cost(100, 2, s.lv.dock) },
  { k: 'truck', name: 'Bigger trucks', z: 8.5, max: 10, cost: () => cost(80, 1.9, s.lv.truck - 1) },
];
for (const u of ups) { u.pos = V(7, u.z); u.ring = disc(1.1, '#ffd23f', 7, u.z, 0.8); disc(0.8, '#fff3b0', 7, u.z, 0.9, 0.05); u.lab = label('', 7, 1.6, u.z, 3); }
function syncUps() {
  for (const u of ups) {
    u.maxed = s.lv[u.k] >= u.max;
    u.lab.set(u.maxed ? `${u.name}\nDONE` : `${u.name}\n${u.cost()} coins`, u.maxed ? '#555a' : s.coins >= u.cost() ? '#2e8b3aee' : '#000a');
  }
}
function buy(u) {
  if (u.maxed || s.coins < u.cost()) return;
  s.coins -= u.cost(); s.lv[u.k]++; applyLevels(); syncUps(); hud(); save();
  pop('UPGRADE!', u.pos, '#7CFC00');
}
function applyLevels() {
  while (jacks.length < s.lv.jack) { const w = worker('#e67e22'); w.g.position.set(-4 + jacks.length, 0, -10); w.state = 'idle'; w.n = 0; jacks.push(w); }
  while (dockers.length < s.lv.dock) { const w = worker('#8e44ad'); w.g.position.set(-5.4 - dockers.length * 0.6, 0.3, 7); dockers.push(w); }
  for (const b of belts) b.mesh.visible = s.lv[b.lvKey] > 0;
  player.axeHead.material = mat(['#9aa5ab', '#cfd8dc', '#ffd23f', '#4dd0e1', '#e040fb'][Math.min(Math.floor((s.lv.axe - 1) / 2), 4)]);
}

// ---------- rules ----------
const cap = () => 4 + 2 * (s.lv.bag - 1);
const chopRate = () => 0.6 * (1 + 0.35 * (s.lv.axe - 1));
const millTime = () => 2 / (1 + 0.5 * (s.lv.mill - 1));
const truckCap = () => 4 + 2 * s.lv.truck;
const price = () => Math.round(12 * (1 + 0.3 * (s.lv.truck - 1)));
const stations = [
  { from: 'millIn', to: 'millOut', need: 1, make: 2, time: millTime, t: 0, anim: (dt, on) => { if (on) blade.rotation.y += dt * 20; } },
  { from: 'shopIn', to: 'shopOut', need: 3, make: 1, time: () => 2.4 / (1 + 0.3 * (s.lv.mill - 1)), t: 0, anim: (dt, on, t) => { hammer.rotation.z = on ? Math.sin(t * 18) * 0.8 : 0; } },
];

const groundLogs = [];
function addGroundLog(x, z) {
  const m = item('log', scene); m.position.set(x, 0, z); m.rotation.y = Math.random() * 3;
  groundLogs.push(m);
}
for (const [x, z] of s.ground) addGroundLog(x, z);

function fell(tree, toWorker) {
  tree.state = 'falling'; tree.t = 0; tree.by = null;
  tree.dir = Math.random() * 6.28;
  if (toWorker) { toWorker.n = 3; }
  else for (let i = 0; i < 3; i++) addGroundLog(tree.pos.x + Math.cos(tree.dir) * (1 + i * 0.6), tree.pos.z + Math.sin(tree.dir) * (1 + i * 0.6));
}

// ---------- input ----------
const keys = {};
addEventListener('keydown', e => keys[e.key.toLowerCase()] = true);
addEventListener('keyup', e => keys[e.key.toLowerCase()] = false);
const stick = document.getElementById('stick'), knob = document.getElementById('knob');
let touch = null;
renderer.domElement.addEventListener('pointerdown', e => { touch = { id: e.pointerId, x: e.clientX, y: e.clientY, dx: 0, dy: 0 }; stick.style.display = 'block'; stick.style.left = e.clientX + 'px'; stick.style.top = e.clientY + 'px'; });
addEventListener('pointermove', e => {
  if (!touch || e.pointerId !== touch.id) return;
  let dx = e.clientX - touch.x, dy = e.clientY - touch.y; const l = Math.hypot(dx, dy);
  if (l > 40) { dx *= 40 / l; dy *= 40 / l; }
  touch.dx = dx / 40; touch.dy = dy / 40; knob.style.transform = `translate(${dx}px, ${dy}px)`;
});
const endTouch = e => { if (touch && e.pointerId === touch.id) { touch = null; stick.style.display = 'none'; knob.style.transform = ''; } };
addEventListener('pointerup', endTouch); addEventListener('pointercancel', endTouch);

// ---------- HUD ----------
const $ = id => document.getElementById(id);
function hud() {
  $('coins').textContent = s.coins;
  $('carry').textContent = s.carry.n ? `${s.carry.n}/${cap()} ${s.carry.type}s` : `0/${cap()}`;
  let h = '';
  if (s.earned < 40) {
    if (s.carry.type === 'log') h = 'Drop logs on the brown pad at the SAWMILL';
    else if (s.carry.type === 'plank') h = 'Take planks to the WORKSHOP pad';
    else if (s.carry.type === 'chair') h = 'Take chairs to the DOCK for the truck';
    else if (s.piles.shopOut) h = 'Pick up chairs at the WORKSHOP';
    else if (s.piles.millOut) h = 'Pick up planks at the SAWMILL';
    else h = 'Walk to a tree to chop it';
  }
  $('hint').textContent = h;
}
function pop(text, pos, color = '#ffd23f') {
  const v = pos.clone().setY(2.5).project(camera), el = document.createElement('div');
  el.className = 'pop'; el.textContent = text; el.style.color = color;
  const vr = renderer.domElement.getBoundingClientRect(); el.style.left = vr.left + (v.x + 1) / 2 * vr.width + 'px'; el.style.top = vr.top + (1 - v.y) / 2 * vr.height + 'px';
  document.body.appendChild(el); setTimeout(() => el.remove(), 1200);
}

// ---------- update ----------
const colliders = [{ p: MILL, r: 1.5 }, { p: SHOP, r: 1.5 }];
function moveToward(w, target, speed, dt) {
  const d = target.clone().sub(w.g.position).setY(0), l = d.length();
  if (l < 0.15) return true;
  w.g.position.addScaledVector(d.normalize(), Math.min(l, speed * dt));
  w.g.rotation.y = Math.atan2(d.x, d.z); w.walking = true;
  return false;
}
function animWorker(w, t, chopping) {
  w.body.position.y = w.walking ? Math.abs(Math.sin(t * 12)) * 0.08 : 0;
  w.axe.rotation.x = chopping ? -Math.abs(Math.sin(t * 10)) * 1.6 : 0;
  w.axe.visible = !w.shown;
  w.walking = false;
}

let t = 0, tick = 0, onUp = null;
function update(dt) {
  t += dt;
  // player movement
  let mx = (keys.d || keys.arrowright ? 1 : 0) - (keys.a || keys.arrowleft ? 1 : 0);
  let mz = (keys.s || keys.arrowdown ? 1 : 0) - (keys.w || keys.arrowup ? 1 : 0);
  if (touch) { mx = touch.dx; mz = touch.dy; }
  const ml = Math.hypot(mx, mz);
  const P = player.g.position;
  if (ml > 0.1) {
    const sp = 5.5 * Math.min(1, ml) / ml;
    P.x += mx * sp * dt; P.z += mz * sp * dt;
    player.g.rotation.y = Math.atan2(mx, mz); player.walking = true;
  }
  P.x = Math.max(-11.5, Math.min(10, P.x)); P.z = Math.max(-26, Math.min(11, P.z));
  for (const c of [...colliders, ...trees.filter(tr => tr.state === 'up').map(tr => ({ p: tr.pos, r: 0.6 }))]) {
    const d = P.clone().sub(c.p).setY(0), l = d.length();
    if (l < c.r && l > 0.001) P.addScaledVector(d, (c.r - l) / l);
  }

  // chopping: player stands next to a tree
  let chopping = false;
  if (!s.carry.n || s.carry.type === 'log') {
    const tr = trees.find(tr => tr.state === 'up' && tr.pos.distanceTo(P.clone().setY(0)) < 1.4);
    if (tr) {
      chopping = true; tr.hp -= chopRate() * dt;
      player.g.rotation.y = Math.atan2(tr.pos.x - P.x, tr.pos.z - P.z);
      tr.g.rotation.z = Math.sin(t * 40) * 0.04;
      if (tr.hp <= 0) fell(tr);
    }
  }

  // pick up / drop, one item every 0.1 s
  tick += dt;
  if (tick > 0.1) {
    tick = 0; let changed = false;
    if (s.carry.n < cap() && (!s.carry.n || s.carry.type === 'log')) {
      const i = groundLogs.findIndex(m => m.position.distanceTo(P) < 1.3);
      if (i >= 0) { scene.remove(groundLogs[i]); groundLogs.splice(i, 1); s.carry.type = 'log'; s.carry.n++; changed = true; }
    }
    for (const p of pads) {
      if (p.pos.distanceTo(P.clone().setY(0)) > 1.3) continue;
      if (p.kind === 'drop' && s.carry.type === p.type && s.carry.n) { s.carry.n--; s.piles[p.key]++; changed = true; syncPile(p.key); }
      if (p.kind === 'take' && s.piles[p.key] && s.carry.n < cap() && (!s.carry.n || s.carry.type === p.type)) { s.piles[p.key]--; s.carry.type = p.type; s.carry.n++; changed = true; syncPile(p.key); }
    }
    if (!s.carry.n) s.carry.type = null;
    if (changed) hud();
  }
  // upgrade pads: buy once per visit
  const u = ups.find(u => u.pos.distanceTo(P.clone().setY(0)) < 1.1);
  if (u && u !== onUp) buy(u);
  onUp = u;
  for (const u of ups) u.ring.scale.setScalar(1 + Math.sin(t * 4) * 0.06);
  syncStack(player, s.carry.type, s.carry.n);
  animWorker(player, t, chopping);

  // trees falling and regrowing
  for (const tr of trees) {
    if (tr.state === 'falling') {
      tr.t += dt * 2;
      tr.g.rotation.x = Math.sin(tr.dir) * tr.t * tr.t * 1.5; tr.g.rotation.z = -Math.cos(tr.dir) * tr.t * tr.t * 1.5;
      if (tr.t >= 1) { tr.state = 'gone'; tr.t = 0; tr.g.visible = false; }
    } else if (tr.state === 'gone') {
      tr.t += dt;
      if (tr.t > 8) { tr.state = 'grow'; tr.t = 0; tr.g.rotation.set(0, 0, 0); tr.g.visible = true; }
    } else if (tr.state === 'grow') {
      tr.t = Math.min(1, tr.t + dt); tr.g.scale.setScalar(Math.max(0.01, tr.t));
      if (tr.t >= 1) { tr.state = 'up'; tr.hp = 1; }
    }
  }

  // lumberjacks: tree -> chop -> carry 3 logs to the mill
  for (const j of jacks) {
    let chop = false;
    if (j.state === 'idle') {
      const free = trees.filter(tr => tr.state === 'up' && !tr.by);
      if (free.length) { j.tree = free.sort((a, b) => a.pos.distanceTo(j.g.position) - b.pos.distanceTo(j.g.position))[0]; j.tree.by = j; j.state = 'walk'; }
    } else if (j.state === 'walk') {
      if (j.tree.state !== 'up') { j.tree.by = null; j.state = 'idle'; }
      else if (moveToward(j, j.tree.pos.clone().add(V(0, 1.1)), 3.2, dt)) j.state = 'chop';
    } else if (j.state === 'chop') {
      chop = true; j.g.rotation.y = Math.PI; j.tree.hp -= 0.5 * dt; j.tree.g.rotation.z = Math.sin(t * 40) * 0.04;
      if (j.tree.state !== 'up') { j.state = 'idle'; j.tree.by = null; }
      else if (j.tree.hp <= 0) { fell(j.tree, j); j.state = 'haul'; }
    } else if (j.state === 'haul') {
      if (moveToward(j, pads[0].pos.clone().add(V(-0.8, 0)), 3.2, dt)) { s.piles.millIn += j.n; j.n = 0; syncPile('millIn'); j.state = 'idle'; }
    }
    syncStack(j, 'log', j.n);
    animWorker(j, t, chop);
  }
  for (const d of dockers) animWorker(d, t + d.g.position.x, false);

  // machines
  for (const st of stations) {
    const on = s.piles[st.from] >= st.need;
    if (on) {
      st.t += dt;
      if (st.t >= st.time()) { st.t = 0; s.piles[st.from] -= st.need; s.piles[st.to] += st.make; syncPile(st.from); syncPile(st.to); }
    }
    st.anim(dt, on, t);
  }

  // conveyors
  for (const b of belts) {
    if (!s.lv[b.lvKey]) continue;
    b.t += dt;
    if (b.t > 0.5 && s.piles[b.from] > 0) { b.t = 0; s.piles[b.from]--; syncPile(b.from); b.moving.push({ m: item(b.type, scene), k: 0 }); }
    for (const it of b.moving) {
      it.k += dt / 2.5; it.m.position.copy(b.a).lerp(b.b, it.k).setY(0.5);
      if (it.k >= 1) { it.done = true; scene.remove(it.m); s.piles[b.to]++; syncPile(b.to); }
    }
    b.moving = b.moving.filter(it => !it.done);
  }

  // truck: drive in, load from the dock, drive out and pay
  const speedUp = 1 + 0.6 * s.lv.dock;
  if (truck.state === 'arriving') { truck.z += 12 * dt; if (truck.z >= 6) { truck.z = 6; truck.state = 'loading'; truck.wait = 0; } }
  else if (truck.state === 'loading') {
    truck.wait += dt;
    if (truck.wait > 0.35 / speedUp && s.piles.dock > 0 && truck.load < truckCap()) {
      truck.wait = 0; s.piles.dock--; truck.load++; syncPile('dock');
      const m = item('chair', truck.cargo), i = truck.load - 1;
      m.position.set((i % 2 - 0.5) * 0.7, Math.floor(i / 8) * 0.72, -1.2 + ((i >> 1) % 4) * 0.75);
    }
    if (truck.load >= truckCap() || (truck.load > 0 && truck.wait > 4 / speedUp)) {
      const pay = truck.load * price(); s.coins += pay; s.earned += pay;
      pop('+' + pay, truck.g.position.clone()); truck.state = 'leaving'; hud(); syncUps(); save();
    }
  } else if (truck.state === 'leaving') {
    truck.z += 14 * dt;
    if (truck.z > 45) { truck.load = 0; while (truck.cargo.children.length) truck.cargo.remove(truck.cargo.children[0]); truck.state = 'away'; truck.wait = 0; }
  } else if (truck.state === 'away') { truck.wait += dt; if (truck.wait > 6 / speedUp) { truck.z = -45; truck.state = 'arriving'; } }
  truck.g.position.z = truck.z;
  s.truckLoad = truck.state === 'loading' ? truck.load : 0;

  // camera follows the player
  const far = camera.aspect < 1 ? 1.9 : 1.2;
  camera.position.lerp(P.clone().add(new THREE.Vector3(0, 12 * far, 9 * far)), 0.1);
  camera.lookAt(P.x, 0, P.z - 1);
  sun.position.set(P.x - 8, 20, P.z + 10); sun.target.position.set(P.x, 0, P.z);
}

function save() {
  s.px = player.g.position.x; s.pz = player.g.position.z;
  s.ground = groundLogs.map(m => [m.position.x, m.position.z]);
  // items riding a conveyor are saved as already arrived
  const st = { ...s, piles: { ...s.piles } };
  for (const b of belts) st.piles[b.to] += b.moving.length;
  localStorage.setItem(KEY, JSON.stringify(st));
}

function resize() { const sz = window.WW_MG_SIZE ? WW_MG_SIZE(renderer.domElement) : { w: innerWidth, h: innerHeight }; renderer.setSize(sz.w, sz.h); camera.aspect = sz.w / sz.h; camera.updateProjectionMatrix(); }
addEventListener('resize', resize); resize();
for (const k in piles) syncPile(k);
applyLevels(); syncUps(); hud();
camera.position.set(s.px, 12, s.pz + 9);
let last = performance.now();
renderer.setAnimationLoop(now => { update(Math.min(0.05, (now - last) / 1000)); last = now; renderer.render(scene, camera); });
setInterval(save, 2000);
addEventListener('pagehide', save);
addEventListener('visibilitychange', () => document.hidden && save());
