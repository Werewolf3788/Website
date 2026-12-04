// ============================================================================
// Werewolf Wilds — weapons.js
// Five weapons with genuinely different feel: bolt rifle, semi-auto magnum,
// 12-gauge, muzzleloader and a longbow with a real arcing arrow. Includes
// first-person view models, recoil springs, bullet drop, tracers, impact dust
// and blood spray.
// ============================================================================
import * as THREE from '../three.min.js';

const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const rnd = (a, b) => a + Math.random() * (b - a);

export const WEAPONS = {
  ranger: {
    id: 'ranger', name: 'Ranger .308', short: 'RANGER', kind: 'bolt', ammoName: '.308 Win',
    damage: 118, pellets: 1, capacity: 5, reload: 2.7, cycle: 1.05, scope: 8, hipFov: 62,
    spread: 0.0017, aimSpread: 0.00035, speed: 790, noise: 1.0, drop: 1,
    price: 0, level: 1, desc: 'A dependable bolt-action with an 8× scope. One clean shot, then work the bolt.',
    stats: { power: 3, range: 5, quiet: 2, speed: 2 }
  },
  kodiak: {
    id: 'kodiak', name: 'Kodiak .300', short: 'KODIAK', kind: 'semi', ammoName: '.300 Mag',
    damage: 134, pellets: 1, capacity: 4, reload: 3.0, cycle: 0.42, scope: 10, hipFov: 62,
    spread: 0.0022, aimSpread: 0.0004, speed: 860, noise: 1.18, drop: 0.9,
    price: 4200, level: 4, desc: 'Semi-automatic magnum. Flat, hard-hitting and loud — follow-up shots without leaving the glass.',
    stats: { power: 4, range: 5, quiet: 1, speed: 4 }
  },
  marsh: {
    id: 'marsh', name: 'Marsh 12', short: 'MARSH 12', kind: 'pump', ammoName: '12 ga',
    damage: 168, pellets: 8, capacity: 2, reload: 2.4, cycle: 0.85, scope: 0, hipFov: 66,
    spread: 0.055, aimSpread: 0.032, speed: 420, noise: 1.35, drop: 2.2, falloff: 32,
    price: 2600, level: 3, desc: 'A short, brutal pump gun. Devastating inside 30 m, useless past 60. Perfect for boar in the brush.',
    stats: { power: 5, range: 1, quiet: 1, speed: 3 }
  },
  longbow: {
    id: 'longbow', name: 'Yew Longbow', short: 'LONGBOW', kind: 'bow', ammoName: 'Arrow',
    damage: 82, pellets: 1, capacity: 1, reload: 1.25, cycle: 0.9, scope: 0, hipFov: 64,
    spread: 0.004, aimSpread: 0.0012, speed: 64, noise: 0.1, drop: 1,
    price: 1800, level: 2, desc: 'Silent, slow and honest. Arrows arc steeply — judge the range, or the animal walks away wondering what hissed past.',
    stats: { power: 2, range: 3, quiet: 5, speed: 1 }
  },
  smokepole: {
    id: 'smokepole', name: '.50 Smoke Pole', short: 'SMOKE POLE', kind: 'muzzle', ammoName: '.50 ball',
    damage: 186, pellets: 1, capacity: 1, reload: 6.0, cycle: 1.0, scope: 3, hipFov: 60,
    spread: 0.0035, aimSpread: 0.0007, speed: 420, noise: 1.4, drop: 1.6,
    price: 5200, level: 6, desc: 'One enormous lead ball, one long reload, and a cloud of white smoke. Hits like a falling tree.',
    stats: { power: 5, range: 4, quiet: 1, speed: 1 }
  }
};
export const WEAPON_ORDER = ['ranger', 'longbow', 'marsh', 'kodiak', 'smokepole'];

