import { useEffect, useRef, useState, lazy, Suspense } from 'react';
import { ARCHETYPES, ARCHETYPE_NAMES, HEADGEAR, TRAILS, PALETTE, MODES, DEFAULT_CHARACTERS } from '@mpg/shared';
import { join as joinRoom } from '../common/net.js';
import { SLOT_COLORS } from '@mpg/shared';
import { drawSkeletons } from '../common/skeleton.js';
import { scanQr } from './scan.js';
import * as vision from './vision.js';
import './phone.css';

const Studio = lazy(() => import('./Studio.jsx'));
const SLOT_COL = SLOT_COLORS;
const SETUP = new Set(['PLAYER_DETECTION', 'CHARACTER_SELECT', 'MODE_SELECT']);
const r3 = (v) => Math.round(v * 1000) / 1000;
const roomFromUrl = () => (new URLSearchParams(location.search).get('room') || '').toUpperCase().replace(/[^A-Z2-9]/g, '').slice(0, 4);
const HEAD_NAMES = { visor: 'Visor', crown: 'Crown', headphones: 'Headphones', cap: 'Cap', none: 'None' };
const TRAIL_NAMES = { speed: 'Speed lines', sparkles: 'Sparkles', flame: 'Flame', none: 'None' };

export default function Phone() {
  const [code, setCode] = useState(roomFromUrl);
  const [name, setName] = useState('');
  const [stage, setStage] = useState('join'); // join | starting | live
  const [loadMsg, setLoadMsg] = useState('');
  const [err, setErr] = useState('');
  const [snap, setSnap] = useState(null);
  const [toast, setToast] = useState(null);
  const [, tick] = useState(0);
  const net = useRef(null), video = useRef(null), stream = useRef(null), src = useRef(null), phaseRef = useRef('');
  const [scanning, setScanning] = useState(false);

  useEffect(() => { const h = setInterval(() => tick((n) => n + 1), 250); return () => clearInterval(h); }, []); // slot tiles + stats

  const phase = snap?.phase;
  useEffect(() => { phaseRef.current = phase; vision.setClaiming(phase === 'PLAYER_DETECTION'); vision.setHands(phase === 'PLAYER_DETECTION'); }, [phase]);
  const sk = useRef(null);
  const nPlayers = snap?.players.length ?? 0, seenPlayers = useRef(0);
  useEffect(() => { // "Player N detected" toast when someone new gets a number
    if (nPlayers > seenPlayers.current) { setToast(nPlayers - 1); clearTimeout(seenPlayers.h); seenPlayers.h = setTimeout(() => setToast(null), 1500); }
    seenPlayers.current = nPlayers;
  }, [nPlayers]);

  async function openCamera() { // rear camera, reused for scanning the TV code and then for body tracking
    if (stream.current) return stream.current;
    stream.current = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: 'environment', width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 60, max: 60 } } });
    video.current.srcObject = stream.current; await video.current.play().catch(() => {});
    return stream.current;
  }
  async function startScan() {
    setErr('');
    try { await openCamera(); } catch { setErr('Camera blocked. Allow camera access for this site, then try again.'); return; }
    setScanning(true);
    const found = await scanQr(video.current);
    setScanning(false);
    if (found) { setCode(found); join(found); }
  }
  async function join(c = code) {
    scanQr.cancel?.();
    setErr(''); if (c.length !== 4) { setErr('Type the 4-letter code shown on the TV.'); return; }
    setStage('starting'); setLoadMsg('Starting the camera…');
    const testImg = import.meta.env.DEV ? new URLSearchParams(location.search).get('img') : null; // dev only: a photo instead of the camera
    let source = video.current;
    if (testImg) { source = new Image(); source.src = testImg; await source.decode(); } else try { await openCamera(); }
    catch { setErr('Camera blocked. Allow camera access for this site, then try again.'); setStage('join'); return; }
    // body models: downloaded once, then kept in this phone's browser
    let models;
    try { models = await vision.loadModels((n, got, total, done) => setLoadMsg(done ? 'Starting the body tracker…' : `Downloading the body tracker (first time only)… ${total ? Math.round(got / total * 100) + '%' : Math.round(got / 1e6) + ' MB'}`)); }
    catch (e) { setErr(e.message || 'Could not load the body tracker.'); setStage('join'); return; }
    try { await navigator.wakeLock?.request('screen'); } catch { /* screen may dim, not fatal */ }
    const joined = new Promise((ok, fail) => {
      net.current = joinRoom(c, (m) => {
        if (m.t === 'state') setSnap(m);
        else if (m.t === 'joined') ok();
        else if (m.t === 'error') { setErr(m.message); fail(new Error(m.message)); }
      }, (s) => { if (s === 'closed') { setErr('Lost the connection to the TV. Reload this page to rejoin.'); fail(new Error('closed')); } });
    });
    try { await joined; } catch { net.current.close(); setStage('join'); return; }
    src.current = source;
    setErr('');
    // track on this phone: inputs every frame, skeletons for the TV ~15/s while setting up
    vision.init(models, { onClaim: (s) => net.current.send({ t: 'slot', slotId: s, name: `Player ${s + 1}` }) });
    let skAt = 0;
    const loop = async () => {
      if (net.current.ws.readyState > 1) return; // connection gone
      try {
        const p = await vision.track(source);
        if (p.length) net.current.send({ t: 'in', p });
        const now = performance.now();
        if (SETUP.has(phaseRef.current) && now - skAt > 66) { skAt = now; const k = vision.skeletons(now);
          const m = { t: 'sk', a: r3(k.a), s: k.people.map((q) => ({ i: q.i, s: q.s, r: r3(q.ready), p: q.p.map((xy) => xy && [r3(xy[0]), r3(xy[1])]) })) };
          net.current.send(m); sk.current = { ...m, at: now }; }
      } catch (e) { console.error(e); }
      requestAnimationFrame(loop);
    };
    loop();
    setStage('live');
  }

  const send = (m) => net.current?.send(m);
  const players = snap?.players ?? [];

  return (
    <div className="ph">
      <div className="band" />
      <video ref={video} playsInline muted className={scanning ? "cam scan" : "cam"} />
      {toast !== null && <div className="toast" role="status"><Check /> <div>Player {toast + 1} detected<small>Stay in view</small></div></div>}
      {err && <div className="err" role="alert">{err}</div>}
      {stage !== 'live' ? (
        <JoinScreen {...{ code, setCode, name, setName, join: () => join(), busy: stage === 'starting', loadMsg, scanning, startScan, fromLink: !!roomFromUrl() }} />
      ) : !snap ? <p className="sub">Connecting to the TV…</p>
        : phase === 'PLAYER_DETECTION' || phase === 'LOBBY_WAITING' ? <Detect players={players} send={send} src={src} sk={sk} />
        : phase === 'CHARACTER_SELECT' ? <Characters players={players} send={send} />
        : phase === 'MODE_SELECT' ? <Modes snap={snap} send={send} />
        : phase === 'ROUND_RESULTS' ? <Results players={players} send={send} />
        : <Playing snap={snap} />}
    </div>
  );
}

