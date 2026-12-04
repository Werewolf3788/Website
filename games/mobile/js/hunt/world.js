// ============================================================================
// Werewolf Wilds — world.js
// Procedural hunting reserve: noise terrain with a lake, a moving sun, distant
// ridges, instanced pine/birch forest, grass that follows the player, rocks,
// bushes and birds. Exposes heightAt() so every other system shares one ground.
// ============================================================================
import * as THREE from '../three.min.js';

export const MAP = 900;             // reserve is 900 m square
export const HALF = MAP / 2;
export const WATER = 0.9;           // lake surface height
const LAKE = { x: -132, z: 96, r: 148 };

// ---------------------------------------------------------------- noise
function hash2(x, z) {
  let h = x * 374761393 + z * 668265263;
  h = (h ^ (h >> 13)) * 1274126177;
  return ((h ^ (h >> 16)) >>> 0) / 4294967295;
}
function fade(t) { return t * t * (3 - 2 * t); }
function vnoise(x, z) {
  const xi = Math.floor(x), zi = Math.floor(z);
  const xf = x - xi, zf = z - zi;
  const a = hash2(xi, zi), b = hash2(xi + 1, zi);
  const c = hash2(xi, zi + 1), d = hash2(xi + 1, zi + 1);
  const u = fade(xf), v = fade(zf);
  return (a * (1 - u) + b * u) * (1 - v) + (c * (1 - u) + d * u) * v;
}
function fbm(x, z, oct = 4) {
  let s = 0, amp = 0.5, f = 1;
  for (let i = 0; i < oct; i++) { s += amp * vnoise(x * f, z * f); f *= 2.03; amp *= 0.5; }
  return s;
}
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const smooth = (e0, e1, x) => { const t = clamp((x - e0) / (e1 - e0), 0, 1); return t * t * (3 - 2 * t); };
export const rand = (a, b) => a + Math.random() * (b - a);

// ---------------------------------------------------------------- height field
function rawHeight(x, z) {
  let h = 8.5 + 17 * fbm(x * 0.00135 + 11.3, z * 0.00135 - 4.7, 4);
  h += 5.2 * fbm(x * 0.0052, z * 0.0052, 3);
  h += 1.35 * fbm(x * 0.021, z * 0.021, 2);
  // a long ridge along the north edge
  h += 22 * smooth(300, 470, -z) * (0.55 + 0.45 * fbm(x * 0.004, z * 0.004, 2));
  // lake basin
  const dl = Math.hypot(x - LAKE.x, z - LAKE.z);
  const t = smooth(58, LAKE.r, dl);
  h = h * (0.34 + 0.66 * t) - 5.6 * (1 - t);
  // flat meadow around the camp so the first minutes read clearly
  const dc = Math.hypot(x, z);
  if (dc < 95) h = h * (0.34 + 0.66 * smooth(30, 95, dc)) + 6.2 * (1 - smooth(30, 95, dc));
  // gentle far edge falloff keeps the horizon readable
  const edge = Math.max(Math.abs(x), Math.abs(z));
  h += 8 * smooth(HALF - 80, HALF, edge);
  return h;
}

// ---------------------------------------------------------------- textures
function canvasTex(w, h, draw) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
function grassTexture() {
  return canvasTex(64, 64, (g, w, h) => {
    g.clearRect(0, 0, w, h);
    for (let i = 0; i < 16; i++) {
      const x = 4 + Math.random() * (w - 8);
      const lean = (Math.random() - 0.5) * 9;
      const len = h * (0.45 + Math.random() * 0.5);
      const grd = g.createLinearGradient(x, h, x + lean, h - len);
      grd.addColorStop(0, '#3d4f2a'); grd.addColorStop(1, '#8fa15c');
      g.strokeStyle = grd; g.lineWidth = 1.4 + Math.random(); g.lineCap = 'round';
      g.beginPath(); g.moveTo(x, h); g.quadraticCurveTo(x + lean * 0.4, h - len * 0.6, x + lean, h - len); g.stroke();
    }
  });
}
function cloudTexture() {
  return canvasTex(256, 256, (g, w, h) => {
    const grd = g.createRadialGradient(w / 2, h / 2, 8, w / 2, h / 2, w / 2);
    grd.addColorStop(0, 'rgba(255,255,255,.85)');
    grd.addColorStop(.45, 'rgba(255,255,255,.34)');
    grd.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grd; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 26; i++) {
      const x = w * (0.2 + Math.random() * 0.6), y = h * (0.35 + Math.random() * 0.3);
      const r = w * (0.06 + Math.random() * 0.13);
      const g2 = g.createRadialGradient(x, y, 0, x, y, r);
      g2.addColorStop(0, 'rgba(255,255,255,.5)'); g2.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = g2; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill();
    }
  });
}

