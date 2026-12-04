// ============================================================================
// Werewolf Wilds — animals.js
// Six species built from shaded primitives (bodies, necks, articulated legs,
// antlers, tusks), herd behaviour, sight / hearing / scent senses, wound
// bleeding with blood trails, and a death + harvest model.
// ============================================================================
import * as THREE from '../three.min.js';

const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const lerp = (a, b, t) => a + (b - a) * t;
const rnd = (a, b) => a + Math.random() * (b - a);

// ---------------------------------------------------------------- species
export const SPECIES = {
  whitetail: {
    name: 'Whitetail Deer', tag: 'Deer', baseScore: 118, mass: [52, 112], hp: 110, scale: 1.0,
    speed: { walk: 1.5, trot: 3.2, run: 11 }, sight: 130, hearing: 74, scent: 120, antlers: 'deer',
    fur: ['#7b5a3c', '#8a6a48', '#6a4c33', '#93765a'], belly: '#c9b596', herd: [2, 4], fov: 2.1,
    desc: 'Paces the meadow edges at first light and bolts at the snap of a twig. The classic trophy.'
  },
  elk: {
    name: 'Roosevelt Elk', tag: 'Elk', baseScore: 196, mass: [240, 430], hp: 185, scale: 1.38,
    speed: { walk: 1.6, trot: 3.4, run: 10 }, sight: 140, hearing: 80, scent: 135, antlers: 'elk',
    fur: ['#6d5236', '#7d6042', '#5a432c'], belly: '#cbbd9f', herd: [2, 3], fov: 2.2,
    desc: 'Huge, heavy and suspicious. A bull with a full crown is the pride of any lodge wall.'
  },
  bear: {
    name: 'Black Bear', tag: 'Bear', baseScore: 214, mass: [92, 190], hp: 260, scale: 1.18,
    speed: { walk: 1.4, trot: 3, run: 12 }, sight: 95, hearing: 92, scent: 110, antlers: null,
    fur: ['#26231f', '#332e28', '#1d1a17'], belly: '#4a4238', herd: [1, 1], fov: 2.4,
    desc: 'Solitary, thick-skinned and slow to fall. Wound one at close range and it may turn on you.'
  },
  boar: {
    name: 'Wild Boar', tag: 'Boar', baseScore: 112, mass: [58, 122], hp: 145, scale: 0.86,
    speed: { walk: 1.3, trot: 3.6, run: 10.5 }, sight: 78, hearing: 96, scent: 115, antlers: 'tusks',
    fur: ['#3c332a', '#4a3f33', '#2e2822'], belly: '#65584a', herd: [2, 4], fov: 1.9,
    desc: 'Short-sighted but sharp-eared. Travels in sounders through the brush and never stops moving.'
  },
  fox: {
    name: 'Red Fox', tag: 'Fox', baseScore: 74, mass: [5, 10], hp: 42, scale: 0.56,
    speed: { walk: 1.6, trot: 4, run: 14 }, sight: 120, hearing: 110, scent: 100, antlers: null,
    fur: ['#a8542a', '#b96432', '#954a24'], belly: '#e8dcc6', herd: [1, 1], fov: 2.3,
    desc: 'A quick, cautious opportunist. Small calibre, or a clean bow shot, keeps the pelt intact.'
  },
  hare: {
    name: 'Snowshoe Hare', tag: 'Hare', baseScore: 46, mass: [1.4, 3.1], hp: 22, scale: 0.33,
    speed: { walk: 1.2, trot: 3.5, run: 15 }, sight: 110, hearing: 120, scent: 90, antlers: null,
    fur: ['#8b8172', '#9c9282', '#7a7164'], belly: '#e6e0d2', herd: [1, 2], fov: 2.9,
    desc: 'Explodes out of the grass almost underfoot. Good practice for fast, close shooting.'
  }
};

// medal thresholds by score ratio to the species best
const MEDALS = [
  { id: 'diamond', name: 'Diamond', min: 0.94, cash: 3.2, xp: 3.0, color: '#8ee6ff' },
  { id: 'gold', name: 'Gold', min: 0.82, cash: 2.0, xp: 2.0, color: '#e8c37a' },
  { id: 'silver', name: 'Silver', min: 0.66, cash: 1.35, xp: 1.4, color: '#cfd6d8' },
  { id: 'bronze', name: 'Bronze', min: 0.44, cash: 1.0, xp: 1.0, color: '#c58a55' },
  { id: 'none', name: 'No medal', min: 0, cash: 0.7, xp: 0.7, color: '#94a3a0' }
];
export function medalFor(speciesId, score) {
  const best = SPECIES[speciesId].baseScore * 1.55;
  const r = score / best;
  return MEDALS.find(m => r >= m.min) || MEDALS[MEDALS.length - 1];
}

