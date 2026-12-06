// Body tracking on the phone (ported from the tested tracking spike, tracking/track.js):
// YOLOX person finder -> RTMW whole-body (133 points) batched for up to 4 people -> RTMPose hand close-ups (only while
// players are being numbered) -> One Euro smoothing -> one track per real person -> automatic player numbers -> game input packets.
import * as ort from 'onnxruntime-web/webgpu';
import { idleInput } from '@mpg/shared';
import { PICK } from '../common/skeleton.js';

ort.env.wasm.wasmPaths = 'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.31.1/dist/';
const PW = 192, PH = 256, DS = 416, MAXP = 4, HS = 256;
const MEAN = [123.675, 116.28, 103.53], STD = [58.395, 57.12, 57.375];
export const SLOT_COL = ['#E86A1C', '#2E8B57', '#D2362B', '#1F4E9C'];

// ---------- models (cached in the browser after the first download) ----------
const PARTS = { rtmw_m: 2 };
async function loadModel(name, onProgress) {
  const url = new URL(`${import.meta.env.BASE_URL}models/${name}.onnx`, location.href).href;
  await navigator.storage?.persist?.().catch(() => {}); // ask the browser not to evict the ~400 MB of models
  const cache = await caches.open('mpg-models-v1');
  let res = await cache.match(url);
  if (!res) {
    // files over 100 MB are stored as parts (GitHub's file limit) and joined here
    const urls = PARTS[name] ? Array.from({ length: PARTS[name] }, (_, i) => `${url}.${i}`) : [url], parts = [];
    let got = 0, total = 0;
    for (const u of urls) {
      const net = await fetch(u);
      if (!net.ok) throw new Error(`Could not download the ${name} model (HTTP ${net.status}).`);
      total += +net.headers.get('content-length') || 0; const reader = net.body.getReader();
      for (;;) { const { done, value } = await reader.read(); if (done) break; parts.push(value); got += value.length; onProgress?.(name, got, total * urls.length / (urls.indexOf(u) + 1)); }
    }
    const blob = new Blob(parts); await cache.put(url, new Response(blob)); res = new Response(blob);
  }
  onProgress?.(name, 1, 1, true);
  const buf = new Uint8Array(await res.arrayBuffer());
  return ort.InferenceSession.create(buf, { executionProviders: navigator.gpu ? ['webgpu', 'wasm'] : ['wasm'], graphOptimizationLevel: 'all' });
}
export async function loadModels(onProgress) {
  // RTMW-m: the large model is too slow on most phones. ponytail: switch to rtmw_l for fast phones if a speed test says so.
  const poseName = 'rtmw_m';
  const det = await loadModel('det_tiny', onProgress), pose = await loadModel(poseName, onProgress), hand = await loadModel('hand_m', onProgress);
  stats.model = poseName;
  return { det, pose, hand, poseName };
}

// ---------- One Euro filter: kills jitter, stays fast on quick moves ----------
class OneEuro {
  constructor(minCut = 1.5, beta = 0.01, dCut = 1.0) { Object.assign(this, { minCut, beta, dCut, x: null, dx: 0, t: 0 }); }
  static a(cut, dt) { const r = 2 * Math.PI * cut * dt; return r / (r + 1); }
  f(v, t) {
    if (this.x === null) { this.x = v; this.t = t; return v; }
    const dt = Math.max((t - this.t) / 1000, 1e-3); this.t = t;
    const dx = (v - this.x) / dt; this.dx += OneEuro.a(this.dCut, dt) * (dx - this.dx);
    const cut = this.minCut + this.beta * Math.abs(this.dx);
    this.x += OneEuro.a(cut, dt) * (v - this.x); return this.x;
  }
}

let src = null, M = null;
const detCv = new OffscreenCanvas(DS, DS), detCtx = detCv.getContext('2d', { willReadFrequently: true });
const detIn = new Float32Array(3 * DS * DS);
async function detect(vw, vh) {
  const s = DS / Math.max(vw, vh);
  detCtx.fillStyle = 'rgb(114,114,114)'; detCtx.fillRect(0, 0, DS, DS);
  detCtx.drawImage(src, 0, 0, vw * s, vh * s);
  const px = detCtx.getImageData(0, 0, DS, DS).data, N = DS * DS;
  for (let i = 0; i < N; i++) { detIn[i] = px[i * 4 + 2]; detIn[N + i] = px[i * 4 + 1]; detIn[2 * N + i] = px[i * 4]; } // BGR, 0..255
  const out = await M.det.run({ input: new ort.Tensor('float32', detIn, [1, 3, DS, DS]) });
  const d = out.dets.data, lab = out.labels.data, boxes = [];
  for (let i = 0; i < lab.length; i++) {
    const sc = d[i * 5 + 4]; if (Number(lab[i]) !== 0 || sc < 0.3) continue; // labels are int64 (BigInt)
    boxes.push({ x1: d[i * 5] / s, y1: d[i * 5 + 1] / s, x2: d[i * 5 + 2] / s, y2: d[i * 5 + 3] / s, score: sc });
  }
  return boxes.sort((a, b) => b.score - a.score).slice(0, 6);
}

