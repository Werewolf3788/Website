// Werewolf Wilds rules with no 3D or browser code, so they can be tested with node (scripts/wilds.test.mjs).
export const WEAPONS = {
  rifle:   { name: '.270 Ridgeline rifle', mag: 4, reload: 3.0, cycle: 1.2, range: 400, pellets: 1, spread: 0.0008, zoom: 6 },
  shotgun: { name: '12 ga Marsh shotgun',  mag: 2, reload: 2.4, cycle: 0.5, range: 55,  pellets: 24, spread: 0.028, zoom: 1.5 },
};
export const SPECIES = {
  deer:   { name: 'Whitetail deer', weapon: 'rifle',   walk: 1.1, run: 11, hear: 55, see: 80, weight: [50, 140] },
  turkey: { name: 'Wild turkey',    weapon: 'shotgun', walk: 0.8, run: 6,  hear: 35, see: 60, weight: [4, 11] },
};
// Hit zones in the animal's own space (metres): x = forward, y = up, z = side. First hit along the shot wins by priority.
export const ZONES = {
  deer: [
    { id: 'vitals', c: [0.28, 0.98, 0], r: [0.22, 0.2, 0.23] },
    { id: 'head',   c: [0.88, 1.55, 0], r: [0.2, 0.15, 0.13] },
    { id: 'neck',   c: [0.66, 1.28, 0], r: [0.17, 0.28, 0.13] },
    { id: 'body',   c: [0, 1.0, 0],     r: [0.68, 0.32, 0.27] },
    { id: 'leg',    c: [0.38, 0.4, 0],  r: [0.1, 0.42, 0.2] },
    { id: 'leg',    c: [-0.42, 0.4, 0], r: [0.1, 0.42, 0.2] },
  ],
  turkey: [
    { id: 'head',   c: [0.31, 0.78, 0], r: [0.08, 0.08, 0.07] },
    { id: 'neck',   c: [0.26, 0.62, 0], r: [0.07, 0.15, 0.07] },
    { id: 'vitals', c: [0.07, 0.45, 0], r: [0.14, 0.13, 0.15] },
    { id: 'body',   c: [-0.05, 0.45, 0], r: [0.34, 0.23, 0.21] },
    { id: 'leg',    c: [0, 0.14, 0],    r: [0.07, 0.16, 0.12] },
  ],
};
// Distance along a unit ray to an ellipsoid, or null.
export function rayEllipsoid(o, d, c, r) {
  let a = 0, b = 0, k = -1;
  for (let i = 0; i < 3; i++) { const oc = (o[i] - c[i]) / r[i], dd = d[i] / r[i]; a += dd * dd; b += 2 * oc * dd; k += oc * oc; }
  const disc = b * b - 4 * a * k;
  if (disc < 0) return null;
  const t = (-b - Math.sqrt(disc)) / (2 * a);
  return t >= 0 ? t : null;
}
export function hitZone(species, o, d) {
  let first = Infinity; const hit = [];
  for (const z of ZONES[species]) { const t = rayEllipsoid(o, d, z.c, z.r); if (t !== null) { hit.push(z.id); first = Math.min(first, t); } }
  // a bullet passes through, so the deadliest zone on its path counts
  const zone = ['vitals', 'head', 'neck', 'body', 'leg'].find(id => hit.includes(id));
  return zone ? { zone, t: first } : null;
}
// What a hit does: 'kill' drops it, otherwise it runs wounded and dies after bleed seconds (Infinity = survives).
export function wound(species, weapon, zone, pellets = 1) {
  const right = SPECIES[species].weapon === weapon;
  if (weapon === 'shotgun' && species === 'deer') return { kill: false, bleed: pellets > 8 ? 90 : Infinity };
  if (zone === 'head' || zone === 'neck') return { kill: true, bleed: 0 };
  if (zone === 'vitals') return { kill: species === 'turkey', bleed: right ? 6 : 12 };
  if (zone === 'body') return species === 'turkey' && pellets >= 4 ? { kill: true, bleed: 0 } : { kill: false, bleed: 45 };
  return { kill: false, bleed: Infinity };
}
export function rate(species, weight, rightWeapon, shots, zone) {
  const [lo, hi] = SPECIES[species].weight;
  let s = (weight - lo) / (hi - lo) * 100;
  if (!rightWeapon) s -= 40;
  if (shots > 1) s -= 10 * (shots - 1);
  if (zone === 'leg' || zone === 'body') s -= 15;
  s = Math.max(0, Math.round(s));
  return { score: s, medal: s >= 85 ? 'Diamond' : s >= 65 ? 'Gold' : s >= 40 ? 'Silver' : 'Bronze' };
}

export const TROPHIES = [
  ['first',   'First Harvest',   'Take your first animal'],
  ['clean',   'Clean Shot',      'One shot to the vitals'],
  ['long',    'Long Range',      'Harvest from 150 m or more'],
  ['turkey',  'Turkey Season',   'Harvest 10 turkeys'],
  ['bigbuck', 'Big Buck',        'Gold or Diamond deer'],
  ['silent',  'Silent Stalker',  'Shoot from within 25 m at an animal that has not noticed you'],
  ['tracker', 'Tracker',         'Recover a wounded animal that ran 40 m or more'],
  ['tool',    'Right Tool',      'Use the correct weapon on every animal type'],
  ['master',  'Master Hunter',   'Earn all the others'],
];
export const blankSave = () => ({ v: 1, trophies: {}, harvests: { deer: 0, turkey: 0 }, correct: {}, best: {}, char: null, pos: null, updatedAt: 0 });
// h = { species, rightWeapon, shots, zone, distance, medal, score, unaware, ran, wounded }. Returns the new trophy ids.
export function applyHarvest(save, h, now = Date.now()) {
  save.harvests[h.species] = (save.harvests[h.species] || 0) + 1;
  if (h.rightWeapon) save.correct[h.species] = true;
  save.best[h.species] = Math.max(save.best[h.species] || 0, h.score);
  const earned = {
    first: true,
    clean: h.shots === 1 && h.zone === 'vitals' && h.rightWeapon,
    long: h.distance >= 150,
    turkey: save.harvests.turkey >= 10,
    bigbuck: h.species === 'deer' && (h.medal === 'Gold' || h.medal === 'Diamond'),
    silent: h.unaware && h.distance <= 25,
    tracker: h.wounded && h.ran >= 40,
    tool: Object.keys(SPECIES).every(s => save.correct[s]),
  };
  const fresh = Object.keys(earned).filter(k => earned[k] && !save.trophies[k]);
  fresh.forEach(k => { save.trophies[k] = now; });
  if (!save.trophies.master && TROPHIES.every(([id]) => id === 'master' || save.trophies[id])) { save.trophies.master = now; fresh.push('master'); }
  return fresh;
}
// Combine two saves without ever losing progress. The newer one wins for look and position.
export function mergeSaves(a, b) {
  if (!a) return b ? mergeSaves(b, blankSave()) : blankSave();
  if (!b) return mergeSaves(a, blankSave());
  const [old, nu] = (a.updatedAt || 0) <= (b.updatedAt || 0) ? [a, b] : [b, a];
  const out = { ...blankSave(), ...old, ...nu, char: nu.char || old.char || null, pos: nu.pos || old.pos || null };
  out.trophies = { ...nu.trophies, ...old.trophies };   // keep the date first earned
  out.correct = { ...old.correct, ...nu.correct };
  for (const key of ['harvests', 'best']) {
    out[key] = { ...old[key] };
    for (const [k, v] of Object.entries(nu[key] || {})) out[key][k] = Math.max(out[key][k] || 0, v);
  }
  return out;
}