// ---------------------------------------------------------------- trees
function makePine(trunkGeo, coneGeo) {
  const g = new THREE.Group();
  return g;
}

// ================================================================ createWorld
export function createWorld(scene, renderer, opts = {}) {
  const quality = opts.quality || 'high';
  const group = new THREE.Group(); group.name = 'world'; scene.add(group);
  const uTime = { value: 0 };

  // ---- height grid (sampled bilinearly everywhere else)
  const N = 289, step = MAP / (N - 1);
  const heights = new Float32Array(N * N);
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    heights[j * N + i] = rawHeight(-HALF + i * step, -HALF + j * step);
  }
  function heightAt(x, z) {
    const fx = (x + HALF) / step, fz = (z + HALF) / step;
    const i = clamp(Math.floor(fx), 0, N - 2), j = clamp(Math.floor(fz), 0, N - 2);
    const tx = clamp(fx - i, 0, 1), tz = clamp(fz - j, 0, 1);
    const h00 = heights[j * N + i], h10 = heights[j * N + i + 1];
    const h01 = heights[(j + 1) * N + i], h11 = heights[(j + 1) * N + i + 1];
    return (h00 * (1 - tx) + h10 * tx) * (1 - tz) + (h01 * (1 - tx) + h11 * tx) * tz;
  }
  function slopeAt(x, z) {
    const d = 4;
    const hx = heightAt(x + d, z) - heightAt(x - d, z);
    const hz = heightAt(x, z + d) - heightAt(x, z - d);
    return Math.hypot(hx, hz) / (2 * d);
  }
  const isWater = (x, z) => heightAt(x, z) < WATER;
  const inLake = (x, z) => Math.hypot(x - LAKE.x, z - LAKE.z) < LAKE.r;

  // ---- terrain mesh with painted vertex colours
  const geo = new THREE.PlaneGeometry(MAP, MAP, N - 1, N - 1);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position;
  const col = new Float32Array(pos.count * 3);
  const cGrass = new THREE.Color('#57693c'), cMeadow = new THREE.Color('#7d8b4e');
  const cRock = new THREE.Color('#6a675d'), cSand = new THREE.Color('#a2967a');
  const cDirt = new THREE.Color('#6e5c43'), cDeep = new THREE.Color('#37432e');
  const tmpC = new THREE.Color();
  for (let k = 0; k < pos.count; k++) {
    const x = pos.getX(k), z = pos.getZ(k);
    const h = heightAt(x, z);
    pos.setY(k, h);
    const sl = slopeAt(x, z);
    const n = fbm(x * 0.03 + 5, z * 0.03, 2);
    tmpC.copy(cGrass);
    if (h < WATER + 1.6) tmpC.lerpColors(cSand, cGrass, smooth(WATER - 0.4, WATER + 1.6, h));
    if (h > 26) tmpC.lerp(cRock, smooth(26, 46, h));
    if (h > 40) tmpC.lerp(cRock, 0.4);
    if (sl > 0.34) tmpC.lerp(cRock, smooth(0.34, 0.72, sl) * 0.9);
    tmpC.lerp(cMeadow, smooth(0.5, 0.85, n) * 0.35);
    tmpC.lerp(cDeep, smooth(0.55, 0.15, n) * 0.22);
    // a dirt trail from camp toward the lake
    const trail = Math.abs(z - (x * 0.42 + 22)) + Math.abs(x + 40) * 0.2;
    if (trail < 8 && Math.abs(x) < 170) tmpC.lerp(cDirt, 0.55 * (1 - trail / 8));
    col[k * 3] = tmpC.r; col[k * 3 + 1] = tmpC.g; col[k * 3 + 2] = tmpC.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  geo.computeVertexNormals();
  const terrain = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({
    vertexColors: true, roughness: 0.97, metalness: 0
  }));
  terrain.receiveShadow = true;
  group.add(terrain);

  // ---- sky dome
  const skyU = {
    top: { value: new THREE.Color('#2f5f8f') },
    bottom: { value: new THREE.Color('#d9c7a5') },
    sunDir: { value: new THREE.Vector3(0.4, 0.7, 0.2) },
    sunCol: { value: new THREE.Color('#ffe0a8') },
    haze: { value: 0.5 }
  };
  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(1900, 32, 20),
    new THREE.ShaderMaterial({
      uniforms: skyU, side: THREE.BackSide, depthWrite: false, fog: false,
      vertexShader: `varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
      fragmentShader: `
        uniform vec3 top; uniform vec3 bottom; uniform vec3 sunDir; uniform vec3 sunCol; uniform float haze;
        varying vec3 vDir;
        void main(){
          float h = clamp(vDir.y*1.25, 0.0, 1.0);
          vec3 c = mix(bottom, top, pow(h, 0.62));
          float d = max(dot(normalize(vDir), normalize(sunDir)), 0.0);
          c += sunCol * pow(d, 12.0) * 0.55 * haze;
          c += sunCol * pow(d, 220.0) * 1.6;
          float band = smoothstep(0.0, 0.22, vDir.y);
          c = mix(bottom*0.92, c, band);
          gl_FragColor = vec4(c, 1.0);
        }`
    })
  );
  sky.frustumCulled = false;
  group.add(sky);

  // ---- light
  const hemi = new THREE.HemisphereLight(0xcfe3ff, 0x3b3a2a, 0.85);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight(0xffe6bc, 2.4);
  sun.castShadow = true;
  const shadowSize = quality === 'low' ? 1024 : quality === 'medium' ? 1536 : 2048;
  sun.shadow.mapSize.set(shadowSize, shadowSize);
  sun.shadow.camera.near = 1; sun.shadow.camera.far = 260;
  const sc = 62;
  sun.shadow.camera.left = -sc; sun.shadow.camera.right = sc;
  sun.shadow.camera.top = sc; sun.shadow.camera.bottom = -sc;
  sun.shadow.bias = -0.0007;
  sun.shadow.normalBias = 0.035;
  scene.add(sun); scene.add(sun.target);

  // ---- fog + background
  const fogColor = new THREE.Color('#b8c3bd');
  scene.fog = new THREE.FogExp2(fogColor.getHex(), 0.0017);
  scene.background = fogColor;

  // ---- water
  const waterU = {
    uTime, uDeep: { value: new THREE.Color('#12353a') }, uShallow: { value: new THREE.Color('#3f7d78') },
    uSky: { value: new THREE.Color('#b9cdd6') }, uSunDir: { value: skyU.sunDir.value }, uSunCol: { value: new THREE.Color('#fff0cc') }
  };
  const water = new THREE.Mesh(
    new THREE.CircleGeometry(LAKE.r + 26, 64).rotateX(-Math.PI / 2),
    new THREE.ShaderMaterial({
      uniforms: waterU, transparent: true, depthWrite: false,
      vertexShader: `varying vec3 vW; void main(){ vec4 w = modelMatrix * vec4(position,1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
      fragmentShader: `
        uniform float uTime; uniform vec3 uDeep; uniform vec3 uShallow; uniform vec3 uSky; uniform vec3 uSunDir; uniform vec3 uSunCol;
        varying vec3 vW;
        void main(){
          vec2 p = vW.xz;
          float w1 = sin(p.x*0.21 + uTime*0.9) * cos(p.y*0.17 - uTime*0.7);
          float w2 = sin((p.x+p.y)*0.42 + uTime*1.7);
          float ripple = w1*0.6 + w2*0.4;
          vec3 n = normalize(vec3(ripple*0.14, 1.0, ripple*0.11));
          vec3 v = normalize(cameraPosition - vW);
          float fres = pow(1.0 - max(dot(n, v), 0.0), 2.1);
          vec3 c = mix(uDeep, uShallow, 0.35 + ripple*0.25);
          c = mix(c, uSky, clamp(fres*0.85, 0.0, 0.8));
          float spec = pow(max(dot(reflect(-normalize(uSunDir), n), v), 0.0), 90.0);
          c += uSunCol * spec * 0.9;
          gl_FragColor = vec4(c, 0.9);
        }`
    })
  );
  water.position.set(LAKE.x, WATER, LAKE.z);
  group.add(water);

  // ---- distant ridges: two jagged horizon curtains, not cones
  function ridgeRing(radius, seed, base, amp) {
    const segs = 190;
    const pos = [], idx = [];
    const hs = [];
    for (let i = 0; i <= segs; i++) {
      const a = (i / segs) * Math.PI * 2;
      const n = fbm(Math.cos(a) * 1.9 + seed, Math.sin(a) * 1.9 + seed, 4);
      const n2 = fbm(Math.cos(a) * 5.5 + seed * 2, Math.sin(a) * 5.5, 3);
      hs.push(base + amp * Math.pow(n, 1.5) + amp * 0.28 * n2);
    }
    // soften the silhouette a touch by averaging neighbours
    for (let pass = 0; pass < 2; pass++) {
      for (let i = 1; i < segs; i++) hs[i] = (hs[i - 1] + hs[i] * 2 + hs[i + 1]) / 4;
    }
    hs[segs] = hs[0];
    for (let i = 0; i <= segs; i++) {
      const a = (i / segs) * Math.PI * 2;
      const x = Math.cos(a) * radius, z = Math.sin(a) * radius;
      pos.push(x, -30, z, x, hs[i], z);
    }
    for (let i = 0; i < segs; i++) {
      const a = i * 2, b = a + 1, c = a + 2, d = a + 3;
      idx.push(a, c, b, b, c, d);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setIndex(idx);
    return new THREE.Mesh(g, new THREE.MeshBasicMaterial({
      color: '#63757b', side: THREE.DoubleSide, fog: false
    }));
  }
  const ridges = new THREE.Group();
  const ridgeFar = ridgeRing(880, 12.4, 40, 210);
  const ridgeNear = ridgeRing(690, 4.7, 22, 150);
  ridgeNear.material.color.set('#4e6167');
  ridges.add(ridgeFar, ridgeNear);
  group.add(ridges);

  // ---- clouds
  const cloudTex = cloudTexture();
  for (let i = 0; i < 16; i++) {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({
      map: cloudTex, transparent: true, opacity: rand(0.18, 0.42), depthWrite: false, fog: false
    }));
    const a = rand(0, 6.28), r = rand(180, 900);
    s.position.set(Math.cos(a) * r, rand(150, 240), Math.sin(a) * r);
    const sz = rand(180, 420);
    s.scale.set(sz, sz * rand(0.3, 0.5), 1);
    s.userData.drift = rand(0.6, 1.9);
    group.add(s);
  }
  const clouds = group.children.filter(o => o.isSprite);

  // ---- forest
  const treeSpots = [];
  const trunkGeo = new THREE.CylinderGeometry(0.16, 0.31, 5, 6, 1);
  trunkGeo.translate(0, 2.5, 0);
  const pineGeos = [
    new THREE.ConeGeometry(2.1, 4.2, 8).translate(0, 5.4, 0),
    new THREE.ConeGeometry(1.55, 3.4, 8).translate(0, 7.4, 0)
  ];
  const pineMat = new THREE.MeshStandardMaterial({ color: '#2c4a2c', roughness: 0.92 });
  const pineMat2 = new THREE.MeshStandardMaterial({ color: '#385c33', roughness: 0.92 });
  const trunkMat = new THREE.MeshStandardMaterial({ color: '#4a3a2a', roughness: 1 });
  const birchMat = new THREE.MeshStandardMaterial({ color: '#8fae5a', roughness: 0.9 });

  const maxTrees = quality === 'low' ? 420 : quality === 'medium' ? 700 : 1050;
  const pines = [];
  let guard = 0;
  while (pines.length < maxTrees && guard++ < maxTrees * 14) {
    const x = rand(-HALF + 24, HALF - 24), z = rand(-HALF + 24, HALF - 24);
    if (Math.hypot(x, z) < 42) continue;                    // camp clearing
    if (heightAt(x, z) < WATER + 0.7) continue;             // no trees in the lake
    if (slopeAt(x, z) > 0.62) continue;                     // not on cliffs
    const density = fbm(x * 0.006 + 3, z * 0.006 + 9, 3);
    if (density < 0.42 && Math.random() > 0.22) continue;   // groves, not uniform
    pines.push({ x, z, y: heightAt(x, z), s: rand(0.72, 1.55), rot: rand(0, 6.28) });
  }
  treeSpots.push(...pines);

  const trunkMesh = new THREE.InstancedMesh(trunkGeo, trunkMat, pines.length);
  const pineMeshA = new THREE.InstancedMesh(pineGeos[0], pineMat, pines.length);
  const pineMeshB = new THREE.InstancedMesh(pineGeos[1], pineMat2, pines.length);
  [trunkMesh, pineMeshA, pineMeshB].forEach(m => { m.castShadow = true; m.receiveShadow = true; });
  const mtx = new THREE.Matrix4(), q = new THREE.Quaternion(), v3 = new THREE.Vector3(), s3 = new THREE.Vector3();
  pines.forEach((p, i) => {
    q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), p.rot);
    v3.set(p.x, p.y - 0.15, p.z); s3.set(p.s, p.s * rand(0.9, 1.2), p.s);
    mtx.compose(v3, q, s3);
    trunkMesh.setMatrixAt(i, mtx); pineMeshA.setMatrixAt(i, mtx); pineMeshB.setMatrixAt(i, mtx);
  });
  group.add(trunkMesh, pineMeshA, pineMeshB);

  // ---- birches (lighter, thinner) sprinkled in the meadow edges
  const birchCount = Math.round(maxTrees * 0.32);
  const bTrunk = new THREE.CylinderGeometry(0.1, 0.16, 6.4, 5).translate(0, 3.2, 0);
  const bMat = new THREE.MeshStandardMaterial({ color: '#d8d2c2', roughness: 0.95 });
  const bLeaf = new THREE.SphereGeometry(1.7, 7, 6).translate(0, 6.1, 0);
  const bLeafMesh = new THREE.InstancedMesh(bLeaf, birchMat, birchCount);
  const bTrunkMesh = new THREE.InstancedMesh(bTrunk, bMat, birchCount);
  bLeafMesh.castShadow = bTrunkMesh.castShadow = true;
  let bi = 0; guard = 0;
  while (bi < birchCount && guard++ < birchCount * 22) {
    const x = rand(-HALF + 20, HALF - 20), z = rand(-HALF + 20, HALF - 20);
    if (Math.hypot(x, z) < 48) continue;
    if (heightAt(x, z) < WATER + 1 || slopeAt(x, z) > 0.4) continue;
    if (fbm(x * 0.008 + 21, z * 0.008, 2) < 0.48) continue;
    const s = rand(0.6, 1.15), y = heightAt(x, z);
    q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), rand(0, 6.28));
    v3.set(x, y, z); s3.set(s, s, s);
    mtx.compose(v3, q, s3);
    bTrunkMesh.setMatrixAt(bi, mtx); bLeafMesh.setMatrixAt(bi, mtx);
    treeSpots.push({ x, z, y, s: s * 0.8 });
    bi++;
  }
  bTrunkMesh.count = bi; bLeafMesh.count = bi;
  group.add(bTrunkMesh, bLeafMesh);

  // ---- bushes
  const bushCount = quality === 'low' ? 140 : 340;
  const bushGeo = new THREE.IcosahedronGeometry(1, 0);
  const bushMat = new THREE.MeshStandardMaterial({ color: '#3f5a30', roughness: 1, flatShading: true });
  const bushes = new THREE.InstancedMesh(bushGeo, bushMat, bushCount);
  bushes.castShadow = true;
  let bj = 0; guard = 0;
  while (bj < bushCount && guard++ < bushCount * 20) {
    const x = rand(-HALF + 14, HALF - 14), z = rand(-HALF + 14, HALF - 14);
    if (heightAt(x, z) < WATER + 0.5) continue;
    const s = rand(0.5, 1.5);
    q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), rand(0, 6.28));
    v3.set(x, heightAt(x, z) + s * 0.3, z); s3.set(s, s * 0.72, s);
    mtx.compose(v3, q, s3); bushes.setMatrixAt(bj++, mtx);
  }
  bushes.count = bj; group.add(bushes);

  // ---- rocks
  const rockCount = quality === 'low' ? 90 : 230;
  const rockGeo = new THREE.DodecahedronGeometry(1, 0);
  const rockMat = new THREE.MeshStandardMaterial({ color: '#6d6a61', roughness: 0.95, flatShading: true });
  const rocks = new THREE.InstancedMesh(rockGeo, rockMat, rockCount);
  rocks.castShadow = true; rocks.receiveShadow = true;
  const rockSpots = [];
  let rk = 0; guard = 0;
  while (rk < rockCount && guard++ < rockCount * 20) {
    const x = rand(-HALF + 12, HALF - 12), z = rand(-HALF + 12, HALF - 12);
    if (heightAt(x, z) < WATER) continue;
    const s = rand(0.6, 2.6);
    q.setFromEuler(new THREE.Euler(rand(0, 1), rand(0, 6.28), rand(0, 1)));
    v3.set(x, heightAt(x, z) + s * 0.18, z); s3.set(s, s * rand(0.5, 0.9), s * rand(0.8, 1.2));
    mtx.compose(v3, q, s3); rocks.setMatrixAt(rk++, mtx);
    if (s > 1.3) rockSpots.push({ x, z, r: s * 0.75 });
  }
  rocks.count = rk; group.add(rocks);

  // ---- grass that follows the player (dense close-up detail)
  const grassN = quality === 'low' ? 1600 : quality === 'medium' ? 3200 : 5200;
  const gGeo = new THREE.PlaneGeometry(1.0, 0.58).translate(0, 0.28, 0);
  const gGeo2 = gGeo.clone().rotateY(Math.PI / 2);
  const gMat = new THREE.MeshLambertMaterial({
    map: grassTexture(), transparent: true, alphaTest: 0.32, side: THREE.DoubleSide, depthWrite: false
  });
  gMat.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = uTime;
    sh.vertexShader = 'uniform float uTime;\n' + sh.vertexShader.replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>
       #ifdef USE_INSTANCING
         float wph = instanceMatrix[3][0] * 0.7 + instanceMatrix[3][2] * 0.45;
         transformed.x += sin(uTime * 1.7 + wph) * 0.14 * max(position.y, 0.0);
         transformed.z += cos(uTime * 1.3 + wph * 1.2) * 0.09 * max(position.y, 0.0);
       #endif`
    );
  };
  const grass = new THREE.Group();
  const gm1 = new THREE.InstancedMesh(gGeo, gMat, grassN);
  const gm2 = new THREE.InstancedMesh(gGeo2, gMat, grassN);
  gm1.frustumCulled = false; gm2.frustumCulled = false;
  grass.add(gm1, gm2); group.add(grass);
  const grassSpan = 92, halfSpan = grassSpan / 2;
  const grassSeed = [];
  for (let i = 0; i < grassN; i++) {
    grassSeed.push({ ox: Math.random() * grassSpan, oz: Math.random() * grassSpan, s: rand(0.5, 0.95), rot: rand(0, 6.28) });
  }
  let lastGX = 1e9, lastGZ = 1e9;
  function placeGrass(px, pz) {
    if (Math.abs(px - lastGX) < 3 && Math.abs(pz - lastGZ) < 3) return;
    lastGX = px; lastGZ = pz;
    for (let i = 0; i < grassN; i++) {
      const sd = grassSeed[i];
      let x = px - halfSpan + ((sd.ox + ((px / grassSpan) | 0) * 7.13) % grassSpan);
      let z = pz - halfSpan + ((sd.oz + ((pz / grassSpan) | 0) * 5.77) % grassSpan);
      if (x > HALF - 2) x = HALF - 2; if (x < -HALF + 2) x = -HALF + 2;
      if (z > HALF - 2) z = HALF - 2; if (z < -HALF + 2) z = -HALF + 2;
      const y = heightAt(x, z);
      const wet = y < WATER + 0.2;
      q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), sd.rot);
      v3.set(x, y - 0.05, z);
      const s = wet ? 0.001 : sd.s * (0.75 + 0.35 * fbm(x * 0.05, z * 0.05, 1));
      s3.set(s, s * rand(0.8, 1.25), s);
      mtx.compose(v3, q, s3);
      gm1.setMatrixAt(i, mtx); gm2.setMatrixAt(i, mtx);
    }
    gm1.instanceMatrix.needsUpdate = true; gm2.instanceMatrix.needsUpdate = true;
  }

  // ---- birds
  const birds = [];
  const birdMat = new THREE.MeshBasicMaterial({ color: '#2b2b2b', side: THREE.DoubleSide, fog: true });
  for (let i = 0; i < 14; i++) {
    const b = new THREE.Mesh(new THREE.ConeGeometry(0.5, 1.7, 3).rotateX(Math.PI / 2), birdMat);
    b.userData = { a: rand(0, 6.28), r: rand(50, 260), y: rand(45, 95), sp: rand(0.035, 0.08), cx: rand(-200, 200), cz: rand(-200, 200), ph: rand(0, 6) };
    group.add(b); birds.push(b);
  }

  // ---- time of day -------------------------------------------------------
  const dayState = { t: 0.27 };   // 0 = midnight, 0.25 = 6am, 0.5 = noon, 0.75 = 6pm
  const cTopDay = new THREE.Color('#3a6ea8'), cTopDawn = new THREE.Color('#2c3f66');
  const cBotDay = new THREE.Color('#cfd9d2'), cBotDawn = new THREE.Color('#f0b071');
  const cBotDusk = new THREE.Color('#c8734a'), cTopDusk = new THREE.Color('#243a5c');
  const cFogDay = new THREE.Color('#b8c3bd'), cFogDawn = new THREE.Color('#c9a68a'), cFogDusk = new THREE.Color('#8f7a72');
  const cFogNight = new THREE.Color('#1b2836');
  function applyTime(t) {
    dayState.t = t % 1;
    const ang = (dayState.t - 0.25) * Math.PI * 2;   // sunrise at 0.25
    const sunY = Math.sin(ang), sunX = Math.cos(ang);
    const dir = new THREE.Vector3(sunX * 0.9, sunY, 0.35).normalize();
    skyU.sunDir.value.copy(dir);
    sun.position.copy(dir).multiplyScalar(150);
    sun.intensity = clamp(sunY * 3.2, 0, 3.2);
    sun.color.setHSL(clamp(0.11 - sunY * 0.02, 0.05, 0.13), clamp(0.55 + sunY * 0.2, 0.3, 0.8), clamp(0.5 + sunY * 0.35, 0.35, 0.72));
    const dawn = smooth(0.62, 0.0, sunY) * (sunY > -0.25 ? 1 : 0);
    const duskF = smooth(0.0, 0.55, -sunX) * smooth(0.35, 0.0, sunY);
    const night = smooth(0.12, -0.32, sunY);
    const topC = cTopDay.clone().lerp(cTopDawn, Math.max(dawn * 0.7, duskF * 0.7)).lerp(cTopDusk, duskF * 0.5).lerp(cFogNight, night * 0.92);
    const botC = cBotDay.clone().lerp(cBotDawn, Math.max(dawn * 0.85, duskF * 0.6)).lerp(cBotDusk, duskF * 0.55).lerp(cFogNight, night * 0.9);
    skyU.top.value.copy(topC); skyU.bottom.value.copy(botC);
    skyU.sunCol.value.setRGB(1, 0.86 - duskF * 0.18, 0.62 - duskF * 0.2);
    const fogC = cFogDay.clone().lerp(cFogDawn, dawn * 0.65).lerp(cFogDusk, duskF * 0.6).lerp(cFogNight, night * 0.94);
    scene.fog.color.copy(fogC); scene.background.copy(fogC);
    fogColor.copy(fogC);
    scene.fog.density = 0.0015 + night * 0.0013 + dawn * 0.0006;
    hemi.intensity = 0.34 + clamp(sunY, 0, 1) * 0.72;
    hemi.color.copy(topC).lerp(new THREE.Color('#ffffff'), 0.35);
    hemi.groundColor.set('#3b3a2a').multiplyScalar(0.5 + clamp(sunY, 0, 1) * 0.7);
    ambient.intensity = 0.24 + clamp(sunY, 0, 1) * 0.2;
    waterU.uSky.value.copy(botC);
    // distant ridges read as unlit silhouettes, a shade deeper than the sky
    const farCol = fogC.clone().lerp(new THREE.Color('#2f444c'), 0.5).multiplyScalar(0.86 + clamp(sunY, 0, 1) * 0.1);
    const nearCol = fogC.clone().lerp(new THREE.Color('#20343b'), 0.62).multiplyScalar(0.8 + clamp(sunY, 0, 1) * 0.1);
    ridgeFar.material.color.copy(farCol);
    ridgeNear.material.color.copy(nearCol);
    sun.visible = sunY > -0.08;
    return { sunY, night };
  }
  const ambient = new THREE.AmbientLight(0x8899aa, 0.25);
  scene.add(ambient);

  // ---- update ------------------------------------------------------------
  const clock = new THREE.Clock();
  function update(dt, camera) {
    uTime.value += dt;
    waterU.uTime.value = uTime.value;
    placeGrass(camera.position.x, camera.position.z);
    // shadows follow the player
    sun.target.position.set(camera.position.x, heightAt(camera.position.x, camera.position.z), camera.position.z);
    sun.position.copy(sun.target.position).add(skyU.sunDir.value.clone().multiplyScalar(120));
    sky.position.copy(camera.position);
    ridges.position.set(camera.position.x * 0.85, 0, camera.position.z * 0.85);
    for (const c of clouds) {
      c.position.x += c.userData.drift * dt;
      if (c.position.x > 1100) c.position.x = -1100;
    }
    for (const b of birds) {
      const u = b.userData; u.a += u.sp * dt;
      b.position.set(u.cx + Math.cos(u.a) * u.r, u.y + Math.sin(u.a * 2 + u.ph) * 2, u.cz + Math.sin(u.a) * u.r);
      b.rotation.y = -u.a + Math.PI / 2;
      b.rotation.z = Math.sin(u.a * 8) * 0.18;
    }
  }

  // ---- sun & ambient exist before applyTime is first called
  const time = applyTime(dayState.t);

  return {
    group, scene, sun, sky, water, hemi, ambient, terrain,
    heightAt, slopeAt, isWater, inLake, update, applyTime,
    trees: treeSpots, rocks: rockSpots, lake: LAKE,
    dayState, sunDir: skyU.sunDir.value, fogColor, WATER
  };
}
