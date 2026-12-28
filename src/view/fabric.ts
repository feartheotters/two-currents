/* ================================================================== */
/*  What garments are made of. The pictures are ones the houses        */
/*  already load, so clothes take no more download or graphics memory. */
/*  Body paint is drawn here, as a stencil with skin showing between.  */
/* ================================================================== */

import * as THREE from 'three';
import type { Fabric, GarmentDef } from '../data/garments';
import type { Assets } from './assets';

/** The average colour of each picture, linear. A garment's own colour is reached by dividing by it. */
const AVERAGE = { cloth: [0.653, 0.445, 0.259], weave: [0.313, 0.181, 0.096], fringe: [0.181, 0.119, 0.06] } as const;

/** How many metres of cloth one copy of the picture covers. Garments are laid out in metres. */
const TILE = 0.17;

/** Paint a stencil: the share of each square that is painted, by `drawn`, in squares of `SQUARE` metres. */
const STENCIL = 128;
const SQUARE = 0.075;

type Drawn = (x: number, y: number) => boolean;
/** Distance from the nearest whole number, 0 to a half. */
const near = (value: number): number => Math.abs(value - Math.round(value));

/** Broad red bands, with a row of points between them. */
const URUCUM: Drawn = (x, y) => y < 0.3 || y > 0.86 || (y > 0.36 && y < 0.8 && near(x * 4) * 2 > Math.abs(y - 0.36) / 0.44);
/** Fine blue-black lines, stepping up and down between straight ones. */
const GENIPAP: Drawn = (x, y) => near(y * 2) < 0.12 || near(y * 2 + (near(x * 2) < 0.25 ? 0.36 : 0.64)) < 0.09 || (near(x * 4 + 0.5) < 0.11 && near(y * 2 + 0.5) < 0.2);

function stencil(drawn: Drawn): THREE.DataTexture {
  const data = new Uint8Array(STENCIL * STENCIL * 4);
  const steps = [0.125, 0.375, 0.625, 0.875];
  for (let y = 0; y < STENCIL; y += 1) {
    for (let x = 0; x < STENCIL; x += 1) {
      const inside = steps.flatMap((a) => steps.map((b) => drawn((x + a) / STENCIL, (y + b) / STENCIL))).filter(Boolean).length;
      data.fill((inside / 16) * 255, (y * STENCIL + x) * 4, (y * STENCIL + x) * 4 + 4);
    }
  }
  const texture = new THREE.DataTexture(data, STENCIL, STENCIL);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.setScalar(1 / SQUARE);
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;
  return texture;
}

/** The same picture at another size. It is still one picture in graphics memory. */
function tiled(texture: THREE.Texture, repeat: number): THREE.Texture {
  const copy = texture.clone();
  copy.wrapS = copy.wrapT = THREE.RepeatWrapping;
  copy.repeat.setScalar(repeat);
  return copy;
}

function reach(colour: string, [r, g, b]: readonly number[]): THREE.Color {
  const wanted = new THREE.Color(colour);
  return wanted.setRGB(wanted.r / r, wanted.g / g, wanted.b / b);
}

export class Fabrics {
  private readonly made = new Map<string, THREE.MeshStandardMaterial>();
  /** Plaited palm with a colour for each corner, for headbands with feathers. */
  readonly plaited: THREE.MeshStandardMaterial;
  private readonly cloth;

  constructor(private readonly assets: Assets) {
    const { cloth, weave } = assets.plain;
    this.cloth = { map: tiled(cloth.map, 1 / TILE), normalMap: tiled(cloth.normalMap, 1 / TILE) };
    this.plaited = new THREE.MeshStandardMaterial({ map: weave.map, normalMap: weave.normalMap, color: reach('#ffffff', AVERAGE.weave), vertexColors: true, roughness: 0.8, metalness: 0, side: THREE.DoubleSide });
  }

  for({ id, fabric, color, roughness }: GarmentDef): THREE.MeshStandardMaterial {
    let material = this.made.get(id);
    if (!material) {
      material = new THREE.MeshStandardMaterial({ roughness, metalness: 0, vertexColors: true, side: THREE.DoubleSide, ...this.look(fabric, color) });
      this.made.set(id, material);
    }
    return material;
  }

  private look(fabric: Fabric, color: string): THREE.MeshStandardMaterialParameters {
    const { fringe } = this.assets.plain;
    if (fabric === 'fibre') return { map: fringe.map, normalMap: fringe.normalMap, alphaMap: this.assets.fringeAlpha, alphaTest: 0.42, alphaToCoverage: true, color: reach(color, AVERAGE.fringe) };
    if (fabric === 'urucum' || fabric === 'genipap') return { color, alphaMap: stencil(fabric === 'urucum' ? URUCUM : GENIPAP), alphaTest: 0.4, alphaToCoverage: true, side: THREE.FrontSide };
    const rough = fabric === 'bark' ? 2.2 : 1.4;
    return { ...this.cloth, normalScale: new THREE.Vector2(rough, rough), color: reach(color, AVERAGE.cloth) };
  }

  dispose(): void {
    for (const material of [...this.made.values(), this.plaited]) material.dispose();
    this.made.clear();
  }
}
