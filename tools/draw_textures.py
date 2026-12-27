"""Draws the textures that no photo library has: hanging palm thatch and painted pottery.

usage: python3 tools/draw_textures.py OUTDIR
Writes fringe_albedo / fringe_normal / fringe_alpha (tile sideways, v = 1 is where the leaves are tied)
and pottery.png (rows of rim-to-base skins for turned pots). scripts/buildAssets.mjs packs them.
Everything here is drawn from random numbers and plain geometry. No outside images are used.
"""
import math
import os
import random
import sys

import cairocffi as cairo
import cv2
import numpy as np

OUT = sys.argv[1]
os.makedirs(OUT, exist_ok=True)


def surface(w, h, fill=None):
    image = cairo.ImageSurface(cairo.FORMAT_ARGB32, w, h)
    ctx = cairo.Context(image)
    if fill:
        ctx.set_source_rgb(*fill)
        ctx.paint()
    return image, ctx


def pixels(image):
    w, h = image.get_width(), image.get_height()
    return np.frombuffer(image.get_data(), np.uint8).reshape(h, w, 4)[:, :, :3].copy()  # BGR


# ------------------------------- Thatch fringe -------------------------------
def fringe(w=1024, h=512, seed=7):
    rng = random.Random(seed)
    albedo, a = surface(w, h, (0.30, 0.22, 0.13))
    normal, n = surface(w, h, (0.5, 0.5, 1.0))
    alpha, m = surface(w, h, (0, 0, 0))
    m.set_source_rgb(1, 1, 1)
    m.rectangle(0, 0, w, h * 0.40)
    m.fill()
    layers = 5
    for layer in range(layers):
        depth = layer / (layers - 1)  # 0 is the back
        count = 150 if layer else 230
        for _ in range(count):
            x = rng.random() * w
            top = -10 if layer < 3 else rng.uniform(-10, h * 0.22)
            # Most leaves end near the same line, a few hang well below it.
            length = h * (rng.gauss(0.80, 0.075) if rng.random() < 0.85 else rng.uniform(0.62, 0.985)) - top
            length = min(length, h * 0.99 - top)
            half = rng.uniform(2.6, 6.6) * (1.0 if layer else 1.3)
            lean = rng.gauss(0, 0.05) * length
            bend = rng.gauss(0, 7)
            # Weathered straw: gold, tan and grey, with the odd dark leaf.
            tone = rng.random()
            r, g, b = (0.72, 0.56, 0.33) if tone < 0.42 else (0.62, 0.50, 0.34) if tone < 0.78 else (0.56, 0.50, 0.41) if tone < 0.93 else (0.40, 0.29, 0.17)
            lift = (0.50 + 0.50 * depth) * rng.uniform(0.82, 1.14)
            for shift in (-w, 0, w):
                x0, x1 = x + shift, x + shift + lean
                if max(x0, x1) < -40 or min(x0, x1) > w + 40:
                    continue
                mid = (x0 + x1) / 2 + bend
                y1 = top + length

                def edge(ctx, side_a, side_b):
                    ctx.move_to(x0 + side_a * half, top)
                    ctx.curve_to(mid + side_a * half, top + length * 0.4, mid + side_a * half, top + length * 0.7, x1, y1)
                    ctx.curve_to(mid + side_b * half, top + length * 0.7, mid + side_b * half, top + length * 0.4, x0 + side_b * half, top)
                    ctx.close_path()

                shade = cairo.LinearGradient(0, top, 0, y1)
                for at, k in ((0, 0.42), (0.3, 0.62), (0.62, 0.95), (1, 1.08)):
                    shade.add_color_stop_rgb(at, min(1, r * lift * k), min(1, g * lift * k), min(1, b * lift * k))
                dark = cairo.LinearGradient(0, top, 0, y1)
                for at, k in ((0, 0.34), (0.3, 0.48), (0.62, 0.72), (1, 0.8)):
                    dark.add_color_stop_rgb(at, r * lift * k, g * lift * k, b * lift * k)
                # A dark rim first, so each leaf stands off the ones behind it.
                a.set_source_rgba(0.10, 0.07, 0.04, 0.55)
                a.set_line_width(2.4)
                edge(a, -1, 1)
                a.stroke()
                a.set_source(shade)
                edge(a, -1, 0)
                a.fill()
                a.set_source(dark)
                edge(a, 0, 1)
                a.fill()
                # A leaf is folded along its rib: one half faces left, the other right.
                tilt = 0.30
                n.set_source_rgb(0.5 - tilt, 0.5, 0.92)
                edge(n, -1, 0)
                n.fill()
                n.set_source_rgb(0.5 + tilt, 0.5, 0.92)
                edge(n, 0, 1)
                n.fill()
                edge(m, -1, 1)
                m.fill()
    colour, hole = pixels(albedo), pixels(alpha)[:, :, 0]
    # Give the gaps the colour of the leaves beside them, so shrunk copies do not get dark edges.
    solid = (hole > 200).astype(np.float32)
    weight = cv2.GaussianBlur(solid, (0, 0), 9) + 1e-4
    spread = np.dstack([cv2.GaussianBlur(colour[:, :, c].astype(np.float32) * solid, (0, 0), 9) / weight for c in range(3)])
    keep = solid[:, :, None]
    colour = (colour * keep + spread * (1 - keep)).clip(0, 255).astype(np.uint8)
    cv2.imwrite(f"{OUT}/fringe_albedo.png", colour)
    cv2.imwrite(f"{OUT}/fringe_normal.png", cv2.GaussianBlur(pixels(normal), (0, 0), 0.8))
    cv2.imwrite(f"{OUT}/fringe_alpha.png", hole)


