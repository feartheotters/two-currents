/* ================================================================== */
/*  The vines people swing on: a liana strung from tree to tree and    */
/*  one that hangs from the middle of it, with a thinner stem wound    */
/*  round it. Those at rest are drawn together and stir in the wind.   */
/*  One that someone holds is a chain of points that hang from each    */
/*  other: tight above the hands, loose and trailing below them, and   */
/*  it goes on swinging by itself once they have let go. Where vines   */
/*  hang is in sim/vines.ts.                                           */
/* ================================================================== */

import * as THREE from 'three';
import { nearTo } from '../data/planet';
import { SWING, VINES } from '../data/vines';
import { clamp } from '../sim/math';
import { handsOf } from '../sim/swing';
import type { Body } from '../sim/types';
import { vineOf, vinesNear, type Vine } from '../sim/vines';
import type { Assets } from './assets';
import { BAND, blended } from './blend';
import { chance, mergeIndexed, Surface3, tube, v3 } from './geo';
import { leafMaterial } from './leafMaterial';
import type { Quality } from './quality';
import { card, LEAF } from './trees';

/** Length of the shape everything is made from. Each vine stretches it a little. */
const LONG = 8;
/** How far off vines are drawn, and how near they are drawn even behind the camera, for their shadows. */
const REACH = { low: 42, high: 62 };
const BEHIND = 14;
const ROOM = 128;
/** Metres the camera goes before they are looked up again. */
const SORTED = 2;
/** Points in the chain of a vine in use, and the seconds between its steps. */
const LINKS = 18;
const TICK = 1 / 120;
const STEM = '#8d7a62';
const YOUNG = '#7f8455';

interface Shape {
  wood: THREE.BufferGeometry;
  leaves: THREE.BufferGeometry;
}

/** A vine that hangs straight down from the origin. */
function hangingShape(): Shape {
  const wander = (s: number): THREE.Vector3 => v3(Math.sin(s * 1.7) * 0.022 + Math.sin(s * 4.3) * 0.008, -s, Math.cos(s * 1.4 + 1) * 0.022);
  const stem = Array.from({ length: 17 }, (_, i) => wander((i / 16) * LONG));
  const wound = Array.from({ length: 28 }, (_, i) => {
    const s = (i / 27) * LONG * 0.93;
    return wander(s).add(v3(Math.cos(s * 3.1) * 0.036, 0, Math.sin(s * 3.1) * 0.036));
  });
  const leaves = new Surface3();
  const out = (a: number): THREE.Vector3 => v3(Math.cos(a), 0, Math.sin(a));
  // Single leaves, fewer where hands and bodies have rubbed them off.
  for (let i = 0; i < 40; i += 1) {
    const s = LONG * Math.pow((i + 0.5) / 40, 1.35);
    if (s > LONG * 0.5 && chance(i * 3.7) < 0.35) continue;
    const a = i * 2.4 + chance(i) * 0.8;
    const size = 0.055 + chance(i * 5.3) * 0.045;
    const down = out(a).multiplyScalar(0.75).add(v3(0, -0.75, 0)).normalize();
    const light = 0.75 + chance(i * 9.1) * 0.5;
    card(leaves, { centre: wander(s).addScaledVector(out(a), 0.03 + size * 0.7).add(v3(0, -size * 0.7, 0)), right: out(a + Math.PI / 2).multiplyScalar(size * 0.62), up: down.multiplyScalar(-size), cell: LEAF.paddle, tone: [2.1 * light, 2.1 * light, 1.7 * light], normal: out(a).add(v3(0, 0.9, 0)).normalize() });
  }
  // Leafy strands that hang beside it from the knot.
  for (let i = 0; i < 3; i += 1) {
    const [a, tall] = [i * 1.25 + 0.4, 0.75 + chance(i * 7) * 0.6];
    card(leaves, { centre: v3(0, -tall + 0.1, 0), right: out(a).multiplyScalar(0.3), up: v3(0, tall, 0), cell: LEAF.vines, tone: [0.8, 0.84, 0.72], normal: out(a + 1.57).add(v3(0, 0.8, 0)).normalize(), fold: 0.12 });
  }
  return { wood: mergeIndexed([tube(stem, 0.031, { sides: 5, taper: 0.72, seed: 2, color: STEM, tile: 0.5 }), tube(wound, 0.014, { sides: 3, taper: 0.7, seed: 5, color: YOUNG, tile: 0.4 })]), leaves: leaves.build() };
}

