// Shared protocol + character schema for TV, phone and server.

export const ARCHETYPES = ['runner', 'bot', 'ninja', 'hooper'] as const;
export const ARCHETYPE_NAMES: Record<Archetype, string> = { runner: 'Cyber Runner', bot: 'Astro Bot', ninja: 'Shadow Ninja', hooper: 'Street Hooper' };
export const HEADGEAR = ['visor', 'crown', 'headphones', 'cap', 'none'] as const;
export const TRAILS = ['speed', 'sparkles', 'flame', 'none'] as const;
export const PALETTE = ['#D2362B', '#E86A1C', '#F2B705', '#2E8B57', '#1F4E9C', '#7A3FB0', '#7CF2FF', '#EDEDE8', '#22252B'] as const;
export const SLOT_COLORS = ['#E86A1C', '#2E8B57', '#D2362B', '#1F4E9C'] as const;
export const MODES = [
  { id: 'shape_wall_rush', name: 'Shape Wall Rush', group: 'Flagship', blurb: 'Duck, jump and side-step through padded walls', ready: true },
  { id: 'laser_limbo', name: 'Laser Limbo', group: 'Sneaky workout', blurb: 'Squat under the elastic bands', ready: false },
  { id: 'floor_is_lava', name: 'Floor Is Lava', group: 'Sneaky workout', blurb: 'Hop between the foam islands', ready: false },
  { id: 'meteor_deflect', name: 'Meteor Deflect', group: 'Sneaky workout', blurb: 'Punch the foam balls out of the air', ready: false },
  { id: 'freeze_statue', name: 'Freeze Statue', group: 'Party', blurb: 'Stop dead when the whistle blows', ready: false },
  { id: 'pose_silhouette', name: 'Pose the Silhouette', group: 'Party', blurb: 'Copy the shape in 3 seconds', ready: false },
  { id: 'bubble_pop', name: 'Bubble Pop Frenzy', group: 'Party', blurb: 'Pop the good bubbles, dodge the bombs', ready: false },
] as const;

export type Archetype = (typeof ARCHETYPES)[number];
export type Headgear = (typeof HEADGEAR)[number];
export type Trail = (typeof TRAILS)[number];
export type ModeId = (typeof MODES)[number]['id'];

export interface CharacterCustomization {
  archetypeId: Archetype;
  primaryColor: string;
  accentColor: string;
  accessory: Headgear;
  trail: Trail;
}

export const DEFAULT_CHARACTERS: CharacterCustomization[] = [
  { archetypeId: 'runner', primaryColor: '#E86A1C', accentColor: '#7CF2FF', accessory: 'visor', trail: 'speed' },
  { archetypeId: 'bot', primaryColor: '#2E8B57', accentColor: '#F2B705', accessory: 'headphones', trail: 'sparkles' },
  { archetypeId: 'ninja', primaryColor: '#D2362B', accentColor: '#EDEDE8', accessory: 'none', trail: 'speed' },
  { archetypeId: 'hooper', primaryColor: '#1F4E9C', accentColor: '#F2B705', accessory: 'cap', trail: 'flame' },
];

export type Phase = 'LOBBY_WAITING' | 'PLAYER_DETECTION' | 'CHARACTER_SELECT' | 'MODE_SELECT' | 'COUNTDOWN' | 'IN_GAME' | 'ROUND_RESULTS';

/** Compact per-player body input, sent by the phone at the tracking rate (30-60 Hz). All values are normalized. */
export interface PoseInputPacket {
  slotId: number;          // 0..3
  x: number;               // lateral position, -1 (screen left) .. 1 (screen right), already mirrored for the TV
  crouchDepth: number;     // 0 standing .. 1 deep squat / on the floor
  jumpHeight: number;      // 0 grounded .. 1 big jump
  lean: number;            // -1..1 sideways torso lean
  leftHand: [number, number];  // wrist relative to shoulder centre, in torso lengths (x right, y up)
  rightHand: [number, number];
  actionState: 'idle' | 'tracking' | 'lost';
}

export interface PlayerSlotDetected { slotId: number; name: string }

export type WallKind = 'duck' | 'jump' | 'ledge' | 'lane';
export interface WallState { id: number; z: number; kind: WallKind; lane: -1 | 0 | 1; resolved: boolean }

export interface PlayerState {
  slotId: number;
  name: string;
  character: CharacterCustomization;
  input: PoseInputPacket;
  score: number;
  streak: number;
  bestStreak: number;
  lives: number;
  perfects: number;
  clears: number;
  hit: number;            // 0..1, knock-back animation timer
}

export type GameEvent = { kind: 'perfect' | 'clear' | 'hit' | 'out'; slotId: number; points?: number; wallId: number };

export interface RoomStateSnapshot {
  t: 'state';
  phase: Phase;
  code: string;
  mode: ModeId;
  players: PlayerState[];
  walls: WallState[];
  wallIndex: number;
  wallTotal: number;
  timeLeft: number;      // seconds in round
  countdown: number;     // seconds, COUNTDOWN phase
  events: GameEvent[];   // since the previous snapshot
  serverTime: number;
  jumped: number[];      // slots that already jumped to start
  jumpArmed: boolean;    // jumping starts the round now
}