// ---------------------------------------------------------------- shared geometry
const G = {
  torso: new THREE.CapsuleGeometry(1, 1, 6, 12).rotateX(Math.PI / 2),
  chest: new THREE.SphereGeometry(1, 14, 10),
  head: new THREE.SphereGeometry(1, 14, 10),
  muzzle: new THREE.CylinderGeometry(0.55, 0.7, 1, 10).rotateX(Math.PI / 2),
  ear: new THREE.ConeGeometry(0.21, 0.52, 6),
  legU: new THREE.CapsuleGeometry(0.17, 0.5, 4, 7),
  legL: new THREE.CapsuleGeometry(0.11, 0.5, 4, 7),
  hoof: new THREE.BoxGeometry(0.22, 0.16, 0.3),
  antler: new THREE.CylinderGeometry(0.035, 0.055, 1, 5),
  tusk: new THREE.ConeGeometry(0.06, 0.4, 5),
  tail: new THREE.ConeGeometry(0.17, 0.7, 6),
  eye: new THREE.SphereGeometry(0.075, 8, 6)
};

// a soft mottled fur texture, tinted by the material colour
const FUR_TEX = (() => {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d');
  g.fillStyle = '#ffffff'; g.fillRect(0, 0, 128, 128);
  for (let i = 0; i < 900; i++) {
    const x = Math.random() * 128, y = Math.random() * 128;
    const len = 4 + Math.random() * 12, w = 0.6 + Math.random() * 1.4;
    const v = 190 + Math.random() * 65 | 0;
    g.strokeStyle = 'rgba(' + v + ',' + v + ',' + v + ',' + (0.1 + Math.random() * 0.22).toFixed(2) + ')';
    g.lineWidth = w;
    g.beginPath(); g.moveTo(x, y); g.lineTo(x + (Math.random() - 0.5) * 3, y + len); g.stroke();
  }
  for (let i = 0; i < 130; i++) {
    const v = 120 + Math.random() * 60 | 0;
    g.fillStyle = 'rgba(' + v + ',' + v + ',' + v + ',.12)';
    g.beginPath(); g.arc(Math.random() * 128, Math.random() * 128, 2 + Math.random() * 7, 0, 7); g.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(2, 2);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
})();
const matCache = new Map();
function furMat(color) {
  const k = 'fur' + color;
  if (!matCache.has(k)) matCache.set(k, new THREE.MeshStandardMaterial({
    color, map: FUR_TEX, roughness: 0.92, metalness: 0,
    emissive: new THREE.Color(color).multiplyScalar(0.1), emissiveIntensity: 1
  }));
  return matCache.get(k);
}
function mat(color, rough = 0.88, metal = 0) {
  const k = color + rough + metal;
  if (!matCache.has(k)) matCache.set(k, new THREE.MeshStandardMaterial({
    color, roughness: rough, metalness: metal,
    emissive: new THREE.Color(color).multiplyScalar(0.14), emissiveIntensity: 1
  }));
  return matCache.get(k);
}
const darkMat = mat('#171310', 0.75);
const ivoryMat = mat('#d9cfae', 0.55);
const noseMat = mat('#141210', 0.5);

// ---------------------------------------------------------------- model
function buildAntlers(kind, t, matA) {
  // t 0..1 trophy size. One group per side: an upward beam, with tines
  // sprouting outward along it, so the rack reads from any angle.
  const g = new THREE.Group();
  const beamLen = kind === 'elk' ? 0.55 + t * 0.75 : 0.34 + t * 0.42;
  for (const side of [-1, 1]) {
    const beam = new THREE.Group();
    beam.position.set(side * 0.1, 0.04, -0.02);
    beam.rotation.set(-0.18, 0, side * (0.52 + t * 0.14));
    const shaft = new THREE.Mesh(G.antler, matA);
    shaft.scale.set(0.9, beamLen, 0.9);
    shaft.position.y = beamLen / 2;
    beam.add(shaft);
    const tines = kind === 'elk' ? 4 + Math.round(t * 2) : 2 + Math.round(t * 2);
    for (let i = 0; i < tines; i++) {
      const f = 0.28 + (i / tines) * 0.68;
      const tl = (kind === 'elk' ? 0.3 : 0.2) * (0.6 + t * 0.8);
      const tine = new THREE.Mesh(G.antler, matA);
      tine.scale.set(0.66, tl, 0.66);
      tine.position.set(0, f * beamLen, 0);
      tine.rotation.z = side * (0.95 + i * 0.06);
      tine.rotation.x = -0.12;
      beam.add(tine);
    }
    g.add(beam);
  }
  return g;
}

function buildAnimalModel(sp) {
  const S = sp.scale;
  const root = new THREE.Group();
  const fur = sp.fur[Math.floor(Math.random() * sp.fur.length)];
  const bodyMat = furMat(fur), bellyMat = furMat(sp.belly);
  const body = new THREE.Group(); body.name = 'body';
  root.add(body);

  // torso: capsule stretched along Z, chest deeper than rump
  const torso = new THREE.Mesh(G.torso, bodyMat);
  torso.scale.set(0.42 * S, 0.46 * S, 0.46 * S);
  torso.position.set(0, 1.0 * S, 0);
  body.add(torso);
  const chest = new THREE.Mesh(G.chest, bodyMat);
  chest.scale.set(0.44 * S, 0.46 * S, 0.42 * S);
  chest.position.set(0, 1.04 * S, 0.34 * S);
  body.add(chest);
  // pale rump patch that makes a deer read instantly from behind
  if (sp.tag !== 'Hare') {
    const rump = new THREE.Mesh(G.chest, bellyMat);
    rump.scale.set(0.22 * S, 0.19 * S, 0.12 * S);
    rump.position.set(0, 1.03 * S, -0.66 * S);
    body.add(rump);
  }
  const belly = new THREE.Mesh(G.chest, bellyMat);
  belly.scale.set(0.32 * S, 0.16 * S, 0.36 * S);
  belly.position.set(0, 0.64 * S, 0.03 * S);
  body.add(belly);
  // shoulder hump
  const hump = new THREE.Mesh(G.chest, bodyMat);
  hump.scale.set(0.32 * S, 0.26 * S, 0.3 * S);
  hump.position.set(0, 1.25 * S, 0.24 * S);
  body.add(hump);

  // neck + head
  const neckPivot = new THREE.Group();
  neckPivot.position.set(0, 1.12 * S, 0.4 * S);
  body.add(neckPivot);
  const neck = new THREE.Mesh(G.torso, bodyMat);
  neck.scale.set(0.2 * S, 0.24 * S, 0.34 * S);
  neck.position.set(0, 0.19 * S, 0.11 * S);
  neck.rotation.x = -0.6;
  neckPivot.add(neck);

  const headPivot = new THREE.Group();
  headPivot.position.set(0, 0.38 * S, 0.3 * S);
  neckPivot.add(headPivot);
  const head = new THREE.Mesh(G.head, bodyMat);
  head.scale.set(0.155 * S, 0.175 * S, 0.21 * S);
  headPivot.add(head);
  const muzzle = new THREE.Mesh(G.muzzle, bodyMat);
  muzzle.scale.set(0.095 * S, 0.1 * S, 0.32 * S);
  muzzle.position.set(0, -0.035 * S, 0.2 * S);
  headPivot.add(muzzle);
  const nose = new THREE.Mesh(G.eye, noseMat);
  nose.scale.set(0.85, 0.7, 0.7);
  nose.position.set(0, -0.03 * S, 0.36 * S);
  headPivot.add(nose);
  // pale throat / chin patch
  const chin = new THREE.Mesh(G.head, bellyMat);
  chin.scale.set(0.075 * S, 0.09 * S, 0.12 * S);
  chin.position.set(0, -0.12 * S, 0.06 * S);
  headPivot.add(chin);

  // ears
  for (const side of [-1, 1]) {
    const ear = new THREE.Mesh(G.ear, bodyMat);
    ear.scale.set(S * (sp.tag === 'Hare' ? 1.6 : 1), S * (sp.tag === 'Hare' ? 2.2 : 1), S * 0.5);
    ear.position.set(side * 0.12 * S, 0.19 * S, -0.03 * S);
    ear.rotation.z = side * -0.22;
    headPivot.add(ear);
  }
  // eyes
  for (const side of [-1, 1]) {
    const eye = new THREE.Mesh(G.eye, darkMat);
    eye.scale.setScalar(0.8);
    eye.position.set(side * 0.1 * S, 0.05 * S, 0.13 * S);
    headPivot.add(eye);
  }

  // antlers / tusks
  let antlerGroup = null;
  if (sp.antlers && (sp.antlers === 'tusks' || Math.random() < 0.62)) {
    if (sp.antlers === 'tusks') {
      for (const side of [-1, 1]) {
        const tk = new THREE.Mesh(G.tusk, ivoryMat);
        tk.scale.set(S, S, S);
        tk.position.set(side * 0.07 * S, -0.08 * S, 0.3 * S);
        tk.rotation.x = 0.7; tk.rotation.z = side * 0.25;
        headPivot.add(tk);
      }
    } else {
      antlerGroup = buildAntlers(sp.antlers, 0.5, ivoryMat);
      antlerGroup.position.set(0, 0.13 * S, -0.02 * S);
      antlerGroup.scale.multiplyScalar(S * 1.05);
      headPivot.add(antlerGroup);
    }
  }

  // tail
  const tail = new THREE.Mesh(G.tail, mat(sp.belly));
  tail.scale.set(S * 0.85, S * 0.9, S * 0.85);
  tail.position.set(0, 1.06 * S, -0.64 * S);
  tail.rotation.x = -1.35;
  body.add(tail);

  // legs (4 pivots at the shoulders and hips)
  const legs = [];
  const legDefs = [
    { x: -0.26, z: 0.3 }, { x: 0.26, z: 0.3 }, { x: -0.28, z: -0.32 }, { x: 0.28, z: -0.32 }
  ];
  legDefs.forEach((d, i) => {
    const pivot = new THREE.Group();
    pivot.position.set(d.x * S, 1.02 * S, d.z * S);
    body.add(pivot);
    const upper = new THREE.Mesh(G.legU, bodyMat);
    upper.scale.set(S, S, S); upper.position.y = -0.3 * S;
    pivot.add(upper);
    const lowerPivot = new THREE.Group();
    lowerPivot.position.y = -0.5 * S;
    pivot.add(lowerPivot);
    const lower = new THREE.Mesh(G.legL, bodyMat);
    lower.scale.set(S, S * 0.86, S); lower.position.y = -0.22 * S;
    lowerPivot.add(lower);
    const hoof = new THREE.Mesh(G.hoof, darkMat);
    hoof.scale.set(S, S, S); hoof.position.set(0, -0.44 * S, 0.03 * S);
    lowerPivot.add(hoof);
    legs.push({ pivot, lowerPivot, base: i < 2 ? 0 : Math.PI, front: i < 2, idx: i });
  });

  root.traverse(o => {
    if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; }
  });
  return { root, body, neckPivot, headPivot, tail, legs, antlerGroup, S };
}

