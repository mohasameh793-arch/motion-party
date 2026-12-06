// Vinyl-toy characters (from the approved design): built from rounded primitives, one joint group per limb.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';

export const vinyl = (c, o = {}) => new THREE.MeshPhysicalMaterial({ color: c, roughness: 0.32, clearcoat: 1, clearcoatRoughness: 0.12, ...o });
export const glow = (c, i = 2.2) => new THREE.MeshStandardMaterial({ color: c, emissive: c, emissiveIntensity: i });

const shadow = (m) => { m.castShadow = true; m.receiveShadow = true; return m; };
const rbox = (w, h, d, m, r = 0.06) => shadow(new THREE.Mesh(new RoundedBoxGeometry(w, h, d, 3, r), m));
const ball = (r, m) => shadow(new THREE.Mesh(new THREE.SphereGeometry(r, 28, 20), m));
function limb(r, len, m) { // pivot at the top, hangs down
  const p = new THREE.Group();
  const c = shadow(new THREE.Mesh(new THREE.CapsuleGeometry(r, len, 6, 14), m));
  c.position.y = -(len / 2 + r * 0.6); p.add(c); return p;
}

function headgear(head, kind, type, accent, primary) {
  const top = type === 'bot' ? 0.27 : type === 'ninja' ? 0.36 : 0.32, front = type === 'bot' ? 0.3 : 0.2, A = vinyl(accent);
  if (kind === 'visor') { const v = rbox(type === 'bot' ? 0.6 : 0.56, 0.14, 0.24, glow(accent, 2.6), 0.06); v.position.set(0, 0.04, front); head.add(v); }
  if (kind === 'cap') {
    const capTop = shadow(new THREE.Mesh(new THREE.SphereGeometry(0.33, 28, 14, 0, Math.PI * 2, 0, Math.PI / 2), A)); capTop.position.y = top - 0.26; head.add(capTop);
    const brim = rbox(0.4, 0.04, 0.3, A, 0.02); brim.position.set(0, top - 0.25, front + 0.16); head.add(brim);
  }
  if (kind === 'crown') {
    const gold = vinyl('#F2B705', { metalness: 0.5, roughness: 0.25 });
    const band = shadow(new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 0.1, 24, 1, true), gold)); band.position.y = top + 0.02; head.add(band);
    for (let i = 0; i < 5; i++) { const a = (i / 5) * Math.PI * 2, s = shadow(new THREE.Mesh(new THREE.ConeGeometry(0.05, 0.14, 8), gold));
      s.position.set(Math.sin(a) * 0.18, top + 0.13, Math.cos(a) * 0.18); head.add(s); }
    const gem = ball(0.035, glow(primary, 2)); gem.position.set(0, top + 0.03, 0.2); head.add(gem);
  }
  if (kind === 'headphones') {
    const side = type === 'bot' ? 0.36 : 0.34;
    const bandM = shadow(new THREE.Mesh(new THREE.TorusGeometry(side, 0.035, 10, 32, Math.PI), vinyl('#22252b'))); bandM.position.y = 0.02; head.add(bandM);
    for (const s of [-1, 1]) { const cup = shadow(new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.08, 20), A)); cup.rotation.z = Math.PI / 2; cup.position.set(side * s, 0, 0); head.add(cup); }
  }
}

