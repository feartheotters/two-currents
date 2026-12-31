"""Draws strips of hair, strand by strand, into the hair sheet: python3 tools/draw_hair.py

They take the place of the MakeHuman picture of long hair (the top left 512 x 512 of hair.webp). view/hairStrips.ts lays
the strips over the head in layers. Run this again after scripts/packBodies.mjs, which writes the whole sheet afresh.
Needs Pillow and numpy. The same numbers always give the same picture.
"""

import math
import random
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw

SHEET = Path(__file__).parent.parent / "src/assets/bodies/hair.webp"
SIZE = 512
FINE = 6  # Drawn this many times larger, then brought down, so that a strand can be thinner than a dot.

# Left edge and width of each strip, in dots. view/hairStrips.ts has the same numbers.
SHELL = (0, 152)
STRIPS = [(156, 80), (240, 80), (324, 80)]
WISPS = [(408, 50), (460, 50)]
# Strips of short hair lie in the free corner above the short shell's own picture.
SHORT_TOP, SHORT_TALL = 514, 112
SHORT = [(2, 38), (42, 38)]
SHORT_WISP = (82, 32)


def strip(width, strands, thick, ragged, start, wave, seed, tall=SIZE):
    """One strip as brightness and cover. `ragged` is how far up the shortest strands end, `start` how far down the last begin."""
    dice = random.Random(seed)
    w, h = width * FINE, tall * FINE
    light, cover = Image.new("L", (w, h), 0), Image.new("L", (w, h), 0)
    on_light, on_cover = ImageDraw.Draw(light), ImageDraw.Draw(cover)
    # Strands gather into locks toward their tips.
    locks = [(dice.uniform(0.12, 0.88), dice.uniform(0.7, 1.0)) for _ in range(max(2, width // 14))]
    for n in range(strands):
        root = dice.uniform(0.05, 0.95)
        lock, reach = min(locks, key=lambda one: abs(one[0] - root) + dice.uniform(0, 0.12))
        tip = lock + (root - lock) * dice.uniform(0.25, 0.85)
        first = dice.random() ** 2 * start
        last = min(0.995, 1 - ragged * (1 - reach * (1 - dice.random() ** 2 * 0.8)))
        phase, turns, swing = dice.uniform(0, 6.28), dice.uniform(0.6, 1.8), dice.uniform(0.2, 1) * wave
        deep = n / strands  # Later strands lie on top, and are lighter.
        tone = int(255 * min(1, (0.3 + 0.34 * deep) * dice.uniform(0.75, 1.25)))
        points = []
        for i in range(41):
            t = first + (last - first) * i / 40
            x = root + (tip - root) * t * t + swing * t * math.sin(phase + turns * 6.28 * t)
            points.append((min(0.985, max(0.015, x)) * w, t * h))
        for i in range(40):
            left = 1 - i / 40
            line = max(1, round(thick * FINE * min(1, 0.35 + left * 2.4)))
            on_light.line(points[i : i + 2], fill=tone, width=line)
            on_cover.line(points[i : i + 2], fill=255, width=line)
    light, cover = (np.asarray(one, dtype=np.float32).reshape(tall, FINE, width, FINE).mean(axis=(1, 3)) for one in (light, cover))
    return light / np.maximum(cover / 255, 1e-3), cover


def lay(sheet, light, cover, drawn, top):
    """Draws the strips and puts them into the sheet, this far down."""
    for (left, width), how in drawn:
        tone, over = strip(width, **how)
        filled = over > 8
        # Under the gaps goes the strip's own middle tone, so that no pale edge shows when the picture is made small.
        light[:, left : left + width] = np.where(filled, tone, tone[filled].mean())
        cover[:, left : left + width] = over
    light = np.clip(light * 128 / light[cover > 128].mean(), 0, 255)
    area = np.s_[top : top + light.shape[0], : light.shape[1]]
    sheet[area][..., :3] = light[..., None].astype(np.uint8)
    sheet[area][..., 3] = np.clip(cover, 0, 255).astype(np.uint8)


def main():
    sheet = np.asarray(Image.open(SHEET).convert("RGBA")).copy()
    light, cover = np.full((SIZE, SIZE), 118, np.float32), np.zeros((SIZE, SIZE), np.float32)
    drawn = [(SHELL, dict(strands=620, thick=1.1, ragged=0.22, start=0, wave=0.01, seed=1))]
    drawn += [(place, dict(strands=150, thick=0.95, ragged=0.42, start=0.03, wave=0.03, seed=11 + i)) for i, place in enumerate(STRIPS)]
    drawn += [(place, dict(strands=34, thick=0.8, ragged=0.75, start=0.1, wave=0.06, seed=31 + i)) for i, place in enumerate(WISPS)]
    lay(sheet, light, cover, drawn, 0)
    light, cover = np.full((SHORT_TALL, 116), 118, np.float32), np.zeros((SHORT_TALL, 116), np.float32)
    drawn = [(place, dict(strands=78, thick=0.95, ragged=0.6, start=0.12, wave=0.05, seed=51 + i, tall=SHORT_TALL)) for i, place in enumerate(SHORT)]
    drawn += [(SHORT_WISP, dict(strands=22, thick=0.8, ragged=0.7, start=0.2, wave=0.12, seed=61, tall=SHORT_TALL))]
    lay(sheet, light, cover, drawn, SHORT_TOP)
    Image.fromarray(sheet).save(SHEET, quality=88, alpha_quality=88, method=6)
    print(f"{SHEET.name}: {SHEET.stat().st_size / 1024:.0f} kB")


if __name__ == "__main__":
    main()
