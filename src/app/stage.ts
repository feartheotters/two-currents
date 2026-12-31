/* ================================================================== */
/*  The stage. A staged scene borrows the live world: it moves both    */
/*  lovers to their marks, sets the hour and the water, and gives      */
/*  everything back exactly as it was. A save made while a scene is on */
/*  is a save of the world as it was before.                           */
/* ================================================================== */

import type { SetPoint, StageSet } from '../sim/scenes';
import { idleTask, standingHeight } from '../sim/state';
import { CHAR_IDS, type AgentState, type CharId, type GameState } from '../sim/types';

interface Before {
  hours: number;
  waterLevel: number;
  agents: Record<CharId, AgentState>;
  canoes: GameState['canoes'];
}

/** A point on a set, in the world. */
export function onSet(set: Pick<StageSet, 'x' | 'z' | 'facing'>, { right, out }: SetPoint): { x: number; z: number } {
  const [sin, cos] = [Math.sin(set.facing), Math.cos(set.facing)];
  return { x: set.x + sin * out - cos * right, z: set.z + cos * out + sin * right };
}

export class Stage {
  private before: Before | null = null;
  private current: StageSet | null = null;

  /** The set that is up now. */
  get set(): StageSet | null {
    return this.current;
  }

  /** Who the simulation must leave alone. */
  get cast(): ReadonlySet<string> | undefined {
    return this.current ? new Set<string>(CHAR_IDS) : undefined;
  }

  /** Puts up a set. The first one of a scene remembers the world as it is. */
  build(state: GameState, set: StageSet): void {
    this.before ??= structuredClone({ hours: state.clock.hours, waterLevel: state.world.waterLevel, agents: { yara: state.agents.yara, kaue: state.agents.kaue }, canoes: state.canoes });
    this.current = set;
    state.clock.hours = Math.floor(this.before.hours / 24) * 24 + set.hour;
    state.world.waterLevel = set.waterLevel;
    for (const canoe of Object.values(state.canoes)) canoe.riderId = null;
    for (const id of CHAR_IDS) {
      const { turn, anim, nudity, depth, ...spot } = set.cast[id];
      const agent = state.agents[id];
      const at = onSet(set, spot);
      const y = depth === undefined ? standingHeight(at.x, at.z) : set.waterLevel - depth;
      Object.assign(agent.body, { ...at, y, yaw: set.facing - turn, vx: 0, vy: 0, vz: 0, grounded: true, mode: 'foot', canoeId: null, ride: null, swing: null });
      Object.assign(agent, { anim, speech: null, task: { ...idleTask(at.x, at.z), anim } });
      agent.appearance.nudity = nudity;
    }
  }

  private giveBack(state: GameState, before: Before): void {
    state.clock.hours = before.hours;
    state.world.waterLevel = before.waterLevel;
    Object.assign(state.agents, before.agents);
    state.canoes = before.canoes;
  }

  /** Takes the set down and puts the world back. */
  strike(state: GameState): void {
    if (this.before) this.giveBack(state, this.before);
    this.drop();
  }

  /** Forgets the set without touching any world, for when the world itself is replaced. */
  drop(): void {
    this.before = null;
    this.current = null;
  }

  /** The world as it would be with the set down. This is what gets saved. */
  offstage(state: GameState): GameState {
    if (!this.before) return state;
    const kept: GameState = { ...state, clock: { ...state.clock }, world: { ...state.world }, agents: { ...state.agents } };
    this.giveBack(kept, structuredClone(this.before));
    return kept;
  }
}
