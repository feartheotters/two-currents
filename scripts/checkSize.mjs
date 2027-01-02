/* ================================================================== */
/*  Checks what was built against the size limits. Run after both      */
/*  builds. The web build is what ships: if one player has to download */
/*  more of it than the limit, this fails.                             */
/*  The single file is not shipped: over its limit, this only warns.   */
/* ================================================================== */

import { existsSync, readdirSync, statSync } from 'node:fs';
import { basename, join } from 'node:path';
import { playerDownload } from './playerDownload.mjs';

const MB = 1e6;
/** The most one player downloads, on Low or High, with all that loads later in play. Past this, a phone on a weak signal waits too long. */
const PLAYER_LIMIT = 25 * MB;
/** Cloudflare will not host a single file above 25 MiB. */
const FILE_LIMIT = 25 * 1024 * 1024;
/** The single file is a convenience for the Claude app. Nobody downloads it, so its limit is advice. */
const SINGLE_LIMIT = 15 * MB;

const show = (bytes) => `${(bytes / MB).toFixed(2)} MB`;
const measured = (size, limit) => `${show(size)}, limit ${show(limit)}, headroom ${size > limit ? `none, over by ${show(size - limit)}` : show(limit - size)}`;
/** On GitHub, this also puts the message at the top of the run's page. */
const flag = (kind, message) => {
  if (process.env.GITHUB_ACTIONS) console.log(`::${kind}::${message}`);
};

const files = readdirSync('dist', { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile()).map((entry) => join(entry.parentPath, entry.name));
const sizes = files.map((file) => [file, statSync(file).size]).sort((a, b) => b[1] - a[1]);
const total = sizes.reduce((sum, [, size]) => sum + size, 0);
const [largest, largestSize] = sizes[0];
const failures = [];

const { low, high, most } = playerDownload(sizes.map(([file, size]) => [basename(file), size]));
const web = `One player's download: ${measured(most, PLAYER_LIMIT)}`;
console.log(`${most > PLAYER_LIMIT ? 'FAIL' : 'PASS'}  ${web}. Low ${show(low)}, High ${show(high)}.`);
console.log(`      The whole web build is ${show(total)} in ${files.length} files, the largest:`);
sizes.slice(0, 6).forEach(([file, size]) => console.log(`      ${show(size).padStart(9)}  ${file}`));
if (most > PLAYER_LIMIT) failures.push(web);
if (largestSize > FILE_LIMIT) {
  const file = `One file is too big for the host: ${largest}, ${measured(largestSize, FILE_LIMIT)}`;
  console.log(`FAIL  ${file}`);
  failures.push(file);
}

const single = join('dist-single', 'index.html');
if (existsSync(single)) {
  const size = statSync(single).size;
  const line = `Single file (not shipped): ${measured(size, SINGLE_LIMIT)}`;
  console.log(`${size > SINGLE_LIMIT ? 'WARN' : 'PASS'}  ${line}`);
  if (size > SINGLE_LIMIT) flag('warning', `${line}. This does not fail the check.`);
}

for (const failure of failures) {
  console.error(`\nSize check failed. ${failure}`);
  flag('error', `Size check failed. ${failure}`);
}
process.exit(failures.length > 0 ? 1 : 0);
