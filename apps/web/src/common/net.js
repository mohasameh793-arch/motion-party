// No game server: the TV runs the room (engine) in its own browser and the phone connects to it directly
// over WebRTC. PeerJS's free public broker only introduces the two devices (and relays through its TURN
// servers when the Wi-Fi blocks device-to-device traffic). The TV re-checks everything the phone sends.
import Peer from 'peerjs';
import { ROOM_CODE_ALPHABET, cleanName, parseCharacter, parseInput, parseSkeletons } from '@mpg/shared';
import { Room, TICK_HZ } from '@mpg/shared/engine';

const PREFIX = 'motionparty-v1-';
const newCode = () => Array.from({ length: 4 }, () => ROOM_CODE_ALPHABET[crypto.getRandomValues(new Uint32Array(1))[0] % ROOM_CODE_ALPHABET.length]).join('');
const slotOf = (s) => (s === 0 || s === 1 || s === 2 || s === 3 ? s : null);

/** TV: create a room. onMsg gets {t:'room'}, {t:'error'}, {t:'sk'} and every state snapshot (60/s). */
export function host(onMsg, onState) {
  let peer, phone = null, room = null, timer = 0, closed = false;
  const toPhone = (m) => { if (phone?.open && (phone.dataChannel?.bufferedAmount ?? 0) < 1_000_000) phone.send(m); };

  function handle(m) { // one message from the room's phone: validate, then apply
    if (!m || typeof m !== 'object' || typeof m.t !== 'string') return;
    switch (m.t) {
      case 'in': if (Array.isArray(m.p)) for (const raw of m.p.slice(0, 4)) { const p = parseInput(raw); if (p) room.input(p); } break;
      case 'sk': { const k = parseSkeletons(m); if (k) onMsg({ ...k }); break; }
      case 'slot': { const s = slotOf(m.slotId); if (s !== null) room.claimSlot(s, cleanName(m.name, `Player ${s + 1}`)); break; }
      case 'unslot': { const s = slotOf(m.slotId); if (s !== null) room.releaseSlot(s); break; }
      case 'character': { const s = slotOf(m.slotId), ch = parseCharacter(m.character); if (s !== null && ch) room.setCharacter(s, ch); break; }
      case 'phase': if (m.phase === 'CHARACTER_SELECT' || m.phase === 'MODE_SELECT' || m.phase === 'PLAYER_DETECTION') room.setPhase(m.phase); break;
      case 'mode': if (typeof m.mode === 'string') room.setMode(m.mode); break;
      case 'start': case 'again': room.start(); break;
    }
  }

  function open() {
    if (closed) return;
    const code = newCode();
    peer = new Peer(PREFIX + code);
    peer.on('open', () => {
      room = new Room(code); onState?.('open'); onMsg({ t: 'room', code });
      // fixed-timestep loop: TV gets every tick, phone 10/s
      const DT = 1 / TICK_HZ; let acc = 0, prev = performance.now(), n = 0;
      timer = setInterval(() => {
        const now = performance.now(); acc += Math.min(0.25, (now - prev) / 1000); prev = now;
        while (acc >= DT) { acc -= DT; n++; room.tick(DT); onMsg(room.snapshot(true)); room.events = []; if (n % 6 === 0) toPhone(room.snapshot(false)); }
      }, 1000 / TICK_HZ / 2);
    });
    peer.on('connection', (conn) => {
      if (phone?.open) { conn.on('open', () => { conn.send({ t: 'error', message: 'Another phone is already the controller for this room.' }); setTimeout(() => conn.close(), 500); }); return; }
      phone = conn;
      let tokens = 120, last = Date.now(); // 120 msgs/s sustained, like the old server
      conn.on('open', () => { room.phoneJoined(); conn.send({ t: 'joined', code: room.code }); });
      conn.on('data', (m) => {
        const now = Date.now(); tokens = Math.min(120, tokens + ((now - last) / 1000) * 120); last = now;
        if (tokens < 1) return; tokens--;
        if (conn === phone) handle(m);
      });
      conn.on('close', () => { if (phone === conn) phone = null; });
    });
    peer.on('error', (e) => {
      if (e.type === 'unavailable-id') { peer.destroy(); open(); return; } // code already in use somewhere: pick another
      if (!room) onMsg({ t: 'error', message: 'Could not reach the connection service. Check the internet and reload.' });
    });
    peer.on('disconnected', () => { if (!closed) peer.reconnect(); }); // lost the broker; the phone link itself keeps working
  }
  open();
  return { send: () => {}, close: () => { closed = true; clearInterval(timer); peer?.destroy(); } };
}

/** Phone: join a room by its code. Returns { send, close, ws: { readyState } } (1 = open, 3 = gone). */
export function join(code, onMsg, onState) {
  const ws = { readyState: 0 };
  const peer = new Peer();
  let conn = null;
  const gone = () => { if (ws.readyState === 3) return; ws.readyState = 3; onState?.('closed'); };
  peer.on('open', () => {
    conn = peer.connect(PREFIX + code, { reliable: true, serialization: 'json' });
    conn.on('open', () => { ws.readyState = 1; onState?.('open'); });
    conn.on('data', (m) => { if (m && typeof m === 'object') onMsg(m); });
    conn.on('close', gone);
    conn.on('error', gone);
  });
  peer.on('error', (e) => {
    if (e.type === 'peer-unavailable') onMsg({ t: 'error', message: 'No room with that code. Check the code on the TV.' });
    else onMsg({ t: 'error', message: 'Could not connect to the TV. Check the internet and try again.' });
    gone();
  });
  return { ws, send: (m) => { if (ws.readyState === 1) conn.send(m); }, close: () => { ws.readyState = 3; peer.destroy(); } };
}
