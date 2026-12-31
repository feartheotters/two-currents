/* ================================================================== */
/*  Debug handle. window.__GAME__ gives tools and the console the      */
/*  same levers the dev panel uses.                                    */
/* ================================================================== */

import * as THREE from 'three';
import { apart, curveDrop } from '../data/planet';
import { describeTarget } from '../sim/affordances';
import { resolveAppearance } from '../sim/appearance';
import { spawnNpc, teleport, type SpawnOptions } from '../sim/debug';
import { playerAgent, standingHeight } from '../sim/state';
import type { AgentState, GameState } from '../sim/types';
import { actions, playScene, type Game } from './game';
import { pickAt } from './picking';
import { bumpRevision } from './store';

type StateUpdate = Partial<GameState> | ((state: GameState) => void);

function mergeInto(target: Record<string, unknown>, patch: Record<string, unknown>): void {
  for (const [key, value] of Object.entries(patch)) {
    const existing = target[key];
    const bothObjects = typeof value === 'object' && value !== null && !Array.isArray(value) && typeof existing === 'object' && existing !== null && !Array.isArray(existing);
    if (bothObjects) mergeInto(existing as Record<string, unknown>, value as Record<string, unknown>);
    else target[key] = value;
  }
}

export interface DebugHandle {
  /** The live game state. Read it, or edit it in place. */
  readonly state: GameState;
  /** Merges a partial state, or runs a function that edits the state. */
  setState(update: StateUpdate): void;
  /** What the buttons do. */
  readonly actions: typeof actions;
  playScene(sceneId: string, options?: { replay?: boolean }): boolean;
  /** Moves the player (or `agentId`) to a landmark id, object id, agent id or {x, z}. */
  teleport(to: string | { x: number; z: number }, agentId?: string): boolean;
  /** Turns the player's view. In radians: which way round, and how far down. */
  look(yaw: number, pitch: number): void;
  spawnNpc(options?: Partial<SpawnOptions>): AgentState;
  resolveAppearance: typeof resolveAppearance;
  /** Sets the clock, in hours since midnight of day 1, and the water with it. */
  setHour(hours: number): void;
  /** Where a target is on screen, in CSS pixels, or null if it is unknown or out of view. */
  screenOf(targetId: string): { x: number; y: number } | null;
  /** The id of the target a click at this screen point would pick, or null. */
  pickAt(x: number, y: number): string | null;
  /** Frame figures: fps, draw calls, triangles, people in view, transport message counts. */
  stats(): Record<string, number>;
}

export function installDebug(game: Game): DebugHandle {
  const handle: DebugHandle = {
    get state() {
      return game.world.state;
    },
    setState(update) {
      if (typeof update === 'function') update(game.world.state);
      else mergeInto(game.world.state as unknown as Record<string, unknown>, update as Record<string, unknown>);
      bumpRevision();
    },
    actions,
    playScene,
    teleport(to, agentId) {
      const id = agentId ?? game.world.state.playerChar;
      return id ? teleport(game.world.state, id, to) : false;
    },
    look(yaw, pitch) {
      Object.assign(game.input, { yaw, pitch });
    },
    spawnNpc(options = {}) {
      const player = playerAgent(game.world.state);
      return spawnNpc(game.world.state, { x: (player?.body.x ?? 0) + 2, z: (player?.body.z ?? 0) + 2, ...options });
    },
    resolveAppearance,
    screenOf(targetId) {
      const target = describeTarget(game.world.state, targetId, standingHeight);
      if (!target) return null;
      const point = new THREE.Vector3(target.x, (target.agent ? target.agent.body.y + 1.0 : target.y) - curveDrop(apart(target, game.view.rig.camera.position)), target.z).project(game.view.rig.camera);
      return point.z > 1 || Math.abs(point.x) > 1 || Math.abs(point.y) > 1 ? null : { x: (point.x * 0.5 + 0.5) * window.innerWidth, y: (-point.y * 0.5 + 0.5) * window.innerHeight };
    },
    pickAt(x, y) {
      const player = playerAgent(game.world.state);
      return player ? pickAt(game.world.state, player, game.view.rig.camera, x, y)?.id ?? null : null;
    },
    setHour: actions.devSetHour,
    stats() {
      const info = game.view.renderer.info;
      const delivered = 'delivered' in game.world.transport ? (game.world.transport.delivered as Record<string, number>) : {};
      return { fps: Math.round(game.fps), drawCalls: info.render.calls, triangles: info.render.triangles, people: game.view.characters.visibleCount, agents: Object.keys(game.world.state.agents).length, intents: delivered.intent ?? 0, eventBatches: delivered.events ?? 0 };
    },
  };
  Object.assign(window, { __GAME__: handle });
  return handle;
}