// ---------------------------------------------------------------- geometry helpers
const M = {
  steel: new THREE.MeshStandardMaterial({ color: '#4a5058', roughness: 0.38, metalness: 0.72 }),
  steelDark: new THREE.MeshStandardMaterial({ color: '#2c3035', roughness: 0.45, metalness: 0.65 }),
  wood: new THREE.MeshStandardMaterial({ color: '#6a4529', roughness: 0.58, metalness: 0.02 }),
  woodDark: new THREE.MeshStandardMaterial({ color: '#472d1b', roughness: 0.64 }),
  glass: new THREE.MeshStandardMaterial({ color: '#24333a', roughness: 0.12, metalness: 0.5, transparent: true, opacity: 0.9 }),
  brass: new THREE.MeshStandardMaterial({ color: '#b08d4f', roughness: 0.3, metalness: 0.9 }),
  string: new THREE.MeshBasicMaterial({ color: '#e8e2cf' })
};

function box(w, h, d, mat, x = 0, y = 0, z = 0) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.position.set(x, y, z); return m;
}
function cyl(r1, r2, h, mat, x = 0, y = 0, z = 0, seg = 12) {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(r1, r2, h, seg), mat);
  m.position.set(x, y, z); m.rotation.x = Math.PI / 2; return m;
}

function buildRifle(scopePower) {
  const g = new THREE.Group();
  g.add(box(0.055, 0.075, 0.52, M.steel, 0, 0, -0.05));            // receiver
  g.add(box(0.05, 0.06, 0.44, M.wood, 0, -0.012, -0.36));           // stock
  g.add(box(0.045, 0.1, 0.14, M.woodDark, 0, -0.045, 0.12));        // grip
  g.add(box(0.04, 0.035, 0.3, M.wood, 0, 0.018, -0.56));            // cheek rest
  g.add(cyl(0.015, 0.013, 0.62, M.steelDark, 0, 0.012, 0.42));      // barrel
  g.add(cyl(0.02, 0.02, 0.1, M.steel, 0, 0.012, 0.72));
  g.add(box(0.028, 0.075, 0.05, M.steel, 0, -0.055, -0.16));        // magazine
  g.add(box(0.012, 0.012, 0.09, M.steel, 0.035, 0.03, -0.02));      // bolt handle
  if (scopePower) {
    const tube = cyl(0.026, 0.026, 0.3, M.steelDark, 0, 0.075, 0.02);
    g.add(tube);
    g.add(cyl(0.037, 0.03, 0.09, M.steelDark, 0, 0.075, 0.19));
    g.add(cyl(0.033, 0.028, 0.08, M.steelDark, 0, 0.075, -0.15));
    g.add(cyl(0.026, 0.026, 0.004, M.glass, 0, 0.075, 0.232));
    g.add(box(0.02, 0.04, 0.02, M.steel, 0, 0.045, 0.08));
    g.add(box(0.02, 0.04, 0.02, M.steel, 0, 0.045, -0.08));
  }
  return g;
}

function buildShotgun() {
  const g = new THREE.Group();
  g.add(box(0.065, 0.08, 0.4, M.steelDark, 0, 0, 0.02));
  g.add(box(0.055, 0.075, 0.42, M.wood, 0, -0.01, -0.36));
  g.add(box(0.05, 0.1, 0.13, M.woodDark, 0, -0.045, 0.1));
  g.add(cyl(0.024, 0.022, 0.66, M.steelDark, 0, 0.02, 0.5));
  g.add(box(0.06, 0.05, 0.22, M.wood, 0, -0.012, 0.36));            // pump
  g.add(box(0.012, 0.012, 0.06, M.steel, 0, 0.055, 0.62));          // bead
  return g;
}

function buildMuzzleloader() {
  const g = new THREE.Group();
  g.add(box(0.05, 0.07, 0.4, M.wood, 0, -0.01, -0.18));
  g.add(box(0.045, 0.09, 0.12, M.woodDark, 0, -0.04, 0.02));
  g.add(cyl(0.019, 0.016, 0.82, M.steelDark, 0, 0.02, 0.36));       // long barrel
  g.add(box(0.03, 0.045, 0.09, M.steel, 0.012, 0.05, 0.02));        // lock
  g.add(box(0.01, 0.05, 0.01, M.steel, 0.03, 0.07, 0.06));          // hammer
  g.add(cyl(0.008, 0.008, 0.5, M.wood, 0, -0.03, 0.4));             // ramrod
  g.add(box(0.005, 0.012, 0.005, M.brass, 0, 0.058, 0.66));         // front sight
  return g;
}

