/* ================================================================== */
/*  Picking. A ray from the camera through a screen point is tested    */
/*  against every targetable thing and against the ground. Also        */
/*  chooses the "focus": the thing the Act key would use.              */
/* ================================================================== */

import * as THREE from 'three';
import { affordancesFor, describeTarget, type Target } from '../sim/affordances';
import { gapTo, ON_ROCK, targetIdOf, trunkOf, trunksNear } from '../sim/climb';
import { isUnder } from '../sim/floors';
import { buildingAt, getLayout, type BuildingDef } from '../sim/layout';
import { angleDelta, distance } from '../sim/math';
import { padIndex, padNear, padsNear, padUnder } from '../sim/pads';
import { rockAtPoint, rockId, rockInReach } from '../sim/rockClimb';
import { standingHeight } from '../sim/state';
import { deckAt, groundHeight } from '../sim/terrain';
import { hunterOf } from '../sim/wildlife';
import { vineId, vinesNear } from '../sim/vines';
import { treesNear } from '../sim/woods';
import { curveDrop, gap, nearTo, wrap } from '../data/planet';
import { CLIMB } from '../data/trunks';
import { SWING } from '../data/vines';
import type { AgentState, GameState, ObjectType } from '../sim/types';
import { inDoorway, underRoof } from '../view/roofShape';

const PICK_RADIUS: Partial<Record<ObjectType, number>> = { npc: 0.6, animal: 0.8, canoe: 1.7, lily_pad: 0.9, dropped: 0.35, hearth: 1.0, blaze: 0.9, hammock: 1.0, acai: 1.3, cacao: 1.2, peach_palm: 1.3, manioc: 0.9, doorframe: 0.9, post: 0.5, flood_marker: 0.5 };
const MAX_RANGE = 60;
/** How far off a place to walk to can be, and how far a click on the sky sends the player. */
const PLACE_RANGE = 160;
const SKY_STRIDE = 40;
/** Height of trunk that stands in the way of a click, and how near its middle the click must be. */
const TRUNK = { height: 4, reach: 1.6 };
const raycaster = new THREE.Raycaster();
const ndc = new THREE.Vector2();
const point = new THREE.Vector3();

/** Everything the player could act on right now, or only what is less than `within` metres off. Work spots are scenery, not targets. */
function candidates(state: GameState, player: AgentState, within = Infinity): Target[] {
  // Told apart by plain distance first: working out a target takes the height of the ground under it.
  const near = (x: number, z: number) => distance(x, z, player.body.x, player.body.z) < within;
  const targets: Target[] = [];
  for (const agent of Object.values(state.agents)) {
    if (agent.id === player.id || !near(agent.body.x, agent.body.z)) continue;
    const target = describeTarget(state, agent.id, standingHeight);
    if (target) targets.push({ ...target, y: agent.body.y + 1.0 });
  }
  for (const id of Object.keys(state.combat.animals)) {
    const target = describeTarget(state, id, standingHeight);
    if (target) targets.push(target);
  }
  for (const [id, { x, z }] of Object.entries(state.dropped)) {
    const target = distance(x, z, player.body.x, player.body.z) < PILE_RANGE ? describeTarget(state, id, standingHeight) : null;
    if (target) targets.push(target);
  }
  for (const [id, { x, z }] of Object.entries(state.blazes)) {
    const target = near(x, z) ? describeTarget(state, id, standingHeight) : null;
    if (target) targets.push(target);
  }
  for (const object of getLayout().objects) {
    if (object.type === 'workspot') continue;
    // A canoe is not where it was built, and the flood carries small things off a little way.
    if (!state.canoes[object.id] && !near(object.x, object.z) && !near(object.standX, object.standZ)) continue;
    const target = describeTarget(state, object.id, standingHeight);
    if (target) targets.push(target);
  }
  for (const pad of padsNear(player.body.x, player.body.z, state.world.waterLevel, PAD_RANGE)) {
    const target = describeTarget(state, `pad_${pad.index}`, standingHeight);
    if (target) targets.push(target);
  }
  return targets;
}

/** The tree or the rock the player is up. Nothing else can be used from there. */
function treeHeld(state: GameState, player: AgentState): Target | null {
  const { climb } = player.body;
  if (climb?.tree === ON_ROCK) {
    const target = describeTarget(state, rockId(player.body, Math.cos(climb.angle), Math.sin(climb.angle)), standingHeight);
    return target && { ...target, y: player.body.y + 2.1 };
  }
  const trunk = player.body.mode === 'climb' && climb ? trunkOf(climb.tree) : null;
  const target = trunk && describeTarget(state, targetIdOf(trunk), standingHeight);
  return target && { ...target, y: player.body.y + 2.1 };
}

