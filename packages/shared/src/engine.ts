// Authoritative room state machine + game modes. Pure logic (no sockets) so it can be tested.
import {
  DEFAULT_CHARACTERS, MODES, PLAYER_Z, WALL_SPAWN_Z, idleInput, laneOf,
  type CharacterCustomization, type GameEvent, type ModeId, type Phase, type PlayerState, type PoseInputPacket,
  type RoomStateSnapshot, type WallKind, type WallState,
} from './index.ts';

export const TICK_HZ = 60;
const HISTORY_S = 0.5;
const JUMP_START: Phase[] = ['PLAYER_DETECTION', 'CHARACTER_SELECT', 'MODE_SELECT', 'ROUND_RESULTS'];

export interface GameMode {
  id: ModeId;
  start(room: Room): void;
  tick(room: Room, dt: number): void;
}

interface Sample { t: number; input: PoseInputPacket }

export class Room {
  phase: Phase = 'LOBBY_WAITING';
  mode: ModeId = 'shape_wall_rush';
  players: (PlayerState | null)[] = [null, null, null, null];
  history: Sample[][] = [[], [], [], []];
  walls: WallState[] = [];
  wallIndex = 0;
  wallTotal = 0;
  timeLeft = 0;
  countdown = 0;
  events: GameEvent[] = [];
  now = 0; // seconds of room time
  jumped = new Set<number>(); // players who jumped to start (setup screens and results)
  jumpArmedAt = 0;            // jumps only count after this time (gives others time to claim a slot)
  private lastPhase: Phase = 'LOBBY_WAITING';
  private game: GameMode | null = null;

  constructor(public code: string, private rand: () => number = Math.random) {}
  random() { return this.rand(); }
  activePlayers() { return this.players.filter((p): p is PlayerState => !!p); }

  // ---------- phone commands (already validated by the socket layer) ----------
  phoneJoined() { if (this.phase === 'LOBBY_WAITING') this.phase = 'PLAYER_DETECTION'; }
  claimSlot(slotId: number, name: string) {
    if (!['PLAYER_DETECTION', 'CHARACTER_SELECT'].includes(this.phase)) return;
    const p = this.players[slotId];
    if (p) { p.name = name; return; }
    this.jumped.clear(); this.jumpArmedAt = this.now + 3;
    this.players[slotId] = {
      slotId, name, character: { ...DEFAULT_CHARACTERS[slotId] }, input: idleInput(slotId),
      score: 0, streak: 0, bestStreak: 0, lives: 3, perfects: 0, clears: 0, hit: 0,
    };
  }
  releaseSlot(slotId: number) { if (['PLAYER_DETECTION', 'CHARACTER_SELECT'].includes(this.phase)) this.players[slotId] = null; }
  setCharacter(slotId: number, c: CharacterCustomization) { const p = this.players[slotId]; if (p) p.character = c; }
  setPhase(phase: 'CHARACTER_SELECT' | 'MODE_SELECT' | 'PLAYER_DETECTION') {
    const from = this.phase; this.jumped.clear();
    if (phase === 'PLAYER_DETECTION' && ['CHARACTER_SELECT', 'MODE_SELECT', 'ROUND_RESULTS'].includes(from)) this.phase = phase;
    if (phase === 'CHARACTER_SELECT' && ['PLAYER_DETECTION', 'MODE_SELECT', 'ROUND_RESULTS'].includes(from) && this.activePlayers().length) this.phase = phase;
    if (phase === 'MODE_SELECT' && ['CHARACTER_SELECT', 'ROUND_RESULTS'].includes(from)) this.phase = phase;
  }
  setMode(mode: ModeId) { if (MODES.find((m) => m.id === mode)?.ready) this.mode = mode; }
  start() {
    if (!JUMP_START.includes(this.phase) || !this.activePlayers().length) return;
    this.jumped.clear();
    for (const p of this.activePlayers()) Object.assign(p, { score: 0, streak: 0, bestStreak: 0, lives: 3, perfects: 0, clears: 0, hit: 0 });
    this.walls = []; this.wallIndex = 0; this.events = [];
    this.phase = 'COUNTDOWN'; this.countdown = 3;
  }
  input(p: PoseInputPacket) {
    const pl = this.players[p.slotId]; if (!pl) return;
    pl.input = p;
    const h = this.history[p.slotId]; h.push({ t: this.now, input: p });
    while (h.length && h[0].t < this.now - HISTORY_S) h.shift();
    // everyone jumps once -> the round starts (no buttons needed)
    if (JUMP_START.includes(this.phase) && this.now >= this.jumpArmedAt && p.actionState === 'tracking' && p.jumpHeight >= 0.35) {
      this.jumped.add(p.slotId);
      if (this.activePlayers().every((q) => this.jumped.has(q.slotId))) this.start();
    }
  }

  /** Samples of one player in [now - back, now]. Falls back to the current input if nothing arrived (tracking lost). */
  window(slotId: number, back: number): PoseInputPacket[] {
    const s = this.history[slotId].filter((x) => x.t >= this.now - back).map((x) => x.input);
    return s.length ? s : [this.players[slotId]!.input];
  }

