/* ================================================================== */
/*  The map. A bark-cloth picture of the world, painted from the       */
/*  terrain, with the river laid over it at today's height, the ground */
/*  not yet walked left pale, and the marks made on the way. The big   */
/*  map and the small one on the HUD are the same drawing.             */
/* ================================================================== */

import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { actions, getGame } from '../app/game';
import { useUi, type HudSnapshot } from '../app/store';
import { GOAL_PIN, MAP_LABELS, MAP_LEGEND, MAP_MARKS } from '../data/mapMarks';
import { ROUTES } from '../data/places';
import { apart, gap, nearTo, VALLEY_HALF, WORLD_HALF, WORLD_SIZE, wrap } from '../data/planet';
import { LOVERS } from '../data/residents';
import { UI } from '../data/ui';
import { JAGUAR_GROUNDS } from '../data/wildlife';
import { isOpen, titleOf } from '../sim/hearths';
import { findObject, getLayout } from '../sim/layout';
import { isSeen, isSeenCell, MAP_CELL, MAP_CELLS, seenShare } from '../sim/mapping';
import { askedNow } from '../sim/goals';
import { partnerOf } from '../sim/stats';
import { groundHeight } from '../sim/terrain';
import { isLit } from '../sim/fires';
import { peakWaterLevel, routeStatus } from '../sim/water';
import type { GameState, MapRecord } from '../sim/types';
import { treesNear } from '../sim/woods';
import { BUTTON, GHOST, HEADING, PANEL } from './styles';

const INK = '#2a1d12';
const CLOTH = '#cfae7c';
const CROWN: Record<string, number> = { great_samauma: 16, samauma: 8, canopy: 4, copaiba: 4, igapo_tree: 3, acai: 2, peach_palm: 2, cacao: 2 };
const CANOE_WAYS = new Set(['igapo_channel', 'river_run']);

/* ------------------------------- Painting -------------------------- */
/*  The world is too big to paint in one go, so it is painted in       */
/*  sheets, and only where someone has been.                           */

/** Metres a side of a sheet, a whole number of map squares, and dots a side. */
const SHEET = 110;
const N = 64;
const SHEETS = WORLD_SIZE / SHEET;

interface Sheet {
  /** With one row and column to spare to the north and west, for the shading. */
  heights: Float32Array;
  /** Rows of heights done. */
  rows: number;
  land: HTMLCanvasElement | null;
  river: { level: number; canvas: HTMLCanvasElement } | null;
}

const sheets = new Map<number, Sheet>();
let haze: HTMLCanvasElement | null = null;

function blank(side: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = side;
  return canvas;
}

/** The land of one sheet: pale low ground, darker hills with a little shading, and the forest. `x0`, `z0` is its corner. */
function paintLand(heights: Float32Array, x0: number, z0: number): HTMLCanvasElement {
  const land = blank(N);
  const ctx = land.getContext('2d');
  if (!ctx) return land;
  const image = ctx.createImageData(N, N);
  for (let j = 0; j < N; j += 1) {
    for (let i = 0; i < N; i += 1) {
      const at = (j + 1) * (N + 1) + i + 1;
      const h = heights[at];
      const high = Math.min(1, Math.max(0, (h + 1) / 22));
      // Light from the north-west, as on a painted map.
      const lit = Math.min(1.12, Math.max(0.86, 1 + (h - heights[at - N - 2]) * 0.09));
      image.data.set([(214 - high * 70) * lit, (186 - high * 78) * lit, (136 - high * 74) * lit, 255], (j * N + i) * 4);
    }
  }
  ctx.putImageData(image, 0, 0);
  const k = N / SHEET;
  const { trees } = getLayout();
  ctx.fillStyle = 'rgba(72, 88, 44, 0.42)';
  for (const index of treesNear(x0 + SHEET / 2, z0 + SHEET / 2, SHEET / 2 + 20)) {
    const tree = trees[index];
    const reach = CROWN[tree.species];
    if (!reach) continue;
    ctx.beginPath();
    ctx.arc((nearTo(tree.x, x0 + SHEET / 2) - x0) * k, (nearTo(tree.z, z0 + SHEET / 2) - z0) * k, Math.max(0.7, reach * tree.scale * k * 0.6), 0, Math.PI * 2);
    ctx.fill();
  }
  return land;
}

