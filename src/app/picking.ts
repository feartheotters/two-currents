/* ================================================================== */
/*  Picking. A ray from the camera through a screen point is tested    */
/*  against every targetable thing and against the ground. Also        */
/*  chooses the "focus": the thing the Act key would use.              */
/* ================================================================== */

import * as THREE from 'three';
import { affordancesFor, describeTarget, type Target } from '../sim/affordances';
import { gapTo, targetIdOf, trunkOf, trunksNear } from '../sim/climb';
import { getLayout } from '../sim/layout';
import { angleDelta } from '../sim/math';
import { standingHeight } from '../sim/state';
import { CLIMB } from '../data/trunks';
import type { AgentState, GameState, ObjectType } from '../sim/types';

const PICK_RADIUS: Partial<Record<ObjectType, number>> = { npc: 0.6, animal: 0.8, canoe: 1.7, hearth: 1.0, hammock: 1.0, acai: 1.3, cacao: 1.2, peach_palm: 1.3, manioc: 0.9, doorframe: 0.9, post: 0.5, flood_marker: 0.5 };
const MAX_RANGE = 60;
const raycaster = new THREE.Raycaster();
const ndc = new THREE.Vector2();
const point = new THREE.Vector3();

/** Everything the player could act on right now. Work spots are scenery, not targets. */
function candidates(state: GameState, player: AgentState): Target[] {
  const targets: Target[] = [];
  for (const agent of Object.values(state.agents)) {
    if (agent.id === player.id) continue;
    const target = describeTarget(state, agent.id, standingHeight);
    if (target) targets.push({ ...target, y: agent.body.y + 1.0 });
  }
  for (const id of Object.keys(state.combat.animals)) {
    const target = describeTarget(state, id, standingHeight);
    if (target) targets.push(target);
  }
  for (const object of getLayout().objects) {
    if (object.type === 'workspot') continue;
    const target = describeTarget(state, object.id, standingHeight);
    if (target) targets.push(target);
  }
  return targets;
}

/** The tree the player is up. Nothing else can be used from there. */
function treeHeld(state: GameState, player: AgentState): Target | null {
  const trunk = player.body.mode === 'climb' && player.body.climb ? trunkOf(player.body.climb.tree) : null;
  const target = trunk && describeTarget(state, targetIdOf(trunk), standingHeight);
  return target && { ...target, y: player.body.y + 2.1 };
}

/** Trees near enough to walk up to are picked by their trunks, all the way up. */
const TREE_RANGE = 12;
const TREE_RADIUS = 0.55;

function treeUnder(state: GameState, player: AgentState, ray: THREE.Ray, limit: number): Target | null {
  let best: Target | null = null;
  let bestT = limit;
  for (const trunk of trunksNear(player.body.x, player.body.z, TREE_RANGE)) {
    const [low, high] = [new THREE.Vector3(trunk.x, trunk.y, trunk.z), new THREE.Vector3(trunk.x, trunk.y + trunk.top, trunk.z)];
    if (ray.distanceSqToSegment(low, high, point) > TREE_RADIUS * TREE_RADIUS) continue;
    const along = point.sub(ray.origin).dot(ray.direction);
    if (along < 0.5 || along > bestT) continue;
    best = describeTarget(state, targetIdOf(trunk), standingHeight);
    bestT = along;
  }
  return best;
}

/** The tree right in front of the player, for the Act key. */
function treeAtHand(state: GameState, player: AgentState, cameraYaw: number): Target | null {
  if (player.body.mode === 'canoe') return null;
  const near = trunksNear(player.body.x, player.body.z, 3)
    .filter((trunk) => gapTo(trunk, player.body.x, player.body.z) < CLIMB.offer && Math.abs(angleDelta(cameraYaw, Math.atan2(trunk.x - player.body.x, trunk.z - player.body.z))) < 1.1)
    .sort((a, b) => gapTo(a, player.body.x, player.body.z) - gapTo(b, player.body.x, player.body.z));
  return near.length > 0 ? describeTarget(state, targetIdOf(near[0]), standingHeight) : null;
}

/** How far along the ray the ground or water is. */
function groundDistance(ray: THREE.Ray, waterLevel: number): number {
  for (let t = 1; t < MAX_RANGE; t += 0.75) {
    ray.at(t, point);
    if (point.y < Math.max(standingHeight(point.x, point.z), waterLevel - 0.4)) return t;
  }
  return MAX_RANGE;
}

/** The nearest usable target under a screen point, or null. */
export function pickAt(state: GameState, player: AgentState, camera: THREE.Camera, clientX: number, clientY: number): Target | null {
  ndc.set((clientX / window.innerWidth) * 2 - 1, -(clientY / window.innerHeight) * 2 + 1);
  raycaster.setFromCamera(ndc, camera);
  const ray = raycaster.ray;
  if (player.body.mode === 'climb') return treeUnder(state, player, ray, MAX_RANGE) && treeHeld(state, player);
  const limit = groundDistance(ray, state.world.waterLevel) + 1.5;
  let best: Target | null = null;
  let bestT = Infinity;
  for (const target of candidates(state, player)) {
    point.set(target.x, target.y, target.z);
    const along = point.clone().sub(ray.origin).dot(ray.direction);
    // Things within arm's reach are never hidden by the ground, even at a deck edge.
    const atHand = Math.hypot(target.x - player.body.x, target.z - player.body.z) < 4;
    if (along < 0.5 || (along > limit && !atHand) || along > bestT) continue;
    // Touch targets get a little more room the farther away they are.
    const radius = (PICK_RADIUS[target.type] ?? 0.6) + along * 0.012;
    if (ray.distanceSqToPoint(point) > radius * radius) continue;
    if (affordancesFor(state, player, target).length === 0) continue;
    best = target;
    bestT = along;
  }
  return best ?? treeUnder(state, player, ray, limit);
}

/** The usable target closest to hand, favouring what the camera faces. */
export function nearestFocus(state: GameState, player: AgentState, cameraYaw: number): Target | null {
  if (player.body.mode === 'climb') return treeHeld(state, player);
  let best: Target | null = null;
  let bestScore = Infinity;
  for (const target of candidates(state, player)) {
    const dx = target.x - player.body.x;
    const dz = target.z - player.body.z;
    // Near the thing, or near where you stand to use it.
    const distance = Math.min(Math.hypot(dx, dz), Math.hypot(target.standX - player.body.x, target.standZ - player.body.z));
    const aboard = player.body.canoeId === target.id;
    const reach = target.type === 'canoe' ? 6 : 3.4;
    if (distance > reach && !aboard) continue;
    const facing = Math.abs(angleDelta(cameraYaw, Math.atan2(dx, dz)));
    const score = aboard ? 50 : distance + facing * 0.9;
    if (score >= bestScore || affordancesFor(state, player, target).length === 0) continue;
    best = target;
    bestScore = score;
  }
  return best ?? treeAtHand(state, player, cameraYaw);
}
