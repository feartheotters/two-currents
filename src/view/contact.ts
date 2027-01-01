/* ================================================================== */
/*  What the camera adds, for High: contact shadows, shafts of sun     */
/*  between the trees, and light that spills round what is bright.     */
/*                                                                     */
/*  Contact shadows. Where two things meet, less of the sky  */
/*  gets in, so feet, pots and posts sit on the ground and not above   */
/*  it. The world is drawn into a picture that keeps its depths; from  */
/*  those, at half size, each dot looks round itself for things that   */
/*  stand in its light. The result is smoothed and laid over the       */
/*  picture on its way to the screen.                                  */
/*                                                                     */
/*  Shafts share those passes. Along each line of sight the shadow map */
/*  of the sun, which is there already, tells which air is lit.        */
/* ================================================================== */

import * as THREE from 'three';
import { DROP } from './curve';
import type { Sky } from './sky';
import type { Quality } from './quality';

const VERTEX = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';

/** Where a dot is, seen from the camera, from its depth. */
const PLACE = /* glsl */ `
  uniform sampler2D depths; uniform mat4 unproject; uniform vec2 dot_;
  varying vec2 vUv;
  float depthAt(vec2 uv) { return texture2D(depths, uv).r; }
  vec3 placeOf(vec2 uv, float depth) { vec4 p = unproject * vec4(vec3(uv, depth) * 2.0 - 1.0, 1.0); return p.xyz / p.w; }
  // A depth belongs to the middle of its dot. Read from anywhere else in it, level ground turns into steps.
  vec2 middle(vec2 uv) { return (floor(uv / dot_) + 0.5) * dot_; }
  vec3 place(vec2 uv) { vec2 at = middle(uv); return placeOf(at, depthAt(at)); }
`;

const LOOK = /* glsl */ `
  ${PLACE}
  uniform float reach; uniform float spread;
  uniform highp sampler2DShadow sunMap; uniform mat4 toSun; uniform vec3 sunSide;
  /** How much of the air along the line of sight the sun shines through. Near air counts most: what is far is behind haze already. */
  float sunlitAir(vec3 here, float jitter) {
    float far = length(here);
    vec3 way = here / far;
    far = min(far, AIR);
    vec4 from = toSun * vec4(0.0, 0.0, 0.0, 1.0);
    vec4 step_ = toSun * vec4(way * far / float(STEPS), 0.0);
    float lit = 0.0;
    for (int i = 0; i < STEPS; i++) {
      float t = float(i) + jitter;
      vec3 at = (from + step_ * t).xyz;
      vec2 out_ = abs(at.xy - 0.5);
      // Nothing is known of the shade past the map.
      float shone = max(out_.x, out_.y) > 0.49 ? 0.4 : texture(sunMap, vec3(at.xy, at.z - 0.001));
      lit += shone * exp(-t * far / (float(STEPS) * AIR * 0.6));
    }
    float side = max(0.0, dot(way, sunSide));
    return lit * far / (float(STEPS) * AIR) * (0.1 + 0.4 * side * side + 0.9 * pow(side, 10.0));
  }
  void main() {
    // At half size this lands on the corner of four dots. Lean to one of them.
    vec2 uv = middle(vUv - 0.25 * dot_);
    float depth = depthAt(uv);
    vec3 here = placeOf(uv, depth);
    float grain = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
    float air = sunlitAir(here, grain);
    // Too far off to see, or the sky.
    if (depth >= 1.0 || -here.z > FAR) { gl_FragColor = vec4(1.0, air, 0.0, 1.0); return; }
    // The way the surface faces. Of the dots on each side, take the one nearer in depth, so edges do not bend it.
    vec3 r = place(uv + vec2(dot_.x, 0.0)) - here; vec3 l = here - place(uv - vec2(dot_.x, 0.0));
    vec3 t = place(uv + vec2(0.0, dot_.y)) - here; vec3 b = here - place(uv - vec2(0.0, dot_.y));
    vec3 facing = normalize(cross(abs(r.z) < abs(l.z) ? r : l, abs(t.z) < abs(b.z) ? t : b));
    float turn = 6.2831853 * grain;
    // Never more than a sixth of the screen, however close.
    float size = min(reach * spread / -here.z, 0.16);
    float hidden = 0.0;
    for (int i = 0; i < SAMPLES; i++) {
      float share = (float(i) + 0.5) / float(SAMPLES);
      float angle = turn + float(i) * 2.399963;
      vec2 at = uv + vec2(cos(angle) * dot_.x / dot_.y, sin(angle)) * size * share * sqrt(share);
      vec3 other = place(at) - here;
      float far2 = dot(other, other);
      float near = max(0.0, 1.0 - far2 / (reach * reach));
      // Thin things, such as an ankle, fill little of the view. Right beside them they still have to tell.
      float touching = 1.0 + 3.0 * max(0.0, 1.0 - sqrt(far2) * 3.5);
      // What hardly rises above the surface, such as the hollow of a back or a fold, takes no light to speak of.
      hidden += touching * near * near * max(0.0, dot(other, facing) - 0.25 * sqrt(far2) - 0.008 + 0.002 * here.z) * 1.2 / (sqrt(far2) + 0.02);
    }
    gl_FragColor = vec4(clamp(1.0 - hidden * 9.0 / float(SAMPLES), 0.0, 1.0), air, 0.0, 1.0);
  }
`;