// ---------- messages ----------
export type ClientMsg =
  | { t: 'host' }                                        // TV creates a room
  | { t: 'join'; code: string; name: string }            // phone joins
  | { t: 'slot'; slotId: number; name: string }          // phone: a player raised fingers and locked a slot
  | { t: 'unslot'; slotId: number }
  | { t: 'character'; slotId: number; character: CharacterCustomization }
  | { t: 'phase'; phase: 'CHARACTER_SELECT' | 'MODE_SELECT' | 'PLAYER_DETECTION' }
  | { t: 'mode'; mode: ModeId }
  | { t: 'start' }
  | { t: 'again' }
  | { t: 'in'; p: PoseInputPacket[] }
  | SkeletonMsg;                                        // phone -> TV (relayed): who the camera sees, before the round

export type ServerMsg =
  | { t: 'room'; code: string }
  | { t: 'joined'; code: string }
  | { t: 'error'; message: string }
  | RoomStateSnapshot
  | SkeletonMsg;

/** People the camera sees. a = image height / width. Each point is [x, y] in image-width units (x mirrored) or null.
 *  i = track id, s = player slot or -1 (not numbered yet), r = numbering progress 0..1. Points: 17 body + 2x21 hand. */
export interface SkeletonMsg { t: 'sk'; a: number; s: { i: number; s: number; r: number; p: ([number, number] | null)[] }[] }
export function parseSkeletons(m: unknown): SkeletonMsg | null {
  const o = m as Record<string, unknown>; const a = num(o?.a, 0.2, 3);
  if (a === null || !Array.isArray(o.s)) return null;
  const s: SkeletonMsg['s'] = [];
  for (const raw of o.s.slice(0, 6)) {
    const q = raw as Record<string, unknown>;
    if (!q || !Array.isArray(q.p) || q.p.length !== 59) return null;
    const slot = q.s === 0 || q.s === 1 || q.s === 2 || q.s === 3 ? q.s : -1;
    const p = q.p.map((xy) => { if (!Array.isArray(xy) || xy.length !== 2) return null; const x = num(xy[0], 0, 1), y = num(xy[1], 0, a); return x === null || y === null ? null : [x, y] as [number, number]; });
    s.push({ i: Math.trunc(num(q.i, 0, 9999) ?? 0), s: slot, r: num(q.r, 0, 1) ?? 0, p });
  }
  return { t: 'sk', a, s };
}

export const WALL_SPAWN_Z = -40;
export const PLAYER_Z = 0.6;
export const LANE_X = 1.8; // world metres between lane centres on the TV
export const ROOM_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
export const laneOf = (x: number): -1 | 0 | 1 => (x < -0.33 ? -1 : x > 0.33 ? 1 : 0);
export const idleInput = (slotId: number): PoseInputPacket => ({
  slotId, x: [-0.75, -0.25, 0.25, 0.75][slotId] ?? 0, crouchDepth: 0, jumpHeight: 0, lean: 0,
  leftHand: [-0.4, -0.9], rightHand: [0.4, -0.9], actionState: 'idle',
});

/** Validates an untrusted character object; returns null if anything is off. */
export function parseCharacter(c: unknown): CharacterCustomization | null {
  if (!c || typeof c !== 'object') return null;
  const o = c as Record<string, unknown>;
  const pal = PALETTE as readonly string[];
  if (!(ARCHETYPES as readonly unknown[]).includes(o.archetypeId)) return null;
  if (typeof o.primaryColor !== 'string' || !pal.includes(o.primaryColor)) return null;
  if (typeof o.accentColor !== 'string' || !pal.includes(o.accentColor)) return null;
  if (!(HEADGEAR as readonly unknown[]).includes(o.accessory)) return null;
  if (!(TRAILS as readonly unknown[]).includes(o.trail)) return null;
  return { archetypeId: o.archetypeId as Archetype, primaryColor: o.primaryColor, accentColor: o.accentColor, accessory: o.accessory as Headgear, trail: o.trail as Trail };
}

const num = (v: unknown, a: number, b: number) => (typeof v === 'number' && Number.isFinite(v) ? clamp(v, a, b) : null);
/** Validates an untrusted input packet; clamps every number into range. */
export function parseInput(p: unknown): PoseInputPacket | null {
  if (!p || typeof p !== 'object') return null;
  const o = p as Record<string, unknown>;
  const slotId = o.slotId; if (slotId !== 0 && slotId !== 1 && slotId !== 2 && slotId !== 3) return null;
  const x = num(o.x, -1.5, 1.5), c = num(o.crouchDepth, 0, 1), j = num(o.jumpHeight, 0, 1), l = num(o.lean, -1, 1);
  const hand = (h: unknown): [number, number] | null => Array.isArray(h) && h.length === 2 ? [num(h[0], -3, 3) ?? 0, num(h[1], -3, 3) ?? 0] : null;
  const lh = hand(o.leftHand), rh = hand(o.rightHand);
  const a = o.actionState; if (a !== 'idle' && a !== 'tracking' && a !== 'lost') return null;
  if (x === null || c === null || j === null || l === null || !lh || !rh) return null;
  return { slotId, x, crouchDepth: c, jumpHeight: j, lean: l, leftHand: lh, rightHand: rh, actionState: a };
}

export const cleanName = (s: unknown, fallback: string) =>
  typeof s === 'string' ? (s.replace(/[^\p{L}\p{N} _-]/gu, '').trim().slice(0, 16) || fallback) : fallback;
