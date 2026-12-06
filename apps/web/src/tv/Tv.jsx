import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import QRCode from 'qrcode';
import { ARCHETYPE_NAMES, MODES, SLOT_COLORS, idleInput, laneOf } from '@mpg/shared';
import { host } from '../common/net.js';
import { makeChar, disposeChar, pose, poseFromInput, glow } from '../common/chars.js';
import { buildArena, wallTemplates, qrBoard } from './arena.js';
import * as sfx from '../common/sfx.js';
import { drawSkeletons } from '../common/skeleton.js';
import './tv.css';

const WORLD_X = 2.7; // input x -1..1 -> metres
const CUE = { duck: 'DUCK', jump: 'JUMP', ledge: 'JUMP HIGH', lane: (l) => (l < 0 ? 'GO LEFT' : l > 0 ? 'GO RIGHT' : 'GO CENTRE') };
const cueOf = (w) => (w.kind === 'lane' ? CUE.lane(w.lane) : CUE[w.kind]);
const mmss = (s) => `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

export default function Tv() {
  const snap = useRef(null);          // latest server state (read every frame by the 3D scene)
  const heads = useRef([]);           // slot -> head world position, for HTML tags/stamps
  const [hud, setHud] = useState(null);
  const [code, setCode] = useState('');
  const [err, setErr] = useState('');
  const [sound, setSound] = useState(false);
  const [stamps, setStamps] = useState([]);
  const [qr, setQr] = useState(null);
  const sk = useRef(null);           // latest skeletons from the camera phone
  const prev = useRef({ phase: '', count: 0, lanes: [], jumps: [], walls: 0 });

  useEffect(() => {
    let n = 0;
    const c = host((m) => {
      if (m.t === 'room') { setCode(m.code); const cv = document.createElement('canvas');
        QRCode.toCanvas(cv, `${location.origin}${import.meta.env.BASE_URL}?phone&room=${m.code}`, { width: 600, margin: 2, color: { dark: '#1B1D22', light: '#EDEDE8' } }).then(() => setQr(cv)); }
      else if (m.t === 'error') setErr(m.message);
      else if (m.t === 'sk') sk.current = { ...m, at: performance.now() };
      else if (m.t === 'state') { snap.current = m; onState(m); if (++n % 6 === 0) setHud(m); }
    });
    return () => c.close();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  function onState(m) { // sounds + score stamps, driven by server events and phase changes
    const p = prev.current;
    if (m.phase !== p.phase) {
      if (m.phase === 'IN_GAME') sfx.whistle();
      if (m.phase === 'ROUND_RESULTS') sfx.buzzer();
      setHud(m); p.phase = m.phase;
    }
    if (m.phase === 'COUNTDOWN') { const c = Math.ceil(m.countdown); if (c !== p.count && c > 0) sfx.beep(false); p.count = c; }
    const pan = (slot) => { const pl = m.players.find((q) => q.slotId === slot); return pl ? pl.input.x : 0; };
    for (const e of m.events) {
      if (e.kind === 'perfect') sfx.cheer(pan(e.slotId)); else if (e.kind === 'clear') sfx.chime(pan(e.slotId)); else sfx.slap(pan(e.slotId));
      const id = Math.random();
      const text = e.kind === 'perfect' ? 'PERFECT' : e.kind === 'clear' ? 'CLEAR' : e.kind === 'hit' ? 'OUCH' : 'OUT';
      setStamps((s) => [...s.slice(-7), { id, slot: e.slotId, text, pts: e.points, kind: e.kind }]);
      setTimeout(() => setStamps((s) => s.filter((x) => x.id !== id)), 1100);
    }
    if (m.phase === 'IN_GAME') {
      if (m.walls.length > p.walls && m.walls.some((w) => w.z < -35)) sfx.twang(0);
      p.walls = m.walls.length;
      for (const pl of m.players) {
        const lane = laneOf(pl.input.x); if (p.lanes[pl.slotId] !== undefined && lane !== p.lanes[pl.slotId]) sfx.squeak(pl.input.x); p.lanes[pl.slotId] = lane;
        if (p.jumps[pl.slotId] > 0.3 && pl.input.jumpHeight < 0.1) sfx.thud(pl.input.x); p.jumps[pl.slotId] = pl.input.jumpHeight;
      }
    }
  }

  const phase = hud?.phase ?? 'LOBBY_WAITING';
  const players = hud?.players ?? [];
  const joining = phase === 'LOBBY_WAITING' || phase === 'PLAYER_DETECTION';
  const mode = MODES.find((x) => x.id === hud?.mode);
  const next = hud?.walls.find((w) => !w.resolved);
  const teamStreak = Math.max(0, ...players.map((p) => p.streak));

  return (
    <div className="tv">
      <Canvas shadows dpr={[1, 1.5]} camera={{ position: [0, 3, 9.2], fov: 42, near: 0.1, far: 100 }} onCreated={({ camera }) => camera.lookAt(0, 1.5, -3)}>
        <Scene snap={snap} heads={heads} qr={phase === 'LOBBY_WAITING' ? qr : null} />
      </Canvas>
      <Tags heads={heads} snap={snap} stamps={stamps} joining={joining} />
      {!sound && (
        <div className="soundgate"><button autoFocus className="btn pri" onClick={() => setSound(sfx.enableSound())}>Press OK to turn on sound</button></div>
      )}
      {err && <div className="tverr" role="alert">{err}</div>}
      {phase === 'LOBBY_WAITING' && (
        <div className="lobby"><h1>Room {code || '…'}</h1>
          <p>On a phone open <b>{location.host + import.meta.env.BASE_URL.replace(/\/$/, '')}</b>, tap <b>This is the camera phone</b>, then scan this code</p></div>
      )}
      {phase === 'PLAYER_DETECTION' && (
        <div className="steps">
          <h2>Phone connected ✓</h2>
          <ol>
            <li>Stand the phone under the TV, <b>back camera</b> facing the room</li>
            <li>Everyone steps back about <b>3 metres</b></li>
            <li>Stand still for a second: you get a <b>number</b> and a <b>colour</b> above your head</li>
            <li><b>Jump once</b>, everyone, to start</li>
          </ol>
          <JumpLine hud={hud} />
        </div>
      )}
      {(phase === 'PLAYER_DETECTION' || phase === 'CHARACTER_SELECT' || phase === 'MODE_SELECT') && <Mirror sk={sk} big={phase === 'PLAYER_DETECTION'} full={players.length >= 4} />}
      {phase === 'CHARACTER_SELECT' && <div className="lobby top"><h1>Pick your look</h1><p>Dress up on the phone, or everyone jump once to start</p><JumpLine hud={hud} /></div>}
      {phase === 'MODE_SELECT' && <div className="lobby top"><h1>{mode?.name}</h1><p>{mode?.blurb}. Everyone jump once to start.</p><JumpLine hud={hud} /></div>}
      {(phase === 'COUNTDOWN' || phase === 'IN_GAME') && (<>
        <div className="board">
          <div><div className="lbl">Wall</div><div className="dot mid">{String(hud.wallIndex).padStart(2, '0')}/{hud.wallTotal}</div></div>
          <div><div className="lbl">{mode?.name}</div><div className="dot big">{mmss(hud.timeLeft || 90)}</div></div>
          <div><div className="lbl">Team streak</div><div className="dot mid">x{teamStreak}</div></div>
        </div>
        {next && phase === 'IN_GAME' && <div className="cue">Next wall: <span>{cueOf(next)}</span></div>}
        {phase === 'COUNTDOWN' && <div className="count dot" key={Math.ceil(hud.countdown)}>{Math.ceil(hud.countdown) || 'GO'}</div>}
      </>)}
      {phase === 'ROUND_RESULTS' && <Results players={players} hud={hud} />}
      {players.length > 0 && phase !== 'ROUND_RESULTS' && (
        <div className="cards">{players.map((p) => (
          <div key={p.slotId} className={'card' + (p.lives <= 0 && phase === 'IN_GAME' ? ' out' : '')}>
            <i style={{ background: SLOT_COLORS[p.slotId] }} />
            <div><b>{p.name}</b><small>{ARCHETYPE_NAMES[p.character.archetypeId]} · {p.input.actionState === 'lost' ? 'not seen' : `streak ${p.streak}`}</small></div>
            <div className="right"><div className="dot pts">{p.score.toLocaleString()}</div><div className="lives" aria-label={`${p.lives} lives`}>{'♥'.repeat(Math.max(0, p.lives))}</div></div>
          </div>))}</div>
      )}
    </div>
  );
}

// ---------- what the camera sees: simple coloured skeletons, mirrored, a number above each head ----------
// Shown for 30 s after people first appear, then hidden so the arena is clear. Comes back while a new person is
// still waiting for a free number.
const MIRROR_MS = 30000;
function Mirror({ sk, big, full }) {
  const cv = useRef(null), box = useRef(null), fullRef = useRef(full); fullRef.current = full;
  useEffect(() => {
    const sm = new Map(); let h, until = 0;
    const f = () => {
      h = requestAnimationFrame(f); const c = cv.current, m = sk.current; if (!c) return;
      const now = performance.now(), live = m && now - m.at < 1000;
      if (live && m.s.length && !until) until = now + MIRROR_MS;
      if (live && !fullRef.current && m.s.some((q) => q.s < 0)) until = Math.max(until, now + 3000);
      const show = !until || now < until; box.current?.classList.toggle('gone', !show); if (!show) return;
      const a = m?.a ?? 0.5625, dpr = Math.min(2, devicePixelRatio || 1), w = Math.round(c.clientWidth * dpr), hh = Math.round(w * a);
      if (c.width !== w || c.height !== hh) { c.width = w; c.height = hh; }
      const g = c.getContext('2d'); g.clearRect(0, 0, w, hh);
      const fresh = m && performance.now() - m.at < 1000, people = fresh ? m.s : [], seen = new Set();
      const out = people.map((q) => { // ease toward each new packet (phone sends ~15/s, TV draws ~60/s)
        seen.add(q.i); const prev = sm.get(q.i);
        const p = q.p.map((xy, k) => { if (!xy) return null; const o = prev?.[k]; return o ? [o[0] + (xy[0] - o[0]) * 0.35, o[1] + (xy[1] - o[1]) * 0.35] : xy; });
        sm.set(q.i, p); return { s: q.s, ready: q.r, p: p.map((xy) => xy && [xy[0] * w, xy[1] * w]) };
      });
      for (const k of sm.keys()) if (!seen.has(k)) sm.delete(k);
      drawSkeletons(g, out, w / 160);
      if (!people.length) { g.fillStyle = '#9aa0aa'; g.textAlign = 'center'; g.font = `800 ${w / 32}px Nunito, system-ui, sans-serif`;
        g.fillText(fresh ? 'Step in front of the camera' : 'Waiting for the camera…', w / 2, hh / 2); }
    };
    f(); return () => cancelAnimationFrame(h);
  }, [sk]);
  return <div ref={box} className={'mirror' + (big ? ' big' : '')}><canvas ref={cv} aria-label="Players the camera sees, with their numbers" /></div>;
}

function JumpLine({ hud }) { // who has jumped to start
  if (!hud?.players.length) return null;
  if (!hud.jumpArmed) return <div className="jumpline">Get ready…</div>;
  return (<div className="jumpline">{hud.players.map((p) => { const ok = hud.jumped.includes(p.slotId);
    return <span key={p.slotId} className={ok ? 'ok' : ''} style={{ borderColor: SLOT_COLORS[p.slotId], background: ok ? SLOT_COLORS[p.slotId] : 'transparent' }}>{p.name} {ok ? '✓' : 'jump!'}</span>; })}</div>);
}

function Results({ players, hud }) {
  const rank = [...players].sort((a, b) => b.score - a.score);
  return (
    <div className="results"><h1>{rank[0]?.name} wins!</h1>
      {rank.map((p, i) => (
        <div key={p.slotId} className="rrow"><span className="rk">{i + 1}</span><i style={{ background: SLOT_COLORS[p.slotId] }} /><b>{p.name}</b>
          <small>{p.perfects} perfect · {p.clears} clear · best streak {p.bestStreak}</small><span className="dot">{p.score.toLocaleString()}</span></div>))}
      <p>Everyone jump once to play again</p><JumpLine hud={hud} />
    </div>
  );
}

// ---------- HTML tags above heads (lobby names, score stamps), placed from 3D every frame ----------
function Tags({ heads, snap, stamps, joining }) {
  const ref = useRef(null);
  useEffect(() => {
    let h; const f = () => {
      const el = ref.current; if (el) for (const node of el.children) {
        const s = +node.dataset.slot, p = heads.current[s]; if (!p) { node.style.display = 'none'; continue; }
        node.style.display = ''; node.style.left = p.x + 'px'; node.style.top = p.y - (node.dataset.stamp ? 70 : 0) + 'px';
      }
      h = requestAnimationFrame(f);
    }; f(); return () => cancelAnimationFrame(h);
  }, [heads]);
  const players = snap.current?.players ?? [];
  return (
    <div ref={ref} className="tags">
      {joining && [0, 1, 2, 3].map((s) => { const p = players.find((q) => q.slotId === s);
        return <div key={'t' + s} data-slot={s} className={'tag' + (p ? '' : ' open')} style={p ? { background: SLOT_COLORS[s] } : undefined}>
          {p ? `${p.name}  ✓` : `Player ${s + 1} · open`}</div>; })}
      {stamps.map((st) => <div key={st.id} data-slot={st.slot} data-stamp="1" className={'stamp ' + st.kind}>{st.text}{st.pts ? <small>+{st.pts}</small> : null}</div>)}
    </div>
  );
}

// ---------- 3D ----------
function Scene({ snap, heads, qr }) {
  const { gl, scene } = useThree();
  const arena = useMemo(buildArena, []);
  useEffect(() => {
    const pm = new THREE.PMREMGenerator(gl); const env = pm.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = env; scene.environmentIntensity = 0.45; return () => { env.dispose(); pm.dispose(); };
  }, [gl, scene]);
  const board = useMemo(() => (qr ? qrBoard(qr) : null), [qr]);
  return (<>
    <color attach="background" args={['#121318']} />
    <fog attach="fog" args={['#121318', 18, 46]} />
    <primitive object={arena} />
    {board && <primitive object={board} />}
    <Walls snap={snap} />
    {[0, 1, 2, 3].map((s) => <Player key={s} slot={s} snap={snap} heads={heads} />)}
  </>);
}

function Walls({ snap }) {
  const tpl = useMemo(wallTemplates, []);
  const group = useRef(), live = useRef(new Map());
  useFrame((_, dt) => {
    const walls = snap.current?.phase === 'IN_GAME' || snap.current?.phase === 'ROUND_RESULTS' ? snap.current.walls : [];
    const seen = new Set();
    for (const w of walls) {
      seen.add(w.id); let o = live.current.get(w.id);
      if (!o) { o = tpl[w.kind === 'lane' ? 'lane' + w.lane : w.kind].clone(); o.position.z = w.z; group.current.add(o); live.current.set(w.id, o); }
      o.position.z += (w.z - o.position.z) * (1 - Math.exp(-dt * 25)); // smooth between 60 Hz server ticks
      o.visible = o.position.z < 1.6;
    }
    for (const [id, o] of live.current) if (!seen.has(id)) { group.current.remove(o); live.current.delete(id); }
  });
  return <group ref={group} />;
}

const TRAIL_N = 18;
function Player({ slot, snap, heads }) {
  const pl = useRef(null), sm = useRef(null), t = useRef(0);
  const [ch, setCh] = useState(null); // character customization, rebuilt only when it changes
  useFrame(() => { const p = snap.current?.players.find((q) => q.slotId === slot) ?? null; pl.current = p;
    const key = p ? JSON.stringify(p.character) : null; if (key !== (ch && JSON.stringify(ch))) setCh(p ? p.character : null); });
  const j = useMemo(() => (ch ? makeChar(ch) : null), [ch]);
  useEffect(() => () => j && disposeChar(j), [j]);
  const spot = useMemo(() => new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.62, 0.03, 40), new THREE.MeshStandardMaterial({ color: SLOT_COLORS[slot], roughness: 0.6 })), [slot]);
  const trail = useMemo(() => makeTrail(ch?.trail, ch?.accentColor), [ch?.trail, ch?.accentColor]);
  const v = useMemo(() => new THREE.Vector3(), []);

  useFrame(({ camera, size }, dt) => {
    t.current += dt; const p = pl.current, phase = snap.current?.phase;
    const inp = p ? p.input : idleInput(slot);
    const s = (sm.current ??= { ...inp, leftHand: [...inp.leftHand], rightHand: [...inp.rightHand], wx: inp.x * WORLD_X });
    const k = 1 - Math.exp(-dt * 18); // smooth toward the latest packet (~50 ms), never jumps
    for (const f of ['crouchDepth', 'jumpHeight', 'lean']) s[f] += (inp[f] - s[f]) * k;
    for (let i = 0; i < 2; i++) { s.leftHand[i] += (inp.leftHand[i] - s.leftHand[i]) * k; s.rightHand[i] += (inp.rightHand[i] - s.rightHand[i]) * k; }
    const prevX = s.wx; s.wx += (inp.x * WORLD_X - s.wx) * k;
    spot.position.set(p ? s.wx : idleInput(slot).x * WORLD_X, 0.015, 0.6);
    if (!j || !p) { heads.current[slot] = project(v.set(idleInput(slot).x * WORLD_X, 1.2, 0.6), camera, size); return; }
    let ps = poseFromInput(s);
    if (phase === 'ROUND_RESULTS') { const rank = [...snap.current.players].sort((a, b) => b.score - a.score).findIndex((q) => q.slotId === slot);
      ps = rank === 0 ? { jump: Math.abs(Math.sin(t.current * 5)) * 0.5, aL: 2.8, aR: 2.8 } : { aL: 0.5 + Math.sin(t.current * 6) * 0.3, aR: 0.5 + Math.cos(t.current * 6) * 0.3 }; }
    else if (inp.actionState === 'idle') ps = { aL: 0.2 + Math.sin(t.current * 1.5 + slot) * 0.05, aR: 0.2 + Math.sin(t.current * 1.5 + slot + 1) * 0.05 };
    pose(j, ps);
    j.root.position.set(s.wx, 0, 0.6);
    j.root.rotation.x = -p.hit * 0.6; j.root.position.z = 0.6 + p.hit * 0.6; // knocked back by a wall
    j.root.rotation.y = (s.wx < 0 ? 1 : -1) * 0.12;
    if (j.scarf) j.scarf.rotation.y = Math.sin(t.current * 3) * 0.25;
    j.head.getWorldPosition(v); v.y += 0.8; heads.current[slot] = project(v, camera, size);
    // trail: spawn bits behind fast moves
    if (trail) { const speed = Math.abs(s.wx - prevX) / Math.max(dt, 1e-3) + s.jumpHeight * 4;
      trail.acc += speed * dt * 6; while (trail.acc > 1) { trail.acc--; trail.spawn(s.wx, 1.0 + s.jumpHeight * 0.9 - s.crouchDepth * 0.4); }
      trail.update(dt); }
  });
  return (<>
    <primitive object={spot} />
    {j && <primitive object={j.root} />}
    {trail && j && <primitive object={trail.group} />}
  </>);
}

function project(v, camera, size) { const p = v.clone().project(camera); return { x: (p.x + 1) / 2 * size.width, y: (1 - p.y) / 2 * size.height }; }

function makeTrail(kind, color) { // pooled bits: speed lines, sparkles or flame
  if (!kind || kind === 'none') return null;
  const geo = kind === 'speed' ? new THREE.BoxGeometry(0.5, 0.04, 0.04) : kind === 'sparkles' ? new THREE.OctahedronGeometry(0.07) : new THREE.ConeGeometry(0.09, 0.25, 8);
  const mat = glow(kind === 'flame' ? '#E86A1C' : color, 2.4);
  const group = new THREE.Group(), bits = [];
  for (let i = 0; i < TRAIL_N; i++) { const m = new THREE.Mesh(geo, mat); m.visible = false; group.add(m); bits.push({ m, life: 0 }); }
  let n = 0;
  return {
    group, acc: 0,
    spawn(x, y) { const b = bits[n++ % TRAIL_N]; b.life = 0.5; b.m.visible = true; b.m.position.set(x + (Math.random() - 0.5) * 0.4, y + (Math.random() - 0.5) * 0.6, 0.3 + Math.random() * 0.4); b.m.rotation.set(0, 0, kind === 'flame' ? 0 : Math.random() * 3); },
    update(dt) { for (const b of bits) if (b.life > 0) { b.life -= dt; const s = Math.max(0, b.life / 0.5); b.m.scale.setScalar(s); if (kind === 'flame') b.m.position.y += dt * 1.2; if (b.life <= 0) b.m.visible = false; } },
  };
}
