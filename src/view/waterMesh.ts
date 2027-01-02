/* ================================================================== */
/*  The river. It sits at the sim's water level, so the flood you      */
/*  watch rise is the flood that gates the routes. It mirrors the sky  */
/*  and the forest on its banks, shows its bed in the shallows, laps   */
/*  at the shore, and keeps the two currents, black and clear, side    */
/*  by side without mixing.                                            */
/*                                                                     */
/*  Near the player its waves are real (waveField.ts). What lies under */
/*  it is seen through it: bent, tinted by the water on the way, and   */
/*  lit by the net of light that waves throw on the bed. How each part */
/*  is done was studied from "realistic-water" in wobble-fx (MIT).     */
/* ================================================================== */

import * as THREE from 'three';
import { BASIN, ISLAND } from '../data/places';
import { nearTo, WORLD_STEP } from '../data/planet';
import { getLayout } from '../sim/layout';
import { groundHeight, riverSide } from '../sim/terrain';
import { PATCH, treesNear } from '../sim/woods';
import { BEND, DROP } from './curve';
import { OFF_FILM_GLSL } from './film';
import { LandWindow } from './landWindow';
import { leaveOut } from './leaveOut';
import { QUALITY, type Quality } from './quality';
import { WINDOW, WINDOW_TRUE } from './roll';
import { SKY_GLSL, type Sky } from './sky';
import type { WaveUniforms } from './waveField';
import { fallingRain } from './wet';

const WAVE_UNIFORMS = /* glsl */ `
  uniform sampler2D waveShape;
  uniform vec2 waveCorner;
  uniform float waveSpan;
  /** Height, lean along x and z, and air in the water, where the waves are worked out. Nothing elsewhere. */
  vec4 wavesAt(vec2 p) {
    vec2 uv = (p - waveCorner) / waveSpan;
    return uv.x < 0.0 || uv.y < 0.0 || uv.x > 1.0 || uv.y > 1.0 ? vec4(0.0) : textureLod(waveShape, uv, 0.0);
  }
`;

const VERTEX = /* glsl */ `
  varying vec3 vWorld;
  #include <fog_pars_vertex>
  #ifdef RAISED
    ${WAVE_UNIFORMS}
  #endif
  void main() {
    vec4 world = modelMatrix * vec4(position, 1.0);
    #ifdef RAISED
      world.y += clamp(wavesAt(world.xz).r, -0.09, 0.09);
    #endif
    vWorld = world.xyz;
    vec4 mvPosition = viewMatrix * world;
    ${BEND}
    gl_Position = projectionMatrix * mvPosition;
    #include <fog_vertex>
  }
`;

/** What `A` of the wave picture is divided by: light up to this bright fits in it. */
const BRIGHTEST = 5.2;

/** A wave that goes this many times into WORLD_STEP metres. */
const around = (times: number): string => ((times * 2 * Math.PI) / WORLD_STEP).toFixed(8);

/**
 * How far behind the surface to take things to be, when bending the line of sight. Only plain numbers, so that a test can run it.
 * The bed far down is bent a lot and an arm just under the surface hardly at all. Bent as the bed is, the line of sight would find
 * the arm a second time beside itself. So whatever is found nearer than the bed is looked for again, bent only as much as it should
 * be. If that finds something nearer still, or what stands out of the water, nothing is bent.
 */
export const BEND_UNDER_GLSL = /* glsl */ `
  float bendAt(float behind) { return min(behind, 3.0) * smoothstep(0.0, 0.25, behind); }
  float settled(float straight) {
    float found = behindAt(straight);
    if (found >= straight) return straight;
    if (found <= 0.0 || behindAt(found) < found * 0.6) return 0.0;
    return found;
  }
`;