/** The liana it hangs from: along x from -0.5 to 0.5, and as thick as it will be once it is ten metres long. */
function strungShape(): Shape {
  const at = (x: number): THREE.Vector3 => v3(x, -VINES.sag * (1 - 4 * x * x), 0);
  const line = Array.from({ length: 15 }, (_, i) => at(i / 14 - 0.5));
  const wound = Array.from({ length: 26 }, (_, i) => {
    const x = i / 25 - 0.5;
    return at(x).add(v3(0, Math.cos(x * 27) * 0.0042, Math.sin(x * 27) * 0.0042));
  });
  // Where the other is tied to it, it goes round a few times.
  const knot = Array.from({ length: 26 }, (_, i) => at(0).add(v3((i / 25 - 0.5) * 0.016, Math.cos(i * 0.9) * 0.0052, Math.sin(i * 0.9) * 0.0052)));
  const leaves = new Surface3();
  for (let i = 0; i < 7; i += 1) {
    const x = (i + 0.5) / 7 - 0.5 + (chance(i * 3.1) - 0.5) * 0.08;
    const tall = 0.028 + chance(i * 5) * 0.045;
    const turn = (chance(i * 2.3) - 0.5) * 1.6;
    card(leaves, { centre: at(x).add(v3(0, -tall + 0.006, 0)), right: v3(Math.cos(turn) * 0.036, 0, Math.sin(turn) * 0.036), up: v3(0, tall, 0), cell: LEAF.vines, tone: [0.8, 0.84, 0.72], normal: v3(-Math.sin(turn), 0.8, Math.cos(turn)).normalize(), fold: 0.01 });
  }
  return { wood: mergeIndexed([tube(line, 0.0036, { sides: 5, seed: 3, color: STEM, tile: 0.05 }), tube(wound, 0.0016, { sides: 3, seed: 7, color: YOUNG, tile: 0.04 }), tube(knot, 0.0018, { sides: 3, seed: 4, color: YOUNG, tile: 0.04 })]), leaves: leaves.build() };
}

/* ----------------------------- One in use -------------------------- */

/** Someone holding a vine: where their hands are, from its knot, and which way their body hangs. */
interface Holding {
  at: THREE.Vector3;
  hold: number;
  down: THREE.Vector3;
}

const DOWN = new THREE.Vector3(0, -1, 0);

/** A chain of points that hang from each other. The first is the knot, at the origin. */
export class Chain {
  readonly points: THREE.Vector3[];
  private readonly before: THREE.Vector3[];
  private readonly link: number;
  private carry = 0;

  constructor(readonly length: number) {
    this.link = length / (LINKS - 1);
    this.points = Array.from({ length: LINKS }, (_, i) => new THREE.Vector3(0, -i * this.link, 0));
    this.before = this.points.map((point) => point.clone());
  }

  step(dt: number, held: Holding | null): void {
    this.carry = Math.min(this.carry + dt, 0.1);
    for (; this.carry >= TICK; this.carry -= TICK) this.tick(held);
    // A vine that is held goes exactly where the hands are, whatever is left of the last step.
    if (held) this.pin(held);
  }

  private tick(held: Holding | null): void {
    const { points, before, link } = this;
    const loss = held ? 0.988 : 0.9965;
    for (let i = 1; i < LINKS; i += 1) {
      const [now, was] = [points[i], before[i]];
      const [x, y, z] = [(now.x - was.x) * loss, (now.y - was.y) * loss, (now.z - was.z) * loss];
      was.copy(now);
      now.x += x;
      now.y += y - SWING.gravity * TICK * TICK;
      now.z += z;
    }
    if (held) this.pin(held);
    for (let round = 0; round < 10; round += 1) {
      for (let i = 1; i < LINKS; i += 1) {
        const [a, b] = [points[i - 1], points[i]];
        const [x, y, z] = [b.x - a.x, b.y - a.y, b.z - a.z];
        const long = Math.hypot(x, y, z) || 1e-6;
        const off = (long - link) / long;
        const mine = i === 1 || (held && (i - 1) * link <= held.hold) ? 0 : 0.5;
        a.x += x * off * mine;
        a.y += y * off * mine;
        a.z += z * off * mine;
        b.x -= x * off * (1 - mine);
        b.y -= y * off * (1 - mine);
        b.z -= z * off * (1 - mine);
      }
    }
  }

  /** Stretches it straight from the knot to the hands, and lays it along the body below them. */
  private pin({ at, hold, down }: Holding): void {
    this.points.forEach((point, i) => {
      const s = i * this.link;
      if (s <= hold + 1e-6) point.copy(at).multiplyScalar(s / hold);
      else if (s < hold + 1.7) {
        const share = 1 - Math.max(0, s - hold - 0.7);
        point.lerp(at.clone().addScaledVector(down, s - hold), 0.35 * share);
      }
    });
  }

  /** How far it is from hanging still, in metres. */
  get stir(): number {
    return this.points.reduce((most, point, i) => Math.max(most, Math.hypot(point.x, point.z), point.distanceTo(this.before[i]) * 40), 0);
  }

