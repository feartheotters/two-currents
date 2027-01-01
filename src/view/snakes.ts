/* ================================================================== */
/*  The snakes, alive. Each is a line of points from neck to tail with */
/*  a skin round it. On the ground and in the water the body goes      */
/*  through the very curve that the head has just gone through, which  */
/*  is how a snake moves. At rest it coils, a boa winds round a bough  */
/*  with her head hanging, falls like a rope, and winds round whoever  */
/*  she lands on. What they do and why is in sim/snakes.ts.            */
/* ================================================================== */

import * as THREE from 'three';
import { BOA, BUILD, MOTHER, SNAKES, type SnakeKind } from '../data/snakes';
import { boughAt } from '../sim/boughs';
import type { Sighting } from '../sim/combat';
import { hangsFrom, lairOf } from '../sim/snakes';
import { groundHeight } from '../sim/terrain';
import type { AnimalRecord, GameState } from '../sim/types';
import type { Moment } from './fauna';
import { drift, now_and_then, smooth } from './gait';
import { chance } from './geo';
import { mudbank, landRoute, waterRoute, type Route } from './routes';
import { HEAD_LONG, headOf, skinOf, TONGUE, TONGUE_MATERIAL } from './snakeSkin';
import { restWhileHidden } from './thrift';

/** Points along the line, and sides of the skin round it. */
const JOINTS = 58;
const SIDES = 10;
/** How far off each can be made out. */
const SEEN: Record<SnakeKind, number> = { boa: 62, anaconda: 80, viper: 24, coral: 20 };
/** Close enough to be shot at or listened to. */
const NOTED = 48;

/** The wave it goes along in, in metres: how wide, and how long. */
const WAVE: Record<SnakeKind, { wide: number; long: number }> = {
  boa: { wide: 0.17, long: 1.25 },
  anaconda: { wide: 0.3, long: 2.3 },
  viper: { wide: 0.065, long: 0.44 },
  coral: { wide: 0.045, long: 0.3 },
};

const { abs, cos, hypot, max, min, PI, sin, sqrt } = Math;
const TURN = PI * 2;
const UP = new THREE.Vector3(0, 1, 0);
const { clamp, lerp } = THREE.MathUtils;
const turnTo = (from: number, to: number): number => Math.atan2(sin(to - from), cos(to - from));

/** How thick it is at a share of the way from neck to tail, where 1 is the thickest. */
function thickness(share: number, kind: SnakeKind): number {
  const slim = kind === 'coral' ? 0.85 : kind === 'viper' ? 0.5 : 0.55;
  const front = lerp(slim, 1, smooth(0, 0.34, share));
  const back = kind === 'coral' ? lerp(1, 0.35, smooth(0.9, 1, share)) : lerp(1, 0.1, Math.pow(clamp((share - 0.55) / 0.45, 0, 1), kind === 'boa' ? 1.5 : 1.25));
  return front * back;
}

class Serpent {
  readonly root = restWhileHidden(new THREE.Group());
  yaw = 0;
  private readonly length: number;
  private readonly girth: number;
  private readonly gap: number;
  /** The line itself, where each point is going, how it was last frame, and which way its back is turned. */
  private readonly line = Array.from({ length: JOINTS }, () => new THREE.Vector3());
  private readonly goal = Array.from({ length: JOINTS }, () => new THREE.Vector3());
  private readonly was = Array.from({ length: JOINTS }, () => new THREE.Vector3());
  private readonly back = Array.from({ length: JOINTS }, () => new THREE.Vector3(0, 1, 0));
  private readonly spine = Array.from({ length: JOINTS }, () => new THREE.Vector3(0, 1, 0));
  private readonly floors = Array.from({ length: JOINTS }, () => ({ x: Infinity, z: 0, y: 0 }));
  /** Where the neck has been, the newest first. */
  private trail: THREE.Vector3[] = [];
  private body: THREE.Mesh | null = null;
  private readonly head = new THREE.Group();
  private readonly jaw = new THREE.Group();
  private tongue: THREE.Mesh | null = null;

  private last = -99;
  private mode = '';
  private walked: number;
  private gone = 0;
  private hung: number = BOA.hangs;
  private coiled = 1;
  private rolled = 0;
  private facing: number;
  private bell = 0;
  private readonly centre = new THREE.Vector3();
  private readonly routes = new Map<number, Route | null>();
  private bank: { x: number; z: number; heading: number } | null = null;

