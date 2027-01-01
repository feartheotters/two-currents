/* ================================================================== */
/*  Fires: a ring of stones on ash, charred logs and coals that pulse  */
/*  as they breathe, with flames, sparks and smoke from flames.ts.     */
/*  Two warm lights go round all the fires and torches there are: they */
/*  are at the two that light most of what is in sight.                */
/* ================================================================== */

import * as THREE from 'three';
import { flameOf } from '../sim/fires';
import { deckAt } from '../sim/terrain';
import { peakWaterLevel } from '../sim/water';
import type { GameState } from '../sim/types';
import { buildingAt, getLayout } from '../sim/layout';
import { standingHeight } from '../sim/state';
import { floatTag, type Floats } from './afloat';
import { Batch, Surface3, chance, instanced, log, placement, tint, v3 } from './geo';
import { Blazes } from './blazes';
import { Flames, flicker } from './flames';
import type { Materials, Stuff } from './materials';
import type { TorchFlame } from './torch';
import { stone } from './props';
import { zoneOf } from './zones';
import { MALOCA } from './roofShape';

export interface Fires {
  /** Call once everyone is where they are drawn, so that torches burn in the hands that hold them. */
  update(state: GameState, camera: THREE.Camera, daylight: number, time: number, playerIndoors: boolean, torches?: readonly TorchFlame[]): void;
  /** Lights a camp fire on the ground for a staged scene, and takes the light to it. Null puts it out. */
  camp(at: { x: number; z: number; power: number } | null): void;
  /** The lights all fires share, the brighter first. */
  lights: readonly THREE.PointLight[];
}

/** Something that burns and gives light, in this frame. */
interface Source {
  id: string;
  at: THREE.Vector3;
  /** Its light in candela at night, before it flickers. */
  candela: number;
  /** How fast it falls off. A small flame close to a face would burn it white if it fell off as in nature, so that lights less near by and as much further off. */
  decay?: number;
  /** How far it reaches, in metres. */
  reach?: number;
  seed: number;
  /** Across, in metres. A small flame flickers faster. */
  width: number;
}

/* ------------------------------- Pieces ---------------------------- */

/** A round patch that fades to nothing at its edge. `height` lets it follow uneven ground. */
export function patch(rx: number, rz: number, tile: number, fade: number, color: readonly [number, number, number], strength = 1, height: (x: number, z: number) => number = () => 0): THREE.BufferGeometry {
  const surface = new Surface3();
  const alphas: number[] = [];
  const rings = [0, fade * 0.3, fade * 0.6, fade * 0.8, fade, 1];
  const sides = 28;
  for (const [r, ring] of rings.entries()) {
    for (let i = 0; i <= sides; i += 1) {
      const a = (i / sides) * Math.PI * 2;
      const ragged = 1 + (1 - ring) * (0.2 * Math.sin(a * 3 + rx) + 0.14 * Math.sin(a * 7));
      const x = Math.cos(a) * rx * ring * ragged;
      const z = Math.sin(a) * rz * ring * ragged;
      surface.vertex(x, height(x, z), z, x / tile, z / tile, color, v3(0, 1, 0));
      alphas.push(r === rings.length - 1 ? 0 : strength);
    }
  }
  for (let r = 0; r < rings.length - 1; r += 1) for (let i = 0; i < sides; i += 1) surface.quad(r * (sides + 1) + i, r * (sides + 1) + i + 1, (r + 1) * (sides + 1) + i + 1, (r + 1) * (sides + 1) + i);
  const geometry = surface.build();
  const rgba = new Float32Array(alphas.length * 4);
  alphas.forEach((alpha, i) => rgba.set([surface.colors[i * 3], surface.colors[i * 3 + 1], surface.colors[i * 3 + 2], alpha], i * 4));
  geometry.setAttribute('color', new THREE.BufferAttribute(rgba, 4));
  return geometry;
}

/* ------------------------------- Build ----------------------------- */

interface Spot {
  id: string;
  x: number;
  z: number;
  settlement?: string | null;
}

/** One fire, and which of the shared coals are its own. */
interface Burning {
  hearth: Spot;
  at: THREE.Vector3;
  /** How strongly it is seen to burn, 0 to 1. It follows the state a little behind. */
  shown: number;
  big: number;
  /** Under a roof the flames are low, beneath a pot, and the smoke comes out through the thatch. */
  vent: THREE.Vector3 | null;
  seed: number;
  coals: { mesh: THREE.InstancedMesh; from: number; built: THREE.Matrix4[] };
}