const cropCv = new OffscreenCanvas(PW, PH), cropCtx = cropCv.getContext('2d', { willReadFrequently: true });
const handCv = new OffscreenCanvas(HS, HS), handCtx = handCv.getContext('2d', { willReadFrequently: true });
function cropRect(b) {
  const cx = (b.x1 + b.x2) / 2, cy = (b.y1 + b.y2) / 2; let w = b.x2 - b.x1, h = b.y2 - b.y1;
  if (w > h * PW / PH) h = w * PH / PW; else w = h * PW / PH;
  w *= 1.25; h *= 1.25; return { sx: cx - w / 2, sy: cy - h / 2, w, h };
}
// One batched run for all crops. Body crops 192x256, hand crops 256x256, both cut from the full-res camera frame.
async function poses(sess, rects, W = PW, H = PH, ctx = cropCtx) {
  const B = rects.length, N = W * H, inp = new Float32Array(B * 3 * N);
  rects.forEach((r, bi) => {
    ctx.fillStyle = '#000'; ctx.fillRect(0, 0, W, H);
    ctx.drawImage(src, r.sx, r.sy, r.w, r.h, 0, 0, W, H);
    const px = ctx.getImageData(0, 0, W, H).data, o = bi * 3 * N;
    for (let i = 0; i < N; i++) for (let c = 0; c < 3; c++) inp[o + c * N + i] = (px[i * 4 + c] - MEAN[c]) / STD[c];
  });
  const out = await sess.run({ input: new ort.Tensor('float32', inp, [B, 3, H, W]) });
  const sx = out.simcc_x.data, sy = out.simcc_y.data, K = out.simcc_x.dims[1], LX = out.simcc_x.dims[2], LY = out.simcc_y.dims[2];
  return rects.map((r, bi) => {
    const kp = new Float32Array(K * 3);
    for (let k = 0; k < K; k++) {
      let bx = 0, mx = -Infinity, by = 0, my = -Infinity;
      const ox = (bi * K + k) * LX, oy = (bi * K + k) * LY;
      for (let i = 0; i < LX; i++) if (sx[ox + i] > mx) { mx = sx[ox + i]; bx = i; }
      for (let i = 0; i < LY; i++) if (sy[oy + i] > my) { my = sy[oy + i]; by = i; }
      kp[k * 3] = r.sx + (bx / 2) * r.w / W; kp[k * 3 + 1] = r.sy + (by / 2) * r.h / H; kp[k * 3 + 2] = Math.min(mx, my);
    }
    return kp;
  });
}
function handRect(kp, side) { // square close-up around a raised hand, sized from the forearm
  const b = side === 'L' ? 91 : 112, wr = side === 'L' ? 9 : 10, el = side === 'L' ? 7 : 8;
  if (kp[wr * 3 + 2] < 0.3 || kp[wr * 3 + 1] > kp[el * 3 + 1]) return null;
  const wx = kp[wr * 3], wy = kp[wr * 3 + 1], ex = kp[el * 3], ey = kp[el * 3 + 1], fore = Math.hypot(wx - ex, wy - ey);
  let cx = wx + (wx - ex) * 0.35, cy = wy + (wy - ey) * 0.35, n = 0, sx = 0, sy = 0;
  for (let i = 0; i < 21; i++) if (kp[(b + i) * 3 + 2] > 0.3) { n++; sx += kp[(b + i) * 3]; sy += kp[(b + i) * 3 + 1]; }
  if (n >= 8) { cx = sx / n; cy = sy / n; }
  const size = Math.max(fore * 1.1, 24);
  return { sx: cx - size / 2, sy: cy - size / 2, w: size, h: size };
}

