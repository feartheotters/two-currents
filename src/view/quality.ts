/* ================================================================== */
/*  The two graphics settings. Low is for phones and for computers     */
/*  whose graphics are part of the processor. High is for a computer   */
/*  with a graphics card. This table is the only place they differ: a  */
/*  new effect for High gets a row here, and its part of the view      */
/*  reads it in setQuality, so it can be switched while playing.       */
/* ================================================================== */

export type QualityLevel = 'low' | 'high';
/** What the player picked. `auto` goes by the device. */
export type GraphicsChoice = 'auto' | QualityLevel;

export const GRAPHICS_CHOICES: readonly GraphicsChoice[] = ['auto', 'low', 'high'];

export interface Quality {
  level: QualityLevel;
  /** Dots drawn for each CSS pixel: at least `min`, at most `max`, and never more than `most` dots in all. */
  dots: { min: number; max: number; most: number };
  /** The sun's shadows: dots across the picture, and metres from the player that it reaches. */
  shadow: { size: number; range: number };
  /** How sharp textures stay when seen at a slant. */
  anisotropy: number;
  /** Loads pictures that stay packed in graphics memory, slightly less exact (packed.ts). Chosen once, when the game opens. */
  packed: boolean;
  /** How far away full trees, and lighter trees, give way to the next version. Multiplies `TREES`. */
  trees: { near: number; middle: number };
  /** Lighter trees throw shadows, and the shadows of leaves move with the wind. */
  leafShadows: boolean;
  /** Young trees and palms grow between the tall ones, as far as full trees of their kind are drawn. */
  understory: boolean;
  /** Metres to the farthest trees. The haze up high goes by it, so that they end where nothing shows (air.ts). */
  farTrees: number;
  /** Small plants: metres around the camera, and how thickly they grow. */
  undergrowth: { reach: number; density: number };
  /** Scanned plants (scans.ts): metres around the camera, how many of them come in full detail, and whether dead wood does. */
  scans: { reach: number; near: number; density: number; fineWood: boolean };
  /** Fallen leaves, twigs and pebbles: metres around the camera, and the share of them that is there. */
  litter: { reach: number; density: number };
  /** Multiplies the distances at which houses and household things lose detail. */
  houses: number;
  /** People in full detail: within this many metres, and at most this many. */
  people: { near: number; most: number };
  /** More fine strands over long hair (hairStrips.ts). */
  fineHair: boolean;
  /** Metres within which animals throw a shadow. */
  animalShadows: number;
  /** How many steps the river takes to find what it mirrors, and how much longer each is than the last. */
  mirror: { steps: number; growth: number };
  /** The world drawn again as the river mirrors it (mirror.ts), with this share of the screen's dots along each side. */
  mirrored: { size: number } | null;
  /** The river's sheet: points in each ring round the camera, metres to the first ring, how much further apart each next one is, and whether it rises and falls with the waves. */
  river: { around: number; first: number; grows: number; raised: boolean };
  /** Waves round the player (waveField.ts): cells along each side of the grid, and metres to a cell. */
  waves: { cells: number; cell: number };
  /** What lies under the river is bent and tinted by it (seeThrough.ts). Without this it is only covered. */
  seeThrough: boolean;
  /** Light by the part of the sky a side faces, and a faint mirrored sky on smooth things (skyLight.ts). */
  skyLight: boolean;
  /** Soft shade where things meet (contact.ts): looks per dot, how many metres they go, and how dark it gets, 0 to 1. */
  contact: { samples: number; reach: number; strength: number } | null;
  /** Shafts of sun in the air (contact.ts): looks along each line of sight, and how many metres they go. */
  shafts: { steps: number; reach: number };
}

