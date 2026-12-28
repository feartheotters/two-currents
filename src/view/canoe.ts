/* ================================================================== */
/*  Dugout canoes: a thick hull cut from one trunk, two seats and a    */
/*  paddle, and a lid that keeps the river's surface out of the hold.  */
/* ================================================================== */

import * as THREE from 'three';
import { beamAt, HULL, progress } from '../sim/boating';
import { getLayout } from '../sim/layout';
import { smoothstep } from '../sim/math';
import { groundHeight } from '../sim/terrain';
import type { BoatStep, GameState } from '../sim/types';
import { Batch, Surface3, chance, log, rgb, tint, v3 } from './geo';
import type { Materials, Stuff } from './materials';

const HALF = HULL.half;
const STATIONS = 22;
const RIBS = 10;
const WALL = 0.045;

/** Half the width, the height of the side, and the height of the keel at `u`, -1 (stern) to 1 (bow). */
function lines(u: number): { beam: number; sheer: number; keel: number } {
  const a = Math.abs(u);
  return { beam: beamAt(u), sheer: 0.42 + Math.pow(a, 3.2) * 0.24, keel: Math.pow(a, 5) * 0.3 };
}

/** The hull alone, bow along +z, keel at y = 0. */
export function hullGeometry(color: string): THREE.BufferGeometry {
  const surface = new Surface3();
  const tone = rgb(color);
  const rim: [number[], number[]] = [[], []];
  for (const [layer, shrink] of [[0, 0], [1, WALL]] as const) {
    const base = surface.positions.length / 3;
    for (let i = 0; i <= STATIONS; i += 1) {
      const u = (i / STATIONS) * 2 - 1;
      const { beam, sheer, keel } = lines(u);
      const b = Math.max(0.008, beam - shrink);
      const low = keel + shrink * 1.8;
      for (let j = 0; j <= RIBS; j += 1) {
        const a = (j / RIBS) * Math.PI;
        // Rounder than a V, flatter than a barrel.
        const x = -Math.sign(Math.cos(a)) * Math.pow(Math.abs(Math.cos(a)), 0.8) * b;
        const y = sheer - Math.pow(Math.sin(a), 0.85) * (sheer - low);
        const adze = 0.9 + 0.16 * chance(i * 3.1 + j * 7.7 + layer);
        const shade = (layer ? 0.5 + 0.4 * Math.abs(Math.cos(a)) : 0.55 + 0.45 * Math.min(1, y * 3)) * adze;
        const index = surface.vertex(x, y, u * (HALF - shrink * 1.5), (j / RIBS) * 0.9 + layer * 0.4, u * 2.2, [tone[0] * shade, tone[1] * shade, tone[2] * shade]);
        if (j === 0) rim[0].push(index);
        if (j === RIBS) rim[1].push(index);
      }
    }
    for (let i = 0; i < STATIONS; i += 1) {
      for (let j = 0; j < RIBS; j += 1) {
        const k = base + i * (RIBS + 1) + j;
        if (layer) surface.quad(k, k + RIBS + 1, k + RIBS + 2, k + 1);
        else surface.quad(k, k + 1, k + RIBS + 2, k + RIBS + 1);
      }
    }
  }
  // The cut edge between the outside and the hold.
  const count = STATIONS + 1;
  rim.forEach((edge, side) => {
    const copy = edge.map((index) => surface.vertex(surface.positions[index * 3], surface.positions[index * 3 + 1] + 0.004, surface.positions[index * 3 + 2], chance(index), surface.positions[index * 3 + 2] * 0.8, [tone[0] * 1.12, tone[1] * 1.1, tone[2] * 1.08], v3(0, 1, 0)));
    for (let i = 0; i < STATIONS; i += 1) {
      const [a, b, c, d] = [copy[i], copy[i + 1], copy[count + i + 1], copy[count + i]];
      if (side === 0) surface.quad(a, b, c, d);
      else surface.quad(a, d, c, b);
    }
  });
  return surface.build();
}

/** Fills the mouth of the hold in the depth buffer only, so the river is not drawn inside the boat. */
export function lidGeometry(): THREE.BufferGeometry {
  const surface = new Surface3();
  for (let i = 0; i <= STATIONS; i += 1) {
    const u = (i / STATIONS) * 2 - 1;
    const { beam, sheer } = lines(u);
    for (const side of [-1, 1]) surface.vertex(side * Math.max(0.005, beam - WALL * 0.6), sheer - 0.03, u * (HALF - 0.05), 0, 0);
  }
  for (let i = 0; i < STATIONS; i += 1) surface.quad(i * 2, i * 2 + 2, i * 2 + 3, i * 2 + 1);
  return surface.build();
}

/** A paddle with the round blade of the big rivers. Stands on its handle, blade up. */
export function paddle(seed: number): THREE.BufferGeometry[] {
  const blade = new THREE.SphereGeometry(1, 12, 8).scale(0.13, 0.27, 0.014).translate(0, 1.32, 0);
  const uv = blade.attributes.uv as THREE.BufferAttribute;
  for (let i = 0; i < uv.count; i += 1) uv.setXY(i, uv.getX(i) * 0.6 + chance(seed), uv.getY(i) * 0.5);
  const colors = tint(blade, '#a8784c');
  const paint = rgb(chance(seed) > 0.5 ? '#8a2f1c' : '#2c211a');
  const position = blade.attributes.position as THREE.BufferAttribute;
  const color = colors.attributes.color as THREE.BufferAttribute;
  for (let i = 0; i < position.count; i += 1) {
    const y = position.getY(i);
    if ((y > 1.2 && y < 1.3) || y > 1.5) color.setXYZ(i, ...paint);
  }
  return [blade, log(v3(0, 0.02, 0), v3(0, 1.16, 0), 0.017, { sides: 6, color: '#b08a5c', seed }), log(v3(-0.06, 0.03, 0), v3(0.06, 0.03, 0), 0.015, { sides: 5, color: '#b08a5c', seed: seed + 1 })];
}

