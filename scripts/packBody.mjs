/* ================================================================== */
/*  Turns the Blender tools' output for one body into what the game    */
/*  ships: one GLB (full body, crowd body, skeleton, all clips) and    */
/*  four small textures.                                               */
/*                                                                     */
/*    node scripts/packBody.mjs real_masc                              */
/*                                                                     */
/*  - Six materials become two: "body" (skin, underlayer, eyes; solid) */
/*    and "hair" (hair, brows, lashes; cut out). Two draw calls.       */
/*  - The crowd body uses the same textures.                           */
/*  - Every body is scaled to the game's base height, so a person's    */
/*    look.scale means the same on all of them.                        */
/* ================================================================== */

import { mkdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { Document, NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS, KHRMeshQuantization } from '@gltf-transform/extensions';
import { resample } from '@gltf-transform/functions';
import sharp from 'sharp';

const BASE_HEIGHT = 1.8292;
/** Positions are stored as 16-bit fractions of this many metres. */
const POSITION_RANGE = 2;

const SKIN = 1024;
/** Where each source material goes in its sheet: x, y, width, height in pixels. */
const SHEETS = {
  body: { width: SKIN, height: SKIN + 256, places: { skin: [0, 0, SKIN, SKIN], eyes: [16, SKIN + 16, 224, 224], underlayer: [288, SKIN + 32, 192, 192] } },
  hair: { width: 768, height: 512, places: { hair: [0, 0, 512, 512], eyebrows: [520, 8, 240, 240], eyelashes: [520, 264, 240, 240] } },
};
const SHEET_OF = Object.fromEntries(Object.entries(SHEETS).flatMap(([sheet, { places }]) => Object.keys(places).map((name) => [name, sheet])));

const name = process.argv[2] ?? 'real_masc';
const input = process.argv[3] ?? join('build', 'bodies');
const models = join('src', 'assets', 'models');
const textures = join('src', 'assets', 'bodies');
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const plain = (label) => label.split('.')[0];

/* ----------------------------- Textures ---------------------------- */

const toLinear = (v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);

async function raw(texture, width, height, channels) {
  let image = sharp(texture.getImage()).resize(width, height, { fit: 'fill' });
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
  const path = join(textures, `${name}_${file}.webp`);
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

/** Solid sheet: colour, normal, and a packed map (R cavity, G roughness, B how much of this is skin). */
async function bodySheets(materials, meshes) {
  const sheet = SHEETS.body;
  const { skin, eyes, underlayer } = materials;
  const { places } = sheet;
  const colour = blank(sheet, 3, [120, 90, 70]);
  const skinColour = await levelSkin(await raw(skin.getBaseColorTexture(), places.skin[2], places.skin[3], 3), places.skin[2], places.skin[3]);
  const used = await usedSkin(meshes, SKIN);
  const skinNormal = await raw(skin.getNormalTexture(), places.skin[2], places.skin[3], 3);
  const plainSkin = [205, 163, 135];
  for (let i = 0; i < used.length; i += 1) {
    if (used[i]) continue;
    for (let k = 0; k < 3; k += 1) {
      skinColour[i * 3 + k] = plainSkin[k];
      skinNormal[i * 3 + k] = k === 2 ? 255 : 128;
    }
  }
  paste(sheet, colour, 3, places.skin, skinColour);
  paste(sheet, colour, 3, places.eyes, await raw(eyes.getBaseColorTexture(), places.eyes[2], places.eyes[3], 3));
  const cloth = underlayer.getBaseColorFactor().slice(0, 3).map((v) => Math.round(255 * (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055)));
  paste(sheet, colour, 3, places.underlayer, flat(places.underlayer[2], places.underlayer[3], cloth));

  const normal = blank(sheet, 3, [128, 128, 255]);
  paste(sheet, normal, 3, places.skin, skinNormal);

  const packed = blank(sheet, 3, [255, 160, 255]);
  const arm = await raw(skin.getMetallicRoughnessTexture(), places.skin[2], places.skin[3], 3);
  for (let i = 2; i < arm.length; i += 3) arm[i] = 255;
  paste(sheet, packed, 3, places.skin, arm);
  paste(sheet, packed, 3, [0, SKIN, sheet.width, 256], flat(sheet.width, 256, [255, 242, 0]));
  paste(sheet, packed, 3, places.eyes, flat(places.eyes[2], places.eyes[3], [255, 36, 0]));

  const paths = [await save('albedo', colour, sheet, 3, 80), await save('normal', normal, sheet, 3, 68), await save('arm', packed, sheet, 3, 62, 0.5)];
  return { paths, skinColour };
}

/** Cut-out sheet, in grey with an average brightness of one half, so a person's hair colour can tint it. */
async function hairSheet(materials) {
  const sheet = SHEETS.hair;
  const data = blank(sheet, 4, [128, 128, 128, 0]);
  for (const [part, place] of Object.entries(sheet.places)) {
    const source = await raw(materials[part].getBaseColorTexture(), place[2], place[3], 4);
    let sum = 0;
    let weight = 0;
    const luma = (i) => 0.3 * source[i] + 0.6 * source[i + 1] + 0.1 * source[i + 2];
    for (let i = 0; i < source.length; i += 4) {
      sum += luma(i) * source[i + 3];
      weight += source[i + 3];
    }
    const mean = Math.max(1, sum / Math.max(1, weight));
    for (let i = 0; i < source.length; i += 4) {
      const grey = Math.min(255, Math.round((luma(i) / mean) * 128));
      source[i] = source[i + 1] = source[i + 2] = source[i + 3] > 8 ? grey : 128;
    }
    paste(sheet, data, 4, place, source);
  }
  return save('hair', data, sheet, 4, 72);
}

/* ----------------------------- Geometry ---------------------------- */

const clamp = (v, low, high) => Math.min(high, Math.max(low, v));

/** Merges the parts of a mesh that share a sheet, moving their texture coordinates to their place on it. */
function mergeParts(mesh, sheetName, jointMap, scale) {
  const sheet = SHEETS[sheetName];
  const out = { position: [], normal: [], uv: [], joints: [], weights: [], index: [] };
  for (const primitive of mesh.listPrimitives()) {
    const part = plain(primitive.getMaterial().getName());
    if (SHEET_OF[part] !== sheetName) continue;
    const [px, py, pw, ph] = sheet.places[part];
    const base = out.position.length / 3;
    const get = (semantic) => primitive.getAttribute(semantic);
    const count = get('POSITION').getCount();
    const p = [];
    for (let i = 0; i < count; i += 1) {
      out.position.push(...get('POSITION').getElement(i, p).map((v) => v * scale));
      out.normal.push(...get('NORMAL').getElement(i, p));
      const [u, v] = part === 'underlayer' ? [0.5, 0.5] : get('TEXCOORD_0').getElement(i, []);
      out.uv.push((px + clamp(u, 0, 1) * pw) / sheet.width, (py + clamp(v, 0, 1) * ph) / sheet.height);
      out.joints.push(...get('JOINTS_0').getElement(i, []).map((joint) => jointMap[joint]));
      const weights = get('WEIGHTS_0').getElement(i, []);
      const total = weights.reduce((sum, w) => sum + w, 0) || 1;
      const bytes = weights.map((w) => Math.round((w / total) * 255));
      bytes[bytes.indexOf(Math.max(...bytes))] += 255 - bytes.reduce((sum, w) => sum + w, 0);
      out.weights.push(...bytes);
    }
    const indices = primitive.getIndices();
    for (let i = 0; i < indices.getCount(); i += 1) out.index.push(base + indices.getScalar(i));
  }
  return out;
}

function writePrimitive(doc, buffer, geometry, material) {
  const accessor = (type, array, normalized = false) => doc.createAccessor().setType(type).setArray(array).setNormalized(normalized).setBuffer(buffer);
  const count = geometry.position.length / 3;
  return doc
    .createPrimitive()
    .setMaterial(material)
    .setAttribute('POSITION', accessor('VEC3', Int16Array.from(geometry.position, (v) => Math.round(clamp(v / POSITION_RANGE, -1, 1) * 32767)), true))
    .setAttribute('NORMAL', accessor('VEC3', Int8Array.from(geometry.normal, (v) => Math.round(clamp(v, -1, 1) * 127)), true))
    .setAttribute('TEXCOORD_0', accessor('VEC2', Uint16Array.from(geometry.uv, (v) => Math.round(v * 65535)), true))
    .setAttribute('JOINTS_0', accessor('VEC4', Uint8Array.from(geometry.joints)))
    .setAttribute('WEIGHTS_0', accessor('VEC4', Uint8Array.from(geometry.weights), true))
    .setIndices(accessor('SCALAR', count < 65535 ? Uint16Array.from(geometry.index) : Uint32Array.from(geometry.index)));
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

/* ------------------------------- Pack ------------------------------ */

async function main() {
  mkdirSync(textures, { recursive: true });
  const [full, crowd, clipsA, clipsB] = await Promise.all(['', '_lod1', '_clips_a', '_clips_b'].map((part) => io.read(join(input, `${name}${part}.glb`))));
  const mesh = full.getRoot().listMeshes()[0];
  const materials = Object.fromEntries(full.getRoot().listMaterials().map((material) => [plain(material.getName()), material]));

  let height = 0;
  for (const primitive of mesh.listPrimitives()) if (plain(primitive.getMaterial().getName()) === 'skin') height = Math.max(height, primitive.getAttribute('POSITION').getMax([])[1]);
  const scale = BASE_HEIGHT / height;

  const { paths, skinColour } = await bodySheets(materials, [mesh, crowd.getRoot().listMeshes()[0]]);
  paths.push(await hairSheet(materials));

  // The skin's average colour where the body actually uses it. The game divides by this to reach a person's own tone.
  const tone = [0, 0, 0];
  const uv = mesh.listPrimitives().find((primitive) => plain(primitive.getMaterial().getName()) === 'skin').getAttribute('TEXCOORD_0');
  for (let i = 0; i < uv.getCount(); i += 1) {
    const [u, v] = uv.getElement(i, []);
    const at = (clamp(Math.floor(v * SKIN), 0, SKIN - 1) * SKIN + clamp(Math.floor(u * SKIN), 0, SKIN - 1)) * 3;
    for (let k = 0; k < 3; k += 1) tone[k] += toLinear(skinColour[at + k] / 255) / uv.getCount();
  }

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

  // Meshes: full and crowd, each as a solid part and a cut-out part.
  const order = joints.map((joint) => joint.getName());
  const looks = { body: doc.createMaterial('body'), hair: doc.createMaterial('hair') };
  const report = {};
  for (const [detail, source] of [['full', full], ['crowd', crowd]]) {
    const names = source.getRoot().listSkins()[0].listJoints().map((joint) => joint.getName());
    const jointMap = names.map((joint) => order.indexOf(joint));
    if (jointMap.includes(-1)) throw new Error(`${detail}: skeletons differ`);
    for (const part of ['body', 'hair']) {
      const geometry = mergeParts(source.getRoot().listMeshes()[0], part, jointMap, scale);
      const label = `${detail}_${part}`;
      rig.addChild(doc.createNode(label).setMesh(doc.createMesh(label).addPrimitive(writePrimitive(doc, buffer, geometry, looks[part]))).setSkin(packedSkin));
      report[label] = geometry.index.length / 3;
    }
  }
  rig.setExtras({ positionRange: POSITION_RANGE, skinTone: tone.map((v) => Number(v.toFixed(4))) });

  await Promise.all([clipsA, clipsB].map((clips) => clips.transform(resample({ tolerance: 0.0015 }))));
  const count = copyClips(clipsA, doc, buffer, bones, scale) + copyClips(clipsB, doc, buffer, bones, scale);
  shareTimes(doc);

  const path = join(models, `${name}.glb`);
  await io.write(path, doc);
  const sizes = [path, ...paths].map((file) => [file, statSync(file).size]);
  console.log(`scale ${scale.toFixed(4)}, triangles`, report, `clips ${count}, skin tone`, tone.map((v) => v.toFixed(3)).join(' '));
  sizes.forEach(([file, size]) => console.log(`${(size / 1024).toFixed(0).padStart(6)} KB  ${file}`));
  console.log(`${((sizes.reduce((sum, [, size]) => sum + size, 0) * 4) / 3 / 1e6).toFixed(2)} MB inside the page`);
}

await main();