/** Smooths along one line, over the grain but not across edges. */
const SMOOTH = /* glsl */ `
  ${PLACE}
  uniform sampler2D shade; uniform vec2 along;
  void main() {
    vec2 uv = vUv - 0.25 * dot_;
    float here = place(uv).z;
    vec2 sum = vec2(0.0); float total = 0.0;
    for (int i = -4; i <= 4; i++) {
      vec2 at = vUv + along * float(i);
      float weight = exp(-float(i * i) * 0.12) / (1.0 + 90.0 * abs(place(at - 0.25 * dot_).z - here) / max(1.0, -here * 0.35));
      sum += texture2D(shade, at).rg * weight; total += weight;
    }
    gl_FragColor = vec4(sum / total, 0.0, 1.0);
  }
`;

/** What is bright enough to spill over in a lens, at a quarter of the size. */
const SPILL = /* glsl */ `
  uniform sampler2D picture; uniform vec2 dot_; varying vec2 vUv;
  void main() {
    vec3 sum = vec3(0.0);
    for (int i = 0; i < 4; i++) sum += texture2D(picture, vUv + (vec2(mod(float(i), 2.0), floor(float(i) / 2.0)) * 2.0 - 1.0) * dot_).rgb * 0.25;
    gl_FragColor = vec4(sum * smoothstep(0.8, 1.0, dot(sum, vec3(0.2126, 0.7152, 0.0722))), 1.0);
  }
`;

