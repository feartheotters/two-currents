/* ================================================================== */
/*  Small fires in the forest, as they look: a heap of sticks in the   */
/*  middle, a thin line of low flame that creeps out through the       */
/*  leaves, and the black ground behind it with a glowing edge. Which  */
/*  tongue burns where and when follows from its place alone, so both  */
/*  players in co-op see the same fire.                                */
/* ================================================================== */

import * as THREE from 'three';
import { BLAZE } from '../data/fires';
import { blazeNow, creepsIn } from '../sim/blazes';
import { groundHeight } from '../sim/terrain';
import type { Blaze, GameState } from '../sim/types';
import type { Flames } from './flames';
import { Batch, chance, log, v3 } from './geo';
import { BURNT, scorchPlants } from './leafMaterial';
import type { Materials, Stuff } from './materials';

/** A fire is drawn within this distance. */
const SEEN = 90;
/** Places where a tongue of flame will stand, how long each burns in hours, and how tall they are in metres. */
const TUFTS = 230;
const TUFT = { burns: 0.42, low: 0.16, high: 0.6 } as const;
/** The burnt ground: rings and spokes. */
const RINGS = 32;
const SPOKES = 48;
const LIFT = 0.035;
const CHAR = [0.027, 0.024, 0.023] as const;

interface Tuft {
  x: number;
  y: number;
  z: number;
  /** Hours after the fire was lit at which the line gets here. */
  at: number;
  tall: number;
  seed: number;
}

interface Drawn {
  group: THREE.Group;
  burnt: THREE.BufferAttribute;
  edge: THREE.BufferAttribute;
  /** How far out each corner of the burnt ground is, in metres, as the line counts it: ragged, for the leaves lie unevenly. */
  far: Float32Array;
  tufts: Tuft[];
  seed: number;
  y: number;
  /** When the ground was last painted. It changes slowly. */
  painted: number;
}

const smooth = (a: number, b: number, x: number): number => THREE.MathUtils.smoothstep(x, a, b);

/** How much further off than it is a place counts as, for the line that creeps toward it: 0.75 to 1.35 times. */
function ragged(x: number, z: number, angle: number, seed: number): number {
  return 1.04 + 0.13 * Math.sin(angle * 3 + seed * 40) + 0.09 * Math.sin(angle * 7 + seed * 90) + 0.09 * Math.sin(x * 5.1 + z * 3.7 + seed * 20);
}