const FRAGMENT = /* glsl */ `
  uniform sampler2D landMap;
  uniform sampler2D waves;
  uniform float level;
  uniform float time;
  uniform vec3 blackWater;
  uniform vec3 clearWater;
  uniform vec3 silt;
  uniform vec2 confluence;
  uniform vec2 flowDir;
  uniform vec3 fireAt;
  uniform float fireGlow;
  uniform sampler2D waveLight;
  uniform vec2 sunSlant;
  uniform float raining;
  uniform float worldExposure;
  ${WAVE_UNIFORMS}
  #ifdef MIRRORED
    uniform sampler2D worldMap;
    uniform mat4 worldPlace;
    uniform float worldShare;
  #endif
  #ifdef SEEN_THROUGH
    uniform sampler2D underMap;
    uniform sampler2D underDepth;
    uniform mat4 toClip;
    uniform mat4 fromClip;
  #endif
  #if defined(MIRRORED) || defined(SEEN_THROUGH)
    /** Takes the film (film.ts) off again, so what is mirrored can be mixed as light. */
    vec3 asLight(vec3 seen) {
      const mat3 fromOutput = ${OFF_FILM_GLSL};
      const mat3 fromInput = mat3(vec3(1.76474, -0.14703, -0.03634), vec3(-0.67578, 1.16025, -0.16244), vec3(-0.08896, -0.01322, 1.19877));
      vec3 y = min(fromOutput * seen, vec3(0.97));
      vec3 a = 1.0 - 0.983729 * y;
      vec3 b = 0.0245786 - 0.4329510 * y;
      vec3 c = -0.000090537 - 0.238081 * y;
      return max(vec3(0.0), fromInput * ((-b + sqrt(b * b - 4.0 * a * c)) / (2.0 * a))) * 0.6 / worldExposure;
    }
  #endif
  varying vec3 vWorld;
  #include <common>
  #include <fog_pars_fragment>
  #ifdef SEEN_THROUGH
    /** What is drawn in a dot, in the flat world. */
    vec3 placeUnder(vec2 uv) {
      vec4 at = fromClip * vec4(vec3(uv, texture2D(underDepth, uv).r) * 2.0 - 1.0, 1.0);
      vec3 found = at.xyz / at.w;
      vec2 across = found.xz - cameraPosition.xz;
      found.y += dot(across, across) * ${DROP.toExponential(6)};
      return found;
    }
    vec2 screen;
    vec3 sight;
    vec3 pull;
    float bendAt(float behind);
    /** The dot where something this far behind the surface is drawn. Nothing is known past the edge of the screen, so toward it things are bent less. */
    vec2 dotFor(float behind) {
      vec4 clip = toClip * vec4(vWorld - sight * behind + pull * bendAt(behind), 1.0);
      vec2 bent = clip.xy / clip.w * 0.5 + 0.5;
      vec2 inside = min(min(screen, 1.0 - screen), min(bent, 1.0 - bent));
      return clamp(mix(screen, bent, smoothstep(-0.05, 0.16, min(inside.x, inside.y))), 0.001, 0.999);
    }
    /** How far behind the surface the thing in that dot is. Less than nothing if it stands out of the water. */
    float behindAt(float behind) { return (vWorld.y - placeUnder(dotFor(behind)).y) / max(sight.y, 0.1); }
    ${BEND_UNDER_GLSL}
  #endif
  #define CLOUD_BLUR 4.5
  ${SKY_GLSL}

  // Every wave goes a whole number of times into the world, so the ripples do not jump at the seam.
  const vec2 RIPPLES = vec2(${(23 / WORLD_STEP).toFixed(8)}, ${(91 / WORLD_STEP).toFixed(8)});

  const vec2 CLOUDS = vec2(${(11 / WORLD_STEP).toFixed(8)}, ${(29 / WORLD_STEP).toFixed(8)});

  const vec3 FIRELIGHT = vec3(1.0, 0.42, 0.13);

  // Past the reach of the map there is only deep water, or land that hides the river anyway.
  vec4 land(vec2 p) { return distance(p, cameraPosition.xz) < ${WINDOW_TRUE.toFixed(1)} ? texture2D(landMap, p / ${WINDOW.toFixed(1)}) : vec4(-6.0, -20.0, 0.0, 0.5); }

  float hash(vec2 p) { vec3 q = fract(p.xyx * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
  /** How rain leans the surface: in each square a drop falls now and then, never twice in one place, and its rings run out. */
  vec2 rings(vec2 p, float late) {
    vec2 square = floor(p);
    float beat = time * 1.5 + hash(square) + late;
    float age = fract(beat);
    vec2 from = fract(p) - 0.3 - 0.4 * vec2(hash(square + floor(beat) * 1.7), hash(square.yx - floor(beat) * 2.3));
    float r = length(from);
    float off = (r - age * 0.34) * 42.0;
    return from / max(r, 0.02) * sin(off) * exp(-off * off * 0.09) * (1.0 - age) * 0.34;
  }

  void main() {
    vec4 here = land(vWorld.xz);
    float depth = level - here.r;
    if (depth < -0.02) discard;

    // Two currents: clear water from the north-east, blackwater from the west. In the first valley they run side by side. Out in the wide world the map says which is which.
    vec2 rel = vWorld.xz - confluence;
    float along = dot(rel, flowDir);
    float across = dot(rel, vec2(-flowDir.y, flowDir.x));
    float wobble = sin(along * 0.09 + time * 0.25) * 3.0 + sin(along * 0.31 - time * 0.4) * 1.0;
    float clearSide = smoothstep(-1.5, 1.5, across + wobble);
    float eastRiver = smoothstep(150.0, 205.0, vWorld.x) * (1.0 - smoothstep(120.0, 190.0, vWorld.z));
    float clearness = max(clearSide * smoothstep(60.0, 150.0, vWorld.x + vWorld.z - 250.0), eastRiver);
    clearness = mix(clearness, here.a, smoothstep(265.0, 335.0, max(abs(vWorld.x), abs(vWorld.z))));

    vec3 toEye = cameraPosition - vWorld;
    float away = length(toEye);
    vec3 view = toEye / away;

    // Ripples: four sizes of the same wave picture, drifting at different speeds. Shallow and sheltered water is calmer.
    vec2 p = vWorld.xz;
    vec4 wide = texture2D(waves, p * RIPPLES.x + vec2(0.006, 0.004) * time);
    vec2 a = wide.rg - 0.5;
    vec2 b = texture2D(waves, p.yx * RIPPLES.y - vec2(0.011, 0.016) * time).rg - 0.5;
    vec2 c = texture2D(waves, p * 0.31 + vec2(-0.03, 0.022) * time).rg - 0.5;
    vec2 d = texture2D(waves, p.yx * 1.13 + vec2(0.05, 0.061) * time).rg - 0.5;
    float open = mix(0.35, 1.0, smoothstep(0.1, 2.0, depth));
    // Wind ruffles some of the river and leaves slicks between.
    float ruffled = 0.45 + 0.9 * smoothstep(0.3, 0.7, wide.b);
    vec2 slope = (a * 0.07 + (b * 0.09 + c * 0.095 * exp(-away * 0.03) + d.yx * 0.085 * exp(-away * 0.1)) * ruffled) * open;
    vec4 real = wavesAt(p);
    // Far ripples are smaller than a pixel. Flatten them, or they sparkle. What they would have done to the sun is made up for in the glint.
    float flatter = 1.0 / (1.0 + away * 0.012);
    slope = (slope + real.gb) * flatter;
    // No rain falls under houses and decks.
    float wetted = raining * (1.0 - smoothstep(0.25, 0.7, here.b)) * (1.0 - smoothstep(12.0, 30.0, away));
    if (wetted > 0.02) slope += (rings(p * 2.9, 0.0) + rings(p * 4.3 + 7.7, 0.37)) * wetted;
    vec3 normal = normalize(vec3(-slope.x, 1.0, -slope.y));

    // What the surface mirrors: walk the reflected ray across the map of the land until it meets a bank, a crown or a roof.
    vec3 bounce = reflect(-view, normal);
    bounce.y = max(bounce.y, 0.015);
    vec3 mirrored = skyAt(normalize(bounce), 0.9);
    // Each point starts at a slightly different distance, so the steps do not show as rings or blobs.
    float reach = 3.2 * (0.8 + 0.9 * texture2D(waves, p * 0.17 - time * 0.004).b);
    float covered = 0.0;
    for (int i = 0; i < MIRROR_STEPS; i++) {
      vec3 at = vWorld + bounce * reach;
      vec4 met = land(at.xz);
      float top = max(met.g, met.r);
      // A ray that just misses an edge takes some of it all the same. Yes or no would leave torn flecks of sky.
      float graze = 0.5 + reach * 0.05;
      if (at.y < top + graze) {
        // Leaves thin out toward the top of a crown. A bank of earth has a hard edge.
        float bank = clamp((met.r - at.y) / 0.4, 0.0, 1.0);
        float inside = max(smoothstep(-graze, 2.5 + graze, top - at.y), bank);
        vec3 stuff = mix(vec3(0.052, 0.078, 0.026), vec3(0.19, 0.13, 0.075), max(met.b, bank * 0.7)) * (0.35 + 0.65 * clamp((at.y - met.r) / 12.0, 0.0, 1.0));
        vec3 lit = stuff * (horizon * 1.1 + sunColor * 1.5 * (1.0 - night) * shine);
        vec3 fromFire = at - fireAt;
        lit += stuff * FIRELIGHT * fireGlow * 16.0 / (1.0 + dot(fromFire, fromFire));
        // What is nearer hides what is behind it.
        float adds = max(0.0, inside - covered);
        mirrored = mix(mirrored, mix(lit, horizon, 1.0 - exp(-reach * reach * 0.00003)), adds / max(0.001, 1.0 - covered));
        covered += adds;
        if (covered > 0.95) break;
      }
      reach *= MIRROR_GROWTH;
    }

    float blocked = covered;
    #ifdef MIRRORED
      // Ripples stretch a reflection toward the eye far more than sideways.
      vec4 spot = worldPlace * vec4(vWorld, 1.0);
      vec2 lean = (viewMatrix * vec4(slope.x, 0.0, slope.y, 0.0)).xz;
      vec4 thing = texture2D(worldMap, spot.xy / spot.w + lean * vec2(0.35, 0.8));
      float told = thing.a * worldShare;
      // Far trees come with their haze. By day nothing that far is brighter than the sky behind it, or it would be a white spot.
      vec3 most_ = horizon * 0.95 + 40.0 * (1.0 - smoothstep(8.0, 22.0, away)) + 4.0 * night;
      mirrored = mix(mirrored, min(asLight(thing.rgb / max(0.001, thing.a)), most_), told);
      blocked = max(blocked, told);
    #endif

    float facing = max(dot(view, normal), 0.0);
    float fresnel = 0.025 + 0.975 * pow(1.0 - facing, 5.0);

    // Looking down into it: tea-dark in the black river, green and deeper-seeing in the clear one.
    float light = 0.16 + 0.84 * (1.0 - night);
    // Silt hangs in the water: thick where it stirs along the banks, in slow clouds farther out, and everywhere once the flood
    // has washed over the land. The clear river carries less, so the line between the two still shows.
    float cloud = texture2D(waves, p * CLOUDS.x + vec2(0.0011, 0.0007) * time).b + texture2D(waves, p.yx * CLOUDS.y - vec2(0.0009, 0.0014) * time).b - 0.9;
    float muddy = clamp(0.32 + 0.5 * exp(-max(depth, 0.0) * 0.8) + 0.3 * smoothstep(0.5, 4.0, level) + 0.5 * cloud, 0.0, 1.0) * mix(1.0, 0.4, clearness);
    vec3 body = mix(mix(blackWater, clearWater, clearness), silt, muddy) * (horizon * 0.8 + sunColor * 0.6) * light;
    // A wave seen from its steep side lets the light through.
    body *= 1.0 + 1.6 * clamp(real.r * 9.0, -0.25, 0.5);
    float lap = 0.5 + 0.5 * sin(time * 1.3 + vWorld.x * ${around(123)} + sin(vWorld.z * ${around(158)}) * 2.0 + a.x * 9.0);

    // How much of each colour the water takes for every metre. Leaf tea takes the blue, clear water the red, silt a bit of all.
    vec3 takes = mix(vec3(0.75, 1.5, 3.1), vec3(0.62, 0.3, 0.34), clearness) + vec3(1.25, 1.4, 1.75) * muddy;
    // Light goes down steeper than one looks.
    vec3 inward = refract(-view, normal, 0.75);
    float sunk = max(depth, 0.0);
    float through_ = sunk / max(0.3, -inward.y);

    #ifdef SEEN_THROUGH
      screen = gl_FragCoord.xy / vec2(textureSize(underMap, 0));
      vec3 bed = placeUnder(screen);
      float straight = max(0.0, distance(bed, vWorld));
      // The same line of sight, bent at the surface. Ripples move it, and with it everything down there.
      // Of the bend that flat water has too only a part is kept: all of it would ask for more bed than is on the screen.
      vec3 level_ = refract(-view, vec3(0.0, 1.0, 0.0), 0.75);
      pull = inward - level_ + (level_ + view) * 0.3;
      sight = view;
      vec2 bent = dotFor(settled(straight));
      bed = placeUnder(bent);
      vec3 under = asLight(texture2D(underMap, bent).rgb);
      // Far off, and where there is no bed to be seen, the map of the land knows better how deep it is.
      float known = bed.y > vWorld.y + 0.3 ? 0.0 : 1.0 - smoothstep(45.0, 80.0, away);
      float seen_ = max(0.0, vWorld.y - bed.y);
      through_ = mix(through_ + 0.3, min(distance(bed, vWorld), seen_ * 3.0 + 0.4), known);
      sunk = mix(sunk, seen_, known);
      vec2 floor_ = bed.xz;
    #else
      vec2 floor_ = p - view.xz / max(0.35, view.y) * sunk * 0.7;
    #endif

    // The net of sunlight on the bed. The small ripples' share was worked out once, with the wave picture; the big
    // waves' share is worked out as they go (waveField.ts).
    vec2 entry = floor_ - sunSlant * sunk;
    float net = min(texture2D(waves, entry * 0.43 + vec2(-0.03, 0.022) * time).a, texture2D(waves, entry.yx * 0.37 + vec2(0.027, 0.019) * time).a) * ${(BRIGHTEST * 1.6).toFixed(2)};
    vec2 entryAt = (entry - waveCorner) / waveSpan;
    float gathered = entryAt.x < 0.0 || entryAt.y < 0.0 || entryAt.x > 1.0 || entryAt.y > 1.0 ? 1.0 : mix(1.0, texture2D(waveLight, entryAt).r, clamp(sunk / 0.6, 0.0, 1.6));
    // Too shallow, and light has no room to gather. Too deep, and the silt scatters it.
    float sharp = smoothstep(0.02, 0.35, sunk) * (1.0 - night) * shine * smoothstep(0.0, 0.25, sunDir.y) * exp(-sunk * 0.5);
    float caustic = (1.0 + (net - 1.0) * 0.75 * sharp) * mix(1.0, gathered, sharp);

    vec3 left = exp(-takes * through_);
    #ifdef SEEN_THROUGH
      // Only what the sun reaches has a net on it. What is dark lies in shade.
      float sunny = smoothstep(0.03, 0.3, dot(under, vec3(0.3, 0.5, 0.2)));
      vec3 deep = under * mix(1.0, caustic, mix(0.35, 1.0, sunny)) * left + body * (1.0 - left);
    #else
      vec3 deep = body;
    #endif

    // The sun on the waves. Near by each ripple has its own glint; far off thousands share one dot, and make a wide path of light.
    vec3 glint = normalize(sunDir + view);
    float rough = mix(900.0, 110.0, 1.0 - flatter * exp(-away * 0.006));
    float spark = pow(max(dot(normal, glint), 0.0), rough) * (rough + 8.0) * 0.05 * (0.03 + 0.97 * pow(1.0 - max(dot(view, glint), 0.0), 5.0)) * 3.0;
    spark = min(spark, 14.0) + pow(max(dot(normal, glint), 0.0), 60.0) * 0.12;
    vec3 color = mix(deep, mirrored, fresnel) + sunColor * spark * (1.0 - night) * shine * (1.0 - 0.95 * blocked) * smoothstep(0.0, 0.1, depth);

    // A camp fire on the bank: a broken streak toward the eye, and a faint warmth around it.
    vec3 toFire = fireAt - vWorld;
    float seen = max(dot(normalize(bounce), normalize(toFire)), 0.0);
    color += FIRELIGHT * fireGlow * (pow(seen, 340.0) * 2.6 + pow(seen, 40.0) * 0.1) * (0.05 + fresnel) * smoothstep(0.0, 0.2, depth);

    // Foam: a thin broken line where the water meets the bank, and bubbles where something has stirred air into it. They
    // burst from the edges in, so a patch breaks into lace before it goes.
    vec3 bubbles = texture2D(waves, p * 0.42 + time * 0.01).rgb;
    float lace = texture2D(waves, p * 1.9 - slope * 0.1 + time * 0.012).b * 0.55 + bubbles.b * 0.45;
    float edge = 1.0 - smoothstep(0.0, 0.05 + 0.06 * lap, sunk);
    float stirred = clamp(real.a, 0.0, 1.0);
    float foam = max(edge * smoothstep(0.5, 0.72, lace) * 0.4, smoothstep(0.78 - 0.62 * stirred, 1.02 - 0.5 * stirred, lace) * smoothstep(0.03, 0.3, stirred) * 0.85);
    // Air under the surface makes it milky.
    color = mix(color, (body * 1.5 + horizon * 0.12 * light), stirred * 0.35);
    color = mix(color, (horizon * 0.75 + sunColor * 0.4) * light, foam);
    float shown = smoothstep(-0.02, 0.05, depth);
    #ifdef SEEN_THROUGH
      float alpha = shown;
      float added = 0.0;
    #else
      // The bed is already on the screen and can only be covered, so the net is added to what is still seen of it.
      float hides = 1.0 - dot(left, vec3(0.35, 0.45, 0.2));
      float alpha = clamp(max(max(hides, fresnel), foam), 0.0, 1.0) * shown;
      float added = (caustic - 1.0) * (1.0 - alpha) * shown * 0.34 * light;
    #endif
    gl_FragColor = vec4(color, alpha);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    #include <fog_fragment>
    gl_FragColor.rgb = max(vec3(0.0), gl_FragColor.rgb * gl_FragColor.a + vec3(0.95, 0.85, 0.6) * added);
  }
`;