function buildBow() {
  const g = new THREE.Group();
  const limbMat = M.woodDark;
  const curve = new THREE.TorusGeometry(0.32, 0.014, 6, 14, Math.PI * 0.85);
  const top = new THREE.Mesh(curve, limbMat);
  top.rotation.z = -0.35; top.position.set(0, 0.2, 0.02); top.rotation.y = Math.PI / 2;
  const bot = top.clone(); bot.rotation.z = Math.PI + 0.35; bot.position.set(0, -0.2, 0.02);
  g.add(top, bot);
  g.add(box(0.03, 0.24, 0.04, M.wood, 0, 0, 0.06));                  // riser
  const stringGeo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0, 0.44, -0.02), new THREE.Vector3(0, 0, 0.02), new THREE.Vector3(0, -0.44, -0.02)]);
  g.add(new THREE.Line(stringGeo, M.string));
  const arrow = new THREE.Group();
  arrow.add(cyl(0.004, 0.004, 0.72, M.wood, 0, 0, 0, 6));
  arrow.add(new THREE.Mesh(new THREE.ConeGeometry(0.012, 0.05, 5), M.steel));
  arrow.children[1].position.set(0, 0, 0.37); arrow.children[1].rotation.x = Math.PI / 2;
  arrow.position.set(0, 0, 0.16); arrow.rotation.x = Math.PI / 2;
  g.add(arrow);
  return g;
}