// ---------- tracks: one per real person ----------
const iou = (a, b) => { const w = Math.max(0, Math.min(a.x2, b.x2) - Math.max(a.x1, b.x1)), h = Math.max(0, Math.min(a.y2, b.y2) - Math.max(a.y1, b.y1));
  const i = w * h; return i / ((a.x2 - a.x1) * (a.y2 - a.y1) + (b.x2 - b.x1) * (b.y2 - b.y1) - i + 1e-6); };
let tracks = [], nextId = 1;
export const slots = [null, null, null, null]; // slot index -> track id
const slotOf = (t) => slots.indexOf(t.id);
function boxFromKps(kp) {
  let x1 = 1e9, y1 = 1e9, x2 = -1e9, y2 = -1e9, n = 0;
  for (let k = 0; k < 23; k++) if (kp[k * 3 + 2] > 0.3) { n++; x1 = Math.min(x1, kp[k * 3]); y1 = Math.min(y1, kp[k * 3 + 1]); x2 = Math.max(x2, kp[k * 3]); y2 = Math.max(y2, kp[k * 3 + 1]); }
  if (n < 5) return null; const pw = (x2 - x1) * 0.08, ph = (y2 - y1) * 0.08;
  return { x1: x1 - pw, y1: y1 - ph * 2, x2: x2 + pw, y2: y2 + ph };
}
const neck = (t) => { const k = t.kp; if (!k || k[5 * 3 + 2] < 0.3 || k[6 * 3 + 2] < 0.3) return null;
  return { x: (k[15] + k[18]) / 2, y: (k[16] + k[19]) / 2, w: Math.hypot(k[15] - k[18], k[16] - k[19]) }; };
function samePerson(a, b) {
  if (iou(a.box, b.box) > 0.45) return true;
  const na = neck(a), nb = neck(b); if (!na || !nb) return false;
  return Math.hypot(na.x - nb.x, na.y - nb.y) < 0.6 * Math.max(na.w, nb.w, 1);
}
function dedupe() {
  const drop = new Set();
  for (let i = 0; i < tracks.length; i++) for (let j = i + 1; j < tracks.length; j++) {
    const a = tracks[i], b = tracks[j]; if (drop.has(a) || drop.has(b) || !samePerson(a, b)) continue;
    const sa = slotOf(a), sb = slotOf(b);
    if (sa >= 0 && sb >= 0) { drop.add(a.miss > b.miss ? a : b); if (a.miss > b.miss) slots[sa] = null; else slots[sb] = null; }
    else if (sa >= 0) drop.add(b); else if (sb >= 0) drop.add(a); else drop.add(a.id > b.id ? a : b);
  }
  tracks = tracks.filter((t) => !drop.has(t));
}
function handOver() { // a lost player and a new track in the same place are the same player
  for (const L of tracks) { const s = slotOf(L); if (s < 0 || L.miss < 2) continue;
    const T = tracks.find((t) => t !== L && slotOf(t) < 0 && t.miss === 0 && iou(t.box, L.box) > 0.25);
    if (T) { slots[s] = T.id; T.f = L.f; T.base = L.base; tracks = tracks.filter((t) => t !== L); } }
}
function matchDetections(dets) {
  const used = new Set();
  tracks.sort((a, b) => (slotOf(b) >= 0) - (slotOf(a) >= 0) || a.id - b.id); // players match first
  for (const t of tracks) {
    let best = -1, bi = 0.3;
    dets.forEach((d, i) => { if (!used.has(i)) { const v = iou(t.box, d); if (v > bi) { bi = v; best = i; } } });
    if (best < 0) { const cx = (t.box.x1 + t.box.x2) / 2, cy = (t.box.y1 + t.box.y2) / 2; let bd = (t.box.x2 - t.box.x1) * 0.6;
      dets.forEach((d, i) => { if (!used.has(i)) { const dd = Math.hypot((d.x1 + d.x2) / 2 - cx, (d.y1 + d.y2) / 2 - cy); if (dd < bd) { bd = dd; best = i; } } }); }
    if (best >= 0) { used.add(best); t.box = dets[best]; t.miss = 0; } else t.miss++;
  }
  dets.forEach((d, i) => { if (!used.has(i)) tracks.push({ id: nextId++, box: d, miss: 0, kp: null, f: null, hold: null }); });
  handOver();
  for (const t of tracks) if (slotOf(t) >= 0 && t.miss > 60) slots[slotOf(t)] = null;
  tracks = tracks.filter((t) => t.miss <= 8 || slotOf(t) >= 0);
}