/* --------------------------------- Maps ---------------------------- */

/** Crowns are spread this many metres wider than they are, so a row of trees mirrors as a row and not as spots. */
const SPREAD = 3.5;

/** How tall things grow, for what the river mirrors: crown radius and height at scale 1. */
export const CROWNS: Record<string, readonly [number, number]> = { canopy: [4.2, 14.5], copaiba: [4.5, 16], igapo_tree: [3.2, 14], samauma: [11, 27], great_samauma: [18, 45], acai: [2.4, 9], peach_palm: [2.6, 9] };

/** Metres a side of one dot of the map. */
const DOT = 2;
const DOTS = PATCH / DOT;
/** The widest thing on the map that may reach into a patch from outside it. */
const LOOK = 34;

/** The land round the camera, from above: R = ground, G = top of whatever stands there, B = 1 for houses and decks, 0 for trees, A = 1 where the water is clear and 0 where it is black. */
export function createLandMap(): LandWindow<readonly [number, number, number, number]> {
  // Half floats: phones cannot smooth full-float textures, and would read this one as empty.
  const data = new Uint16Array((WINDOW / DOT) ** 2 * 4);
  const ground = new Float32Array(DOTS * DOTS);
  const clear = new Float32Array(DOTS * DOTS);
  const index = (v: number) => Math.min(DOTS - 1, Math.max(0, Math.floor(v / DOT)));
  return new LandWindow(DOT, data, (at, value) => value.forEach((v, k) => (data[at + k] = THREE.DataUtils.toHalfFloat(v))), (x0, z0, row, put) => {
    if (row < DOTS) {
      for (let i = 0; i < DOTS; i += 1) {
        const [x, z] = [x0 + (i + 0.5) * DOT, z0 + (row + 0.5) * DOT];
        ground[row * DOTS + i] = groundHeight(x, z);
        clear[row * DOTS + i] = riverSide(x, z).clear ? 1 : 0;
      }
      return false;
    }
    const top = new Float32Array(DOTS * DOTS).fill(-20);
    const built = new Float32Array(DOTS * DOTS);
    /** From the patch's corner. */
    const local = (x: number, z: number) => [nearTo(x, x0 + PATCH / 2) - x0, nearTo(z, z0 + PATCH / 2) - z0] as const;
    const misses = (x: number, z: number, reach: number) => Math.min(x, z) < -reach || Math.max(x, z) > PATCH + reach;
    const raise = (wx: number, wz: number, reach: number, height: () => number, house: boolean) => {
      const [x, z] = local(wx, wz);
      if (misses(x, z, reach)) return;
      const high = height();
      for (let j = index(z - reach); j <= index(z + reach); j += 1) {
        for (let i = index(x - reach); i <= index(x + reach); i += 1) {
          const off = Math.hypot((i + 0.5) * DOT - x, (j + 0.5) * DOT - z) / reach;
          if (off > 1.1) continue;
          const k = j * DOTS + i;
          const y = high * (1 - 0.35 * off * off);
          if (y <= top[k]) continue;
          top[k] = y;
          built[k] = house ? 1 : 0;
        }
      }
    };
    const layout = getLayout();
    for (const n of treesNear(x0 + PATCH / 2, z0 + PATCH / 2, LOOK)) {
      const tree = layout.trees[n];
      const crown = CROWNS[tree.species];
      if (crown) raise(tree.x, tree.z, crown[0] * tree.scale + SPREAD, () => groundHeight(tree.x, tree.z) + crown[1] * tree.scale, false);
    }
    for (const b of layout.buildings) raise(b.x, b.z, b.halfWidth + 0.8, () => b.floorY + (b.kind === 'maloca' ? 6 : 3.4), true);
    for (const deck of layout.decks) {
      const [left, up] = local(deck.x0, deck.z0);
      const [right, down] = [left + deck.x1 - deck.x0, up + deck.z1 - deck.z0];
      if (right < 0 || down < 0 || left > PATCH || up > PATCH) continue;
      for (let j = index(up); j <= index(down); j += 1) {
        for (let i = index(left); i <= index(right); i += 1) {
          const k = j * DOTS + i;
          if (Math.max(deck.y0, deck.y1) <= top[k]) continue;
          top[k] = Math.max(deck.y0, deck.y1);
          built[k] = 1;
        }
      }
    }
    for (let j = 0; j < DOTS; j += 1) for (let i = 0; i < DOTS; i += 1) put(i, j, [ground[j * DOTS + i], top[j * DOTS + i], built[j * DOTS + i], clear[j * DOTS + i]]);
    return true;
  });
}

