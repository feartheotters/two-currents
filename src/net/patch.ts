/* ================================================================== */
/*  Everything in the state that is not movement goes from host to     */
/*  guest as changes: a path and a new value. It is worked out by      */
/*  comparing with what was sent before, so a field added to the state */
/*  later is shared by itself. What moves every tick is left out here  */
/*  and goes in snapshots.                                             */
/* ================================================================== */

import { fromOtherSide } from '../sim/players';
import type { AgentState, GameState } from '../sim/types';

/** [path, value], or [path] when the thing is gone. */
export type Op = [string[], unknown] | [string[]];

type Tree = Record<string, unknown>;

const isTree = (value: unknown): value is Tree | unknown[] => typeof value === 'object' && value !== null;
/** Thousandths are fine enough for everything, and stop tiny changes from being sent. */
const short = (value: unknown): unknown => (typeof value === 'number' && !Number.isInteger(value) ? Math.round(value * 1000) / 1000 : value);

function copy(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(copy);
  if (!isTree(value)) return short(value);
  return Object.fromEntries(Object.entries(value).filter(([, entry]) => entry !== undefined).map(([key, entry]) => [key, copy(entry)]));
}

/** Notes how `next` differs from `last`, and brings `last` up to date with it. */
export function changes(last: Tree, next: Tree, path: string[] = [], ops: Op[] = []): Op[] {
  for (const key of Object.keys(next)) {
    const [was, is] = [last[key], next[key]];
    if (is === undefined) continue;
    const alike = isTree(was) && isTree(is) && Array.isArray(was) === Array.isArray(is) && !(Array.isArray(is) && is.length < (was as unknown[]).length);
    if (alike) changes(was as Tree, is as Tree, [...path, key], ops);
    else if (isTree(is) || short(is) !== was) {
      last[key] = copy(is);
      // A copy, because `last` goes on changing after this has been noted down.
      ops.push([[...path, key], isTree(is) ? structuredClone(last[key]) : last[key]]);
    }
  }
  for (const key of Object.keys(last)) {
    if (next[key] !== undefined) continue;
    delete last[key];
    ops.push([[...path, key]]);
  }
  return ops;
}

/** Makes the changes. Paths that lead nowhere are passed over. */
export function applyOps(state: GameState, ops: readonly Op[]): void {
  for (const [path, ...value] of ops) {
    if (!Array.isArray(path) || path.length === 0 || path.some((key) => typeof key !== 'string' || key === '__proto__' || key === 'constructor' || key === 'prototype')) continue;
    let at: unknown = state;
    for (const key of path.slice(0, -1)) at = isTree(at) ? (at as Tree)[key] : undefined;
    if (!isTree(at)) continue;
    const key = path[path.length - 1];
    if (value.length > 0) (at as Tree)[key] = value[0];
    else delete (at as Tree)[key];
  }
}

/* ------------------------------ What is shared --------------------- */

/** A person without what snapshots carry, and without what only the host's rules look at. */
function personOf(agent: AgentState): Tree {
  const { body, anim: _anim, path: _path, pathIndex: _index, needs: _needs, stuckFor: _stuck, greetReadyAt: _ready, pending: _pending, sighting: _seen, sightings: _both, fall: _fall, ...rest } = agent;
  return { ...rest, body: { canoeId: body.canoeId } };
}

/** The part of the host's world that is kept in step by changes, as the guest sees it. */
export function shareOf(state: GameState): Tree {
  const { clock: _clock, config: _config, gallery: _gallery, meta, world, agents, canoes, combat, ...rest } = fromOtherSide(state);
  const { waterLevel: _level, ...stats } = world;
  return {
    ...rest,
    world: stats,
    meta: { journalSeq: meta.journalSeq, spawnSeq: meta.spawnSeq },
    agents: Object.fromEntries(Object.entries(agents).map(([id, agent]) => [id, personOf(agent)])),
    canoes: Object.fromEntries(Object.entries(canoes).map(([id, canoe]) => [id, canoe.riderId ? { riderId: canoe.riderId } : canoe])),
    combat: {
      ...combat,
      // Each player's own game moves the calm animals. From the moment one is hurt, the host does.
      animals: Object.fromEntries(Object.entries(combat.animals).filter(([, { mode }]) => mode !== 'calm').map(([id, { x: _x, y: _y, z: _z, yaw: _yaw, air: _air, fall: _fall, ...animal }]) => [id, animal])),
      shots: combat.shots,
    },
  };
}

/** Remembers what the guest has, and says what has to be sent to keep it so. */
export class Sharer {
  private readonly last: Tree;

  constructor(state: GameState) {
    this.last = copy(shareOf(state)) as Tree;
  }

  changes(state: GameState): Op[] {
    const next = shareOf(state);
    const ops: Op[] = [];
    // Someone new, or an animal just hurt, goes over whole, with where they are.
    this.whole(ops, ['agents'], next.agents as Tree, state.agents);
    this.whole(ops, ['combat', 'animals'], (next.combat as { animals: Tree }).animals, state.combat.animals);
    this.shots(ops, next.combat as Tree);
    return changes(this.last, next, [], ops);
  }

  private at(path: string[]): Tree {
    return path.reduce<Tree>((tree, key) => tree[key] as Tree, this.last);
  }

  private whole(ops: Op[], path: string[], next: Tree, real: object): void {
    const known = this.at(path);
    for (const [id, share] of Object.entries(next)) {
      if (known[id] !== undefined) continue;
      known[id] = copy(share);
      ops.push([[...path, id], copy((real as Tree)[id])]);
    }
  }

  /** An arrow flies by itself on both sides. It is sent when it is loosed, and when it has struck. */
  private shots(ops: Op[], combat: Tree): void {
    const last = this.last.combat as Tree;
    const key = (shots: unknown): string => (shots as Array<{ id: number; stuck: boolean }>).map(({ id, stuck }) => `${id}${stuck ? 's' : ''}`).join();
    if (key(last.shots) !== key(combat.shots)) {
      last.shots = copy(combat.shots);
      ops.push([['combat', 'shots'], copy(combat.shots)]);
    }
    combat.shots = last.shots;
  }
}