/** Well past the reach of the Act key, which is 3.4 metres, with room for what drifts. */
const FOCUS_RANGE = 12;
/** An animal out of reach is offered only when they look at it, from this near, and after all that is at hand. */
const IN_VIEW = 0.55;
const IN_EARSHOT = 26;
const FAR_OFF = 20;
/** Things on the ground this near can be picked. */
const PILE_RANGE = 20;
/** Lily pads this near can be picked. For the Act key they have to be right there. */
const PAD_RANGE = 20;
const PAD_AT_HAND = 1.6;

/** Trees near enough to walk up to are picked by their trunks, all the way up. */
const TREE_RANGE = 12;
const TREE_RADIUS = 0.55;
const VINE_RADIUS = 0.35;

function treeUnder(state: GameState, player: AgentState, ray: THREE.Ray, limit: number): Target | null {
  let best: Target | null = null;
  let bestT = limit;
  for (const trunk of trunksNear(player.body.x, player.body.z, TREE_RANGE)) {
    const [x, z] = [nearTo(trunk.x, ray.origin.x), nearTo(trunk.z, ray.origin.z)];
    const [low, high] = [new THREE.Vector3(x, trunk.y, z), new THREE.Vector3(x, trunk.y + trunk.top, z)];
    if (ray.distanceSqToSegment(low, high, point) > TREE_RADIUS * TREE_RADIUS) continue;
    const along = point.sub(ray.origin).dot(ray.direction);
    if (along < 0.5 || along > bestT) continue;
    best = describeTarget(state, targetIdOf(trunk), standingHeight);
    bestT = along;
  }
  return best;
}

/** The vine the player hangs on. Nothing else can be used from there. */
function vineHeld(state: GameState, player: AgentState): Target | null {
  const target = player.body.swing?.stage === 'hold' ? describeTarget(state, `vine_${player.body.swing.vine}`, standingHeight) : null;
  return target && { ...target, x: player.body.x, y: player.body.y + 1.6, z: player.body.z };
}

/** The vine a ray goes past, near enough to walk up to. */
function vineUnder(state: GameState, player: AgentState, ray: THREE.Ray, limit: number): Target | null {
  let best: Target | null = null;
  let bestT = limit;
  for (const vine of vinesNear(player.body.x, player.body.z, TREE_RANGE)) {
    const [x, z] = [nearTo(vine.x, ray.origin.x), nearTo(vine.z, ray.origin.z)];
    const [low, high] = [new THREE.Vector3(x, vine.y - vine.length, z), new THREE.Vector3(x, vine.y, z)];
    if (ray.distanceSqToSegment(low, high, point) > VINE_RADIUS * VINE_RADIUS) continue;
    const along = point.sub(ray.origin).dot(ray.direction);
    if (along < 0.5 || along > bestT) continue;
    const target = describeTarget(state, vineId(vine), standingHeight);
    if (!target || affordancesFor(state, player, target).length === 0) continue;
    best = target;
    bestT = along;
  }
  return best;
}

/** The vine right in front of the player, for the Act key. */
function vineAtHand(state: GameState, player: AgentState, cameraYaw: number): Target | null {
  if (player.body.mode === 'canoe') return null;
  const { x, z } = player.body;
  const near = vinesNear(x, z, SWING.offer)
    .filter((vine) => distance(vine.x, vine.z, x, z) < 0.6 || Math.abs(angleDelta(cameraYaw, Math.atan2(gap(vine.x - x), gap(vine.z - z)))) < 1.1)
    .sort((a, b) => distance(a.x, a.z, x, z) - distance(b.x, b.z, x, z))[0];
  const target = near ? describeTarget(state, vineId(near), standingHeight) : null;
  return target && affordancesFor(state, player, target).length > 0 ? target : null;
}

/** The tree or the rock right in front of the player, for the Act key. */
function treeAtHand(state: GameState, player: AgentState, cameraYaw: number): Target | null {
  if (player.body.mode === 'canoe') return null;
  const near = trunksNear(player.body.x, player.body.z, 3)
    .filter((trunk) => gapTo(trunk, player.body.x, player.body.z) < CLIMB.offer && Math.abs(angleDelta(cameraYaw, Math.atan2(gap(trunk.x - player.body.x), gap(trunk.z - player.body.z)))) < 1.1)
    .sort((a, b) => gapTo(a, player.body.x, player.body.z) - gapTo(b, player.body.x, player.body.z));
  const id = near.length > 0 ? targetIdOf(near[0]) : rockInReach(player.body, cameraYaw);
  return id === null ? null : describeTarget(state, id, standingHeight);
}