// ---------- automatic numbering: anyone whose body is clearly seen for 1 s gets the next free player number ----------
let claiming = true, onClaim = null;
function updateSlots(t, now) {
  const k = t.kp, body = [5, 6, 11, 12].every((i) => k[i * 3 + 2] > 0.3);
  const isPlayerAlready = tracks.some((o) => o !== t && slotOf(o) >= 0 && samePerson(o, t));
  if (!claiming || slotOf(t) >= 0 || isPlayerAlready || !body) { t.hold = null; return; }
  t.hold ??= { since: now };
}
function assignNumbers(cands, now) { // numbers go left to right as seen on the TV (camera image is mirrored)
  const ready = cands.filter((t) => t.hold && now - t.hold.since >= 1000 && slotOf(t) < 0)
    .sort((a, b) => (b.box.x1 + b.box.x2) - (a.box.x1 + a.box.x2));
  for (const t of ready) { const s = slots.indexOf(null); if (s < 0) break; slots[s] = t.id; t.hold = null; onClaim?.(s); }
}

// ---------- body -> game input (per player, normalized) ----------
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
function extract(t, vw) {
  const k = t.kp, ok = (i) => k[i * 3 + 2] > 0.3, X = (i) => k[i * 3], Y = (i) => k[i * 3 + 1];
  if (!(ok(5) && ok(6) && ok(11) && ok(12))) return null;
  const shx = (X(5) + X(6)) / 2, shy = (Y(5) + Y(6)) / 2, hx = (X(11) + X(12)) / 2, hy = (Y(11) + Y(12)) / 2;
  const torso = Math.hypot(shx - hx, shy - hy); if (torso < 8) return null;
  const feet = ok(15) && ok(16) ? (Y(15) + Y(16)) / 2 : ok(15) ? Y(15) : ok(16) ? Y(16) : null;
  const b = (t.base ??= { torso, hipY: hy, footY: feet, leg: feet != null ? feet - hy : null });
  if (b.footY == null && feet != null) { b.footY = feet; b.leg = feet - hy; }
  // crouch: legs fold (hip-to-feet shrinks) or the hips drop below standing height (sitting, lying on the floor)
  const byLeg = feet != null && b.leg > 0 ? (1 - (feet - hy) / b.leg) / 0.5 : 0;
  const byHip = (hy - b.hipY) / (b.torso * 0.9);
  const crouch = clamp(Math.max(byLeg, byHip), 0, 1);
  const jump = clamp(feet != null && b.footY != null ? (b.footY - feet) / (b.torso * 0.35) : (b.hipY - hy) / (b.torso * 0.5), 0, 1);
  if (crouch < 0.15 && jump < 0.1) { // standing: slowly follow the person moving nearer/farther
    const a = 0.03; b.torso += (torso - b.torso) * a; b.hipY += (hy - b.hipY) * a;
    if (feet != null) { b.footY = b.footY == null ? feet : b.footY + (feet - b.footY) * a; b.leg = b.leg == null ? feet - hy : b.leg + (feet - hy - b.leg) * a; }
  }
  const hand = (w, def) => (ok(w) ? [clamp(-(X(w) - shx) / b.torso, -3, 3), clamp(-(Y(w) - shy) / b.torso, -3, 3)] : def);
  return {
    x: clamp((0.5 - hx / vw) * 2 * 1.3, -1, 1), crouchDepth: crouch, jumpHeight: jump,
    lean: clamp((-(shx - hx) / b.torso) * 2, -1, 1), leftHand: hand(9, [-0.4, -0.9]), rightHand: hand(10, [0.4, -0.9]),
  };
}
const lastIn = [null, null, null, null];
/** Current input packet for every claimed slot. A player not seen for 150 ms keeps their spot but is marked lost. */
export function inputs(now = performance.now()) {
  const out = [];
  slots.forEach((id, s) => {
    if (id === null) return;
    const l = lastIn[s];
    if (l && now - l.at < 150) out.push({ slotId: s, ...l.v, actionState: 'tracking' });
    else out.push({ ...idleInput(s), x: l ? l.v.x : idleInput(s).x, actionState: 'lost' });
  });
  return out;
}