  constructor(private readonly def: (typeof SNAKES)[number], private readonly seed: number) {
    const size = def.id === MOTHER.id ? MOTHER.size : 1;
    this.length = BUILD[def.kind].length * size;
    this.girth = BUILD[def.kind].girth * size;
    this.gap = this.length / (JOINTS - 1);
    this.walked = seed * 7.3;
    this.facing = seed * 2.1;
    this.root.visible = false;
    const lair = def.kind === 'boa' ? lairOf(def.id) : null;
    // Somewhere to be measured from until it is first seen.
    this.root.position.set(lair?.middle.x ?? def.x, lair?.middle.y ?? 0, lair?.middle.z ?? def.z);
  }

  /** Made the first time it comes into view. */
  private build(): THREE.Mesh {
    const { kind } = this.def;
    const geometry = new THREE.BufferGeometry();
    const row = SIDES + 1;
    const uv: number[] = [];
    const index: number[] = [];
    for (let i = 0; i < JOINTS; i += 1) {
      for (let j = 0; j < row; j += 1) {
        // The back is the middle of the picture, and the seam runs down the belly.
        uv.push(i / (JOINTS - 1), j / SIDES);
        if (i === JOINTS - 1 || j === SIDES) continue;
        const [a, b] = [i * row + j, (i + 1) * row + j];
        index.push(a, a + 1, b, a + 1, b + 1, b);
      }
    }
    for (const name of ['position', 'normal']) geometry.setAttribute(name, new THREE.BufferAttribute(new Float32Array(JOINTS * row * 3), 3).setUsage(THREE.DynamicDrawUsage));
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geometry.setIndex(index);
    geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(), this.length);
    const skin = skinOf(kind);
    const body = new THREE.Mesh(geometry, skin.body);
    const { upper, jaw } = headOf(kind);
    const [crown, chin] = [new THREE.Mesh(upper, skin.head), new THREE.Mesh(jaw, skin.head)];
    this.tongue = new THREE.Mesh(TONGUE, TONGUE_MATERIAL);
    this.tongue.position.z = 0.96;
    this.jaw.add(chin);
    this.head.add(crown, this.jaw, this.tongue);
    this.head.scale.setScalar((HEAD_LONG[kind] * this.length) / BUILD[kind].length);
    for (const mesh of [body, crown, chin]) mesh.receiveShadow = true;
    this.root.add(body, this.head);
    this.root.name = this.def.id;
    this.body = body;
    return body;
  }

  set shadow(on: boolean) {
    this.root.traverse((part) => {
      if (part instanceof THREE.Mesh && part !== this.tongue) part.castShadow = on;
    });
  }

  /* ------------------------------ Ground ---------------------------- */

  /** The ground under a point of the line, looked up again only once the point has moved. */
  private floor(i: number, { x, z }: THREE.Vector3): number {
    const known = this.floors[i];
    if (abs(known.x - x) + abs(known.z - z) > 0.015) Object.assign(known, { x, z, y: groundHeight(x, z) });
    return known.y;
  }

  private thick(i: number): number {
    return this.girth * thickness(i / (JOINTS - 1), this.def.kind);
  }

  /** Lays a goal on the ground, or on the water with most of the body under it. */
  private lay(i: number, level: number, lift = 0): void {
    const at = this.goal[i];
    const ground = this.floor(i, at) + this.thick(i) * 0.86 + 0.006;
    if (level - ground < 0.2) at.y = ground + lift;
    else at.y = max(ground, level - this.thick(i) * 0.3 - 0.02 * (1 + sin(i * 0.5 + this.gone * 3)));
  }

  /* ------------------------------ Poses ----------------------------- */

  private clear(): void {
    for (const back of this.back) back.copy(UP);
  }

  /** From one end of the neck to the other, in an S that takes up what there is of it. */
  private neck(count: number, from: THREE.Vector3, to: THREE.Vector3): void {
    const along = from.clone().sub(to);
    const away = along.length();
    const slack = sqrt(max(0, (count * this.gap) ** 2 - away * away)) / 5;
    const side = new THREE.Vector3(along.z, 0, -along.x).normalize();
    for (let i = 0; i < count; i += 1) {
      const t = i / count;
      this.goal[i].copy(to).addScaledVector(along, t).addScaledVector(side, slack * sin(t * TURN * 1.2) * smooth(0, 0.15, t) * smooth(1, 0.85, t));
    }
  }

  /** Coiled, with the head in the middle. `raised` is how ready it is to strike, `lunge` how far it has shot out, in metres. */
  private coil(level: number, raised: number, lunge: number, display: number): void {
    const { kind } = this.def;
    const spread = this.girth * (kind === 'anaconda' ? 2.25 : kind === 'coral' ? 3.4 : 2.1);
    const inner = this.girth * (kind === 'anaconda' ? 2.6 : 2);
    const count = Math.round(JOINTS * (kind === 'anaconda' ? 0.16 : 0.27));
    const outer = sqrt(inner * inner + (spread * (this.length - count * this.gap)) / PI);
    const [fx, fz] = [sin(this.facing), cos(this.facing)];
    for (let i = count; i < JOINTS; i += 1) {
      const r = sqrt(inner * inner + (spread * (i - count) * this.gap) / PI);
      const a = this.seed * 3 + (TURN * (r - inner)) / spread;
      this.goal[i].set(this.centre.x + sin(a) * r, 0, this.centre.z + cos(a) * r);
      this.lay(i, level, this.girth * 1.5 * (1 - r / outer) * (kind === 'coral' ? 0.2 : 1));
      // The end of a coral snake's tail stands up and curls, and passes for a head.
      const tip = display * smooth(0.84, 1, i / (JOINTS - 1));
      if (tip > 0) {
        const curl = tip * 5.2;
        this.goal[i].x += sin(a + PI) * 0.03 * (1 - cos(curl)) + sin(this.gone * 2) * 0.006 * tip;
        this.goal[i].z += cos(a + PI) * 0.03 * (1 - cos(curl));
        this.goal[i].y += 0.05 * tip + 0.018 * sin(curl);
      }
    }
    const start = this.goal[count];
    const reach = outer * lerp(0.5, 0.35, raised) * (1 - display) + lunge;
    const head = new THREE.Vector3(this.centre.x + fx * reach, 0, this.centre.z + fz * reach);
    head.y = max(this.floor(0, head) + this.girth * 0.7, start.y + this.girth * (1.4 + raised * 3) * (1 - display) - display * this.girth * 0.5 + lunge * 0.1);
    this.neck(count, start, head);
  }

  /** Wound round her bough with the front of her hanging. */
  private hang(time: number): void {
    const lair = lairOf(this.def.id);
    if (!lair) return;
    const from = hangsFrom(lair);
    const way = new THREE.Vector3(from.way.x, from.way.y, from.way.z);
    const side = new THREE.Vector3().crossVectors(way, UP).normalize();
    const over = new THREE.Vector3().crossVectors(side, way);
    const [round, bend] = [from.radius + this.girth * 0.8, 0.2];
    const ahead = new THREE.Vector3(sin(this.facing), 0, cos(this.facing));
    const across = new THREE.Vector3(ahead.z, 0, -ahead.x);
    const hook = 0.28;
    const low = bend * sin(hook / bend);
    const straight = max(0.1, this.hung - low);
    const top = new THREE.Vector3(from.x, from.y, from.z).addScaledVector(side, round);
    const sway = 0.05 * sin(time * 0.7 + this.seed) + 0.03 * drift(time * 0.5, this.seed);
    let [turned, along] = [0, lair.lengths[0]];
    for (let i = 0; i < JOINTS; i += 1) {
      const s = i * this.gap;
      const goal = this.goal[i];
      if (s < hook + straight) {
        const deep = s < hook ? straight + bend * sin((hook - s) / bend) : straight - (s - hook);
        const free = smooth(0, straight, deep);
        goal.copy(top).addScaledVector(UP, -deep);
        if (s < hook) goal.addScaledVector(ahead, bend * (1 - cos((hook - s) / bend)));
        goal.addScaledVector(across, sway * free + 0.055 * sin(s * 4.2 + this.seed + time * 0.25) * free).addScaledVector(ahead, 0.05 * sin(s * 3.1 + time * 0.3) * free);
        this.back[i].copy(s < hook ? UP : ahead).addScaledVector(ahead, -2 * smooth(0, hook, s) * (s < hook ? 1 : 0)).normalize();
        if (s >= hook) this.back[i].negate();
        continue;
      }
      const wood = boughAt(lair, along);
      const r = wood.radius + this.thick(i) * 0.9;
      const out = side.clone().multiplyScalar(cos(turned)).addScaledVector(over, sin(turned));
      goal.set(wood.x, wood.y, wood.z).addScaledVector(out, r);
      this.back[i].copy(out);
      const pitch = this.girth * 2.6;
      const turn = this.gap / hypot(r, pitch / TURN);
      turned += turn;
      along = min(lair.lengths[0] + lair.lengths[1], along + (pitch * turn) / TURN);
    }
  }

  /** Round somebody, from under their arms down. `tight` is 1 at the height of a squeeze. */
  private bind(at: AnimalRecord, feet: number, tight: number, grip: number, time: number): void {
    const count = Math.round(0.42 / this.gap);
    const around = 0.2 + this.girth * 0.85 + (1 - grip) * 0.1 - tight * 0.018;
    const pitch = this.girth * 2.15;
    const top = feet + 1.27;
    const [fx, fz] = [sin(at.yaw), cos(at.yaw)];
    let a = at.yaw + 0.5;
    for (let i = count; i < JOINTS; i += 1) {
      const wound = (i - count) * this.gap / around;
      const y = top - (pitch * wound) / TURN;
      const low = feet + this.girth;
      // What is left over lies about their feet.
      const loose = max(0, (low - y) / pitch);
      const r = around + loose * this.girth * 2.4 + 0.02 * sin(wound * 2 + time);
      a += this.gap / r;
      this.goal[i].set(at.x + sin(a) * r, max(low, y), at.z + cos(a) * r);
      this.back[i].set(sin(a), loose > 0 ? 0.8 : 0.1, cos(a)).normalize();
    }
    const head = new THREE.Vector3(at.x + fx * (around + 0.16) - fz * 0.16, feet + 1.45 + 0.03 * sin(time * 1.7), at.z + fz * (around + 0.16) + fx * 0.16);
    this.neck(count, this.goal[count], head);
    for (let i = 0; i < count; i += 1) this.back[i].copy(UP);
  }

  /** Goes through the curve it has made so far. `x`, `y` and `z` are where the head has got to, and `wave` how much it winds. */
  private follow(x: number, y: number, z: number, yaw: number, level: number, wave: number): void {
    const { wide, long } = WAVE[this.def.kind];
    const scale = this.length / BUILD[this.def.kind].length;
    const first = this.trail[0];
    const aside = wide * scale * wave * sin((this.gone / (long * scale)) * TURN);
    const at = new THREE.Vector3(x + cos(yaw) * aside, y, z - sin(yaw) * aside);
    if (!first || first.distanceTo(at) > this.gap * 0.5) {
      this.trail.unshift(at);
      if (this.trail.length > JOINTS * 4) this.trail.length = JOINTS * 4;
    }
    const path = [at, ...this.trail];
    let [k, left] = [0, 0];
    for (let i = 0; i < JOINTS; i += 1) {
      const goal = this.goal[i];
      if (i === 0) goal.copy(at);
      else {
        let need = this.gap + left;
        while (k < path.length - 2 && path[k].distanceTo(path[k + 1]) < need) {
          need -= path[k].distanceTo(path[k + 1]);
          k += 1;
        }
        const span = path[k].distanceTo(path[k + 1] ?? path[k]);
        goal.copy(path[k]).lerp(path[k + 1] ?? path[k], span > 0 ? min(1, need / span) : 0);
        left = need;
      }
      const high = goal.y - this.floor(i, goal) > 1.2 && goal.y > level + 1;
      if (!high) this.lay(i, level);
    }
  }

  /** A calm one on its round. The path is known, so the whole body can be put on it at once. */
  private patrol(route: Route, level: number, wave: number): void {
    const { wide, long } = WAVE[this.def.kind];
    const scale = this.length / BUILD[this.def.kind].length;
    const pace = 0.9;
    for (let i = 0; i < JOINTS; i += 1) {
      const d = this.walked - i * this.gap * pace;
      const at = route.at(d);
      const aside = wide * scale * wave * sin((d / (long * scale)) * TURN) * (0.35 + 0.65 * smooth(0, 0.3, i / JOINTS));
      this.goal[i].set(at.x + cos(at.heading) * aside, 0, at.z - sin(at.heading) * aside);
      this.lay(i, level);
      if (i === 0) this.facing = at.heading;
    }
  }

  /* ------------------------------ Moving ---------------------------- */

  /** Draws the line toward its goals, and keeps it as long as it is. */
  private ease(rate: number, dt: number): void {
    const k = 1 - Math.exp(-rate * dt);
    for (let i = 0; i < JOINTS; i += 1) this.line[i].lerp(this.goal[i], k);
    this.hold();
  }

  private hold(): void {
    for (let i = 1; i < JOINTS; i += 1) {
      const [front, at] = [this.line[i - 1], this.line[i]];
      const away = at.distanceTo(front);
      if (away > 1e-5) at.sub(front).multiplyScalar(this.gap / away).add(front);
    }
  }

  /** A rope with its head in the sim's hands. */
  private fall(x: number, y: number, z: number, level: number, dt: number): void {
    for (let i = 0; i < JOINTS; i += 1) {
      const at = this.line[i];
      const speed = at.clone().sub(this.was[i]);
      this.was[i].copy(at);
      at.addScaledVector(speed, 0.97);
      at.y -= 9.8 * dt * dt;
    }
    this.line[0].set(x, y, z);
    for (let pass = 0; pass < 2; pass += 1) {
      this.hold();
      for (let i = 0; i < JOINTS; i += 1) {
        const at = this.line[i];
        const rest = max(this.floor(i, at), level - this.girth) + this.thick(i) * 0.9;
        if (at.y > rest) continue;
        at.y = rest;
        this.was[i].lerp(at, 0.6);
      }
    }
  }

  /* ------------------------------- Live ----------------------------- */

  /** Poses it. False when it is nowhere to be seen. */
  live(now: Moment, quiet: boolean): boolean {
    const { time, level, hour, person, seconds, hunted, ripples, call } = now;
    const { kind } = this.def;
    const mode = hunted?.mode ?? 'calm';
    if (mode === 'gone') {
      this.last = -99;
      return false;
    }
    const body = this.body ?? this.build();
    const step = time - this.last;
    const fresh = step > 1 || step < 0;
    const dt = clamp(step, 0.001, 0.05);
    this.last = time;
    const began = mode !== this.mode;
    this.mode = mode;
    const bit = hunted ? clamp((seconds - hunted.biteAt) / 0.5, 0, 1) : 1;
    const strikes = mode === 'charge' && (kind === 'viper' || kind === 'coral');
    this.clear();
    if (began && !fresh) this.trail = this.line.map((at) => at.clone());

    /* What it looks at. */
    const at = this.root.position;
    const [dx, dz] = person ? [person.x - at.x, person.z - at.z] : [0, 1];
    const away = person ? hypot(dx, dz) : 99;
    const minds = person && (mode === 'stalk' || mode === 'speak' || strikes || (mode === 'calm' && away < 9 && kind !== 'coral'));
    const toward = minds ? Math.atan2(dx, dz) : this.facing + drift(time * 0.13, this.seed) * 0.004;
    const turns = kind === 'boa' || this.coiled > 0.5;
    if (turns) this.facing += turnTo(this.facing, toward) * (1 - Math.exp(-dt * (strikes ? 20 : minds ? 2.5 : 1)));

    let rate = 9;
    let moved = 0;
    const settled = mode === 'calm' || mode === 'stalk' || mode === 'speak' || strikes;
    if (kind === 'boa' && settled) {
      const want = hunted && mode === 'stalk' ? hangsFrom(lairOf(this.def.id) ?? this.nowhere()).y - hunted.y : BOA.hangs + 0.12 * sin(time * 0.23 + this.seed);
      this.hung += clamp(want - this.hung, -0.6 * dt, 1.2 * dt);
      this.hang(time);
      rate = 5;
    } else if (mode === 'hold' && hunted) {
      const squeeze = Math.sin(PI * bit);
      const strain = Math.exp(-max(0, seconds - hunted.hurtAt) * 5);
      const feet = hunted.y - 1.1 + (level - groundHeight(hunted.x, hunted.z) > 1.3 ? 0.9 : 0);
      this.bind(hunted, feet, squeeze - strain, (hunted.nerve ?? 1), time);
      rate = lerp(5, 14, smooth(0, 0.8, seconds - hunted.since));
      this.coiled = 0;
    } else if (hunted && (mode === 'drop' || mode === 'down')) {
      if (began || fresh) this.was.forEach((was, i) => was.copy(this.line[i]));
      if (fresh) this.line.forEach((point, i) => point.set(hunted.x + sin(i * 0.2) * 0.2, hunted.y + 0.1, hunted.z + i * this.gap * 0.8));
      this.fall(hunted.x, hunted.y, hunted.z, level, dt);
      this.rolled += ((mode === 'down' ? 2.5 : 0) - this.rolled) * min(1, dt * 2);
      rate = 0;
    } else if (kind === 'viper' || (kind === 'coral' && mode !== 'calm' && settled) || (kind === 'anaconda' && mode === 'calm' && !this.swims(level))) {
      if (mode === 'flee' && hunted) moved = this.goes(hunted, level, fresh);
      else {
        const night = hour > 18.6 || hour < 5.4;
        const hunts = kind === 'viper' && night && mode === 'calm' && now_and_then(time + this.seed * 31, 90, 55) > 0.4;
        this.coiled = clamp(this.coiled + (hunts ? -dt : dt) * 0.8, 0, 1);
        if (kind === 'anaconda') {
          this.bank ??= mudbank(this.def.x, this.def.z, level);
          this.centre.set(this.bank.x, 0, this.bank.z);
        } else if (mode === 'calm') {
          const route = this.route(level);
          if (hunts && this.coiled < 0.2) this.walked += dt * 0.16;
          const spot = route?.at(this.walked);
          if (spot && (fresh || hunts)) this.centre.set(spot.x, 0, spot.z);
        } else if (began && hunted && (fresh || kind === 'coral')) this.centre.set(hunted.x, 0, hunted.z);
        const route = hunts ? this.route(level) : null;
        if (route && this.coiled < 0.5) this.patrol(route, level, 1);
        else {
          const shot = strikes ? smooth(0, 0.22, bit) * smooth(1, 0.35, bit) : 0;
          const range = clamp(away - 0.25, 0.1, kind === 'viper' ? 0.62 : 0.2);
          this.coil(level, mode === 'stalk' || strikes ? 1 : mode === 'speak' ? 0.6 : 0, shot * range, kind === 'coral' && !strikes ? 1 : 0);
        }
        rate = strikes ? 34 : kind === 'anaconda' ? 2 : mode === 'calm' ? 2.5 : 5;
      }
    } else if (hunted && mode !== 'calm' && mode !== 'speak') moved = this.goes(hunted, level, fresh);
    else if (mode !== 'speak') {
      // On its round: a while of going, and a while of lying still.
      const route = this.route(level);
      if (!route) return false;
      const going = kind === 'coral' ? smooth(-0.1, 0.35, drift(time * 0.22, this.seed)) * 0.13 : 0.28 + 0.34 * smooth(-0.5, 0.4, drift(time * 0.1, this.seed));
      moved = going * dt;
      this.walked += moved;
      this.coiled = 0;
      this.patrol(route, level, 1);
      rate = 7;
    } else rate = 0;
    this.gone += moved;

    const jump = this.line[0].distanceTo(this.goal[0]);
    if (rate > 0) {
      if (fresh || jump > 8) this.line.forEach((point, i) => point.copy(this.goal[i]));
      else this.ease(rate, dt);
      this.rolled *= 1 - min(1, dt * 3);
    }
    // The tip of a lancehead's tail, going too fast to see.
    if (kind === 'viper' && mode === 'stalk') {
      for (let i = JOINTS - 8; i < JOINTS; i += 1) {
        const k = (i - JOINTS + 9) / 8;
        this.line[i].x += sin(time * 83 + i) * 0.006 * k;
        this.line[i].z += cos(time * 97 + i) * 0.006 * k;
        this.line[i].y += 0.0025 * k * k * 4;
      }
    }

    const afloat = kind === 'anaconda' && level - groundHeight(this.line[0].x, this.line[0].z) > 0.3;
    if (afloat && mode !== 'hold') {
      this.bell += moved + dt * 0.1;
      if (this.bell > 0.55) {
        this.bell = 0;
        ripples.add(this.line[0].x, this.line[0].z, time, 1.1 + min(1.6, (moved / dt) * 0.4), 2.2);
        const mid = this.line[Math.floor(JOINTS * 0.5)];
        ripples.add(mid.x, mid.z, time, 0.9, 1.8);
      }
    }
    // Now and then one that has something to say can be heard saying it to nobody.
    if (!quiet && mode === 'calm' && away < 11) {
      const turn = Math.floor((time + this.seed * 11) / 19);
      if (turn !== this.heard) {
        if (this.heard >= 0) call('snake_whisper', at);
        this.heard = turn;
      }
    }

    this.draw(body, afloat, mode, strikes ? Math.sin(PI * clamp(bit * 1.6, 0, 1)) : mode === 'hold' ? 0.25 : 0, time);
    return true;
  }

  private heard = -1;

  private nowhere(): never {
    throw new Error(`${this.def.id} has no bough`);
  }

  /** Where the sim has taken it, and how far that was. */
  private goes(hunted: AnimalRecord, level: number, fresh: boolean): number {
    const first = this.trail[0];
    if (fresh || this.trail.length < 2) {
      this.trail = Array.from({ length: JOINTS }, (_, i) => new THREE.Vector3(hunted.x - sin(hunted.yaw) * i * this.gap, hunted.y, hunted.z - cos(hunted.yaw) * i * this.gap));
      this.reached = { x: hunted.x, z: hunted.z };
    }
    const moved = first && !fresh ? min(0.4, hypot(hunted.x - this.reached.x, hunted.z - this.reached.z)) : 0;
    this.reached = { x: hunted.x, z: hunted.z };
    this.coiled = 0;
    this.facing = hunted.yaw;
    // Up in a tree it goes along the wood, and does not wind about.
    const wave = hunted.y - groundHeight(hunted.x, hunted.z) > 1.5 && hunted.y > level + 1 ? 0 : 1;
    this.follow(hunted.x, hunted.y, hunted.z, hunted.yaw, level, wave);
    return moved;
  }

  private reached = { x: 0, z: 0 };

  /** Its round, while there is one. An anaconda's goes only where the water is deep enough, so it is looked for again as the river comes up. */
  private route(level: number): Route | null {
    const { kind, x, z, range } = this.def;
    const step = kind === 'anaconda' ? Math.floor(level / 0.2) : 0;
    if (!this.routes.has(step)) this.routes.set(step, kind === 'anaconda' ? waterRoute(x, z, range, this.seed, level - 0.05, 0.55) : landRoute(x, z, range * 0.5, this.seed, 0.25));
    const route = this.routes.get(step) ?? null;
    return route && route.length > 24 || kind !== 'anaconda' ? route : null;
  }

  private swims(level: number): boolean {
    return this.route(level) !== null;
  }

  /* ------------------------------- Skin ----------------------------- */

  private draw(body: THREE.Mesh, afloat: boolean, mode: string, gape: number, time: number): void {
    const { line, spine, back } = this;
    const { kind } = this.def;
    const origin = line[0];
    this.root.position.copy(origin);
    const position = body.geometry.attributes.position as THREE.BufferAttribute;
    const normal = body.geometry.attributes.normal as THREE.BufferAttribute;
    const [out, flat] = [position.array as Float32Array, normal.array as Float32Array];
    const [tangent, across, over] = [TMP[0], TMP[1], TMP[2]];
    const breath = 1 + 0.035 * sin(time * 1.1 + this.seed);
    let k = 0;
    for (let i = 0; i < JOINTS; i += 1) {
      tangent.copy(line[max(0, i - 1)]).sub(line[min(JOINTS - 1, i + 1)]).normalize();
      // Its back turns the way it should, but no more sharply than a body can twist.
      over.copy(back[i]).addScaledVector(tangent, -back[i].dot(tangent));
      if (i > 0) over.addScaledVector(spine[i - 1], 0.9);
      else over.addScaledVector(spine[0], 0.4);
      over.addScaledVector(tangent, -over.dot(tangent));
      if (over.lengthSq() < 1e-6) over.set(tangent.z, 0, -tangent.x);
      over.normalize();
      spine[i].copy(over);
      across.crossVectors(over, tangent);
      const share = i / (JOINTS - 1);
      const r = this.thick(i) * (1 + (breath - 1) * smooth(0.1, 0.3, share) * smooth(0.8, 0.5, share));
      const [cx, cy, cz] = [line[i].x - origin.x, line[i].y - origin.y, line[i].z - origin.z];
      for (let j = 0; j <= SIDES; j += 1) {
        const a = (j / SIDES - 0.5) * TURN + this.rolled;
        const [s, c] = [sin(a), cos(a)];
        const [nx, ny, nz] = [across.x * s + over.x * c, across.y * s + over.y * c, across.z * s + over.z * c];
        // Broader than it is high.
        const h = r * (1 - 0.1 * c * c);
        out[k] = cx + nx * h;
        out[k + 1] = cy + ny * h;
        out[k + 2] = cz + nz * h;
        flat[k] = nx;
        flat[k + 1] = ny;
        flat[k + 2] = nz;
        k += 3;
      }
    }
    position.needsUpdate = true;
    normal.needsUpdate = true;

    /* The head goes on from the neck, and levels itself. */
    tangent.copy(line[0]).sub(line[2]).normalize();
    if (mode !== 'down' && mode !== 'drop') {
      const [fx, fz] = [sin(this.facing), cos(this.facing)];
      const looks = kind === 'boa' || this.coiled > 0.5 ? 0.75 : 0;
      tangent.lerp(over.set(fx, kind === 'boa' && mode === 'stalk' ? -0.9 : afloat ? 0.12 : -0.08, fz), looks || 0.15).normalize();
    }
    over.copy(mode === 'down' ? spine[0] : UP).addScaledVector(tangent, -tangent.y * (mode === 'down' ? 0 : 1));
    if (over.lengthSq() < 0.01) over.copy(spine[0]);
    over.addScaledVector(tangent, -over.dot(tangent)).normalize();
    across.crossVectors(over, tangent);
    this.head.quaternion.setFromRotationMatrix(BASIS.makeBasis(across, over, tangent));
    this.head.position.copy(tangent).multiplyScalar(-this.head.scale.z * 0.1);
    this.yaw = Math.atan2(tangent.x, tangent.z);
    this.jaw.rotation.x = gape * 1.1;
    this.jaw.position.y = -gape * 0.02;
    if (this.tongue) {
      const every = mode === 'speak' ? 1.3 : 3.4;
      const t = (time + this.seed * 3) % every;
      const flick = mode === 'down' ? 0 : smooth(0, 0.08, t) * smooth(0.62, 0.5, t);
      this.tongue.visible = flick > 0.02;
      this.tongue.scale.set(1, 1, max(0.02, flick));
      this.tongue.rotation.x = 0.55 * sin(t * 26) * flick;
    }
  }
}

