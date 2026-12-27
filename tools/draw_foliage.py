"""Builds the leaf atlas and the cloud map from CC0 photographs.

usage: python3 tools/draw_foliage.py RAWDIR OUTDIR
RAWDIR/leaf holds single photographed leaves from ambientCG, a fern from Poly Haven and one sky photograph
(names in CREDITS.md). Leaves are cut out one by one and laid along twigs to make branches, fronds and plants.

Writes foliage_albedo.png and foliage_data.png (4 x 4 cells; data is R = normal x, G = cut-out, B = normal y)
and clouds.png (R = brightness, G = cover; top row is overhead, bottom row the horizon).
"""
import math
import os
import random
import sys

import cv2
import numpy as np

RAW, OUT = sys.argv[1], sys.argv[2]
os.makedirs(OUT, exist_ok=True)
CELL = 1024  # drawn at twice the size it is kept at
rng = random.Random(5)


# ------------------------------- Cutting out ---------------------------------
def leaves(name, flip=True, sideways=False, low=2500):
    """Every leaf in a photo as (colour, normal, cut-out), stem at the bottom, tip at the top."""
    colour = cv2.imread(f"{RAW}/leaf/{name}_Color.jpg").astype(np.float32) / 255
    normal = cv2.imread(f"{RAW}/leaf/{name}_NormalGL.jpg")[:, :, ::-1].astype(np.float32) / 127.5 - 1
    hole = cv2.imread(f"{RAW}/leaf/{name}_Opacity.jpg", 0).astype(np.float32) / 255
    if sideways:  # tips point right in these photos
        colour, hole = (cv2.rotate(m, cv2.ROTATE_90_COUNTERCLOCKWISE) for m in (colour, hole))
        normal = cv2.rotate(normal, cv2.ROTATE_90_COUNTERCLOCKWISE)
        normal = np.dstack([-normal[:, :, 1], normal[:, :, 0], normal[:, :, 2]])
    count, _, stats, _ = cv2.connectedComponentsWithStats((hole > 0.5).astype(np.uint8))
    found = []
    for i in range(1, count):
        x, y, w, h, area = stats[i]
        if area < low or h < w:
            continue
        cut = np.s_[max(0, y - 2):y + h + 2, max(0, x - 2):x + w + 2]
        found.append((colour[cut], normal[cut], hole[cut]))
    print(name, len(found))
    return found


def fern():
    colour = cv2.imread(f"{RAW}/leaf/fern_diff.jpg").astype(np.float32) / 255
    normal = cv2.imread(f"{RAW}/leaf/fern_nor.jpg")[:, :, ::-1].astype(np.float32) / 127.5 - 1
    hole = cv2.imread(f"{RAW}/leaf/fern_alpha.png", 0).astype(np.float32) / 255
    boxes = [(560, 20, 700, 490), (522, 520, 660, 990), (320, 20, 470, 785), (725, 105, 860, 920)]
    return [(colour[y0:y1, x0:x1], normal[y0:y1, x0:x1], np.where(hole[y0:y1, x0:x1] > 0.3, hole[y0:y1, x0:x1], 0)) for x0, y0, x1, y1 in boxes]