const Check = () => (<svg width="26" height="26" viewBox="0 0 26 26" aria-hidden="true"><circle cx="13" cy="13" r="12" fill="#fff" /><path d="M7 13.5l4 4 8-9" stroke="#2E8B57" strokeWidth="3.2" fill="none" strokeLinecap="round" strokeLinejoin="round" /></svg>);

function JoinScreen({ code, setCode, name, setName, join, busy, loadMsg, scanning, startScan, fromLink }) {
  if (busy) return (<><h2>Joining room {code}</h2><p className="sub prog" aria-live="polite">{loadMsg}</p></>);
  return (<>
    <h2>{fromLink ? `Join room ${code}` : 'Scan the code on the TV'}</h2>
    <p className="sub">{fromLink ? 'This phone becomes the camera that watches the players.' : 'Point the back camera at the QR code on the TV.'}</p>
    {!fromLink && (scanning
      ? <div className="scanhole" aria-label="Camera is looking for the QR code" />
      : <button className="btn pri" onClick={startScan}>Open camera and scan</button>)}
    {fromLink && <button className="btn pri" onClick={join}>Join</button>}
    {!fromLink && <>
      <div className="or">or type the code on the TV</div>
      <input id="code" aria-label="Room code" className="codein" value={code} maxLength={4} autoCapitalize="characters" autoComplete="off" placeholder="····"
        onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z2-9]/g, '').slice(0, 4))} />
      <button className="btn sec" onClick={join} disabled={code.length !== 4}>Join</button>
    </>}
    <div className="grow" />
    <div className="hint"><svg width="40" height="40" viewBox="0 0 40 40" aria-hidden="true"><rect x="13" y="4" width="14" height="26" rx="3" fill="none" stroke="#F2B705" strokeWidth="3" /><circle cx="20" cy="11" r="3" fill="#F2B705" /><path d="M6 36h28" stroke="#9aa0aa" strokeWidth="3" strokeLinecap="round" /></svg>
      After joining, stand the phone under the TV with the back camera facing the room. Everyone steps back about 3 metres.</div>
  </>);
}

