/* ================================================================== */
/*  The map. A bark-cloth picture of the world, painted once from the  */
/*  terrain, with the river laid over it at today's height, the ground */
/*  not yet walked left pale, and the marks made on the way. The big   */
/*  map and the small one on the HUD are the same drawing.             */
/* ================================================================== */

import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { actions, getGame } from '../app/game';
import { useUi, type HudSnapshot } from '../app/store';
import { MAP_LABELS, MAP_LEGEND, MAP_MARKS } from '../data/mapMarks';
import { ROUTES, WORLD_HALF } from '../data/places';
import { LOVERS } from '../data/residents';
import { UI } from '../data/ui';
import { findObject, getLayout } from '../sim/layout';
import { isSeen, MAP_CELL, MAP_CELLS, seenShare } from '../sim/mapping';
import { storyObjective } from '../sim/story';
import { partnerOf } from '../sim/stats';
import { groundHeight } from '../sim/terrain';
import { isLit } from '../sim/fires';
import { peakWaterLevel, routeStatus } from '../sim/water';
import type { GameState } from '../sim/types';
import { GHOST, HEADING, PANEL } from './styles';

const N = 320;
const WORLD = WORLD_HALF * 2;
const INK = '#2a1d12';
const CLOTH = '#cfae7c';
const CROWN: Record<string, number> = { great_samauma: 16, samauma: 8, canopy: 4, copaiba: 4, igapo_tree: 3, acai: 2, peach_palm: 2, cacao: 2 };
const CANOE_WAYS = new Set(['igapo_channel', 'river_run']);

interface Base {
  heights: Float32Array;
  land: HTMLCanvasElement;
  /** Decks and houses. They go over the water. */
  built: HTMLCanvasElement;
}

let base: Base | null = null;
let river: { level: number; canvas: HTMLCanvasElement } | null = null;
let haze: HTMLCanvasElement | null = null;

function blank(side = N): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = side;
  return canvas;
}

/** The land, painted once: pale low ground, darker hills with a little shading, the forest, decks and houses. */
function paintLand(): Base {
  const heights = new Float32Array(N * N);
  const land = blank();
  const built = blank(N * 2);
  const ctx = land.getContext('2d');
  const top = built.getContext('2d');
  if (!ctx || !top) return { heights, land, built };
  for (let j = 0; j < N; j += 1) for (let i = 0; i < N; i += 1) heights[j * N + i] = groundHeight(((i + 0.5) / N) * WORLD - WORLD_HALF, ((j + 0.5) / N) * WORLD - WORLD_HALF);
  const image = ctx.createImageData(N, N);
  for (let j = 0; j < N; j += 1) {
    for (let i = 0; i < N; i += 1) {
      const h = heights[j * N + i];
      const high = Math.min(1, Math.max(0, (h + 1) / 22));
      // Light from the north-west, as on a painted map.
      const lit = Math.min(1.12, Math.max(0.86, 1 + (h - heights[Math.max(0, j - 1) * N + Math.max(0, i - 1)]) * 0.09));
      image.data.set([(214 - high * 70) * lit, (186 - high * 78) * lit, (136 - high * 74) * lit, 255], (j * N + i) * 4);
    }
  }
  ctx.putImageData(image, 0, 0);
  const k = N / WORLD;
  const at = (v: number) => (v + WORLD_HALF) * k;
  const layout = getLayout();
  ctx.fillStyle = 'rgba(72, 88, 44, 0.42)';
  for (const tree of layout.trees) {
    const reach = CROWN[tree.species];
    if (!reach) continue;
    ctx.beginPath();
    ctx.arc(at(tree.x), at(tree.z), Math.max(0.7, reach * tree.scale * k * 0.6), 0, Math.PI * 2);
    ctx.fill();
  }
  top.scale(2, 2);
  top.fillStyle = '#9a7a55';
  for (const deck of layout.decks) top.fillRect(at(deck.x0), at(deck.z0), (deck.x1 - deck.x0) * k, (deck.z1 - deck.z0) * k);
  top.fillStyle = '#4a3423';
  for (const b of layout.buildings) {
    top.save();
    top.translate(at(b.x), at(b.z));
    top.rotate(b.theta);
    top.fillRect(-b.halfLength * k, -b.halfWidth * k, b.halfLength * 2 * k, b.halfWidth * 2 * k);
    top.restore();
  }
  return { heights, land, built };
}

/** The river at a given height, and, paler, the ground the flood has yet to take. */
function paintRiver(heights: Float32Array, level: number): HTMLCanvasElement {
  const canvas = blank();
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;
  const peak = peakWaterLevel();
  const image = ctx.createImageData(N, N);
  for (let k = 0; k < heights.length; k += 1) {
    const depth = level - heights[k];
    if (depth > 0) image.data.set([38, 78, 96, Math.min(245, 185 + depth * 30)], k * 4);
    else if (heights[k] < peak && ((k + Math.floor(k / N)) & 1) === 0) image.data.set([38, 78, 96, 85], k * 4);
  }
  ctx.putImageData(image, 0, 0);
  return canvas;
}

