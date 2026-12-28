// Prints what is in a GLB: node names, triangles for each mesh and material, bone count, file size.
//
//     node tools/glb_info.js src/assets/models/fem.glb

import { readFileSync } from 'node:fs';

const files = process.argv.slice(2);
if (files.length === 0) {
  console.error('Usage: node tools/glb_info.js <file.glb> [...]');
  process.exit(1);
}

for (const file of files) {
  const bytes = readFileSync(file);
  if (bytes.toString('latin1', 0, 4) !== 'glTF') throw new Error(`${file} is not a GLB`);
  // The JSON chunk is always first: 12 bytes of file header, then its length and type.
  const gltf = JSON.parse(bytes.toString('utf8', 20, 20 + bytes.readUInt32LE(12)));
  const triangles = ({ indices, attributes, mode = 4 }) => {
    const count = gltf.accessors[indices ?? attributes.POSITION].count;
    if (mode === 4) return count / 3;
    return mode === 5 || mode === 6 ? count - 2 : 0;
  };
  console.log(`${file}: ${bytes.length} bytes`);
  console.log(`  nodes: ${(gltf.nodes ?? []).map((node) => node.name ?? '(unnamed)').join(', ')}`);
  for (const mesh of gltf.meshes ?? []) {
    for (const primitive of mesh.primitives) {
      console.log(`  ${mesh.name ?? '(unnamed)'} / ${gltf.materials?.[primitive.material]?.name ?? '(no material)'}: ${triangles(primitive)} triangles`);
    }
  }
  console.log(`  bones: ${new Set((gltf.skins ?? []).flatMap((skin) => skin.joints)).size}`);
}