  /** The middle of the vine and the way it runs, `s` metres from the knot. */
  along(s: number, at: THREE.Vector3, way: THREE.Vector3): void {
    const t = clamp(s / this.link, 0, LINKS - 1.0001);
    const i = Math.floor(t);
    const { points } = this;
    const [p0, p1, p2, p3] = [points[Math.max(0, i - 1)], points[i], points[i + 1], points[Math.min(LINKS - 1, i + 2)]];
    at.lerpVectors(p1, p2, t - i);
    way.subVectors(p2, p0).normalize().lerp(new THREE.Vector3().subVectors(p3, p1).normalize(), t - i).normalize();
  }
}

/** The shape of a hanging vine, bent along a chain. */
class Bent {
  readonly chain: Chain;
  readonly meshes: THREE.Mesh[];
  idle = 0;
  private readonly rests: Array<{ positions: Float32Array; normals: Float32Array }>;

  constructor(readonly vine: Vine, shape: Shape, materials: readonly [THREE.Material, THREE.Material], scene: THREE.Scene) {
    this.chain = new Chain(vine.length);
    const turn = new THREE.Matrix4().makeRotationY(yawOfVine(vine));
    this.meshes = [shape.wood, shape.leaves].map((geometry, i) => {
      const own = geometry.clone().applyMatrix4(turn);
      const mesh = new THREE.Mesh(own, materials[i]);
      mesh.castShadow = i === 0;
      mesh.receiveShadow = true;
      mesh.frustumCulled = false;
      scene.add(mesh);
      return mesh;
    });
    this.rests = this.meshes.map(({ geometry }) => ({ positions: Float32Array.from(geometry.attributes.position.array), normals: Float32Array.from(geometry.attributes.normal.array) }));
  }

  draw(x: number, z: number): void {
    const [at, way, turn, spot] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Quaternion(), new THREE.Vector3()];
    this.meshes.forEach((mesh, m) => {
      mesh.position.set(x, this.vine.y, z);
      const { positions, normals } = this.rests[m];
      const { position, normal } = mesh.geometry.attributes as Record<string, THREE.BufferAttribute>;
      let last = Number.NaN;
      for (let i = 0; i < positions.length; i += 3) {
        const s = -positions[i + 1];
        if (s !== last) {
          this.chain.along((s / LONG) * this.vine.length, at, way);
          // What stands up over the knot stays there.
          if (s < 0) at.y -= s;
          turn.setFromUnitVectors(DOWN, way);
          last = s;
        }
        spot.set(positions[i], 0, positions[i + 2]).applyQuaternion(turn).add(at);
        position.setXYZ(i / 3, spot.x, spot.y, spot.z);
        spot.set(normals[i], normals[i + 1], normals[i + 2]).applyQuaternion(turn);
        normal.setXYZ(i / 3, spot.x, spot.y, spot.z);
      }
      position.needsUpdate = true;
      normal.needsUpdate = true;
    });
  }

  dispose(): void {
    for (const mesh of this.meshes) {
      mesh.removeFromParent();
      mesh.geometry.dispose();
    }
  }
}

const yawOfVine = (vine: Vine): number => chance(vine.id * 0.37) * 6.28;

/* ------------------------------- All ------------------------------- */

export class Vines {
  private readonly hanging = hangingShape();
  private readonly barks: readonly [THREE.Material, THREE.Material];
  private readonly rows: { hanging: THREE.InstancedMesh[]; strung: THREE.InstancedMesh[] };
  private readonly used = new Map<number, Bent>();
  private readonly frustum = new THREE.Frustum();
  private readonly ball = new THREE.Sphere(new THREE.Vector3(), 9);
  /** All of them go at the same distance. */
  private readonly shown = new THREE.InstancedBufferAttribute(new Float32Array(ROOM * 2), 2);
  private near: Vine[] = [];
  private readonly sorted = new THREE.Vector3(Infinity, 0, 0);
  private reach = REACH.low;
  private last = 0;

  constructor(private readonly scene: THREE.Scene, assets: Assets) {
    const bark = (): THREE.Material => new THREE.MeshLambertMaterial({ map: assets.plain.trunk.map, normalMap: assets.plain.trunk.normalMap, vertexColors: true, color: new THREE.Color(1.75, 1.64, 1.5) });
    const leaves = (): THREE.Material => leafMaterial(assets, { sway: 0, tall: 10 });
    this.barks = [bark(), leaves()];
    const many = [blended(bark()), blended(leaves())] as const;
    const row = ({ wood, leaves: green }: Shape, name: string): THREE.InstancedMesh[] =>
      [wood, green].map((geometry, i) => {
        geometry.setAttribute('shown', this.shown);
        const mesh = new THREE.InstancedMesh(geometry, many[i], ROOM);
        mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        mesh.frustumCulled = false;
        // One high up between two crowns is in their shade already.
        mesh.castShadow = i === 0 && name === 'vines';
        mesh.receiveShadow = true;
        mesh.count = 0;
        mesh.name = name;
        scene.add(mesh);
        return mesh;
      });
    this.rows = { hanging: row(this.hanging, 'vines'), strung: row(strungShape(), 'lianas') };
  }

