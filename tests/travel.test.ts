import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { placeAlong } from '../src/app/picking';
import { ISLAND } from '../src/data/places';
import { MOTOR, RULES } from '../src/data/rules';
import { canHail } from '../src/sim/attention';
import { targetIdOf, trunksNear } from '../src/sim/climb';
import { horizontalSpeed } from '../src/sim/controller';
import { teleport } from '../src/sim/debug';
import { getLayout } from '../src/sim/layout';
import { isDeep, isPassable, nearestPassable } from '../src/sim/nav';
import { standingHeight } from '../src/sim/state';
import type { AgentState } from '../src/sim/types';
import { IDLE_INTENT, submitIntent, type World } from '../src/sim/world';
import { newWorld, run } from './helpers';

const PLAZA = { x: -150, z: -152 };

function go(world: World, x: number, z: number, sprint = false): void {
  submitIntent(world, { ...IDLE_INTENT, sprint, travel: { x, z } });
}

function me(world: World): AgentState {
  return world.state.agents[world.state.playerChar as string];
}

const gap = (agent: AgentState, at: { x: number; z: number }): number => Math.hypot(agent.body.x - at.x, agent.body.z - at.z);

/** Deep water a little way off a shore that can be stood on. */
function swimSpot(level: number): { shore: { x: number; z: number }; water: { x: number; z: number } } {
  for (let x = -140; x < 140; x += 4) {
    for (let z = 180; z < 280; z += 4) {
      if (!isDeep(x, z, level)) continue;
      // Asked for as if the river stood higher, so it is well clear of the drop.
      const shore = nearestPassable(x, z, level + 0.7, 'foot', 10);
      if (shore && Math.hypot(shore.x - x, shore.z - z) > 4) return { shore, water: { x, z } };
    }
  }
  throw new Error('No such place.');
}

describe('going to a place', () => {
  it('runs to somewhere far, and stops there', () => {
    const world = newWorld('kaue');
    teleport(world.state, 'kaue', PLAZA);
    const goal = nearestPassable(-138, -140, world.state.world.waterLevel) as { x: number; z: number };
    go(world, goal.x, goal.z);
    run(world, 1);
    expect(world.travel).not.toBeNull();
    expect(horizontalSpeed(me(world).body)).toBeGreaterThan(MOTOR.walkSpeed + 0.5);
    run(world, 10);
    expect(gap(me(world), goal)).toBeLessThan(0.6);
    expect(world.travel).toBeNull();
  });

  it('walks to somewhere near, and sprints when Run is on', () => {
    const world = newWorld('kaue');
    teleport(world.state, 'kaue', PLAZA);
    go(world, PLAZA.x + 2.6, PLAZA.z);
    run(world, 0.8);
    expect(horizontalSpeed(me(world).body)).toBeLessThanOrEqual(MOTOR.walkSpeed + 0.05);
    go(world, -138, -140, true);
    run(world, 1.2);
    expect(horizontalSpeed(me(world).body)).toBeGreaterThan(MOTOR.runSpeed + 0.5);
  });

  it('goes on through a jump', () => {
    const world = newWorld('kaue');
    teleport(world.state, 'kaue', PLAZA);
    const goal = nearestPassable(-138, -140, world.state.world.waterLevel) as { x: number; z: number };
    go(world, goal.x, goal.z);
    run(world, 0.6);
    const ground = me(world).body.y;
    submitIntent(world, { ...IDLE_INTENT, jump: true });
    run(world, 0.2);
    expect(me(world).body.y - ground).toBeGreaterThan(0.4);
    expect(world.travel).not.toBeNull();
    submitIntent(world, IDLE_INTENT);
    run(world, 10);
    expect(gap(me(world), goal)).toBeLessThan(0.6);
  });

  it('gives way at once to the player\'s own steering', () => {
    const world = newWorld('kaue');
    teleport(world.state, 'kaue', PLAZA);
    go(world, -138, -140);
    run(world, 0.5);
    submitIntent(world, { ...IDLE_INTENT, move: { x: 0, y: -1 } });
    run(world, 0.1);
    expect(world.travel).toBeNull();
    expect(me(world).path).toHaveLength(0);
  });

  it('swims where it is too deep to stand', () => {
    const world = newWorld('kaue');
    const { shore, water } = swimSpot(world.state.world.waterLevel);
    teleport(world.state, 'kaue', shore);
    go(world, water.x, water.z);
    run(world, 14);
    expect(gap(me(world), water)).toBeLessThan(1);
    expect(me(world).body.mode).toBe('swim');
    go(world, shore.x, shore.z);
    run(world, 14);
    expect(me(world).body.mode).toBe('foot');
  });

  it('will not set out on a swim there is no strength for', () => {
    const world = newWorld('kaue');
    const { shore, water } = swimSpot(world.state.world.waterLevel);
    teleport(world.state, 'kaue', shore);
    world.state.characters.kaue.stats.endurance = 0.4;
    go(world, water.x, water.z);
    expect(run(world, 0.5).some((event) => event.proseId === 'toast_too_far_to_swim')).toBe(true);
    expect(me(world).body.mode).toBe('foot');
    expect(world.travel).toBeNull();
  });

  it('paddles when in a canoe, and brings it to the water nearest a place on land', () => {
    const world = newWorld('kaue');
    const { state } = world;
    const level = state.world.waterLevel;
    const id = Object.keys(state.canoes).find((key) => isPassable(state.canoes[key].x, state.canoes[key].z, level, 'canoe')) as string;
    const canoe = state.canoes[id];
    const from = { x: canoe.x, z: canoe.z };
    canoe.riderId = 'kaue';
    Object.assign(me(world).body, { ...from, mode: 'canoe', canoeId: id });
    go(world, ISLAND.x, ISLAND.z);
    run(world, 6);
    expect(gap(me(world), from)).toBeGreaterThan(8);
    expect(me(world).body.mode).toBe('canoe');
  });
});