# --------------------------------- Canvas ------------------------------------
class Cell:
    def __init__(self, w=CELL, h=CELL):
        self.w, self.h = w, h
        self.colour = np.zeros((h, w, 3), np.float32)
        self.normal = np.zeros((h, w, 2), np.float32)
        self.hole = np.zeros((h, w), np.float32)

    def lay(self, leaf, x, y, length, angle, tone=(1, 1, 1), light=1.0, wide=1.0, curl=0.0):
        """Puts a leaf down with its stem at (x, y). `angle` 0 points up, positive leans right."""
        colour, normal, hole = leaf
        h, w = hole.shape
        k = length / h
        c, s = math.cos(angle), math.sin(angle)
        # Source pixel (u, v) goes to: across = (u - w/2) * k * wide, up = (h - v) * k, then turned.
        m = np.array([[c * k * wide, -s * k, 0], [s * k * wide, c * k, 0]], np.float32)
        m[0, 2] = x - (m[0, 0] * w / 2 + m[0, 1] * h)
        m[1, 2] = y - (m[1, 0] * w / 2 + m[1, 1] * h)
        size = (self.w, self.h)
        smooth = cv2.INTER_AREA if k < 0.6 else cv2.INTER_LINEAR
        a = np.clip(cv2.warpAffine(hole, m, size, flags=smooth), 0, 1)
        if a.max() < 0.05:
            return
        tint = np.array(tone[::-1], np.float32)
        # Darker toward the stem, where other leaves shade it.
        v = np.linspace(1.08, 0.66, h, dtype=np.float32)[:, None, None]
        pic = cv2.warpAffine(colour * tint * light * v, m, size, flags=smooth)
        n = cv2.warpAffine(normal, m, size, flags=smooth)
        nx = n[:, :, 0] * c + n[:, :, 1] * s + curl
        ny = -n[:, :, 0] * s + n[:, :, 1] * c
        a3 = a[:, :, None]
        # A soft shadow just outside the leaf separates it from what lies behind.
        rim = np.clip(cv2.GaussianBlur(a, (0, 0), 5) - a, 0, 1) * 0.75
        self.colour *= (1 - rim)[:, :, None]
        self.colour = self.colour * (1 - a3) + pic * a3
        self.normal = self.normal * (1 - a3) + np.dstack([nx, ny]) * a3
        self.hole = np.maximum(self.hole, a)

    def stick(self, points, r0, r1, tone=(0.30, 0.24, 0.17)):
        steps = 60
        pts = np.array(points, np.float32)
        t = np.linspace(0, len(pts) - 1, steps)
        i = np.minimum(t.astype(int), len(pts) - 2)
        line = pts[i] + (pts[i + 1] - pts[i]) * (t - i)[:, None]
        for j in range(steps - 1):
            r = r0 + (r1 - r0) * j / steps
            a, b = tuple(int(v) for v in line[j]), tuple(int(v) for v in line[j + 1])
            shade = [c * (0.8 + 0.3 * rng.random()) for c in tone[::-1]]
            cv2.line(self.colour, a, b, shade, max(1, int(r * 2)), cv2.LINE_AA)
            cv2.line(self.normal, a, b, (0, 0), max(1, int(r * 2)), cv2.LINE_AA)
            cv2.line(self.hole, a, b, 1.0, max(1, int(r * 2)), cv2.LINE_AA)


def green(base, spread=0.16, young=0.07, old=0.02):
    """A leaf's tint and brightness. Most are like `base`, a few are new and yellow, a few are dying."""
    roll = rng.random()
    if roll < old:
        return (base[0] * 1.7, base[1] * 1.05, base[2] * 0.8), rng.uniform(0.6, 0.9)
    tone = [c * rng.uniform(1 - spread * 0.4, 1 + spread * 0.4) for c in base]
    if roll < old + young:
        tone = [tone[0] * 1.5, tone[1] * 1.25, tone[2] * 0.9]
    return tone, rng.uniform(1 - spread, 1 + spread)


# --------------------------------- Plants ------------------------------------
def spray(sets, base, size, count=95, reach=0.44, twigs=7, wide=1.0, droop=0.0, gap=0.0):
    """A leafy branch end seen from outside the crown: twigs from the middle, leaves turned outward."""
    cell = Cell()
    cx, cy = cell.w / 2, cell.h / 2
    ends = []
    for i in range(twigs):
        a = i / twigs * 2 * math.pi + rng.uniform(-0.3, 0.3)
        r = cell.w * reach * rng.uniform(0.6, 0.9)
        ends.append((cx + math.sin(a) * r, cy - math.cos(a) * r, a))
        cell.stick([(cx, cy), (cx + math.sin(a + 0.2) * r * 0.5, cy - math.cos(a + 0.2) * r * 0.5), ends[-1][:2]], 7, 3)
    order = []
    for i in range(count):
        ex, ey, a = ends[i % twigs]
        t = rng.random() ** 0.6
        # A third of the leaves fill in between the twigs, so the branch has no star of gaps in it.
        loose = 105 if i % 3 == 0 else 44
        x, y = cx + (ex - cx) * t + rng.gauss(0, loose), cy + (ey - cy) * t + rng.gauss(0, loose)
        away = math.atan2(x - cx, cy - y)
        order.append((i / count, x, y, away + rng.gauss(0, 0.75)))
    for depth, x, y, a in order:
        if rng.random() < gap:
            continue
        tone, light = green(base)
        cell.lay(rng.choice(sets), x, y, size * rng.uniform(0.75, 1.2), a + droop * math.sin(a), tone, light * (0.52 + 0.62 * depth), wide * rng.uniform(0.7, 1.05), rng.uniform(-0.25, 0.25))
    return cell