/** The river at a given height, and, paler, the ground the flood has yet to take. */
function paintRiver(heights: Float32Array, level: number): HTMLCanvasElement {
  const canvas = blank(N);
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;
  const peak = peakWaterLevel();
  const image = ctx.createImageData(N, N);
  for (let j = 0; j < N; j += 1) {
    for (let i = 0; i < N; i += 1) {
      const h = heights[(j + 1) * (N + 1) + i + 1];
      const depth = level - h;
      if (depth > 0) image.data.set([38, 78, 96, Math.min(245, 185 + depth * 30)], (j * N + i) * 4);
      else if (h < peak && ((i + j) & 1) === 0) image.data.set([38, 78, 96, 85], (j * N + i) * 4);
    }
  }
  ctx.putImageData(image, 0, 0);
  return canvas;
}

/** Whether anyone has seen any of a sheet. The first valley is known to everyone. */
function isKnown(map: MapRecord, across: number, down: number): boolean {
  const [x, z] = [across * SHEET - WORLD_HALF, down * SHEET - WORLD_HALF];
  if (Math.min(x, z) > -VALLEY_HALF - SHEET && Math.max(x, z) < VALLEY_HALF) return true;
  for (let dz = -MAP_CELL / 2; dz < SHEET + MAP_CELL; dz += MAP_CELL / 2) for (let dx = -MAP_CELL / 2; dx < SHEET + MAP_CELL; dx += MAP_CELL / 2) if (isSeen(map, x + dx, z + dz)) return true;
  return false;
}

/** Works on the sheets that a view needs, nearest its middle first, for so many milliseconds. True once all are done. */
function paintSheets(win: MapWindow, map: MapRecord, milliseconds: number): boolean {
  const start = performance.now();
  const wanted: Array<{ i: number; j: number; off: number }> = [];
  eachSheet(win, (i, j, x0, z0) => {
    const known = sheets.get(j * SHEETS + i);
    if (!known?.land && isKnown(map, i, j)) wanted.push({ i, j, off: Math.hypot(x0 + SHEET / 2 - win.cx, z0 + SHEET / 2 - win.cz) });
  });
  wanted.sort((a, b) => a.off - b.off);
  for (const { i, j } of wanted) {
    const key = j * SHEETS + i;
    const sheet = sheets.get(key) ?? { heights: new Float32Array((N + 1) ** 2), rows: 0, land: null, river: null };
    sheets.set(key, sheet);
    const [x0, z0, dot] = [i * SHEET - WORLD_HALF, j * SHEET - WORLD_HALF, SHEET / N];
    while (sheet.rows <= N) {
      if (performance.now() - start > milliseconds) return false;
      for (let c = 0; c <= N; c += 1) sheet.heights[sheet.rows * (N + 1) + c] = groundHeight(x0 + (c - 0.5) * dot, z0 + (sheet.rows - 0.5) * dot);
      sheet.rows += 1;
    }
    sheet.land = paintLand(sheet.heights, x0, z0);
  }
  return true;
}

/** Calls back for every sheet in view, with its place in the world's rows and columns, and where its corner is for this view. */
function eachSheet({ cx, cz, span }: MapWindow, visit: (i: number, j: number, x0: number, z0: number) => void): void {
  const first = (c: number) => Math.floor((c - span / 2 + WORLD_HALF) / SHEET);
  const last = (c: number) => Math.floor((c + span / 2 + WORLD_HALF - 0.001) / SHEET);
  const around = (v: number) => ((v % SHEETS) + SHEETS) % SHEETS;
  for (let j = first(cz); j <= last(cz); j += 1) for (let i = first(cx); i <= last(cx); i += 1) visit(around(i), around(j), i * SHEET - WORLD_HALF, j * SHEET - WORLD_HALF);
}