const LAY = /* glsl */ `
  ${PLACE}
  uniform sampler2D spill; uniform vec3 shaft; uniform float tick;
  /** Soft light round what is bright: near and strong, wide and faint. */
  vec3 spilled() {
    vec3 sum = vec3(0.0);
    for (int level_ = 1; level_ < 6; level_ += 2) {
      vec2 apart = dot_ * 4.0 * exp2(float(level_)) * 0.75;
      for (int i = 0; i < 4; i++) sum += textureLod(spill, vUv + (vec2(mod(float(i), 2.0), floor(float(i) / 2.0)) * 2.0 - 1.0) * apart, float(level_)).rgb;
    }
    return sum / 12.0;
  }
  uniform sampler2D picture; uniform sampler2D shade; uniform mat4 toWorld; uniform float level; uniform float strength;
  void main() {
    vec4 color = texture2D(picture, vUv);
    // Game edges are soft and photographs are crisp. Never past what is next to it, so nothing gets a halo.
    vec3 n = texture2D(picture, vUv + vec2(0.0, dot_.y)).rgb; vec3 s = texture2D(picture, vUv - vec2(0.0, dot_.y)).rgb;
    vec3 e = texture2D(picture, vUv + vec2(dot_.x, 0.0)).rgb; vec3 w = texture2D(picture, vUv - vec2(dot_.x, 0.0)).rgb;
    color.rgb = clamp(color.rgb + (color.rgb * 4.0 - n - s - e - w) * 0.16, min(color.rgb, min(min(n, s), min(e, w))), max(color.rgb, max(max(n, s), max(e, w))));
    float depth = depthAt(vUv);
    vec3 here = placeOf(vUv, depth);
    // The shade is half the size. Of the dots round this one, those at its own depth count.
    vec2 sum = vec2(0.0); float total = 0.0;
    for (int i = 0; i < 4; i++) {
      vec2 at = vUv + (vec2(mod(float(i), 2.0), floor(float(i) / 2.0)) * 2.0 - 1.0) * dot_;
      float weight = 1.0 / (0.01 + abs(place(at - 0.25 * dot_).z - here.z));
      sum += texture2D(shade, at).rg * weight; total += weight;
    }
    float open = depth >= 1.0 ? 1.0 : sum.r / total;
    // The river has no depth of its own here: what lies under it must not shade its surface.
    float under = 1.0 - smoothstep(level - 0.12, level + 0.02, (toWorld * vec4(here, 1.0)).y + dot(here, here) * ${DROP.toExponential(6)});
    float amount = strength * (1.0 - under) * (1.0 - smoothstep(FAR * 0.55, FAR, -here.z));
    // It is light from all round that is blocked. Where the sun falls straight in, little is lost.
    float bright = dot(color.rgb, vec3(0.2126, 0.7152, 0.0722));
    amount *= 1.0 - 0.5 * smoothstep(0.35, 0.9, bright);
    // Shade between things keeps some of their own colour, because light bounces between them.
    vec3 kept = mix(vec3(open), vec3(1.0), (1.0 - open) * color.rgb * 0.6);
    vec3 seen = color.rgb * mix(vec3(1.0), kept, amount);
    // Lit air, then light spilling in the lens, each laid over so that white stays white.
    seen += shaft * (sum.g / total) * (1.0 - seen);
    seen += spilled() * 0.3 * (1.0 - seen);
    // Film holds more in the shade than the curve leaves there.
    seen *= 1.0 + 0.4 * exp(-14.0 * dot(seen, vec3(0.2126, 0.7152, 0.0722)));
    // A lens is a little darker toward its corners, and film is never quite even. The grain also hides steps in a smooth sky.
    vec2 off = vUv - 0.5;
    seen *= 1.0 - 0.24 * dot(off, off);
    seen += (fract(52.9829189 * fract(dot(gl_FragCoord.xy + tick, vec2(0.06711056, 0.00583715)))) - 0.5) * 0.014;
    gl_FragColor = vec4(seen, 1.0);
  }
`;

/** Metres. Beyond this the haze and the size of a dot leave nothing to see. */
const FAR = 60;
/** How bright fully lit air is, looking into a low sun from under trees. */
const SHAFTS = 5;
const shaftColor = new THREE.Color();

export class ContactShadows {
  private readonly picture: THREE.WebGLRenderTarget;
  private readonly shade: [THREE.WebGLRenderTarget, THREE.WebGLRenderTarget];
  private readonly sheet = new THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>(new THREE.PlaneGeometry(2, 2));
  private readonly flat = new THREE.Camera();
  private readonly shared = { depths: { value: null as THREE.Texture | null }, unproject: { value: new THREE.Matrix4() }, dot_: { value: new THREE.Vector2() } };
  private readonly look: THREE.ShaderMaterial;
  private readonly smooth: THREE.ShaderMaterial;
  private readonly lay: THREE.ShaderMaterial;
  private readonly spill: THREE.ShaderMaterial;
  private readonly spilled = new THREE.WebGLRenderTarget(1, 1, { depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });

  constructor(private readonly renderer: THREE.WebGLRenderer, { samples, reach, strength }: NonNullable<Quality['contact']>, { steps, reach: air }: Quality['shafts']) {
    const depthTexture = new THREE.DepthTexture(1, 1, THREE.UnsignedIntType);
    this.picture = new THREE.WebGLRenderTarget(1, 1, { samples: 4, depthTexture, colorSpace: THREE.SRGBColorSpace, internalFormat: 'RGBA8', generateMipmaps: false });
    // This is how three.js is told to draw into a picture just as it draws to the screen: same film curve, same colours.
    (this.picture as THREE.WebGLRenderTarget & { isXRRenderTarget: boolean }).isXRRenderTarget = true;
    const half = () => new THREE.WebGLRenderTarget(1, 1, { depthBuffer: false, format: THREE.RGFormat });
    this.shade = [half(), half()];
    this.shared.depths.value = depthTexture;
    const pass = (fragmentShader: string, uniforms: Record<string, THREE.IUniform>) => new THREE.ShaderMaterial({ vertexShader: VERTEX, fragmentShader, uniforms: { ...this.shared, ...uniforms }, defines: { SAMPLES: samples, FAR: FAR.toFixed(1), STEPS: steps, AIR: air.toFixed(1) }, depthTest: false, depthWrite: false, toneMapped: false });
    this.look = pass(LOOK, { reach: { value: reach }, spread: { value: 1 }, sunMap: { value: null }, toSun: { value: new THREE.Matrix4() }, sunSide: { value: new THREE.Vector3() } });
    this.spill = pass(SPILL, { picture: { value: this.picture.texture } });
    this.smooth = pass(SMOOTH, { shade: { value: null }, along: { value: new THREE.Vector2() } });
    this.lay = pass(LAY, { picture: { value: this.picture.texture }, shade: { value: this.shade[0].texture }, toWorld: { value: null }, level: { value: 0 }, strength: { value: strength }, spill: { value: this.spilled.texture }, shaft: { value: new THREE.Vector3() }, tick: { value: 0 } });
    this.sheet.frustumCulled = false;
  }

