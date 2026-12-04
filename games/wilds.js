// Werewolf Wilds: 3D hunting game, stage 1. Rules live in wilds-core.js.
import * as THREE from './mobile/js/three.min.js';
import { WEAPONS, SPECIES, TROPHIES, hitZone, wound, rate, blankSave, applyHarvest, mergeSaves } from './wilds-core.js';

const WW = window.WW || null, PAD = window.WWPad || null;
const $ = id => document.getElementById(id);
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const HALF = 1000, WATER = 0;
// phones and tablets: touch controls, and a lighter scene so weaker GPUs keep up
const IS_TOUCH = matchMedia('(pointer: coarse)').matches || (navigator.maxTouchPoints > 0 && !matchMedia('(hover: hover)').matches);   // touchscreen laptops with a mouse stay in desktop mode
if (IS_TOUCH) document.body.classList.add('touch');

// ---------- saving: this device at once, plus Firestore under the friend code ----------
let save = blankSave(), saveKey = 'ww_wilds_guest', cloudReady = false, uid = null;
const readLocal = k => { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } };
function persist() {
  save.updatedAt = Date.now();
  try { localStorage.setItem(saveKey, JSON.stringify(save)); } catch (e) {}
  // never write to the cloud until the cloud copy has been read, or a failed load could overwrite it
  if (cloudReady) WW.writeSave('wilds', JSON.parse(JSON.stringify(save)));
}
save = mergeSaves(readLocal(saveKey), null);
async function onUser(user, code) {
  cloudReady = false; uid = user && code ? user.uid : null;
  if (!uid) { saveKey = 'ww_wilds_guest'; save = mergeSaves(readLocal(saveKey), null); applyLoaded(); return; }
  saveKey = 'ww_wilds_' + code;
  const guest = readLocal('ww_wilds_guest');
  save = mergeSaves(readLocal(saveKey), guest);
  try {
    const doc = await (await WW.mobileDoc('wilds')).get();
    if (doc.exists && doc.data().save) save = mergeSaves(save, JSON.parse(doc.data().save));
    cloudReady = true;
    try { localStorage.removeItem('ww_wilds_guest'); } catch (e) {}
    persist();
  } catch (e) { console.warn('wilds cloud load', e); toast('Could not reach your cloud save. Progress is kept on this device.'); }
  applyLoaded();
}

// ---------- renderer, sky, light ----------
const renderer = new THREE.WebGLRenderer({ canvas: $('gl'), antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, IS_TOUCH ? 1 : 1.5));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
const scene = new THREE.Scene();
scene.background = new THREE.Color(0xa9c6d8);
scene.fog = new THREE.Fog(0xa9c6d8, 90, 520);
const camera = new THREE.PerspectiveCamera(65, 1, 0.1, 900);
function resize() { renderer.setSize(innerWidth, innerHeight, false); camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); }
addEventListener('resize', resize); resize();
scene.add(new THREE.HemisphereLight(0xdcecff, 0x4a4030, 1.3));
const sun = new THREE.DirectionalLight(0xfff0d0, 2.2);
sun.castShadow = true; sun.shadow.mapSize.setScalar(IS_TOUCH ? 1024 : 2048);
Object.assign(sun.shadow.camera, { left: -50, right: 50, top: 50, bottom: -50, near: 1, far: 300 });
scene.add(sun, sun.target);

// ---------- terrain ----------
const hash = (x, z) => { const s = Math.sin(x * 127.1 + z * 311.7) * 43758.5453; return s - Math.floor(s); };
function noise(x, z) {
  const xi = Math.floor(x), zi = Math.floor(z), xf = x - xi, zf = z - zi;
  const u = xf * xf * (3 - 2 * xf), w = zf * zf * (3 - 2 * zf);
  const a = hash(xi, zi), b = hash(xi + 1, zi), c = hash(xi, zi + 1), d = hash(xi + 1, zi + 1);
  return a + (b - a) * u + (c - a) * w + (a - b - c + d) * u * w;
}
function height(x, z) {
  const h = (noise(x / 260, z / 260) - 0.3) * 46 + (noise(x / 80 + 9, z / 80) - 0.5) * 10 + (noise(x / 21, z / 21 + 5) - 0.5) * 1.6;
  const camp = clamp((260 - Math.hypot(x, z)) / 220, 0, 1);   // flat near camp, easing into the wild (always dry)
  return h * (1 - camp) + (3 + (noise(x / 40, z / 40) - 0.5) * 2) * camp;
}
let rs = 7; const rand = () => (rs = (rs * 16807) % 2147483647) / 2147483647;
function speckle(base, dots, rep) {
  const c = document.createElement('canvas'); c.width = c.height = 256;
  const g = c.getContext('2d'); g.fillStyle = base; g.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 5000; i++) { g.fillStyle = dots[i % dots.length]; g.fillRect(Math.random() * 256, Math.random() * 256, 1 + Math.random() * 2, 2 + Math.random() * 4); }
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(rep, rep); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}
{
  const g = new THREE.PlaneGeometry(HALF * 2, HALF * 2, 320, 320); g.rotateX(-Math.PI / 2);
  const p = g.attributes.position, col = new Float32Array(p.count * 3), c = new THREE.Color();
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), z = p.getZ(i), h = height(x, z); p.setY(i, h);
    c.set(h < WATER + 0.7 ? 0x9a8a62 : 0x6f8a45).lerp(new THREE.Color(0x7a6a45), noise(x / 45, z / 45) * 0.7);
    col.set([c.r, c.g, c.b], i * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3)); g.computeVertexNormals();
  const m = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ vertexColors: true, map: speckle('#d8d8d0', ['#ffffff', '#b5b5a0', '#8f9478', '#e8e0c0'], 320) }));
  m.receiveShadow = true; scene.add(m);
  const water = new THREE.Mesh(new THREE.PlaneGeometry(HALF * 2, HALF * 2).rotateX(-Math.PI / 2), new THREE.MeshPhongMaterial({ color: 0x356a7c, transparent: true, opacity: 0.82, shininess: 90 }));
  water.position.y = WATER; scene.add(water);
}

