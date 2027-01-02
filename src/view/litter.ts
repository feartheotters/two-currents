/* ================================================================== */
/*  What lies loose on the ground near you: fallen leaves and twigs    */
/*  under the trees, pebbles along paths, banks and the feet of rocks. */
/*  People sweep their towns, so little lies there but the scraps of   */
/*  the day's work. Farther off, the pictures on the ground have to do. */
/* ================================================================== */

import * as THREE from 'three';
import { smoothstep } from '../sim/math';
import { getLayout } from '../sim/layout';
import { deckAt, GROUND_CELL, groundBlend, groundHeight, listDecks } from '../sim/terrain';
import { chance, log, merge, rgb, Surface3, tint, v3, type Rgb } from './geo';
import { leaveOut } from './leaveOut';
import { MOST_LITTER, QUALITY, type Quality } from './quality';
import { Scatter, type Strewn } from './scatter';
import { swap } from './shaderEdit';

/** Goes evenly into the world. */
const SQUARE = 1.1;
const KINDS = ['drift', 'loose', 'pebbles', 'scraps'] as const;
type Kind = (typeof KINDS)[number];

/* ------------------------------ Shapes ----------------------------- */

/** Dead leaves, from fresh fallen to nearly earth. */
const LEAVES = ['#4e3926', '#5a462e', '#41311f', '#614d30', '#382b20', '#6e5b38', '#4c3221', '#50492b', '#3e2a1d'].map((color) => rgb(color));

/** One leaf, folded a little along its rib and curled from end to end. Lies round `x`, `z`. */
function leaf(into: Surface3, seed: number, x: number, z: number, y: number): void {
  const long = 0.045 + chance(seed) * 0.05;
  const wide = long * (0.42 + chance(seed + 1) * 0.22);
  const turn = chance(seed + 2) * Math.PI * 2;
  const [curl, fold, roll] = [(chance(seed + 3) - 0.25) * 0.5 * long, (0.15 + chance(seed + 4) * 0.5) * wide, (chance(seed + 5) - 0.5) * 0.5];
  const color = LEAVES[Math.floor(chance(seed + 6) * LEAVES.length)];
  const shade = 0.95 + chance(seed + 7) * 0.75;
  const rows = [-1, -0.55, 0.1, 0.7, 1];
  const put = (along: number, across: number, tone: number): number => {
    const half = across * wide * Math.sqrt(Math.max(0, 1 - along * along)) * (1 - along * 0.25);
    const up = y + curl * along * along + Math.abs(across) * fold * (1 - along * along) + half * roll;
    const [c, s] = [Math.cos(turn), Math.sin(turn)];
    return into.vertex(x + c * along * long - s * half, Math.max(0.003, up), z + s * along * long + c * half, 0, 0, color.map((v) => v * shade * tone) as unknown as Rgb);
  };
  let last = [put(rows[0], 0, 0.8)];
  for (const along of rows.slice(1, -1)) {
    const next = [put(along, -1, 0.8), put(along, 0, 1.2), put(along, 1, 1)];
    if (last.length === 1) into.indices.push(last[0], next[1], next[0], last[0], next[2], next[1]);
    else {
      into.quad(last[0], last[1], next[1], next[0]);
      into.quad(last[1], last[2], next[2], next[1]);
    }
    last = next;
  }
  const tip = put(1, 0, 0.7);
  into.indices.push(last[0], last[1], tip, last[1], last[2], tip);
}

function leaves(seed: number, count: number): THREE.BufferGeometry {
  const surface = new Surface3();
  for (let i = 0; i < count; i += 1) {
    const [turn, far] = [i * 2.4, Math.sqrt((i + 0.5) / count) * 0.72];
    leaf(surface, seed + i * 11, Math.cos(turn) * far + chance(seed + i) * 0.12, Math.sin(turn) * far + chance(seed - i) * 0.12, 0.006 + chance(seed + i * 3) * 0.022);
  }
  return surface.build();
}

const twig = (seed: number, x: number, z: number, long: number): THREE.BufferGeometry => {
  const turn = chance(seed) * 6.28;
  const reach = v3(Math.cos(turn) * long, 0.012, Math.sin(turn) * long);
  return log(v3(x, 0.008, z).sub(reach), v3(x, 0.012, z).add(reach), 0.006, { sides: 4, color: '#5b4531' });
};

