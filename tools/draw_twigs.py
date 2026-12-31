"""Puts pictured twigs into two cells of the leaf atlas: python3 tools/draw_twigs.py canopy-twigs.png

The picture holds four twigs with a clear background, one in each quarter: stem at the bottom, tip at the top. Several
are laid along a branchlet, so that a leaf keeps its true size on a card. `laurel` gets a full branchlet and `sparse` a
thin one, both with the stem at the bottom of the cell. The other cells stay as tools/draw_foliage.py drew them.
Run it after `npm run assets`, then `node scripts/compressTextures.mjs foliage_albedo`.
Needs opencv-python and numpy. The same picture always gives the same cells.
"""

import math
import random
import sys
from pathlib import Path

import cv2
import numpy as np

TEX = Path(__file__).parent.parent / "src/assets/tex"
CELL = 512
FINE = 2  # Drawn this many times larger.
SIZE = CELL * FINE
FULL, THIN, YOUNG, WORN = range(4)
# Leaves of the atlas are kept dark: the game lights them up again (LEAF_LIGHT). Blue, green, red.
TONE = np.array((0.60, 0.90, 0.86), np.float32)


def twigs(path):
    """Each quarter as (colour, slope, cut-out), cropped to the twig, with the foot of the stem in the middle."""
    sheet = cv2.imread(path, cv2.IMREAD_UNCHANGED).astype(np.float32) / 255
    if sheet.shape[2] != 4:
        sys.exit("The picture needs a clear background.")
    half = sheet.shape[0] // 2
    found = []
    for q in range(4):
        part = sheet[q // 2 * half:(q // 2 + 1) * half, q % 2 * half:(q % 2 + 1) * half]
        hole = part[:, :, 3]
        ys, xs = np.where(hole > 0.5)
        foot = int(xs[ys > ys.max() - 12].mean())
        wide = max(xs.max() - foot, foot - xs.min()) + 4
        top, end = max(0, ys.min() - 3), ys.max() + 1
        pad = cv2.copyMakeBorder(part, 0, 0, wide, wide, cv2.BORDER_CONSTANT)[top:end, foot:foot + 2 * wide]
        colour, hole = pad[:, :, :3], pad[:, :, 3]
        # Veins stand out of the picture as small slopes; every leaf also tips away from its stem.
        weight = cv2.GaussianBlur(hole, (0, 0), 2) + 1e-3
        grey = cv2.GaussianBlur(colour.mean(2) * hole, (0, 0), 2) / weight
        side = np.clip((np.arange(2 * wide) - wide) / (wide * 0.35), -1, 1)[None, :] * 0.22
        slope = np.dstack([np.clip(-cv2.Sobel(grey, cv2.CV_32F, 1, 0) * 2.2, -0.4, 0.4) + side, np.clip(cv2.Sobel(grey, cv2.CV_32F, 0, 1) * 2.2, -0.4, 0.4) + 0.08])
        found.append((colour, slope.astype(np.float32), hole))
    return found


class Cell:
    def __init__(self):
        self.colour = np.zeros((SIZE, SIZE, 3), np.float32)
        self.slope = np.zeros((SIZE, SIZE, 2), np.float32)
        self.hole = np.zeros((SIZE, SIZE), np.float32)

    def cover(self, colour, slope, hole):
        shade = np.clip(cv2.GaussianBlur(hole, (0, 0), 7) * 1.3 - hole, 0, 1)[:, :, None] * 0.6
        a = hole[:, :, None]
        self.colour = self.colour * (1 - shade) * (1 - a) + colour * a
        self.slope = self.slope * (1 - a) + slope * a
        self.hole = np.maximum(self.hole, hole)

    def lay(self, twig, x, y, length, angle, light):
        """`angle` 0 points up, positive leans right."""
        colour, slope, hole = twig
        h, w = hole.shape
        k = length / h
        c, s = math.cos(angle), math.sin(angle)
        m = np.array([[c * k, -s * k, x - c * k * w / 2 + s * k * h], [s * k, c * k, y - s * k * w / 2 - c * k * h]], np.float32)
        # Brought down in one step first, so that thin stems do not break up.
        soft = max(0.01, 0.35 / k)
        a = np.clip(cv2.warpAffine(cv2.GaussianBlur(hole, (0, 0), soft), m, (SIZE, SIZE)), 0, 1)
        flat = cv2.warpAffine(cv2.GaussianBlur(colour * hole[:, :, None], (0, 0), soft), m, (SIZE, SIZE)) / np.maximum(a, 1e-3)[:, :, None]
        n = cv2.warpAffine(slope, m, (SIZE, SIZE))
        turned = np.dstack([n[:, :, 0] * c + n[:, :, 1] * s, -n[:, :, 0] * s + n[:, :, 1] * c])
        self.cover(np.clip(flat * TONE * light, 0, 1), turned, a)

    def stem(self, points, thick):
        a = np.zeros((SIZE, SIZE), np.float32)
        for i in range(len(points) - 1):
            r = thick * (1 - 0.6 * i / len(points))
            cv2.line(a, tuple(int(v * 16) for v in points[i]), tuple(int(v * 16) for v in points[i + 1]), 1.0, max(1, round(r)), cv2.LINE_AA, 4)
        self.cover(np.full((SIZE, SIZE, 3), (0.11, 0.16, 0.21), np.float32), np.zeros((SIZE, SIZE, 2), np.float32), np.clip(a, 0, 1))


def branchlet(found, kinds, long, seed):
    """Twigs to the left and right of a stem that rises from the bottom of the cell, and one at its end."""
    dice = random.Random(seed)
    cell = Cell()
    n = len(kinds) - 1
    line = [(SIZE * (0.5 + 0.035 * math.sin(t * 4.2 + seed)), SIZE * (0.995 - t * 0.6)) for t in np.linspace(0, 1, 24)]
    cell.stem(line, 9)
    for i in range(n):
        t = 0.16 + 0.78 * i / n
        x, y = line[int(t * 23)]
        side = 1 if i % 2 else -1
        lean = side * (1.22 - 0.5 * t + dice.uniform(-0.1, 0.1))
        young = 0.82 if kinds[i] == YOUNG else 1
        cell.lay(found[kinds[i]], x, y, SIZE * long * dice.uniform(0.9, 1.05), lean, young * (0.72 + 0.28 * t + dice.uniform(-0.05, 0.05)))
    cell.lay(found[kinds[n]], *line[-1], SIZE * long, line[-1][0] / SIZE - 0.5, 0.86)
    return cell


def put(cell, at, albedo, data):
    """Gaps take the colour of nearby leaves, so that shrunken copies do not get dark edges."""
    a = cell.hole.copy()
    edge = 6
    a[:edge] = a[:, :edge] = a[:, -edge:] = a[-edge:] = 0
    weight = cv2.GaussianBlur(a, (0, 0), 24)[:, :, None] + 1e-3
    near = cv2.GaussianBlur(cell.colour * a[:, :, None], (0, 0), 24) / weight
    wide = (cell.colour * a[:, :, None]).sum((0, 1)) / a.sum()
    near = np.where(weight > 0.01, near, wide)
    colour = cell.colour * a[:, :, None] + near * (1 - a[:, :, None])
    flat = np.dstack([cell.slope[:, :, 1] * 0.5 + 0.5, a, cell.slope[:, :, 0] * 0.5 + 0.5])
    area = np.s_[at[0] * CELL:(at[0] + 1) * CELL, at[1] * CELL:(at[1] + 1) * CELL]
    for sheet, new in ((albedo, colour), (data, flat)):
        sheet[area] = (cv2.resize(new.astype(np.float32), (CELL, CELL), interpolation=cv2.INTER_AREA).clip(0, 1) * 255 + 0.5).astype(np.uint8)
    print(at, "covers", round(float(a.mean()), 3), "colour", (cell.colour[a > 0.5].mean(0) * 255).round(1))


def main():
    found = twigs(sys.argv[1])
    albedo, data = (cv2.imread(str(TEX / f"foliage_{n}.webp")) for n in ("albedo", "data"))
    put(branchlet(found, [FULL, WORN, FULL, FULL, THIN, FULL, FULL, YOUNG, YOUNG], 0.42, 3), (0, 0), albedo, data)
    put(branchlet(found, [THIN, WORN, THIN, FULL, THIN, YOUNG], 0.42, 8), (1, 1), albedo, data)
    cv2.imwrite(str(TEX / "foliage_albedo.webp"), albedo, [cv2.IMWRITE_WEBP_QUALITY, 88])
    cv2.imwrite(str(TEX / "foliage_data.webp"), data, [cv2.IMWRITE_WEBP_QUALITY, 80])


main()
