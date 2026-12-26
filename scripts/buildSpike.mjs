/* Makes dist-spike/index.html: the normal single-file build with the test bodies embedded, opening on the comparison. */

import { mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';

const files = ['spike_male.glb', 'spike_male_lod1.glb', 'spike_male_walk.glb'];
const embedded = Object.fromEntries(files.map((file) => [file, `data:model/gltf-binary;base64,${readFileSync(`public/models/bodies/${file}`).toString('base64')}`]));
const page = readFileSync('dist/index.html', 'utf8');
const at = page.indexOf('<head>') + '<head>'.length;
mkdirSync('dist-spike', { recursive: true });
writeFileSync('dist-spike/index.html', `${page.slice(0, at)}<script>window.__SPIKE_ASSETS__=${JSON.stringify(embedded)};</script>${page.slice(at)}`);
console.log(`dist-spike/index.html  ${(statSync('dist-spike/index.html').size / 1e6).toFixed(2)} MB (game alone ${(statSync('dist/index.html').size / 1e6).toFixed(2)} MB)`);