// ---------------------------------------------------------------- system
export function createWeapons(scene, camera, audio, quality) {
  const rig = new THREE.Group();
  camera.add(rig);
  scene.add(camera);
  // a soft fill light rides with the camera so the weapon reads against dark woods
  const vmLight = new THREE.PointLight(0xffe4c4, 2.2, 4.5, 2);
  vmLight.position.set(0.3, 0.32, 0.25);
  camera.add(vmLight);
  // view models sit slightly forward of the camera; the camera is near-plane tight
  camera.near = 0.06; camera.updateProjectionMatrix();

  const models = {
    ranger: buildRifle(8), kodiak: buildRifle(10), marsh: buildShotgun(), smokepole: buildMuzzleloader(), longbow: buildBow()
  };
  Object.values(models).forEach(g => {
    g.traverse(o => { if (o.isMesh) { o.castShadow = false; o.receiveShadow = false; } });
    g.visible = false; rig.add(g);
  });

  // muzzle flash (sprite) + light
  const flashTex = (() => {
    const c = document.createElement('canvas'); c.width = c.height = 128;
    const g = c.getContext('2d');
    const gr = g.createRadialGradient(64, 64, 2, 64, 64, 64);
    gr.addColorStop(0, 'rgba(255,255,240,1)'); gr.addColorStop(.35, 'rgba(255,214,140,.85)');
    gr.addColorStop(1, 'rgba(255,140,40,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
    g.fillStyle = 'rgba(255,240,200,.9)';
    for (let i = 0; i < 7; i++) {
      g.save(); g.translate(64, 64); g.rotate(i / 7 * 6.28);
      g.beginPath(); g.moveTo(0, -8); g.lineTo(52, 0); g.lineTo(0, 8); g.closePath(); g.fill(); g.restore();
    }
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
  })();
  const flash = new THREE.Sprite(new THREE.SpriteMaterial({ map: flashTex, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0 }));
  flash.scale.set(0.5, 0.5, 1); flash.visible = false;
  scene.add(flash);
  const flashLight = new THREE.PointLight(0xffcc88, 0, 18, 2);
  scene.add(flashLight);

  // smoke puff texture
  const smokeTex = (() => {
    const c = document.createElement('canvas'); c.width = c.height = 128;
    const g = c.getContext('2d');
    const gr = g.createRadialGradient(64, 64, 4, 64, 64, 64);
    gr.addColorStop(0, 'rgba(235,235,228,.65)'); gr.addColorStop(.6, 'rgba(210,210,200,.28)'); gr.addColorStop(1, 'rgba(200,200,190,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
  })();
  const puffs = [];
  for (let i = 0; i < 14; i++) {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: smokeTex, transparent: true, opacity: 0, depthWrite: false }));
    s.visible = false; scene.add(s); puffs.push({ s, life: 0, vel: new THREE.Vector3() });
  }

  // impact dust
  const dustGeo = new THREE.BufferGeometry();
  const DUSTMAX = 220;
  const dPos = new Float32Array(DUSTMAX * 3), dVel = new Float32Array(DUSTMAX * 3), dLife = new Float32Array(DUSTMAX);
  dustGeo.setAttribute('position', new THREE.BufferAttribute(dPos, 3));
  const dustMat = new THREE.PointsMaterial({ color: '#b9a583', size: 0.16, transparent: true, opacity: 0.8, depthWrite: false, sizeAttenuation: true });
  const dust = new THREE.Points(dustGeo, dustMat);
  dust.frustumCulled = false; scene.add(dust);
  let dustHead = 0;
  const bloodPos = new Float32Array(DUSTMAX * 3), bloodGeo = new THREE.BufferGeometry();
  bloodGeo.setAttribute('position', new THREE.BufferAttribute(bloodPos, 3));
  const bloodMat = new THREE.PointsMaterial({ color: '#8c1c14', size: 0.11, transparent: true, opacity: 0.95, depthWrite: false });
  const blood = new THREE.Points(bloodGeo, bloodMat);
  blood.frustumCulled = false; scene.add(blood);
  let bloodHead = 0;

  function burst(arr, head, p, n, pow, color) {
    for (let i = 0; i < n; i++) {
      const k = ((head + i) % DUSTMAX) * 3;
      arr[k] = p.x; arr[k + 1] = p.y; arr[k + 2] = p.z;
    }
    return head + n;
  }
  function spawnDust(p, n = 10, pow = 1) {
    for (let i = 0; i < n; i++) {
      const idx = dustHead % DUSTMAX;
      dPos[idx * 3] = p.x + rnd(-0.1, 0.1); dPos[idx * 3 + 1] = p.y + rnd(0, 0.15); dPos[idx * 3 + 2] = p.z + rnd(-0.1, 0.1);
      dVel[idx * 3] = rnd(-1.2, 1.2) * pow; dVel[idx * 3 + 1] = rnd(0.6, 2.4) * pow; dVel[idx * 3 + 2] = rnd(-1.2, 1.2) * pow;
      dLife[idx] = rnd(0.5, 1.1);
      dustHead++;
    }
    dustGeo.attributes.position.needsUpdate = true;
  }
  function spawnBlood(p, n = 14) {
    for (let i = 0; i < n; i++) {
      const idx = bloodHead % DUSTMAX;
      bloodPos[idx * 3] = p.x; bloodPos[idx * 3 + 1] = p.y; bloodPos[idx * 3 + 2] = p.z;
      dVel[idx * 3] = rnd(-1.6, 1.6); dVel[idx * 3 + 1] = rnd(0.4, 2.2); dVel[idx * 3 + 2] = rnd(-1.6, 1.6);
      dLife[idx] = rnd(0.35, 0.8);
      bloodHead++;
    }
    bloodGeo.attributes.position.needsUpdate = true;
  }

  const tracerGeo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]);
  const tracers = [];
  for (let i = 0; i < 8; i++) {
    const line = new THREE.Line(tracerGeo.clone(), new THREE.LineBasicMaterial({ color: '#ffe3a1', transparent: true, opacity: 0 }));
    line.visible = false; scene.add(line); tracers.push({ line, life: 0 });
  }
  let tracerHead = 0;
  function tracer(from, to) {
    const t = tracers[tracerHead++ % tracers.length];
    const p = t.line.geometry.attributes.position;
    p.setXYZ(0, from.x, from.y, from.z); p.setXYZ(1, to.x, to.y, to.z);
    p.needsUpdate = true; t.line.visible = true; t.life = 0.06;
  }

  // arrows in flight
  const arrows = [];
  const arrowGeo = new THREE.CylinderGeometry(0.008, 0.008, 0.78, 5).rotateX(Math.PI / 2);
  const arrowMat = new THREE.MeshStandardMaterial({ color: '#7a5a34', roughness: 0.8 });
  const fletchGeo = new THREE.ConeGeometry(0.03, 0.09, 4);
  const fletchMat = new THREE.MeshStandardMaterial({ color: '#d8d2c2', roughness: 0.9 });

  const state = {
    id: 'ranger', owned: ['ranger'], ammo: {}, mode: 'hip', aiming: false, scoped: false,
    spreadNow: 0, recoil: 0, recoilV: 0, kick: 0, reloadT: 0, cycleT: 0, shotT: 0,
    breath: 0, swayT: 0, bobT: 0, moving: 0, hold: 0, smokeT: 0
  };
  WEAPON_ORDER.forEach(id => { state.ammo[id] = WEAPONS[id].capacity; });

  const raycaster = new THREE.Raycaster();
  raycaster.far = 900;

  function viewFor(id) {
    Object.entries(models).forEach(([k, g]) => g.visible = (k === id));
    return models[id];
  }

  function select(id) {
    if (!WEAPONS[id]) return false;
    state.id = id;
    state.reloadT = 0; state.cycleT = 0; state.recoil = 0; state.kick = 0;
    viewFor(id);
    return true;
  }
  select(state.id);

  function muzzleWorld() {
    const v = new THREE.Vector3(0.02, 0.015, state.scoped ? 0.5 : 0.92);
    return rig.localToWorld(v);
  }

  function fire({ animals, onHit, onTerrain, onEmpty, noiseBoost = 1 }) {
    const w = WEAPONS[state.id];
    raycaster.far = 900;
    if (state.reloadT > 0) return { ok: false, reason: 'reloading' };
    if (state.cycleT > 0) return { ok: false, reason: 'cycling' };
    if (state.ammo[state.id] <= 0) { onEmpty && onEmpty(); return { ok: false, reason: 'empty' }; }

    state.ammo[state.id]--;
    state.cycleT = w.cycle;
    state.recoilV += w.kind === 'bow' ? 2.2 : w.kind === 'shotgun' || w.kind === 'muzzle' ? 4.2 : 3.1;
    state.kick = 1;
    audio && audio.shot(state.id);

    const camPos = new THREE.Vector3(); camera.getWorldPosition(camPos);
    const dir = new THREE.Vector3(); camera.getWorldDirection(dir);
    const spread = state.aiming ? w.aimSpread : w.spread;
    const from = muzzleWorld();

    if (w.kind === 'bow') {
      // real projectile: gravity + flight time, so range judgement matters
      const a = new THREE.Group();
      const shaft = new THREE.Mesh(arrowGeo, arrowMat);
      const fl = new THREE.Mesh(fletchGeo, fletchMat);
      fl.position.z = -0.34; fl.rotation.x = -Math.PI / 2;
      a.add(shaft, fl);
      a.position.copy(from);
      const v = dir.clone().multiplyScalar(w.speed).add(new THREE.Vector3(0, 0.6, 0));
      scene.add(a);
      arrows.push({ mesh: a, vel: v, life: 8, trailT: 0 });
      audio && audio.bow();
      return { ok: true, bow: true };
    }

    // hitscan with drop: first measure the free distance, then tilt down
    const shots = [];
    const basePoint = new THREE.Vector3();
    for (let p = 0; p < w.pellets; p++) {
      const d = dir.clone();
      if (p > 0 || spread > 0) {
        const s = spread * (p === 0 ? 1 : rnd(0.4, 1.2));
        d.x += rnd(-s, s); d.y += rnd(-s, s); d.z += rnd(-s, s);
        d.normalize();
      }
      // distance to whatever is in front
      raycaster.set(camPos, d);
      const first = animals.raycast(raycaster, 900);
      const dist = first ? first.distance : 600;
      const tFlight = dist / w.speed;
      const drop = 0.5 * 9.81 * tFlight * tFlight;
      const tilt = Math.atan2(drop, Math.max(dist, 1));
      const d2 = d.clone();
      d2.y -= Math.tan(tilt); d2.normalize();
      raycaster.set(camPos, d2);
      const hit = animals.raycast(raycaster, 900);
      if (hit) {
        // shotgun falloff
        let dmgMul = 1;
        if (w.falloff) dmgMul = clamp(1 - (hit.distance - w.falloff) / (w.falloff * 1.8), 0.18, 1);
        const zone = animals.zoneOf(hit.animal, hit.local);
        const per = w.damage / w.pellets;
        shots.push({ hit, zone, damage: per * dmgMul });
      } else {
        // ground / world impact
        const p2 = camPos.clone().add(d2.multiplyScalar(dist));
        const groundY = animals.worldHeight ? animals.worldHeight(p2.x, p2.z) : null;
        basePoint.copy(p2);
        onTerrain && onTerrain(p2);
        spawnDust(p2, 8, w.pellets > 1 ? 1.2 : 1);
      }
    }
    // apply the hits after all pellets resolve
    for (const s of shots) {
      const res = s.hit.animal.hit(s.zone, s.damage, { weapon: state.id, distance: s.hit.distance });
      onHit && onHit(res, s.hit, s.zone);
      if (res.dead) spawnBlood(s.hit.point, 26); else spawnBlood(s.hit.point, 14);
      tracer(muzzleWorld(), s.hit.point);
    }
    if (!shots.length && basePoint.lengthSq() > 0) tracer(from, basePoint);
    // muzzle effects
    flash.position.copy(muzzleWorld());
    flash.visible = true; flash.material.opacity = 1;
    flash.scale.setScalar(w.kind === 'shotgun' || w.kind === 'muzzle' ? 1.1 : 0.7);
    flashLight.position.copy(muzzleWorld());
    flashLight.intensity = w.kind === 'shotgun' || w.kind === 'muzzle' ? 26 : 16;
    state.smokeT = w.kind === 'muzzle' ? 1 : 0;
    if (w.kind === 'muzzle') {
      for (let i = 0; i < 6; i++) {
        const p = puffs.find(x => x.life <= 0); if (!p) break;
        p.s.position.copy(muzzleWorld()); p.s.visible = true; p.s.material.opacity = 0.55;
        p.s.scale.setScalar(rnd(0.3, 0.7));
        p.vel.set(rnd(-0.4, 0.4), rnd(0.4, 1.1), rnd(-0.6, 0.6));
        p.life = rnd(1.6, 2.8);
      }
    }
    return { ok: true, shots };
  }

  function reload() {
    const w = WEAPONS[state.id];
    if (state.reloadT > 0) return false;
    if (state.ammo[state.id] >= w.capacity) return false;
    state.reloadT = w.reload;
    audio && audio.reload(w.kind);
    return true;
  }

  function finishReload() {
    const w = WEAPONS[state.id];
    state.ammo[state.id] = w.capacity;
    state.reloadT = 0;
  }

  // ------------------------------------------------------------- update
  const tmpV = new THREE.Vector3();
  function update(dt, ctx) {
    const w = WEAPONS[state.id];
    state.aiming = !!ctx.aiming;
    state.scoped = state.aiming && w.scope > 0;
    state.moving = ctx.moving ? 1 : 0;
    state.hold = ctx.holdBreath ? 1 : 0;
    state.recoilV += -state.recoil * 46 * dt; state.recoilV *= Math.exp(-dt * 9);
    state.recoil += state.recoilV * dt;
    state.recoil = clamp(state.recoil, -0.035, 0.22);
    state.cycleT = Math.max(0, state.cycleT - dt);
    if (state.reloadT > 0) {
      state.reloadT -= dt;
      if (state.reloadT <= 0) finishReload();
    }
    // sway: breathing + movement bob, reduced while holding breath
    state.swayT += dt * (0.9 + (1 - state.hold) * 0.6);
    const holdMul = 1 - state.hold * 0.82;
    const bobX = Math.sin(state.swayT * 1.7) * 0.0016 * holdMul * (state.aiming ? 1 : 0.4);
    const bobY = Math.cos(state.swayT * 2.3) * 0.0019 * holdMul;
    const walkBob = state.moving ? Math.sin(state.bobT += dt * 7) * 0.006 : 0;

    const g = models[state.id];
    // hidden when fully scoped, low and centred while aiming
    g.visible = !state.scoped;
    const aimPos = state.aiming ? 0.0 : 0.135;
    g.position.lerp(tmpV.set(aimPos, state.aiming ? -0.085 : -0.16, state.aiming ? -0.42 : -0.47), clamp(dt * 12, 0, 1));
    g.position.y += walkBob * 0.4;
    g.rotation.set(
      -state.recoil * 0.9 + bobY + walkBob,
      (state.aiming ? 0 : 0.1) + bobX,
      state.aiming ? 0 : 0.03
    );
    g.scale.setScalar(0.46);
    // bow draws back while aiming
    if (state.id === 'longbow') {
      g.rotation.x = -state.recoil * 0.6;
      g.children[g.children.length - 1].position.z = state.aiming ? 0.02 : 0.16;
    }
    flash.material.opacity = Math.max(0, flash.material.opacity - dt * 16);
    flashLight.intensity = Math.max(0, flashLight.intensity - dt * 180);
    if (flash.material.opacity <= 0.02) flash.visible = false;

    // arrows
    for (let i = arrows.length - 1; i >= 0; i--) {
      const a = arrows[i];
      a.life -= dt;
      const step = a.vel.length() * dt;
      const p0 = a.mesh.position.clone();
      a.vel.y -= 9.81 * dt;
      a.mesh.position.addScaledVector(a.vel, dt);
      a.mesh.lookAt(a.mesh.position.clone().add(a.vel));
      // hit test along the step
      raycaster.set(p0, a.vel.clone().normalize());
      raycaster.far = step + 0.35;
      const hit = animals.raycast(raycaster, step + 0.35);
      let done = false;
      if (hit) {
        const zone = animals.zoneOf(hit.animal, hit.local);
        const fall = 0.55 + 0.45 * clamp(1 - hit.distance / 90, 0.25, 1);
        const res = hit.animal.hit(zone, WEAPONS.longbow.damage * fall, { weapon: 'longbow', distance: hit.distance });
        hit.animal.hitDistance = hit.distance;
        onArrowHit(res, hit, zone);
        spawnBlood(hit.point, res.dead ? 22 : 12);
        done = true;
      } else if (a.mesh.position.y < 0 || a.life <= 0 || Math.abs(a.mesh.position.x) > 460) {
        const pt = a.mesh.position.clone();
        spawnDust(pt, 5, 0.7);
        onArrowTerrain && onArrowTerrain(pt);
        done = true;
      }
      if (done) { scene.remove(a.mesh); arrows.splice(i, 1); }
    }

    // puffs / tracers / dust
    for (const p of puffs) {
      if (p.life <= 0) continue;
      p.life -= dt;
      p.s.position.addScaledVector(p.vel, dt);
      p.s.material.opacity = Math.max(0, 0.55 * (p.life / 2.4));
      p.s.scale.multiplyScalar(1 + dt * 0.9);
      if (p.life <= 0) p.s.visible = false;
    }
    for (const t of tracers) {
      if (t.life > 0) { t.life -= dt; t.line.material.opacity = clamp(t.life / 0.06, 0, 1) * 0.85; }
      else t.line.visible = false;
    }
    // dust simulation
    let dirty = false;
    for (let i = 0; i < DUSTMAX; i++) {
      if (dLife[i] <= 0) continue;
      dLife[i] -= dt;
      dVel[i * 3 + 1] -= 4.2 * dt;
      dPos[i * 3] += dVel[i * 3] * dt; dPos[i * 3 + 1] += dVel[i * 3 + 1] * dt; dPos[i * 3 + 2] += dVel[i * 3 + 2] * dt;
      if (dLife[i] <= 0) dPos[i * 3 + 1] = -9999;
      dirty = true;
    }
    if (dirty) { dustGeo.attributes.position.needsUpdate = true; bloodGeo.attributes.position.needsUpdate = true; }
    dustMat.opacity = 0.75;
    // FOV for aiming / scoping
    const targetFov = state.scoped ? 62 / (w.scope * 0.62) : state.aiming ? w.hipFov * 0.78 : w.hipFov;
    camera.fov += (targetFov - camera.fov) * clamp(dt * 12, 0, 1);
    camera.updateProjectionMatrix();
  }

  // callbacks the main game can set for arrow results
  let onArrowHit = null, onArrowTerrain = null;

  return {
    state, WEAPONS, raycaster, models,
    select, fire, reload, update, muzzleWorld,
    setArrowCallbacks(hit, terr) { onArrowHit = hit; onArrowTerrain = terr; },
    get ammo() { return state.ammo[state.id]; },
    get weapon() { return WEAPONS[state.id]; },
    isReloading() { return state.reloadT > 0; },
    reloadProgress() { const w = WEAPONS[state.id]; return state.reloadT > 0 ? 1 - state.reloadT / w.reload : 0; },
    aimPose: state
  };
}
