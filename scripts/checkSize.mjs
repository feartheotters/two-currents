/* Checks what was built against the size limits. Run after both builds. Fails the check on a web build that is too big. */

import { existsSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

const MB = 1e6;
/** Everything a first visit downloads. Past this, a phone on a weak signal waits too long. */
const WEB_LIMIT = 25 * MB;
/** Cloudflare will not host a single file above 25 MiB. */
const FILE_LIMIT = 25 * 1024 * 1024;
/** The single file is a convenience for the Claude app. Over this, stop shipping it rather than hold the game back. */
const SINGLE_LIMIT = 14 * MB;

const show = (bytes) => `${(bytes / MB).toFixed(2)} MB`;
const room = (size, limit) => (size > limit ? `over by ${show(size - limit)}` : `${show(limit - size)} to spare`);
const files = readdirSync('dist', { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile()).map((entry) => join(entry.parentPath, entry.name));
const sizes = files.map((file) => [file, statSync(file).size]).sort((a, b) => b[1] - a[1]);
const total = sizes.reduce((sum, [, size]) => sum + size, 0);

console.log(`Web build: ${show(total)} in ${files.length} files (limit ${show(WEB_LIMIT)}, ${room(total, WEB_LIMIT)})`);
sizes.slice(0, 6).forEach(([file, size]) => console.log(`  ${show(size).padStart(9)}  ${file}`));

let failed = false;
if (total > WEB_LIMIT) {
  console.error('The web build is over its limit.');
  failed = true;
}
if (sizes[0][1] > FILE_LIMIT) {
  console.error(`${sizes[0][0]} is too big for the host.`);
  failed = true;
}
const single = join('dist-single', 'index.html');
if (existsSync(single)) {
  const size = statSync(single).size;
  console.log(`Single file: ${show(size)} (limit ${show(SINGLE_LIMIT)}, ${room(size, SINGLE_LIMIT)})`);
  if (size > SINGLE_LIMIT) console.log(`::warning::The single file is over ${show(SINGLE_LIMIT)}. It may not open in the Claude app any more.`);
}
process.exit(failed ? 1 : 0);