/** c = { archetypeId, primaryColor, accentColor, accessory } -> joints object (root is the THREE.Group to add to a scene). */
export function makeChar({ archetypeId: type, primaryColor: primary, accentColor: accent, accessory = 'none' }) {
  const P = vinyl(primary), A = vinyl(accent), D = vinyl('#22252b'), S = vinyl('#d9a27c'), W = vinyl('#EDEDE8');
  const root = new THREE.Group(), body = new THREE.Group(); root.add(body);
  const j = { root, body };
  const legM = type === 'bot' ? A : D;
  for (const s of [-1, 1]) {
    const k = s < 0 ? 'L' : 'R';
    const thigh = limb(0.12, 0.32, legM); thigh.position.set(0.16 * s, 1.09, 0);
    const shin = limb(0.11, 0.3, legM); shin.position.y = -0.52; thigh.add(shin);
    const shoe = rbox(type === 'hooper' ? 0.27 : 0.21, 0.15, type === 'hooper' ? 0.42 : 0.33, type === 'hooper' ? W : A, 0.06);
    shoe.position.set(0, -0.5, 0.06); shin.add(shoe);
    if (type === 'hooper') { const sole = rbox(0.28, 0.05, 0.43, P, 0.02); sole.position.y = -0.07; shoe.add(sole); }
    body.add(thigh); j['thigh' + k] = thigh; j['shin' + k] = shin;
  }
  const spine = new THREE.Group(); spine.position.y = 1.09; body.add(spine); j.spine = spine;
  const torsoR = type === 'hooper' ? 0.33 : type === 'bot' ? 0.3 : 0.27;
  const torso = shadow(new THREE.Mesh(new THREE.CapsuleGeometry(torsoR, 0.3, 6, 18), type === 'ninja' ? D : P));
  torso.position.y = 0.42; spine.add(torso);
  for (const s of [-1, 1]) {
    const k = s < 0 ? 'L' : 'R';
    const arm = limb(0.085, 0.26, type === 'ninja' ? D : P); arm.position.set((torsoR + 0.1) * s, 0.66, 0);
    const fore = limb(0.08, 0.24, type === 'bot' ? A : type === 'hooper' ? P : S); fore.position.y = -0.42; arm.add(fore);
    const hand = ball(0.095, type === 'bot' ? A : S); hand.position.y = -0.42; fore.add(hand);
    if (type === 'ninja') { const wrap = shadow(new THREE.Mesh(new THREE.CylinderGeometry(0.095, 0.095, 0.14, 16), A)); wrap.position.y = -0.3; fore.add(wrap); }
    if (type === 'runner') { const t = shadow(new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 0.04, 16), glow(accent))); t.position.y = -0.2; arm.add(t); }
    spine.add(arm); j['arm' + k] = arm; j['fore' + k] = fore;
  }
  const head = new THREE.Group(); head.position.y = 0.92; spine.add(head); j.head = head;

  if (type === 'runner') {
    head.add(ball(0.32, P));
    const fin = rbox(0.06, 0.16, 0.4, A, 0.03); fin.position.set(0, 0.3, -0.02); if (accessory !== 'crown' && accessory !== 'cap') head.add(fin);
    const stripe = rbox(0.06, 0.5, 0.06, glow(accent, 2), 0.02); stripe.position.set(0, 0.42, torsoR - 0.01); spine.add(stripe);
  } else if (type === 'bot') {
    head.add(rbox(0.66, 0.54, 0.54, P, 0.16));
    const screen = rbox(0.5, 0.3, 0.06, D, 0.05); screen.position.set(0, 0.02, 0.27); head.add(screen);
    for (const s of [-1, 1]) { const e = ball(0.055, glow(accent, 3)); e.position.set(0.11 * s, 0.03, 0.31); head.add(e); }
    if (accessory === 'none' || accessory === 'visor') {
      const ant = shadow(new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.22), A)); ant.position.y = 0.37; head.add(ant);
      const tip = ball(0.05, glow(accent, 3)); tip.position.y = 0.5; head.add(tip);
    }
    for (const s of [-1, 1]) {
      const tank = shadow(new THREE.Mesh(new THREE.CapsuleGeometry(0.1, 0.3, 6, 14), A)); tank.position.set(0.13 * s, 0.45, -0.34); spine.add(tank);
      const fl = shadow(new THREE.Mesh(new THREE.ConeGeometry(0.08, 0.2, 14), glow('#F2B705', 3))); fl.rotation.x = Math.PI; fl.position.set(0.13 * s, 0.12, -0.34); spine.add(fl);
    }
  } else if (type === 'ninja') {
    const hood = ball(0.34, D); hood.scale.set(1, 1.05, 1); head.add(hood);
    const face = rbox(0.4, 0.12, 0.12, S, 0.05); face.position.set(0, 0.03, 0.27); head.add(face);
    for (const s of [-1, 1]) { const e = ball(0.03, vinyl('#111')); e.position.set(0.08 * s, 0.03, 0.335); head.add(e); }
    const band = shadow(new THREE.Mesh(new THREE.TorusGeometry(0.335, 0.035, 10, 40), P)); band.rotation.x = Math.PI / 2 - 0.15; band.position.y = 0.13; head.add(band);
    const scarf = new THREE.Group(); scarf.position.set(0, 0.75, -0.2); spine.add(scarf); j.scarf = scarf;
    const s1 = rbox(0.18, 0.06, 0.7, P, 0.03); s1.position.z = -0.35; s1.rotation.x = -0.35; scarf.add(s1);
    const s2 = rbox(0.14, 0.05, 0.5, P, 0.03); s2.position.set(0.12, -0.12, -0.5); s2.rotation.set(-0.6, 0.3, 0); scarf.add(s2);
  } else { // hooper
    head.add(ball(0.31, S));
    for (const s of [-1, 1]) { const e = ball(0.035, vinyl('#111')); e.position.set(0.1 * s, 0.02, 0.29); head.add(e); }
    const hood = rbox(0.5, 0.22, 0.2, P, 0.09); hood.position.set(0, 0.76, -0.26); spine.add(hood);
    const pocket = rbox(0.36, 0.14, 0.05, A, 0.03); pocket.position.set(0, 0.25, torsoR - 0.01); spine.add(pocket);
  }
  headgear(head, accessory, type, accent, primary);
  return j;
}