/** Milliseconds a drawing of each map may spend on new sheets. The small one is drawn while someone plays. */
const SPARE = { first: 90, small: 2, big: 14 };

export interface MapWindow {
  /** Centre of the view in the world, and metres across it. */
  cx: number;
  cz: number;
  span: number;
}

type Where = Pick<HudSnapshot, 'x' | 'z' | 'yaw' | 'waterLevel'>;

/** Draws the map into a canvas. `mini` leaves out names and keeps only what helps you steer. False if there is more to paint: draw it again soon. */
export function drawMap(canvas: HTMLCanvasElement, win: MapWindow, state: GameState, me: Where, mini: boolean, chosen: string | null = null): boolean {
  const ctx = canvas.getContext('2d');
  if (!ctx) return true;
  const whole = paintSheets(win, state.map, sheets.size === 0 ? SPARE.first : mini ? SPARE.small : SPARE.big);
  const size = canvas.width;
  const k = size / win.span;
  const unit = size / (mini ? 96 : 360);
  // The map goes round like the world. Everything is drawn where it is nearest to the middle of the view.
  const sx = (x: number) => gap(x - win.cx) * k + size / 2;
  const sy = (z: number) => gap(z - win.cz) * k + size / 2;
  const onMap = (x: number, z: number) => Math.abs(gap(x - win.cx)) < win.span / 2 && Math.abs(gap(z - win.cz)) < win.span / 2;
  /** Calls back with the shift, in dots, of each round of the world that shows. Most views show one. */
  const rounds = (draw: (dx: number, dz: number) => void) => {
    for (const dz of [-1, 0, 1]) for (const dx of [-1, 0, 1]) if (Math.abs(dx * WORLD_SIZE - win.cx) < (WORLD_SIZE + win.span) / 2 && Math.abs(dz * WORLD_SIZE - win.cz) < (WORLD_SIZE + win.span) / 2) draw((dx * WORLD_SIZE - win.cx) * k + size / 2, (dz * WORLD_SIZE - win.cz) * k + size / 2);
  };
  ctx.fillStyle = CLOTH;
  ctx.fillRect(0, 0, size, size);
  ctx.imageSmoothingEnabled = true;
  eachSheet(win, (i, j, x0, z0) => {
    const sheet = sheets.get(j * SHEETS + i);
    if (!sheet?.land) return;
    if (!sheet.river || Math.abs(sheet.river.level - me.waterLevel) > 0.04) sheet.river = { level: me.waterLevel, canvas: paintRiver(sheet.heights, me.waterLevel) };
    // To whole dots, so that no line shows between two sheets.
    const [left, up] = [Math.round((x0 - win.cx) * k + size / 2), Math.round((z0 - win.cz) * k + size / 2)];
    const [right, down] = [Math.round((x0 + SHEET - win.cx) * k + size / 2), Math.round((z0 + SHEET - win.cz) * k + size / 2)];
    for (const picture of [sheet.land, sheet.river.canvas]) ctx.drawImage(picture, left, up, right - left, down - up);
  });
  // Decks and houses. They go over the water.
  const layout = getLayout();
  ctx.fillStyle = '#9a7a55';
  for (const deck of layout.decks) if (onMap(deck.x0, deck.z0) || onMap(deck.x1, deck.z1)) ctx.fillRect(sx(deck.x0), sy(deck.z0), (deck.x1 - deck.x0) * k, (deck.z1 - deck.z0) * k);
  ctx.fillStyle = '#4a3423';
  for (const b of layout.buildings) {
    if (!onMap(b.x, b.z)) continue;
    ctx.save();
    ctx.translate(sx(b.x), sy(b.z));
    ctx.rotate(b.theta);
    ctx.fillRect(-b.halfLength * k, -b.halfWidth * k, b.halfLength * 2 * k, b.halfWidth * 2 * k);
    ctx.restore();
  }

  // Trails, in the colour of how they stand today.
  ctx.lineWidth = 1.6 * unit;
  ctx.lineCap = 'round';
  for (const [id, points] of Object.entries(ROUTES)) {
    const byCanoe = CANOE_WAYS.has(id);
    const status = routeStatus(id, me.waterLevel, byCanoe ? 'canoe' : 'foot');
    ctx.strokeStyle = byCanoe ? 'rgba(232, 222, 200, 0.75)' : !status.open ? '#a8301a' : status.submerged ? '#c8782a' : '#4a3423';
    ctx.setLineDash(byCanoe ? [1.5 * unit, 4 * unit] : [5 * unit, 3.5 * unit]);
    // A trail over the seam is written as one line that runs on past the edge of the world.
    ctx.beginPath();
    rounds((dx, dz) => points.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x * k + dx, p.z * k + dz) : ctx.lineTo(p.x * k + dx, p.z * k + dz))));
    ctx.stroke();
  }
  ctx.setLineDash([]);

  // Ground not yet walked stays pale in the first valley. Of what lies beyond it, the map tells nothing.
  // One dot of cloth colour for each cell, stretched over the map, so the edge of the known ground is soft.
  haze ??= blank(MAP_CELLS);
  const veil = haze.getContext('2d');
  if (veil) {
    const cells = veil.createImageData(MAP_CELLS, MAP_CELLS);
    const known = VALLEY_HALF / MAP_CELL;
    for (let j = 0; j < MAP_CELLS; j += 1) {
      for (let i = 0; i < MAP_CELLS; i += 1) {
        const valley = Math.max(Math.abs(i + 0.5 - MAP_CELLS / 2), Math.abs(j + 0.5 - MAP_CELLS / 2)) < known;
        cells.data.set([207, 174, 124, isSeenCell(state.map, i, j) ? 0 : valley ? 138 : 255], (j * MAP_CELLS + i) * 4);
      }
    }
    veil.putImageData(cells, 0, 0);
    const across = WORLD_SIZE * k;
    rounds((dx, dz) => haze && ctx.drawImage(haze, dx - across / 2, dz - across / 2, across, across));
  }

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const write = (text: string, x: number, y: number, px: number, color = INK): void => {
    ctx.font = `${px * unit}px Georgia, serif`;
    ctx.lineWidth = 2.6 * unit;
    ctx.strokeStyle = 'rgba(226, 204, 164, 0.9)';
    ctx.strokeText(text, x, y);
    ctx.fillStyle = color;
    ctx.fillText(text, x, y);
  };

  if (!mini || win.span < 260) {
    for (const mark of MAP_MARKS) {
      for (const object of getLayout().objects) {
        if (object.type !== mark.type || (object.type === 'hearth' && !isLit(state, object))) continue;
        const canoe = state.canoes[object.id];
        const [x, z] = canoe ? [canoe.x, canoe.z] : [object.x, object.z];
        if (onMap(x, z) && isSeen(state.map, x, z)) write(mark.glyph, sx(x), sy(z), mark.glyph === '·' ? 14 : 9, mark.color);
      }
    }
  }
  /** The hearths they have stood at, burning or not. The one they have chosen to go to stands out. */
  const drawHearths = (): void => {
    for (const id of state.map.hearths) {
      const hearth = findObject(id);
      if (!hearth || !onMap(hearth.x, hearth.z)) continue;
      ctx.beginPath();
      ctx.arc(sx(hearth.x), sy(hearth.z), (id === chosen ? 9 : 6.5) * unit, 0, Math.PI * 2);
      ctx.fillStyle = id === chosen ? '#f3d9a0' : 'rgba(226, 204, 164, 0.9)';
      ctx.fill();
      ctx.lineWidth = (id === chosen ? 2.4 : 1.2) * unit;
      ctx.strokeStyle = '#b3401f';
      ctx.stroke();
      write('♨', sx(hearth.x), sy(hearth.z), id === chosen ? 12 : 9, isLit(state, hearth) ? '#b3401f' : '#6b5a48');
    }
  };
  if (!mini) drawHearths();
  for (const clue of state.clues) {
    const anchor = findObject(clue.anchorId);
    const mine = clue.author === state.playerChar;
    if (anchor && (mine || clue.discovered) && onMap(anchor.x, anchor.z)) write('◆', sx(anchor.x), sy(anchor.z), 10, mine ? '#1f6b4f' : '#b3401f');
  }
  if (!mini) {
    for (const label of MAP_LABELS) if ((label.big || win.span < 420) && (!label.flag || (state.flags[label.flag] ?? 0) > 0) && onMap(label.x, label.z)) write(label.text, sx(label.x), sy(label.z), label.big ? 11 : 9);
    const rumour = state.map.rumour;
    if (rumour && state.playerChar && onMap(rumour.x, rumour.z)) {
      write('?', sx(rumour.x), sy(rumour.z), 15, '#b3401f');
      write(LOVERS[partnerOf(state.playerChar)].name, sx(rumour.x), sy(rumour.z) + 11 * unit, 8, '#b3401f');
    }
    // Whose ground it is, for a day after the howlers have told.
    for (const { id, x, z } of JAGUAR_GROUNDS) {
      const heard = state.flags[`heard_${id}`];
      if (heard === undefined || state.clock.hours - heard > 24 || !onMap(x, z)) continue;
      write('✕', sx(x), sy(z), 13, '#8f1d14');
      write('Jaguar', sx(x), sy(z) + 11 * unit, 8, '#8f1d14');
    }
    // A length to measure by, and which way is north.
    const measure = win.span > 800 ? 500 : 100;
    ctx.strokeStyle = INK;
    ctx.lineWidth = 1.4 * unit;
    ctx.beginPath();
    ctx.moveTo(10 * unit, size - 10 * unit);
    ctx.lineTo(10 * unit + measure * k, size - 10 * unit);
    ctx.stroke();
    write(`${measure} m`, 10 * unit + Math.max(9 * unit, (measure / 2) * k), size - 17 * unit, 8);
    write('N', size - 14 * unit, 12 * unit, 11);
    write('↑', size - 14 * unit, 23 * unit, 11);
  }

  // Something past the edge is shown on the rim, in its direction. The small map is round, and the big one square.
  const rim = size / 2 - (mini ? 8 : 11) * unit;
  const onRim = (x: number, z: number): { x: number; y: number; out: boolean; turn: number } => {
    const [dx, dy] = [gap(x - win.cx) * k, gap(z - win.cz) * k];
    const out = (mini ? Math.hypot(dx, dy) : Math.max(Math.abs(dx), Math.abs(dy))) / rim;
    return { x: size / 2 + dx / Math.max(1, out), y: size / 2 + dy / Math.max(1, out), out: out > 1, turn: Math.atan2(dx, -dy) };
  };

  // Where your goal is: a pin, and a dotted line that leads from you to it the shortest way round. Other places that would do as well get a smaller pin.
  const [goal, ...others] = askedNow(state)?.marks ?? [];
  for (const { x, z } of others) if (onMap(x, z)) drawPin(ctx, sx(x), sy(z), (mini ? 5 : 8) * unit);
  if (goal) {
    const [dx, dy] = [gap(goal.x - me.x) * k, gap(goal.z - me.z) * k];
    const at = onRim(goal.x, goal.z);
    ctx.setLineDash([0.1, (mini ? 4.5 : 6) * unit]);
    for (const [width, colour] of [[mini ? 3.4 : 4.4, PIN.edge], [mini ? 2 : 2.8, PIN.fill]] as const) {
      ctx.lineWidth = width * unit;
      ctx.strokeStyle = colour;
      ctx.beginPath();
      ctx.moveTo(sx(me.x), sy(me.z));
      ctx.lineTo(sx(me.x) + dx, sy(me.z) + dy);
      // On a view of the whole world the line can leave by one edge and come in by the other.
      if (Math.hypot(sx(goal.x) - sx(me.x) - dx, sy(goal.z) - sy(me.z) - dy) > 1) {
        ctx.moveTo(sx(goal.x), sy(goal.z));
        ctx.lineTo(sx(goal.x) - dx, sy(goal.z) - dy);
      }
      ctx.stroke();
    }
    ctx.setLineDash([]);
    if (at.out) drawArrow(ctx, at.x, at.y, at.turn, (mini ? 7.5 : 10) * unit);
    else drawPin(ctx, at.x, at.y, (mini ? 8 : 13) * unit);
  }

  const { pin } = state.map;
  if (pin) {
    const at = onRim(pin.x, pin.z);
    write('⚑', at.x, at.y, mini ? 12 : 14, '#a8301a');
  }

  // You: a dart pointing the way you face.
  ctx.save();
  ctx.translate(sx(me.x), sy(me.z));
  ctx.rotate(Math.PI - me.yaw);
  const r = (mini ? 6 : 7) * unit;
  ctx.beginPath();
  ctx.moveTo(0, -r * 1.25);
  ctx.lineTo(r * 0.8, r);
  ctx.lineTo(0, r * 0.45);
  ctx.lineTo(-r * 0.8, r);
  ctx.closePath();
  ctx.fillStyle = '#1c1917';
  ctx.strokeStyle = '#f3e9d2';
  ctx.lineWidth = 1.5 * unit;
  ctx.fill();
  ctx.stroke();
  ctx.restore();
  return whole;
}