# --------------------------------- Pottery -----------------------------------
ROWS = 6
SLIP, RED, BLACK = (0.86, 0.78, 0.63), (0.56, 0.20, 0.11), (0.13, 0.09, 0.07)


def spiral(c, x, y, r, turns, hand, width):
    steps = 60
    for i in range(steps + 1):
        t = i / steps
        ang = hand * t * turns * 2 * math.pi
        rad = r * (1 - t * 0.92)
        (c.line_to if i else c.move_to)(x + math.cos(ang) * rad, y + math.sin(ang) * rad)
    c.set_line_width(width)
    c.stroke()


def line(c, y, w, width, colour):
    c.set_source_rgb(*colour)
    c.rectangle(0, y, w, width)
    c.fill()


def stepped_fret(c, x, y, s, flip):
    """A stair that climbs, with a hook at its top."""
    p = [(0, 6), (0, 4), (1.4, 4), (1.4, 2.6), (2.8, 2.6), (2.8, 1.2), (6.4, 1.2), (6.4, 4.4), (4.4, 4.4), (4.4, 3.2), (5.3, 3.2), (5.3, 2.3), (3.7, 2.3), (3.7, 5.2), (8, 5.2), (8, 6)]
    for i, (px, py) in enumerate(p):
        q = 6.6 - py if flip else py
        (c.line_to if i else c.move_to)(x + px * s, y + q * s)
    c.close_path()
    c.fill()