export class Blazes {
  private readonly drawn = new Map<string, Drawn>();
  private readonly glow = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -6 });

  constructor(private readonly scene: THREE.Object3D, private readonly materials: Materials) {
    this.glow.map = materials.ash.map;
  }

  private build({ x, z }: Blaze): Drawn {
    const seed = chance(Math.round(Math.abs(x * 31 + z * 57)) % 9973);
    const y = groundHeight(x, z);
    const group = new THREE.Group();
    group.position.set(x, y, z);

    const count = (RINGS + 1) * (SPOKES + 1);
    const [places, normals, uvs] = [new Float32Array(count * 3), new Float32Array(count * 3), new Float32Array(count * 2)];
    const far = new Float32Array(count);
    const index: number[] = [];
    for (let r = 0, i = 0; r <= RINGS; r += 1) {
      for (let s = 0; s <= SPOKES; s += 1, i += 1) {
        const angle = (s / SPOKES) * Math.PI * 2;
        const out = (r / RINGS) * BLAZE.reach * 1.3;
        const [dx, dz] = [Math.cos(angle) * out, Math.sin(angle) * out];
        places.set([dx, groundHeight(x + dx, z + dz) - y + LIFT, dz], i * 3);
        normals.set([0, 1, 0], i * 3);
        uvs.set([dx / 0.7 + seed, dz / 0.7], i * 2);
        far[i] = out * ragged(dx, dz, angle, seed);
        const next = i + SPOKES + 1;
        if (r < RINGS && s < SPOKES) index.push(i, i + 1, next + 1, i, next + 1, next);
      }
    }
    const ground = (colours: THREE.BufferAttribute): THREE.BufferGeometry => {
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.BufferAttribute(places, 3));
      geometry.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
      geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
      geometry.setAttribute('color', colours);
      geometry.setIndex(index);
      return geometry;
    };
    const burnt = new THREE.BufferAttribute(new Float32Array(count * 4), 4);
    const edge = new THREE.BufferAttribute(new Float32Array(count * 4), 4);
    const black = new THREE.Mesh(ground(burnt), this.materials.ash);
    black.receiveShadow = true;
    const ember = new THREE.Mesh(ground(edge), this.glow);
    ember.renderOrder = 1;
    group.add(black, ember);

    // Sticks raked together, leaning on each other.
    const heap = new Batch<Stuff>();
    for (let i = 0; i < 7; i += 1) {
      const a = (i / 7) * Math.PI * 2 + chance(i + seed * 50) * 0.7;
      const long = 0.24 + chance(i * 3 + seed * 70) * 0.16;
      heap.add('bark', log(v3(Math.cos(a) * long, 0.02, Math.sin(a) * long), v3(-Math.cos(a) * 0.05, 0.13 + (i % 3) * 0.035, -Math.sin(a) * 0.05), 0.011 + chance(i * 5) * 0.011, { sides: 5, bend: 0.02, seed: i, color: '#2a221d', ends: i % 2 ? '#7d654b' : '#17110e' }));
    }
    group.add(heap.build(this.materials, () => false));

    const tufts = Array.from({ length: TUFTS }, (_, i): Tuft => {
      const angle = i * 2.39996 + seed * 6;
      const out = BLAZE.reach * Math.sqrt((i + 3) / (TUFTS + 3)) * 0.97;
      const [dx, dz] = [Math.cos(angle) * out, Math.sin(angle) * out];
      const roll = chance(i * 7 + seed * 300);
      return { x: dx, y: groundHeight(x + dx, z + dz) - y, z: dz, at: creepsIn(out * ragged(dx, dz, angle, seed)), tall: TUFT.low + (TUFT.high - TUFT.low) * roll * roll, seed: chance(i * 11 + seed * 100) };
    });
    this.scene.add(group);
    return { group, burnt, edge, far, tufts, seed, y, painted: -1 };
  }

  private remove(id: string): void {
    const gone = this.drawn.get(id);
    gone?.group.removeFromParent();
    gone?.group.traverse((part) => part instanceof THREE.Mesh && part.geometry.dispose());
    this.drawn.delete(id);
  }

  /** Blackens the ground behind the line, greys it where it burnt first, and lights its edge. */
  private paint({ burnt, edge, far }: Drawn, { reach, line, scar }: ReturnType<typeof blazeNow>): void {
    for (let i = 0; i < far.length; i += 1) {
      const behind = reach - far[i];
      const inside = smooth(-0.05, 0.16, behind) * (line > 0 || reach > 0.05 ? 1 : 0);
      // White ash lies in drifts where most had fallen.
      const ash = (1 + smooth(0.3, 1.6, behind) * 1.3) * (0.6 + 1.5 * chance(i * 13) ** 4 * 2 + 0.5 * chance(i * 7));
      burnt.setXYZW(i, CHAR[0] * ash, CHAR[1] * ash, CHAR[2] * ash, inside * 0.94 * scar);
      const hot = smooth(-0.03, 0.05, behind) * (1 - smooth(0.05, 0.22, behind)) * (0.35 + 0.9 * chance(i * 3)) * line;
      edge.setXYZW(i, 0.8 * hot, 0.13 * hot, 0.01 * hot, 1);
    }
    burnt.needsUpdate = edge.needsUpdate = true;
  }

  /** Draws every fire in sight into `flames`, and says what light they give. */
  update({ blazes, clock }: GameState, eye: THREE.Vector3, time: number, flames: Flames): Array<{ id: string; at: THREE.Vector3; candela: number; seed: number; width: number }> {
    const light = [];
    const gone: Array<{ x: number; z: number; reach: number; away: number }> = [];
    for (const id of this.drawn.keys()) if (!blazes[id] || Math.hypot(blazes[id].x - eye.x, blazes[id].z - eye.z) > SEEN * 1.3) this.remove(id);
    for (const [id, blaze] of Object.entries(blazes)) {
      const { x, z, lit } = blaze;
      if (Math.hypot(x - eye.x, z - eye.z) > SEEN) continue;
      let shown = this.drawn.get(id);
      if (!shown) this.drawn.set(id, (shown = this.build(blaze)));
      const { group, tufts, seed, y } = shown;
      const now = blazeNow(blaze, clock.hours);
      group.position.set(x, y, z);
      if (Math.abs(time - shown.painted) > (now.line > 0 ? 0.12 : 2)) {
        shown.painted = time;
        this.paint(shown, now);
        group.children[1].visible = now.line > 0;
      }
      gone.push({ x, z, reach: now.reach * smooth(0, 0.6, now.scar), away: Math.hypot(x - eye.x, z - eye.z) });
      const age = Math.min(clock.hours, blaze.out ?? Infinity) - lit;
      let burning = 0;
      for (const { x: dx, y: dy, z: dz, at, tall, seed: own } of tufts) {
        const since = age - at;
        // Quick to flare and slower to sink.
        const share = since < 0 || since > TUFT.burns * 2 ? 0 : smooth(0, 0.07, since) * (1 - smooth(TUFT.burns * (0.3 + own), TUFT.burns * (0.7 + own), since)) * now.line;
        if (share <= 0) continue;
        burning += share;
        flames.flame(x + dx, y + dy, z + dz, tall * (0.5 + 0.5 * share), 1.15, share, own, [dx * 0.05, dz * 0.05]);
      }
      if (now.heap > 0) {
        const tall = 0.72 * (0.3 + 0.7 * now.heap);
        for (const [dx, dz, size] of [[0, 0, 1], [0.09, 0.05, 0.7], [-0.08, 0.06, 0.6]] as const) flames.flame(x + dx, y + 0.03, z + dz, tall * size, 0.7, 0.3 + 0.7 * now.heap, (seed + dx * 3 + 1) % 1);
        flames.spit(x, y + 0.2, z, 0.6, 0.3 * now.heap, 8, seed);
      }
      const smoulder = Math.max(now.heap * 0.7, now.line);
      flames.smoke(x, y + 0.35, z, 0.42, smoulder, 7, seed);
      if (blaze.out !== undefined) flames.smoke(x, y + 0.1, z, 0.5, Math.max(0, 1 - (clock.hours - blaze.out) / 0.5), 6, seed);
      if (smoulder > 0) light.push({ id, at: new THREE.Vector3(x, y + 0.6, z), candela: 12 * now.heap + Math.min(14, burning * 0.6), seed, width: 0.3 });
    }
    scorchPlants(gone.sort((a, b) => a.away - b.away).slice(0, BURNT));
    return light;
  }
}