/** River-worn: no corners, and flatter than round. */
function pebble(seed: number, x: number, z: number, radius: number): THREE.BufferGeometry {
  const ball = new THREE.SphereGeometry(1, 7, 5);
  const [wide, high, deep] = [radius * (0.8 + chance(seed) * 0.5), radius * (0.45 + chance(seed + 1) * 0.3), radius];
  ball.scale(wide, high, deep).rotateY(chance(seed + 2) * 6.28).translate(x, high * 0.35, z);
  const colors = ['#75695b', '#5f564d', '#7d6852', '#6b4a38', '#77706a', '#4f453d', '#7a4c38'];
  return tint(ball, colors[Math.floor(chance(seed + 3) * colors.length)], 0.45);
}

/** What work leaves behind: chips of wood, husks, and now and then a piece of a broken pot. */
function scrap(seed: number, x: number, z: number): THREE.BufferGeometry {
  const what = chance(seed);
  const long = 0.012 + chance(seed + 1) * 0.022;
  const [shape, color] = what < 0.55
    ? [new THREE.BoxGeometry(long * 2, 0.006, long * 0.7), '#a98a5e']
    : what < 0.85
      ? [new THREE.SphereGeometry(long * 0.8, 5, 3).scale(1, 0.5, 0.8), '#6f5232']
      : [new THREE.CylinderGeometry(long * 1.3, long * 1.5, 0.008, 5), '#96583a'];
  shape.rotateX((chance(seed + 2) - 0.5) * 0.3).rotateY(chance(seed + 3) * 6.28).translate(x, 0.006, z);
  return tint(shape, color, 0.5);
}

function build(kind: Kind): THREE.BufferGeometry {
  if (kind === 'drift') return merge([leaves(3, 13), twig(5, 0.2, -0.3, 0.16)]);
  if (kind === 'loose') return merge([leaves(41, 8), twig(9, -0.2, 0.1, 0.22), twig(12, 0.35, 0.3, 0.09)]);
  if (kind === 'scraps') return merge(Array.from({ length: 14 }, (_, i) => scrap(i * 13 + 4, Math.cos(i * 2.4) * Math.sqrt((i + 0.5) / 14) * 0.6, Math.sin(i * 2.4) * Math.sqrt((i + 0.5) / 14) * 0.6)));
  return merge(Array.from({ length: 11 }, (_, i) => {
    const [turn, far] = [i * 2.4 + chance(i) * 0.8, Math.sqrt((i + 0.3) / 11) * 0.6];
    // Many small ones to each large one.
    return pebble(i * 7 + 2, Math.cos(turn) * far, Math.sin(turn) * far, 0.012 + 0.04 * chance(i * 5 + 1) ** 3);
  }));
}

/* ------------------------------ Placing ---------------------------- */

/** The ground as it is drawn: flat between the points of its mesh (terrainMesh.ts). Things a finger thick would sink into the true height or hang over it. */
export function drawnGround(x: number, z: number): { y: number; normal: THREE.Vector3 } {
  const [i, j] = [Math.floor(x / GROUND_CELL), Math.floor(z / GROUND_CELL)];
  const [u, v] = [x / GROUND_CELL - i, z / GROUND_CELL - j];
  const corner = (a: number, b: number) => groundHeight((i + a) * GROUND_CELL, (j + b) * GROUND_CELL);
  const [east, south] = [corner(1, 0), corner(0, 1)];
  // Each square is two triangles, split from its north-east corner to its south-west.
  const near = u + v < 1;
  const third = near ? corner(0, 0) : corner(1, 1);
  const [dx, dz] = near ? [east - third, south - third] : [third - south, third - east];
  const y = near ? third + u * dx + v * dz : third - (1 - u) * dx - (1 - v) * dz;
  return { y, normal: new THREE.Vector3(-dx / GROUND_CELL, 1, -dz / GROUND_CELL).normalize() };
}