/** Rays along each side of a dot of the picture of light. */
const FINER = 3;

/**
 * The light that a tile of waves throws on a bed below it, 1 being the light under flat water (after Yuksel and Keyser, 2009).
 * A ray goes down through each dot, is bent by the lean of the water there, and leaves its light in the four dots round where it lands.
 */
export function lightUnder(lean: (i: number, j: number) => readonly [number, number], resolution: number, reach: number): Float32Array {
  const light = new Float32Array(resolution * resolution);
  for (let j = 0; j < resolution * FINER; j += 1) {
    for (let i = 0; i < resolution * FINER; i += 1) {
      const [x, y] = lean(i / FINER, j / FINER);
      const [u, v] = [i / FINER - x * reach, j / FINER - y * reach];
      const [u0, v0] = [Math.floor(u), Math.floor(v)];
      for (const [a, b] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
        const share = (a ? u - u0 : 1 - u + u0) * (b ? v - v0 : 1 - v + v0);
        light[THREE.MathUtils.euclideanModulo(v0 + b, resolution) * resolution + THREE.MathUtils.euclideanModulo(u0 + a, resolution)] += share / (FINER * FINER);
      }
    }
  }
  return light;
}

/** The lean of a tile of small, round waves, such as gather light into lines. The ripples one sees are too sharp: they would only scatter it. */
function rounded(resolution: number): (i: number, j: number) => readonly [number, number] {
  const waves = Array.from({ length: 16 }, (_, i) => {
    const size = 3 + i * 0.42;
    const [x, y] = [Math.round(Math.cos(i * 2.39996) * size), Math.round(Math.sin(i * 2.39996) * size)];
    return { x, y, phase: i * 5, power: 1 / Math.hypot(x, y) ** 1.6 };
  });
  // Everything is a whole number of steps round one circle, so one table of cosines will do.
  const fine = resolution * FINER;
  const cosine = Float32Array.from({ length: fine }, (_, k) => Math.cos((k / fine) * Math.PI * 2));
  return (i, j) => {
    let [u, v] = [0, 0];
    for (const { x, y, phase, power } of waves) {
      const rise = power * cosine[THREE.MathUtils.euclideanModulo(Math.round((i * x + j * y) * FINER) + phase * 40, fine)];
      u += rise * x;
      v += rise * y;
    }
    return [u, v];
  };
}
/** How far that light goes sideways before it lands: where most of it has just come together. */
const FOCUS = 6.5;

