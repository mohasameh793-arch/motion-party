// The soft-play gym at night (approved design): rubber court, high-bay lights, padded vinyl walls, shape walls.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { LANE_X } from '@mpg/shared';
import { vinyl, glow } from '../common/chars.js';

const pad = (w, h, d, c) => { const m = new THREE.Mesh(new RoundedBoxGeometry(w, h, d, 3, 0.12), vinyl(c, { roughness: 0.5, clearcoat: 0.6 })); m.castShadow = m.receiveShadow = true; return m; };

export function buildArena() {
  const g = new THREE.Group();
  g.add(new THREE.HemisphereLight('#c9d2ff', '#2a1f18', 0.35));
  for (const z of [3, -6, -15]) for (const x of [-3.5, 3.5]) {
    const fx = new THREE.Mesh(new THREE.CylinderGeometry(0.6, 0.6, 0.12, 24), glow('#fff4e0', 3)); fx.position.set(x, 9, z); g.add(fx);
    const s = new THREE.SpotLight('#fff1dc', 90, 30, 0.75, 0.6, 1.4); s.position.set(x, 8.8, z); s.target.position.set(x * 0.5, 0, z - 1);
    s.castShadow = z === 3; s.shadow.mapSize.set(1024, 1024); s.shadow.bias = -0.0004; g.add(s, s.target);
  }
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(16, 70), new THREE.MeshStandardMaterial({ color: '#1B1D22', roughness: 0.88 }));
  floor.rotation.x = -Math.PI / 2; floor.position.z = -20; floor.receiveShadow = true; g.add(floor);
  const paint = new THREE.MeshStandardMaterial({ color: '#EDEDE8', roughness: 0.9 });
  for (const x of [-LANE_X / 2, LANE_X / 2, -LANE_X * 1.5, LANE_X * 1.5]) { const l = new THREE.Mesh(new THREE.PlaneGeometry(0.07, 60), paint); l.rotation.x = -Math.PI / 2; l.position.set(x, 0.005, -22); g.add(l); }
  for (let z = 6; z > -40; z -= 2.6) for (const x of [-7.4, 7.4]) {
    const p = pad(0.5, 2.4, 2.45, '#1F4E9C'); p.position.set(x, 1.6, z); g.add(p);
    const b = pad(0.55, 0.35, 2.45, '#F2B705'); b.position.set(x, 0.2, z); g.add(b);
  }
  for (let x = -6; x <= 6; x += 2.45) { const p = pad(2.4, 3.2, 0.5, '#2E8B57'); p.position.set(x, 1.9, -38); g.add(p); }
  return g;
}

function roundRect(path, x, y, w, h, rr) {
  path.moveTo(x + rr, y); path.lineTo(x + w - rr, y); path.quadraticCurveTo(x + w, y, x + w, y + rr);
  path.lineTo(x + w, y + h - rr); path.quadraticCurveTo(x + w, y + h, x + w - rr, y + h);
  path.lineTo(x + rr, y + h); path.quadraticCurveTo(x, y + h, x, y + h - rr);
  path.lineTo(x, y + rr); path.quadraticCurveTo(x, y, x + rr, y); return path;
}
const W = 10.6, H = 3.6;
function shapeWall(color, holes) { // padded vinyl wall with cut-outs, tufting buttons and a yellow trim
  const g = new THREE.Group(), shape = roundRect(new THREE.Shape(), -W / 2, 0, W, H, 0.35);
  for (const h of holes) shape.holes.push(roundRect(new THREE.Path(), ...h, 0.3));
  const geo = new THREE.ExtrudeGeometry(shape, { depth: 0.45, bevelEnabled: true, bevelThickness: 0.14, bevelSize: 0.12, bevelSegments: 4, curveSegments: 8 });
  const m = new THREE.Mesh(geo, vinyl(color, { roughness: 0.45, clearcoat: 0.7 })); m.castShadow = m.receiveShadow = true; g.add(m);
  const btnM = vinyl(new THREE.Color(color).multiplyScalar(0.55)), btnG = new THREE.SphereGeometry(0.06, 10, 6);
  const inHole = (x, y) => holes.some(([hx, hy, hw, hh]) => x > hx - 0.25 && x < hx + hw + 0.25 && y > hy - 0.25 && y < hy + hh + 0.25);
  for (let x = -W / 2 + 0.55; x < W / 2 - 0.4; x += 0.75) for (let y = 0.5; y < H - 0.3; y += 0.75) {
    const xx = x + (Math.round(y / 0.75) % 2) * 0.375; if (inHole(xx, y) || xx > W / 2 - 0.4) continue;
    const b = new THREE.Mesh(btnG, btnM); b.position.set(xx, y, 0.6); g.add(b);
  }
  const trim = pad(W + 0.3, 0.22, 0.75, '#F2B705'); trim.position.set(0, H + 0.12, 0.22); g.add(trim);
  return g;
}

/** One template per wall kind (and lane), cloned per wall so geometry is shared. */
export function wallTemplates() {
  const t = {};
  t.duck = shapeWall('#1F4E9C', [[-4.8, 0.25, 9.6, 1.3]]); // low tunnel: duck
  for (const lane of [-1, 0, 1]) t['lane' + lane] = shapeWall('#D2362B', [[lane * LANE_X - 1.15, 0.25, 2.3, 2.95]]); // one tall gap: step into that lane
  const jump = new THREE.Group(); // foam-crumb lava trench: jump over it
  const lava = new THREE.Mesh(new THREE.BoxGeometry(10.6, 0.12, 1.6), new THREE.MeshStandardMaterial({ color: '#E8571C', emissive: '#c2370c', emissiveIntensity: 0.9, roughness: 1 }));
  lava.position.y = 0.04; jump.add(lava);
  for (const s of [-1, 1]) { const e = pad(0.3, 0.3, 1.8, '#F2B705'); e.position.set(5.45 * s, 0.15, 0); jump.add(e); }
  t.jump = jump;
  const ledge = new THREE.Group(); // padded half wall: jump high
  const block = pad(10.6, 0.75, 0.9, '#2E8B57'); block.position.y = 0.4; ledge.add(block);
  const top = pad(10.8, 0.18, 1.0, '#F2B705'); top.position.y = 0.85; ledge.add(top);
  t.ledge = ledge;
  return t;
}

/** Padded board with the room QR code, shown while players join. */
export function qrBoard(qrCanvas) {
  const g = new THREE.Group();
  const board = pad(3.6, 3.6, 0.4, '#EDEDE8'); g.add(board);
  const tex = new THREE.CanvasTexture(qrCanvas); tex.colorSpace = THREE.SRGBColorSpace; tex.magFilter = THREE.NearestFilter;
  const qr = new THREE.Mesh(new THREE.PlaneGeometry(3.0, 3.0), new THREE.MeshBasicMaterial({ map: tex, toneMapped: false })); qr.position.z = 0.22; g.add(qr);
  g.position.set(0, 3.9, -4);
  return g;
}