interface Laid {
  group: THREE.Group;
  fires: Burning[];
}

/** Shares of a fire that a second can take away or bring back. */
const DIES = 0.14;
const CATCHES = 0.35;
/** A fire is drawn within this distance. Its smoke alone is seen from further off. */
const SEEN = { flames: 130, smoke: 210 } as const;
/** Each light goes round fires this near, and takes this long to fade out at one and up at the next. */
const LIGHTS = { within: 70, fade: 0.3, reach: 20, decay: 1.6 } as const;
const COALS = new THREE.Color('#ff4a12');
const fullSize = new THREE.Vector3();

/** Draws the coals of a fire at a share of its strength. */
function burn({ coals: { mesh, from, built } }: Burning, share: number): void {
  built.forEach((matrix, i) => mesh.setMatrixAt(from + i, matrix.clone().scale(fullSize.setScalar(share > 0 ? 0.25 + 0.75 * share : 0))));
  mesh.instanceMatrix.needsUpdate = true;
}

/** Flames of a wood fire: one tall in the middle and lower ones round it, each at its own moment of the film. */
const TONGUES = [[0, 0, 1, 0.66], [0.17, 0.08, 0.68, 0.8], [-0.17, 0.1, 0.62, 0.8], [0.04, -0.18, 0.54, 0.86]] as const;

/** One light, and the fire it is at. */
class Lamp {
  readonly light = new THREE.PointLight('#ff9a4a', 0, LIGHTS.reach, LIGHTS.decay);
  at: string | null = null;
  private shown = 0;

  shine(source: Source | undefined, time: number, dt: number, share: number): void {
    this.shown = THREE.MathUtils.clamp(this.shown + (source ? dt : -dt) / LIGHTS.fade, 0, 1);
    if (!source) {
      this.light.intensity *= this.shown;
      if (this.shown === 0) this.at = null;
      return;
    }
    const { at, candela, seed, width, decay = LIGHTS.decay, reach = LIGHTS.reach } = source;
    Object.assign(this.light, { decay, distance: reach });
    this.light.position.set(at.x + (flicker(time, seed + 2, width) - 1) * 0.12, at.y + (flicker(time, seed, width) - 1) * 0.15, at.z + (flicker(time, seed + 5, width) - 1) * 0.12);
    this.light.intensity = candela * share * this.shown * flicker(time, seed, width);
  }
}

