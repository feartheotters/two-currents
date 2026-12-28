import { describe, expect, it } from 'vitest';
import { BLUFF } from '../src/data/places';
import { RESIDENTS } from '../src/data/residents';
import { CLOCK, MOTOR } from '../src/data/rules';
import { affordancesFor, registerAffordance, registerInteraction } from '../src/sim/affordances';
import { spawnNpc, teleport } from '../src/sim/debug';
import { getLayout } from '../src/sim/layout';
import { createRng } from '../src/sim/rng';
import { playerAgent } from '../src/sim/state';
import { LocalTransport } from '../src/sim/transport';
import { IDLE_INTENT, requestAffordance, stepWorld, submitIntent, targetOf } from '../src/sim/world';
import type { InputIntent } from '../src/sim/types';
import { newWorld, run } from './helpers';

const HOUR = CLOCK.dayLengthSec / 24;

function act(targetId: string, affordanceId: string, arg?: string): InputIntent {
  return { ...IDLE_INTENT, affordance: { targetId, affordanceId, arg } };
}

describe('controller, driven only by intents', () => {
  it('accelerates to run speed, sprints faster, and stops quickly', () => {
    const world = newWorld('kaue');
    const player = playerAgent(world.state);
    if (!player) throw new Error('no player');
    teleport(world.state, 'kaue', 'bluff');
    const forward: InputIntent = { ...IDLE_INTENT, move: { x: 0, y: 1 } };
    for (let i = 0; i < 30; i += 1) {
      submitIntent(world, forward);
      stepWorld(world, 1 / 60);
    }
    expect(Math.hypot(player.body.vx, player.body.vz)).toBeGreaterThan(MOTOR.runSpeed * 0.9);
    for (let i = 0; i < 60; i += 1) {
      submitIntent(world, { ...forward, sprint: true });
      stepWorld(world, 1 / 60);
    }
    expect(Math.hypot(player.body.vx, player.body.vz)).toBeGreaterThan(MOTOR.runSpeed * 1.3);
    for (let i = 0; i < 30; i += 1) {
      submitIntent(world, IDLE_INTENT);
      stepWorld(world, 1 / 60);
    }
    expect(Math.hypot(player.body.vx, player.body.vz)).toBeLessThan(0.05);
  });

  it('jumps and lands back on the ground', () => {
    const world = newWorld('kaue');
    const player = playerAgent(world.state);
    if (!player) throw new Error('no player');
    teleport(world.state, 'kaue', 'bluff');
    stepWorld(world, 1 / 60);
    const ground = player.body.y;
    let apex = ground;
    for (let i = 0; i < 90; i += 1) {
      submitIntent(world, { ...IDLE_INTENT, jump: i < 12 });
      stepWorld(world, 1 / 60);
      apex = Math.max(apex, player.body.y);
    }
    expect(apex - ground).toBeGreaterThan(0.5);
    expect(player.body.y).toBeCloseTo(ground, 1);
    expect(player.body.grounded).toBe(true);
  });
});

describe('jumping on the move', () => {
  it.each([['running', false, MOTOR.runSpeed], ['sprinting', true, MOTOR.sprintSpeed]] as const)('leaves the ground %s and keeps its speed until it lands', (_, sprint, speed) => {
    const world = newWorld('kaue');
    const body = playerAgent(world.state)!.body;
    teleport(world.state, 'kaue', { x: -150, z: -152 });
    const on: InputIntent = { ...IDLE_INTENT, move: { x: 0, y: 1 }, sprint };
    for (let i = 0; i < 40; i += 1) {
      submitIntent(world, on);
      stepWorld(world, 1 / 60);
    }
    const from = { x: body.x, y: body.y, z: body.z };
    let [apex, slowest, aloft] = [body.y, Infinity, 0];
    for (let i = 0; i < 60; i += 1) {
      submitIntent(world, { ...on, jump: i < 16 });
      stepWorld(world, 1 / 60);
      if (body.grounded) break;
      aloft += 1;
      apex = Math.max(apex, body.y);
      slowest = Math.min(slowest, Math.hypot(body.vx, body.vz));
    }
    expect(aloft).toBeGreaterThan(20);
    expect(apex - from.y).toBeGreaterThan(0.6);
    expect(slowest).toBeGreaterThan(speed * 0.95);
    expect(Math.hypot(body.x - from.x, body.z - from.z)).toBeGreaterThan(speed * 0.4);
  });
});