// ---------- one camera frame at a time (frames arrive from the phone) ----------
let hands = true, latest = [], vwH = [0, 0], frame = 0, last = performance.now();
export const stats = { fps: 0, people: 0, gpu: !!navigator.gpu, model: '' };
export function setClaiming(v) { claiming = v; }
export function setHands(v) { hands = v; }
export function release(s) { slots[s] = null; lastIn[s] = null; }
export function init(models, cb) { M = models; onClaim = cb.onClaim; }
/** New room: forget every person and player number. */
export function reset() { tracks = []; slots.fill(null); lastIn.fill(null); latest = []; frame = 0; }
/** Tracks one frame (video, image or ImageBitmap) and returns the input packets of every numbered player. */
export async function track(source) {
  src = source;
  const vw = src.videoWidth || src.naturalWidth || src.width, vh = src.videoHeight || src.naturalHeight || src.height;
  if (!(vw > 0)) return inputs();
  const now = performance.now(); vwH = [vw, vh];
  try {
    if (frame % 3 === 0 || tracks.length === 0 || tracks.some((t) => t.miss > 0 && !(t.weak >= 3))) { matchDetections(await detect(vw, vh)); dedupe(); }
    else for (const t of tracks) { const b = t.kp && boxFromKps(t.kp); if (b) { b.score = t.box.score; t.box = b; t.miss = 0; } }
    // players first, then the most confident others (max 4). Ghosts (bags, chairs, half people) stay tracked but hidden.
    const active = tracks.filter((t) => (t.weak || 0) < 3 || slotOf(t) >= 0 || frame % 10 === 0)
      .sort((a, b) => (slotOf(b) >= 0) - (slotOf(a) >= 0) || (a.weak >= 3) - (b.weak >= 3) || b.box.score - a.box.score).slice(0, MAXP);
    if (active.length) {
      const res = await poses(M.pose, active.map((t) => cropRect(t.box)));
      const jobs = [];
      if (hands && M.hand) res.forEach((kp, i) => { for (const side of ['L', 'R']) { const r = handRect(kp, side); if (r) jobs.push({ i, side, r }); } });
      if (jobs.length) { const hk = await poses(M.hand, jobs.map((j) => j.r), HS, HS, handCtx);
        jobs.forEach((j, n) => res[j.i].set(hk[n], (j.side === 'L' ? 91 : 112) * 3)); }
      active.forEach((t, i) => {
        const raw = res[i]; if (!t.f) t.f = Array.from({ length: 133 * 2 }, () => new OneEuro());
        for (let k = 0; k < 133; k++) { raw[k * 3] = t.f[k * 2].f(raw[k * 3], now); raw[k * 3 + 1] = t.f[k * 2 + 1].f(raw[k * 3 + 1], now); }
        let bc = 0; for (let k = 0; k < 17; k++) bc += raw[k * 3 + 2]; t.weak = bc / 17 < 0.35 ? (t.weak || 0) + 1 : 0;
        t.kp = raw; updateSlots(t, now);
        const s = slotOf(t); if (s >= 0 && !t.weak) { const v = extract(t, vw); if (v) lastIn[s] = { v, at: now }; }
      });
      if (claiming) assignNumbers(active.filter((t) => !t.weak), now);
      dedupe();
    }
    latest = active.filter((t) => tracks.includes(t) && !t.weak);
    stats.people = latest.length;
  } catch (e) { console.error(e); }
  const dt = now - last; last = now; stats.fps = stats.fps * 0.9 + 0.1 * (1000 / Math.max(dt, 1)); frame++;
  return inputs();
}

// ---------- skeletons for the phone preview and the TV ----------
// Only draw what the model is sure about: a wrong joint looks worse than a missing one.
const SHOW = 0.45;
function handOk(kp, k) { // fingers only when the whole hand is clear
  if (k < 91) return true; const b = k < 112 ? 91 : 112; let c = 0; for (let i = 0; i < 21; i++) c += kp[(b + i) * 3 + 2]; return c / 21 > 0.5;
}
/** People in view as packed points, normalized: x 0..1 mirrored (like a mirror), y in the same units (0..vh/vw). */
export function skeletons(now = performance.now()) {
  const [vw, vh] = vwH; if (!vw) return { a: 0.5625, people: [] };
  const people = latest.filter((t) => t.kp).map((t) => ({
    i: t.id % 1000, s: slotOf(t), ready: t.hold ? Math.min(1, (now - t.hold.since) / 1000) : 0,
    p: PICK.map((k) => (t.kp[k * 3 + 2] > SHOW && handOk(t.kp, k) ? [1 - t.kp[k * 3] / vw, t.kp[k * 3 + 1] / vw] : null)),
  }));
  return { a: vh / vw, people };
}