function Detect({ players, send, src, sk }) {
  const cv = useRef(null);
  useEffect(() => { // camera (mirrored, like the TV) + the tracked skeletons
    let h; const f = () => {
      h = requestAnimationFrame(f); const c = cv.current, s = src.current; if (!c || !s) return;
      const vw = s.videoWidth || s.naturalWidth, vh = s.videoHeight || s.naturalHeight; if (!vw) return;
      if (c.width !== vw) { c.width = vw; c.height = vh; }
      const g = c.getContext('2d'); g.save(); g.translate(vw, 0); g.scale(-1, 1); g.drawImage(s, 0, 0, vw, vh); g.restore();
      g.fillStyle = '#0008'; g.fillRect(0, 0, vw, vh);
      const m = sk.current; if (m && performance.now() - m.at < 1000)
        drawSkeletons(g, m.s.map((q) => ({ s: q.s, ready: q.r, p: q.p.map((xy) => xy && [xy[0] * vw, xy[1] * vw]) })), vw / 160);
    }; f(); return () => cancelAnimationFrame(h);
  }, [src, sk]);
  return (<>
    <h2>Stand in view</h2>
    <p className="sub">Each player stands still for one second and gets a number and a colour, shown above their head on the TV. Then everyone jumps once to start. Characters are optional.</p>
    <div className="preview"><canvas ref={cv} aria-label="Camera view with tracked players" /></div>
    <div className="slots">
      {[0, 1, 2, 3].map((s) => {
        const p = players.find((q) => q.slotId === s), lock = !!p;
        return (
          <button key={s} className={'slot' + (lock ? ' lock' : '')} style={lock ? { background: SLOT_COL[s] } : undefined}
            onClick={() => { if (lock && confirm(`Free slot ${s + 1}?`)) { vision.release(s); send({ t: 'unslot', slotId: s }); } }}
            aria-label={lock ? `Player ${s + 1} taken. Tap to free it.` : `Player ${s + 1} open`}>
            <span className="n">{s + 1}</span><span className="s">{lock ? (p?.name ?? 'Found ✓') : 'Open'}</span>
          </button>);
      })}
    </div>
    <p className="tiny">tracking {vision.stats.fps.toFixed(0)} frames/s · {vision.stats.people} people</p>
    <button className="btn ghost" disabled={!players.length} onClick={() => send({ t: 'phase', phase: 'CHARACTER_SELECT' })}>Change characters (optional)</button>
  </>);
}

function Characters({ players, send }) {
  const [sel, setSel] = useState(players[0]?.slotId ?? 0);
  const [drafts, setDrafts] = useState({});
  const p = players.find((q) => q.slotId === sel) ?? players[0]; if (!p) return null;
  const ch = drafts[p.slotId] ?? p.character;
  const set = (k, v) => { const c = { ...ch, [k]: v }; setDrafts((d) => ({ ...d, [p.slotId]: c })); send({ t: 'character', slotId: p.slotId, character: c }); };
  return (<>
    <div className="studio"><Suspense fallback={null}><Studio character={ch} /></Suspense></div>
    <div className="pl" role="tablist">{players.map((q) => (
      <button key={q.slotId} role="tab" aria-selected={q.slotId === p.slotId} className={'plt' + (q.slotId === p.slotId ? ' on' : '')} style={{ background: SLOT_COL[q.slotId] }} onClick={() => setSel(q.slotId)}>P{q.slotId + 1}</button>))}</div>
    <div className="scroll">
      <label className="lbl" htmlFor="pname">Name</label>
      <input id="pname" className="txt" defaultValue={p.name} key={p.slotId} maxLength={16} onBlur={(e) => send({ t: 'slot', slotId: p.slotId, name: e.target.value })} />
      <div className="lbl">Character</div>
      <div className="chips">{ARCHETYPES.map((a) => <button key={a} className={'chip' + (ch.archetypeId === a ? ' on' : '')} aria-pressed={ch.archetypeId === a} onClick={() => set('archetypeId', a)}>{ARCHETYPE_NAMES[a]}</button>)}</div>
      <div className="lbl">Main colour</div>
      <Swatches value={ch.primaryColor} onPick={(c) => set('primaryColor', c)} />
      <div className="lbl">Accent colour</div>
      <Swatches value={ch.accentColor} onPick={(c) => set('accentColor', c)} />
      <div className="lbl">Headgear</div>
      <div className="chips">{HEADGEAR.map((a) => <button key={a} className={'chip' + (ch.accessory === a ? ' on' : '')} aria-pressed={ch.accessory === a} onClick={() => set('accessory', a)}>{HEAD_NAMES[a]}</button>)}</div>
      <div className="lbl">Trail</div>
      <div className="chips">{TRAILS.map((a) => <button key={a} className={'chip' + (ch.trail === a ? ' on' : '')} aria-pressed={ch.trail === a} onClick={() => set('trail', a)}>{TRAIL_NAMES[a]}</button>)}</div>
      <button className="chip reset" onClick={() => { const c = DEFAULT_CHARACTERS[p.slotId]; setDrafts((d) => ({ ...d, [p.slotId]: c })); send({ t: 'character', slotId: p.slotId, character: c }); }}>Reset</button>
    </div>
    <div className="row2 sticky">
      <button className="btn ghost" onClick={() => send({ t: 'phase', phase: 'PLAYER_DETECTION' })}>Players</button>
      <button className="btn pri" onClick={() => send({ t: 'phase', phase: 'MODE_SELECT' })}>Next: game</button>
    </div>
  </>);
}
function Swatches({ value, onPick }) {
  return <div className="sw">{PALETTE.map((c) => <button key={c} className={value === c ? 'on' : ''} style={{ background: c }} aria-label={`Colour ${c}`} aria-pressed={value === c} onClick={() => onPick(c)} />)}</div>;
}

