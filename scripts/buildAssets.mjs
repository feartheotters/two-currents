/* ================================================================== */
/*  One-off asset pipeline. Turns the raw CC0 downloads into the       */
/*  small files the game embeds. Run: node scripts/buildAssets.mjs     */
/*  <rawDir>.  Sources and licences are listed in CREDITS.md.          */
/* ================================================================== */

import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { NodeIO } from '@gltf-transform/core';
import { EXTMeshoptCompression, KHRMeshQuantization } from '@gltf-transform/extensions';
import { dedup, prune, resample, simplify, weld } from '@gltf-transform/functions';
import { MeshoptDecoder, MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer';
import sharp from 'sharp';

const RAW = process.argv[2] ?? '/tmp/assets';
const OUT_MODELS = 'src/assets/models';
const OUT_TEX = 'src/assets/tex';

/* ------------------------------ Models ----------------------------- */

const UAL1 = join(RAW, 'Animation Library[Standard]/Godot/AnimationLibrary_Godot_Standard.glb');
const UAL2 = join(RAW, 'Universal Animation Library 2 [Standard]/Unreal-Godot/UAL2_Standard.glb');
const FEM = join(RAW, 'Universal Animation Library 2 [Standard]/Female Mannequin/Unreal-Godot/Mannequin_F.glb');

const KEEP_A = ['Idle_Loop', 'Idle_Talking_Loop', 'Walk_Loop', 'Jog_Fwd_Loop', 'Sprint_Loop', 'Jump_Start', 'Jump_Loop', 'Jump_Land', 'Sitting_Enter', 'Sitting_Idle_Loop', 'Sitting_Talking_Loop', 'Sitting_Exit', 'Interact', 'PickUp_Table', 'Swim_Fwd_Loop', 'Swim_Idle_Loop', 'Fixing_Kneeling'];
const KEEP_B = ['Farm_Harvest', 'Idle_FoldArms_Loop', 'Yes', 'Walk_Carry_Loop', 'Consume'];

/** The first library uses Blender "DEF-" bone names; the bases use Unreal names. Same rig. */
function unrealName(name) {
  const fixed = { 'DEF-hips': 'pelvis', 'DEF-neck': 'neck_01', 'DEF-head': 'Head' };
  if (fixed[name]) return fixed[name];
  const side = name.endsWith('.L') ? '_l' : name.endsWith('.R') ? '_r' : '';
  const core = name.replace(/^DEF-/, '').replace(/\.[LR]$/, '');
  const limbs = { shoulder: 'clavicle', upper_arm: 'upperarm', forearm: 'lowerarm', hand: 'hand', thigh: 'thigh', shin: 'calf', foot: 'foot', toe: 'ball' };
  if (limbs[core]) return limbs[core] + side;
  const spine = core.match(/^spine\.00(\d)$/);
  if (spine) return `spine_0${spine[1]}`;
  const finger = core.match(/^(?:f_)?(index|middle|ring|pinky|thumb)\.0(\d)$/);
  if (finger) return `${finger[1]}_0${finger[2]}${side}`;
  return name;
}

const FINGER = /^(index|middle|ring|pinky|thumb)_/;

/** Keep rotations for body bones and translation for the pelvis only. */
function slimAnimations(doc, keep) {
  const root = doc.getRoot();
  root.listNodes().forEach((node) => node.setName(unrealName(node.getName())));
  for (const anim of root.listAnimations()) {
    if (!keep.includes(anim.getName())) {
      anim.listChannels().forEach((channel) => channel.dispose());
      anim.listSamplers().forEach((sampler) => sampler.dispose());
      anim.dispose();
      continue;
    }
    for (const channel of anim.listChannels()) {
      const bone = channel.getTargetNode()?.getName() ?? '';
      const path = channel.getTargetPath();
      const wanted = !FINGER.test(bone) && (path === 'rotation' || (path === 'translation' && bone === 'pelvis'));
      if (!wanted) {
        const sampler = channel.getSampler();
        channel.dispose();
        if (sampler && sampler.listParents().filter((p) => p.propertyType === 'AnimationChannel').length === 0) sampler.dispose();
      }
    }
  }
}

function dropMeshes(doc) {
  const root = doc.getRoot();
  root.listNodes().forEach((node) => {
    node.setMesh(null);
    node.setSkin(null);
  });
  root.listMeshes().forEach((mesh) => mesh.dispose());
  root.listSkins().forEach((skin) => skin.dispose());
  root.listMaterials().forEach((material) => material.dispose());
}

/** Normals are recomputed and the body is flat-coloured, so normals and UVs are dead weight. */
function stripSurfaceAttributes(doc) {
  for (const mesh of doc.getRoot().listMeshes()) {
    for (const prim of mesh.listPrimitives()) {
      for (const semantic of prim.listSemantics()) {
        if (semantic === 'NORMAL' || semantic.startsWith('TEXCOORD')) prim.setAttribute(semantic, null);
      }
    }
  }
}

function dropAnimations(doc) {
  for (const anim of doc.getRoot().listAnimations()) {
    anim.listChannels().forEach((channel) => channel.dispose());
    anim.listSamplers().forEach((sampler) => sampler.dispose());
    anim.dispose();
  }
}

async function buildModels() {
  await MeshoptEncoder.ready;
  await MeshoptDecoder.ready;
  await MeshoptSimplifier.ready;
  const io = new NodeIO().registerExtensions([EXTMeshoptCompression, KHRMeshQuantization]).registerDependencies({ 'meshopt.encoder': MeshoptEncoder, 'meshopt.decoder': MeshoptDecoder });
  // Clips are written uncompressed: meshopt needs WebAssembly, which locked-down previews refuse.

  const clipsA = await io.read(UAL1);
  slimAnimations(clipsA, KEEP_A);
  dropMeshes(clipsA);
  await clipsA.transform(resample({ tolerance: 0.002 }), prune({ keepLeaves: true }), dedup());
  await io.write(join(OUT_MODELS, 'clips_a.glb'), clipsA);

  const clipsB = await io.read(UAL2);
  slimAnimations(clipsB, KEEP_B);
  dropMeshes(clipsB);
  await clipsB.transform(resample({ tolerance: 0.002 }), prune({ keepLeaves: true }), dedup());
  await io.write(join(OUT_MODELS, 'clips_b.glb'), clipsB);

  // Bodies keep plain float positions in metres: the character factory grows garments from them.
  const masc = await io.read(UAL2);
  dropAnimations(masc);
  stripSurfaceAttributes(masc);
  await masc.transform(weld(), prune({ keepLeaves: true }), dedup());
  await io.write(join(OUT_MODELS, 'masc.glb'), masc);

  const fem = await io.read(FEM);
  stripSurfaceAttributes(fem);
  await fem.transform(weld(), simplify({ simplifier: MeshoptSimplifier, ratio: 0.6, error: 0.004 }), prune({ keepLeaves: true }), dedup());
  await io.write(join(OUT_MODELS, 'fem.glb'), fem);
}

/* ------------------------------ Textures --------------------------- */

const TEXTURES = [
  { out: 'earth', src: 'red_laterite_soil_stones' },
  { out: 'forest', src: 'forest_leaves_03' },
  { out: 'mud', src: 'brown_mud_leaves_01' },
  { out: 'thatch', src: 'thatch_roof_angled', tint: { r: 176, g: 140, b: 88 }, brightness: 1.35 },
  { out: 'bark', src: 'bark_brown_02' },
  { out: 'planks', src: 'dark_planks', tint: { r: 150, g: 112, b: 78 }, brightness: 1.15 },
];

async function buildTextures() {
  for (const tex of TEXTURES) {
    const base = join(RAW, 'tex', tex.src);
    let albedo = sharp(`${base}_diff.jpg`).resize(1024, 1024);
    if (tex.tint) albedo = albedo.modulate({ brightness: tex.brightness ?? 1 }).tint(tex.tint);
    await albedo.webp({ quality: 72 }).toFile(join(OUT_TEX, `${tex.out}_albedo.webp`));
    await sharp(`${base}_nor_gl.jpg`).resize(1024, 1024).webp({ quality: 52 }).toFile(join(OUT_TEX, `${tex.out}_normal.webp`));
    await sharp(`${base}_arm.jpg`).resize(1024, 1024).webp({ quality: 55 }).toFile(join(OUT_TEX, `${tex.out}_arm.webp`));
  }
}

mkdirSync(OUT_MODELS, { recursive: true });
mkdirSync(OUT_TEX, { recursive: true });
await buildModels();
await buildTextures();
console.log('assets built');