/** Frees GPU memory when a character is rebuilt (new colours / archetype). */
export function disposeChar(j) {
  j.root.traverse((o) => { if (o.isMesh) { o.geometry.dispose(); o.material.dispose(); } });
}

// crouch 0..1, jump metres, lean -1..1, aL/aR arm raise radians (0 down, PI overhead), bend forearm
export function pose(j, { crouch = 0, jump = 0, lean = 0, aL = 0.2, aR = 0.2, bend = 0.2 } = {}) {
  j.body.position.y = -0.42 * crouch + jump;
  j.thighL.rotation.x = j.thighR.rotation.x = -1.25 * crouch - 0.5 * Math.min(jump, 0.6);
  j.shinL.rotation.x = j.shinR.rotation.x = 2.3 * crouch + 1.0 * Math.min(jump, 0.6);
  j.thighL.rotation.z = -0.25 * Math.max(lean, 0) - 0.08; j.thighR.rotation.z = 0.25 * Math.max(-lean, 0) + 0.08;
  j.spine.rotation.x = 0.4 * crouch; j.spine.rotation.z = -0.22 * lean;
  j.body.position.x = 0.25 * lean;
  j.armL.rotation.z = -aL; j.armR.rotation.z = aR;
  j.armL.rotation.x = j.armR.rotation.x = -0.9 * crouch;
  j.foreL.rotation.x = j.foreR.rotation.x = -bend;
  j.head.rotation.x = -0.25 * crouch;
}

/** Turns a network input packet into a pose. Hands are wrist minus shoulder centre in torso lengths (x screen-right, y up). */
export function poseFromInput(inp) {
  const vL = [inp.leftHand[0] + 0.35, inp.leftHand[1]], vR = [inp.rightHand[0] - 0.35, inp.rightHand[1]];
  const clampA = (a) => Math.max(-0.4, Math.min(3.0, a));
  return {
    crouch: inp.crouchDepth, jump: inp.jumpHeight * 0.9, lean: Math.max(-1, Math.min(1, inp.lean * 1.5)),
    aL: clampA(Math.atan2(-vL[0], -vL[1])), aR: clampA(Math.atan2(vR[0], -vR[1])), bend: 0.3,
  };
}