// ---------- trees, rocks, grass (instanced per 200 m chunk so off-screen chunks are skipped) ----------
const trunks = new Map();
const cell = (x, z) => Math.floor(x / 20) + ',' + Math.floor(z / 20);
{
  const mat = c => new THREE.MeshLambertMaterial({ color: c });
  const trunkG = new THREE.CylinderGeometry(0.16, 0.3, 4, 8).translate(0, 2, 0);
  const pineG = new THREE.ConeGeometry(1.9, 3.2, 10), leafG = new THREE.IcosahedronGeometry(2.1, 2);
  const rockG = new THREE.IcosahedronGeometry(1, 1), grassG = new THREE.ConeGeometry(0.025, 0.4, 3).translate(0, 0.27, 0);
  const barkM = mat(0x5b4332), pineM = mat(0x2f5a34), leafM = mat(0x587f35), rockM = mat(0x85857c), grassM = mat(0x869a48);
  const o = new THREE.Object3D();
  function instanced(geo, m, list, shadow) {
    if (!list.length) return;
    const im = new THREE.InstancedMesh(geo, m, list.length);
    list.forEach((t, i) => { o.position.set(t[0], t[1], t[2]); o.scale.set(t[3], t[4], t[3]); o.rotation.y = t[0] * 7; o.updateMatrix(); im.setMatrixAt(i, o.matrix); });
    im.castShadow = shadow; im.computeBoundingSphere(); scene.add(im);
  }
  for (let cx = -HALF; cx < HALF; cx += 200) for (let cz = -HALF; cz < HALF; cz += 200) {
    const trunk = [], pine = [], leaf = [], rock = [], grass = [];
    for (let i = 0; i < 300; i++) {
      const x = cx + rand() * 200, z = cz + rand() * 200, h = height(x, z), s = 0.7 + rand() * 0.8;
      if (h < WATER + 0.6 || Math.hypot(x, z) < 25 || noise(x / 110 + 3, z / 110) < 0.42) continue;   // clearings
      trunk.push([x, h - 0.2, z, s, s]);
      const k = cell(x, z); (trunks.get(k) || trunks.set(k, []).get(k)).push([x, z, 0.28 * s]);
      if (rand() < 0.65) for (let j = 0; j < 3; j++) pine.push([x, h + (3 + j * 1.5) * s, z, s * (1 - j * 0.24), s]);
      else leaf.push([x, h + 4.6 * s, z, s, s]);
    }
    for (let i = 0; i < 25; i++) { const x = cx + rand() * 200, z = cz + rand() * 200, s = 0.3 + rand() ** 3 * 2; rock.push([x, height(x, z), z, s, s * 0.6]); }
    for (let i = 0; i < (IS_TOUCH ? 300 : 900); i++) { const gx = cx + rand() * 200, gz = cz + rand() * 200; for (let j = 0; j < 5; j++) { const x = gx + rand() * 0.5, z = gz + rand() * 0.5, h = height(x, z), s = 0.6 + rand() * 0.7; if (h > WATER + 0.3) grass.push([x, h, z, s, s]); } }
    instanced(trunkG, barkM, trunk, true); instanced(pineG, pineM, pine, true); instanced(leafG, leafM, leaf, true);
    instanced(rockG, rockM, rock, true); instanced(grassG, grassM, grass, false);
  }
}

// ---------- smooth building blocks ----------
const lam = (c, extra) => new THREE.MeshLambertMaterial({ color: c, ...extra });
function part(parent, geo, mat, x = 0, y = 0, z = 0, sx = 1, sy = 1, sz = 1) {
  const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.scale.set(sx, sy, sz); m.castShadow = true; parent.add(m); return m;
}
const sphere = new THREE.SphereGeometry(1, 20, 14);
const capsule = (r, len) => new THREE.CapsuleGeometry(r, len, 6, 14);
function limb(parent, r, len, mat, x, y, z) {   // pivots at its top, so rotation swings it like a joint
  const j = new THREE.Group(); j.position.set(x, y, z); parent.add(j);
  part(j, capsule(r, Math.max(0.01, len - r * 2)), mat, 0, -len / 2, 0);
  return j;
}

