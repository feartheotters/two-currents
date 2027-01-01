/* ================================================================== */
/*  Waves that are really there. The river round the player is a grid  */
/*  of heights on the graphics chip. Whatever moves through it pushes  */
/*  water aside, and each cell then follows its neighbours, so wakes   */
/*  spread, cross, and die away by themselves. The same grid bends the */
/*  sun's light onto the bed.                                          */
/*                                                                     */
/*  Studied from "realistic-water" in wobble-fx by dxu (MIT). The      */
/*  light on the bed is the two-pass method of "Fast Real-Time         */
/*  Caustics from Height Fields", Cem Yuksel and John Keyser, 2009.    */
/* ================================================================== */

import * as THREE from 'three';
import { beamAt, HULL, onHull } from '../sim/boating';
import { groundHeight } from '../sim/terrain';
import type { GameState } from '../sim/types';
import type { Quality } from './quality';

/** Waves move this fast, in metres a second, and are worked out this many times a second. */
export const WAVES = { speed: 1.15, rate: 60 } as const;
/** No more than this many steps in one frame: after a hitch the water simply waits. */
const MOST_STEPS = 3;
/** Pushes in one frame. What comes after that is left out. */
const MOST_PUSHES = 64;
/** Metres in one frame that count as a leap, not a movement. */
const LEAP = 1.5;
/** How deep below flat water the light is gathered. The river stretches it for other depths. */
export const LIGHT_DEPTH = 0.6;
/** Light goes this much slower through water than through air. */
const BEND = 1.333;

/** Something that pushes water: from one place to another, this wide, and this far down. `foam` is the air it stirs in, 0 to 1. */
export interface Push {
  x0: number;
  z0: number;
  x1: number;
  z1: number;
  radius: number;
  /** Metres. What it displaces moves with it, so nothing happens while it lies still. */
  deep: number;
  foam: number;
  /** A drop falls in at one place: a hole with a rim round it, as much up as down. */
  drop: boolean;
}

/** Parts of a body or a hull that push water on their own. */
interface Part {
  id: string;
  x: number;
  z: number;
  radius: number;
  deep: number;
  speed: number;
}

/** What of the people and canoes is in the water, and how wide it is there. */
export function partsIn(state: GameState, level: number, near: (x: number, z: number) => boolean): Part[] {
  const parts: Part[] = [];
  for (const [id, { body }] of Object.entries(state.agents)) {
    if (body.canoeId || !near(body.x, body.z)) continue;
    const speed = Math.hypot(body.vx, body.vz);
    const [fx, fz] = [Math.sin(body.yaw), Math.cos(body.yaw)];
    if (body.mode === 'swim') {
      // Lying in the water: shoulders, hips, feet.
      [[0.45, 0.3, 0.04], [-0.05, 0.28, 0.026], [-0.65, 0.2, 0.015]].forEach(([ahead, radius, deep], i) => parts.push({ id: `${id}${i}`, x: body.x + fx * ahead, z: body.z + fz * ahead, radius, deep, speed }));
    } else if (body.mode === 'foot') {
      const under = level - body.y;
      if (under < 0.03 || under > 1.9) continue;
      // Two legs, or the whole trunk from the hips down.
      const wide = 0.15 + 0.12 * THREE.MathUtils.smoothstep(under, 0.6, 1);
      parts.push({ id, x: body.x, z: body.z, radius: wide, deep: Math.min(0.06, under * 0.3), speed });
    }
  }
  for (const [id, canoe] of Object.entries(state.canoes)) {
    if (!near(canoe.x, canoe.z) || groundHeight(canoe.x, canoe.z) > level - HULL.sunk * 0.5) continue;
    for (let i = 0; i < 7; i += 1) {
      const u = (i / 6) * 1.84 - 0.92;
      const at = onHull(canoe, 0, u * HULL.half);
      parts.push({ id: `${id}${i}`, ...at, radius: Math.max(0.16, beamAt(u) * 0.95), deep: HULL.sunk * (0.55 + 0.45 * beamAt(u) / 0.45), speed: 0 });
    }
  }
  return parts;
}

/** Turns where things are into how they have moved. */
export class Movers {
  private was = new Map<string, { x: number; z: number }>();