  setQuality({ level }: Quality): void {
    this.reach = REACH[level];
    // All gone before one is missing from the list.
    for (let i = 0; i < ROOM; i += 1) this.shown.setXY(i, 0, (this.reach - SORTED) / (1 + BAND));
    this.shown.needsUpdate = true;
    this.sorted.set(Infinity, 0, 0);
  }

  update(camera: THREE.PerspectiveCamera, time: number, bodies: readonly Body[]): void {
    const dt = clamp(time - this.last, 0, 0.1);
    this.last = time;
    const eye = camera.position;
    if (Math.hypot(eye.x - this.sorted.x, eye.z - this.sorted.z) > SORTED) {
      this.sorted.copy(eye);
      this.near = vinesNear(eye.x, eye.z, this.reach);
    }
    this.swing(eye, dt, bodies);
    this.frustum.setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    const [matrix, turn, size, place, lean] = [new THREE.Matrix4(), new THREE.Quaternion(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Euler()];
    let [still, all] = [0, 0];
    for (const vine of this.near) {
      if (all >= ROOM) break;
      const [x, z] = [nearTo(vine.x, eye.x), nearTo(vine.z, eye.z)];
      this.ball.center.set(x, vine.y - 3, z);
      if (Math.hypot(x - eye.x, z - eye.z) > BEHIND && !this.frustum.intersectsSphere(this.ball)) continue;
      const [ax, az, bx, bz] = [nearTo(vine.from.x, x), nearTo(vine.from.z, z), nearTo(vine.to.x, x), nearTo(vine.to.z, z)];
      const [dx, dy, dz] = [bx - ax, vine.to.y - vine.from.y, bz - az];
      const across = Math.hypot(dx, dz);
      matrix.set(dx, 0, -dz, (ax + bx) / 2, dy, across, 0, (vine.from.y + vine.to.y) / 2, dz, 0, dx, (az + bz) / 2, 0, 0, 0, 1);
      for (const mesh of this.rows.strung) mesh.setMatrixAt(all, matrix);
      all += 1;
      if (this.used.has(vine.id)) continue;
      const own = chance(vine.id * 1.3) * 6.28;
      lean.set(0.014 * Math.sin(time * 0.8 + own), yawOfVine(vine), 0.014 * Math.sin(time * 0.67 + own * 2), 'XZY');
      matrix.compose(place.set(x, vine.y, z), turn.setFromEuler(lean), size.set(1, vine.length / LONG, 1));
      for (const mesh of this.rows.hanging) mesh.setMatrixAt(still, matrix);
      still += 1;
    }
    for (const [meshes, count] of [[this.rows.strung, all], [this.rows.hanging, still]] as const) {
      for (const mesh of meshes) {
        mesh.count = count;
        mesh.visible = count > 0;
        mesh.instanceMatrix.needsUpdate = true;
      }
    }
  }

  /** Moves the vines that someone holds, and those that have not come to rest since. */
  private swing(eye: THREE.Vector3, dt: number, bodies: readonly Body[]): void {
    const held = new Map<number, Holding>();
    for (const body of bodies) {
      const { swing } = body;
      const vine = body.mode === 'swing' && swing?.stage === 'hold' ? vineOf(swing.vine) : null;
      if (!vine || !swing || Math.hypot(body.x - eye.x, body.z - eye.z) > this.reach) continue;
      const hands = handsOf(body);
      const at = new THREE.Vector3(hands.x - nearTo(vine.x, hands.x), hands.y - vine.y, hands.z - nearTo(vine.z, hands.z));
      held.set(vine.id, { at, hold: Math.max(at.length(), 0.5), down: new THREE.Vector3(swing.leanX, -Math.sqrt(Math.max(0.05, 1 - swing.leanX ** 2 - swing.leanZ ** 2)), swing.leanZ) });
      if (!this.used.has(vine.id)) this.used.set(vine.id, new Bent(vine, this.hanging, this.barks, this.scene));
    }
    for (const [id, bent] of this.used) {
      const holding = held.get(id) ?? null;
      bent.idle = holding ? 0 : bent.idle + dt;
      bent.chain.step(dt, holding);
      const [x, z] = [nearTo(bent.vine.x, eye.x), nearTo(bent.vine.z, eye.z)];
      if (!holding && (bent.chain.stir < 0.09 || bent.idle > 40 || Math.hypot(x - eye.x, z - eye.z) > this.reach)) {
        bent.dispose();
        this.used.delete(id);
      } else bent.draw(x, z);
    }
  }
}
