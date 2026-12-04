// ============================================================================
// Werewolf Wilds — audio.js
// Everything is synthesised with WebAudio, so the reserve needs no sound files
// and works offline: wind bed, birds, footsteps through different ground,
// rifle / shotgun / muzzleloader reports with valley echo, bowstring, reload
// clicks, animal calls and interface ticks.
// ============================================================================
export function createAudio() {
  let ctx = null, master = null, windGain = null, windFilter = null, muted = false;
  let started = false;

  function init() {
    if (started) return true;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return false;
    try { ctx = new AC(); } catch (e) { return false; }
    master = ctx.createGain(); master.gain.value = muted ? 0 : 0.85; master.connect(ctx.destination);

    // wind bed: filtered noise
    const len = ctx.sampleRate * 3;
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) {
      const w = Math.random() * 2 - 1;
      last = (last + 0.02 * w) / 1.02;
      data[i] = last * 3.2;
    }
    const src = ctx.createBufferSource(); src.buffer = buf; src.loop = true;
    windFilter = ctx.createBiquadFilter(); windFilter.type = 'lowpass'; windFilter.frequency.value = 420; windFilter.Q.value = 0.6;
    windGain = ctx.createGain(); windGain.gain.value = 0.12;
    src.connect(windFilter).connect(windGain).connect(master);
    src.start();
    started = true;
    return true;
  }

  function resume() {
    if (!init()) return;
    if (ctx.state === 'suspended') ctx.resume();
  }
  const now = () => ctx ? ctx.currentTime : 0;
  function env(node, peak, attack, decay, t0) {
    const g = node.gain;
    g.cancelScheduledValues(t0);
    g.setValueAtTime(0.0001, t0);
    g.exponentialRampToValueAtTime(Math.max(0.0002, peak), t0 + attack);
    g.exponentialRampToValueAtTime(0.0001, t0 + attack + decay);
  }
  function noiseBurst(dur, filterFreq, peak, type = 'lowpass', q = 0.7) {
    if (!ctx) return;
    const n = Math.floor(ctx.sampleRate * dur);
    const b = ctx.createBuffer(1, n, ctx.sampleRate);
    const ch = b.getChannelData(0);
    for (let i = 0; i < n; i++) ch[i] = (Math.random() * 2 - 1) * (1 - i / n);
    const s = ctx.createBufferSource(); s.buffer = b;
    const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = filterFreq; f.Q.value = q;
    const g = ctx.createGain(); env(g, peak, 0.004, dur, now());
    s.connect(f).connect(g).connect(master); s.start();
  }
  function thump(freq, peak, dur) {
    if (!ctx) return;
    const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.setValueAtTime(freq, now());
    o.frequency.exponentialRampToValueAtTime(Math.max(30, freq * 0.4), now() + dur);
    const g = ctx.createGain(); env(g, peak, 0.006, dur, now());
    o.connect(g).connect(master); o.start(); o.stop(now() + dur + 0.05);
  }
  function echo(strength = 0.35) {
    if (!ctx) return;
    // valley slap-back: two delayed, filtered repeats
    for (let i = 1; i <= 2; i++) {
      const delay = ctx.createDelay(1.2);
      delay.delayTime.value = 0.18 * i + 0.06;
      const g = ctx.createGain(); g.gain.value = strength / (i * 1.5);
      const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 900 - i * 180;
      const n = Math.floor(ctx.sampleRate * 0.22);
      const b = ctx.createBuffer(1, n, ctx.sampleRate);
      const ch = b.getChannelData(0);
      for (let k = 0; k < n; k++) ch[k] = (Math.random() * 2 - 1) * Math.pow(1 - k / n, 2);
      const s = ctx.createBufferSource(); s.buffer = b;
      s.connect(f).connect(delay).connect(g).connect(master);
      s.start(now() + delay.delayTime.value * 0 + 0.01);
    }
  }

  const api = {
    resume, init,
    get muted() { return muted; },
    setMuted(m) { muted = m; if (master) master.gain.value = m ? 0 : 0.85; },
    setWind(strength, night) {
      if (!ctx || !windGain) return;
      const target = 0.05 + strength * 0.16 + (night ? 0.02 : 0);
      windGain.gain.setTargetAtTime(target, now(), 0.6);
      windFilter.frequency.setTargetAtTime(300 + strength * 420, now(), 0.8);
    },
    shot(kind) {
      if (!ctx) return;
      if (kind === 'marsh') {
        noiseBurst(0.42, 1400, 0.9, 'lowpass', 0.5); thump(120, 0.7, 0.32); echo(0.5);
      } else if (kind === 'smokepole') {
        noiseBurst(0.6, 900, 1.0, 'lowpass', 0.4); thump(85, 0.85, 0.5); echo(0.6);
      } else if (kind === 'kodiak') {
        noiseBurst(0.36, 1900, 0.85, 'lowpass', 0.5); thump(110, 0.55, 0.28); echo(0.42);
      } else {
        noiseBurst(0.34, 1700, 0.8, 'lowpass', 0.55); thump(125, 0.5, 0.26); echo(0.38);
      }
      // action sound a beat later
    },
    bolt() { if (!ctx) return; setTimeout(() => { noiseBurst(0.05, 3200, 0.18, 'highpass', 2); noiseBurst(0.06, 2200, 0.14, 'bandpass', 3); }, 180); },
    bow() { if (!ctx) return; noiseBurst(0.16, 2400, 0.22, 'bandpass', 4); thump(190, 0.12, 0.12); },
    reload(kind) {
      if (!ctx) return;
      const seq = kind === 'muzzle' ? [0, 700, 1500, 2600, 3800] : [0, 420, 900];
      seq.forEach((t, i) => setTimeout(() => noiseBurst(0.05, 2400 + i * 300, 0.13, 'bandpass', 3), t));
    },
    empty() { if (!ctx) return; noiseBurst(0.05, 1600, 0.14, 'bandpass', 5); },
    step(hard, water) {
      if (!ctx) return;
      if (water) { noiseBurst(0.16, 900, 0.13, 'lowpass', 0.8); return; }
      noiseBurst(0.08, hard ? 700 : 480, 0.09, 'lowpass', 0.9);
      if (hard) noiseBurst(0.04, 2600, 0.045, 'highpass', 2);
    },
    call(kind) {
      if (!ctx) return;
      const t = now();
      const o = ctx.createOscillator(); o.type = 'sawtooth';
      const g = ctx.createGain(); const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 620; f.Q.value = 3;
      if (kind === 'deer') {
        o.frequency.setValueAtTime(180, t); o.frequency.linearRampToValueAtTime(140, t + 0.5);
        env(g, 0.16, 0.03, 0.6, t);
      } else if (kind === 'elk') {
        o.type = 'square'; o.frequency.setValueAtTime(320, t); o.frequency.exponentialRampToValueAtTime(880, t + 0.4);
        o.frequency.exponentialRampToValueAtTime(300, t + 0.9); f.frequency.value = 1100;
        env(g, 0.15, 0.05, 1.0, t);
      } else if (kind === 'boar') {
        o.type = 'sawtooth'; o.frequency.setValueAtTime(95, t); o.frequency.linearRampToValueAtTime(70, t + 0.35);
        env(g, 0.2, 0.02, 0.4, t);
      } else if (kind === 'bear') {
        o.type = 'sawtooth'; o.frequency.setValueAtTime(70, t); o.frequency.linearRampToValueAtTime(48, t + 0.8);
        env(g, 0.24, 0.08, 0.9, t); f.frequency.value = 260;
      } else if (kind === 'fox') {
        o.type = 'triangle'; o.frequency.setValueAtTime(950, t); o.frequency.linearRampToValueAtTime(1500, t + 0.16);
        o.frequency.linearRampToValueAtTime(800, t + 0.34); f.frequency.value = 1800;
        env(g, 0.1, 0.02, 0.35, t);
      } else {
        o.type = 'triangle'; o.frequency.setValueAtTime(1300, t); o.frequency.linearRampToValueAtTime(1800, t + 0.1);
        env(g, 0.07, 0.02, 0.18, t); f.frequency.value = 2400;
      }
      o.connect(f).connect(g).connect(master); o.start(); o.stop(t + 1.4);
    },
    bird() {
      if (!ctx) return;
      const t = now();
      for (let i = 0; i < 3; i++) {
        const o = ctx.createOscillator(); o.type = 'sine';
        const g = ctx.createGain();
        const base = 1900 + Math.random() * 1400;
        o.frequency.setValueAtTime(base, t + i * 0.11);
        o.frequency.linearRampToValueAtTime(base * 1.3, t + i * 0.11 + 0.07);
        g.gain.setValueAtTime(0.0001, t + i * 0.11);
        g.gain.linearRampToValueAtTime(0.035, t + i * 0.11 + 0.02);
        g.gain.linearRampToValueAtTime(0.0001, t + i * 0.11 + 0.1);
        o.connect(g).connect(master);
        o.start(t + i * 0.11); o.stop(t + i * 0.11 + 0.12);
      }
    },
    ui(up) {
      if (!ctx) return;
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.type = 'sine'; o.frequency.setValueAtTime(up ? 620 : 480, now());
      o.frequency.linearRampToValueAtTime(up ? 880 : 360, now() + 0.09);
      env(g, 0.09, 0.01, 0.16, now());
      o.connect(g).connect(master); o.start(); o.stop(now() + 0.2);
    },
    heartbeat() { if (!ctx) return; thump(58, 0.3, 0.18); setTimeout(() => thump(48, 0.2, 0.16), 190); },
    swoosh(closeness) { if (!ctx) return; noiseBurst(0.25, 400 + closeness * 1200, 0.05 + closeness * 0.1, 'bandpass', 1.2); }
  };
  return api;
}
