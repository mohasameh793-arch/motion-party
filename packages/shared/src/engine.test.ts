// Run: npm test  (plain asserts, no framework)
import assert from 'node:assert/strict';
import { idleInput, parseInput, parseCharacter, DEFAULT_CHARACTERS } from './index.ts';
import { Room, judge, TICK_HZ } from './engine.ts';

const inp = (o: Partial<ReturnType<typeof idleInput>>) => ({ ...idleInput(0), actionState: 'tracking' as const, ...o });

// judge(): each wall kind
assert.equal(judge({ id: 1, z: 0, kind: 'duck', lane: 0, resolved: false }, [inp({ crouchDepth: 0.8 })]), 'perfect');
assert.equal(judge({ id: 1, z: 0, kind: 'duck', lane: 0, resolved: false }, [inp({ crouchDepth: 0.5 })]), 'clear');
assert.equal(judge({ id: 1, z: 0, kind: 'duck', lane: 0, resolved: false }, [inp({ crouchDepth: 0.1 })]), null);
assert.equal(judge({ id: 1, z: 0, kind: 'jump', lane: 0, resolved: false }, [inp({}), inp({ jumpHeight: 0.6 }), inp({})]), 'perfect');
assert.equal(judge({ id: 1, z: 0, kind: 'lane', lane: 1, resolved: false }, [inp({ x: 0.66 }), inp({ x: 0.7 })]), 'perfect');
assert.equal(judge({ id: 1, z: 0, kind: 'lane', lane: 1, resolved: false }, [inp({ x: 0.66 }), inp({ x: 0 })]), null);

// validation rejects junk and clamps
assert.equal(parseInput({ slotId: 7 }), null);
assert.equal(parseInput({ ...inp({}), crouchDepth: 9 })!.crouchDepth, 1);
assert.equal(parseInput({ ...inp({}), x: 'a' }), null);
assert.equal(parseCharacter({ ...DEFAULT_CHARACTERS[0], primaryColor: 'red;}' }), null);
assert.ok(parseCharacter(DEFAULT_CHARACTERS[2]));

// full round: a player who always ducks/jumps/stands in the right lane never gets hit
const room = new Room('TEST', () => 0.42);
room.phoneJoined(); room.claimSlot(0, 'Lina'); room.setPhase('CHARACTER_SELECT'); room.setPhase('MODE_SELECT'); room.start();
assert.equal(room.phase, 'COUNTDOWN');
const dt = 1 / TICK_HZ; let guard = 0;
while (room.phase !== 'ROUND_RESULTS' && guard++ < TICK_HZ * 200) {
  const next = room.walls.find((w) => !w.resolved);
  const ok = next ? (next.kind === 'duck' ? { crouchDepth: 0.9 } : next.kind === 'lane' ? { x: next.lane * 0.66 } : { jumpHeight: 0.9 }) : {};
  room.input(inp(ok)); room.tick(dt);
}
const p = room.players[0]!;
assert.equal(room.phase, 'ROUND_RESULTS');
assert.equal(p.lives, 3, 'perfect player should never be hit');
assert.equal(p.perfects, 20);

// a player who stands still loses all lives
const r2 = new Room('TST2', () => 0.1);
r2.phoneJoined(); r2.claimSlot(1, 'Dad'); r2.setPhase('CHARACTER_SELECT'); r2.setPhase('MODE_SELECT'); r2.start();
guard = 0; while (r2.phase !== 'ROUND_RESULTS' && guard++ < TICK_HZ * 200) { r2.input({ ...idleInput(1), x: -0.9 }); r2.tick(dt); }
assert.equal(r2.players[1]!.lives, 0);
// jump to start: a jump right after claiming is ignored, a jump 3 s later starts the round
const r3 = new Room('TST3'); r3.phoneJoined(); r3.claimSlot(0, 'A');
r3.input({ ...inp({ jumpHeight: 0.8 }), slotId: 0 }); assert.equal(r3.phase, 'PLAYER_DETECTION');
for (let i = 0; i < TICK_HZ * 3.1; i++) r3.tick(dt);
r3.input({ ...inp({ jumpHeight: 0.8 }), slotId: 0 }); assert.equal(r3.phase, 'COUNTDOWN');
console.log('engine tests passed');