export const QUALITY: Record<QualityLevel, Quality> = {
  // What the game drew on a phone before there was a choice. It held 60 fps on an iPhone (PERF.md), so change it with care.
  low: {
    level: 'low',
    dots: { min: 0, max: 1.5, most: Infinity },
    shadow: { size: 1024, range: 46 },
    anisotropy: 2,
    packed: true,
    trees: { near: 0.84, middle: 1 },
    leafShadows: false,
    understory: false,
    farTrees: 500,
    undergrowth: { reach: 30, density: 1.5 },
    scans: { reach: 20, near: 0, density: 0.55, fineWood: false },
    litter: { reach: 12, density: 0.7 },
    houses: 1,
    people: { near: 15, most: 5 },
    fineHair: false,
    animalShadows: 42,
    mirror: { steps: 10, growth: 1.55 },
    mirrored: null,
    river: { around: 64, first: 4, grows: 0.13, raised: false },
    waves: { cells: 192, cell: 0.11 },
    seeThrough: false,
    skyLight: false,
    contact: null,
    shafts: { steps: 0, reach: 0 },
  },
  high: {
    level: 'high',
    dots: { min: 1.5, max: 2, most: 9e6 },
    shadow: { size: 4096, range: 80 },
    anisotropy: 16,
    packed: false,
    trees: { near: 2, middle: 1.8 },
    leafShadows: true,
    understory: true,
    farTrees: 650,
    undergrowth: { reach: 60, density: 2 },
    scans: { reach: 48, near: 14, density: 1, fineWood: true },
    litter: { reach: 20, density: 0.95 },
    houses: 1.9,
    people: { near: 30, most: 12 },
    fineHair: true,
    animalShadows: 80,
    mirror: { steps: 22, growth: 1.22 },
    mirrored: { size: 0.5 },
    river: { around: 176, first: 0.25, grows: 0.05, raised: true },
    waves: { cells: 384, cell: 0.06 },
    seeThrough: true,
    skyLight: true,
    contact: { samples: 16, reach: 0.9, strength: 0.9 },
    shafts: { steps: 22, reach: 60 },
  },
};

/** The furthest any setting draws trees. */
export const MOST_TREES = Math.max(...Object.values(QUALITY).map(({ farTrees }) => farTrees));

/** The furthest any setting grows small plants. */
export const MOST_UNDERGROWTH = Math.max(...Object.values(QUALITY).map(({ undergrowth }) => undergrowth.reach));

/** The furthest any setting strews leaves and pebbles. */
export const MOST_LITTER = Math.max(...Object.values(QUALITY).map(({ litter }) => litter.reach));

export function dotsPerPixel({ dots }: Quality, screen: { width: number; height: number; ratio: number }): number {
  const wanted = Math.min(dots.max, Math.max(dots.min, screen.ratio));
  return Math.min(wanted, Math.sqrt(dots.most / Math.max(1, screen.width * screen.height)));
}

/* ------------------------------ Choosing --------------------------- */

/** Graphics cards that can carry High, as browsers name them. */
const CARDS = /\bRTX\b|GTX (9[5-9]0|1\d{3})|Radeon(\(TM\))? (RX|Pro)\b|\bArc(\(TM\))? [AB]\d{3}\b|Apple M\d+ (Pro|Max|Ultra)/i;
/** Graphics inside a processor whose names look like a card's. */
const BUILT_IN = /Vega \d+ Graphics|Radeon(\(TM\))? \d{3}M\b/i;

export interface Device {
  /** The graphics chip, as the browser names it. */
  gpu: string;
  /** Its main pointer is a finger. */
  touch: boolean;
}

/** The setting for a device nobody has chosen for. A chip we do not know gets Low, which runs everywhere. */
export function levelFor({ gpu, touch }: Device): QualityLevel {
  return !touch && CARDS.test(gpu) && !BUILT_IN.test(gpu) ? 'high' : 'low';
}

/** Slower than this, as the middle frame of five seconds, and Auto goes down to Low. Above 33 ms, so a browser that holds itself to 30 fps to save power is left alone. */
const TOO_SLOW_MS = 36;
const WATCH_SECONDS = 5;
/** Slow stretches in a row before it does. One can be another program starting up. */
const STRIKES = 2;

/** Watches the frame times while Auto has High on. */
export class SlowWatch {
  private seconds = 0;
  private strikes = 0;

  /** Call every frame. True once High has proved too much. `p50` is read once every five seconds. */
  tooSlow(dt: number, p50: () => number): boolean {
    this.seconds += dt;
    if (this.seconds < WATCH_SECONDS) return false;
    this.seconds = 0;
    this.strikes = p50() > TOO_SLOW_MS ? this.strikes + 1 : 0;
    return this.strikes >= STRIKES;
  }

  reset(): void {
    this.seconds = 0;
    this.strikes = 0;
  }
}