describe('transport seam', () => {
  it('carries every intent and every event batch over the local transport', () => {
    const world = newWorld('yara');
    const transport = world.transport;
    if (!(transport instanceof LocalTransport)) throw new Error('expected the local transport');
    const seen: string[] = [];
    transport.onMessage((msg) => seen.push(msg.kind));
    teleport(world.state, 'yara', 'jurema');
    submitIntent(world, act('jurema', 'greet'));
    const events = run(world, 3);
    expect(transport.delivered.intent).toBe(1);
    expect(transport.delivered.events).toBeGreaterThan(0);
    expect(seen).toContain('intent');
    expect(seen).toContain('events');
    expect(events.some((event) => event.type === 'speech' && event.agentId === 'jurema')).toBe(true);
  });
});

describe('interactions', () => {
  it('walks to the target before acting', () => {
    const world = newWorld('yara');
    const player = playerAgent(world.state);
    const post = targetOf(world, 'landing_post');
    if (!player || !post) throw new Error('setup');
    const far = Math.hypot(player.body.x - post.standX, player.body.z - post.standZ);
    expect(far).toBeGreaterThan(5);
    submitIntent(world, act('landing_post', 'leave_clue', 'wait_samauma'));
    run(world, 1);
    expect(world.state.clues).toHaveLength(0);
    run(world, 12);
    expect(world.state.clues.filter((clue) => clue.author === 'yara')).toHaveLength(1);
    expect(world.state.clues.find((clue) => clue.author === 'yara')?.meaning).toBe('wait_samauma');
    expect(Math.hypot(player.body.x - post.standX, player.body.z - post.standZ)).toBeLessThan(2.5);
  });

  it('raises trust the first time a gift crosses the quarrel', () => {
    const world = newWorld('yara');
    const record = world.state.characters.yara;
    record.inventory = ['dried_pirarucu', 'acai_berries'];
    teleport(world.state, 'yara', 'taina');
    submitIntent(world, act('taina', 'give', 'dried_pirarucu'));
    run(world, 3);
    expect(record.inventory).toEqual(['acai_berries']);
    expect(world.state.world.communityTrust).toBe(1);
    expect(world.state.agents.taina.relationships.yara).toBeGreaterThan(0);
    teleport(world.state, 'yara', 'taina');
    submitIntent(world, act('taina', 'give', 'acai_berries'));
    run(world, 3);
    expect(world.state.world.communityTrust).toBe(1);
  });

  it('counts foraging in the other town\'s orchard against the forager, once', () => {
    const world = newWorld('yara');
    world.state.characters.yara.inventory = [];
    const plants = getLayout().objects.filter((object) => object.type === 'peach_palm' && Math.hypot(object.x - BLUFF.x, object.z - BLUFF.z) < BLUFF.flatRadius);
    expect(plants.length).toBeGreaterThan(1);
    for (const plant of plants.slice(0, 2)) {
      teleport(world.state, 'yara', plant.id);
      submitIntent(world, act(plant.id, 'forage'));
      run(world, 3);
    }
    expect(world.state.characters.yara.inventory).toEqual(['peach_palm_fruit', 'peach_palm_fruit']);
    expect(world.state.world.communityTrust).toBe(-1);
  });

  it('rests at a hearth, which speeds the clock until the player moves', () => {
    const world = newWorld('kaue');
    const hearth = getLayout().objects.find((object) => object.type === 'hearth');
    if (!hearth) throw new Error('no hearth');
    teleport(world.state, 'kaue', hearth.id);
    submitIntent(world, act(hearth.id, 'rest'));
    run(world, 2);
    expect(world.state.clock.speed).toBe(CLOCK.restSpeed);
    expect(world.state.agents.kaue.anim).toBe('lie');
    submitIntent(world, { ...IDLE_INTENT, move: { x: 0, y: 1 } });
    stepWorld(world, 1 / 60);
    expect(world.state.clock.speed).toBe(1);
  });

  it('offers affordances from data, and new ones through the registries', () => {
    const world = newWorld('yara');
    const player = playerAgent(world.state);
    const jurema = targetOf(world, 'jurema');
    if (!player || !jurema) throw new Error('setup');
    const ids = affordancesFor(world.state, player, jurema).map((entry) => entry.id);
    expect(ids).toEqual(expect.arrayContaining(['greet', 'chat', 'ask', 'give']));
    world.state.characters.yara.inventory = [];
    expect(affordancesFor(world.state, player, jurema).map((entry) => entry.id)).not.toContain('give');

    registerAffordance({ id: 'wave', label: 'Wave', glyph: '~', targets: ['npc'], interaction: 'wave', range: 30 });
    registerInteraction('wave', (context) => {
      context.state.flags.waved = 1;
    });
    expect(affordancesFor(world.state, player, jurema).map((entry) => entry.id)).toContain('wave');
    teleport(world.state, 'yara', 'jurema');
    expect(requestAffordance(world, player, 'jurema', 'wave')).toBe(true);
    run(world, 1);
    expect(world.state.flags.waved).toBe(1);
  });
});