  /** In dots, not CSS pixels. */
  setSize(width: number, height: number): void {
    this.picture.setSize(width, height);
    for (const target of this.shade) target.setSize(Math.ceil(width / 2), Math.ceil(height / 2));
    this.spilled.setSize(Math.ceil(width / 4), Math.ceil(height / 4));
    this.shared.dot_.value.set(1 / width, 1 / height);
  }

  private draw(material: THREE.ShaderMaterial, into: THREE.WebGLRenderTarget | null): void {
    this.sheet.material = material;
    this.renderer.setRenderTarget(into);
    this.renderer.render(this.sheet, this.flat);
  }

  /** How the air is lit this frame. `forest` is how thick the trees stand round the player, from 0 to 1. */
  private light(sky: Sky, camera: THREE.PerspectiveCamera, forest: number): void {
    const { shadow } = sky.sun;
    this.look.uniforms.sunMap.value = shadow.map?.depthTexture ?? null;
    this.look.uniforms.toSun.value.multiplyMatrices(shadow.matrix, camera.matrixWorld);
    this.look.uniforms.sunSide.value.copy(sky.sunDir).transformDirection(camera.matrixWorldInverse);
    // In the open there is nothing to break the light into shafts, and it would only be more haze. A low sun shows more of them.
    const strength = sky.daylight * sky.clear * (0.12 + 0.88 * forest) * (1.5 - 0.7 * sky.sunDir.y);
    sky.film(shaftColor.copy(sky.sunColor), 0.9);
    this.lay.uniforms.shaft.value.set(shaftColor.r, shaftColor.g, shaftColor.b).multiplyScalar(strength * SHAFTS);
    this.lay.uniforms.tick.value = (this.lay.uniforms.tick.value + 5.588238) % 64;
  }

  /** Draws the world to the screen, as the camera sees it. */
  render(scene: THREE.Scene, camera: THREE.PerspectiveCamera, waterLevel: number, sky: Sky, forest: number): void {
    this.renderer.setRenderTarget(this.picture);
    this.renderer.render(scene, camera);
    const { calls, triangles } = this.renderer.info.render;
    this.shared.unproject.value.copy(camera.projectionMatrixInverse);
    this.look.uniforms.spread.value = camera.projectionMatrix.elements[5] / 2;
    this.light(sky, camera, forest);
    this.draw(this.look, this.shade[0]);
    const { x, y } = this.shared.dot_.value;
    this.smooth.uniforms.shade.value = this.shade[0].texture;
    this.smooth.uniforms.along.value.set(x * 2, 0);
    this.draw(this.smooth, this.shade[1]);
    this.smooth.uniforms.shade.value = this.shade[1].texture;
    this.smooth.uniforms.along.value.set(0, y * 2);
    this.draw(this.smooth, this.shade[0]);
    this.draw(this.spill, this.spilled);
    this.lay.uniforms.toWorld.value = camera.matrixWorld;
    this.lay.uniforms.level.value = waterLevel;
    this.draw(this.lay, null);
    // Each sheet started the counts again. The figures people read are about the world.
    Object.assign(this.renderer.info.render, { calls: calls + 5, triangles });
  }

  dispose(): void {
    this.picture.depthTexture?.dispose();
    for (const thing of [this.picture, ...this.shade, this.spilled, this.look, this.smooth, this.spill, this.lay, this.sheet.geometry]) thing.dispose();
  }
}