def palmate(sets, base, fingers, size, heads, wide=0.8):
    """Leaves with fingers from one point, as kapok and manioc have."""
    cell = Cell()
    cx, cy = cell.w / 2, cell.h / 2
    for i in range(heads):
        depth = i / max(1, heads - 1)
        a = i * 2.4
        r = cell.w * 0.33 * math.sqrt((i + 0.3) / heads) * (0 if heads == 1 else 1)
        x, y = cx + math.sin(a) * r, cy - math.cos(a) * r
        if heads > 1:
            cell.stick([(cx, cy), (x, y)], 4, 2)
        turn = a + rng.uniform(-0.6, 0.6) if heads > 1 else 0
        spread = 1.75 if heads > 1 else 2.3
        for f in sorted(range(fingers), key=lambda f: -abs(f - (fingers - 1) / 2)):
            k = (f - (fingers - 1) / 2) / ((fingers - 1) / 2)
            tone, light = green(base, 0.1)
            cell.lay(rng.choice(sets), x, y, size * (1 - 0.34 * abs(k)) * rng.uniform(0.92, 1.06), turn + k * spread, tone, light * (0.55 + 0.55 * depth if heads > 1 else 1), wide, k * 0.25)
    return cell


def pinnate(sets, base, twigs=9):
    """Fine leaflets in pairs along each twig, as copaíba has."""
    cell = Cell()
    cx, cy = cell.w / 2, cell.h / 2
    for i in range(twigs * 2):
        depth = i / (twigs * 2 - 1)
        a = i * 2.4 + rng.uniform(-0.2, 0.2)
        start = rng.uniform(0.02, 0.12) * cell.w
        length = cell.w * rng.uniform(0.3, 0.4)
        x0, y0 = cx + math.sin(a) * start, cy - math.cos(a) * start
        cell.stick([(cx, cy), (x0 + math.sin(a) * length, y0 - math.cos(a) * length)], 4, 2)
        for j in range(9):
            t = (j + 0.6) / 9
            x, y = x0 + math.sin(a) * length * t, y0 - math.cos(a) * length * t
            for side in (-1, 1):
                tone, light = green(base, 0.14)
                cell.lay(rng.choice(sets), x, y, 104 * (1 - 0.35 * abs(t - 0.45)), a + side * rng.uniform(0.85, 1.25), tone, light * (0.55 + 0.55 * depth), 0.85, side * 0.2)
    return cell


def curtain(sets, base):
    """Hanging stems with leaves in pairs. The top of the cell is where they are fixed."""
    cell = Cell()
    for i in range(9):
        depth = i / 8
        x = cell.w * (0.08 + 0.84 * ((i * 0.38) % 1))
        length = cell.h * rng.uniform(0.6, 0.97)
        bend = rng.uniform(-60, 60)
        cell.stick([(x, 0), (x + bend, length * 0.5), (x + bend * 0.4, length)], 4, 2, (0.28, 0.30, 0.16))
        y = 20
        while y < length:
            t = y / length
            at = x + (bend * t * 2 if t < 0.5 else bend * (1 - (t - 0.5) * 1.2))
            for side in (-1, 1):
                if rng.random() < 0.82:
                    tone, light = green(base)
                    cell.lay(rng.choice(sets), at, y, rng.uniform(66, 104), math.pi - side * rng.uniform(0.5, 1.25), tone, light * (0.5 + 0.6 * depth), 0.9, side * 0.25)
            y += rng.uniform(26, 44)
    return cell


def frond(sets, base, pairs, blade, width, comb, droop, ragged):
    """A palm frond lying on its side: stem at the left, tip at the right. Two cells wide."""
    cell = Cell(CELL * 2, CELL)
    mid = cell.h / 2
    x0, x1 = 20, cell.w - 150
    order = [(i, side) for i in range(pairs) for side in (-1, 1)]
    rng.shuffle(order)
    for i, side in order:
        t = (i + 0.5) / pairs
        x = x0 + (x1 - x0) * (0.1 + 0.9 * t)
        size = blade * math.sin(math.pi * min(1, 0.2 + t * 0.78)) ** 0.6 * rng.uniform(0.9, 1.06)
        lean = math.pi / 2 - side * (comb - 0.55 * t) + rng.gauss(0, ragged)
        tone, light = green(base, 0.16, 0.05, 0.02)
        cell.lay(rng.choice(sets), x, mid, size, lean, tone, light * rng.uniform(0.72, 1.1), width, side * droop)
    cell.stick([(0, mid), (x1 + 20, mid)], 9, 2.5, (0.42, 0.44, 0.22))
    return cell