  since(parts: Part[], dt: number): Push[] {
    const now = new Map<string, { x: number; z: number }>();
    const pushes: Push[] = [];
    for (const { id, x, z, radius, deep } of parts) {
      const before = this.was.get(id);
      const gone = before ? Math.hypot(x - before.x, z - before.z) : 0;
      // Less than this cannot be told from rounding. Wait until it adds up.
      const still = before && gone < 0.002;
      now.set(id, still ? before : { x, z });
      if (!before || still || gone > LEAP) continue;
      const speed = gone / Math.max(dt, 0.004);
      pushes.push({ x0: before.x, z0: before.z, x1: x, z1: z, radius, deep, foam: 0.05 * THREE.MathUtils.smoothstep(speed, 1, 2.6), drop: false });
    }
    this.was = now;
    return pushes;
  }
}

/* ------------------------------- Shaders --------------------------- */

const FLAT = 'void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }';

/** Lays every push on the grid at once, each as a square with the push in it. */
const PUSH_VERTEX = /* glsl */ `
  attribute vec4 path; attribute vec4 what;
  uniform vec2 corner; uniform float span;
  varying vec2 vAt; varying vec4 vPath; varying vec4 vWhat;
  void main() {
    float reach = what.x * (what.w > 0.5 ? 2.2 : 1.0);
    vec2 low = min(path.xy, path.zw) - reach; vec2 high = max(path.xy, path.zw) + reach;
    vAt = mix(low, high, position.xy * 0.5 + 0.5);
    vPath = path; vWhat = what;
    gl_Position = vec4((vAt - corner) / span * 2.0 - 1.0, 0.0, 1.0);
  }
`;
const PUSH_FRAGMENT = /* glsl */ `
  varying vec2 vAt; varying vec4 vPath; varying vec4 vWhat;
  float bowl(vec2 from) { float u = max(0.0, 1.0 - dot(from, from) / (vWhat.x * vWhat.x)); return u * u; }
  void main() {
    float there = bowl(vAt - vPath.zw);
    if (vWhat.w > 0.5) {
      float r = length(vAt - vPath.zw) / vWhat.x;
      // A hole, and the water from it in a rim round it.
      float rim = exp(-(r - 1.25) * (r - 1.25) * 9.0) * step(r, 2.2);
      gl_FragColor = vec4(vWhat.y * (0.235 * rim - there), 0.0, vWhat.z * max(there, rim * 0.6), 0.0);
      return;
    }
    gl_FragColor = vec4(vWhat.y * (bowl(vAt - vPath.xy) - there), 0.0, vWhat.z * there, 0.0);
  }
`;

/** R height, G speed up or down, B air in the water. */
const STEP = /* glsl */ `
  uniform sampler2D state; uniform sampler2D landMap;
  uniform ivec2 moved; uniform vec2 corner; uniform float cell; uniform float pull; uniform float level; uniform float landSpan;
  vec3 at(ivec2 p) {
    ivec2 side = textureSize(state, 0);
    return any(lessThan(p, ivec2(0))) || any(greaterThanEqual(p, side)) ? vec3(0.0) : texelFetch(state, p, 0).rgb;
  }
  void main() {
    // The grid goes with the player a whole cell at a time.
    ivec2 here = ivec2(gl_FragCoord.xy); ivec2 p = here + moved;
    vec3 was = at(p);
    vec3 e = at(p + ivec2(1, 0)); vec3 w = at(p - ivec2(1, 0)); vec3 n = at(p + ivec2(0, 1)); vec3 s = at(p - ivec2(0, 1));
    float corners = at(p + ivec2(1, 1)).r + at(p + ivec2(-1, 1)).r + at(p + ivec2(1, -1)).r + at(p + ivec2(-1, -1)).r;
    float bulge = (4.0 * (e.r + w.r + n.r + s.r) + corners - 20.0 * was.r) / 6.0;
    float depth = level - texture2D(landMap, (corner + gl_FragCoord.xy * cell) / landSpan).r;
    // Waves run out on the bank, and quietly at the edge of the grid.
    vec2 in_ = min(gl_FragCoord.xy, vec2(textureSize(state, 0)) - gl_FragCoord.xy);
    float keep = (0.55 + 0.45 * smoothstep(-0.05, 0.25, depth)) * smoothstep(0.0, 14.0, min(in_.x, in_.y));
    float speed = (was.g + pull * bulge) * mix(0.8, 0.9945, keep);
    float height = (was.r + speed) * mix(0.9, 0.9972, keep);
    float air_ = mix(was.b, (e.b + w.b + n.b + s.b) * 0.25, 0.06) * 0.984 - 0.0002;
    gl_FragColor = vec4(clamp(height, -0.3, 0.3), clamp(speed, -0.1, 0.1), clamp(air_, 0.0, 1.0), 0.0);
  }
`;