// ---------- character creator ----------
const OPTS = {
  body:  ['Average', 'Slim', 'Heavy', 'Athletic'],
  face:  ['Oval', 'Round', 'Long', 'Square-jawed'],
  skin:  ['Light', 'Fair', 'Tan', 'Brown', 'Dark', 'Deep'],
  hair:  ['Short', 'Bald', 'Long', 'Ponytail', 'Curly'],
  hairColor: ['Brown', 'Black', 'Blonde', 'Red', 'Gray'],
  beard: ['None', 'Stubble', 'Mustache', 'Full beard'],
  jacket: ['Woodland camo', 'Blaze orange', 'Desert camo', 'Snow camo', 'Navy', 'Blaze camo'],
  pants: ['Brown', 'Woodland camo', 'Olive', 'Denim', 'Black'],
  hat:   ['Cap', 'None', 'Beanie', 'Wide brim'],
};
const LABELS = { body: 'Body', face: 'Face', skin: 'Skin tone', hair: 'Hair', hairColor: 'Hair color', beard: 'Facial hair', jacket: 'Jacket', pants: 'Pants', hat: 'Hat' };
const SKIN = [0xf1c9a8, 0xe3ac86, 0xc68a5e, 0x9a6440, 0x6f452c, 0x4a2e1f], HAIR = [0x5a3a22, 0x1c1612, 0xd9b668, 0x9c3f1d, 0x9a9a98];
const camoCache = {};
function cloth(name) {
  const camo = { 'Woodland camo': ['#4b5a33', ['#2f3b22', '#6e6440', '#1f2418']], 'Desert camo': ['#b59f74', ['#8d7650', '#d2c29a', '#6f5c3e']],
    'Snow camo': ['#e8eaea', ['#aab0b2', '#6d7478', '#ffffff']], 'Blaze camo': ['#f26a0a', ['#3a2c1a', '#c94f00', '#ff8a2a']] }[name];
  if (!camo) return lam({ 'Blaze orange': 0xff6a00, Navy: 0x23344f, Brown: 0x594430, Olive: 0x596037, Denim: 0x3d5a80, Black: 0x1d1f22 }[name]);
  if (!camoCache[name]) {
    const c = document.createElement('canvas'); c.width = c.height = 128;
    const g = c.getContext('2d'); g.fillStyle = camo[0]; g.fillRect(0, 0, 128, 128);
    for (let i = 0; i < 90; i++) { g.fillStyle = camo[1][i % 3]; g.beginPath(); g.ellipse(Math.random() * 128, Math.random() * 128, 4 + Math.random() * 12, 2 + Math.random() * 7, Math.random() * 3, 0, 7); g.fill(); }
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(2, 2); camoCache[name] = t;
  }
  return lam(0xffffff, { map: camoCache[name] });
}
const charPick = () => Object.fromEntries(Object.keys(OPTS).map(k => [k, OPTS[k].includes(save.char?.[k]) ? save.char[k] : OPTS[k][0]]));
// faces +z
function buildHunter(c) {
  const root = new THREE.Group();
  const w = { Average: 1, Slim: 0.86, Heavy: 1.22, Athletic: 1.08 }[c.body];
  const skin = lam(SKIN[OPTS.skin.indexOf(c.skin)]), hair = lam(HAIR[OPTS.hairColor.indexOf(c.hairColor)]);
  const jacket = cloth(c.jacket), pants = cloth(c.pants), boot = lam(0x33261a), dark = lam(0x16120f), steel = lam(0x2b2d30), wood = lam(0x6b4424);
  const legs = [-1, 1].map(s => { const j = limb(root, 0.095 * w, 0.9, pants, s * 0.11 * w, 0.95, 0); part(j, sphere, boot, 0, -0.9, 0.05, 0.095, 0.07, 0.15); return j; });
  part(root, sphere, pants, 0, 0.96, 0, 0.2 * w, 0.14, 0.15 * w);
  part(root, capsule(0.2, 0.32), jacket, 0, 1.24, 0, w * (c.body === 'Athletic' ? 1.12 : 1), 1, w * 0.74);
  part(root, sphere, jacket, 0, 1.43, 0, 0.3 * w, 0.12, 0.14 * w);   // shoulders
  part(root, capsule(0.17, 0.12), jacket, 0, 1.1, 0, w, 1, w * 0.72);          // waist
  const arms = [-1, 1].map(s => { const j = limb(root, 0.065 * w, 0.62, jacket, s * 0.27 * w, 1.47, 0); part(j, sphere, skin, 0, -0.65, 0, 0.05, 0.065, 0.05); j.rotation.z = s * 0.09; return j; });
  part(root, new THREE.CylinderGeometry(0.06, 0.07, 0.1, 14), skin, 0, 1.57, 0);
  const head = new THREE.Group(); head.position.y = 1.72; root.add(head);
  const f = { Oval: [1, 1, 1], Round: [1.12, 0.94, 1.05], Long: [0.93, 1.13, 0.97], 'Square-jawed': [1.04, 1, 1] }[c.face];
  part(head, sphere, skin, 0, 0, 0, 0.125 * f[0], 0.15 * f[1], 0.13 * f[2]);
  if (c.face === 'Square-jawed') part(head, capsule(0.045, 0.11), skin, 0, -0.085, 0.02, 1, 1, 1).rotation.z = Math.PI / 2;
  for (const s of [-1, 1]) {
    part(head, sphere, lam(0xffffff), s * 0.045, 0.02, 0.113 * f[2], 0.022, 0.014, 0.012);
    part(head, sphere, dark, s * 0.045, 0.02, 0.124 * f[2], 0.009, 0.009, 0.005);
    part(head, sphere, hair, s * 0.047, 0.055, 0.118 * f[2], 0.032, 0.007, 0.01);
    part(head, sphere, skin, s * 0.125 * f[0], 0, 0, 0.018, 0.035, 0.022);
  }
  part(head, sphere, skin, 0, -0.015, 0.128 * f[2], 0.022, 0.036, 0.026);
  part(head, sphere, lam(0x8d4a44), 0, -0.07, 0.113 * f[2], 0.035, 0.008, 0.01);
  if (c.hair !== 'Bald') {
    const top = new THREE.SphereGeometry(1, 20, 12, 0, Math.PI * 2, 0, Math.PI * 0.42);
    const cap = part(head, top, hair, 0, 0.008, -0.006, 0.135 * f[0], 0.162 * f[1], 0.142 * f[2]); cap.rotation.x = -0.2;
    part(head, sphere, hair, 0, 0.01, -0.045, 0.125 * f[0], 0.125, 0.1);
    if (c.hair === 'Long') part(head, capsule(0.09, 0.17), hair, 0, -0.09, -0.075, 1.3, 1, 0.65);
    if (c.hair === 'Ponytail') part(head, capsule(0.04, 0.22), hair, 0, -0.07, -0.16).rotation.x = 0.35;
    if (c.hair === 'Curly') for (let i = 0; i < 46; i++) { const a = i * 2.4, y = 1 - (i / 46) * 1.1, r = Math.sqrt(1 - y * y), z = Math.sin(a) * r; if (z < 0.55 || y > 0.6) part(head, sphere, hair, Math.cos(a) * r * 0.128, y * 0.15, z * 0.135, 0.036, 0.036, 0.036); }
  }
  if (c.beard === 'Stubble') part(head, new THREE.SphereGeometry(1, 20, 10, 0, Math.PI * 2, Math.PI * 0.68, Math.PI * 0.32), lam(HAIR[OPTS.hairColor.indexOf(c.hairColor)], { transparent: true, opacity: 0.45 }), 0, 0, 0.002, 0.128 * f[0], 0.153 * f[1], 0.133 * f[2]);
  if (c.beard === 'Mustache' || c.beard === 'Full beard') part(head, capsule(0.012, 0.055), hair, 0, -0.05, 0.128 * f[2]).rotation.z = Math.PI / 2;
  if (c.beard === 'Full beard') part(head, sphere, hair, 0, -0.115, 0.05, 0.095 * f[0], 0.07, 0.085);
  const hatM = cloth(c.jacket);
  if (c.hat === 'Cap' || c.hat === 'Beanie') part(head, new THREE.SphereGeometry(1, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2), hatM, 0, 0.065, -0.005, 0.14 * f[0], c.hat === 'Beanie' ? 0.15 : 0.105, 0.148 * f[2]);
  if (c.hat === 'Cap') part(head, new THREE.CylinderGeometry(0.075, 0.075, 0.012, 18), hatM, 0, 0.075, 0.15, 1, 1, 1.15);
  if (c.hat === 'Wide brim') { part(head, new THREE.CylinderGeometry(0.25, 0.25, 0.014, 24), hatM, 0, 0.095, 0); part(head, new THREE.CylinderGeometry(0.11, 0.135, 0.11, 20), hatM, 0, 0.15, 0); }
  const gun = new THREE.Group(); gun.position.set(0.16, 1.2, 0.24); gun.rotation.set(-0.25, -0.5, 0); root.add(gun);
  part(gun, capsule(0.035, 0.28), wood, 0, -0.02, -0.18).rotation.x = Math.PI / 2;
  const barrel = part(gun, new THREE.CylinderGeometry(0.018, 0.018, 0.72, 10), steel, 0, 0.01, 0.33); barrel.rotation.x = Math.PI / 2;
  root.userData = { legs, arms };
  return root;
}

