import { describe, expect, it } from 'vitest';
import { DEEDS, LABOURS, MANNERS, MEALS, REACT, RESPONSES, type DeedId } from '../src/data/reactions';
import { RESIDENTS } from '../src/data/residents';
import { getProse, PROSE } from '../src/data/prose';
import { CARRIED } from '../src/data/weapons';
import { teleport } from '../src/sim/debug';
import { isDown } from '../src/sim/fighters';
import { getLayout } from '../src/sim/layout';
import { raise, reactionCommand, wallBetween } from '../src/sim/reactions';
import { deserialize, serialize } from '../src/sim/save';
import { playerAgent, standingHeight } from '../src/sim/state';
import { flagKey } from '../src/sim/stats';
import { IDLE_INTENT, stepWorld, submitIntent, type World } from '../src/sim/world';
import type { AgentState, WorldEvent } from '../src/sim/types';
import { newWorld, run } from './helpers';

const TICK = 1 / 30;

/** Kauê on open ground in Itá-Mirim by day, with these people a few metres off and looking his way, and everyone else gone. */
function plaza(ids: string[], gap = 4): { world: World; me: AgentState; them: AgentState[] } {
  const world = newWorld('kaue');
  const { state } = world;
  state.clock.hours = 9;
  for (const id of Object.keys(state.agents)) if (id !== 'kaue' && !ids.includes(id)) teleport(state, id, { x: -20 + Math.random(), z: -145 });
  teleport(state, 'kaue', { x: -150, z: -150 });
  ids.forEach((id, i) => {
    teleport(state, id, { x: -150 + (i - (ids.length - 1) / 2) * 1.6, z: -150 + gap });
    const npc = state.agents[id];
    npc.body.yaw = Math.PI;
    npc.task = { ...npc.task, kind: 'idle', until: 1e6, arrived: true, x: npc.body.x, z: npc.body.z };
    npc.greetReadyAt = 1e6;
    npc.relationships.kaue = 10;
  });
  // Whatever they made of his being there is over with.
  state.flags[flagKey('kaue', 'seen_ita_mirim')] = state.clock.hours;
  run(world, 5);
  state.reactions = {};
  return { world, me: playerAgent(state) as AgentState, them: ids.map((id) => state.agents[id]) };
}

const at = (npc: { body: { x: number; y: number; z: number } }): { x: number; y: number; z: number } => ({ x: npc.body.x, y: npc.body.y, z: npc.body.z });
const did = (world: World, id: DeedId, to: string | null = null): number => raise(world, { id, by: 'kaue', to, ...at(world.state.agents.kaue) });
const doing = (world: World, id: string): string | undefined => world.state.reactions[id]?.response;
/** Runs until somebody reacts to this deed, and says how. */
function until(world: World, id: string, deed: DeedId, seconds = 4): string | undefined {
  for (let t = 0; t < seconds; t += TICK) {
    stepWorld(world, TICK);
    if (world.state.reactions[id]?.deed === deed) return doing(world, id);
  }
  return undefined;
}

describe('the table of reactions', () => {
  it('gives every resident manners, and every deed something for anybody to do', () => {
    for (const { id } of RESIDENTS) expect(MANNERS[id], id).toBeDefined();
    for (const [id, deed] of Object.entries(DEEDS)) {
      const last = deed.rules[deed.rules.length - 1];
      expect(Object.keys(last).filter((key) => key !== 'do' && key !== 'say'), id).toEqual([]);
      for (const rule of deed.rules) expect(RESPONSES[rule.do], id).toBeDefined();
    }
    expect(LABOURS.length + MEALS.length).toBeGreaterThan(5);
  });

  it('has words for everything that is said, and says everything that has words', () => {
    const keys = new Set(Object.values(DEEDS).flatMap(({ rules }) => rules.flatMap(({ say }) => say ?? [])));
    for (const key of keys) expect(getProse(`re_${key}_1`), key).toBeDefined();
    for (const id of [...PROSE.keys()].filter((entry) => entry.startsWith('re_'))) {
      const [, key, who] = /^re_(.+)_([a-z]+|\d+)$/.exec(id) ?? [];
      expect(keys.has(key), id).toBe(true);
      expect(/^\d+$/.test(who) || who in MANNERS || who === 'yara' || who === 'kaue', id).toBe(true);
    }
  });
});

