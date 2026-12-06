// Gym-at-night sound kit, synthesized with WebAudio (no files): sneaker squeak, foam thud, vinyl slap,
// elastic twang, referee whistle, scoreboard buzzer, family cheer. pan = -1 (left) .. 1 (right), from the player's x.
let ac = null, master = null, noiseBuf = null;

export function enableSound() {
  if (ac) { ac.resume(); return true; }
  const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return false;
  ac = new AC(); master = ac.createGain(); master.gain.value = 0.8; master.connect(ac.destination);
  noiseBuf = ac.createBuffer(1, ac.sampleRate, ac.sampleRate);
  const d = noiseBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  return true;
}
export const soundOn = () => !!ac && ac.state === 'running';

function out(pan = 0, vol = 1) {
  const g = ac.createGain(); g.gain.value = vol;
  const p = ac.createStereoPanner ? ac.createStereoPanner() : null;
  if (p) { p.pan.value = Math.max(-1, Math.min(1, pan)); g.connect(p).connect(master); } else g.connect(master);
  return g;
}
function env(g, t, a, peak, dec) { g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(peak, t + a); g.gain.exponentialRampToValueAtTime(0.0001, t + a + dec); }
function osc(type, f, t, dur, dest) { const o = ac.createOscillator(); o.type = type; o.frequency.setValueAtTime(f, t); o.connect(dest); o.start(t); o.stop(t + dur + 0.05); return o; }
function noise(t, dur, dest) { const s = ac.createBufferSource(); s.buffer = noiseBuf; s.connect(dest); s.start(t); s.stop(t + dur + 0.05); return s; }
const ok = () => ac && ac.state === 'running';

export function squeak(pan = 0) { // rubber sole on a court: fast pitch chirp
  if (!ok()) return; const t = ac.currentTime, g = out(pan, 0.25); env(g, t, 0.005, 1, 0.12);
  const o = osc('square', 1900, t, 0.13, bp(2600, 6, g)); o.frequency.exponentialRampToValueAtTime(3100, t + 0.05); o.frequency.exponentialRampToValueAtTime(2200, t + 0.12);
}
export function thud(pan = 0) { // landing on foam mats
  if (!ok()) return; const t = ac.currentTime, g = out(pan, 0.9); env(g, t, 0.004, 1, 0.22);
  const o = osc('sine', 120, t, 0.25, g); o.frequency.exponentialRampToValueAtTime(48, t + 0.2);
  const ng = out(pan, 0.25); env(ng, t, 0.002, 1, 0.08); noise(t, 0.1, lp(500, ng));
}
export function slap(pan = 0) { // body hits a vinyl pad
  if (!ok()) return; const t = ac.currentTime, g = out(pan, 0.8); env(g, t, 0.002, 1, 0.16);
  noise(t, 0.18, bp(900, 1.2, g)); const g2 = out(pan, 0.6); env(g2, t, 0.003, 1, 0.3);
  const o = osc('triangle', 180, t, 0.3, g2); o.frequency.exponentialRampToValueAtTime(70, t + 0.3);
}
export function twang(pan = 0) { // elastic band
  if (!ok()) return; const t = ac.currentTime, g = out(pan, 0.35); env(g, t, 0.003, 1, 0.5);
  const o = osc('sawtooth', 110, t, 0.55, lp(1400, g)); const lfo = osc('sine', 18, t, 0.55, gainNode(14, o.frequency)); void lfo;
}
export function whistle() { // referee whistle: two-tone pea trill
  if (!ok()) return; const t = ac.currentTime, g = out(0, 0.22); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(1, t + 0.02);
  g.gain.setValueAtTime(1, t + 0.55); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.7);
  const o = osc('square', 2850, t, 0.7, bp(2900, 8, g)); osc('sine', 38, t, 0.7, gainNode(160, o.frequency));
}
export function buzzer() { // scoreboard end-of-round horn
  if (!ok()) return; const t = ac.currentTime, g = out(0, 0.25); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(1, t + 0.02);
  g.gain.setValueAtTime(1, t + 0.9); g.gain.exponentialRampToValueAtTime(0.0001, t + 1.1);
  for (const f of [196, 199, 392]) osc('sawtooth', f, t, 1.1, lp(1800, g));
}
export function beep(high = false) { // countdown tick
  if (!ok()) return; const t = ac.currentTime, g = out(0, 0.3); env(g, t, 0.005, 1, high ? 0.45 : 0.18);
  osc('square', high ? 1046 : 523, t, high ? 0.5 : 0.2, lp(3000, g));
}
export function chime(pan = 0) { // clean clear: two soft bells
  if (!ok()) return; const t = ac.currentTime;
  [[784, 0], [1175, 0.07]].forEach(([f, d]) => { const g = out(pan, 0.22); env(g, t + d, 0.004, 1, 0.5); osc('sine', f, t + d, 0.55, g); });
}
export function cheer(pan = 0) { // PERFECT: crowd swell + whoop chirps
  if (!ok()) return; const t = ac.currentTime, g = out(pan, 0.35); g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(1, t + 0.12); g.gain.exponentialRampToValueAtTime(0.0001, t + 1.0);
  noise(t, 1.0, bp(1300, 0.7, g));
  for (let i = 0; i < 4; i++) { const d = 0.05 + i * 0.11, gg = out(pan + (i % 2 ? 0.3 : -0.3), 0.12); env(gg, t + d, 0.01, 1, 0.16);
    const o = osc('triangle', 700 + i * 90, t + d, 0.18, gg); o.frequency.exponentialRampToValueAtTime(1400 + i * 120, t + d + 0.12); }
}

function bp(f, q, dest) { const b = ac.createBiquadFilter(); b.type = 'bandpass'; b.frequency.value = f; b.Q.value = q; b.connect(dest); return b; }
function lp(f, dest) { const b = ac.createBiquadFilter(); b.type = 'lowpass'; b.frequency.value = f; b.connect(dest); return b; }
function gainNode(v, param) { const g = ac.createGain(); g.gain.value = v; g.connect(param); return g; }
