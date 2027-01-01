/* ================================================================== */
/*  How the lids close. The model's own blink slid them down in a      */
/*  straight line, well clear of the eyeball, so shut eyes looked      */
/*  swollen. Here the upper lid is rolled over the ball instead, worked */
/*  out from the open eye. The method follows github.com/dark13b/       */
/*  eye-blink (MIT): a shape for shut, one for half way because a lid   */
/*  moves on an arc, and skin of its own for the shut lid.              */
/* ================================================================== */

import * as THREE from 'three';
import { LASH, PER_LASH } from './lashes';

/** Where the eyes are in the body's sheet, in dots from its top left. scripts/packBodies.mjs puts them there. */
export const EYE_SHEET = { width: 1024, height: 1280, left: 14, right: 246, top: 1038 } as const;
/**
 * Clean skin under the eye, in dots of the body's sheet: from `near` the lashes to `far` down the cheek. A shut lid takes its
 * colour from there. Its own strip of the picture is five dots wide with the fold and the lashes in it, and shows as
 * streaks when it is pulled out flat.
 */
const CLEAN = { near: 866, far: 879 };
/** How far the edge of the upper lid goes past the edge of the lower one, in radians, so that no gap is left. */
const OVER = 0.05;
/** Toward the corners, from this far out to this far, in radii, a lid goes the model's own way, or nearly. */
const CORNER = { from: 0.58, to: 0.78, share: 0.95 };
/** How far lashes swing down on top of turning with the lid, in radians. Shut, they hang. */
const HANG = 0.34;
/** How far the roots of the lashes come out from the eyeball when the lids are half shut and shut, in metres. */
const CLEARS = { half: 0.0019, shut: 0.0027 };
/** The roots lie in the lid, this far above its edge. */
const SINKS = 0.0007;
/** How far the lower lid goes toward the nose and up, in metres. It hardly moves. */
const LOWER = { inward: 0.0009, up: 0.0012 };

export interface Ball {
  centre: THREE.Vector3;
  radius: number;
}

/** The edges of the open lids over an eye: height = a + b x + c x², in eyeball radii, x away from the nose. */
export interface LidLines {
  upper: THREE.Vector3;
  lower: THREE.Vector3;
}

const isEye = (uv: THREE.BufferAttribute | THREE.InterleavedBufferAttribute, i: number): boolean => {
  const [x, y] = [uv.getX(i) * EYE_SHEET.width, uv.getY(i) * EYE_SHEET.height];
  return y > EYE_SHEET.top && x > EYE_SHEET.left && x < EYE_SHEET.right;
};

/** The ball that fits the front of an eye best, by least squares. */
function ballOf(points: readonly THREE.Vector3[]): Ball {
  const middle = points.reduce((sum, p) => sum.add(p), new THREE.Vector3()).divideScalar(points.length);
  // |p|² = 2 c·p + k, about the middle so the numbers stay small.
  const rows = points.map((p) => p.clone().sub(middle));
  const m = new THREE.Matrix3().set(0, 0, 0, 0, 0, 0, 0, 0, 0);
  const right = new THREE.Vector3();
  const mean = rows.reduce((sum, p) => sum + p.lengthSq(), 0) / rows.length;
  for (const p of rows) {
    const [x, y, z] = p.toArray();
    [x * x, x * y, x * z, y * x, y * y, y * z, z * x, z * y, z * z].forEach((v, k) => (m.elements[k] += v));
    right.addScaledVector(p, (p.lengthSq() - mean) / 2);
  }
  const offset = right.applyMatrix3(m.invert());
  return { centre: offset.clone().add(middle), radius: Math.sqrt(mean + offset.lengthSq()) };
}

/** Least squares for y = a + b x + c x². */
function curve(points: ReadonlyArray<readonly [number, number]>): THREE.Vector3 {
  const s = [0, 0, 0, 0, 0];
  const t = [0, 0, 0];
  for (const [x, y] of points) {
    for (let k = 0; k < 5; k += 1) s[k] += x ** k;
    for (let k = 0; k < 3; k += 1) t[k] += y * x ** k;
  }
  return new THREE.Vector3(...(t as [number, number, number])).applyMatrix3(new THREE.Matrix3().set(s[0], s[1], s[2], s[1], s[2], s[3], s[2], s[3], s[4]).invert());
}

/** A point as seen from the middle of the eye: `up` is the angle above straight ahead, `side` the metres to the side. */
function seen(p: THREE.Vector3, { centre }: Ball): { up: number; side: number; off: number } {
  const [x, y, z] = [p.x - centre.x, p.y - centre.y, p.z - centre.z];
  return { up: Math.atan2(y, z), side: x, off: Math.hypot(x, y, z) };
}