// ---------- animals (face +x, matching the hit zones) ----------
function buildDeer(buck) {
  const g = new THREE.Group(), fur = lam(0x8d6039), pale = lam(0xd8c3a0), dark = lam(0x241a12), bone = lam(0xcfbc90);
  part(g, capsule(0.27, 0.72), fur, 0, 1.0, 0).rotation.z = Math.PI / 2;
  part(g, sphere, pale, -0.05, 0.85, 0, 0.52, 0.17, 0.23);
  part(g, capsule(0.12, 0.42), fur, 0.66, 1.3, 0).rotation.z = -0.6;
  const head = new THREE.Group(); head.position.set(0.86, 1.55, 0); g.add(head);
  part(head, sphere, fur, 0, 0, 0, 0.15, 0.12, 0.11);
  part(head, capsule(0.065, 0.13), fur, 0.14, -0.035, 0).rotation.z = Math.PI / 2 - 0.25;
  part(head, sphere, dark, 0.27, -0.07, 0, 0.045, 0.04, 0.045);
  for (const s of [-1, 1]) {
    part(head, sphere, dark, 0.08, 0.035, s * 0.095, 0.022, 0.022, 0.012);
    part(head, sphere, fur, -0.07, 0.13, s * 0.11, 0.035, 0.11, 0.06).rotation.x = s * 0.7;
    if (buck) {
      const beam = limb(head, 0.018, 0.42, bone, -0.01, 0.09, s * 0.05); beam.rotation.set(Math.PI - s * 0.6, 0, -0.1);
      for (let i = 1; i < 4; i++) limb(beam, 0.011, 0.17 - i * 0.025, bone, 0, -i * 0.11, 0).rotation.z = 2.4;
    }
  }
  part(g, sphere, pale, -0.66, 1.08, 0, 0.09, 0.14, 0.09);
  const legs = [[0.42, 0.14], [-0.42, -0.14], [0.42, -0.14], [-0.42, 0.14]].map(([x, z]) => { const j = limb(g, 0.055, 0.85, fur, x, 0.86, z); part(j, sphere, dark, 0.01, -0.84, 0, 0.055, 0.045, 0.045); return j; });
  g.userData = { legs, head };
  return g;
}
function buildTurkey() {
  const g = new THREE.Group(), feather = lam(0x2f2118), sheen = lam(0x6b4423), skin = lam(0x8fa6c0), red = lam(0xb4342a), leg = lam(0xc98c6a);
  part(g, sphere, feather, -0.03, 0.45, 0, 0.3, 0.22, 0.2);
  for (const s of [-1, 1]) part(g, sphere, sheen, -0.07, 0.47, s * 0.16, 0.23, 0.14, 0.07);
  for (let i = -3; i <= 3; i++) { const t = part(g, sphere, i % 2 ? sheen : feather, -0.35, 0.5, i * 0.035, 0.17, 0.02, 0.045); t.rotation.set(i * 0.1, -i * 0.22, -0.4); }
  part(g, capsule(0.045, 0.2), skin, 0.25, 0.63, 0).rotation.z = -0.4;
  const head = new THREE.Group(); head.position.set(0.31, 0.78, 0); g.add(head);
  part(head, sphere, skin, 0, 0, 0, 0.065, 0.055, 0.05);
  part(head, new THREE.ConeGeometry(0.022, 0.08, 8), leg, 0.085, -0.005, 0).rotation.z = -Math.PI / 2;
  part(head, sphere, red, 0.045, -0.07, 0, 0.022, 0.055, 0.018);
  const legs = [-1, 1].map(s => { const j = limb(g, 0.018, 0.28, leg, 0, 0.29, s * 0.09); part(j, sphere, leg, 0.04, -0.28, 0, 0.07, 0.012, 0.045); return j; });
  g.userData = { legs, head };
  return g;
}

// ---------- animal life ----------
const animals = [];
function dryspot(near, min, max) {
  for (let i = 0; i < 60; i++) {
    const a = Math.random() * 7, r = min + Math.random() * (max - min);
    const x = clamp(near.x + Math.cos(a) * r, -HALF + 20, HALF - 20), z = clamp(near.z + Math.sin(a) * r, -HALF + 20, HALF - 20);
    if (height(x, z) > WATER + 0.8) return V(x, height(x, z), z);
  }
  return near.lengthSq() ? dryspot(V(), 60, 250) : V(0, height(0, 150), 150);   // never on top of the camp
}
function spawn(species, at) {
  const [lo, hi] = SPECIES[species].weight, weight = lo + Math.random() * (hi - lo);
  const buck = species === 'deer' && Math.random() < 0.65;
  const mesh = species === 'deer' ? buildDeer(buck) : buildTurkey();
  const a = { species, weight, mesh, state: 'graze', timer: Math.random() * 5, dir: Math.random() * 7, shots: 0, bleed: Infinity, ran: 0, drip: 0, step: 0, phase: 0, buck };
  mesh.position.copy(at); mesh.rotation.y = a.dir; scene.add(mesh); animals.push(a);
  return a;
}
function populate() {
  for (let i = 0; i < 26; i++) { const c = dryspot(V(), 70, 850); for (let j = 0; j < 1 + (i % 3); j++) spawn('deer', dryspot(c, 2, 14)); }
  for (let i = 0; i < 14; i++) { const c = dryspot(V(), 60, 800); for (let j = 0; j < 3; j++) spawn('turkey', dryspot(c, 1, 8)); }
  spawn('deer', dryspot(V(), 70, 110)); for (let i = 0; i < 3; i++) spawn('turkey', dryspot(V(), 45, 70));   // something close to camp
}
const marks = [];   // tracks and blood
const trackG = new THREE.CircleGeometry(0.06, 8).rotateX(-Math.PI / 2), trackM = lam(0x2b2013), bloodM = new THREE.MeshBasicMaterial({ color: 0x9d1010 });
function mark(pos, blood) {
  const m = new THREE.Mesh(trackG, blood ? bloodM : trackM);
  m.position.set(pos.x + Math.random() * 0.3 - 0.15, height(pos.x, pos.z) + 0.05, pos.z + Math.random() * 0.3 - 0.15);
  m.scale.setScalar(blood ? 1.3 + Math.random() : 1);
  scene.add(m); marks.push(m);
  if (marks.length > 900) scene.remove(marks.shift());
}
function die(a) { a.state = 'dead'; a.mesh.rotation.x = Math.PI / 2 * 0.95; a.mesh.position.y += 0.2; }
function flee(a, from) { if (a.state === 'dead') return; a.state = 'flee'; a.timer = 7 + Math.random() * 5; a.dir = Math.atan2(-(a.mesh.position.z - from.z), a.mesh.position.x - from.x) + (Math.random() - 0.5); }
function updateAnimal(a, dt) {
  const p = a.mesh.position, far = p.distanceTo(hunter.pos);
  a.mesh.visible = far < 480;
  if (a.state === 'dead' || (far > 400 && a.bleed === Infinity)) return;
  const s = SPECIES[a.species];
  if (a.bleed !== Infinity) {
    a.bleed -= dt; a.drip -= dt;
    if (a.drip <= 0) { mark(p, true); a.drip = a.state === 'flee' ? 0.15 : 1.2; }
    if (a.bleed <= 0) return die(a);
  }
  const noiseR = s.hear * hunter.noise, seeR = s.see * (hunter.crouch ? 0.45 : 1);
  const facing = Math.cos(a.dir - Math.atan2(-(hunter.pos.z - p.z), hunter.pos.x - p.x));
  if (a.state !== 'flee' && (far < noiseR || (far < seeR && facing > 0.4 && hunter.moving) || far < 8)) flee(a, hunter.pos);
  a.timer -= dt;
  let speed = 0;
  if (a.state === 'flee') { speed = s.run * (a.bleed !== Infinity ? 0.65 : 1); if (a.timer <= 0) { a.state = 'graze'; a.timer = 4; } }
  else {
    if (a.timer <= 0) { a.state = a.state === 'walk' ? 'graze' : 'walk'; a.timer = 3 + Math.random() * 7; a.dir += (Math.random() - 0.5) * 2.5; }
    if (a.state === 'walk') speed = s.walk;
  }
  if (speed) {
    const nx = p.x + Math.cos(a.dir) * speed * dt, nz = p.z - Math.sin(a.dir) * speed * dt;
    if (height(nx, nz) < WATER + 0.4 || Math.abs(nx) > HALF - 15 || Math.abs(nz) > HALF - 15) a.dir += 2.2;
    else {
      p.x = nx; p.z = nz; if (a.bleed !== Infinity) a.ran += speed * dt;
      a.step += speed * dt; if (a.step > 1.4 && a.species === 'deer') { a.step = 0; mark(p, false); }
    }
  }
  p.y = height(p.x, p.z); a.mesh.rotation.y = a.dir;
  a.phase += dt * speed * (a.species === 'deer' ? 2.2 : 6);
  a.mesh.userData.legs.forEach((l, i) => { l.rotation.z = speed ? Math.sin(a.phase + (i % 2) * Math.PI) * (a.state === 'flee' ? 0.7 : 0.35) : 0; });
  const head = a.mesh.userData.head;                 // lower the head to feed
  const feeding = a.state === 'graze' && a.bleed === Infinity;
  head.rotation.z += ((feeding ? -0.9 : 0) - head.rotation.z) * Math.min(1, dt * 3);
}