def clump(sets, base, count, size, spread, wide=1.0):
    """A plant from the side: leaves rising from one spot at the bottom."""
    cell = Cell()
    for i in range(count):
        depth = i / max(1, count - 1)
        k = rng.uniform(-1, 1)
        x = cell.w / 2 + k * 46
        length = size * rng.uniform(0.6, 1.0) * (1 - 0.25 * abs(k))
        tone, light = green(base)
        cell.lay(rng.choice(sets), x, cell.h - 4, length, k * spread, tone, light * (0.5 + 0.6 * depth), wide * rng.uniform(0.8, 1.1), k * 0.3)
    return cell


def stalked(sets, base, count, size):
    """Heart-shaped leaves on long stalks."""
    cell = Cell()
    for i in range(count):
        depth = i / max(1, count - 1)
        k = (i * 0.618 % 1) * 2 - 1
        top = cell.h * (0.2 + 0.5 * abs(k) + rng.uniform(0, 0.22) * (1 - depth))
        x = cell.w / 2 + k * cell.w * 0.33
        cell.stick([(cell.w / 2 + k * 20, cell.h), (cell.w / 2 + k * cell.w * 0.14, (top + cell.h) / 2), (x, top)], 5, 3, (0.24, 0.32, 0.12))
        tone, light = green(base)
        cell.lay(rng.choice(sets), x, top, size * rng.uniform(0.8, 1.15), k * 1.5 + rng.uniform(-0.4, 0.4), tone, light * (0.55 + 0.55 * depth), rng.uniform(0.8, 1.0), k * 0.3)
    return cell


def fern_cell(fronds, base):
    cell = Cell()
    tone, light = green(base, 0.05)
    cell.lay(fronds[0], cell.w / 2, cell.h - 4, cell.h * 0.97, 0.0, tone, light * 1.1, 1.5)
    return cell


# --------------------------------- Atlas -------------------------------------
def atlas():
    laurel, beech, long_leaf, heart = leaves("LeafSet022"), leaves("LeafSet024"), leaves("LeafSet018"), leaves("LeafSet004")
    blade, grass = leaves("Foliage001", low=3000), leaves("Foliage006", low=2500)
    # Palm leaflets: the straight, green blades of grass only.
    leaflet = [b for b in blade if b[2].shape[0] / b[2].shape[1] > 9 and b[0][b[2] > 0.5][:, 1].mean() > b[0][b[2] > 0.5][:, 2].mean() * 1.05]
    print("leaflets", len(leaflet))
    laurel = [laurel[i] for i in range(len(laurel)) if laurel[i][0][:, :, 2].mean() < 0.62] or laurel
    dark, mid, warm = (0.50, 0.56, 0.42), (0.62, 0.68, 0.50), (0.72, 0.72, 0.52)
    cells = {
        (0, 0): spray(laurel, dark, 150, 175),
        (0, 1): spray(beech, dark, 112, 210, twigs=8),
        (0, 2): palmate(laurel, mid, 7, 185, 14, 0.7),
        (0, 3): pinnate(beech, warm),
        (1, 0): spray(long_leaf, (0.33, 0.47, 0.42), 330, 34, 0.3, 6, 0.95),
        (1, 1): spray(laurel, (0.46, 0.55, 0.44), 108, 170, twigs=9, gap=0.1),
        (1, 2): curtain(beech, mid),
        (1, 3): fern_cell(fern(), (1.25, 1.25, 1.05)),
        (2, 0): frond(leaflet, (0.86, 0.98, 0.72), 58, 480, 1.25, 1.0, 0.35, 0.04),
        (2, 2): frond(leaflet, (0.95, 1.05, 0.78), 76, 440, 1.3, 0.85, 0.2, 0.3),
        (3, 0): stalked(heart, (1.0, 0.98, 0.9), 13, 330),
        (3, 1): clump(blade + grass, (1.05, 1.0, 0.85), 34, 960, 0.75, 1.5),
        (3, 2): palmate(laurel[1:3], (0.72, 0.80, 0.60), 7, 470, 1, 0.42),
        (3, 3): clump(long_leaf[:1], (0.36, 0.52, 0.46), 1, 1000, 0.0, 0.95),
    }
    colour = np.zeros((CELL * 4, CELL * 4, 3), np.float32)
    data = np.zeros((CELL * 4, CELL * 4, 3), np.float32)
    data[:, :, (0, 2)] = 0.5
    for (row, col), cell in cells.items():
        area = np.s_[row * CELL:row * CELL + cell.h, col * CELL:col * CELL + cell.w]
        # Gaps take the colour of nearby leaves, so shrunken copies do not get dark edges.
        a = cell.hole[:, :, None]
        weight = cv2.GaussianBlur(cell.hole, (0, 0), 24)[:, :, None] + 1e-3
        spread = cv2.GaussianBlur(cell.colour * a, (0, 0), 24) / weight
        wide = (cell.colour * a).sum((0, 1)) / max(1, cell.hole.sum())
        spread = np.where(weight > 0.01, spread, wide)
        edge = 6
        hole = cell.hole.copy()
        for side in (np.s_[:edge], np.s_[-edge:]):
            if not (row in (3,) or (row, col) in ((1, 3),)):
                hole[side] = 0
            hole[:, side] = 0
        if (row, col) == (1, 2):
            hole[:edge] = cell.hole[:edge]
        if row == 2:
            hole[:, :edge] = cell.hole[:, :edge]
        colour[area] = cell.colour * a + spread * (1 - a)
        data[area] = np.dstack([cell.normal[:, :, 1] * 0.5 + 0.5, hole, cell.normal[:, :, 0] * 0.5 + 0.5])  # B, G, R
    half = (CELL * 2, CELL * 2)
    cv2.imwrite(f"{OUT}/foliage_albedo.png", (cv2.resize(colour, half, interpolation=cv2.INTER_AREA).clip(0, 1) * 255).astype(np.uint8))
    cv2.imwrite(f"{OUT}/foliage_data.png", (cv2.resize(data, half, interpolation=cv2.INTER_AREA).clip(0, 1) * 255).astype(np.uint8))