describe('where a click lands', () => {
  const level = 0;
  const towards = (from: THREE.Vector3, to: THREE.Vector3): THREE.Ray => new THREE.Ray(from, to.clone().sub(from).normalize());

  it('is the ground under it', () => {
    const at = placeAlong(towards(new THREE.Vector3(PLAZA.x, standingHeight(PLAZA.x, PLAZA.z) + 3, PLAZA.z), new THREE.Vector3(PLAZA.x + 3, standingHeight(PLAZA.x + 3, PLAZA.z), PLAZA.z)), PLAZA, level);
    expect(Math.hypot(at.x - PLAZA.x - 3, at.z - PLAZA.z)).toBeLessThan(0.6);
  });

  it('is the doorstep for the wall of a house, and that way for the sky', () => {
    const house = getLayout().buildings[0];
    const door = getLayout().objects.find((object) => object.id === `${house.id}_door`);
    const outside = { x: house.x + Math.cos(house.theta) * (house.halfLength + 5), z: house.z + Math.sin(house.theta) * (house.halfLength + 5) };
    const at = placeAlong(towards(new THREE.Vector3(outside.x, house.floorY + 2, outside.z), new THREE.Vector3(house.x, house.floorY + 1.2, house.z)), outside, level);
    expect(at).toEqual({ x: door?.standX, z: door?.standZ });
    const sky = placeAlong(new THREE.Ray(new THREE.Vector3(0, 40, 0), new THREE.Vector3(1, 1, 0).normalize()), { x: 0, z: 0 }, level);
    expect(sky.x).toBeGreaterThan(20);
    expect(Math.abs(sky.z)).toBeLessThan(0.01);
  });
});