const TMP = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
const BASIS = new THREE.Matrix4();

export interface Snakes {
  /** `now` is the same for all of them but for what the sim says of each. */
  update(state: GameState, now: Moment, eye: THREE.Vector3, shaded: number): void;
  sightings(x: number, z: number): Sighting[];
}

export function createSnakes(scene: THREE.Scene): Snakes {
  const all = SNAKES.map((def, i) => {
    const serpent = new Serpent(def, 1 + chance(i * 3.3) * 5 + i * 0.37);
    scene.add(serpent.root);
    return { def, serpent };
  });
  return {
    update(state, now, eye, shaded) {
      for (const { def, serpent } of all) {
        const { root } = serpent;
        const record = state.combat.animals[def.id];
        now.hunted = record && record.mode !== 'calm' ? record : null;
        const at = now.hunted ?? root.position;
        const away = hypot(at.x - eye.x, at.z - eye.z);
        const size = def.id === MOTHER.id ? 1.3 : 1;
        // Its round may have taken it some way from where it was last seen.
        root.visible = away < SEEN[def.kind] * size + (root.visible ? 2 : 0) && serpent.live(now, (state.flags[`snake.quiet_${def.id}`] ?? 0) > state.clock.hours || (state.flags['snake.feud'] ?? 0) > state.clock.hours);
        if (root.visible) serpent.shadow = away < shaded * 0.7;
      }
      now.hunted = null;
    },
    sightings: (x, z) => all.flatMap(({ def, serpent: { root, yaw } }) => {
      const at = root.position;
      return root.visible && hypot(at.x - x, at.z - z) < NOTED ? [{ id: def.id, species: def.kind, x: at.x, y: at.y, z: at.z, yaw }] : [];
    }),
  };
}
