/* ================================================================== */
/*  Turns the Blender tools' output into what the game ships: one GLB  */
/*  per body (full and crowd meshes, skeleton, face shapes), small     */
/*  textures, and one set of clips.                                    */
/*                                                                     */
/*    node scripts/packBodies.mjs [folder, default build/bodies]       */
/*                                                                     */
/*  - Every material becomes one of two: "body" (skin, underlayer,     */
/*    eyes, teeth; solid) and "hair" (hair, brows, lashes; cut out).   */
/*    A person is two draw calls. Each hairstyle is its own mesh with  */
/*    the brows and lashes in it.                                      */
/*  - The crowd meshes use the same textures.                          */
/*  - Both bodies share one hair sheet, and one set of clips: the      */
/*    second skeleton needs only a fixed turn per bone, solved here.   */
/*  - Every body is scaled to the game's base height, so a person's    */
/*    look.scale means the same on all of them.                        */
/* ================================================================== */

import { mkdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { Document, NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS, KHRMeshQuantization } from '@gltf-transform/extensions';
import { resample } from '@gltf-transform/functions';
import sharp from 'sharp';

/** Base height in metres of each body, before a person's own scale. The first one owns the clips. */
const BASE_HEIGHT = { masc: 1.8292, fem: 1.8082 };
const BODIES = Object.keys(BASE_HEIGHT);
/** Positions are stored as 16-bit fractions of this many metres. */
const POSITION_RANGE = 2;
/** Face shapes are stored as whole 8-bit steps of this many metres. The largest move is under 2 cm. */
const FACE_STEP = 0.02 / 127;

const SKIN = 1024;
const SMALL = 240;
/** Where each source material goes in its sheet: x, y, width, height in pixels. */
const SHEETS = {
  body: { width: SKIN, height: SKIN + 256, places: { skin: [0, 0, SKIN, SKIN], eyes: [16, SKIN + 16, 224, 224], underlayer: [288, SKIN + 32, 192, 192], underlayer_top: [544, SKIN + 32, 192, 192], teeth: [800, SKIN + 32, 192, 192] } },
  hair: {
    width: 1024,
    height: 1280,
    places: {
      hair_long: [0, 0, 512, 512], hair_bun: [512, 0, 512, 512], hair_short: [0, 512, 512, 512], hair_cropped: [512, 512, 512, 512],
      eyebrows_masc: [8, 1032, SMALL, SMALL], eyebrows_fem: [264, 1032, SMALL, SMALL], eyelashes: [520, 1032, SMALL, SMALL],
    },
  },
};
/** How rough each cloth is painted in the packed map. The game tells the brief and the band apart by it. */
const CLOTH = { underlayer: 242, underlayer_top: 200 };

/** The lining of the mouth on the skin sheet, as left, top, right, bottom. No light bounces in a real-time mouth, so it is painted dark. */
const MOUTH = [0.758, 0.862, 0.926, 0.99].map((v) => Math.round(v * SKIN));
const MOUTH_LIGHT = 0.4;
/** Teeth sit in the same shade: as light multipliers for red, green and blue. */
const TEETH_LIGHT = [0.74, 0.68, 0.6];
const inMouth = (x, y) => x >= MOUTH[0] && x < MOUTH[2] && y >= MOUTH[1] && y < MOUTH[3];

const input = process.argv[2] ?? join('build', 'bodies');
const models = join('src', 'assets', 'models');
const textures = join('src', 'assets', 'bodies');
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const plain = (label) => label.split('.')[0];
/** Brows differ between the bodies, so each has its own place on the shared sheet. */
const placeName = (material, body) => (material === 'eyebrows' ? `eyebrows_${body}` : material);
const sheetOf = (material) => (['skin', 'eyes', 'teeth'].includes(material) || material in CLOTH ? 'body' : 'hair');

/* ----------------------------- Textures ---------------------------- */

const toLinear = (v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);

async function raw(texture, width, height, channels) {
  let image = sharp(Buffer.isBuffer(texture) ? texture : texture.getImage()).resize(width, height, { fit: 'fill' });
  image = channels === 4 ? image.ensureAlpha() : image.removeAlpha();
  return image.raw().toBuffer();
}

function blank({ width, height }, channels, fill) {
  const data = Buffer.alloc(width * height * channels);
  for (let i = 0; i < data.length; i += 1) data[i] = fill[i % channels];
  return data;
}

function paste(sheet, data, channels, [x, y, w, h], source) {
  for (let row = 0; row < h; row += 1) source.copy(data, ((y + row) * sheet.width + x) * channels, row * w * channels, (row + 1) * w * channels);
}

function flat(w, h, colour) {
  const data = Buffer.alloc(w * h * colour.length);
  for (let i = 0; i < data.length; i += 1) data[i] = colour[i % colour.length];
  return data;
}

async function save(file, data, { width, height }, channels, quality, resize = null) {
  let image = sharp(data, { raw: { width, height, channels } });
  if (resize) image = image.resize(Math.round(width * resize), Math.round(height * resize));
  const path = join(textures, `${file}.webp`);
  await image.webp({ quality, alphaQuality: 85, effort: 6 }).toFile(path);
  return path;
}

/** How much of the skin's broad light and dark is levelled out (0 leaves it, 1 removes it). Fine detail stays. */
const LEVEL = 0.65;

/**
 * The scanned skin is painted darker on the face and legs than on the chest. One person's tone is meant
 * to read as one tone, so this evens out the broad patches and keeps pores, lips and creases.
 */
async function levelSkin(pixels, width, height) {
  const small = 64;
  const broad = await sharp(pixels, { raw: { width, height, channels: 3 } }).resize(small, small, { fit: 'fill' }).blur(2.2).resize(width, height, { fit: 'fill', kernel: 'cubic' }).raw().toBuffer();
  const mean = [0, 0, 0];
  for (let i = 0; i < broad.length; i += 1) mean[i % 3] += broad[i] / (broad.length / 3);
  const out = Buffer.alloc(pixels.length);
  for (let i = 0; i < pixels.length; i += 1) out[i] = Math.min(255, Math.round(pixels[i] * (mean[i % 3] / Math.max(8, broad[i])) ** LEVEL));
  return out;
}

/** Marks the parts of the skin sheet that the meshes really use, with a margin so nothing bleeds at the seams. */
async function usedSkin(meshes, size) {
  const small = 512;
  const grid = Buffer.alloc(small * small);
  for (const primitive of meshes.flatMap((mesh) => mesh.listPrimitives())) {
    if (plain(primitive.getMaterial().getName()) !== 'skin') continue;
    const uv = primitive.getAttribute('TEXCOORD_0');
    const index = primitive.getIndices();
    for (let t = 0; t < index.getCount(); t += 3) {
      const [a, b, c] = [0, 1, 2].map((k) => uv.getElement(index.getScalar(t + k), []).map((v) => v * small));
      const area = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
      for (const [x, y] of [a, b, c]) grid[clamp(Math.floor(y), 0, small - 1) * small + clamp(Math.floor(x), 0, small - 1)] = 255;
      if (Math.abs(area) < 1e-6) continue;
      for (let y = Math.floor(Math.min(a[1], b[1], c[1])); y <= Math.min(small - 1, Math.max(a[1], b[1], c[1])); y += 1) {
        for (let x = Math.floor(Math.min(a[0], b[0], c[0])); x <= Math.min(small - 1, Math.max(a[0], b[0], c[0])); x += 1) {
          const [px, py] = [x + 0.5, y + 0.5];
          const u = ((px - a[0]) * (c[1] - a[1]) - (py - a[1]) * (c[0] - a[0])) / area;
          const v = ((b[0] - a[0]) * (py - a[1]) - (b[1] - a[1]) * (px - a[0])) / area;
          if (u >= 0 && v >= 0 && u + v <= 1) grid[y * small + x] = 255;
        }
      }
    }
  }
  // Spread by about three cells, then cut back to yes or no.
  return sharp(grid, { raw: { width: small, height: small, channels: 1 } }).blur(2.4).threshold(6).resize(size, size, { fit: 'fill', kernel: 'nearest' }).toColourspace('b-w').raw().toBuffer();
}

const toSrgb = (v) => Math.round(255 * (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055));

/**
 * Solid sheet for one skin: colour and normal, and, for the first skin of a body, a packed map (R cavity,
 * G roughness, B how much of this is skin). An older skin on the same body reuses that packed map.
 */
async function bodySheets(file, { materials, albedo, normals, used, withPacked }) {
  const sheet = SHEETS.body;
  const { skin, eyes, teeth, underlayer } = materials;
  const { places } = sheet;
  const colour = blank(sheet, 3, [120, 90, 70]);
  const skinColour = await levelSkin(await raw(albedo, SKIN, SKIN, 3), SKIN, SKIN);
  const skinNormal = await raw(normals, SKIN, SKIN, 3);
  const plainSkin = [205, 163, 135];
  for (let i = 0; i < used.length; i += 1) {
    if (used[i]) continue;
    for (let k = 0; k < 3; k += 1) {
      skinColour[i * 3 + k] = plainSkin[k];
      skinNormal[i * 3 + k] = k === 2 ? 255 : 128;
    }
  }
  for (let y = MOUTH[1]; y < MOUTH[3]; y += 1) for (let i = (y * SKIN + MOUTH[0]) * 3; i < (y * SKIN + MOUTH[2]) * 3; i += 1) skinColour[i] = Math.round(skinColour[i] * MOUTH_LIGHT);
  paste(sheet, colour, 3, places.skin, skinColour);
  paste(sheet, colour, 3, places.eyes, await raw(eyes.getBaseColorTexture(), places.eyes[2], places.eyes[3], 3));
  const shaded = await raw(teeth.getBaseColorTexture(), places.teeth[2], places.teeth[3], 3);
  for (let i = 0; i < shaded.length; i += 1) shaded[i] = Math.round(shaded[i] * TEETH_LIGHT[i % 3]);
  paste(sheet, colour, 3, places.teeth, shaded);
  const cotton = underlayer.getBaseColorFactor().slice(0, 3).map(toSrgb);
  for (const cloth of Object.keys(CLOTH)) paste(sheet, colour, 3, places[cloth], flat(places[cloth][2], places[cloth][3], cotton));

  const normal = blank(sheet, 3, [128, 128, 255]);
  paste(sheet, normal, 3, places.skin, skinNormal);
  const paths = [await save(`${file}_albedo`, colour, sheet, 3, 80), await save(`${file}_normal`, normal, sheet, 3, 66, withPacked ? null : 0.5)];

  if (withPacked) {
    const packed = blank(sheet, 3, [255, 160, 255]);
    const arm = await raw(skin.getMetallicRoughnessTexture(), SKIN, SKIN, 3);
    for (let i = 2; i < arm.length; i += 3) arm[i] = 255;
    paste(sheet, packed, 3, places.skin, arm);
    paste(sheet, packed, 3, [0, SKIN, sheet.width, 256], flat(sheet.width, 256, [255, CLOTH.underlayer, 0]));
    const [x, y, w, h] = places.underlayer_top;
    paste(sheet, packed, 3, [x - 32, y - 32, w + 64, h + 64], flat(w + 64, h + 64, [255, CLOTH.underlayer_top, 0]));
    paste(sheet, packed, 3, places.eyes, flat(places.eyes[2], places.eyes[3], [255, 36, 0]));
    paste(sheet, packed, 3, places.teeth, flat(places.teeth[2], places.teeth[3], [130, 80, 0]));
    paths.push(await save(`${file}_arm`, packed, sheet, 3, 62, 0.5));
  }
  return { paths, skinColour };
}

/** How much of a hair texture's broad light and dark is levelled out. The photographs have painted-in shine and roots. */
const HAIR_LEVEL = 0.75;

/** Lashes stay dark when the hair goes grey, and brows partly so. */
const DARKER = { eyelashes: 0.25, eyebrows_masc: 0.7, eyebrows_fem: 0.7 };

/** Cut-out sheet, in grey with an average brightness of one half, so a person's hair colour can tint it. */
async function hairSheet(materials) {
  const sheet = SHEETS.hair;
  const data = blank(sheet, 4, [128, 128, 128, 0]);
  for (const [part, place] of Object.entries(sheet.places)) {
    const [, , width, height] = place;
    const source = await raw(materials[part].getBaseColorTexture(), width, height, 4);
    // Brightness and cover, each blurred, so that the empty parts of the sheet do not count as dark hair.
    const light = Buffer.alloc(width * height);
    const cover = Buffer.alloc(width * height);
    let sum = 0;
    let weight = 0;
    for (let i = 0; i < light.length; i += 1) {
      const luma = 0.3 * source[i * 4] + 0.6 * source[i * 4 + 1] + 0.1 * source[i * 4 + 2];
      const alpha = source[i * 4 + 3];
      light[i] = Math.round((luma * alpha) / 255);
      cover[i] = alpha;
      sum += luma * alpha;
      weight += alpha;
    }
    const mean = Math.max(1, sum / Math.max(1, weight));
    const soften = (plane) => sharp(plane, { raw: { width, height, channels: 1 } }).blur(22).toColourspace('b-w').raw().toBuffer();
    const [broadLight, broadCover] = await Promise.all([soften(light), soften(cover)]);
    const level = part.startsWith('hair_') ? HAIR_LEVEL : 0;
    for (let i = 0; i < light.length; i += 1) {
      const luma = 0.3 * source[i * 4] + 0.6 * source[i * 4 + 1] + 0.1 * source[i * 4 + 2];
      const broad = Math.max(4, (broadLight[i] * 255) / Math.max(8, broadCover[i]));
      const grey = Math.min(255, Math.round((luma / mean) * (mean / broad) ** level * (DARKER[part] ?? 1) * 128));
      source[i * 4] = source[i * 4 + 1] = source[i * 4 + 2] = source[i * 4 + 3] > 8 ? grey : 128;
    }
    paste(sheet, data, 4, place, source);
  }
  return save('hair', data, sheet, 4, 58);
}

/* ----------------------------- Geometry ---------------------------- */

const clamp = (v, low, high) => Math.min(high, Math.max(low, v));

/** Merges some of a mesh's materials into one part, moving their texture coordinates to their place on the sheet. */
function mergeParts(mesh, parts, body, jointMap, scale) {
  const faces = mesh.getExtras().targetNames ?? [];
  const out = { position: [], normal: [], uv: [], joints: [], weights: [], index: [], faces: Object.fromEntries(faces.map((face) => [face, []])) };
  for (const primitive of mesh.listPrimitives()) {
    const part = plain(primitive.getMaterial().getName());
    if (!parts.includes(part)) continue;
    const sheet = SHEETS[sheetOf(part)];
    const [px, py, pw, ph] = sheet.places[placeName(part, body)];
    const base = out.position.length / 3;
    const get = (semantic) => primitive.getAttribute(semantic);
    const count = get('POSITION').getCount();
    const p = [];
    for (let i = 0; i < count; i += 1) {
      out.position.push(...get('POSITION').getElement(i, p).map((v) => v * scale));
      out.normal.push(...get('NORMAL').getElement(i, p));
      const [u, v] = part in CLOTH ? [0.5, 0.5] : get('TEXCOORD_0').getElement(i, []);
      out.uv.push((px + clamp(u, 0, 1) * pw) / sheet.width, (py + clamp(v, 0, 1) * ph) / sheet.height);
      out.joints.push(...get('JOINTS_0').getElement(i, []).map((joint) => jointMap[joint]));
      const weights = get('WEIGHTS_0').getElement(i, []);
      const total = weights.reduce((sum, w) => sum + w, 0) || 1;
      const bytes = weights.map((w) => Math.round((w / total) * 255));
      bytes[bytes.indexOf(Math.max(...bytes))] += 255 - bytes.reduce((sum, w) => sum + w, 0);
      out.weights.push(...bytes);
      primitive.listTargets().forEach((target, k) => out.faces[faces[k]].push(...target.getAttribute('POSITION').getElement(i, p).map((v) => v * scale)));
    }
    const indices = primitive.getIndices();
    for (let i = 0; i < indices.getCount(); i += 1) out.index.push(base + indices.getScalar(i));
  }
  return out;
}

function writeMesh(doc, buffer, name, geometry, material) {
  const accessor = (type, array, normalized = false) => doc.createAccessor().setType(type).setArray(array).setNormalized(normalized).setBuffer(buffer);
  const count = geometry.position.length / 3;
  const primitive = doc
    .createPrimitive()
    .setMaterial(material)
    .setAttribute('POSITION', accessor('VEC3', Int16Array.from(geometry.position, (v) => Math.round(clamp(v / POSITION_RANGE, -1, 1) * 32767)), true))
    .setAttribute('NORMAL', accessor('VEC3', Int8Array.from(geometry.normal, (v) => Math.round(clamp(v, -1, 1) * 127)), true))
    .setAttribute('TEXCOORD_0', accessor('VEC2', Uint16Array.from(geometry.uv, (v) => Math.round(v * 65535)), true))
    .setAttribute('JOINTS_0', accessor('VEC4', Uint8Array.from(geometry.joints)))
    .setAttribute('WEIGHTS_0', accessor('VEC4', Uint8Array.from(geometry.weights), true))
    .setIndices(accessor('SCALAR', count < 65535 ? Uint16Array.from(geometry.index) : Uint32Array.from(geometry.index)));
  const mesh = doc.createMesh(name).addPrimitive(primitive);
  const faces = Object.keys(geometry.faces);
  for (const face of faces) {
    // Not marked as normalized: glTF-Transform 4 writes sparse normalized values as zeros.
    const moved = accessor('VEC3', Int8Array.from(geometry.faces[face], (v) => clamp(Math.round(v / FACE_STEP), -127, 127))).setSparse(true);
    primitive.addTarget(doc.createPrimitiveTarget(face).setAttribute('POSITION', moved));
  }
  if (faces.length) mesh.setExtras({ targetNames: faces }).setWeights(faces.map(() => 0));
  return mesh;
}

/* ------------------------------ Clips ------------------------------ */

/** Clips whose finger motion is left out, so the hand stays open. "Yes" is a thumbs-up, which nobody here would make. */
const OPEN_HANDS = new Set(['Yes']);
const FINGER = /^(thumb|index|middle|ring|pinky)_/;

/** Copies clips onto the packed skeleton: rotations as 16-bit, and hip travel. Everything else in them is constant. */
function copyClips(from, doc, buffer, bones, scale) {
  let count = 0;
  for (const source of from.getRoot().listAnimations()) {
    const clip = doc.createAnimation(plain(source.getName()));
    for (const channel of source.listChannels()) {
      const bone = channel.getTargetNode().getName();
      const path = channel.getTargetPath();
      if (!(path === 'rotation' || (path === 'translation' && bone === 'pelvis'))) continue;
      if (FINGER.test(bone) && OPEN_HANDS.has(plain(source.getName()))) continue;
      const sampler = channel.getSampler();
      const input = doc.createAccessor().setType('SCALAR').setArray(Float32Array.from(sampler.getInput().getArray())).setBuffer(buffer);
      const values = sampler.getOutput().getArray();
      const output = doc.createAccessor().setBuffer(buffer);
      if (path === 'rotation') output.setType('VEC4').setArray(Int16Array.from(values, (v) => Math.round(clamp(v, -1, 1) * 32767))).setNormalized(true);
      else output.setType('VEC3').setArray(Float32Array.from(values, (v) => v * scale));
      const copy = doc.createAnimationSampler().setInput(input).setOutput(output).setInterpolation(sampler.getInterpolation());
      clip.addSampler(copy).addChannel(doc.createAnimationChannel().setTargetNode(bones.get(bone)).setTargetPath(path).setSampler(copy));
    }
    count += 1;
  }
  return count;
}

/** Many clips share the same key times. Storing each list once saves a third of the clip data. */
function shareTimes(doc) {
  const seen = new Map();
  for (const animation of doc.getRoot().listAnimations()) {
    for (const sampler of animation.listSamplers()) {
      const input = sampler.getInput();
      const key = Array.from(input.getArray(), (v) => v.toFixed(5)).join(',');
      const first = seen.get(key);
      if (first && first !== input) {
        sampler.setInput(first);
        if (input.listParents().filter((parent) => parent.propertyType !== 'Root').length === 0) input.dispose();
      } else seen.set(key, input);
    }
  }
}

/* ------------------------- Sharing the clips ----------------------- */

const times = (a, b) => [
  a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
  a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
  a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
  a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
];
const undo = ([x, y, z, w]) => [-x, -y, -z, w];
const unit = (q) => q.map((v) => v / Math.hypot(...q));
const angle = (a, b) => (2 * Math.acos(Math.min(1, Math.abs(a.reduce((sum, v, i) => sum + v * b[i], 0)))) * 180) / Math.PI;

/** Reads a bone's local value at a time. Bones a clip leaves alone rest where the skeleton has them. */
function reader(doc) {
  const rest = new Map(doc.getRoot().listNodes().map((node) => [node.getName(), node]));
  const clips = new Map(doc.getRoot().listAnimations().map((clip) => [plain(clip.getName()), new Map(clip.listChannels().map((channel) => [`${channel.getTargetNode().getName()}.${channel.getTargetPath()}`, channel.getSampler()]))]));
  return {
    names: [...clips.keys()],
    parentOf: (bone) => rest.get(bone)?.getParentNode()?.getName(),
    length: (clip) => Math.max(...[...clips.get(clip).values()].map((sampler) => sampler.getInput().getMax([])[0])),
    at(clip, bone, path, t) {
      const sampler = clips.get(clip).get(`${bone}.${path}`);
      if (!sampler) return path === 'rotation' ? rest.get(bone).getRotation() : rest.get(bone).getTranslation();
      const keys = sampler.getInput().getArray();
      let k = 0;
      while (k < keys.length - 2 && keys[k + 1] < t) k += 1;
      const [a, b] = [sampler.getOutput().getElement(k, []), sampler.getOutput().getElement(Math.min(k + 1, keys.length - 1), [])];
      const u = keys.length > 1 ? clamp((t - keys[k]) / (keys[k + 1] - keys[k]), 0, 1) : 0;
      const sign = path === 'rotation' && a.reduce((sum, v, i) => sum + v * b[i], 0) < 0 ? -1 : 1;
      const mixed = a.map((v, i) => v * (1 - u) + sign * b[i] * u);
      return path === 'rotation' ? unit(mixed) : mixed;
    },
  };
}

/**
 * Solves for what turns the first body's clips into the second's. Both were retargeted from the same source, so
 * their bones differ by a fixed turn: theirs = undo(turn of parent) x ours x turn of bone. Hip travel differs by a ratio.
 */
function solveTurns(ours, theirs, order) {
  const turns = new Map();
  const samples = ours.flatMap((from, i) => from.names.flatMap((clip) => Array.from({ length: 8 }, (_, k) => ({ from, to: theirs[i], clip, t: (from.length(clip) * k) / 8 }))));
  const errors = [];
  let across = 0;
  let own = 0;
  for (const bone of order) {
    const parent = turns.get(ours[0].parentOf(bone)) ?? [0, 0, 0, 1];
    const sum = [0, 0, 0, 0];
    const wanted = samples.map(({ from, to, clip, t }) => {
      const a = from.at(clip, bone, 'rotation', t);
      const b = to.at(clip, bone, 'rotation', t);
      const turn = times(times(undo(a), parent), b);
      const sign = sum.reduce((total, v, i) => total + v * turn[i], 0) < 0 ? -1 : 1;
      turn.forEach((v, i) => (sum[i] += v * sign));
      return { a, b };
    });
    const turn = unit(sum);
    turns.set(bone, turn);
    wanted.forEach(({ a, b }) => errors.push(angle(times(times(undo(parent), a), turn), b)));
  }
  for (const { from, to, clip, t } of samples) {
    const a = from.at(clip, 'pelvis', 'translation', t);
    const b = to.at(clip, 'pelvis', 'translation', t);
    a.forEach((v, i) => {
      across += v * b[i];
      own += v * v;
    });
  }
  errors.sort((a, b) => a - b);
  return { turns, travel: across / own, typical: errors[Math.floor(errors.length / 2)], worst: errors[errors.length - 1], most: errors[Math.floor(errors.length * 0.99)] };
}

/* ------------------------------- Pack ------------------------------ */

const files = [];

async function readBody(name) {
  const [full, crowd, ...clips] = await Promise.all(['', '_lod1', '_clips_a', '_clips_b'].map((part) => io.read(join(input, `${name}${part}.glb`))));
  const mesh = full.getRoot().listMeshes()[0];
  let height = 0;
  for (const primitive of mesh.listPrimitives()) if (plain(primitive.getMaterial().getName()) === 'skin') height = Math.max(height, primitive.getAttribute('POSITION').getMax([])[1]);
  const materials = Object.fromEntries(full.getRoot().listMaterials().map((material) => [placeName(plain(material.getName()), name), material]));
  return { name, full, crowd, clips, mesh, materials, scale: BASE_HEIGHT[name] / height };
}

/** Reads the written file back and stops if any face shape came out empty. */
async function checkFaces(path) {
  const written = await io.read(path);
  const [mesh] = written.getRoot().listMeshes().filter((entry) => entry.getName() === 'full_body');
  const names = mesh.getExtras().targetNames;
  mesh.listPrimitives()[0].listTargets().forEach((target, i) => {
    const most = target.getAttribute('POSITION').getArray().reduce((max, v) => Math.max(max, Math.abs(v)), 0) * FACE_STEP;
    if (most < 0.002) throw new Error(`${path}: the face shape "${names[i]}" is empty`);
  });
}

/** The skin's average colour where the body actually uses it. The game divides by this to reach a person's own tone. */
function averageTone(mesh, skinColour) {
  const tone = [0, 0, 0];
  let count = 0;
  const uv = mesh.listPrimitives().find((primitive) => plain(primitive.getMaterial().getName()) === 'skin').getAttribute('TEXCOORD_0');
  for (let i = 0; i < uv.getCount(); i += 1) {
    const [x, y] = uv.getElement(i, []).map((v) => clamp(Math.floor(v * SKIN), 0, SKIN - 1));
    if (inMouth(x, y)) continue;
    count += 1;
    for (let k = 0; k < 3; k += 1) tone[k] += toLinear(skinColour[(y * SKIN + x) * 3 + k] / 255);
  }
  return tone.map((v) => Number((v / count).toFixed(4)));
}

async function pack({ name, full, crowd, clips, mesh, materials, scale }, shared) {
  const used = await usedSkin([mesh, crowd.getRoot().listMeshes()[0]], SKIN);
  const png = (part) => readFileSync(join(input, `${name}_old_${part}.png`));
  const young = await bodySheets(name, { materials, albedo: materials.skin.getBaseColorTexture(), normals: materials.skin.getNormalTexture(), used, withPacked: true });
  const old = await bodySheets(`${name}_old`, { materials, albedo: png('albedo'), normals: png('normal'), used, withPacked: false });
  files.push(...young.paths, ...old.paths);

  const doc = new Document();
  doc.createExtension(KHRMeshQuantization).setRequired(true);
  const buffer = doc.createBuffer();
  const scene = doc.createScene(name);

  // Skeleton: same joints, scaled to the base height.
  const skin = full.getRoot().listSkins()[0];
  const bones = new Map();
  const copyBone = (node) => {
    const copy = doc.createNode(node.getName()).setTranslation(node.getTranslation().map((v) => v * scale)).setRotation(node.getRotation());
    bones.set(node.getName(), copy);
    node.listChildren().filter((child) => !child.getMesh()).forEach((child) => copy.addChild(copyBone(child)));
    return copy;
  };
  const joints = skin.listJoints();
  const rig = doc.createNode(`${name}_rig`);
  scene.addChild(rig);
  rig.addChild(copyBone(joints.find((joint) => !joints.includes(joint.getParentNode()))));
  const inverse = Float32Array.from(skin.getInverseBindMatrices().getArray(), (v, i) => (i % 16 >= 12 && i % 16 <= 14 ? v * scale : v));
  const packedSkin = doc.createSkin(name).setInverseBindMatrices(doc.createAccessor().setType('MAT4').setArray(inverse).setBuffer(buffer));
  joints.forEach((joint) => packedSkin.addJoint(bones.get(joint.getName())));
  packedSkin.setSkeleton(bones.get('root'));

  // Meshes, full and crowd: the solid part, and one cut-out part per hairstyle.
  const order = joints.map((joint) => joint.getName());
  const looks = { body: doc.createMaterial('body'), hair: doc.createMaterial('hair') };
  const report = {};
  for (const [detail, source] of [['full', full], ['crowd', crowd]]) {
    const names = source.getRoot().listSkins()[0].listJoints().map((joint) => joint.getName());
    const jointMap = names.map((joint) => order.indexOf(joint));
    if (jointMap.includes(-1)) throw new Error(`${detail}: skeletons differ`);
    const from = source.getRoot().listMeshes()[0];
    const styles = from.listPrimitives().map((primitive) => plain(primitive.getMaterial().getName())).filter((part) => part.startsWith('hair_'));
    const add = (label, parts, look) => {
      const geometry = mergeParts(from, parts, name, jointMap, scale);
      rig.addChild(doc.createNode(label).setMesh(writeMesh(doc, buffer, label, geometry, look)).setSkin(packedSkin));
      report[label] = geometry.index.length / 3;
    };
    add(`${detail}_body`, ['skin', 'eyes', 'teeth', ...Object.keys(CLOTH)], looks.body);
    for (const style of styles) add(`${detail}_${style}`, [style, 'eyebrows', 'eyelashes'], looks.hair);
  }

  const extras = { positionRange: POSITION_RANGE, faceStep: FACE_STEP, skinTone: averageTone(mesh, young.skinColour), oldSkinTone: averageTone(mesh, old.skinColour) };
  if (shared) {
    const { turns, travel, typical, most, worst } = solveTurns(shared.clips.map(reader), clips.map(reader), order);
    extras.clipTurns = Object.fromEntries([...turns].map(([bone, turn]) => [bone, turn.map((v) => Number(v.toFixed(5)))]));
    extras.clipTravel = Number(((travel * scale) / shared.scale).toFixed(5));
    console.log(`${name} on ${shared.name}'s clips: half within ${typical.toFixed(2)} degrees, 99% within ${most.toFixed(2)}, worst ${worst.toFixed(2)}; hip travel x${extras.clipTravel}`);
  } else {
    await Promise.all(clips.map((clip) => clip.transform(resample({ tolerance: 0.0015 }))));
    const count = clips.reduce((sum, clip) => sum + copyClips(clip, doc, buffer, bones, scale), 0);
    shareTimes(doc);
    console.log(`${name}: ${count} clips`);
  }
  rig.setExtras(extras);

  const path = join(models, `${name}.glb`);
  await io.write(path, doc);
  await checkFaces(path);
  files.push(path);
  console.log(name, `scale ${scale.toFixed(4)}, triangles`, report, 'tones', extras.skinTone, extras.oldSkinTone);
}

mkdirSync(textures, { recursive: true });
const [first, ...others] = await Promise.all(BODIES.map(readBody));
files.push(await hairSheet(Object.assign({}, ...others.map((body) => body.materials), first.materials)));
// The other bodies are solved against the first one's clips, so they go before its clips are thinned.
for (const body of others) await pack(body, first);
await pack(first, null);
const sizes = files.map((file) => [file, statSync(file).size]);
sizes.forEach(([file, size]) => console.log(`${(size / 1024).toFixed(0).padStart(6)} KB  ${file}`));
console.log(`${((sizes.reduce((sum, [, size]) => sum + size, 0) * 4) / 3 / 1e6).toFixed(2)} MB inside the page`);