/** Shared by the map, its key and the screen, so that they are plainly the same pin. Its point is at 0,0 and its head one unit up. */
const PIN = { fill: '#e2571c', edge: '#fff4dc', path: 'M0 0 C-0.18 -0.42 -0.56 -0.66 -0.56 -1.06 A0.56 0.56 0 1 1 0.56 -1.06 C0.56 -0.66 0.18 -0.42 0 0 Z' };
let pinShape: Path2D | null = null;

/** A pin with its point on the place. */
function drawPin(ctx: CanvasRenderingContext2D, x: number, y: number, tall: number): void {
  pinShape ??= new Path2D(PIN.path);
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(tall, tall);
  ctx.lineJoin = 'round';
  ctx.lineWidth = 0.34;
  ctx.strokeStyle = PIN.edge;
  ctx.stroke(pinShape);
  ctx.fillStyle = PIN.fill;
  ctx.fill(pinShape);
  ctx.beginPath();
  ctx.arc(0, -1.06, 0.2, 0, Math.PI * 2);
  ctx.fillStyle = PIN.edge;
  ctx.fill();
  ctx.restore();
}

/** An arrow on the rim, for a goal that lies past it. `turn` is clockwise from north. */
function drawArrow(ctx: CanvasRenderingContext2D, x: number, y: number, turn: number, long: number): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(turn);
  ctx.beginPath();
  ctx.moveTo(0, -long * 0.8);
  ctx.lineTo(long * 0.72, long * 0.6);
  ctx.lineTo(0, long * 0.28);
  ctx.lineTo(-long * 0.72, long * 0.6);
  ctx.closePath();
  ctx.lineJoin = 'round';
  ctx.lineWidth = long * 0.36;
  ctx.strokeStyle = PIN.edge;
  ctx.stroke();
  ctx.fillStyle = PIN.fill;
  ctx.fill();
  ctx.restore();
}

