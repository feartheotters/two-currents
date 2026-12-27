/* What Cloudflare publishes must be the web build: a small page that loads separate files.             */
/* The single-file build writes a page with the same name. If it ever landed in the published folder,   */
/* every visitor would download 14 MB before seeing anything. This looks at the folder itself, so it    */
/* does not matter how that happened. `npm run check` builds first, then runs the tests.                 */

import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import viteConfig from '../vite.config';

const ROOT = resolve(__dirname, '..');
const read = (file: string): string => readFileSync(join(ROOT, file), 'utf8');

/** The folder Cloudflare publishes, from its own settings file rather than from what we expect. */
const wrangler = JSON.parse(read('wrangler.jsonc').replace(/^\s*\/\/.*$/gm, '')) as { assets: { directory: string } };
const PUBLISHED = resolve(ROOT, wrangler.assets.directory);
const page = join(PUBLISHED, 'index.html');

const outDir = (mode: string): string => resolve(ROOT, viteConfig({ mode, command: 'build' }).build?.outDir ?? 'dist');

/** A page that only points at other files is a few hundred bytes. */
const SMALL_PAGE = 20_000;
/** Room for a tiny snippet in the page, never for a bundle. */
const SMALL_SCRIPT = 2_000;

describe('where the builds go', () => {
  it('gives each build its own folder, and publishes the web one', () => {
    const [web, single] = [outDir('production'), outDir('single')];
    expect(PUBLISHED).toBe(web);
    expect(single).not.toBe(web);
    // Neither inside the other: a build empties its folder first.
    expect(relative(web, single).startsWith('..')).toBe(true);
    expect(relative(single, web).startsWith('..')).toBe(true);
  });

  it('makes the web build last, and looks at the result only after that', () => {
    const { scripts } = JSON.parse(read('package.json')) as { scripts: Record<string, string> };
    const steps = scripts.check.split('&&').map((step) => step.trim());
    const builds = steps.filter((step) => step.startsWith('npm run build'));
    expect(builds).toEqual(['npm run build:single', 'npm run build']);
    expect(steps.indexOf('npm test')).toBeGreaterThan(steps.lastIndexOf('npm run build'));
    expect(steps.indexOf('npm run size')).toBeGreaterThan(steps.lastIndexOf('npm run build'));
  });
});

/** Before the first build there is nothing to look at. In `npm run check` there always is: the order above sees to that. */
describe.skipIf(!existsSync(page))('the published page', () => {
  const html = existsSync(page) ? readFileSync(page, 'utf8') : '';
  const scripts = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/g)].map(([, attributes, body]) => ({ src: /\bsrc="([^"]+)"/.exec(attributes)?.[1] ?? null, body }));

  it('is small, with no bundle written into it', () => {
    expect(html.length, 'The published index.html is far too big. Has the single-file build landed in the published folder?').toBeLessThan(SMALL_PAGE);
    for (const { body } of scripts) expect(body.length, 'A script is written into the published page').toBeLessThan(SMALL_SCRIPT);
    expect(html).not.toMatch(/data:[\w/+.-]+;base64,/);
  });

  it('loads the game from a separate file with a hash in its name', () => {
    const outside = scripts.filter(({ src }) => src !== null).map(({ src }) => src as string);
    const bundle = outside.find((src) => /^\.\/assets\/index-[\w-]{8}\.js$/.test(src));
    expect(bundle, `scripts on the page: ${outside.join(', ') || 'none from a file'}`).toBeDefined();
    expect(statSync(join(PUBLISHED, bundle as string)).size).toBeGreaterThan(100_000);
    for (const [, href] of html.matchAll(/<link\b[^>]*\bhref="(\.\/[^"]+)"/g)) expect(existsSync(join(PUBLISHED, href)), href).toBe(true);
  });

  it('sits beside its models and pictures, which are files of their own', () => {
    const files = readdirSync(join(PUBLISHED, 'assets'));
    expect(files.filter((file) => file.endsWith('.glb')).length).toBeGreaterThanOrEqual(3);
    expect(files.filter((file) => file.endsWith('.webp')).length).toBeGreaterThan(30);
  });
});