// ---------- hunter ----------
const hunter = { pos: V(0, 3, 0), yaw: 0, pitch: -0.08, crouch: false, aim: false, noise: 0, moving: false, weapon: 'rifle', ammo: { rifle: 4, shotgun: 2 }, cool: 0, reloading: 0, mesh: null, phase: 0, recoil: 0 };
function setHunterMesh() { if (hunter.mesh) scene.remove(hunter.mesh); hunter.mesh = buildHunter(charPick()); scene.add(hunter.mesh); }
function blocked(x, z) {
  for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const t of trunks.get(cell(x + i * 20, z + j * 20)) || []) if (Math.hypot(x - t[0], z - t[1]) < t[2] + 0.28) return true;
  return false;
}

// ---------- sound ----------
let ac;
function bang(loud) {
  try {
    ac = ac || new AudioContext(); ac.resume();
    const n = Math.floor(ac.sampleRate * 0.6), buf = ac.createBuffer(1, n, ac.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * Math.exp(-i / (ac.sampleRate * 0.08));
    const src = ac.createBufferSource(), f = ac.createBiquadFilter(), g = ac.createGain();
    src.buffer = buf; f.type = 'lowpass'; f.frequency.value = loud ? 1800 : 5000; g.gain.value = loud ? 0.7 : 0.15;
    src.connect(f).connect(g).connect(ac.destination); src.start();
  } catch (e) {}
}

// ---------- shooting ----------
function lookDir() { const c = Math.cos(hunter.pitch); return V(Math.sin(hunter.yaw) * c, Math.sin(hunter.pitch), Math.cos(hunter.yaw) * c); }
// distance at which the ground or a trunk stops the shot
function obstacle(o, d, max) {
  for (let t = 1; t < max; t += 0.4) {
    const x = o.x + d.x * t, y = o.y + d.y * t, z = o.z + d.z * t;
    const g = height(x, z);
    if (y < g) return t;
    if (y < g + 4) for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const tr of trunks.get(cell(x + i * 2, z + j * 2)) || []) if (Math.hypot(x - tr[0], z - tr[1]) < tr[2]) return t;
  }
  return max;
}
function shoot() {
  const w = WEAPONS[hunter.weapon];
  if (hunter.cool > 0 || hunter.reloading > 0) return;
  if (hunter.ammo[hunter.weapon] <= 0) return reload();
  hunter.ammo[hunter.weapon]--; hunter.cool = w.cycle; hunter.recoil = 1;
  bang(true); PAD?.rumble(0.9, 0.5, 220);
  const o = camera.position.clone(), aim = lookDir(), hits = new Map();
  const sway = (hunter.aim ? 0 : 0.012) + (hunter.moving ? 0.015 : 0);
  const base = aim.clone().add(V(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(sway)).normalize();
  for (let i = 0; i < w.pellets; i++) {
    const d = base.clone().add(V(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(w.spread * 2)).normalize();
    let best = null;
    for (const a of animals) {
      if (a.state === 'dead') continue;
      const rel = o.clone().sub(a.mesh.position), dist = rel.length();
      if (dist > w.range || d.dot(rel) > 0) continue;
      const axis = V(0, 1, 0), lo = rel.applyAxisAngle(axis, -a.dir), ld = d.clone().applyAxisAngle(axis, -a.dir);
      const h = hitZone(a.species, [lo.x, lo.y, lo.z], [ld.x, ld.y, ld.z]);
      if (h && h.t <= w.range && (!best || h.t < best.t)) best = { a, ...h };
    }
    if (best && obstacle(o, d, best.t) >= best.t - 0.5) {
      const rec = hits.get(best.a) || { zones: [], dist: best.t };
      rec.zones.push(best.zone); hits.set(best.a, rec);
    }
  }
  for (const [a, rec] of hits) {
    const zone = ['vitals', 'head', 'neck', 'body', 'leg'].find(z => rec.zones.includes(z));
    const r = wound(a.species, hunter.weapon, zone, rec.zones.length);
    a.shots++; a.zone = zone; a.weapon = hunter.weapon; a.distance = rec.dist; a.unaware = a.shots === 1 ? a.state !== 'flee' : a.unaware;
    mark(a.mesh.position, true);
    if (r.kill) { die(a); toast('It dropped. Walk up and harvest it.'); }
    else { a.bleed = Math.min(a.bleed, r.bleed); flee(a, hunter.pos); toast(a.bleed === Infinity ? 'Only a graze. It got away.' : 'Hit! Follow the blood trail.'); }
  }
  for (const a of animals) if (!hits.has(a) && a.mesh.position.distanceTo(hunter.pos) < 180) flee(a, hunter.pos);
}
function reload() {
  const w = WEAPONS[hunter.weapon];
  if (hunter.reloading > 0 || hunter.ammo[hunter.weapon] >= w.mag) return;
  hunter.reloading = w.reload; bang(false);
}
function swap() { hunter.weapon = hunter.weapon === 'rifle' ? 'shotgun' : 'rifle'; hunter.reloading = 0; toast(WEAPONS[hunter.weapon].name); }
const nearCarcass = () => animals.find(a => a.state === 'dead' && a.mesh.position.distanceTo(hunter.pos) < 2.8);
function harvest(a) {
  const right = SPECIES[a.species].weapon === a.weapon;
  const r = rate(a.species, a.weight, right, a.shots, a.zone);
  const h = { species: a.species, rightWeapon: right, shots: a.shots, zone: a.zone, distance: a.distance, medal: r.medal, score: r.score, unaware: a.unaware, wounded: a.ran > 0, ran: a.ran };
  const fresh = applyHarvest(save, h);
  persist();
  scene.remove(a.mesh); animals.splice(animals.indexOf(a), 1);
  spawn(a.species, dryspot(hunter.pos, 200, 600));
  const name = a.species === 'deer' ? (a.buck ? 'Whitetail buck' : 'Whitetail doe') : SPECIES.turkey.name;
  const spot = { vitals: [62, 52], head: [92, 22], neck: [80, 36], body: [45, 55], leg: [62, 88] }[a.zone];
  openMenu(`<h2>${name}: ${r.medal}</h2>
    <svg viewBox="0 0 120 100" width="240" role="img" aria-label="Shot placement: ${a.zone}"><g fill="#8d6039"><ellipse cx="52" cy="55" rx="34" ry="19"/><path d="M72 48 90 18 100 24 84 60z"/><ellipse cx="97" cy="21" rx="12" ry="8"/><path d="M28 65h6v30h-6zM42 68h6v27h-6zM62 68h6v27h-6zM74 64h6v31h-6z"/></g><circle cx="${spot[0]}" cy="${spot[1]}" r="5" fill="#ff2d2d" stroke="#fff"/></svg>
    <table><tr><td>Hit</td><td>${a.zone}</td></tr><tr><td>Weapon</td><td>${WEAPONS[a.weapon].name} ${right ? '✅ correct' : '❌ wrong for this animal'}</td></tr>
    <tr><td>Distance</td><td>${Math.round(a.distance)} m</td></tr><tr><td>Shots</td><td>${a.shots}</td></tr><tr><td>Weight</td><td>${Math.round(a.weight)} kg</td></tr><tr><td>Score</td><td>${r.score} / 100</td></tr></table>
    ${fresh.map(id => `<p>🏆 <b>${TROPHIES.find(t => t[0] === id)[1]}</b> earned</p>`).join('')}
    <div class="row"><button class="main" data-do="play">Keep hunting</button></div>`);
}

// ---------- menus ----------
let paused = true, creating = false, toastT = 0;
function toast(msg) { $('toast').textContent = msg; toastT = 4; }
function openMenu(html, side) {
  paused = true; $('ov').style.display = 'flex'; $('ov').className = side ? 'left' : ''; $('box').innerHTML = html;
  if (document.pointerLockElement) document.exitPointerLock();
  $('box').querySelector('button,select')?.focus({ preventScroll: true });
  $('box').scrollTop = 0; $('toast').textContent = '';
}
function play() {
  creating = false; paused = false; $('ov').style.display = 'none'; document.activeElement?.blur();
  if (!IS_TOUCH) try { $('gl').requestPointerLock()?.catch?.(() => {}); } catch (e) {}
}
let started = false;
function mainMenu() {
  creating = false;
  const who = uid ? `Signed in. Friend code <b>${WW.friendCode}</b>: progress follows you.` : 'Not signed in: progress is saved on this device only.';
  openMenu(`<h1>🐺 Werewolf Wilds</h1><div class="muted">${who}</div>
    <div class="row"><button class="main" data-do="play">${started ? 'Resume' : 'Start hunting'}</button><button data-do="char">My hunter</button><button data-do="trophies">Trophies</button>${WW && !uid ? '<button data-do="signin">Sign in with Google</button>' : ''}</div>
    <p class="muted"><b>Keyboard and mouse:</b> WASD move · Shift run · C crouch · right mouse aim · left mouse shoot · R reload · Q change weapon · E harvest · Esc menu<br>
    ${IS_TOUCH ? '<b>Touch:</b> left stick moves · drag anywhere else to look · FIRE, AIM, RELOAD, RUN, CROUCH and WEAPON buttons on the right · HARVEST shows up next to a downed animal · ☰ menu<br>' : ''}<b>Controller:</b> sticks move and look · L3 run · ○/B crouch · L2/LT aim · R2/RT shoot · □/X reload · △/Y change weapon · ✕/A harvest · Options/Menu pause. Press a button once so the browser sees it.<br>
    Rifle for deer, shotgun for turkey. Move slowly and crouch to get close.</p>`);
}
function charMenu() {
  creating = true; const c = charPick();
  openMenu(`<h2>My hunter</h2>${Object.keys(OPTS).map(k => `<label>${LABELS[k]}<select data-k="${k}">${OPTS[k].map(v => `<option${c[k] === v ? ' selected' : ''}>${v}</option>`).join('')}</select></label>`).join('')}
    <div class="row"><button class="main" data-do="menu">Done</button></div>`, true);
}
function trophyMenu() {
  openMenu(`<h2>Trophies (${Object.keys(save.trophies).length}/${TROPHIES.length})</h2><table>${TROPHIES.map(([id, n, how]) => `<tr><td>${save.trophies[id] ? '🏆' : '🔒'}</td><td><b>${n}</b><br><span class="muted">${how}${id === 'turkey' ? ` (${Math.min(10, save.harvests.turkey)}/10)` : ''}</span></td></tr>`).join('')}</table>
    <p class="muted">Deer harvested: ${save.harvests.deer} · Turkeys: ${save.harvests.turkey}</p><div class="row"><button class="main" data-do="menu">Back</button></div>`);
}
$('box').addEventListener('click', e => {
  const act = e.target.dataset.do;
  if (act === 'play') { started = true; play(); }
  else if (act === 'char') charMenu();
  else if (act === 'trophies') trophyMenu();
  else if (act === 'menu') mainMenu();
  else if (act === 'signin') WW.signIn();
});
$('box').addEventListener('change', e => { const k = e.target.dataset.k; if (!k) return; save.char = { ...charPick(), [k]: e.target.value }; setHunterMesh(); persist(); });
function applyLoaded() {
  if (!hunter.mesh) return;
  if (!started && save.pos) hunter.pos.set(save.pos.x, height(save.pos.x, save.pos.z), save.pos.z);
  setHunterMesh(); if (paused && !creating && !$('box').querySelector('svg')) mainMenu();
}

// ---------- input ----------
const keys = {}; let mouseAim = false;
addEventListener('keydown', e => {
  if (e.code === 'Escape') { if (!paused) mainMenu(); return; }
  if (paused) return;
  keys[e.code] = true;
  if (e.code === 'KeyR') reload();
  if (e.code === 'KeyQ') swap();
  if (e.code === 'KeyC') hunter.crouch = !hunter.crouch;
  if (e.code === 'KeyE') { const a = nearCarcass(); if (a) harvest(a); }
});
addEventListener('keyup', e => { keys[e.code] = false; });
addEventListener('blur', () => { for (const k in keys) keys[k] = false; mouseAim = false; });
$('gl').addEventListener('mousedown', e => {
  if (paused) return;
  if (!document.pointerLockElement) { try { $('gl').requestPointerLock()?.catch?.(() => {}); } catch (err) {} return; }
  if (e.button === 0) shoot(); if (e.button === 2) mouseAim = true;
});
addEventListener('mouseup', e => { if (e.button === 2) mouseAim = false; });
addEventListener('contextmenu', e => e.preventDefault());
addEventListener('mousemove', e => { if (paused || !document.pointerLockElement) return; look(e.movementX * 0.0023, e.movementY * 0.0023); });
document.addEventListener('pointerlockchange', () => { if (!document.pointerLockElement && !paused) mainMenu(); });
function look(dx, dy) { const k = hunter.aim ? 1 / WEAPONS[hunter.weapon].zoom : 1; hunter.yaw -= dx * k; hunter.pitch = clamp(hunter.pitch - dy * k, -1.1, 0.9); }

// ---------- touch: joystick, drag to look, buttons ----------
const touch = { x: 0, y: 0, aim: false, run: false, lookId: -1, lx: 0, ly: 0 };
if (IS_TOUCH) {
  const stick = $('stick'), knob = stick.querySelector('i');
  let stickId = -1;
  const stickMove = e => {
    const r = stick.getBoundingClientRect(), R = r.width / 2;
    let dx = (e.clientX - r.left - R) / R, dy = (e.clientY - r.top - R) / R;
    const len = Math.hypot(dx, dy); if (len > 1) { dx /= len; dy /= len; }
    touch.x = dx; touch.y = -dy; knob.style.transform = `translate(${dx * R * 0.6}px,${dy * R * 0.6}px)`;
  };
  stick.addEventListener('pointerdown', e => { e.preventDefault(); stickId = e.pointerId; stick.setPointerCapture(e.pointerId); stickMove(e); });
  stick.addEventListener('pointermove', e => { if (e.pointerId === stickId) stickMove(e); });
  const stickEnd = e => { if (e.pointerId !== stickId) return; stickId = -1; touch.x = touch.y = 0; knob.style.transform = ''; };
  stick.addEventListener('pointerup', stickEnd); stick.addEventListener('pointercancel', stickEnd);

  const gl = $('gl');
  gl.addEventListener('pointerdown', e => { if (e.pointerType === 'mouse' || touch.lookId !== -1) return; touch.lookId = e.pointerId; touch.lx = e.clientX; touch.ly = e.clientY; });
  gl.addEventListener('pointermove', e => {
    if (e.pointerId !== touch.lookId || paused) return;
    look((e.clientX - touch.lx) * 0.006, (e.clientY - touch.ly) * 0.006); touch.lx = e.clientX; touch.ly = e.clientY;
  });
  const lookEnd = e => { if (e.pointerId === touch.lookId) touch.lookId = -1; };
  gl.addEventListener('pointerup', lookEnd); gl.addEventListener('pointercancel', lookEnd);

  $('touch').addEventListener('pointerdown', e => {
    const b = e.target.closest('button'); if (!b) return;
    e.preventDefault(); if (paused) return;
    const t = b.dataset.t;
    if (t === 'shoot') shoot();
    else if (t === 'aim') touch.aim = !touch.aim;
    else if (t === 'reload') reload();
    else if (t === 'swap') swap();
    else if (t === 'crouch') hunter.crouch = !hunter.crouch;
    else if (t === 'run') touch.run = !touch.run;
    else if (t === 'harvest') { const a = nearCarcass(); if (a) harvest(a); }
    else if (t === 'menu') mainMenu();
  });
}

let padFire = false;
function padInput(dt) {
  if (!PAD) return null;
  PAD.poll(); const s = PAD.state(); if (!s) return null;
  if (paused) {
    // d-pad moves between buttons and lists; left/right changes a list; A / cross selects
    const items = [...$('box').querySelectorAll('button,select')], i = items.indexOf(document.activeElement);
    if (PAD.pressed('down')) items[(i + 1) % items.length]?.focus();
    if (PAD.pressed('up')) items[(i - 1 + items.length) % items.length]?.focus();
    const el = document.activeElement;
    if (el?.tagName === 'SELECT' && (PAD.pressed('left') || PAD.pressed('right'))) {
      el.selectedIndex = (el.selectedIndex + (PAD.pressed('right') ? 1 : el.length - 1)) % el.length; el.dispatchEvent(new Event('change', { bubbles: true }));
    } else if (el?.tagName === 'BUTTON') { if (PAD.pressed('right')) items[(i + 1) % items.length]?.focus(); if (PAD.pressed('left')) items[(i - 1 + items.length) % items.length]?.focus(); }
    if (PAD.pressed('cross') && items.includes(el)) el.click();
    return null;
  }
  if (PAD.pressed('options')) { mainMenu(); return null; }
  look(s.rx * 2.4 * dt, s.ry * 1.8 * dt);
  if (s.r2 > 0.5 && !padFire) shoot(); padFire = s.r2 > 0.5;
  if (PAD.pressed('square')) reload();
  if (PAD.pressed('triangle')) swap();
  if (PAD.pressed('circle')) hunter.crouch = !hunter.crouch;
  if (PAD.pressed('cross')) { const a = nearCarcass(); if (a) harvest(a); }
  return s;
}

// ---------- map ----------
const mapBase = document.createElement('canvas'); mapBase.width = mapBase.height = 400;
{
  const g = mapBase.getContext('2d');
  for (let i = 0; i < 100; i++) for (let j = 0; j < 100; j++) {
    const x = -HALF + i * 20 + 10, z = -HALF + j * 20 + 10;
    g.fillStyle = height(x, z) < WATER ? '#39687a' : noise(x / 110 + 3, z / 110) < 0.42 ? '#8a9a58' : '#3f6038';
    g.fillRect(i * 4, j * 4, 4, 4);
  }
}
function drawMap() {
  const g = $('map').getContext('2d'), px = (hunter.pos.x + HALF) / 5, pz = (hunter.pos.z + HALF) / 5;
  g.fillStyle = '#1d2b1d'; g.fillRect(0, 0, 260, 260);
  g.drawImage(mapBase, 130 - px * 2, 130 - pz * 2, 800, 800);
  const camp = [clamp(130 - hunter.pos.x * 0.4, 20, 240), clamp(130 - hunter.pos.z * 0.4, 20, 240)];
  g.font = '18px system-ui'; g.fillText('⛺', camp[0] - 9, camp[1] + 6);
  g.save(); g.translate(130, 130); g.rotate(Math.PI - hunter.yaw); g.fillStyle = '#ffb02e'; g.beginPath(); g.moveTo(0, -11); g.lineTo(7, 8); g.lineTo(-7, 8); g.fill(); g.restore();
}

// ---------- main loop ----------
let last = performance.now(), mapT = 0, saveT = 0;
function step(dt) {
  const s = padInput(dt);
  if (!paused) {
    let f = (keys.KeyW ? 1 : 0) - (keys.KeyS ? 1 : 0), r = (keys.KeyD ? 1 : 0) - (keys.KeyA ? 1 : 0);
    if (touch.x || touch.y) { f = touch.y; r = touch.x; }
    if (s) { if (s.ly) f = -s.ly; if (s.lx) r = s.lx; }
    hunter.aim = mouseAim || touch.aim || !!(s && s.l2 > 0.4);
    const run = (keys.ShiftLeft || keys.ShiftRight || touch.run || s?.held('l3')) && !hunter.aim;
    if (run) hunter.crouch = false;
    const len = Math.hypot(f, r), speed = hunter.crouch ? 1.4 : run ? 6.5 : 3;
    hunter.moving = len > 0.15;
    if (hunter.moving) {
      const k = speed * dt * Math.min(1, len) / len, sy = Math.sin(hunter.yaw), cy = Math.cos(hunter.yaw);
      const nx = clamp(hunter.pos.x + (sy * f - cy * r) * k, -HALF + 5, HALF - 5), nz = clamp(hunter.pos.z + (cy * f + sy * r) * k, -HALF + 5, HALF - 5);
      if (height(nx, hunter.pos.z) > WATER - 0.7 && !blocked(nx, hunter.pos.z)) hunter.pos.x = nx;
      if (height(hunter.pos.x, nz) > WATER - 0.7 && !blocked(hunter.pos.x, nz)) hunter.pos.z = nz;
      hunter.phase += dt * speed * 2.4;
    }
    hunter.noise = !hunter.moving ? 0.08 : hunter.crouch ? 0.22 : run ? 1.2 : 0.65;
    hunter.cool -= dt;
    if (hunter.reloading > 0 && (hunter.reloading -= dt) <= 0) hunter.ammo[hunter.weapon] = WEAPONS[hunter.weapon].mag;
    for (const a of animals) updateAnimal(a, dt);
    if ((saveT += dt) > 20) { saveT = 0; save.pos = { x: Math.round(hunter.pos.x), z: Math.round(hunter.pos.z) }; persist(); }
  }
  hunter.pos.y = height(hunter.pos.x, hunter.pos.z);
  const m = hunter.mesh, swing = hunter.moving && !paused ? Math.sin(hunter.phase) * 0.55 : 0;
  m.position.copy(hunter.pos); m.rotation.y = creating ? 0.35 : hunter.yaw; m.position.y -= hunter.crouch ? 0.35 : 0;
  m.userData.legs[0].rotation.x = swing; m.userData.legs[1].rotation.x = -swing;
  m.userData.arms[0].rotation.x = creating ? 0 : -0.9; m.userData.arms[1].rotation.x = creating ? 0 : -0.55;
  hunter.recoil = Math.max(0, hunter.recoil - dt * 5);

  const eye = hunter.pos.y + (hunter.crouch ? 1.15 : 1.65), d = lookDir();
  let fov = 65;
  if (creating) {                       // look at the front of the hunter, shifted so the panel does not cover them
    const fwd = V(Math.sin(0.35), 0, Math.cos(0.35)), side = V(fwd.z, 0, -fwd.x);
    camera.position.copy(hunter.pos).addScaledVector(fwd, 2.6).addScaledVector(side, -0.55); camera.position.y += 1.35;
    camera.lookAt(hunter.pos.x - side.x * 0.55, hunter.pos.y + 1.1, hunter.pos.z - side.z * 0.55); fov = 50; m.visible = true;
  } else if (hunter.aim) {
    camera.position.set(hunter.pos.x, eye, hunter.pos.z); m.visible = false;
    camera.lookAt(camera.position.clone().add(d)); camera.rotateX(hunter.recoil * 0.03); fov = 65 / WEAPONS[hunter.weapon].zoom;
  } else {                              // over the right shoulder
    const flat = V(Math.sin(hunter.yaw), 0, Math.cos(hunter.yaw));
    camera.position.set(hunter.pos.x, eye + 0.25, hunter.pos.z).addScaledVector(flat, -2.6).add(V(-flat.z * 0.65, 0, flat.x * 0.65)).addScaledVector(d, -0.2);
    camera.position.y = Math.max(camera.position.y - d.y * 2, height(camera.position.x, camera.position.z) + 0.3);
    camera.lookAt(camera.position.clone().add(d)); m.visible = true;
  }
  if (camera.fov !== fov) { camera.fov = fov; camera.updateProjectionMatrix(); }
  document.body.classList.toggle('scoped', hunter.aim && !paused && hunter.weapon === 'rifle');
  sun.position.set(hunter.pos.x + 60, hunter.pos.y + 110, hunter.pos.z + 40); sun.target.position.copy(hunter.pos);

  const w = WEAPONS[hunter.weapon];
  $('info').innerHTML = `${w.name}<br>${hunter.reloading > 0 ? 'Reloading…' : `Ammo ${hunter.ammo[hunter.weapon]} / ${w.mag}`} · ${hunter.crouch ? 'Crouched' : 'Standing'}`;
  const carve = !paused && !!nearCarcass();
  $('hint').textContent = carve ? (IS_TOUCH ? 'Tap HARVEST' : 'Press E (✕ / A) to harvest') : '';
  if (IS_TOUCH) {
    document.body.classList.toggle('cancarve', carve);
    for (const [t, on] of [['aim', touch.aim], ['run', touch.run && !hunter.aim], ['crouch', hunter.crouch]]) $('touch').querySelector(`[data-t=${t}]`).classList.toggle('on', on);
  }
  if (toastT > 0 && (toastT -= dt) <= 0) $('toast').textContent = '';
  if ((mapT -= dt) <= 0) { mapT = 0.2; drawMap(); }
  renderer.render(scene, camera);
}
function frame(now) { const dt = Math.min(0.05, (now - last) / 1000); last = now; step(dt); requestAnimationFrame(frame); }
addEventListener('pagehide', () => { if (started) { save.pos = { x: Math.round(hunter.pos.x), z: Math.round(hunter.pos.z) }; persist(); WW?.flushSaves(); } });

if (save.pos) hunter.pos.set(save.pos.x, height(save.pos.x, save.pos.z), save.pos.z);
setHunterMesh(); populate(); mainMenu(); requestAnimationFrame(frame);
if (WW?.onReady) WW.onReady(onUser);
// used by the headless check only
window.__wilds = { camera, hunter, animals, shoot, harvest, spawn, height, nearCarcass, charMenu, play: () => { started = true; play(); }, get save() { return save; } };