/** The same pin among words. */
export function PinIcon() {
  return (
    <svg viewBox="-0.8 -1.85 1.6 2" className="inline-block h-3.5 w-3 shrink-0 align-[-2px]" aria-hidden>
      <path d={PIN.path} fill={PIN.fill} stroke={PIN.edge} strokeWidth="0.16" />
      <circle cy="-1.06" r="0.2" fill={PIN.edge} />
    </svg>
  );
}

const pixels = (css: number) => Math.round(css * Math.min(2, window.devicePixelRatio || 1));

/** The small round map on the HUD. Tap it for the big one. */
export function MiniMap({ hud }: { hud: HudSnapshot }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const revision = useUi((ui) => ui.revision);
  useEffect(() => {
    const state = getGame()?.world.state;
    if (ref.current && state) drawMap(ref.current, { cx: hud.x, cz: hud.z, span: 170 }, state, hud, true);
  }, [hud, revision]);
  return (
    <button aria-label={UI.map} onClick={() => actions.openPanel('map')} className="block h-24 w-24 overflow-hidden rounded-full border-2 border-earth-line/90 shadow-lg active:scale-95">
      <canvas ref={ref} width={pixels(96)} height={pixels(96)} className="h-full w-full" />
    </button>
  );
}

/** Metres across the big map, from the whole world down. */
const SPANS = [WORLD_SIZE, WORLD_SIZE / 2, 550, 275, 140];
const USUAL = 2;