/** A canoe as it is drawn: the hull, which rocks, and the paddle, which is in the bottom of it or in someone's hands. */
export interface Boat {
  hull: THREE.Group;
  /** Its own +y runs from the grip to the blade. Placed in the world. */
  paddle: THREE.Group;
  /** Someone has put the paddle where it is this frame. */
  held: boolean;
  /** Weight to one side or one end, eased: roll to the left and pitch of the bow, in radians. */
  roll: number;
  pitch: number;
}

export interface Canoes {
  update(state: GameState, time: number): void;
  get(id: string): Boat | undefined;
}

/** Where the paddle lies while nobody uses it: its grip and the way it runs, in the hull's own space. */
export const STOWED = { at: new THREE.Vector3(0.2, 0.2, -0.98), along: new THREE.Vector3(-0.07, -0.03, 1).normalize() } as const;

/** Someone in the boat leans her over with each stroke, and more as they step in or out. */
function weigh(boat: Boat, state: GameState, id: string, dt: number): void {
  let [roll, pitch] = [0, 0];
  for (const { body } of Object.values(state.agents)) {
    if (body.mode !== 'canoe' || body.canoeId !== id || !body.boat) continue;
    const { step, stroke, phase, side, seat } = body.boat;
    if (step) {
      const { over, sit } = progress(step, HULL[seat], state.world.waterLevel);
      const aboard = smoothstep(0.15, 0.6, over);
      roll += step.side * 0.13 * Math.sin(Math.min(1, over) * Math.PI) - step.side * 0.03 * Math.sin(over * Math.PI * 3);
      pitch += (step.side === 0 ? 0.03 : 0) * aboard * (1 - sit);
    } else if (stroke !== 'rest') roll += side * 0.03 * Math.max(0, Math.sin(phase * 2 * Math.PI));
    if (!step || sat(step, state)) pitch += seat === 'stern' ? 0.012 : -0.01;
  }
  const share = 1 - Math.exp(-5 * dt);
  boat.roll += (roll - boat.roll) * share;
  boat.pitch += (pitch - boat.pitch) * share;
}

const sat = (step: BoatStep, state: GameState): boolean => progress(step, HULL.stern, state.world.waterLevel).sit > 0.5;

export function buildCanoes(scene: THREE.Scene, materials: Materials): Canoes {
  const kit = new Batch<Stuff>().add('timber', hullGeometry('#8f6a49'));
  for (const z of [HULL.stern, HULL.bow]) {
    const { beam } = lines(z / HALF);
    kit.add('timber', tint(new THREE.BoxGeometry(beam * 2 - 0.03, 0.035, 0.24), '#a57f58').translate(0, HULL.seat + HULL.sunk - 0.0175, z));
  }
  kit.add('rope', log(v3(0, 0.6, 2.45), v3(0.05, 0.12, 1.9), 0.012, { sides: 5, bend: 0.05, seed: 2, tile: 0.25 }));
  const blade = new Batch<Stuff>().add('timber', ...paddle(5));
  const lid = lidGeometry();
  // Drawn after everything solid and before the water, whose renderOrder is 2.
  const hidden = new THREE.MeshBasicMaterial({ colorWrite: false, side: THREE.DoubleSide });
  const canoes = new Map<string, Boat>();
  for (const def of getLayout().canoes) {
    const hull = kit.build(materials);
    const cover = new THREE.Mesh(lid, hidden);
    cover.renderOrder = 1;
    hull.add(cover);
    hull.rotation.order = 'YXZ';
    const held = blade.build(materials);
    scene.add(hull, held);
    canoes.set(def.id, { hull, paddle: held, held: false, roll: 0, pitch: 0 });
  }
  let last = 0;
  return {
    get: (id) => canoes.get(id),
    update(state, time) {
      const dt = Math.min(0.1, Math.max(0, time - last));
      last = time;
      for (const [id, boat] of canoes) {
        const canoe = state.canoes[id];
        if (!canoe) continue;
        const { hull } = boat;
        weigh(boat, state, id, dt);
        const ground = groundHeight(canoe.x, canoe.z);
        const afloat = state.world.waterLevel - ground > 0.3;
        hull.position.set(canoe.x, afloat ? state.world.waterLevel - HULL.sunk + Math.sin(time * 1.3 + canoe.x * 0.1) * 0.02 : ground - 0.02, canoe.z);
        hull.rotation.set(-boat.pitch, canoe.yaw, afloat ? Math.sin(time * 0.9 + canoe.z * 0.1) * 0.02 - boat.roll : 0.22);
        hull.children[hull.children.length - 1].visible = afloat;
        hull.updateMatrixWorld(true);
        boat.held = false;
        boat.paddle.position.copy(hull.localToWorld(STOWED.at.clone()));
        boat.paddle.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), STOWED.along).premultiply(hull.quaternion);
      }
    },
  };
}