describe('resident simulation', () => {
  it('keeps at least fourteen residents living on schedules', () => {
    const world = newWorld('yara');
    expect(RESIDENTS.length).toBeGreaterThanOrEqual(14);
    const residents = Object.values(world.state.agents).filter((agent) => agent.kind === 'resident');
    expect(residents.length).toBeGreaterThanOrEqual(14);
    const start = new Map(residents.map((agent) => [agent.id, { x: agent.body.x, z: agent.body.z }]));
    const kinds = new Set<string>();
    for (let hour = 0; hour < 7; hour += 1) {
      run(world, HOUR);
      residents.forEach((agent) => kinds.add(agent.task.kind));
    }
    const moved = residents.filter((agent) => {
      const from = start.get(agent.id);
      return from ? Math.hypot(agent.body.x - from.x, agent.body.z - from.z) > 4 : false;
    });
    expect(moved.length).toBeGreaterThanOrEqual(12);
    expect(kinds.size).toBeGreaterThanOrEqual(3);
    for (const agent of residents) {
      for (const value of [agent.needs.rest, agent.needs.hunger, agent.needs.social]) {
        expect(value).toBeGreaterThanOrEqual(0);
        expect(value).toBeLessThanOrEqual(1);
      }
    }
    const feelings = residents.flatMap((agent) => Object.entries(agent.relationships).filter(([id]) => id !== 'yara' && id !== 'kaue'));
    expect(feelings.length).toBeGreaterThan(0);
  });

  it('is deterministic for a seed', () => {
    const a = newWorld('yara', 99);
    const b = newWorld('yara', 99);
    run(a, 60);
    run(b, 60);
    for (const id of Object.keys(a.state.agents)) {
      expect(a.state.agents[id].body.x).toBe(b.state.agents[id].body.x);
      expect(a.state.agents[id].body.z).toBe(b.state.agents[id].body.z);
    }
    const first = createRng(1300);
    const second = createRng(1300);
    expect([first(), first(), first()]).toEqual([second(), second(), second()]);
    expect(a.state.meta.seed).toBe(99);
  });

  it('takes in a spawned resident', () => {
    const world = newWorld('yara');
    const before = Object.keys(world.state.agents).length;
    const spawned = spawnNpc(world.state, { x: BLUFF.x + 3, z: BLUFF.z + 3 });
    expect(Object.keys(world.state.agents).length).toBe(before + 1);
    run(world, 30);
    expect(world.state.agents[spawned.id].kind).toBe('resident');
    expect(Number.isFinite(spawned.body.x)).toBe(true);
  });
});
