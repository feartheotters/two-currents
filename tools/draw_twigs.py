"""Puts pictured twigs and leaves into six cells of the leaf atlas: python3 tools/draw_twigs.py canopy-twigs.png

The picture holds four twigs with a clear background, one in each quarter: stem at the bottom, tip at the top. Several
are laid along a branchlet, so that a leaf keeps its true size on a card. `laurel` gets a full branchlet and `sparse` a
thin one. Single leaves cut from the same picture are put together the way other trees carry theirs: `broad` has wide
leaves by turns, `kapok` has leaves like hands, `fine` has rows of leaflets and `cacao` has long hanging ones. In all six
the stem is at the bottom of the cell. The other cells stay as tools/draw_foliage.py drew them.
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


# Leaves that lie free in the picture, from base to tip, as shares of its width: four green ones, a young and a worn one.
LEAVES = [((0.769, 0.278), (0.924, 0.217)), ((0.768, 0.347), (0.918, 0.317)), ((0.730, 0.237), (0.587, 0.156)), ((0.730, 0.314), (0.572, 0.289)), ((0.267, 0.711), (0.392, 0.586)), ((0.733, 0.836), (0.589, 0.774))]
GREEN, NEW, OLD = range(4), 4, 5


def leaves(path):
    """Each as (colour, slope, cut-out), base at the bottom and tip at the top."""
    sheet = cv2.imread(path, cv2.IMREAD_UNCHANGED).astype(np.float32) / 255
    found = []
    for base, tip in LEAVES:
        a, b = np.array(base) * sheet.shape[0], np.array(tip) * sheet.shape[0]
        tall = int(np.hypot(*(b - a))) + 8
        wide = int(tall * 0.27)
        up = (b - a) / np.hypot(*(b - a))
        right = np.array((-up[1], up[0]))
        start = a - right * wide + up * (tall - 4)
        m = np.array([[right[0], -up[0], start[0]], [right[1], -up[1], start[1]]], np.float32)
        part = cv2.warpAffine(sheet, m, (2 * wide, tall), flags=cv2.INTER_LINEAR | cv2.WARP_INVERSE_MAP)
        y, x = np.mgrid[0:tall, 0:2 * wide]
        # Neighbours that reach into the frame are cut away.
        within = np.hypot((x - wide) / (wide * 0.98), (y - tall / 2) / (tall * 0.51)) < 1
        hole = part[:, :, 3] * within
        _, one, stats, _ = cv2.connectedComponentsWithStats((hole > 0.5).astype(np.uint8))
        hole = hole * cv2.dilate((one == 1 + stats[1:, 4].argmax()).astype(np.uint8), np.ones((3, 3)))
        colour = part[:, :, :3]
        weight = cv2.GaussianBlur(hole, (0, 0), 2) + 1e-3
        grey = cv2.GaussianBlur(colour.mean(2) * hole, (0, 0), 2) / weight
        side = np.clip((x - wide) / (wide * 0.5), -1, 1) * 0.3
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

    def lay(self, twig, x, y, length, angle, light, broad=1.0):
        """`angle` 0 points up, positive leans right. `broad` widens it."""
        colour, slope, hole = twig
        h, w = hole.shape
        k = length / h
        c, s = math.cos(angle), math.sin(angle)
        r = k * broad
        m = np.array([[c * r, -s * k, x - c * r * w / 2 + s * k * h], [s * r, c * k, y - s * r * w / 2 - c * k * h]], np.float32)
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


class Grower:
    """Lays single leaves along stems. Lengths are shares of the cell."""

    def __init__(self, found, seed):
        self.found, self.dice, self.cell = found, random.Random(seed), Cell()

    def one(self, x, y, long, angle, light, broad):
        roll = self.dice.random()
        kind = NEW if roll < 0.05 else OLD if roll < 0.065 else self.dice.choice(GREEN)
        light *= (0.75 if kind == NEW else 0.8 if kind == OLD else 1) * self.dice.uniform(0.9, 1.08)
        self.cell.lay(self.found[kind], x, y, SIZE * long * self.dice.uniform(0.88, 1.1), angle, light, broad)

    def line(self, x, y, long, angle, bend, thick):
        """A stem as points with the way it runs at each."""
        points = []
        for i in range(25):
            points.append((x, y, angle))
            x, y, angle = x + math.sin(angle) * SIZE * long / 24, y - math.cos(angle) * SIZE * long / 24, angle + bend / 24
        self.cell.stem([p[:2] for p in points], thick)
        return points

    def along(self, points, count, start, long, lean, light, broad=1.0, both=False):
        """Leaves by turns to the left and right (or in pairs), and one at the end."""
        for i in range(count):
            t = start + (0.97 - start) * i / count
            x, y, angle = points[int(t * 24)]
            for side in ((-1, 1) if both else (1 if i % 2 else -1,)):
                self.one(x, y, long * (0.8 + 0.3 * math.sin(t * math.pi)), angle + side * (lean * (1.15 - 0.5 * t) + self.dice.uniform(-0.12, 0.12)), light * (0.72 + 0.28 * t), broad)
        x, y, angle = points[-1]
        self.one(x, y, long, angle, light, broad)


def broad(found):
    g = Grower(found, 5)
    main = g.line(SIZE * 0.5, SIZE * 0.995, 0.66, -0.06, 0.12, 10)
    for t, side in ((0.12, -1), (0.2, 1), (0.36, -1), (0.46, 1), (0.6, -1), (0.7, 1)):
        x, y, angle = main[int(t * 24)]
        g.along(g.line(x, y, 0.3 - 0.12 * t, angle + side * 1.0, -side * 0.35, 6), 5, 0.3, 0.2, 1.0, 0.78 + 0.2 * t, 1.55)
    g.along(main, 5, 0.6, 0.21, 1.0, 1.0, 1.55)
    return g.cell


def kapok(found):
    g = Grower(found, 11)
    main = g.line(SIZE * 0.5, SIZE * 0.995, 0.62, 0.05, -0.1, 12)
    hands = [(0.2 + 0.1 * i, (1 if i % 2 else -1) * (1.35 - 0.09 * i), 0.24 - 0.012 * i) for i in range(8)] + [(0.7, -0.25, 0.13), (1.0, 0.1, 0.12)]
    for t, lean, stalk in hands:
        x, y, angle = main[min(24, int(t * 24))]
        x, y, angle = g.line(x, y, stalk, angle + lean, -lean * 0.25, 4)[-1]
        for k in (-3, 3, -2, 2, -1, 1, 0):
            g.one(x, y, 0.185 - 0.022 * abs(k), angle + k * 0.56, 0.72 + 0.3 * min(1, t) + 0.03 * (3 - abs(k)), 0.85)
    return g.cell


def fine(found):
    g = Grower(found, 17)
    main = g.line(SIZE * 0.5, SIZE * 0.995, 0.66, -0.04, 0.08, 9)
    for i in range(11):
        t = 0.1 + 0.085 * i
        x, y, angle = main[int(t * 24)]
        side = 1 if i % 2 else -1
        g.along(g.line(x, y, 0.41 - 0.16 * t, angle + side * (1.2 - 0.5 * t), -side * 0.3, 4), 9, 0.14, 0.082, 1.2, 0.76 + 0.26 * t, 1.35, both=True)
    x, y, angle = main[-1]
    g.along(g.line(x, y, 0.24, angle, 0.1, 4), 8, 0.1, 0.082, 1.2, 1.0, 1.35, both=True)
    return g.cell


def cacao(found):
    g = Grower(found, 23)
    main = g.line(SIZE * 0.5, SIZE * 0.995, 0.5, 0.04, -0.08, 12)
    g.along(main, 9, 0.12, 0.46, 1.25, 0.95, 1.05)
    return g.cell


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
    single = leaves(sys.argv[1])
    for draw, at in ((broad, (0, 1)), (kapok, (0, 2)), (fine, (0, 3)), (cacao, (1, 0))):
        put(draw(single), at, albedo, data)
    cv2.imwrite(str(TEX / "foliage_albedo.webp"), albedo, [cv2.IMWRITE_WEBP_QUALITY, 88])
    cv2.imwrite(str(TEX / "foliage_data.webp"), data, [cv2.IMWRITE_WEBP_QUALITY, 80])


main()