/** The face of a rock near enough to walk up to, if that is what the ray comes to first. */
function rockUnder(state: GameState, player: AgentState, ray: THREE.Ray, limit: number): Target | null {
  for (let t = 1; t < limit; t += 0.2) {
    const { x, y, z } = along(ray, t);
    if (y > standingHeight(x, z)) continue;
    if (distance(x, z, player.body.x, player.body.z) > TREE_RANGE) return null;
    const id = rockAtPoint(wrap(x), y, wrap(z), player.body);
    return id === null ? null : describeTarget(state, id, standingHeight);
  }
  return null;
}

/** A point along the ray, in the flat world of the simulation. What is drawn has sunk with the curve of the world (view/curve.ts). */
function along(ray: THREE.Ray, t: number): THREE.Vector3 {
  ray.at(t, point);
  point.y += curveDrop(Math.hypot(point.x - ray.origin.x, point.z - ray.origin.z));
  return point;
}

/** What a ray from someone's view comes down on. From under a deck that is the water or the mud there, not the boards overhead. */
function footingFor(player: { x: number; y?: number; z: number }): (x: number, z: number) => number {
  const under = player.y !== undefined && isUnder({ x: player.x, y: player.y, z: player.z });
  return (x, z) => (under && deckAt(x, z) !== null ? groundHeight(x, z) : standingHeight(x, z));
}

/** How far along the ray the ground or water is. */
function groundDistance(ray: THREE.Ray, waterLevel: number, footing: (x: number, z: number) => number): number {
  for (let t = 1; t < MAX_RANGE; t += 0.75) {
    along(ray, t);
    if (point.y < Math.max(footing(point.x, point.z), waterLevel - 0.4)) return t;
  }
  return MAX_RANGE;
}

function aim(camera: THREE.Camera, clientX: number, clientY: number): THREE.Ray {
  ndc.set((clientX / window.innerWidth) * 2 - 1, -(clientY / window.innerHeight) * 2 + 1);
  raycaster.setFromCamera(ndc, camera);
  return raycaster.ray;
}

/** Where to stand to be at a house: just outside its door. */
function doorstep(house: BuildingDef): { x: number; z: number } {
  const door = getLayout().objects.find((object) => object.type === 'doorframe' && object.tag === house.id);
  return door ? { x: door.standX, z: door.standZ } : { x: house.x, z: house.z };
}

function atTrunk(x: number, y: number, z: number): boolean {
  if (getLayout().colliders.clearance(x, z, false) > 0 || y > standingHeight(x, z) + TRUNK.height) return false;
  const { trees } = getLayout();
  return treesNear(x, z, TRUNK.reach).some((index) => distance(trees[index].x, trees[index].z, x, z) < TRUNK.reach);
}

/**
 * The place a ray points at, for walking there: ground, deck or water, the foot of a tree, or the door of a house.
 * The sky counts as "that way", so every point on the screen leads somewhere.
 */
export function placeAlong(ray: THREE.Ray, player: { x: number; y?: number; z: number }, waterLevel: number): { x: number; z: number } {
  const footing = footingFor(player);
  // The roof over the player's own head is seen through, so it does not stop the ray.
  const open = new Set<BuildingDef | null>([buildingAt(player.x, player.z, player.y), buildingAt(ray.origin.x, ray.origin.z, ray.origin.y)]);
  for (let t = 0.5; t < PLACE_RANGE; t += 0.25) {
    const { x, y, z } = along(ray, t);
    const here = { x: wrap(x), z: wrap(z) };
    if (y < Math.max(footing(x, z), waterLevel)) return here;
    const house = buildingAt(x, z, y);
    if (house && !open.has(house) && underRoof(house, x, y, z)) {
      if (!inDoorway(house, x, y, z)) return doorstep(house);
      open.add(house);
    }
    if (t > 1.5 && atTrunk(x, y, z)) return here;
  }
  const flat = Math.hypot(ray.direction.x, ray.direction.z) || 1;
  return { x: wrap(player.x + (ray.direction.x / flat) * SKY_STRIDE), z: wrap(player.z + (ray.direction.z / flat) * SKY_STRIDE) };
}

/** The place under a screen point. See `placeAlong`. */
export function placeAt(state: GameState, player: AgentState, camera: THREE.Camera, clientX: number, clientY: number): { x: number; z: number } {
  return placeAlong(aim(camera, clientX, clientY), player.body, state.world.waterLevel);
}