/** What the river reads: height, lean along x and z, air. */
const SHAPE = /* glsl */ `
  uniform sampler2D state; uniform float cell;
  float high(ivec2 p) { float h = texelFetch(state, clamp(p, ivec2(0), textureSize(state, 0) - 1), 0).r; return h / (1.0 + 3.0 * abs(h)); }
  void main() {
    ivec2 p = ivec2(gl_FragCoord.xy);
    gl_FragColor = vec4(high(p), (high(p + ivec2(1, 0)) - high(p - ivec2(1, 0))) / (2.0 * cell), (high(p + ivec2(0, 1)) - high(p - ivec2(0, 1))) / (2.0 * cell), texelFetch(state, p, 0).b);
  }
`;

/** First pass over the light: along x, one sum for each of seven rows it may land in. */
const LIGHT_X = /* glsl */ `
  uniform sampler2D shape; uniform vec3 sunRay; uniform vec2 slant; uniform float cell;
  layout(location = 0) out vec4 behind; layout(location = 1) out vec4 ahead;
  vec2 aside(ivec2 p) {
    vec4 wave = texelFetch(shape, clamp(p, ivec2(0), textureSize(shape, 0) - 1), 0);
    vec3 ray = refract(sunRay, normalize(vec3(-wave.g, 1.0, -wave.b)), ${(1 / BEND).toFixed(5)});
    return (ray.xz / -ray.y - slant) * (${LIGHT_DEPTH.toFixed(2)} + wave.r) / cell;
  }
  void main() {
    behind = vec4(0.0); ahead = vec4(0.0);
    for (int i = -3; i <= 3; i++) {
      vec2 gone = aside(ivec2(gl_FragCoord.xy) + ivec2(i, 0));
      float share = max(0.0, 1.0 - abs(float(i) + gone.x));
      behind += share * max(vec4(0.0), 1.0 - abs(vec4(-3.0, -2.0, -1.0, 0.0) - gone.y));
      ahead.rgb += share * max(vec3(0.0), 1.0 - abs(vec3(1.0, 2.0, 3.0) - gone.y));
    }
  }
`;
/** Second pass: gathers those sums along z. 1 is the light under flat water. */
const LIGHT_Z = /* glsl */ `
  uniform sampler2D behind; uniform sampler2D ahead;
  out vec4 light;
  vec4 row(sampler2D sums, int z) { return texelFetch(sums, clamp(ivec2(gl_FragCoord.xy) + ivec2(0, z), ivec2(0), textureSize(sums, 0) - 1), 0); }
  void main() {
    light = vec4(row(behind, 3).r + row(behind, 2).g + row(behind, 1).b + row(behind, 0).a + row(ahead, -1).r + row(ahead, -2).g + row(ahead, -3).b, 0.0, 0.0, 1.0);
  }
`;

/* -------------------------------- The field ------------------------ */

/** What the river's own shader needs. Shared, so the river always reads the newest. */
export type WaveUniforms = Record<'waveShape' | 'waveLight' | 'waveCorner' | 'waveSpan' | 'sunSlant', THREE.IUniform>;

/** Metres that light goes sideways for each metre it sinks under flat water. */
export function slantOf(sunDir: THREE.Vector3, into = new THREE.Vector2()): THREE.Vector2 {
  const across = Math.hypot(sunDir.x, sunDir.z) / BEND;
  return into.set(-sunDir.x, -sunDir.z).setLength(across / Math.sqrt(1 - across * across));
}

/** The grid's north-west corner in whole cells, with the player in the middle. */
export const cornerFor = (x: number, cells: number, cell: number): number => Math.round(x / cell) - cells / 2;