  tick(dt: number) {
    this.now += dt;
    if (this.phase !== this.lastPhase) { if (this.phase === 'ROUND_RESULTS') { this.jumped.clear(); this.jumpArmedAt = this.now + 4; } this.lastPhase = this.phase; }
    for (const p of this.activePlayers()) p.hit = Math.max(0, p.hit - dt * 1.5);
    if (this.phase === 'COUNTDOWN') {
      this.countdown -= dt;
      if (this.countdown <= 0) { this.game = MODE_IMPL[this.mode](); this.game.start(this); this.phase = 'IN_GAME'; }
    } else if (this.phase === 'IN_GAME' && this.game) {
      this.game.tick(this, dt);
    }
  }

  snapshot(withEvents: boolean): RoomStateSnapshot {
    const snap: RoomStateSnapshot = {
      t: 'state', phase: this.phase, code: this.code, mode: this.mode, players: this.activePlayers(), walls: this.walls,
      wallIndex: this.wallIndex, wallTotal: this.wallTotal, timeLeft: Math.max(0, this.timeLeft), countdown: Math.max(0, this.countdown),
      events: withEvents ? this.events : [], serverTime: this.now,
      jumped: [...this.jumped], jumpArmed: this.now >= this.jumpArmedAt,
    };
    return snap;
  }
}

// ---------- Mode 1: Shape Wall Rush ----------
const RULES: Record<Exclude<WallKind, 'lane'>, { key: 'crouchDepth' | 'jumpHeight'; clear: number; perfect: number }> = {
  duck: { key: 'crouchDepth', clear: 0.45, perfect: 0.7 },
  jump: { key: 'jumpHeight', clear: 0.3, perfect: 0.55 },
  ledge: { key: 'jumpHeight', clear: 0.4, perfect: 0.65 },
};
const KINDS: WallKind[] = ['duck', 'lane', 'jump', 'lane', 'ledge', 'duck', 'lane'];
const LATE_S = 0.1;   // resolve a wall this long after it reaches the players (timing tolerance after)
const EARLY_S = 0.35; // and accept the move this long before (timing tolerance before)

/** Did this player get through the wall? Returns 'perfect' | 'clear' | null (hit). Exported for tests. */
export function judge(w: WallState, samples: PoseInputPacket[]): 'perfect' | 'clear' | null {
  if (w.kind === 'lane') {
    const inLane = samples.filter((s) => laneOf(s.x) === w.lane).length / samples.length;
    const last = samples[samples.length - 1];
    if (laneOf(last.x) !== w.lane || inLane < 0.5) return null;
    return inLane === 1 && Math.abs(last.x - w.lane * 0.66) < 0.25 ? 'perfect' : 'clear';
  }
  const r = RULES[w.kind], best = Math.max(...samples.map((s) => s[r.key]));
  return best >= r.perfect ? 'perfect' : best >= r.clear ? 'clear' : null;
}

export class ShapeWallRush implements GameMode {
  id = 'shape_wall_rush' as const;
  private sinceSpawn = 0;
  private nextId = 1;
  constructor(private total = 20) {}
  speed(room: Room) { return 11 + room.wallIndex * 0.3; }      // m/s, ramps up
  interval(room: Room) { return Math.max(1.7, 3.2 - room.wallIndex * 0.08); }
  start(room: Room) { room.wallTotal = this.total; room.wallIndex = 0; room.walls = []; room.timeLeft = 90; this.sinceSpawn = 99; }

  tick(room: Room, dt: number) {
    room.timeLeft -= dt; this.sinceSpawn += dt;
    if (room.wallIndex < this.total && this.sinceSpawn >= this.interval(room)) {
      const kind = KINDS[Math.floor(room.random() * KINDS.length)];
      const lane = kind === 'lane' ? ([-1, 0, 1] as const)[Math.floor(room.random() * 3)] : 0;
      room.walls.push({ id: this.nextId++, z: WALL_SPAWN_Z, kind, lane, resolved: false });
      room.wallIndex++; this.sinceSpawn = 0;
    }
    const v = this.speed(room);
    for (const w of room.walls) {
      w.z += v * dt;
      if (!w.resolved && w.z >= PLAYER_Z + v * LATE_S) { w.resolved = true; this.resolve(room, w); }
    }
    room.walls = room.walls.filter((w) => w.z < 10);
    const alive = room.activePlayers().some((p) => p.lives > 0);
    if (!alive || room.timeLeft <= 0 || (room.wallIndex >= this.total && room.walls.length === 0)) room.phase = 'ROUND_RESULTS';
  }

  private resolve(room: Room, w: WallState) {
    for (const p of room.activePlayers()) {
      if (p.lives <= 0) continue;
      const res = judge(w, room.window(p.slotId, EARLY_S + LATE_S));
      if (res) {
        const mult = Math.min(2, 1 + p.streak * 0.1), points = Math.round((res === 'perfect' ? 300 : 150) * mult);
        p.score += points; p.streak++; p.bestStreak = Math.max(p.bestStreak, p.streak);
        if (res === 'perfect') p.perfects++; else p.clears++;
        room.events.push({ kind: res, slotId: p.slotId, points, wallId: w.id });
      } else {
        p.streak = 0; p.lives--; p.hit = 1;
        room.events.push({ kind: p.lives > 0 ? 'hit' : 'out', slotId: p.slotId, wallId: w.id });
      }
    }
  }
}

const MODE_IMPL: Record<string, () => GameMode> = { shape_wall_rush: () => new ShapeWallRush() };