function Modes({ snap, send }) {
  let group = '';
  return (<>
    <h2>Pick a game</h2>
    <div className="modes scroll">{MODES.map((m) => {
      const head = m.group !== group ? (group = m.group) : null;
      return (<div key={m.id}>{head && <div className="gl">{head}</div>}
        <button className={'mode' + (snap.mode === m.id ? ' on' : '')} disabled={!m.ready} aria-pressed={snap.mode === m.id} onClick={() => send({ t: 'mode', mode: m.id })}>
          <span><b>{m.name}</b><small>{m.ready ? m.blurb : 'Coming soon'}</small></span>{snap.mode === m.id && <Check />}
        </button></div>);
    })}</div>
    <div className="row2 sticky">
      <button className="btn ghost" onClick={() => send({ t: 'phase', phase: 'CHARACTER_SELECT' })}>Characters</button>
      <button className="btn pri" onClick={() => send({ t: 'start' })}>Start</button>
    </div>
  </>);
}

function Playing({ snap }) {
  const lost = snap.players.filter((p) => p.input.actionState === 'lost');
  return (<>
    <h2>{snap.phase === 'COUNTDOWN' ? 'Get ready…' : 'Playing'}</h2>
    <p className="sub">Leave the phone still under the TV. Watch the TV.</p>
    {lost.length > 0 && <div className="err" role="alert">Can't see {lost.map((p) => p.name).join(', ')}. Step back into view.</div>}
    <div className="scores">{snap.players.map((p) => (
      <div key={p.slotId} className="sc"><i style={{ background: SLOT_COL[p.slotId] }} /><b>{p.name}</b><span className="dot">{p.score.toLocaleString()}</span><small>{'♥'.repeat(Math.max(0, p.lives))}</small></div>))}</div>
    <p className="tiny">tracking {vision.stats.fps.toFixed(0)} frames/s</p>
  </>);
}

function Results({ players, send }) {
  const rank = [...players].sort((a, b) => b.score - a.score);
  return (<>
    <h2>{rank[0] ? `${rank[0].name} wins!` : 'Round over'}</h2>
    <div className="scores">{rank.map((p, i) => (
      <div key={p.slotId} className="sc"><i style={{ background: SLOT_COL[p.slotId] }} /><b>{i + 1}. {p.name}</b><span className="dot">{p.score.toLocaleString()}</span><small>{p.perfects} perfect</small></div>))}</div>
    <div className="grow" />
    <button className="btn pri" onClick={() => send({ t: 'again' })}>Play again</button>
    <div className="row2" style={{ marginTop: 14 }}>
      <button className="btn ghost" onClick={() => send({ t: 'phase', phase: 'CHARACTER_SELECT' })}>Characters</button>
      <button className="btn ghost" onClick={() => send({ t: 'phase', phase: 'MODE_SELECT' })}>Game</button>
    </div>
    <button className="btn ghost" style={{ marginTop: 14 }} onClick={() => send({ t: 'phase', phase: 'PLAYER_DETECTION' })}>Change players</button>
  </>);
}