/** The hearths to choose from, nearest first, for someone at `from`. */
function HearthList({ state, from, chosen, onChoose }: { state: GameState; from: string | null; chosen: string | null; onChoose: (id: string) => void }) {
  const here = findObject(from ?? '');
  const known = state.map.hearths.flatMap((id) => {
    const hearth = id === from ? undefined : findObject(id);
    return hearth && here ? [{ hearth, away: apart(hearth, here), open: isOpen(state, hearth), ...titleOf(hearth) }] : [];
  });
  return (
    <ul className="mt-2 min-h-[3rem] flex-1 space-y-1 overflow-y-auto">
      {known.sort((a, b) => a.away - b.away).map(({ hearth, away, open, name, place }) => (
        <li key={hearth.id}>
          <button disabled={!open} aria-pressed={chosen === hearth.id} onClick={() => onChoose(hearth.id)} className={`${GHOST} flex min-h-[44px] w-full items-center gap-2 text-left ${chosen === hearth.id ? '!border-terracotta-light !bg-terracotta/60' : ''}`}>
            <span aria-hidden>♨</span>
            <span className="min-w-0 flex-1 leading-tight">{name}<span className="block text-[11px] text-parchment-dark">{place}</span></span>
            <span className="shrink-0 text-[11px] text-parchment-dark">{open ? `${Math.round(away)} m` : UI.hearthClosed}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}

/** `travelling`: opened at a fire, to choose another to go to. Someone without the map has only the list. */
export function MapPanel({ state, travelling = false }: { state: GameState; travelling?: boolean }) {
  const hud = useUi((ui) => ui.hud);
  const revision = useUi((ui) => ui.revision);
  const start = useUi((ui) => ui.hearth);
  const [chosen, setChosen] = useState<string | null>(null);
  const ref = useRef<HTMLCanvasElement>(null);
  const [zoom, setZoom] = useState(USUAL);
  /** Where the view was dragged to. Null follows the player. */
  const [held, setHeld] = useState<{ x: number; z: number } | null>(null);
  const [legend, setLegend] = useState(false);
  const drag = useRef<{ x: number; y: number; cx: number; cz: number; moved: boolean } | null>(null);
  // Choosing a hearth, the map leaves room for the list and the button below it.
  const side = Math.round(Math.min(window.innerWidth - 24, window.innerHeight * (travelling ? 0.4 : 0.62), travelling ? window.innerHeight - 230 : 560));
  const span = SPANS[zoom];
  const win: MapWindow = { cx: held?.x ?? hud?.x ?? 0, cz: held?.z ?? hud?.z ?? 0, span };

  useEffect(() => {
    let next = 0;
    const draw = () => {
      if (ref.current && hud && !drawMap(ref.current, win, state, hud, false, chosen)) next = requestAnimationFrame(draw);
    };
    draw();
    return () => cancelAnimationFrame(next);
  });

  if (!hud) return null;
  const mapless = travelling && !hud.hasMap ? 'hidden' : '';
  const toWorld = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    return { x: win.cx + ((event.clientX - box.left) / box.width - 0.5) * span, z: win.cz + ((event.clientY - box.top) / box.height - 0.5) * span };
  };
  const down = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = { x: event.clientX, y: event.clientY, cx: win.cx, cz: win.cz, moved: false };
  };
  const move = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    const from = drag.current;
    if (!from) return;
    const [dx, dy] = [event.clientX - from.x, event.clientY - from.y];
    if (Math.hypot(dx, dy) > 7) from.moved = true;
    if (from.moved) setHeld({ x: wrap(from.cx - (dx / side) * span), z: wrap(from.cz - (dy / side) * span) });
  };
  const up = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    const from = drag.current;
    drag.current = null;
    if (!from || from.moved) return;
    const at = toWorld(event);
    if (travelling) {
      const near = state.map.hearths.flatMap((id) => (id === start ? [] : findObject(id) ?? [])).filter((hearth) => isOpen(state, hearth) && apart(hearth, at) < span * 0.06).sort((a, b) => apart(a, at) - apart(b, at))[0];
      if (near) setChosen(near.id);
      return;
    }
    const { pin } = state.map;
    // A tap on the mark lifts it. A tap anywhere else moves it there.
    actions.setPin(pin && apart(pin, at) < span * 0.045 ? null : at);
  };
  const choose = (id: string) => {
    const hearth = findObject(id);
    setChosen(id);
    if (hearth) setHeld({ x: hearth.x, z: hearth.z });
  };
  const step = (by: number) => setZoom(Math.min(SPANS.length - 1, Math.max(0, zoom + by)));

  return (
    <div className="absolute inset-0 flex items-center justify-center bg-black/45 p-2" data-revision={revision}>
      <div className={`${PANEL} flex max-h-full flex-col overflow-y-auto p-3`} style={{ width: (travelling ? Math.max(side, Math.min(window.innerWidth - 24, 380)) : side) + 26 }}>
        <div className="flex items-center justify-between pb-2">
          <h2 className={HEADING}>{travelling ? UI.toHearth : UI.map}</h2>
          <button onClick={() => actions.openPanel(null)} className="font-ui text-sm text-parchment-dark underline">{UI.close}</button>
        </div>
        <canvas ref={ref} width={pixels(side)} height={pixels(side)} style={{ width: side, height: side, touchAction: 'none' }} className={`mx-auto shrink-0 rounded-lg border border-earth-line ${mapless}`} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={() => (drag.current = null)} />
        <div className={`mt-2 flex flex-wrap items-center gap-1.5 ${mapless}`}>
          <button aria-label={UI.zoomOut} disabled={zoom === 0} onClick={() => step(-1)} className={GHOST}>−</button>
          <button aria-label={UI.zoomIn} disabled={zoom === SPANS.length - 1} onClick={() => step(1)} className={GHOST}>+</button>
          <button disabled={!held} onClick={() => setHeld(null)} className={GHOST}>{UI.findMe}</button>
          {hud.objective?.place && <button onClick={() => setHeld(hud.objective?.place ?? null)} className={GHOST}><PinIcon /> {UI.findGoal}</button>}
          <button onClick={() => setLegend(!legend)} aria-pressed={legend} className={GHOST}>{UI.mapKey}</button>
          {/* Left out while choosing a hearth: on a phone held sideways the row would push the button to go off the screen. */}
          {!travelling && <span className="ml-auto font-ui text-[11px] text-parchment-dark">{hud.objective?.place && <><PinIcon /> {hud.objective.place.name} {Math.round(hud.objective.place.distance)} m · </>}{hud.pin ? `⚑ ${Math.round(hud.pin.distance)} m · ` : ''}{UI.walked} {Math.round(seenShare(state.map) * 100)}%</span>}
        </div>
        {travelling && <HearthList state={state} from={start} chosen={chosen} onChoose={choose} />}
        {travelling && <button disabled={!chosen} onClick={() => chosen && actions.journey(chosen)} className={`${BUTTON} mt-2 shrink-0`}>{UI.goHere}</button>}
        {legend && (
          <ul className="mt-2 grid grid-cols-1 gap-x-3 overflow-y-auto font-ui text-[11px] leading-relaxed text-parchment-dark sm:grid-cols-2">
            {MAP_LEGEND.map((row) => (
              <li key={row.label}><span className="inline-block w-5 text-center text-parchment">{row.glyph === GOAL_PIN ? <PinIcon /> : row.glyph}</span>{row.label}</li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