# --------------------------------- Clouds ------------------------------------
def clouds():
    sky = cv2.imread(f"{RAW}/leaf/clouds.hdr", cv2.IMREAD_UNCHANGED)
    sky = np.minimum(sky[:sky.shape[0] // 2], 40)
    h, w = sky.shape[:2]
    blue, green_, red = (sky[:, :, i] for i in range(3))
    ratio = red / np.maximum(blue, 1e-4)
    # Clear sky is the bluest thing nearby. What is less blue than that is cloud.
    small = cv2.resize(ratio, (w // 8, h // 8), interpolation=cv2.INTER_AREA)
    pad = np.pad(small, ((24, 24), (48, 48)), mode="wrap")
    pad[:24], pad[-24:] = pad[24:25], pad[-25:-24]
    clear = cv2.GaussianBlur(cv2.erode(pad, np.ones((25, 45), np.uint8)), (0, 0), 12)[24:-24, 48:-48]
    clear = cv2.resize(clear, (w, h), interpolation=cv2.INTER_CUBIC)
    cover = np.clip((ratio - clear - 0.05) / np.maximum(0.16, 0.86 - clear), 0, 1)
    cover = cover * cover * (3 - 2 * cover)
    light = 0.2126 * red + 0.7152 * green_ + 0.0722 * blue
    # The photo's own sun must not show: hold brightness to what a lit cloud has.
    white = np.percentile(light[cover > 0.8], 72)
    light = np.clip(light / white, 0, 2.5)
    # Even out the side of the photo that faced its own sun. The game's sun is somewhere else.
    wrap = lambda m: cv2.GaussianBlur(np.pad(m, ((0, 0), (400, 400)), mode="wrap"), (0, 0), 90)[:, 400:-400]
    around = wrap(light * cover) / (wrap(cover) + 0.02)
    light = np.clip(light / np.maximum(0.35, around) ** 0.75, 0, 1.4) / 1.4
    up = np.linspace(0, 1, h)[:, None]
    cover = cover * np.clip((1 - up) * 14, 0, 1)  # nothing right at the horizon, where haze takes over
    print("cloud cover", round(float((cover > 0.5).mean()), 2))
    out = np.dstack([np.zeros_like(light), cover, light])
    cv2.imwrite(f"{OUT}/clouds.png", (cv2.resize(out, (2048, 512), interpolation=cv2.INTER_AREA).clip(0, 1) * 255).astype(np.uint8))


atlas()
clouds()
print("drawn")