/** The other way round. Keeps the distance from the middle of the eye. */
function placed(up: number, side: number, off: number, { centre }: Ball): THREE.Vector3 {
  const forward = Math.sqrt(Math.max(off * off - side * side, 1e-8));
  return new THREE.Vector3(centre.x + side, centre.y + Math.sin(up) * forward, centre.z + Math.cos(up) * forward);
}

/** A point of the lid's skin: where it is open, how far it turns, and where it has gone half way and shut. */
interface Carried {
  open: THREE.Vector3;
  turn: number;
  middle: THREE.Vector3;
  shut: THREE.Vector3;
}

/** How the skin round a point moves: the few nearest points of the lid, the closest most. */
function carry(lid: readonly Carried[], at: THREE.Vector3): Omit<Carried, 'open'> {
  const near = lid.map((each) => ({ each, away: each.open.distanceToSquared(at) })).sort((a, b) => a.away - b.away).slice(0, 4);
  const sum = { turn: 0, middle: new THREE.Vector3(), shut: new THREE.Vector3() };
  let total = 0;
  for (const { each, away } of near) {
    const weight = 1 / (away + 1e-7);
    total += weight;
    sum.turn += each.turn * weight;
    sum.middle.addScaledVector(each.middle, weight).addScaledVector(each.open, -weight);
    sum.shut.addScaledVector(each.shut, weight).addScaledVector(each.open, -weight);
  }
  return { turn: sum.turn / total, middle: sum.middle.divideScalar(total), shut: sum.shut.divideScalar(total) };
}

const keyOf = (p: THREE.Vector3): string => p.toArray().map((v) => Math.round(v * 2e4)).join();

/**
 * Gives a body's lids and lashes their new way of closing, and the eyeballs what the eye shader needs. `hairs` are all the
 * body's hair meshes, because the lashes are in with the hair. Returns the lid lines for the shading under the lid.
 *
 * On the body it adds:
 * - `onBall`: on an eye, where the point is on the ball, in radii. On a lid, which way its skin faces when shut.
 * - `lidPatch`: where a shut lid takes its skin from, and how much of it. -1 there marks an eye.
 */