// ---------------------------------------------------------------- animal
let NEXT_ID = 1;
class Animal {
  constructor(spId, x, z, world) {
    this.id = NEXT_ID++;
    this.spId = spId; this.sp = SPECIES[spId];
    this.world = world;
    const m = buildAnimalModel(this.sp);
    this.model = m;
    this.root = m.root;
    this.scale = this.sp.scale;
    this.sex = (this.sp.antlers && spId !== 'boar') ? (Math.random() < 0.55 ? 'male' : 'female') : (Math.random() < 0.5 ? 'male' : 'female');
    this.genes = Math.random();                         // trophy quality
    this.mature = Math.random() < 0.72;                  // immature animals score low
    // a once-in-a-lifetime animal: huge rack, full weight, a real reason to stop walking
    this.trophyClass = Math.random() < 0.06;
    if (this.trophyClass) { this.genes = 0.86 + Math.random() * 0.14; this.mature = true; }
    this.weight = lerp(this.sp.mass[0], this.sp.mass[1], clamp(this.genes * 0.75 + Math.random() * 0.25, 0, 1));
    this.hp = this.sp.hp; this.maxHp = this.sp.hp;
    this.pos = new THREE.Vector3(x, world.heightAt(x, z), z);
    this.heading = rnd(0, Math.PI * 2);
    this.state = 'wander';       // wander | graze | alert | flee | wounded | dead
    this.stateT = rnd(0.5, 4);
    this.speed = 0;
    this.walkPhase = rnd(0, 10);
    this.home = new THREE.Vector2(x, z);
    this.alert = 0;              // 0..1 awareness
    this.dead = false; this.harvestable = false;
    this.deathT = 0;
    this.bleed = 0; this.bloodT = 0;
    this.hitFlash = 0;
    this.spotted = false;
    this.killedBy = null; this.killDistance = 0; this.killZone = null;
    this.shots = 0;
    this.trackT = 0;
    this.charging = false;
    this.alerted = false;        // ever properly suspicious — used for the unseen-approach bonus
    this.justFled = false;       // read by the herd-alarm pass
    this.lookYaw = 0;            // head turned towards the player when suspicious
    this.routine = 'feed';       // feed | bed | travel
    this.routineT = rnd(30, 90);
    this.spookCount = 0;         // how many times it has trotted off from this hunter
    this.stateT = rnd(0.5, 4);
    if (this.sex === 'male' && m.antlerGroup) {
      const t = this.mature ? 0.25 + this.genes * 0.75 : this.genes * 0.35;
      m.antlerGroup.scale.setScalar(m.S * (0.65 + t * 0.6));
    } else if (m.antlerGroup) {
      m.antlerGroup.visible = false;
    }
    this.model.body.scale.setScalar(this.sex === 'male' && spId === 'whitetail' ? 1.03 : 1);
    this.root.position.copy(this.pos);
    this.root.rotation.y = this.heading;
    this.syncCollisionBox();
  }
  syncCollisionBox() {
    const S = this.scale;
    this.bodyR = 0.62 * S;
    this.bodyHeight = 1.9 * S;
  }
  score() {
    const sp = this.sp;
    const trophy = this.mature ? this.genes : this.genes * 0.45;
    const antlerBonus = (this.sex === 'male' && sp.antlers && sp.antlers !== 'tusks') ? trophy * 0.85 : 0;
    return Math.round(sp.baseScore * (0.52 + trophy * 0.55 + antlerBonus * 0.55));
  }
  // ------------------------------------------------------------- senses
  senses(ctx) {
    const p = ctx.playerPos;
    const dx = p.x - this.pos.x, dz = p.z - this.pos.z;
    const dist = Math.hypot(dx, dz);
    if (dist > 260) return;
    const stanceMul = ctx.stance === 'prone' ? 0.3 : ctx.stance === 'crouch' ? 0.58 : 1;
    // sight: inside the field of view and far enough in front
    const fwdX = Math.sin(this.heading), fwdZ = Math.cos(this.heading);
    const ang = Math.acos(clamp((dx * fwdX + dz * fwdZ) / (dist || 1), -1, 1));
    const visRange = this.sp.sight * stanceMul * (ctx.moving ? 1 : 0.55);
    if (dist < visRange && ang < this.sp.fov * 0.5 * (ctx.stance === 'prone' ? 0.55 : 1)) {
      this.alert += ctx.moving ? 1.5 * ctx.dt : 0.5 * ctx.dt;
    }
    // hearing: player noise carries
    const hearRange = this.sp.hearing * ctx.noise;
    if (dist < hearRange) this.alert += (1 - dist / hearRange) * 1.4 * ctx.dt;
    // scent: wind from the player towards the animal
    if (ctx.windStrength > 0.1 && dist < this.sp.scent * ctx.windStrength) {
      const dot = (dx * ctx.windDir.x + dz * ctx.windDir.z) / (dist || 1);
      if (dot > 0.35) this.alert += 0.55 * ctx.dt * ctx.windStrength;
    }
    // a shot nearby always spooks
    if (ctx.gunshot > 0 && dist < 220) this.alert += ctx.gunshot * (1 - dist / 220) * 2.2;
    if (this.alert > 0.4) this.alerted = true;
    // it settles again if you hold still and give it time — that is what makes stalking work
    const decay = ctx.moving ? 0.05 : 0.12;
    this.alert = clamp(this.alert - decay * ctx.dt, 0, 1.4);
  }
  // ------------------------------------------------------------- hit
  hit(zone, damage, ctx) {
    if (this.dead) return { dead: true };
    const mult = { head: 3.0, neck: 2.2, vitals: 2.6, shoulder: 1.35, body: 1.0, gut: 0.62, leg: 0.42 }[zone] || 1;
    const dmg = damage * mult;
    this.hp -= dmg;
    this.hitFlash = 1;
    this.shots++;
    if (ctx) { this.killedBy = this.killedBy || ctx.weapon; this.killDistance = ctx.distance || 0; this.killZone = zone; }
    this.alert = 1.4;
    const instant = this.hp <= 0;
    if (instant) { this.die(); return { dead: true, zone }; }
    // wounded: bleed out, flee, and leave a trail
    this.state = 'wounded';
    this.bleed = zone === 'vitals' ? 26 : zone === 'gut' ? 9 : zone === 'leg' ? 6 : 14;
    this.stateT = 0;
    if (this.spId === 'bear' && zone !== 'vitals' && Math.random() < 0.45) this.charging = true;
    return { dead: false, zone, bleed: this.bleed };
  }
  die() {
    this.dead = true; this.harvestable = true; this.state = 'dead';
    this.deathT = 0; this.bleed = 0;
    this.deathSide = Math.random() < 0.5 ? 1 : -1;
    this.alert = 0;
  }
  // ------------------------------------------------------------- update
  update(dt, ctx, trail) {
    if (this.dead) {
      this.deathT += dt;
      const t = clamp(this.deathT / 0.9, 0, 1);
      const e = 1 - Math.pow(1 - t, 3);
      this.model.body.rotation.z = e * 1.42 * this.deathSide;
      this.model.body.position.y = -e * 0.34 * this.scale;
      this.model.body.position.x = e * 0.22 * this.deathSide * this.scale;
      this.model.headPivot.rotation.x = e * 0.6;
      this.model.legs.forEach(l => { l.pivot.rotation.x = lerp(l.pivot.rotation.x, l.front ? -0.5 : 0.4, 0.08); });
      return;
    }
    if (this.hitFlash > 0) this.hitFlash = Math.max(0, this.hitFlash - dt * 3);
    this.senses(ctx);

    // bleed out
    if (this.state === 'wounded') {
      this.hp -= this.bleed * dt;
      this.bloodT -= dt;
      if (this.bloodT <= 0) {
        this.bloodT = 0.55;
        trail(this.pos.x, this.world.heightAt(this.pos.x, this.pos.z), this.pos.z, this.bleed > 15 ? 1 : 0.6);
      }
      if (this.hp <= 0) { this.die(); return; }
    }

    // state transitions — nothing jumps from calm to full flight. It lifts its head,
    // stares, stamps, trots off a few steps, and only then bolts for the treeline.
    this.stateT -= dt;
    if (this.state !== 'flee' && this.state !== 'wounded' && this.alert > 0.95) {
      this.state = 'flee'; this.stateT = rnd(3, 6); this.alert = 1.4;
      this.justFled = true;
      if (ctx.onAlert) ctx.onAlert(this);
    } else if (this.state === 'flee' && this.stateT < 0) {
      if (this.alert > 0.55) this.stateT = rnd(1.2, 2.4);   // still being pushed — keep running
      else { this.state = 'wander'; this.stateT = rnd(3, 7); this.spookCount = 0; }
    } else if (this.state === 'spook' && this.stateT < 0) {
      if (this.spookCount > 1 || this.alert > 0.78) {
        // pushed too hard: the trot turns into a full run
        this.state = 'flee'; this.stateT = rnd(3, 6); this.alert = 1.4; this.justFled = true;
        if (ctx.onAlert) ctx.onAlert(this);
      } else {
        this.alert *= 0.72;                                 // it stops and looks back at you
        this.state = 'alert'; this.stateT = rnd(2, 4);
      }
    } else if (this.state === 'alert') {
      if (this.alert < 0.25) { this.state = 'wander'; this.stateT = rnd(1, 3); }
      else if (this.alert > 0.62 && this.stateT < 0) {
        this.state = 'spook'; this.stateT = rnd(1.6, 3); this.spookCount = (this.spookCount || 0) + 1;
      }
    } else if (this.alert > 0.42 && this.state !== 'wounded' && this.state !== 'spook' && this.state !== 'flee') {
      this.state = 'alert'; this.stateT = Math.max(this.stateT, rnd(1.4, 3));
    } else if (this.stateT < 0 && (this.state === 'wander' || this.state === 'graze' || this.state === 'bed')) {
      this.state = this.state === 'wander' ? 'graze' : 'wander';
      this.stateT = rnd(1.6, 5.5);
      this.heading = rnd(0, Math.PI * 2);
    }

    // daily routine: feed at first and last light, bed down through the middle of the day
    this.routineT -= dt;
    if (this.routineT <= 0) {
      this.routineT = rnd(35, 95);
      if (this.state === 'wander' || this.state === 'graze' || this.state === 'bed') {
        const h = ctx.hour == null ? 9 : ctx.hour;
        const bedTime = h >= 10 && h < 15;
        this.routine = bedTime ? (Math.random() < 0.72 ? 'bed' : 'travel') : (Math.random() < 0.6 ? 'feed' : 'travel');
        if (this.routine === 'bed') { this.state = 'bed'; this.stateT = rnd(25, 60); }
      }
    }

    // choose speed + direction
    const sp = this.sp.speed;
    let targetSpeed = 0;
    if (this.state === 'wander') targetSpeed = sp.walk;
    else if (this.state === 'graze') targetSpeed = 0.12;
    else if (this.state === 'bed') targetSpeed = 0;
    else if (this.state === 'alert') targetSpeed = 0;
    else if (this.state === 'spook') targetSpeed = sp.trot;
    else if (this.state === 'flee' || this.state === 'wounded') targetSpeed = sp.run * (this.state === 'wounded' ? 0.8 : 1);

    // flee direction: away from the player, with herd drift
    if (this.state === 'flee' || this.state === 'wounded' || this.state === 'spook' || this.charging) {
      const dx = this.pos.x - ctx.playerPos.x, dz = this.pos.z - ctx.playerPos.z;
      const want = Math.atan2(dx, dz) + Math.sin(this.id * 3.1) * 0.35;
      this.heading = angleLerp(this.heading, want, clamp(dt * 3.2, 0, 1));
      if (this.charging) {
        const d = Math.hypot(dx, dz);
        this.heading = angleLerp(this.heading, Math.atan2(-dx, -dz), clamp(dt * 4, 0, 1));
        targetSpeed = sp.run;
        if (d < 3.2 && ctx.onBearHit && !this.didHit) { ctx.onBearHit(this); this.didHit = true; }
      }
    } else if (this.state === 'graze') {
      // drift slowly, keeping near home
      const hx = this.home.x - this.pos.x, hz = this.home.y - this.pos.z;
      if (Math.hypot(hx, hz) > 26) this.heading = angleLerp(this.heading, Math.atan2(hx, hz), dt * 0.8);
    }

    // move, clamped to the reserve and out of deep water
    this.speed = lerp(this.speed, targetSpeed, clamp(dt * 4, 0, 1));
    if (this.speed > 0.02) {
      const nx = this.pos.x + Math.sin(this.heading) * this.speed * dt;
      const nz = this.pos.z + Math.cos(this.heading) * this.speed * dt;
      const lim = 438;
      const okX = nx > -lim && nx < lim, okZ = nz > -lim && nz < lim;
      if (okX && okZ && this.world.heightAt(nx, nz) > this.world.WATER - 0.1) {
        this.pos.x = nx; this.pos.z = nz;
      } else {
        this.heading += Math.PI * 0.7;
      }
    }
    this.pos.y = this.world.heightAt(this.pos.x, this.pos.z);
    this.root.position.copy(this.pos);
    this.root.rotation.y = this.heading;

    // leg animation + head/neck posture
    this.walkPhase += this.speed * dt * (this.sp.tag === 'Hare' ? 4.4 : 3.1);
    const stride = clamp(this.speed / this.sp.speed.run, 0, 1);
    const amp = 0.16 + stride * 0.72;
    this.model.legs.forEach((l) => {
      const ph = this.walkPhase + (l.front ? 0 : Math.PI) + (l.idx % 2 ? Math.PI : 0);
      l.pivot.rotation.x = Math.sin(ph) * amp;
      l.lowerPivot.rotation.x = Math.max(0, Math.sin(ph + 1.2)) * amp * 0.9;
    });
    const graze = this.state === 'graze' ? 1 : this.state === 'bed' ? 0.85 : 0;
    const alert = this.state === 'alert' || this.state === 'flee' || this.state === 'spook' ? 1 : 0;
    this.model.neckPivot.rotation.x = lerp(this.model.neckPivot.rotation.x, graze * 0.72 - alert * 0.18, dt * 2.4);
    this.model.headPivot.rotation.x = lerp(this.model.headPivot.rotation.x, graze * 0.5, dt * 2);
    // suspicious animals turn their head and stare straight at you
    let rel = Math.atan2(ctx.playerPos.x - this.pos.x, ctx.playerPos.z - this.pos.z) - this.heading;
    while (rel > Math.PI) rel -= Math.PI * 2;
    while (rel < -Math.PI) rel += Math.PI * 2;
    const watch = alert ? clamp(rel, -1.15, 1.15) : 0;
    this.lookYaw = lerp(this.lookYaw, watch, clamp(dt * 3, 0, 1));
    this.model.headPivot.rotation.y = this.lookYaw + Math.sin(this.walkPhase * 0.5) * 0.08 * (1 - alert);
    this.model.tail.rotation.z = Math.sin(this.walkPhase * 1.6) * (0.12 + stride * 0.25);
    this.model.body.position.y = Math.sin(this.walkPhase * 2) * 0.02 * stride;

    // tracks
    this.trackT -= dt;
    if (this.speed > 1.4 && this.trackT <= 0) {
      this.trackT = 0.85;
      trail(this.pos.x, this.pos.y, this.pos.z, 0, this.heading);
    }
  }
}