describe('what people notice', () => {
  it('is what is in front of them or loud enough, and not what is behind a wall', () => {
    const { world, them } = plaza(['raoni'], 7);
    expect(did(world, 'hop')).toBe(1);
    world.state.reactions = {};
    world.notice.recall.clear();
    them[0].body.yaw = 0;
    expect(did(world, 'hop'), 'behind his back').toBe(0);
    expect(did(world, 'tumble'), 'heard').toBe(1);
    const wall = getLayout().colliders.all?.find((c: { kind: string; r?: number }) => c.kind === 'segment' && (c.r ?? 0) >= 0.18) as unknown as { ax: number; az: number; bx: number; bz: number };
    const [mx, mz, len] = [(wall.ax + wall.bx) / 2, (wall.az + wall.bz) / 2, Math.hypot(wall.bx - wall.ax, wall.bz - wall.az)];
    const [nx, nz] = [-(wall.bz - wall.az) / len, (wall.bx - wall.ax) / len];
    expect(wallBetween({ x: mx + nx, z: mz + nz }, { x: mx - nx, z: mz - nz })).toBe(true);
    expect(wallBetween({ x: mx + nx, z: mz + nz }, { x: mx + nx * 1.2, z: mz + nz * 1.2 })).toBe(false);
  });

  it('comes a moment after it happens, and then they turn to it', () => {
    const { world, me, them } = plaza(['raoni'], 6);
    them[0].body.yaw = 0;
    did(world, 'tumble');
    const reaction = world.state.reactions.raoni;
    expect(reaction.at - world.state.clock.seconds).toBeGreaterThan(0.15);
    expect(reactionCommand(world, them[0], TICK)).toBeNull();
    run(world, 1.6);
    const facing = Math.atan2(me.body.x - them[0].body.x, me.body.z - them[0].body.z);
    expect(Math.cos(them[0].body.yaw - facing)).toBeGreaterThan(0.95);
    run(world, 4);
    expect(world.state.reactions.raoni).toBeUndefined();
    expect(them[0].task.kind).not.toBe('react');
  });

  it('stops being news when it is done over and over', () => {
    const { world } = plaza(['raoni']);
    const seen: (string | undefined)[] = [];
    for (let i = 0; i < 5; i += 1) {
      did(world, 'hop');
      seen.push(doing(world, 'raoni'));
      run(world, 26);
      world.state.agents.raoni.body.yaw = Math.PI;
      world.state.reactions = {};
    }
    expect(seen).toEqual(['laugh', 'laugh', 'glance', 'glance', undefined]);
  });

  it('is not spoken of by everybody at once', () => {
    const { world, them } = plaza(['raoni', 'caua', 'kaya', 'ubirata', 'jaci']);
    expect(did(world, 'tumble')).toBe(5);
    run(world, 1);
    expect(them.filter((npc) => npc.speech !== null)).toHaveLength(1);
  });

  it('does not wake a sleeper unless it is grave', () => {
    const { world, them } = plaza(['raoni']);
    them[0].task = { ...them[0].task, kind: 'sleep' };
    expect(did(world, 'tumble')).toBe(0);
    expect(did(world, 'violence')).toBe(1);
  });
});