describe('greeting someone', () => {
  function meeting(apart: number): { world: World; jaci: AgentState } {
    const world = newWorld('kaue');
    teleport(world.state, 'kaue', PLAZA);
    teleport(world.state, 'jaci', { x: PLAZA.x, z: PLAZA.z + apart });
    const jaci = world.state.agents.jaci;
    // On their way somewhere, with no wish to call out first.
    jaci.greetReadyAt = 1e9;
    jaci.path = [PLAZA.x + 12, PLAZA.z + apart];
    jaci.pathIndex = 0;
    jaci.task = { kind: 'work', until: 1e9, anim: 'work', targetId: null, x: PLAZA.x + 12, z: PLAZA.z + apart, arrived: false };
    run(world, 0.5);
    expect(horizontalSpeed(jaci.body)).toBeGreaterThan(1);
    return { world, jaci };
  }

  it('stops them at once, and they answer and wait as long as it takes', () => {
    const { world, jaci } = meeting(4);
    submitIntent(world, { ...IDLE_INTENT, attend: 'jaci' });
    const events = run(world, 0.1);
    const spot = { x: jaci.body.x, z: jaci.body.z };
    expect(events.some((event) => event.type === 'speech' && event.agentId === 'jaci')).toBe(true);
    expect(horizontalSpeed(jaci.body)).toBeLessThan(0.05);
    run(world, 40);
    expect(gap(jaci, spot)).toBeLessThan(0.1);
    expect(jaci.anim).toBe('idle');
    const toward = Math.atan2(me(world).body.x - jaci.body.x, me(world).body.z - jaci.body.z);
    expect(Math.cos(jaci.body.yaw - toward)).toBeGreaterThan(0.99);
  });

  it('lets them go back to what they were doing when nothing is chosen', () => {
    const { world, jaci } = meeting(4);
    submitIntent(world, { ...IDLE_INTENT, attend: 'jaci' });
    run(world, 5);
    submitIntent(world, { ...IDLE_INTENT, attend: null });
    run(world, 2.5);
    expect(jaci.task.kind).toBe('work');
    expect(horizontalSpeed(jaci.body)).toBeGreaterThan(1);
  });

  it('keeps them there while the player walks up to do what was chosen', () => {
    const { world, jaci } = meeting(7);
    submitIntent(world, { ...IDLE_INTENT, attend: 'jaci' });
    run(world, 3);
    const spot = { x: jaci.body.x, z: jaci.body.z };
    submitIntent(world, { ...IDLE_INTENT, attend: null, affordance: { targetId: 'jaci', affordanceId: 'chat' } });
    const events = run(world, 4);
    expect(events.some((event) => event.type === 'speech' && event.proseId?.startsWith('chat_jaci'))).toBe(true);
    expect(gap(jaci, spot)).toBeLessThan(0.3);
  });

  it('is only for people close by who are awake', () => {
    const { world, jaci } = meeting(RULES.hailRange + 3);
    expect(canHail(world.state, me(world), jaci)).toBe(false);
    teleport(world.state, 'jaci', { x: PLAZA.x, z: PLAZA.z + 3 });
    expect(canHail(world.state, me(world), jaci)).toBe(true);
    jaci.task = { ...jaci.task, kind: 'sleep', arrived: true };
    expect(canHail(world.state, me(world), jaci)).toBe(false);
  });

  it('ends when it comes to blows, and nobody can be greeted in a fight', () => {
    const { world, jaci } = meeting(1.4);
    submitIntent(world, { ...IDLE_INTENT, wield: 'fists', attend: 'jaci' });
    run(world, 0.5);
    submitIntent(world, { ...IDLE_INTENT, attend: 'jaci', affordance: { targetId: 'jaci', affordanceId: 'attack' } });
    run(world, 2);
    expect(world.state.combat.people.jaci?.foe).toBe('kaue');
    expect(canHail(world.state, me(world), jaci)).toBe(false);
    expect(jaci.task.kind).not.toBe('wait');
  });

  it('gives way to an attack, and going somewhere calls the attack off', () => {
    const { world } = meeting(7);
    submitIntent(world, { ...IDLE_INTENT, wield: 'fists' });
    run(world, 0.1);
    submitIntent(world, { ...IDLE_INTENT, affordance: { targetId: 'jaci', affordanceId: 'attack' } });
    run(world, 0.2);
    expect(world.state.combat.engage).toBe('jaci');
    go(world, PLAZA.x - 8, PLAZA.z);
    run(world, 0.3);
    expect(world.state.combat.engage).toBeNull();
    expect(world.travel).not.toBeNull();
    submitIntent(world, { ...IDLE_INTENT, look: { yaw: Math.PI, pitch: 0 }, attack: true });
    run(world, 0.3);
    expect(world.travel).toBeNull();
    expect(world.state.combat.moves.kaue?.kind).toBe('strike');
  });

  it('waits, like going somewhere, until the player is down from a tree', () => {
    const { world } = meeting(4);
    const { state } = world;
    const trunk = trunksNear(PLAZA.x, PLAZA.z, 200)[0];
    teleport(state, 'kaue', { x: trunk.x + trunk.girth + 0.4, z: trunk.z });
    teleport(state, 'jaci', { x: trunk.x + trunk.girth + 2.5, z: trunk.z });
    submitIntent(world, { ...IDLE_INTENT, affordance: { targetId: targetIdOf(trunk), affordanceId: 'climb' } });
    run(world, 0.5);
    expect(me(world).body.mode).toBe('climb');
    expect(canHail(state, me(world), state.agents.jaci)).toBe(false);
    go(world, trunk.x + 15, trunk.z);
    expect(run(world, 0.5).some((event) => event.proseId === 'toast_up_a_tree')).toBe(true);
    expect(world.travel).toBeNull();
    expect(me(world).body.mode).toBe('climb');
  });
});
