// Simple player skeletons, drawn the same way on the phone preview and the TV:
// one thick line per limb in the player's colour, a white dot on each joint, blue fingers, a big number above the head.
// Packed points (59): 0..16 = body (COCO order), 17..37 = left hand, 38..58 = right hand. Missing point = null.
import { SLOT_COLORS } from '@mpg/shared';

export const N_PTS = 59;
export const PICK = [...Array(17).keys(), ...Array.from({ length: 42 }, (_, i) => 91 + i)]; // whole-body index of each packed point
const LIMBS = [[5, 6], [5, 7], [7, 9], [6, 8], [8, 10], [5, 11], [6, 12], [11, 12], [11, 13], [13, 15], [12, 14], [14, 16]];
const JOINTS = [0, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16];
const FINGERS = [[0, 1, 2, 3, 4], [0, 5, 6, 7, 8], [0, 9, 10, 11, 12], [0, 13, 14, 15, 16], [0, 17, 18, 19, 20]];
const BLUE = '#3FA9FF', GREY = '#8c9099';

/** people: [{ s: slot or -1, p: [[x,y] | null] * 59 in canvas pixels, ready: 0..1 numbering progress }] */
export function drawSkeletons(g, people, unit, t = performance.now()) {
  g.lineCap = 'round'; g.lineJoin = 'round';
  for (const { s, p, ready } of people) {
    const col = s >= 0 ? SLOT_COLORS[s] : GREY, P = (i) => p[i];
    const seg = (a, b) => { const A = P(a), B = P(b); if (A && B) { g.moveTo(A[0], A[1]); g.lineTo(B[0], B[1]); } };
    const sh = P(5) && P(6) ? [(P(5)[0] + P(6)[0]) / 2, (P(5)[1] + P(6)[1]) / 2] : null;
    // body: thick coloured lines (+ neck to the nose)
    g.strokeStyle = col; g.lineWidth = unit * 1.6; g.beginPath();
    for (const [a, b] of LIMBS) seg(a, b);
    if (sh && P(0)) { g.moveTo(sh[0], sh[1]); g.lineTo(P(0)[0], P(0)[1]); }
    g.stroke();
    // fingers: thin blue lines
    g.strokeStyle = BLUE; g.lineWidth = unit * 0.45; g.beginPath();
    for (const base of [17, 38]) for (const ch of FINGERS) for (let i = 1; i < ch.length; i++) seg(base + ch[i - 1], base + ch[i]);
    g.stroke();
    // joints: white dots (smaller on fingers)
    g.fillStyle = '#fff'; g.beginPath();
    for (const k of JOINTS) { const A = P(k); if (A) { g.moveTo(A[0] + unit * 0.75, A[1]); g.arc(A[0], A[1], unit * 0.75, 0, 7); } }
    for (let k = 17; k < N_PTS; k++) { const A = P(k); if (A) { g.moveTo(A[0] + unit * 0.25, A[1]); g.arc(A[0], A[1], unit * 0.25, 0, 7); } }
    g.fill();
    // floating number above the head
    const head = P(0) ?? sh; if (!head) continue;
    const span = sh && P(11) ? Math.hypot(sh[0] - P(11)[0], sh[1] - P(11)[1]) : unit * 12;
    const R = Math.max(unit * 3.2, span * 0.28), cx = head[0], cy = Math.max(R + 4, head[1] - span * 0.75 + Math.sin(t / 300 + s) * unit * 0.5);
    g.fillStyle = s >= 0 ? col : '#2a2d34'; g.beginPath(); g.arc(cx, cy, R, 0, 7); g.fill();
    g.lineWidth = R * 0.14; g.strokeStyle = '#fff'; g.beginPath(); g.arc(cx, cy, R, 0, 7); g.stroke();
    if (s < 0 && ready > 0) { g.strokeStyle = '#F2B705'; g.lineWidth = R * 0.2; g.beginPath(); g.arc(cx, cy, R * 1.22, -Math.PI / 2, -Math.PI / 2 + ready * Math.PI * 2); g.stroke(); }
    g.fillStyle = '#fff'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = `900 ${R * 1.25}px Nunito, system-ui, sans-serif`;
    g.fillText(s >= 0 ? String(s + 1) : '?', cx, cy + R * 0.06);
  }
}
