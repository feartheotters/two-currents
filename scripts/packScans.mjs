/* ================================================================== */
/*  Packs scanned plants and dead wood for the forest floor. Takes     */
/*  Poly Haven's models (CC0), cuts them down to two levels of detail, */
/*  and puts all their pictures on one sheet, so they share materials. */
/*  Run: node scripts/packScans.mjs <rawDir>                           */
/*  <rawDir>/<id>/ holds <id>.gltf, its .bin and textures/ at 2k, as   */
/*  the site names them, with the _alpha pictures of the plants.       */
/* ================================================================== */

import { readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { Document, NodeIO } from '@gltf-transform/core';
import { KHRMeshQuantization } from '@gltf-transform/extensions';
import { MeshoptSimplifier } from 'meshoptimizer';
import sharp from 'sharp';

const RAW = process.argv[2];
if (!RAW) throw new Error('Say where the downloads are: node scripts/packScans.mjs <rawDir>');

const SHEET = 2048;
/** Directions and cut-outs are half as fine as colours. */
const DATA = 1024;

/** Where each picture goes on the sheet, in dots from its top left. `dull` and `bright` bring it in line with the leaves and bark the game has. */
const CELLS = {
  calathea: { id: 'calathea_orbifolia_01', at: [0, 0, 1024, 1024], alpha: true, modulate: { brightness: 0.95, saturation: 1.05 } },
  anthurium: { id: 'anthurium_botany_01', at: [1024, 0, 1024, 1024], alpha: true },
  pachira: { id: 'pachira_aquatica_01', part: '_leaves', at: [0, 1024, 1024, 1024], alpha: true },
  log: { id: 'dead_tree_trunk_02', at: [1024, 1024, 1024, 512], modulate: { brightness: 0.8, saturation: 0.8 } },
  stump: { id: 'tree_stump_01', at: [1024, 1536, 512, 512], modulate: { brightness: 0.85 } },
  roots: { id: 'root_cluster_01', at: [1536, 1536, 512, 512], modulate: { brightness: 0.72, saturation: 0.55 } },
};
/** One flat spot of bark for thin stems, in a corner of the pachira's picture where nothing else is. */
const STEM = { at: [8, 2008, 32, 32], colour: { r: 92, g: 84, b: 52 } };

/**
 * What is packed: the parts of a scan, by the end of their names, and how many triangles the near and the far version may
 * have. `tops` are parts with leaves, the rest is stem.
 */
const THINGS = {
  calathea_big: { cell: 'calathea', parts: ['_a'], near: 1500, far: 420 },
  calathea_small: { cell: 'calathea', parts: ['_c'], near: 800, far: 260 },
  anthurium_big: { cell: 'anthurium', parts: ['_01_a'], near: 1500, far: 420 },
  anthurium_small: { cell: 'anthurium', parts: ['_01_c'], near: 800, far: 260 },
  sapling_tall: { cell: 'pachira', parts: ['leaves_d'], stems: ['bark_d'], near: 2400, far: 760 },
  sapling_low: { cell: 'pachira', parts: ['leaves_b'], stems: ['bark_b'], near: 1100, far: 360 },
  log: { cell: 'log', parts: ['trunk_02'], near: 2600, far: 700 },
  stump: { cell: 'stump', parts: ['stump_01'], near: 1300, far: 500 },
  roots: { cell: 'roots', parts: ['cluster_01'], near: 2000, far: 800 },
};

/* ------------------------------ Pictures --------------------------- */

const picture = ({ id, part = '' }, kind) => join(RAW, id, 'textures', `${id}${part}_${kind}_2k.jpg`);
const grey = (file, w, h) => sharp(file).resize(w, h, { fit: 'fill' }).greyscale().raw().toBuffer();

async function packPictures() {
  const colour = Buffer.alloc(SHEET * SHEET * 3);
  const data = Buffer.alloc(DATA * DATA * 3);
  for (const cell of Object.values(CELLS)) {
    const [left, top, w, h] = cell.at;
    const albedo = await sharp(picture(cell, 'diff')).resize(w, h, { fit: 'fill' }).modulate(cell.modulate ?? {}).removeAlpha().raw().toBuffer();
    for (let y = 0; y < h; y += 1) albedo.copy(colour, ((top + y) * SHEET + left) * 3, y * w * 3, (y + 1) * w * 3);
    const share = DATA / SHEET;
    const [l, t, dw, dh] = [left * share, top * share, w * share, h * share];
    const normal = await sharp(picture(cell, 'nor_gl')).resize(dw, dh, { fit: 'fill' }).removeAlpha().raw().toBuffer();
    const alpha = cell.alpha ? await grey(picture(cell, 'alpha'), dw, dh) : null;
    for (let y = 0; y < dh; y += 1) {
      for (let x = 0; x < dw; x += 1) {
        const [to, from] = [((t + y) * DATA + l + x) * 3, (y * dw + x) * 3];
        // As in foliage_data: R and B are how the surface leans along the sheet, G is what is cut out. The sheet is read from the top down.
        data[to] = normal[from];
        data[to + 1] = alpha ? alpha[y * dw + x] : 255;
        data[to + 2] = 255 - normal[from + 1];
      }
    }
  }
  const [sx, sy, sw, sh] = STEM.at;
  for (let y = sy; y < sy + sh; y += 1) {
    for (let x = sx; x < sx + sw; x += 1) {
      colour.set([STEM.colour.r, STEM.colour.g, STEM.colour.b], (y * SHEET + x) * 3);
      data.set([128, 255, 128], (Math.floor(y / 2) * DATA + Math.floor(x / 2)) * 3);
    }
  }
  const out = (raw, size, name, quality) => sharp(raw, { raw: { width: size, height: size, channels: 3 } }).webp({ quality, effort: 6, smartSubsample: true }).toFile(`src/assets/tex/${name}.webp`);
  await out(colour, SHEET, 'scans_albedo', 74);
  await out(data, DATA, 'scans_data', 72);
}

/* ------------------------------- Shapes ---------------------------- */

const io = new NodeIO().registerExtensions([KHRMeshQuantization]);

/** One part of a scan as flat lists, with its own places on the sheet. */
function read(source, ending, cell, stem) {
  const node = source.getRoot().listNodes().find((entry) => entry.getMesh() && entry.getName().endsWith(ending));
  if (!node) throw new Error(`No part ends in ${ending}`);
  const [primitive] = node.getMesh().listPrimitives();
  const [position, normal, uv] = ['POSITION', 'NORMAL', 'TEXCOORD_0'].map((name) => primitive.getAttribute(name));
  const [left, top, w, h] = stem ? [STEM.at[0] + STEM.at[2] / 2, STEM.at[1] + STEM.at[3] / 2, 0, 0] : CELLS[cell].at;
  const count = position.getCount();
  const points = new Float32Array(count * 8);
  for (let i = 0; i < count; i += 1) {
    const [u, v] = uv.getElement(i, []);
    points.set([...position.getElement(i, []), ...normal.getElement(i, []), (left + u * w) / SHEET, (top + v * h) / SHEET], i * 8);
  }
  return { points, indices: Uint32Array.from(primitive.getIndices().getArray()) };
}

/** Fewest triangles that still look like it, by shape first and then by how its picture lies on it. */
function simplified({ points, indices }, triangles) {
  const places = new Float32Array((points.length / 8) * 3);
  const rest = new Float32Array((points.length / 8) * 5);
  for (let i = 0; i < points.length / 8; i += 1) {
    places.set(points.subarray(i * 8, i * 8 + 3), i * 3);
    rest.set(points.subarray(i * 8 + 3, i * 8 + 8), i * 5);
  }
  const target = Math.min(indices.length, triangles * 3);
  const weights = [0.15, 0.15, 0.15, 2, 2];
  const [fewer] = MeshoptSimplifier.simplifyWithAttributes(indices, places, 3, rest, 5, weights, null, target, 1, ['Prune']);
  // Leaves are many loose pieces, each with an edge of its own, which the careful way will not join.
  if (fewer.length <= target * 1.15) return { points, indices: fewer };
  const [rough] = MeshoptSimplifier.simplify(indices, places, 3, target, 1, ['Permissive', 'Prune']);
  return { points, indices: rough };
}

function joined(parts) {
  const points = [];
  const indices = [];
  for (const part of parts) {
    const seen = new Map();
    for (const index of part.indices) {
      let at = seen.get(index);
      if (at === undefined) {
        at = points.length / 8;
        seen.set(index, at);
        for (let k = 0; k < 8; k += 1) points.push(part.points[index * 8 + k]);
      }
      indices.push(at);
    }
  }
  return { points, indices };
}

async function packShapes() {
  await MeshoptSimplifier.ready;
  const packed = new Document();
  packed.createExtension(KHRMeshQuantization).setRequired(true);
  const buffer = packed.createBuffer();
  const scene = packed.createScene();
  for (const [name, { cell, parts, stems = [], near, far }] of Object.entries(THINGS)) {
    const { id } = CELLS[cell];
    const source = await io.readJSON(await jsonOf(id));
    const whole = [...parts.map((part) => read(source, part, cell, false)), ...stems.map((part) => read(source, part, cell, true))];
    const all = whole.reduce((sum, { indices }) => sum + indices.length / 3, 0);
    for (const [level, most] of [['near', near], ['far', far]]) {
      const { points, indices } = joined(whole.map((part, i) => simplified(part, Math.round(most * (i < parts.length ? (stems.length ? 0.88 : 1) : 0.12)))));
      const count = points.length / 8;
      const range = points.reduce((most_, value, i) => (i % 8 < 3 ? Math.max(most_, Math.abs(value)) : most_), 0);
      const column = (from, size, Type, scale) => Type.from({ length: count * size }, (_, i) => Math.round(points[Math.floor(i / size) * 8 + from + (i % size)] * scale));
      const accessor = (array, type) => packed.createAccessor().setArray(array).setType(type).setNormalized(true).setBuffer(buffer);
      const primitive = packed.createPrimitive()
        .setAttribute('POSITION', accessor(column(0, 3, Int16Array, 32767 / range), 'VEC3'))
        .setAttribute('NORMAL', accessor(column(3, 3, Int8Array, 127), 'VEC3'))
        .setAttribute('TEXCOORD_0', accessor(column(6, 2, Uint16Array, 65535), 'VEC2'))
        .setIndices(packed.createAccessor().setArray(Uint16Array.from(indices)).setType('SCALAR').setBuffer(buffer));
      scene.addChild(packed.createNode(`${name}_${level}`).setMesh(packed.createMesh(`${name}_${level}`).addPrimitive(primitive)).setScale([range, range, range]));
      console.log(`${name}_${level}: ${indices.length / 3} of ${all} triangles, ${count} points`);
    }
  }
  await io.write('src/assets/models/scans.glb', packed);
}

/** Reads a scan without its pictures, which are packed apart. */
async function jsonOf(id) {
  const json = JSON.parse(readFileSync(join(RAW, id, `${id}.gltf`), 'utf8'));
  const resources = Object.fromEntries(json.buffers.map(({ uri }) => [uri, new Uint8Array(readFileSync(join(RAW, id, uri)))]));
  for (const part of ['images', 'textures', 'materials', 'samplers']) delete json[part];
  json.meshes.forEach((mesh) => mesh.primitives.forEach((primitive) => delete primitive.material));
  return { json, resources };
}

await packPictures();
await packShapes();
for (const file of ['tex/scans_albedo.webp', 'tex/scans_data.webp', 'models/scans.glb']) console.log(`${(statSync(`src/assets/${file}`).size / 1024).toFixed(0).padStart(6)} KB  ${file}`);