/** A tile of small waves. R and G lean, B is height, A is the light they gather on the bed. Made of ripples that all fit the tile a whole number of times. */
export function createWaveMap(resolution = 256): THREE.DataTexture {
  const height = new Float32Array(resolution * resolution);
  const ripples = Array.from({ length: 34 }, (_, i) => {
    const turn = i * 2.39;
    const size = 2 + Math.floor(i * 0.55);
    return { x: Math.round(Math.cos(turn) * size), y: Math.round(Math.sin(turn) * size), phase: i * 1.7, power: 1 / Math.pow(size, 0.95) };
  });
  for (let j = 0; j < resolution; j += 1) {
    for (let i = 0; i < resolution; i += 1) {
      let sum = 0;
      for (const w of ripples) {
        const s = Math.sin(((i * w.x + j * w.y) / resolution) * Math.PI * 2 + w.phase);
        // Peaked crests and round troughs.
        sum += w.power * (1 - Math.abs(s)) * 1.3 + w.power * s * 0.5;
      }
      height[j * resolution + i] = sum;
    }
  }
  let low = Infinity;
  let high = -Infinity;
  for (const h of height) {
    low = Math.min(low, h);
    high = Math.max(high, h);
  }
  const at = (i: number, j: number) => (height[((j + resolution) % resolution) * resolution + ((i + resolution) % resolution)] - low) / (high - low);
  const data = new Uint8Array(resolution * resolution * 4);
  const steep = resolution * 0.045;
  const light = lightUnder(rounded(resolution), resolution, FOCUS);
  for (let j = 0; j < resolution; j += 1) {
    for (let i = 0; i < resolution; i += 1) {
      const lean = (d: number) => Math.min(255, Math.max(0, Math.round((d * steep * 0.5 + 0.5) * 255)));
      data.set([lean(at(i + 1, j) - at(i - 1, j)), lean(at(i, j + 1) - at(i, j - 1)), Math.round(at(i, j) * 255), Math.min(255, Math.round((light[j * resolution + i] / BRIGHTEST) * 255))], (j * resolution + i) * 4);
    }
  }
  const texture = new THREE.DataTexture(data, resolution, resolution, THREE.RGBAFormat);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;
  return texture;
}