export function rollLids(body: THREE.BufferGeometry, crowd: THREE.BufferGeometry, hairs: readonly THREE.BufferGeometry[]): LidLines {
  const position = body.attributes.position as THREE.BufferAttribute;
  const uv = body.attributes.uv as THREE.BufferAttribute;
  const all = Array.from({ length: position.count }, (_, i) => new THREE.Vector3().fromBufferAttribute(position, i));
  const eyes = all.map((_, i) => isEye(uv, i));
  const balls = [1, -1].map((side) => ballOf(all.filter((p, i) => eyes[i] && p.x * side > 0))) as [Ball, Ball];
  const ballFor = (p: THREE.Vector3): Ball => balls[p.x > 0 ? 0 : 1];

  const markEyes = (geometry: THREE.BufferGeometry): { onBall: THREE.BufferAttribute; lidPatch: THREE.BufferAttribute } => {
    const [at, sheet] = [geometry.attributes.position, geometry.attributes.uv];
    const onBall = new THREE.BufferAttribute(new Float32Array(at.count * 3), 3);
    const lidPatch = new THREE.BufferAttribute(new Float32Array(at.count * 3), 3);
    const p = new THREE.Vector3();
    for (let i = 0; i < at.count; i += 1) {
      if (!isEye(sheet, i)) continue;
      const { centre } = ballFor(p.fromBufferAttribute(at, i));
      onBall.setXYZ(i, ...p.sub(centre).normalize().toArray());
      lidPatch.setZ(i, -1);
    }
    geometry.setAttribute('onBall', onBall);
    geometry.setAttribute('lidPatch', lidPatch);
    return { onBall, lidPatch };
  };
  markEyes(crowd);
  const { onBall, lidPatch } = markEyes(body);

  const shapeOf = (geometry: THREE.BufferGeometry): THREE.BufferAttribute => {
    const blink = geometry.morphAttributes.position?.find((shape) => shape.name === 'blink');
    if (!blink) throw new Error('This body has no blink. Pack it with scripts/packBodies.mjs.');
    return blink as THREE.BufferAttribute;
  };
  const withHalf = (geometry: THREE.BufferGeometry, half: Float32Array): void => {
    const shape = new THREE.BufferAttribute(half, 3);
    shape.name = 'blinkHalf';
    geometry.morphAttributes.position = [...(geometry.morphAttributes.position ?? []), shape];
  };
  /** Sets the two shapes for a point from where it is half shut and shut. */
  const close = (i: number, open: THREE.Vector3, middle: THREE.Vector3, shut: THREE.Vector3, blink: THREE.BufferAttribute, half: Float32Array): void => {
    blink.setXYZ(i, shut.x - open.x, shut.y - open.y, shut.z - open.z);
    middle.clone().sub(open.clone().add(shut).multiplyScalar(0.5)).toArray(half, i * 3);
  };

  /** The edges of the open lids, and how much of the model's way brings the upper one down onto the lower one. */
  function linesOf(): LidLines & { meets(x: number): number } {
    const shape = shapeOf(body);
    const points: Record<'upper' | 'lower' | 'turn', Array<readonly [number, number]>> = { upper: [], lower: [], turn: [] };
    const furthest = all.reduce((far, _, i) => Math.max(far, -shape.getY(i)), 0);
    all.forEach((p, i) => {
      const ball = ballFor(p);
      const from = seen(p, ball);
      const gap = from.off - ball.radius;
      const x = (from.side * Math.sign(p.x)) / ball.radius;
      if (eyes[i] || p.z < ball.centre.z || gap < 0.0002 || gap > 0.0014 || Math.abs(x) > 0.62) return;
      const way = new THREE.Vector3().fromBufferAttribute(shape, i);
      const y = (p.y - ball.centre.y) / ball.radius;
      if (way.length() < 1e-5) {
        if (from.up < -0.1 && from.up > -0.75) points.lower.push([x, y]);
      } else if (-way.y > furthest * 0.45) {
        points.upper.push([x, y]);
        points.turn.push([x, from.up - seen(way.add(p), ball).up]);
      }
    });
    const [upper, lower, turn] = [curve(points.upper), curve(points.lower), curve(points.turn)];
    const read = (line: THREE.Vector3, x: number): number => line.x + line.y * x + line.z * x * x;
    const angle = (y: number, x: number): number => Math.asin(THREE.MathUtils.clamp(y / Math.sqrt(Math.max(1.1 ** 2 - x * x, 0.1)), -1, 1));
    return {
      upper,
      lower,
      meets(x) {
        const at = THREE.MathUtils.clamp(x, -CORNER.from, CORNER.from);
        const wanted = angle(read(upper, at), at) - angle(read(lower, at), at) + OVER;
        return THREE.MathUtils.lerp(wanted / read(turn, at), CORNER.share, THREE.MathUtils.smoothstep(Math.abs(x), CORNER.from, CORNER.to));
      },
    };
  }

  /* The skin. */
  const blink = shapeOf(body);
  const half = new Float32Array(position.count * 3);
  const shutAt = all.map((p) => p.clone());
  const lid: [Carried[], Carried[]] = [[], []];
  const moved: number[] = [];
  const most = all.reduce((far, _, i) => Math.max(far, -blink.getY(i)), 0);
  const lids = linesOf();
  all.forEach((p, i) => {
    if (eyes[i]) return;
    const ball = ballFor(p);
    const from = seen(p, ball);
    const gap = from.off - ball.radius;
    const way = new THREE.Vector3().fromBufferAttribute(blink, i);
    const size = way.length();
    const out = p.x > 0 ? 1 : -1;
    if (size < 1e-5) {
      // The edge of the lower lid, and the skin just under it.
      if (p.z < ball.centre.z || gap > 0.005 || Math.abs(from.side) > ball.radius) return;
      const below = -Math.sin(from.up);
      if (below < 0.1 || below > 0.75) return;
      const share = THREE.MathUtils.smoothstep(below, 0.1, 0.25) * (1 - THREE.MathUtils.smoothstep(below, 0.45, 0.75)) * (1 - THREE.MathUtils.smoothstep(Math.abs(from.side), ball.radius * 0.45, ball.radius * 0.75));
      const shut = placed(from.up + (LOWER.up * share) / ball.radius, from.side - LOWER.inward * share * out, from.off, ball);
      close(i, p, p.clone().add(shut).multiplyScalar(0.5), shut, blink, half);
      shutAt[i].copy(shut);
      if (share > 0) moved.push(i);
      return;
    }
    const old = seen(p.clone().add(way), ball);
    // Skin that travels keeps its distance from the ball, as a lid does. Skin further up goes where the model had it.
    const rolls = THREE.MathUtils.smoothstep(size, 0.001, 0.005);
    const up = from.up + (old.up - from.up) * THREE.MathUtils.lerp(1, lids.meets((from.side * out) / ball.radius), rolls);
    const thick = Math.max(from.off, ball.radius + Math.min(gap + 0.0006, 0.0021) * (gap > 0 ? 1 : 0));
    const sunk = Math.min(thick, ball.radius + 0.0026);
    const off = THREE.MathUtils.lerp(old.off, THREE.MathUtils.lerp(thick, sunk, rolls), rolls);
    const shut = placed(up, old.side, off, ball);
    const middle = placed((from.up + up) / 2, (from.side + old.side) / 2, (from.off + off) / 2, ball);
    close(i, p, middle, shut, blink, half);
    shutAt[i].copy(shut);
    moved.push(i);
    // Only the skin that shows: the lining of the lid goes another way.
    if (gap > 0.0009 && gap < 0.003 && size > most * 0.15) lid[p.x > 0 ? 0 : 1].push({ open: p, turn: from.up - up, middle, shut });
  });
  withHalf(body, half);

  // Which way the skin of a shut lid faces, from its triangles, smooth across seams.
  const touched = new Set(moved.map((i) => keyOf(all[i])));
  const facing = new Map<string, THREE.Vector3>();
  const index = body.index as THREE.BufferAttribute;
  const [ab, ac] = [new THREE.Vector3(), new THREE.Vector3()];
  for (let t = 0; t < index.count; t += 3) {
    const corners = [index.getX(t), index.getX(t + 1), index.getX(t + 2)];
    const keys = corners.map((i) => keyOf(all[i]));
    if (eyes[corners[0]] || !keys.some((key) => touched.has(key))) continue;
    const [a, b, c] = corners.map((i) => shutAt[i]);
    ab.subVectors(b, a).cross(ac.subVectors(c, a));
    for (const key of keys) facing.set(key, (facing.get(key) ?? new THREE.Vector3()).add(ab));
  }
  for (const i of moved) {
    const size = Math.hypot(blink.getX(i), blink.getY(i), blink.getZ(i));
    const face = facing.get(keyOf(all[i]))?.clone().normalize();
    if (face) onBall.setXYZ(i, ...face.toArray());
    if (-blink.getY(i) < 0.0005) continue;
    const { up } = seen(shutAt[i], ballFor(all[i]));
    // The edge of the lid is nearest the lashes, the fold is highest.
    const high = THREE.MathUtils.clamp((Math.sin(up) + 0.4) / 0.9, 0, 1);
    lidPatch.setXYZ(i, THREE.MathUtils.lerp(CLEAN.near, CLEAN.far, high) / EYE_SHEET.width, uv.getY(i), THREE.MathUtils.smoothstep(size, 0.0005, 0.0022));
  }

  /* The lashes. Each turns with the edge of the lid it grows from, and hangs a little more. */
  for (const hair of hairs) {
    if (!hair.morphAttributes.position) continue;
    const [at, sheet] = [hair.attributes.position, hair.attributes.uv];
    const shape = shapeOf(hair);
    const middle = new Float32Array(at.count * 3);
    let first = 0;
    while (first < at.count && sheet.getY(first) !== LASH) first += 1;
    for (let root = first; root < at.count && sheet.getY(root) === LASH; root += PER_LASH) {
      if (-shape.getY(root) < 1e-4) continue;
      // A lash moves as one, with the skin it grows from.
      const grows = new THREE.Vector3().fromBufferAttribute(at, root);
      const goes = carry(lid[grows.x > 0 ? 0 : 1], grows);
      // Open, its root is hidden in the edge of the lid. Shut, it has to come out in front of the lower lid.
      const ball = balls[grows.x > 0 ? 0 : 1];
      const clear = (by: THREE.Vector3, gap: number): THREE.Vector3 => {
        const from = by.clone().add(grows).sub(ball.centre);
        // Straight forward and not away from the ball, or it would slip below the edge of the lid.
        const forward = (ball.radius + gap) ** 2 - from.x ** 2 - from.y ** 2;
        from.z = Math.max(from.z, Math.sqrt(Math.max(forward, 0)));
        from.y += SINKS * (from.y < 0 ? 1 : 0);
        return from.add(ball.centre).sub(grows);
      };
      const [half, whole] = [clear(goes.middle, CLEARS.half), clear(goes.shut, CLEARS.shut)];
      const turn = goes.turn + HANG * Math.min(1, goes.turn / 0.3);
      for (let i = root; i < root + PER_LASH; i += 1) {
        const p = new THREE.Vector3().fromBufferAttribute(at, i);
        const swing = (share: number, by: THREE.Vector3): THREE.Vector3 => p.clone().sub(grows).applyAxisAngle(new THREE.Vector3(1, 0, 0), turn * share).add(grows).add(by);
        close(i, p, swing(0.5, half), swing(1, whole), shape, middle);
      }
    }
    withHalf(hair, middle);
  }
  return lids;
}

/** How far the half-way shape is on when the lids are this far shut. */
export const halfWay = (shut: number): number => 4 * shut * (1 - shut);