describe('how people differ', () => {
  it('sends the timid running from violence, makes the brave stand, and has friends plead', () => {
    const { world, them } = plaza(['potira', 'iracema', 'raoni', 'jaci']);
    const before = them.map(at);
    them[3].relationships.raoni = 80;
    raise(world, { id: 'violence', by: 'kaue', to: 'raoni', ...at(them[2]) });
    expect(doing(world, 'potira')).toBe('flee');
    expect(doing(world, 'iracema')).toBe('guard');
    expect(doing(world, 'jaci')).toBe('plead');
    run(world, 4.5);
    const moved = them.map((npc, i) => Math.hypot(npc.body.x - before[i].x, npc.body.z - before[i].z));
    expect(moved[0]).toBeGreaterThan(5);
    expect(moved[1]).toBeLessThan(1);
    expect(world.state.combat.wielding.iracema).toBeDefined();
    run(world, 4);
    expect(world.state.combat.wielding.iracema).toBeUndefined();
  });

  it('has a merry person laugh at a stumble and the healer ask after it', () => {
    const { world } = plaza(['ubirata', 'ubirajara']);
    did(world, 'tumble');
    expect(doing(world, 'ubirata')).toBe('laugh');
    expect(doing(world, 'ubirajara')).toBe('concern');
    expect(run(world, 1).some(({ sound }) => sound?.voice === 'laugh_low')).toBe(true);
  });

  it('keeps everyone on dry, level ground when they step back', () => {
    const { world, them } = plaza(['potira', 'raoni', 'piata', 'caua'], 1.6);
    did(world, 'swing');
    const before = them.map(at);
    run(world, 2);
    them.forEach((npc, i) => {
      // Piatá has a post at his back, and stays where he is.
      if (npc.id === 'potira' || npc.id === 'caua') expect(Math.hypot(npc.body.x + 150, npc.body.z + 150)).toBeGreaterThan(Math.hypot(before[i].x + 150, before[i].z + 150) + 0.5);
      expect(Math.abs(standingHeight(npc.body.x, npc.body.z) - npc.body.y)).toBeLessThan(0.3);
      expect(Math.cos(npc.body.yaw - Math.atan2(-150 - npc.body.x, -150 - npc.body.z)), 'still facing him').toBeGreaterThan(0.88);
    });
  });
});