/** Metres from the camera to the edge of the water, well behind the haze and below the horizon. */
const EDGE = 720;

/** Rings of points round the camera, close together near it, because the water has to bend with the world (curve.ts). On High they are close enough to rise and fall with the waves. */
function sheet({ around, first, grows }: Quality['river']): THREE.BufferGeometry {
  const rings = [0];
  while (rings[rings.length - 1] < EDGE) rings.push(Math.min(EDGE, rings[rings.length - 1] + Math.max(first, rings[rings.length - 1] * grows)));
  const position: number[] = [];
  const index: number[] = [];
  rings.forEach((r, ring) => {
    for (let k = 0; k < around; k += 1) {
      const turn = (k / around) * Math.PI * 2;
      position.push(Math.sin(turn) * r, 0, Math.cos(turn) * r);
      if (ring === 0) continue;
      const [a, b, next] = [(ring - 1) * around, ring * around, (k + 1) % around];
      if (ring > 1) index.push(a + k, b + k, a + next);
      index.push(a + next, b + k, b + next);
    }
  });
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geometry.setIndex(index);
  return geometry;
}

/* -------------------------------- Create --------------------------- */

export interface Water {
  mesh: THREE.Mesh;
  /** The water goes with the camera. The river is wherever the land lies below it. */
  update(level: number, time: number, camera: { x: number; z: number }): void;
  /** A fire on the bank for the river to mirror, or null. Its glow is for after dark. */
  mirrorFire(at: THREE.Vector3 | null, glow: number): void;
  /** The world as mirrored (mirror.ts), how a place in the world finds its dot in it, how much of it to show, and the exposure it was drawn at. */
  mirrorWorld(picture: THREE.Texture | null, place?: THREE.Matrix4, share?: number, exposure?: number): void;
  /** What the river covers, as the screen has it just before the river is drawn (seeThrough.ts), and the camera it was drawn with. */
  seeThrough(picture: THREE.WebGLRenderTarget | null, camera?: THREE.PerspectiveCamera, exposure?: number): void;
  /** The map of the land it reads, and how many metres across it is. */
  land: { map: THREE.Texture; span: number };
  setWaves(waves: WaveUniforms): void;
  setQuality(quality: Quality): void;
}