/** What lies at a place, and how thickly: 0 is never, 1 always. */
export function litterAt(x: number, z: number, roll: number): { kind: Kind; share: number } {
  const { earth, mud, pale, rock, use } = groundBlend(x, z);
  if (use.worn > 0 || use.damp > 0) {
    // Feet kick things off the paths, and they gather beside them.
    if (roll < 0.5) return { kind: 'scraps', share: 0.45 * (1 - use.worn * 0.6) };
    return roll < 0.62 ? { kind: 'pebbles', share: 0.6 } : { kind: 'loose', share: 0.08 };
  }
  // The edge of a path, where feet and rain push things aside.
  const verge = smoothstep(0.05, 0.3, earth) * (1 - smoothstep(0.7, 0.98, earth));
  const stones = Math.max(verge * 0.55, mud * 0.4, rock * 0.4, earth * 0.1, 0.05);
  if (roll < stones) return { kind: 'pebbles', share: 1 };
  const fallen = (1 - Math.max(pale, rock * 0.8)) * (1 - earth * 0.93);
  return { kind: roll < stones + (1 - stones) * 0.6 && earth < 0.4 && mud < 0.6 ? 'drift' : 'loose', share: fallen * 0.85 };
}

const UP = new THREE.Vector3(0, 1, 0);

/** The square's middle may be clear of a pier and its corner not. */
const underDeck = (x: number, z: number): boolean => listDecks().length > 0 && [[0, 0], [0.5, 0], [-0.5, 0], [0, 0.5], [0, -0.5]].some(([a, b]) => deckAt(x + a, z + b) !== null);

export class Litter {
  private readonly meshes: THREE.InstancedMesh[];
  private readonly scatter: Scatter;
  private readonly fade = { value: new THREE.Vector2() };
  private spread = QUALITY.low.litter;

  constructor(scene: THREE.Scene) {
    const material = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
    material.onBeforeCompile = (shader) => {
      shader.uniforms.fade = this.fade;
      shader.vertexShader = swap(
        shader.vertexShader,
        ['#include <common>', '#include <common>\nuniform vec2 fade;'],
        ['#include <begin_vertex>', '#include <begin_vertex>\ntransformed *= 1.0 - smoothstep(fade.x, fade.y, distance(instanceMatrix[3].xyz, cameraPosition));'],
      );
    };
    this.meshes = KINDS.map((kind) => {
      const mesh = new THREE.InstancedMesh(build(kind), material, Scatter.most(SQUARE, MOST_LITTER));
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.frustumCulled = false;
      mesh.receiveShadow = true;
      mesh.name = `litter_${kind}`;
      mesh.count = 0;
      scene.add(leaveOut(mesh));
      return mesh;
    });
    // Leaves float off when the water comes; stones can be seen through the shallows.
    this.scatter = new Scatter(SQUARE, this.meshes, -0.02, (i, j) => this.find(i, j));
    this.setQuality(QUALITY.low);
  }

  setQuality({ litter }: Quality): void {
    this.spread = litter;
    this.fade.value.set(litter.reach * 0.65, litter.reach - 2.5);
    this.scatter.again();
  }

  private find(i: number, j: number): Strewn | null {
    const seed = i * 41.9 + j * 97.3;
    const [x, z] = [(i + chance(seed)) * SQUARE, (j + chance(seed + 1)) * SQUARE];
    const { kind, share } = litterAt(x, z, chance(seed + 2));
    const rank = chance(seed + 3) / share;
    if (!(rank < 1) || underDeck(x, z) || getLayout().colliders.clearance(x, z) < 0.4) return null;
    const { y, normal } = drawnGround(x, z);
    // Nothing rests on a face as steep as that.
    if (normal.y < 0.8) return null;
    const turn = new THREE.Quaternion().setFromUnitVectors(UP, normal).multiply(new THREE.Quaternion().setFromAxisAngle(UP, chance(seed + 4) * 6.28));
    const matrix = new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), turn, new THREE.Vector3().setScalar(0.8 + chance(seed + 5) * 0.5));
    return { kind: KINDS.indexOf(kind), y, matrix: new Float32Array(matrix.elements), rank };
  }

  update(camera: THREE.Camera, waterLevel: number): void {
    this.scatter.update(camera, waterLevel, this.spread);
  }
}