export class WaveField {
  readonly uniforms: WaveUniforms = {
    waveShape: { value: null },
    waveLight: { value: null },
    waveCorner: { value: new THREE.Vector2(1e6, 1e6) },
    waveSpan: { value: 1 },
    sunSlant: { value: new THREE.Vector2() },
  };
  private readonly renderer: THREE.WebGLRenderer;
  /** Some old chips cannot draw into pictures of half floats. They keep the drawn rings (ripples.ts). */
  private readonly able: boolean;
  private cells = 0;
  private cell = 1;
  private states: THREE.WebGLRenderTarget[] = [];
  private shape: THREE.WebGLRenderTarget | null = null;
  private sums: THREE.WebGLRenderTarget | null = null;
  private light: THREE.WebGLRenderTarget | null = null;
  private readonly flat = new THREE.Camera();
  private readonly sheet = new THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>(new THREE.PlaneGeometry(2, 2));
  private readonly pushes: THREE.InstancedMesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private readonly path = new THREE.InstancedBufferAttribute(new Float32Array(MOST_PUSHES * 4), 4);
  private readonly what = new THREE.InstancedBufferAttribute(new Float32Array(MOST_PUSHES * 4), 4);
  private readonly step: THREE.ShaderMaterial;
  private readonly form: THREE.ShaderMaterial;
  private readonly lightX: THREE.ShaderMaterial;
  private readonly lightZ: THREE.ShaderMaterial;
  private readonly corner = new THREE.Vector2(NaN, NaN);
  private readonly movers = new Movers();
  private drops: Array<{ x: number; z: number; size: number; wait: number }> = [];
  private owed = 0;
  /** Seconds since anything last stirred the water. Once it is flat again there is nothing to work out. */
  private quiet = Infinity;
  private blank = true;
  /** Draw calls made for the last frame. */
  calls = 0;

  constructor(renderer: THREE.WebGLRenderer, landMap: THREE.Texture, landSpan: number) {
    this.renderer = renderer;
    this.able = renderer.extensions.has('EXT_color_buffer_float') || renderer.extensions.has('EXT_color_buffer_half_float');
    const pass = (fragmentShader: string, uniforms: Record<string, THREE.IUniform>, glsl3 = false) => new THREE.ShaderMaterial({ vertexShader: FLAT, fragmentShader, uniforms, glslVersion: glsl3 ? THREE.GLSL3 : null, depthTest: false, depthWrite: false, toneMapped: false });
    this.step = pass(STEP, { state: { value: null }, landMap: { value: landMap }, landSpan: { value: landSpan }, moved: { value: new THREE.Vector2() }, corner: this.uniforms.waveCorner, cell: { value: 1 }, pull: { value: 0 }, level: { value: 0 } });
    this.form = pass(SHAPE, { state: { value: null }, cell: this.step.uniforms.cell });
    this.lightX = pass(LIGHT_X, { shape: { value: null }, sunRay: { value: new THREE.Vector3(0, -1, 0) }, slant: this.uniforms.sunSlant, cell: this.step.uniforms.cell }, true);
    this.lightZ = pass(LIGHT_Z, { behind: { value: null }, ahead: { value: null } }, true);
    const square = new THREE.PlaneGeometry(2, 2);
    for (const [name, values] of [['path', this.path], ['what', this.what]] as const) square.setAttribute(name, values.setUsage(THREE.DynamicDrawUsage));
    this.pushes = new THREE.InstancedMesh(square, new THREE.ShaderMaterial({ vertexShader: PUSH_VERTEX, fragmentShader: PUSH_FRAGMENT, uniforms: { corner: this.uniforms.waveCorner, span: this.uniforms.waveSpan }, depthTest: false, depthWrite: false, toneMapped: false, transparent: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, side: THREE.DoubleSide }), MOST_PUSHES);
    for (const mesh of [this.sheet, this.pushes]) mesh.frustumCulled = false;
  }