export interface MapWindow {
  /** Centre of the view in the world, and metres across it. */
  cx: number;
  cz: number;
  span: number;
}

type Where = Pick<HudSnapshot, 'x' | 'z' | 'yaw' | 'waterLevel'>;

/** Draws the map into a canvas. `mini` leaves out names and keeps only what helps you steer. */
export function drawMap(canvas: HTMLCanvasElement, win: MapWindow, state: GameState, me: Where, mini: boolean): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  base ??= paintLand();
  if (!river || Math.abs(river.level - me.waterLevel) > 0.04) river = { level: me.waterLevel, canvas: paintRiver(base.heights, me.waterLevel) };
  const size = canvas.width;
  const k = size / win.span;
  const unit = size / (mini ? 96 : 360);
  const sx = (x: number) => (x - win.cx) * k + size / 2;
  const sy = (z: number) => (z - win.cz) * k + size / 2;
  const onMap = (x: number, z: number) => Math.abs(x - win.cx) < win.span / 2 && Math.abs(z - win.cz) < win.span / 2;
  ctx.fillStyle = CLOTH;
  ctx.fillRect(0, 0, size, size);
  ctx.imageSmoothingEnabled = true;
  ctx.drawImage(base.land, sx(-WORLD_HALF), sy(-WORLD_HALF), WORLD * k, WORLD * k);
  ctx.drawImage(river.canvas, sx(-WORLD_HALF), sy(-WORLD_HALF), WORLD * k, WORLD * k);
  ctx.drawImage(base.built, sx(-WORLD_HALF), sy(-WORLD_HALF), WORLD * k, WORLD * k);

  // Trails, in the colour of how they stand today.
  ctx.lineWidth = 1.6 * unit;
  ctx.lineCap = 'round';
  for (const [id, points] of Object.entries(ROUTES)) {
    const byCanoe = CANOE_WAYS.has(id);
    const status = routeStatus(id, me.waterLevel, byCanoe ? 'canoe' : 'foot');
    ctx.strokeStyle = byCanoe ? 'rgba(232, 222, 200, 0.75)' : !status.open ? '#a8301a' : status.submerged ? '#c8782a' : '#4a3423';
    ctx.setLineDash(byCanoe ? [1.5 * unit, 4 * unit] : [5 * unit, 3.5 * unit]);
    ctx.beginPath();
    points.forEach((p, i) => (i === 0 ? ctx.moveTo(sx(p.x), sy(p.z)) : ctx.lineTo(sx(p.x), sy(p.z))));
    ctx.stroke();
  }
  ctx.setLineDash([]);

  // Ground not yet walked stays pale.
  // One dot of cloth colour for each cell, stretched over the map, so the edge of the known ground is soft.
  haze ??= blank(MAP_CELLS);
  const veil = haze.getContext('2d');
  if (veil) {
    const cells = veil.createImageData(MAP_CELLS, MAP_CELLS);
    for (let j = 0; j < MAP_CELLS; j += 1) {
      for (let i = 0; i < MAP_CELLS; i += 1) cells.data.set([207, 174, 124, isSeen(state.map, (i + 0.5) * MAP_CELL - WORLD_HALF, (j + 0.5) * MAP_CELL - WORLD_HALF) ? 0 : 138], (j * MAP_CELLS + i) * 4);
    }
    veil.putImageData(cells, 0, 0);
    ctx.drawImage(haze, sx(-WORLD_HALF), sy(-WORLD_HALF), WORLD * k, WORLD * k);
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
  for (const clue of state.clues) {
    const anchor = findObject(clue.anchorId);
    const mine = clue.author === state.playerChar;
    if (anchor && (mine || clue.discovered) && onMap(anchor.x, anchor.z)) write('◆', sx(anchor.x), sy(anchor.z), 10, mine ? '#1f6b4f' : '#b3401f');
  }
  if (!mini) {
    for (const label of MAP_LABELS) if ((label.big || win.span < 420) && onMap(label.x, label.z)) write(label.text, sx(label.x), sy(label.z), label.big ? 11 : 9);
    const rumour = state.map.rumour;
    if (rumour && state.playerChar && onMap(rumour.x, rumour.z)) {
      write('?', sx(rumour.x), sy(rumour.z), 15, '#b3401f');
      write(LOVERS[partnerOf(state.playerChar)].name, sx(rumour.x), sy(rumour.z) + 11 * unit, 8, '#b3401f');
    }
    // A hundred metres, and which way is north.
    ctx.strokeStyle = INK;
    ctx.lineWidth = 1.4 * unit;
    ctx.beginPath();
    ctx.moveTo(10 * unit, size - 10 * unit);
    ctx.lineTo(10 * unit + 100 * k, size - 10 * unit);
    ctx.stroke();
    write('100 m', 10 * unit + 50 * k, size - 17 * unit, 8);
    write('N', size - 14 * unit, 12 * unit, 11);
    write('↑', size - 14 * unit, 23 * unit, 11);
  }

  // Where the story is asking you to go: a ring, on the rim of the small map if it is off the edge.
  for (const mark of storyObjective(state)?.marks ?? []) {
    const [dx, dz] = [mark.x - win.cx, mark.z - win.cz];
    const out = Math.max(Math.abs(dx), Math.abs(dz)) / (win.span / 2 - 6 / k);
    const [mx, mz] = out > 1 ? [win.cx + dx / out, win.cz + dz / out] : [mark.x, mark.z];
    if (!mini && !onMap(mx, mz)) continue;
    ctx.beginPath();
    ctx.arc(sx(mx), sy(mz), (mini ? 4.5 : 6) * unit, 0, Math.PI * 2);
    ctx.lineWidth = 2.2 * unit;
    ctx.strokeStyle = '#f3e9d2';
    ctx.stroke();
    ctx.lineWidth = 1.2 * unit;
    ctx.strokeStyle = '#c2571f';
    ctx.stroke();
  }

  const { pin } = state.map;
  if (pin) {
    // Off the edge of the small map, the mark sits on the rim in its direction.
    const [dx, dz] = [pin.x - win.cx, pin.z - win.cz];
    const out = Math.max(Math.abs(dx), Math.abs(dz)) / (win.span / 2 - 6 / k);
    const [px, pz] = out > 1 ? [win.cx + dx / out, win.cz + dz / out] : [pin.x, pin.z];
    write('⚑', sx(px), sy(pz), mini ? 12 : 14, '#a8301a');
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

const ZOOMS = [1, 2, 4];

export function MapPanel({ state }: { state: GameState }) {
  const hud = useUi((ui) => ui.hud);
  const revision = useUi((ui) => ui.revision);
  const ref = useRef<HTMLCanvasElement>(null);
  const [zoom, setZoom] = useState(1);
  /** Where the view was dragged to. Null follows the player. */
  const [held, setHeld] = useState<{ x: number; z: number } | null>(null);
  const [legend, setLegend] = useState(false);
  const drag = useRef<{ x: number; y: number; cx: number; cz: number; moved: boolean } | null>(null);
  const side = Math.round(Math.min(window.innerWidth - 24, window.innerHeight * 0.62, 560));
  const span = WORLD / zoom;
  const keep = (v: number) => Math.min(WORLD_HALF - span / 2, Math.max(-WORLD_HALF + span / 2, v));
  const win: MapWindow = { cx: keep(held?.x ?? hud?.x ?? 0), cz: keep(held?.z ?? hud?.z ?? 0), span };

  useEffect(() => {
    if (ref.current && hud) drawMap(ref.current, win, state, hud, false);
  });

  if (!hud) return null;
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
    if (from.moved && zoom > 1) setHeld({ x: keep(from.cx - (dx / side) * span), z: keep(from.cz - (dy / side) * span) });
  };
  const up = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    const from = drag.current;
    drag.current = null;
    if (!from || from.moved) return;
    const at = toWorld(event);
    const { pin } = state.map;
    // A tap on the mark lifts it. A tap anywhere else moves it there.
    actions.setPin(pin && Math.hypot(pin.x - at.x, pin.z - at.z) < span * 0.045 ? null : at);
  };
  const step = (by: number) => setZoom(ZOOMS[Math.min(ZOOMS.length - 1, Math.max(0, ZOOMS.indexOf(zoom) + by))]);

  return (
    <div className="absolute inset-0 flex items-center justify-center bg-black/45 p-2" data-revision={revision}>
      <div className={`${PANEL} flex max-h-full flex-col p-3`} style={{ width: side + 26 }}>
        <div className="flex items-center justify-between pb-2">
          <h2 className={HEADING}>{UI.map}</h2>
          <button onClick={() => actions.openPanel(null)} className="font-ui text-sm text-parchment-dark underline">{UI.close}</button>
        </div>
        <canvas ref={ref} width={pixels(side)} height={pixels(side)} style={{ width: side, height: side, touchAction: 'none' }} className="rounded-lg border border-earth-line" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={() => (drag.current = null)} />
        <div className="mt-2 flex flex-wrap items-center gap-1.5">
          <button aria-label={UI.zoomOut} disabled={zoom === ZOOMS[0]} onClick={() => step(-1)} className={GHOST}>−</button>
          <button aria-label={UI.zoomIn} disabled={zoom === ZOOMS[ZOOMS.length - 1]} onClick={() => step(1)} className={GHOST}>+</button>
          <button disabled={!held} onClick={() => setHeld(null)} className={GHOST}>{UI.findMe}</button>
          <button onClick={() => setLegend(!legend)} aria-pressed={legend} className={GHOST}>{UI.mapKey}</button>
          <span className="ml-auto font-ui text-[11px] text-parchment-dark">{hud.pin ? `⚑ ${Math.round(hud.pin.distance)} m · ` : ''}{UI.walked} {Math.round(seenShare(state.map) * 100)}%</span>
        </div>
        {legend && (
          <ul className="mt-2 grid grid-cols-1 gap-x-3 overflow-y-auto font-ui text-[11px] leading-relaxed text-parchment-dark sm:grid-cols-2">
            {MAP_LEGEND.map((row) => (
              <li key={row.label}><span className="inline-block w-5 text-center text-parchment">{row.glyph}</span>{row.label}</li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