export function createWater(sky: Sky): Water {
  const own = THREE.UniformsUtils.merge([
    THREE.UniformsLib.fog,
    {
      landMap: { value: null },
      waves: { value: null },
      level: { value: 0 },
      time: { value: 0 },
      blackWater: { value: new THREE.Color('#1c120a') },
      clearWater: { value: new THREE.Color('#28504a') },
      silt: { value: new THREE.Color('#64502c') },
      confluence: { value: new THREE.Vector2((ISLAND.x + BASIN.x) / 2 - 30, (ISLAND.z + BASIN.z) / 2 - 30) },
      flowDir: { value: new THREE.Vector2(1, 1).normalize() },
      fireAt: { value: new THREE.Vector3() },
      fireGlow: { value: 0 },
      worldMap: { value: null },
      worldPlace: { value: new THREE.Matrix4() },
      worldShare: { value: 0 },
      worldExposure: { value: 1 },
      underMap: { value: null },
      underDepth: { value: null },
      toClip: { value: new THREE.Matrix4() },
      fromClip: { value: new THREE.Matrix4() },
      waveShape: { value: null },
      waveLight: { value: null },
      waveCorner: { value: new THREE.Vector2(1e6, 1e6) },
      waveSpan: { value: 1 },
      sunSlant: { value: new THREE.Vector2() },
    },
  ]);
  const material = new THREE.ShaderMaterial({ vertexShader: VERTEX, fragmentShader: FRAGMENT, transparent: true, depthWrite: false, fog: true, uniforms: { ...own, ...sky.uniforms, raining: fallingRain }, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor });
  const land = createLandMap();
  material.uniforms.landMap.value = land.texture;
  material.uniforms.waves.value = createWaveMap();
  const mesh = leaveOut(new THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>(sheet(QUALITY.low.river), material));
  mesh.frustumCulled = false;
  mesh.renderOrder = 2;
  mesh.name = 'water';
  let shape = QUALITY.low.river;
  const water: Water = {
    mesh,
    update(level, time, camera) {
      land.update(camera);
      mesh.position.set(camera.x, level, camera.z);
      material.uniforms.level.value = level;
      material.uniforms.time.value = time;
    },
    mirrorFire(at, glow) {
      if (at) material.uniforms.fireAt.value.copy(at);
      material.uniforms.fireGlow.value = at ? glow : 0;
    },
    mirrorWorld(picture, place, share = 0, exposure = 1) {
      const { worldMap, worldPlace, worldShare, worldExposure } = material.uniforms;
      worldMap.value = picture;
      if (place) worldPlace.value = place;
      worldShare.value = share;
      worldExposure.value = exposure;
    },
    seeThrough(picture, camera, exposure = 1) {
      const { underMap, underDepth, toClip, fromClip, worldExposure } = material.uniforms;
      underMap.value = picture?.texture ?? null;
      underDepth.value = picture?.depthTexture ?? null;
      if (!camera) return;
      worldExposure.value = exposure;
      toClip.value.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
      fromClip.value.copy(toClip.value).invert();
    },
    land: { map: land.texture, span: WINDOW },
    setWaves(waves) {
      Object.assign(material.uniforms, waves);
    },
    setQuality({ mirror, mirrored, river, seeThrough }) {
      if (shape !== river) {
        mesh.geometry.dispose();
        mesh.geometry = sheet(river);
        shape = river;
      }
      material.defines = { MIRROR_STEPS: mirror.steps, MIRROR_GROWTH: mirror.growth.toFixed(3), ...(mirrored ? { MIRRORED: '' } : {}), ...(seeThrough ? { SEEN_THROUGH: '' } : {}), ...(river.raised ? { RAISED: '' } : {}) };
      material.needsUpdate = true;
    },
  };
  water.setQuality(QUALITY.low);
  return water;
}