  setQuality({ waves }: Quality): void {
    if (!this.able || (waves.cells === this.cells && waves.cell === this.cell)) return;
    this.dispose();
    [this.cells, this.cell] = [waves.cells, waves.cell];
    const picture = (options: THREE.RenderTargetOptions) => new THREE.WebGLRenderTarget(this.cells, this.cells, { type: THREE.HalfFloatType, depthBuffer: false, generateMipmaps: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, ...options });
    this.states = [picture({}), picture({})];
    this.shape = picture({});
    this.sums = picture({ count: 2, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
    this.light = picture({});
    this.uniforms.waveShape.value = this.shape.texture;
    this.uniforms.waveLight.value = this.light.texture;
    this.uniforms.waveSpan.value = this.cells * this.cell;
    this.step.uniforms.cell.value = this.cell;
    this.step.uniforms.pull.value = (WAVES.speed / WAVES.rate / this.cell) ** 2;
    this.corner.set(NaN, NaN);
  }

  /** Whether waves from here would be worked out. If not, draw a ring. */
  covers(x: number, z: number): boolean {
    const from = this.uniforms.waveCorner.value as THREE.Vector2;
    const span = this.cells * this.cell;
    const edge = Math.min(x - from.x, z - from.y, from.x + span - x, from.y + span - z);
    return this.states.length > 0 && edge > 1.5;
  }

  /** Something breaks the surface. `size` is how wide a ring it used to draw, in metres: 1 is a fish, 3 a dolphin. */
  drop(x: number, z: number, size: number, wait = 0): void {
    if (this.drops.length < MOST_PUSHES) this.drops.push({ x, z, size, wait });
  }

  private draw(material: THREE.ShaderMaterial, into: THREE.WebGLRenderTarget): void {
    this.sheet.material = material;
    this.renderer.setRenderTarget(into);
    this.renderer.render(this.sheet, this.flat);
    this.calls += 1;
  }

  private lay(pushes: Push[]): void {
    pushes.slice(0, MOST_PUSHES).forEach(({ x0, z0, x1, z1, radius, deep, foam, drop }, i) => {
      this.path.setXYZW(i, x0, z0, x1, z1);
      // Nothing can be narrower than the grid can hold.
      this.what.setXYZW(i, Math.max(radius, this.cell * 2), deep, foam, drop ? 1 : 0);
    });
    this.pushes.count = Math.min(MOST_PUSHES, pushes.length);
    this.path.needsUpdate = this.what.needsUpdate = true;
    const { renderer } = this;
    const { autoClear } = renderer;
    renderer.autoClear = false;
    renderer.setRenderTarget(this.states[0]);
    renderer.render(this.pushes, this.flat);
    renderer.autoClear = autoClear;
    this.calls += 1;
  }

  /** Call once a frame, before the world is drawn. */
  update(state: GameState, level: number, sunDir: THREE.Vector3, focus: { x: number; z: number }, dt: number): void {
    this.calls = 0;
    const { shape, sums, light, cell, cells, renderer, corner } = this;
    if (!shape || !sums || !light) return;
    const [i, j] = [cornerFor(focus.x, cells, cell), cornerFor(focus.z, cells, cell)];
    const moved = this.step.uniforms.moved.value as THREE.Vector2;
    const leapt = !(Math.hypot(i - corner.x, j - corner.y) < cells / 2);
    moved.set(leapt ? 1e4 : i - corner.x, leapt ? 1e4 : j - corner.y);
    (this.uniforms.waveCorner.value as THREE.Vector2).set(i * cell, j * cell);

    this.owed = Math.min(MOST_STEPS, this.owed + dt * WAVES.rate);
    const steps = Math.floor(this.owed + 1e-6);
    this.owed -= steps;
    const pushes = this.movers.since(partsIn(state, level, (x, z) => this.covers(x, z)), dt);
    for (const one of this.drops) one.wait -= dt;
    for (const { x, z, size } of this.drops.filter(({ wait }) => wait <= 0)) if (this.covers(x, z)) pushes.push({ x0: x, z0: z, x1: x, z1: z, radius: 0.09 + size * 0.085, deep: 0.03 * size * (1 + 0.5 * Math.max(0, size - 1)), foam: size > 1.5 ? Math.min(1, (size - 1.1) * 1.1) : 0, drop: true });
    this.drops = this.drops.filter(({ wait }) => wait > 0);
    this.quiet = pushes.length > 0 ? 0 : this.quiet + dt;
    corner.set(i, j);
    // Flat water stays flat, wherever the grid goes. The first pass after a leap wipes it clean.
    if (this.quiet > 12 && this.blank) return;
    this.blank = this.quiet > 12;

    const before = renderer.getRenderTarget();
    this.step.uniforms.level.value = level;
    (this.lightX.uniforms.sunRay.value as THREE.Vector3).copy(sunDir).negate();
    slantOf(sunDir, this.uniforms.sunSlant.value as THREE.Vector2);
    if (this.blank) moved.set(1e4, 1e4);
    // A frame too short for a step still has to follow the player.
    const passes = steps === 0 && (moved.x !== 0 || moved.y !== 0) ? 1 : steps;
    for (let n = 0; n < passes; n += 1) {
      this.step.uniforms.state.value = this.states[0].texture;
      this.draw(this.step, this.states[1]);
      this.states.reverse();
      moved.set(0, 0);
    }
    if (pushes.length > 0) this.lay(pushes);
    this.form.uniforms.state.value = this.states[0].texture;
    this.draw(this.form, shape);
    this.lightX.uniforms.shape.value = shape.texture;
    this.draw(this.lightX, sums);
    [this.lightZ.uniforms.behind.value, this.lightZ.uniforms.ahead.value] = sums.textures;
    this.draw(this.lightZ, light);
    renderer.setRenderTarget(before);
  }

  dispose(): void {
    for (const picture of [...this.states, this.shape, this.sums, this.light]) picture?.dispose();
    this.states = [];
  }
}
