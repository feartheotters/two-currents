import { describe, expect, it } from 'vitest';
import '../src/sim/content';
import { WINGS } from '../src/data/flight';
import { apart } from '../src/data/planet';
import { CALLED, EAGLE, EAGLES } from '../src/data/steeds';
import { MACAW } from '../src/data/wildlife';
import { noteAnimals } from '../src/sim/combat';
import { bankOf, beatRate, climbRate, fly, glideSpeed, sinkRate, slowest, stallSpeed, turnLimit } from '../src/sim/flight';
import { getLayout } from '../src/sim/layout';
import { alightOn } from '../src/sim/perching';
import { mountOf } from '../src/sim/riding';
import { standingHeight } from '../src/sim/state';
import { takeSeat } from '../src/sim/steeds';
import type { AnimalRecord } from '../src/sim/types';
import { IDLE_INTENT, stepWorld, submitIntent } from '../src/sim/world';
import { newWorld } from './helpers';

const STEP = 1 / 30;
let dice = 7;
const roll = (): number => (dice = (dice * 16807) % 2147483647) / 2147483647;

describe('wings', () => {
  it('follow what is measured on real birds', () => {
    // Scarlet macaws beat about five times a second. A bird the size of the eagle, about once.
    expect(beatRate(WINGS.macaw)).toBeGreaterThan(4.5);
    expect(beatRate(WINGS.macaw)).toBeLessThan(6.5);
    expect(beatRate(WINGS.eagle)).toBeGreaterThan(0.7);
    expect(beatRate(WINGS.eagle)).toBeLessThan(1.3);
    for (const wings of Object.values(WINGS)) {
      const best = glideSpeed(wings);
      expect(best / sinkRate(wings, best)).toBeCloseTo(wings.glide, 1);
      expect(climbRate(wings, best)).toBeGreaterThan(1.5);
      expect(climbRate(wings, best, 1.5)).toBeLessThan(climbRate(wings, best));
      expect(stallSpeed(wings, 1, 2)).toBeCloseTo(stallSpeed(wings) * Math.SQRT2, 5);
      expect(bankOf(best, turnLimit(wings, best))).toBeLessThanOrEqual(wings.bank + 1e-6);
      // The faster it goes, the wider it has to turn.
      const radius = (speed: number): number => speed / turnLimit(wings, speed);
      expect(radius(wings.fastest)).toBeGreaterThan(radius(best));
    }
  });

  it('keep a bird moving whatever is asked of it, and give nothing for nothing', () => {
    for (const wings of Object.values(WINGS)) {
      const bird = { speed: slowest(wings), vy: 0, turn: 0 };
      let course = { turn: 0, climb: 0, speed: 0 };
      for (let i = 0; i < 6000; i += 1) {
        if (i % 25 === 0) course = { turn: roll() * 8 - 4, climb: roll() * 60 - 30, speed: roll() * 40 };
        const energy = bird.speed ** 2 / 2;
        fly(bird, wings, course, 1, STEP);
        expect(bird.speed).toBeGreaterThan(slowest(wings) * 0.9);
        expect(bird.speed).toBeLessThanOrEqual(wings.fastest);
        // Height and speed together grow no faster than its muscles can make them.
        const gained = (bird.speed ** 2 / 2 - energy) / STEP / 9.81 + bird.vy;
        if (bird.speed > slowest(wings) + 0.5) expect(gained).toBeLessThan(wings.burst);
      }
    }
  });
});

describe('the eagle under a rider', () => {
  it.each([['the town', -150, -130], ['the forest', -60, 90], ['the eagle’s clearing', EAGLES[0].x, EAGLES[0].z]])('never stops or jumps in the air over %s', (_, x, z) => {
    const world = newWorld();
    const { body } = world.state.agents.yara;
    const id = EAGLES[0].id;
    const y = standingHeight(x, z) + 14;
    world.state.bonds[id] = { yara: 1 };
    noteAnimals(world.state, [{ id, species: 'eagle', x, y, z, yaw: 0 }]);
    Object.assign(world.state.combat.animals[id], { mode: 'carry', with: 'yara' });
    takeSeat(body, id, 1, world.state.combat.animals[id]);
    Object.assign(body, { grounded: false, y: y + EAGLE.seat });
    body.ride!.speed = EAGLE.cruise;
    let [least, most, last] = [99, 0, { x, z }];
    let keys = { ...IDLE_INTENT };
    for (let i = 0; i < 1800; i += 1) {
      if (i % 20 === 0) keys = { ...IDLE_INTENT, move: roll() < 0.3 ? { x: 0, y: 0 } : { x: roll() * 2 - 1, y: roll() * 2 - 1 }, look: { yaw: roll() * 6.28, pitch: 0 }, sprint: roll() < 0.4, sink: roll() < 0.45, jump: roll() < 0.25 };
      submitIntent(world, keys);
      stepWorld(world, STEP);
      const at = mountOf(body, world.state.world.waterLevel)!;
      const went = apart(last, at) / STEP;
      last = { x: at.x, z: at.z };
      if (body.grounded || i < 10) continue;
      least = Math.min(least, went);
      most = Math.max(most, went);
      expect(at.y - standingHeight(at.x, at.z)).toBeGreaterThan(0.7);
    }
    expect(least).toBeGreaterThan(1.5);
    expect(most).toBeLessThan(WINGS.eagle.fastest * 1.4);
  });
});

describe('coming down', () => {
  it.each([['eagle', CALLED.flies], ['macaw', MACAW.flies]] as const)('an %s sets its feet down from anywhere, and is never still on the way', (kind, how) => {
    const wings = WINGS[kind];
    for (let n = 0; n < 30; n += 1) {
      const to = { x: 120 + roll() * 40 - 20, z: 5 + roll() * 30 - 15, y: 0 };
      to.y = standingHeight(to.x, to.z) + (kind === 'eagle' ? EAGLE.stands : 1.5 + roll() * 6);
      const [turn, far] = [roll() * 6.28, 3 + roll() * 77];
      const from = { x: to.x + Math.cos(turn) * far, z: to.z + Math.sin(turn) * far };
      if (getLayout().colliders.clearance(from.x, from.z) < 1.2) continue;
      const bird = { ...from, y: Math.max(to.y, standingHeight(from.x, from.z) + 1.3) + roll() * 25, yaw: roll() * 6.28, air: roll() < 0.3 ? undefined : { speed: 12, vy: 0, turn: 0, flown: 1 } } as unknown as AnimalRecord;
      let down = false;
      for (let t = 0; t < 40 && !down; t += STEP) {
        const was = { x: bird.x, z: bird.z };
        down = alightOn(bird, wings, to, how, 0, STEP);
        const went = apart(was, bird) / STEP;
        expect(went).toBeLessThan(wings.fastest * 1.4);
        if (apart(bird, to) > 4 && t > 0.5) expect(went).toBeGreaterThan(1);
      }
      expect(down).toBe(true);
      expect(apart(bird, to)).toBeLessThan(0.05);
    }
  });
});