/** The nearest usable target under a screen point, or null. */
export function pickAt(state: GameState, player: AgentState, camera: THREE.Camera, clientX: number, clientY: number): Target | null {
  const ray = aim(camera, clientX, clientY);
  if (player.body.mode === 'climb') return (player.body.climb?.tree === ON_ROCK ? rockUnder(state, player, ray, MAX_RANGE) : treeUnder(state, player, ray, MAX_RANGE)) && treeHeld(state, player);
  if (player.body.mode === 'ride') return null;
  if (player.body.mode === 'swing') return vineUnder(state, player, ray, MAX_RANGE) && vineHeld(state, player);
  const limit = groundDistance(ray, state.world.waterLevel, footingFor(player.body)) + 1.5;
  let best: Target | null = null;
  let bestT = Infinity;
  // Piles lie close together, and beside bigger things like fires. The one nearest the tap itself is meant.
  let pile: { target: Target; off: number } | null = null;
  let bestOff = Infinity;
  for (const target of candidates(state, player)) {
    point.set(nearTo(target.x, ray.origin.x), target.y, nearTo(target.z, ray.origin.z));
    point.y -= curveDrop(Math.hypot(point.x - ray.origin.x, point.z - ray.origin.z));
    const along = point.clone().sub(ray.origin).dot(ray.direction);
    // Things within arm's reach are never hidden by the ground, even at a deck edge.
    const atHand = distance(target.x, target.z, player.body.x, player.body.z) < 4;
    const dropped = target.type === 'dropped';
    if (along < 0.5 || (along > limit && !atHand) || (along > bestT && !dropped)) continue;
    // Touch targets get a little more room the farther away they are.
    const radius = (PICK_RADIUS[target.type] ?? 0.6) + along * 0.012;
    // How far from its middle the tap is: 0 on it, 1 at the edge of what counts.
    const off = Math.sqrt(ray.distanceSqToPoint(point)) / radius;
    if (off > 1) continue;
    if (affordancesFor(state, player, target).length === 0) continue;
    if (dropped) {
      if (!pile || off < pile.off) pile = { target, off };
      continue;
    }
    best = target;
    bestT = along;
    bestOff = off;
  }
  // Someone standing in front of a pile is who was meant.
  if (pile && !best?.agent && pile.off < bestOff) return pile.target;
  return best ?? vineUnder(state, player, ray, limit) ?? treeUnder(state, player, ray, limit) ?? rockUnder(state, player, ray, limit);
}

/** The animal the player is on. Both hands are holding on to it. */
const mountHeld = (state: GameState, player: AgentState): Target | null => describeTarget(state, player.body.ride?.mount ?? '', standingHeight);

/** The usable target closest to hand, favouring what the camera faces. */
export function nearestFocus(state: GameState, player: AgentState, cameraYaw: number): Target | null {
  if (player.body.mode === 'climb') return treeHeld(state, player);
  if (player.body.mode === 'ride') return mountHeld(state, player);
  if (player.body.mode === 'swing') return vineHeld(state, player);
  // Nothing else matters while something hunts them, if there is anything they can do about it.
  const hunter = hunterOf(state, player.charId);
  const danger = hunter && describeTarget(state, hunter.id, standingHeight);
  if (danger && affordancesFor(state, player, danger).some(({ urgent }) => urgent)) return danger;
  // Nor does what is far off, while one of them leads the way.
  const led = Object.values(state.combat.animals).some((animal) => animal.mode === 'lead' && animal.with === player.charId);
  let best: Target | null = null;
  let bestScore = Infinity;
  for (const target of candidates(state, player, FOCUS_RANGE)) {
    const dx = gap(target.x - player.body.x);
    const dz = gap(target.z - player.body.z);
    // Near the thing, or near where you stand to use it.
    const away = Math.min(Math.hypot(dx, dz), distance(target.standX, target.standZ, player.body.x, player.body.z));
    const onPad = target.type === 'lily_pad' && padUnder(player.body, state.world.waterLevel)?.index === padIndex(target.id);
    if (target.type === 'lily_pad' && !onPad && padNear(player.body.x, player.body.z, state.world.waterLevel, PAD_AT_HAND)?.index !== padIndex(target.id)) continue;
    const aboard = player.body.canoeId === target.id || onPad;
    const reach = target.type === 'canoe' ? 6 : 3.4;
    const facing = Math.abs(angleDelta(cameraYaw, Math.atan2(dx, dz)));
    const species = target.type === 'animal' ? state.combat.animals[target.id]?.species : undefined;
    // What flies by is never at hand, however near it passes.
    const wild = species !== undefined && (away > reach || species === 'morpho' || species === 'macaw');
    if (wild && (led || facing > IN_VIEW || away > IN_EARSHOT || !affordancesFor(state, player, target).some(({ afar, range = 0 }) => afar && away <= range))) continue;
    if (away > reach && !aboard && !wild) continue;
    const score = aboard ? 50 : wild ? FAR_OFF + away * 0.1 + facing * 4 : away + facing * 0.9;
    if (score >= bestScore || affordancesFor(state, player, target).length === 0) continue;
    best = target;
    bestScore = score;
  }
  const growing = (): Target | null => vineAtHand(state, player, cameraYaw) ?? treeAtHand(state, player, cameraYaw);
  return (bestScore >= FAR_OFF && bestScore < 50 ? growing() : null) ?? best ?? growing();
}