describe('what a player does', () => {
  it('is noticed when they hop about, run at someone, or stand and say nothing', () => {
    const { world, me } = plaza(['raoni']);
    let hopped: string | undefined;
    for (let i = 0; i < 180 && !hopped; i += 1) {
      submitIntent(world, { ...IDLE_INTENT, jump: i % 30 < 2 });
      stepWorld(world, TICK);
      if (world.state.reactions.raoni?.deed === 'hop') hopped = doing(world, 'raoni');
    }
    expect(hopped).toBe('laugh');
    run(world, 6);
    teleport(world.state, 'kaue', { x: me.body.x, z: me.body.z + 2.95 });
    expect(until(world, 'raoni', 'crowd', 8)).toBeDefined();
  });

  it('draws laughter when a small fall hurts, and help when a great one does', () => {
    const { world, me, them } = plaza(['jaci', 'raoni'], 6);
    const dropFrom = (metres: number): void => {
      me.body.y += metres;
      me.body.grounded = false;
      run(world, 1.8);
    };
    dropFrom(4);
    expect(world.state.characters.kaue.stats.health).toBeLessThan(100);
    expect(world.state.reactions.raoni).toMatchObject({ deed: 'tumble', response: 'laugh' });
    run(world, 8);
    dropFrom(12);
    expect(world.state.reactions.jaci).toMatchObject({ deed: 'crash', response: 'help' });
    let events: WorldEvent[] = [];
    for (let i = 0; i < 12 && !events.some(({ proseId }) => proseId === 'toast_helped_up'); i += 1) events = run(world, 1);
    expect(events.some(({ proseId }) => proseId === 'toast_helped_up')).toBe(true);
    expect(isDown(world.state, 'kaue')).toBe(false);
    expect(Math.min(...them.map((npc) => Math.hypot(npc.body.x - me.body.x, npc.body.z - me.body.z)))).toBeLessThan(1.5);
  });

  it('puts people on their guard with a weapon in the hand, unless they are friends', () => {
    const { world, them } = plaza(['iracema', 'raoni', 'potira']);
    them[1].relationships.kaue = 60;
    world.state.characters.kaue.tools.push(...CARRIED);
    world.state.combat.wielding.kaue = 'spear';
    expect(until(world, 'iracema', 'armed', 2)).toBe('guard');
    expect(doing(world, 'raoni')).toBe('glance');
    expect(doing(world, 'potira')).toBe('recoil');
  });

  it('is greeted on coming home after a day away, and on coming to the other town, once', () => {
    const { world, me } = plaza(['raoni', 'jaci']);
    world.state.flags[flagKey('kaue', 'seen_ita_mirim')] -= 20;
    expect(until(world, 'raoni', 'arrive_home', 2)).toBe('beckon');
    run(world, 6);
    expect(until(world, 'raoni', 'arrive_home', 3)).toBeUndefined();
    me.settlement = 'igapo_acu';
    delete world.state.flags[flagKey('kaue', 'seen_ita_mirim')];
    expect(until(world, 'raoni', 'arrive_guest', 2)).toBe('beckon');
  });

  it('makes people turn their backs for as long as the feud lasts', () => {
    const { world, me, them } = plaza(['raoni'], 3);
    world.state.flags.feud_ita_mirim = world.state.clock.hours + 5;
    expect(until(world, 'raoni', 'shunned', 2)).toBe('shun');
    run(world, 1.5);
    expect(Math.cos(them[0].body.yaw - Math.atan2(me.body.x - them[0].body.x, me.body.z - them[0].body.z))).toBeLessThan(0);
    world.state.flags.feud_ita_mirim = 0;
    run(world, 8);
    expect(until(world, 'raoni', 'shunned', 2)).toBeUndefined();
  });

  it('is seen the same whichever player does it', () => {
    const { world } = plaza(['raoni']);
    const { state } = world;
    state.agents.yara.kind = 'player';
    teleport(state, 'yara', { x: -148, z: -150 });
    state.combat.wielding.yara = 'spear';
    expect(until(world, 'raoni', 'armed', 3)).toBe('watch');
    expect(state.reactions.raoni.by).toBe('yara');
  });
});

describe('reactions and the rest of the game', () => {
  it('leave someone who is talking alone, unless it is grave', () => {
    const { world, them } = plaza(['raoni']);
    them[0].task = { ...them[0].task, kind: 'wait', targetId: 'kaue', until: 1e6 };
    expect(did(world, 'tumble')).toBe(0);
    expect(did(world, 'near_miss')).toBe(1);
  });

  it('give way to a talk, and can be saved and loaded half way', () => {
    const { world, them } = plaza(['raoni']);
    did(world, 'climb');
    run(world, 1);
    expect(them[0].task.kind).toBe('react');
    const loaded = deserialize(serialize(world.state));
    expect(loaded?.reactions.raoni?.deed).toBe('climb');
    submitIntent(world, { ...IDLE_INTENT, affordance: { targetId: 'raoni', affordanceId: 'greet' } });
    const events = run(world, 6);
    expect(world.state.reactions.raoni).toBeUndefined();
    expect(events.some(({ type }) => type === 'speech')).toBe(true);
  });

  it('stop for a scene', () => {
    const { world } = plaza(['raoni']);
    did(world, 'tumble');
    stepWorld(world, TICK, { cinematic: true });
    expect(world.state.reactions).toEqual({});
  });

  it('never touch the story\'s own chances', () => {
    const { world } = plaza(['raoni', 'jaci', 'potira']);
    const before = world.state.meta.rngState;
    for (const id of Object.keys(DEEDS) as DeedId[]) did(world, id);
    for (const npc of Object.values(world.state.agents)) for (let i = 0; i < 60 && npc.id in world.state.reactions; i += 1) reactionCommand(world, npc, TICK);
    expect(world.state.meta.rngState).toBe(before);
    expect(REACT.ignoreAfter).toBeGreaterThan(REACT.glanceAfter);
  });
});