def pottery(w=1024, h=1024, seed=11):
    rng = random.Random(seed)
    image, c = surface(w, h, (0.60, 0.36, 0.22))
    row = h // ROWS

    def band(index, base):
        c.save()
        c.rectangle(0, index * row, w, row)
        c.clip()
        c.translate(0, index * row)
        c.set_source_rgb(*base)
        c.paint()

    # Row 0: cream slip, red spirals between black lines.
    band(0, SLIP)
    line(c, 6, w, 10, RED)
    line(c, 24, w, 3, BLACK)
    for i in range(8):
        x = (i + 0.5) * w / 8
        c.set_source_rgb(*RED)
        spiral(c, x - 26, 66, 27, 2.4, 1, 6)
        spiral(c, x + 26, 66, 27, 2.4, -1, 6)
        c.set_source_rgb(*BLACK)
        for k in range(3):
            c.arc(x - w / 16, 44 + k * 21, 4.5, 0, 7)
            c.fill()
    line(c, 104, w, 3, BLACK)
    line(c, 111, w, 9, RED)
    c.restore()
    # Row 1: red ground, cream stepped frets.
    band(1, RED)
    line(c, 8, w, 7, SLIP)
    c.set_source_rgb(*SLIP)
    for i in range(8):
        stepped_fret(c, i * w / 8 + 4, 24, 14.2, i % 2 == 1)
    line(c, 122, w, 5, SLIP)
    line(c, 131, w, 3, BLACK)
    c.restore()
    # Row 2: cream with black lattice and red diamonds.
    band(2, SLIP)
    line(c, 8, w, 12, BLACK)
    c.set_source_rgb(*BLACK)
    c.set_line_width(4)
    for i in range(-2, 34):
        x = i * w / 32
        for sign in (1, -1):
            c.move_to(x, 30 if sign > 0 else 94)
            c.line_to(x + w / 16, 94 if sign > 0 else 30)
        c.stroke()
    c.set_source_rgb(*RED)
    for i in range(33):
        x = i * w / 32
        c.move_to(x, 52)
        c.line_to(x + 9, 62)
        c.line_to(x, 72)
        c.line_to(x - 9, 62)
        c.close_path()
        c.fill()
    line(c, 100, w, 8, RED)
    line(c, 112, w, 3, BLACK)
    c.restore()
    # Row 3: plain fired clay with smoke clouds. Row 4: a cooking pot, black with soot below.
    for index, base in ((3, (0.62, 0.38, 0.24)), (4, (0.40, 0.26, 0.18))):
        band(index, base)
        for _ in range(26):
            x, y, r = rng.random() * w, rng.random() * row, rng.uniform(30, 90)
            dark = rng.random() < (0.45 if index == 3 else 0.7)
            for shift in (-w, 0, w):
                glow = cairo.RadialGradient(x + shift, y, 0, x + shift, y, r)
                tone = (0.12, 0.08, 0.06) if dark else (0.74, 0.48, 0.31)
                glow.add_color_stop_rgba(0, *tone, 0.34)
                glow.add_color_stop_rgba(1, *tone, 0)
                c.set_source(glow)
                c.paint()
        if index == 4:
            soot = cairo.LinearGradient(0, 0, 0, row)
            soot.add_color_stop_rgba(0.25, 0.05, 0.04, 0.035, 0)
            soot.add_color_stop_rgba(0.7, 0.05, 0.04, 0.035, 0.93)
            c.set_source(soot)
            c.paint()
        c.restore()
    # Row 5: a gourd, polished ochre with a scratched band.
    band(5, (0.66, 0.44, 0.17))
    for _ in range(40):
        x, y = rng.random() * w, rng.random() * row
        glow = cairo.RadialGradient(x, y, 0, x, y, rng.uniform(10, 46))
        glow.add_color_stop_rgba(0, 0.42, 0.22, 0.07, 0.4)
        glow.add_color_stop_rgba(1, 0.42, 0.22, 0.07, 0)
        c.set_source(glow)
        c.paint()
    c.set_source_rgb(0.20, 0.10, 0.05)
    c.set_line_width(3)
    for i in range(24):
        x = i * w / 24
        c.move_to(x, 92)
        c.line_to(x + w / 48, 70)
        c.line_to(x + w / 24, 92)
    c.stroke()
    line(c, 64, w, 2.5, (0.20, 0.10, 0.05))
    line(c, 97, w, 2.5, (0.20, 0.10, 0.05))
    c.restore()

    art = pixels(image).astype(np.float32)
    # Hand-made paint: uneven, rubbed thin in places, with a fine grain.
    grain = np.random.default_rng(seed)
    noise = np.pad(grain.normal(0, 1, (h, w)).astype(np.float32), 40, mode='wrap')
    wear = cv2.GaussianBlur(noise, (0, 0), 7)[40:-40, 40:-40]
    wear = wear / wear.std()
    fine = cv2.GaussianBlur(grain.normal(0, 1, (h, w)).astype(np.float32), (0, 0), 0.9)
    clay = np.array([0.24, 0.38, 0.62], np.float32) * 255
    thin = np.clip((wear - 1.1) * 0.55, 0, 0.75)[:, :, None]
    thin[4 * row:] = 0
    art = art * (1 - thin) + clay * thin
    art *= (1 + wear * 0.05 + fine * 0.06)[:, :, None]
    cv2.imwrite(f"{OUT}/pottery.png", art.clip(0, 255).astype(np.uint8))


fringe()
pottery()
print("drawn")