function angleLerp(a, b, t) {
  let d = b - a;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return a + d * t;
}

// ---------------------------------------------------------------- manager
export function createAnimals(scene, world) {
  const group = new THREE.Group(); group.name = 'animals'; scene.add(group);
  const list = [];
  const decals = [];
  const decalGeo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  const bloodMat = new THREE.MeshBasicMaterial({ color: '#5e1410', transparent: true, opacity: 0.85, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 });
  const trackMat = new THREE.MeshBasicMaterial({ color: '#2a2118', transparent: true, opacity: 0.32, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 });

  function addTrail(x, y, z, blood = 0, heading = 0) {
    if (decals.length > 190) { const old = decals.shift(); group.remove(old.mesh); }
    const m = new THREE.Mesh(decalGeo, blood > 0 ? bloodMat : trackMat);
    const s = blood > 0 ? rnd(0.22, 0.4) * (blood > 0.8 ? 1.3 : 1) : 0.3;
    m.scale.set(s * (blood > 0 ? rnd(0.8, 1.5) : 0.62), 1, s);
    m.position.set(x + rnd(-0.1, 0.1), y + 0.03, z + rnd(-0.1, 0.1));
    m.rotation.y = heading;
    m.userData.life = blood > 0 ? 999 : 999;
    group.add(m);
    decals.push({ mesh: m, blood });
  }

  const ctx = {
    playerPos: new THREE.Vector3(), stance: 'stand', moving: false, noise: 0.3,
    windDir: new THREE.Vector3(1, 0, 0), windStrength: 0.4, gunshot: 0, dt: 0,
    onAlert: null, onBearHit: null
  };

  function spawn(spId, x, z) {
    const a = new Animal(spId, x, z, world);
    group.add(a.root);
    list.push(a);
    return a;
  }

  // herds scattered over the reserve, kept out of camp and deep water
  function findSpot(minR, maxR, nearWater) {
    for (let i = 0; i < 90; i++) {
      const a = rnd(0, Math.PI * 2), r = rnd(minR, maxR);
      const x = Math.cos(a) * r, z = Math.sin(a) * r;
      if (Math.abs(x) > 420 || Math.abs(z) > 420) continue;
      const h = world.heightAt(x, z);
      if (h < world.WATER + 0.8 || h > 34) continue;
      if (world.slopeAt(x, z) > 0.5) continue;
      if (nearWater && world.inLake(x, z)) continue;
      return { x, z };
    }
    return { x: rnd(-200, 200), z: rnd(-200, 200) };
  }

  function spawnHerd(spId) {
    const sp = SPECIES[spId];
    const count = Math.round(rnd(sp.herd[0], sp.herd[1]));
    const spot = findSpot(110, 380, true);
    for (let i = 0; i < count; i++) {
      const a = rnd(0, 6.28), r = rnd(2, 12);
      const x = spot.x + Math.cos(a) * r, z = spot.z + Math.sin(a) * r;
      if (world.heightAt(x, z) < world.WATER + 0.4) continue;
      spawn(spId, x, z);
    }
  }

  function spawnAll() {
    // start with two deer groups near camp so the first walk is rewarding
    const first = findSpot(95, 150, true);
    for (let i = 0; i < 3; i++) spawn('whitetail', first.x + rnd(-9, 9), first.z + rnd(-9, 9));
    spawnHerd('whitetail'); spawnHerd('whitetail'); spawnHerd('whitetail');
    spawnHerd('elk'); spawnHerd('elk');
    spawnHerd('boar'); spawnHerd('boar');
    spawn('bear', first.x + rnd(60, 120), first.z + rnd(-80, 40));
    spawn('bear', rnd(-300, -120), rnd(120, 320));
    spawn('fox', rnd(-180, 180), rnd(-260, -80));
    spawn('fox', rnd(120, 320), rnd(60, 240));
    spawnHerd('hare'); spawnHerd('hare'); spawnHerd('hare');
  }

  function raycast(raycaster, maxDist = 420) {
    if (!list.length) return null;
    const roots = list.filter(a => !a.dead).map(a => a.root);
    const hits = raycaster.intersectObjects(roots, true);
    for (const h of hits) {
      if (h.distance > maxDist) break;
      let node = h.object, owner = null;
      while (node && !owner) {
        owner = list.find(a => a.root === node);
        node = node.parent;
      }
      if (!owner) continue;
      const local = owner.root.worldToLocal(h.point.clone());
      return { animal: owner, point: h.point, distance: h.distance, local, object: h.object };
    }
    return null;
  }

  // classify a hit from the animal's local coordinates (origin at the feet)
  function zoneOf(a, local) {
    const S = a.scale;
    const y = local.y / S, z = local.z / S;
    if (y > 1.5) return z > 0.36 ? 'head' : 'neck';
    if (y > 1.24 && z > 0.28) return 'neck';
    if (y < 0.9) return 'leg';
    if (z > 0.08 && y > 0.98) return 'vitals';
    if (z > -0.16) return 'shoulder';
    if (z < -0.34) return 'gut';
    return 'body';
  }

  function update(dt, playerCtx) {
    Object.assign(ctx, playerCtx, { dt });
    for (const a of list) a.update(dt, ctx, addTrail);
    // alarm spreads through a herd: when one animal breaks, its neighbours panic too
    for (const a of list) {
      if (!a.justFled) continue;
      a.justFled = false;
      for (const b of list) {
        if (b === a || b.dead || b.state === 'wounded') continue;
        if (b.spId !== a.spId && Math.random() > 0.45) continue;
        const d = Math.hypot(b.pos.x - a.pos.x, b.pos.z - a.pos.z);
        if (d > 75) continue;
        b.alert = Math.max(b.alert, 0.9);
        b.alerted = true;
      }
    }
    // fade old tracks slowly (blood stays longer)
    for (const d of decals) {
      if (d.blood) d.mesh.material.opacity = 0.85;
    }
  }

  function clearDecals() {
    decals.forEach(d => group.remove(d.mesh));
    decals.length = 0;
  }

  function reset() {
    list.forEach(a => group.remove(a.root));
    list.length = 0;
    clearDecals();
    spawnAll();
  }

  // respawn a species away from the player after a while so the reserve lives
  let respawnT = 60;
  function tickRespawn(dt, playerPos) {
    respawnT -= dt;
    if (respawnT > 0) return;
    respawnT = rnd(45, 80);
    const alive = list.filter(a => !a.dead);
    const counts = {};
    alive.forEach(a => counts[a.spId] = (counts[a.spId] || 0) + 1);
    const target = { whitetail: 9, elk: 5, boar: 6, bear: 2, fox: 2, hare: 5 };
    const missing = Object.keys(target).filter(k => (counts[k] || 0) < target[k]);
    if (!missing.length) return;
    const spId = missing[Math.floor(Math.random() * missing.length)];
    const spot = findSpot(180, 420, true);
    if (Math.hypot(spot.x - playerPos.x, spot.z - playerPos.z) < 120) return;
    spawn(spId, spot.x, spot.z);
  }

  return {
    group, list, spawn, spawnAll, update, raycast, zoneOf, reset, addTrail, tickRespawn,
    SPECIES, MEDALS
  };
}