export function buildFires(scene: THREE.Scene, materials: Materials, floats: Floats, sheet: THREE.Texture): Fires {
  const glow = new THREE.MeshStandardMaterial({ color: '#1b0f0a', emissive: COALS, emissiveIntensity: 1.6, roughness: 1 });
  const flames = new Flames(scene, sheet);
  const blazes = new Blazes(scene, materials);
  /** What the coals are really drawn with: `instanced` makes them a material of their own. */
  const breathing: THREE.MeshStandardMaterial[] = [];

  const lay = (hearths: readonly Spot[]): Laid => {
    const group = new THREE.Group();
    /** By settlement or zone, so the port's stones are not drawn from the bluff. */
    const stones = new Map<string, THREE.Matrix4[]>();
    const coals: THREE.Matrix4[] = [];
    const fires: Array<Omit<Burning, 'coals'> & { from: number }> = [];
    const ground = new Batch<Stuff>();
    const beds = new Batch<Stuff>();
    hearths.forEach((hearth, index) => {
      const y = standingHeight(hearth.x, hearth.z);
      const seed = index * 7 + 2;
      const house = buildingAt(hearth.x, hearth.z);
      const big = hearth.id === 'plaza_fire' ? 1.35 : house ? 0.85 : 1;
      const set = (geometry: THREE.BufferGeometry, lift = 0) => geometry.translate(hearth.x, y + lift, hearth.z);
      // On boards, the fire sits on a bed of clay.
      const boards = deckAt(hearth.x, hearth.z) !== null;
      const base = boards ? 0.07 : 0;
      fires.push({ hearth, at: new THREE.Vector3(hearth.x, y + base + 0.04, hearth.z), shown: 1, big, vent: house && new THREE.Vector3(house.x, house.floorY + MALOCA.ridge + 0.1, house.z), seed: chance(seed), from: coals.length });
      if (boards) beds.add('clay', set(tint(new THREE.CylinderGeometry(0.82, 0.9, 0.08, 22), '#a8795a', 0.7), 0.04));
      ground.add('ash', set(patch(0.95 * big, 0.95 * big, 1.1, 0.72, [0.62, 0.58, 0.55]), base + 0.03));
      const ring = Math.round(9 * big);
      const near = stones.get(hearth.settlement ?? zoneOf(hearth)) ?? [];
      stones.set(hearth.settlement ?? zoneOf(hearth), near);
      for (let i = 0; i < ring; i += 1) {
        const a = (i / ring) * Math.PI * 2 + chance(seed + i) * 0.2;
        const r = (0.5 + (chance(seed + i * 2) - 0.5) * 0.06) * big;
        const size = (0.85 + chance(seed + i * 5) * 0.4) * (0.7 + big * 0.3);
        near.push(placement(hearth.x + Math.cos(a) * r, y + base + 0.07, hearth.z + Math.sin(a) * r, chance(seed + i * 3) * 6, size, (chance(seed + i * 9) - 0.5) * 0.7, (chance(seed + i * 11) - 0.5) * 0.7));
      }
      for (let i = 0; i < 5; i += 1) {
        const a = (i / 5) * Math.PI * 2 + 0.3 + chance(seed + i) * 0.4;
        const far = (0.42 + chance(seed + i * 4) * 0.22) * big;
        const stick = log(v3(hearth.x + Math.cos(a) * 0.05, y + base + 0.13 * big, hearth.z + Math.sin(a) * 0.05), v3(hearth.x + Math.cos(a) * far, y + base + 0.05, hearth.z + Math.sin(a) * far), 0.042 * big, { sides: 7, bend: 0.015, seed: seed + i, color: '#2c241f', ends: i % 2 ? '#a88a66' : '#1a1411' });
        // Charred sticks are light. They leave when the water comes.
        if (hearth.id !== 'camp' && peakWaterLevel() > y + 0.2) stick.userData.float = floatTag(y, 0.12 + i * 0.01, 0.05, Math.cos(a) * (0.5 + chance(seed + i * 8) * 0.6), Math.sin(a) * (0.5 + chance(seed + i * 9) * 0.6), chance(seed + i) - 0.5);
        beds.add('bark', stick);
      }
      for (let i = 0; i < 9; i += 1) coals.push(placement(hearth.x + (chance(seed + i * 6) - 0.5) * 0.42 * big, y + base + 0.045, hearth.z + (chance(seed + i * 7) - 0.5) * 0.42 * big, i, (0.7 + chance(seed + i) * 0.7) * big));
    });
    stones.forEach((matrices) => group.add(instanced(stone(6, 0.15), materials.rock, matrices, false)));
    const sticks = beds.build(materials, () => false);
    group.add(ground.build(materials, () => false), sticks);
    floats.register(sticks);

    const coalMesh = instanced(new THREE.IcosahedronGeometry(0.05, 0), glow, coals, false);
    breathing.push(coalMesh.material as THREE.MeshStandardMaterial);
    group.add(coalMesh);
    scene.add(group);
    return { group, fires: fires.map(({ from, ...fire }, index) => ({ ...fire, coals: { mesh: coalMesh, from, built: coals.slice(from, fires[index + 1]?.from ?? coals.length) } })) };
  };

  const { fires } = lay(getLayout().objects.filter((object) => object.type === 'hearth'));
  let camp: (Laid & { power: number }) | null = null;

  const lamps = [new Lamp(), new Lamp()];
  scene.add(...lamps.map(({ light }) => light));
  let last = -Infinity;

  /** One fire in this frame: its flames, sparks and smoke, and what light it gives. */
  const show = ({ hearth, at, shown, big, vent, seed }: Burning, eye: THREE.Vector3, sources: Source[]): void => {
    const away = Math.hypot(at.x - eye.x, at.z - eye.z);
    if (shown <= 0 || away > SEEN.smoke) return;
    // One that the river is putting out steams as it shrinks.
    const steam = (1 + 2.2 * (1 - shown)) * Math.min(1, shown * 4);
    if (vent) flames.smoke(vent.x, vent.y, vent.z, 1.1, 0.75 * steam, 7, seed);
    else flames.smoke(at.x, at.y + 0.62 * big, at.z, 0.5 * big, steam, 8, seed);
    if (away > SEEN.flames) return;
    const tall = 1.12 * big * (vent ? 0.55 : 1) * (0.35 + 0.65 * shown);
    TONGUES.forEach(([dx, dz, size, width], i) => flames.flame(at.x + dx * big, at.y, at.z + dz * big, tall * size, width * (vent ? 1.5 : 1), 0.3 + 0.7 * shown, (seed + i * 0.271) % 1));
    if (!vent && away < 60) flames.spit(at.x, at.y + 0.3 * big, at.z, big, 0.42 * shown, 12, seed);
    sources.push({ id: hearth.id, at: new THREE.Vector3(at.x, at.y + 0.5 * big, at.z), candela: 14 * shown, decay: 1.15, seed, width: 0.45 * big });
  };

  return {
    lights: lamps.map(({ light }) => light),
    camp(at) {
      if (camp) {
        camp.group.removeFromParent();
        breathing.pop();
        camp.group.traverse((part) => {
          if (part instanceof THREE.Mesh) part.geometry.dispose();
          if (part instanceof THREE.InstancedMesh) part.dispose();
        });
        camp = null;
      }
      if (at) camp = { ...lay([{ id: 'camp', x: at.x, z: at.z }]), power: at.power };
    },
    update(state, camera, daylight, time, playerIndoors, torches = []) {
      const dt = Math.max(0, time - last);
      last = time;
      const eye = camera.position;
      const sources: Source[] = [];
      flames.begin(time, daylight);
      for (const fire of fires) {
        const wanted = flameOf(state, fire.hearth);
        if (wanted !== fire.shown) {
          // After a pause, or a jump of the clock, it is as it should be at once.
          fire.shown = dt > 1 ? wanted : THREE.MathUtils.clamp(wanted, fire.shown - DIES * dt, fire.shown + CATCHES * dt);
          burn(fire, fire.shown);
        }
        show(fire, eye, sources);
      }
      for (const fire of camp?.fires ?? []) show(fire, eye, sources);
      sources.push(...blazes.update(state, eye, time, flames));
      for (const { id, at, lean, share, seed } of torches) {
        flames.flame(at.x, at.y - 0.03, at.z, 0.5, 0.62, share, seed, lean);
        flames.flame(at.x, at.y - 0.05, at.z, 0.36, 0.9, share, (seed + 0.41) % 1, lean);
        flames.spit(at.x, at.y + 0.1, at.z, 0.55, 0.25 * share, 6, seed, [lean[0] * 2, lean[1] * 2]);
        flames.smoke(at.x, at.y + 0.34, at.z, 0.17, 0.5 * share, 5, seed, [lean[0] * 3, lean[1] * 3]);
        sources.push({ id: `torch_${id}`, at: at.clone().add(new THREE.Vector3(lean[0] * 0.1, 0.3, lean[1] * 0.1)), candela: 20 * share, decay: 1, reach: 26, seed, width: 0.12 });
      }
      flames.end();

      // The two that light most of what the camera sees.
      const near = (source: Source): number => source.candela / (30 + source.at.distanceToSquared(eye)) + (source.id === 'camp' ? 1000 : 0);
      const best = sources.filter(({ at }) => at.distanceTo(eye) < LIGHTS.within).sort((a, b) => near(b) - near(a)).slice(0, lamps.length);
      const share = Math.max(1 - daylight, playerIndoors ? 0.15 : 0) * (camp?.power ?? 1);
      const rate = dt > 1 ? LIGHTS.fade : dt;
      for (const lamp of lamps) lamp.at ??= best.find(({ id }) => lamps.every((other) => other.at !== id))?.id ?? null;
      for (const lamp of lamps) {
        lamp.shine(best.find(({ id }) => id === lamp.at), time, rate, share);
        // A scene looks at skin close to, where the ordinary firelight is too red.
        lamp.light.color.set(camp ? '#ffb880' : '#ff9a4a');
      }
      // Coals breathe: each draught brightens them.
      for (const coals of breathing) coals.emissiveIntensity = (1.3 + (1 - daylight) * 1.1) * (0.55 + 0.5 * flicker(time * 0.5, 0.3, 0.5));
    },
  };
}
