/* ================================================================== */
/*  Writes one labelled SVG placeholder for every slot in the image    */
/*  manifest, at src/assets/slots/<id>.svg. Run: npm run placeholders  */
/*  Real art replaces a file of the same name; nothing else changes.   */
/* ================================================================== */

import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { IMAGE_SLOTS, type ImageSlotDefinition, type Ratio } from '../src/data/images';

const OUT_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', 'src', 'assets', 'slots');

const FRAME: Record<Ratio, { width: number; height: number; fill: string; accent: string }> = {
  '3:4': { width: 300, height: 400, fill: '#5b2c0a', accent: '#D97706' },
  '16:9': { width: 640, height: 360, fill: '#1E3A5F', accent: '#7fb0e0' },
  
};

function escapeXml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function wrapWords(text: string, maxChars: number): string[] {
  const lines: string[] = [];
  let line = '';
  for (const word of text.split(' ')) {
    if (line.length > 0 && line.length + word.length + 1 > maxChars) {
      lines.push(line);
      line = word;
    } else {
      line = line.length > 0 ? `${line} ${word}` : word;
    }
  }
  return line.length > 0 ? [...lines, line] : lines;
}

function altLines(slot: ImageSlotDefinition, width: number, startY: number): string {
  return wrapWords(slot.alt, Math.floor(width / 9))
    .map((line, index) => `<text x="${width / 2}" y="${startY + index * 20}" font-size="14" fill="#F3E9D2" text-anchor="middle">${escapeXml(line)}</text>`)
    .join('');
}

function placeholderSvg(slot: ImageSlotDefinition): string {
  const { width, height, fill, accent } = FRAME[slot.ratio];
  const mid = height / 2;
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" font-family="Georgia, serif">`,
    `<rect width="${width}" height="${height}" fill="${fill}"/>`,
    `<rect x="8" y="8" width="${width - 16}" height="${height - 16}" fill="none" stroke="${accent}" stroke-width="2" stroke-dasharray="8 6"/>`,
    `<path d="M0 ${height - 40} Q ${width / 4} ${height - 70} ${width / 2} ${height - 40} T ${width} ${height - 40} V ${height} H 0 Z" fill="#1C1917" opacity="0.45"/>`,
    `<text x="${width / 2}" y="${mid - 34}" font-size="13" fill="${accent}" text-anchor="middle" letter-spacing="2">PLACEHOLDER ${slot.ratio}</text>`,
    `<text x="${width / 2}" y="${mid - 10}" font-size="16" fill="#F3E9D2" text-anchor="middle" font-weight="bold">${escapeXml(slot.id)}</text>`,
    altLines(slot, width, mid + 16),
    '</svg>',
  ].join('');
}

mkdirSync(OUT_DIR, { recursive: true });
IMAGE_SLOTS.forEach((slot) => writeFileSync(join(OUT_DIR, `${slot.id}.svg`), placeholderSvg(slot)));
console.log(`Wrote ${IMAGE_SLOTS.length} placeholders to ${OUT_DIR}`);
