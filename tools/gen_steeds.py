"""Sculpts and paints the two animals that are ridden on land and in the air: a lowland tapir, and a harpy eagle grown
to the size of a legend.

usage: python3 tools/gen_steeds.py OUTDIR [name,name...]
needs: the same as gen_animals.py

Writes steeds.glb, steeds_albedo.png and steeds_data.png, laid out as gen_animals.py lays out its own. The tapir stands
with its feet at y = 0. The eagle lies along the air with the middle of its body at y = 0. It has two sets of wings:
open ones, and folded ones along its sides. The game shrinks away the set that is not in use.
"""
import os
import pickle
import sys
import time

import cairocffi as cairo
import cv2
import numpy as np

from gen_animals import bleed, both, dist, eye, plates
from glb import Glb
from sculpt import Bake, Body, fbm, mix, noise, rgb, smooth, unit

OUT = sys.argv[1]
ONLY = [n for n in (sys.argv[2] if len(sys.argv) > 2 else '').split(',') if n]
SHEET = 2048
SIDES = ((1, '_l'), (-1, '_r'))
os.makedirs(OUT, exist_ok=True)


# =================================== Tapir ====================================
def tapir():
    b = Body('tapir')
    for name, at, parent in [
        ('hips', (0, .76, -.48), None), ('spine', (0, .80, -.14), 'hips'), ('chest', (0, .76, .22), 'spine'), ('neck', (0, .84, .50), 'chest'), ('head', (0, .95, .76), 'neck'),
        ('jaw', (0, .87, .84), 'head'), ('snout', (0, .885, 1.07), 'head'), ('tail', (0, .84, -.84), 'hips'),
    ]:
        b.bone(name, at, parent)
    for side, tag in SIDES:
        b.bone('ear' + tag, (.085 * side, 1.075, .735), 'head')
        b.bone('arm' + tag, (.165 * side, .66, .36), 'chest')
        b.bone('fore' + tag, (.180 * side, .43, .27), 'arm' + tag)
        b.bone('hand' + tag, (.165 * side, .155, .335), 'fore' + tag)
        b.bone('thigh' + tag, (.150 * side, .70, -.50), 'hips')
        b.bone('shin' + tag, (.185 * side, .46, -.37), 'thigh' + tag)
        b.bone('foot' + tag, (.170 * side, .27, -.60), 'shin' + tag)
        b.bone('toes' + tag, (.165 * side, .075, -.535), 'foot' + tag)
    # A barrel on short legs, highest over the rump.
    b.cone((0, .690, .28), (0, .690, -.10), .285, .315, 'chest', .02, (.86, 1, 1), to='spine')
    b.cone((0, .690, -.08), (0, .720, -.46), .315, .300, 'spine', .10, (.88, 1, 1), to='hips')
    b.cone((0, .730, -.44), (0, .740, -.66), .290, .215, 'hips', .08, (.94, 1, 1))
    b.cone((0, .88, .22), (0, .93, -.30), .10, .12, 'chest', .14, (.8, 1, 1), to='hips')
    b.pair((.11, .74, .30), (.165, .60, .34), .15, .13, 'arm', .07, (.8, 1, 1))
    # Neck: deep, with the stiff crest every lowland tapir has.
    b.cone((0, .770, .30), (0, .915, .70), .260, .178, 'chest', .10, (.80, 1.05, 1), to='neck')
    b.cone((0, .930, .10), (0, 1.090, .55), .070, .078, 'chest', .07, (.50, 1, 1), to='neck', part='crest')
    b.cone((0, 1.090, .55), (0, 1.075, .84), .078, .036, 'neck', .05, (.50, 1, 1), to='head', part='crest')
    # Head: long and wedge-shaped, ending in a short trunk.
    b.ball((0, .950, .770), .150, 'head', .06, (.88, .98, 1.05))
    b.cone((0, .935, .80), (0, .885, 1.05), .128, .078, 'head', .05, (.86, 1.05, 1))
    b.pair((.055, .885, .82), (.045, .865, .96), .078, .055, 'head', .04)
    b.cone((0, .850, .84), (0, .822, 1.045), .075, .040, 'jaw', .03, (.95, .8, 1))
    b.cone((0, .900, 1.00), (0, .862, 1.105), .076, .060, 'head', .03, (.88, 1, 1), to='snout')
    b.cone((0, .862, 1.100), (0, .800, 1.140), .060, .048, 'snout', .02, (1.02, 1, .92), part='trunk')
    b.pair((.022, .776, 1.166), (.023, .772, 1.175), .0105, .0105, 'snout', .008, cut=True)
    b.pair((.000, .812, 1.085), (.056, .838, .93), .0050, .0040, 'jaw', .010, cut=True)
    b.pair((.098, .985, .855), (.092, .975, .84), .034, .036, 'head', .025)
    b.pair((.1165, .972, .872), (.1165, .972, .872), .0200, .0200, 'head', .010, cut=True)
    b.pair((.1090, .971, .868), (.1090, .971, .868), .0190, .0190, 'head', .002, part='eye')
    b.pair((.092, 1.045, .725), (.126, 1.105, .715), .044, .050, 'ear', .02, (1, 1, .48), part='ear')
    b.pair((.102, 1.065, .752), (.130, 1.112, .744), .026, .034, 'ear', .010, (1, 1, .55), cut=True)
    # Legs, with three toes behind and four in front, each in its own small hoof.
    b.pair((.165, .64, .35), (.182, .43, .275), .125, .086, 'arm', .06, (.85, 1, 1))
    b.pair((.182, .43, .275), (.168, .17, .335), .088, .060, 'fore', .03)
    b.pair((.168, .170, .335), (.166, .075, .350), .054, .060, 'fore', .02, to='hand')
    b.pair((.150, .68, -.50), (.185, .47, -.395), .205, .135, 'thigh', .08, (.78, 1, 1))
    b.pair((.185, .46, -.385), (.172, .285, -.580), .112, .064, 'shin', .04, (.85, 1, 1))
    b.pair((.172, .280, -.590), (.167, .095, -.540), .054, .052, 'foot', .02)
    b.pair((.167, .090, -.540), (.166, .070, -.520), .058, .060, 'toes', .02)
    for x, z in ((-.042, .375), (-.012, .398), (.022, .392), (.048, .360)):
        b.pair((.166 + x * .7, .070, z - .030), (.166 + x, .024, z), .030, .026, 'hand', .012, part='hoof')
    for x, z in ((-.036, -.478), (.0, -.455), (.036, -.478)):
        b.pair((.166 + x * .7, .070, z - .030), (.166 + x, .024, z), .032, .028, 'toes', .012, part='hoof')
    b.cone((0, .850, -.84), (0, .770, -.915), .040, .020, 'tail', .03)
    b.mesh(.0095, 6000, .03)

    def paint(k):
        p, n = k.p, k.n
        q = both(p)
        head = smooth(.56, .70, p[:, 2])
        leg = smooth(.52, .34, p[:, 1])
        flow = np.zeros_like(p)
        flow[:, 2], flow[:, 1] = -1, -.45 - 1.8 * leg
        flow = np.where(head[:, None] > .5, unit(p - np.array([0, .84, 1.24], np.float32)), flow)
        hair = k.strokes(flow, .0046, 9, 7)
        coarse = k.strokes(flow, .016, 7, 4)
        # Dark umber, warmer low on the flanks, greyer on the cheeks and throat.
        c = mix(rgb('#644a38')[None], rgb('#45322a')[None], smooth(.55, .98, p[:, 1] + .14 * (fbm(p * 7) - .5)))
        c = mix(c, rgb('#7d6350')[None], smooth(.1, -.8, n[:, 1]) * .55)
        cheek = head * smooth(.93, .86, p[:, 1]) * smooth(1.12, 1.00, p[:, 2])
        c = mix(c, rgb('#a8937c')[None], np.clip(cheek + .8 * smooth(.44, .60, p[:, 2]) * smooth(.80, .68, p[:, 1]) * smooth(.2, -.5, n[:, 1]), 0, 1) * .75)
        c = mix(c, rgb('#2a1f19')[None], leg * .6)
        mane = smooth(.050, .026, np.abs(p[:, 0]) + .02 * (hair - .5)) * smooth(.3, .6, n[:, 1] + 6 * smooth(.02, .05, np.abs(n[:, 0])) * .1) * smooth(.16, .26, p[:, 2]) * smooth(.86, .78, p[:, 2])
        c = mix(c, rgb('#14100d')[None], mane * .9)
        c *= (.50 + .85 * hair)[:, None] * (.78 + .42 * coarse)[:, None]
        # Mud dries on them to the knee.
        mud = smooth(.34, .10, p[:, 1] + .22 * (fbm(p * 9 + 4) - .5)) * smooth(.35, .62, fbm(p * 21))
        c = mix(c, rgb('#8a6a4c')[None], mud * .35)
        ear = smooth(1.045, 1.06, p[:, 1]) * smooth(.062, .080, q[:, 0]) * smooth(.80, .77, p[:, 2]) * smooth(.66, .68, p[:, 2])
        c = mix(c, rgb('#e8dfd0')[None], ear * smooth(.038, .046, dist(q * [1, 1, .2], (.126, 1.100, .143))))
        c = mix(c, rgb('#5d4438')[None], ear * smooth(.2, .7, n[:, 2]) * smooth(.046, .036, dist(q * [1, 1, .2], (.126, 1.100, .143))) * .7)
        hoof = np.clip(smooth(.060, .040, p[:, 1]) * smooth(.0, .5, n[:, 2] + .35), 0, 1)
        c = mix(c, rgb('#1b1613')[None] * (.8 + .5 * noise(p * 90))[:, None], hoof)
        pad = smooth(.036, .020, dist(p * [.8, 1, 1], (0, .772, 1.172)))
        c = mix(c, rgb('#5b4740')[None], pad)
        lids = smooth(.0275, .0225, dist(q, (.1090, .971, .868)))
        lips = smooth(.007, .003, np.abs(p[:, 1] - .812 - (1.085 - p[:, 2]) * .137)) * smooth(.92, .95, p[:, 2]) * smooth(1.14, 1.12, p[:, 2])
        c = mix(c, rgb('#120d0a')[None], np.clip(lids + lips * .7, 0, 1))
        c *= k.shade(.07)[:, None]
        rough = .70 + .20 * hair - .28 * hoof - .25 * pad
        ball, hit = eye(p, n, (.1090, .971, .868), .0190, (.90, .06, .42), rgb('#3a2417'), .55)
        c[hit], rough[hit] = ball[hit], .08
        wrinkle = smooth(.45, .62, np.sin(p[:, 2] * 260 - p[:, 1] * 160) * .5 + .5) * smooth(1.05, 1.12, p[:, 2])
        height = (hair * .0016 + coarse * .0024) * (1 - hoof) * (1 - pad) - wrinkle * .0014
        return c, np.where(hit, 0, height), rough

    return [(b, paint, (0, 0, 1024, 1024))]


# ================================ Giant harpy =================================
SLATE, WHITE, HOOD, YOLK = '#26282c', '#e9e6dd', '#a9a9a8', '#d9a92c'


def eagle_bones(b):
    for name, at, parent in [('body', (0, 0, 0), None), ('neck', (0, .10, .68), 'body'), ('head', (0, .25, 1.02), 'neck'), ('jaw', (0, .245, 1.24), 'head'), ('crest', (0, .42, 1.02), 'head'), ('tail', (0, .0, -.85), 'body')]:
        b.bone(name, at, parent)
    for side, tag in SIDES:
        b.bone('wing' + tag, (.30 * side, .15, .34), 'body')
        b.bone('elbow' + tag, (1.70 * side, .19, .46), 'wing' + tag)
        b.bone('tip' + tag, (3.00 * side, .17, .32), 'elbow' + tag)
        b.bone('fold' + tag, (.30 * side, .12, .42), 'body')
        b.bone('thigh' + tag, (.22 * side, -.22, -.18), 'body')
        b.bone('shin' + tag, (.25 * side, -.62, .02), 'thigh' + tag)
        b.bone('foot' + tag, (.25 * side, -1.00, -.13), 'shin' + tag)


def feathers(k, flow, wide, long):
    """Overlapping feathers over a body, with fine barbs. Returns height, edges and barbs."""
    round_ = np.arctan2(k.p[:, 0], k.p[:, 1] + .02) * .42
    h, e = plates(round_ + .02 * noise(k.p * 5), -k.p[:, 2] + .03 * noise(k.p * 4 + 9), wide, long)
    return h, e, k.strokes(flow, .0045, 9, 8)


def eagle():
    b = Body('eagle')
    eagle_bones(b)
    b.cone((0, .00, .52), (0, -.03, -.22), .400, .430, 'body', .02, (.95, 1, 1))
    b.cone((0, -.03, -.20), (0, .00, -.98), .425, .170, 'body', .12, (.92, .88, 1), to='tail')
    b.cone((0, .03, .58), (0, .20, .98), .370, .235, 'body', .14, (.95, 1, 1), to='neck')
    b.ball((0, .285, 1.120), .218, 'head', .10, (.94, .94, 1.08))
    # The heavy brow that gives it its scowl, and the disc of the face.
    b.pair((.108, .362, 1.268), (.158, .372, 1.130), .046, .062, 'head', .022, (1.1, .62, 1), part='brow')
    b.pair((.105, .235, 1.190), (.110, .225, 1.140), .115, .120, 'head', .06)
    beak = [(0, .290, 1.285), (0, .285, 1.375), (0, .245, 1.448), (0, .175, 1.478), (0, .105, 1.455)]
    for i, (p, q) in enumerate(zip(beak, beak[1:])):
        b.cone(p, q, [.092, .082, .062, .036][i], [.082, .062, .036, .008][i], 'head', .02 if i == 0 else .025, (.66, 1, 1), part='beak')
    b.cone((0, .195, 1.26), (0, .175, 1.385), .062, .030, 'jaw', .010, (.80, .7, 1), part='beak')
    b.pair((.170, .312, 1.232), (.170, .312, 1.232), .040, .040, 'head', .014, cut=True)
    b.pair((.1490, .3110, 1.222), (.1490, .3110, 1.222), .0385, .0385, 'head', .002, part='eye')
    # Two horns of feathers, which it raises when it is roused.
    for x, y, z in ((.0, .60, .76), (.075, .66, .78), (.150, .63, .80), (.215, .54, .84)):
        for side in (1, -1) if x else (1,):
            b.cone((x * side * .6, .42, 1.06 - x * .2), (x * side * 1.1, (.42 + y) / 2 + .04, (1.04 + z) / 2), .052, .046, 'head', .025, (1, 1, .5), to='crest', part='crest')
            b.cone((x * side * 1.1, (.42 + y) / 2 + .04, (1.04 + z) / 2), (x * side * 1.35, y, z), .046, .014, 'crest', .012, (1, 1, .45), part='crest')
    # Feathered trousers, bare yellow shanks as thick as a wrist, and claws like a bear's.
    b.pair((.20, -.18, -.16), (.25, -.60, -.01), .230, .118, 'thigh', .09, (.88, 1, 1.08))
    b.pair((.25, -.58, .01), (.25, -.98, -.125), .078, .062, 'shin', .03)
    b.pair((.25, -.98, -.125), (.25, -1.035, -.10), .066, .062, 'foot', .02, part='foot')
    for x, z, length in ((-.095, .22, 1), (.0, .27, 1), (.095, .22, 1), (.0, -.20, .85)):
        way = 1 if z > 0 else -1
        b.pair((.25 + x * .25, -1.045, -.11 + z * .15), (.25 + x, -1.055, -.11 + z), .046, .036, 'foot', .02, part='foot')
        tip = (.25 + x * 1.12, -1.030, -.11 + z + .055 * way)
        b.pair((.25 + x, -1.045, -.11 + z), tip, .032, .024, 'foot', .006, part='claw')
        b.pair(tip, (.25 + x * 1.20, -1.095, -.11 + z + .095 * way * length), .024, .004, 'foot', .010, part='claw')
    b.mesh(.0125, 6400, .05)

    def paint(k):
        p, n = k.p, k.n
        q = both(p)
        head = smooth(.80, .98, p[:, 2] + .5 * (p[:, 1] - .1))
        flow = np.zeros_like(p)
        flow[:, 2], flow[:, 1] = -1, -.15
        flow = np.where(head[:, None] > .5, unit(p - np.array([0, .22, 1.52], np.float32)), flow)
        h, e, hair = feathers(k, flow, .085, .110)
        hs, es, _ = feathers(k, flow, .040, .050)
        h, e = mix(h, hs * .5, head), mix(e, es * .7, head)
        ragged = .10 * (fbm(p * 9) - .5) + .05 * (h - .5)
        # Black over the back and across the chest, white below, a grey hood.
        above = smooth(-.10, .12, p[:, 1] + ragged - .10 * smooth(-.3, -.9, p[:, 2]))
        c = mix(rgb(WHITE)[None], rgb(SLATE)[None], above)
        band = smooth(.42, .50, p[:, 2] + ragged) * smooth(.86, .76, p[:, 2] + .35 * p[:, 1] + ragged)
        c = mix(c, rgb('#1d1e21')[None], band)
        c = mix(c, rgb(HOOD)[None], head * (1 - .0 * band))
        c = mix(c, rgb('#d5d3cd')[None], head * smooth(.26, .16, p[:, 1]) * .8)
        leg = smooth(-.24, -.34, p[:, 1]) * smooth(.45, .30, p[:, 2])
        bars = smooth(.60, .74, np.sin(p[:, 1] * 120 + 2.2 * fbm(p * 10)) * .5 + .5)
        c = mix(c, mix(rgb(WHITE)[None], rgb('#2c2d30')[None], bars * .8), leg)
        crest = smooth(.45, .52, p[:, 1] + .3 * (1.0 - p[:, 2])) * smooth(1.12, 1.04, p[:, 2]) * smooth(.40, .46, p[:, 1])
        c = mix(c, rgb('#2e3034')[None], crest)
        c *= (1 - .42 * e)[:, None] * (.66 + .62 * hair)[:, None]
        c *= (.86 + .3 * fbm(p * 5))[:, None]
        shank = smooth(-.60, -.68, p[:, 1])
        h2, e2 = plates(q[:, 0] * 1.3, p[:, 1] - .6 * p[:, 2] * smooth(-.98, -1.03, p[:, 1]), .060, .030)
        c = mix(c, rgb(YOLK)[None] * (1 - .55 * e2)[:, None] * (.8 + .35 * noise(p * 30))[:, None], shank)
        claw = np.zeros(len(p), np.float32)
        for prim in k.body.prims:
            if prim.part == 'claw':
                claw = np.maximum(claw, smooth(.010, .003, prim.dist(p)))
        claw *= smooth(.155, .175, np.abs(p[:, 2] + .11))
        c = mix(c, rgb('#15130f')[None], claw)
        beak = smooth(.012, .004, np.min([prim.dist(p) for prim in k.body.prims if prim.part == 'beak'], axis=0)) * smooth(1.27, 1.30, p[:, 2])
        horn = mix(rgb('#4d4f52')[None], rgb('#191a1c')[None], smooth(1.33, 1.40, p[:, 2]))
        c = mix(c, horn, beak)
        nostril = smooth(.020, .010, dist(q * [1, 1, .6], (.052, .305, 1.345 * .6)))
        c = mix(c, rgb('#070707')[None], np.clip(nostril + beak * smooth(.010, .004, np.abs(p[:, 1] - .205)) * .7, 0, 1))
        lore = smooth(.075, .045, dist(q, (.12, .29, 1.27))) * (1 - beak)
        c = mix(c, rgb('#3c3d40')[None], np.maximum(lore * .7, smooth(.056, .045, dist(q, (.149, .311, 1.222)))))
        c *= k.shade(.09)[:, None]
        rough = .66 + .18 * hair - .28 * shank - .36 * beak - .3 * claw
        ball, hit = eye(p, n, (.1490, .3110, 1.222), .0385, (.80, .02, .60), rgb('#c98a1e'), .36)
        c[hit], rough[hit] = ball[hit], .06
        flat = np.clip(beak + claw, 0, 1)
        height = (h * .0060 + hair * .0016) * (1 - shank) * (1 - flat) + h2 * .0030 * shank * (1 - flat)
        return c, np.where(hit, 0, height), rough

    folded = Body('folded')
    eagle_bones(folded)
    folded.pair((.33, .13, .46), (.425, .02, -.15), .165, .245, 'fold', .02, (.62, 1, 1))
    folded.pair((.425, .02, -.12), (.300, .00, -.95), .240, .130, 'fold', .10, (.48, .95, 1))
    folded.pair((.300, .00, -.90), (.170, .02, -1.55), .130, .035, 'fold', .08, (.40, .80, 1))
    folded.mesh(.0125, 1500, .05)

    def paint_folded(k):
        p = k.p
        flow = np.tile(np.array([[0, -.12, -1]], np.float32), (len(p), 1))
        hair = k.strokes(flow, .0045, 9, 8)
        back = -p[:, 2] + .55 * (.12 - p[:, 1])
        h1, e1 = plates(p[:, 1] * 1.0, back, .075, .095)
        h2, e2 = plates(p[:, 1] * 1.0, back, .050, .62)
        flight = smooth(.22, .30, back)
        c = mix(rgb('#33363b')[None], rgb('#1d1f22')[None], np.clip(.5 * h1 + flight * .5, 0, 1))
        bars = smooth(.66, .80, np.sin(back * 34) * .5 + .5) * flight
        c = mix(c, rgb('#5a5d61')[None], bars * .45)
        e = mix(e1, e2, flight)
        c *= (1 - .45 * e)[:, None] * (.66 + .62 * hair)[:, None] * k.shade(.05)[:, None]
        c = mix(c, c * 1.8, smooth(.35, .10, e1) * smooth(.40, .48, h1) * (1 - flight) * .25)
        return c, h1 * .0065 * (1 - flight) + h2 * .0050 * flight + hair * .0014, .64 + .16 * hair

    arms = Body('arms')
    eagle_bones(arms)
    arms.pair((.12, .10, .30), (1.70, .185, .455), .150, .078, 'wing', .02, (1, .72, 1.1), to='elbow')
    arms.pair((1.70, .185, .455), (3.02, .168, .32), .078, .040, 'elbow', .03, (1, .72, 1.1), to='tip')
    arms.mesh(.0125, 700, .05)

    def paint_arms(k):
        p, n = k.p, k.n
        flow = np.zeros_like(p)
        flow[:, 0], flow[:, 2] = np.sign(p[:, 0]) * .55, -1
        hair = k.strokes(flow, .0045, 9, 7)
        h, e = plates(p[:, 0], -p[:, 2], .070, .060)
        c = mix(rgb(WHITE)[None], rgb('#303338')[None], smooth(-.35, .0, n[:, 1] + .5 * (fbm(p * 12) - .5)))
        c *= (1 - .42 * e)[:, None] * (.66 + .62 * hair)[:, None]
        return c, h * .0050 + hair * .0014, .66 + .16 * hair

    return [(b, paint, (1024, 0, 1024, 1024)), (folded, paint_folded, (0, 1024, 512, 512)), (arms, paint_arms, (512, 1024, 512, 512))]


# ============================= Drawn wings and tail ============================
# Metres on the bird: where the sheet begins, how far it reaches out, and how deep it is.
WING = {'x': .22, 'span': 4.35, 'front': .56, 'deep': 1.77}
TAIL = {'wide': 1.70, 'front': -.72, 'deep': 1.75}
WING_AT = [(1024, 1024, 1024, 416), (1024, 1440, 1024, 416)]
TAIL_AT = [(0, 1536, 512, 512), (512, 1536, 512, 512)]


def canvas(w, h, wide, deep, draw):
    """Draws in metres, right and back from the front corner. Straight-alpha RGBA, 0 to 1."""
    scale = 2
    surface = cairo.ImageSurface(cairo.FORMAT_ARGB32, w * scale, h * scale)
    g = cairo.Context(surface)
    g.scale(w * scale / wide, h * scale / deep)
    draw(g)
    image = np.frombuffer(surface.get_data(), np.uint8).reshape(h * scale, -1, 4)[:, :w * scale].astype(np.float32) / 255
    image = cv2.resize(image, (w, h), interpolation=cv2.INTER_AREA)
    alpha = image[:, :, 3:]
    return np.concatenate([image[:, :, 2::-1] / np.maximum(alpha, 1e-3), alpha], 2)


HEX = lambda t: [int(t[i:i + 2], 16) / 255 for i in (1, 3, 5)]


def feather(g, r, x, y, angle, length, wide, base, bar=None, bars=0, slot=0.0, white_tip=False):
    """One vane: a quill, crossbars, barbs and a few splits. `slot` narrows the outer half, as on a finger of the wing."""
    g.save()
    g.translate(x, y)
    g.rotate(angle)
    shade = r.uniform(.86, 1.1)

    def outline():
        narrow = 1 - slot
        g.move_to(-wide * .15, 0)
        g.curve_to(-wide * .60, length * .15, -wide * .58, length * .42, -wide * .52 * narrow, length * .62)
        g.curve_to(-wide * .50 * narrow, length * .90, -wide * .26 * narrow, length * .99, 0, length)
        g.curve_to(wide * .30 * narrow, length * .98, wide * .50 * narrow, length * .88, wide * .52 * narrow, length * .62)
        g.curve_to(wide * .56, length * .42, wide * .52, length * .15, wide * .15, 0)
        g.close_path()

    outline()
    g.save()
    g.clip()
    g.set_source_rgb(*[min(1, c * shade) for c in HEX(base)])
    g.paint()
    for i in range(bars):
        at = length * (.20 + .78 * (i + .35) / bars) + r.uniform(-.01, .01)
        deep = length * .33 / bars
        g.move_to(-wide, at)
        g.curve_to(-wide * .3, at + deep * .5, wide * .3, at - deep * .3, wide, at + deep * .2)
        g.line_to(wide, at + deep * 1.15)
        g.curve_to(wide * .3, at + deep * .8, -wide * .3, at + deep * 1.6, -wide, at + deep)
        g.close_path()
        g.set_source_rgb(*[min(1, c * shade) for c in HEX(bar)])
        g.fill()
    if white_tip:
        g.rectangle(-wide, length * .965, wide * 2, length)
        g.set_source_rgba(.85, .84, .80, .9)
        g.fill()
    g.set_line_width(.0032)
    for t in np.linspace(.03, .97, int(length * 46)):
        for side in (-1, 1):
            g.set_source_rgba(*((0, 0, 0) if r.random() < .6 else (1, 1, 1)), r.uniform(.03, .13))
            g.move_to(0, length * t)
            g.line_to(side * wide * .6, length * t + wide * .55)
            g.stroke()
    # One side lies under its neighbour.
    lie = cairo.LinearGradient(-wide * .55, 0, wide * .2, 0)
    lie.add_color_stop_rgba(0, 0, 0, 0, .50)
    lie.add_color_stop_rgba(.55, 0, 0, 0, 0)
    g.set_source(lie)
    g.paint()
    g.restore()
    outline()
    g.set_source_rgba(.02, .02, .03, .45)
    g.set_line_width(.005)
    g.stroke()
    g.set_source_rgba(.62, .60, .56, .32)
    g.set_line_width(.008)
    g.move_to(0, 0)
    g.line_to(0, length * .95)
    g.stroke()
    g.restore()


def draw_wing(upper):
    def draw(g):
        r = np.random.default_rng(11)
        base, bar = ('#2b2d31', '#41444a') if upper else ('#d6d2c6', '#2a2a2c')
        # Fingers from the tip inward, then the flight feathers of the forearm. Each lies over the one outside it.
        for i in range(9):
            t = i / 8
            length = 1.52 - .30 * abs(t - .35) - .12 * t
            feather(g, r, 2.86 - t * .16, .27 + t * .10, -1.38 + t * 1.16, length, .215, base, bar, 7, .30 * (1 - t))
        for i in range(17):
            t = i / 16
            feather(g, r, 2.66 - t * 2.52, .42 + .02 * np.sin(t * 3), -.20 + t * .22, 1.20 - .10 * t, .215, base, bar, 6)
        rows = ((.62, .40, .150), (.50, .32, .135), (.38, .27, .115), (.27, .23, .100), (.17, .20, .090), (.08, .17, .080))
        for y, length, wide in rows:
            many = int(2.9 / (wide * .72))
            for i in range(many):
                t = i / (many - 1)
                tone = ('#34373c' if r.random() < .7 else '#3e4146') if upper else ('#efece4' if r.random() < .72 or y > .55 else '#3a3a3c')
                feather(g, r, 2.94 - t * 2.86, .06 + y * (.42 + .58 * min(1, t * 2.4)), -.42 * (1 - t) - .05 + t * .06, length, wide, tone, '#3f434a' if upper else '#b9b5aa', 1 if y > .3 else 0)
    return canvas(*WING_AT[0][2:], WING['span'], WING['deep'], draw)


def draw_tail(upper):
    def draw(g):
        r = np.random.default_rng(5)
        mid = TAIL['wide'] / 2
        base, bar = ('#232529', '#5c5e60') if upper else ('#34353a', '#a8a59c')
        for i in (0, 11, 1, 10, 2, 9, 3, 8, 4, 7, 5, 6) if upper else (5, 6, 4, 7, 3, 8, 2, 9, 1, 10, 0, 11):
            a = (i - 5.5) / 5.5
            feather(g, r, mid + a * .12, .03, -a * .40, 1.68 - .16 * a * a, .235, base, bar, 4, white_tip=True)
        for y, length in ((.02, .50), (.0, .34)):
            for i in range(9):
                a = (i - 4) / 4
                feather(g, r, mid + a * .18, y, -a * .34, length, .13, '#3a3d42' if upper else '#e6e3da')
    return canvas(*TAIL_AT[0][2:], TAIL['wide'], TAIL['deep'], draw)


def grid(pos_at, bone_at, across, deep, rects, turned):
    """A flat sheet with an upper and a lower face. `pos_at(u, v)` places it, `bone_at(u)` gives bones and shares."""
    pos, nor, uv, index, joints, share = [], [], [], [], [], []
    for face, (x, y, w, h) in zip((1, -1), rects):
        base = len(pos)
        for i in range(across + 1):
            for j in range(deep + 1):
                u, v = i / across, j / deep
                at = np.array(pos_at(u, v))
                e = .02
                du = np.array(pos_at(min(1, u + e), v)) - np.array(pos_at(max(0, u - e), v))
                dv = np.array(pos_at(u, min(1, v + e))) - np.array(pos_at(u, max(0, v - e)))
                normal = np.cross(dv, du)
                normal *= np.sign(normal[1]) or 1
                pos.append(at + [0, face * .003, 0])
                nor.append(normal * face)
                uv.append(((x + 1 + u * (w - 2)) / SHEET, (y + 1 + v * (h - 2)) / SHEET))
                ids, weights = bone_at(u)
                joints.append(ids)
                share.append(weights)
        for i in range(across):
            for j in range(deep):
                k = base + i * (deep + 1) + j
                quad = [k, k + deep + 1, k + deep + 2, k, k + deep + 2, k + 1]
                index += quad if (face > 0) != turned else quad[::-1]
    return [np.array(v, t) for v, t in ((pos, np.float32), (unit(np.array(nor, np.float32)), np.float32), (uv, np.float32), (np.array(index).reshape(-1, 3), np.uint32), (joints, np.uint16), (share, np.float32))]


def eagle_sheets(names):
    parts = []
    for side, tag in SIDES:
        wing, elbow, tip = (names.index(n + tag) for n in ('wing', 'elbow', 'tip'))

        def place(u, v):
            x = WING['x'] + u * WING['span']
            z = WING['front'] - v * WING['deep']
            # Arched from front to back, and level with the bones along the front.
            bone = np.interp(x, [.3, 1.7, 3.0, 4.6], [.15, .19, .17, .15])
            return (x * side, bone + .055 * np.sin(min(1, v * 1.6) * np.pi * .75) * (1 - .5 * u) - .10 * v * v, z)

        def bones(u):
            x = WING['x'] + u * WING['span']
            a, c = smooth(1.35, 2.05, x), smooth(2.65, 3.30, x)
            return (wing, elbow, tip, 0), (1 - a, a * (1 - c), a * c, 0)

        parts.append(grid(place, bones, 14, 5, WING_AT, side < 0))
    tail = names.index('tail')
    parts.append(grid(lambda u, v: ((u - .5) * TAIL['wide'], .045 - .10 * abs(u - .5) - .05 * v, TAIL['front'] - v * TAIL['deep']), lambda u: ((tail, 0, 0, 0), (1, 0, 0, 0)), 6, 4, TAIL_AT, False))
    return parts


def main():
    colour, data = np.zeros((SHEET, SHEET, 4), np.uint8), np.full((SHEET, SHEET, 3), 128, np.uint8)
    glb = Glb()
    for name, make in {'tapir': tapir, 'eagle': eagle}.items():
        keep = f'{OUT}/{name}.pkl'
        if ONLY and name not in ONLY:
            if not os.path.exists(keep):
                continue
            made = pickle.load(open(keep, 'rb'))
        else:
            start = time.time()
            made = []
            for body, paint, (x, y, w, h) in make():
                bake = Bake(body, w, h)
                tiles = bake.finish(*paint(bake))
                uv = (bake.uv * [w, h] + [x, y]) / SHEET
                made.append(((body.pos, body.normal, uv, body.index, body.joints, body.share), tiles, (x, y, w, h), body.bones, body.parents))
                print(f'{name}/{body.name}: {len(body.index)} triangles, {bake.dot * 1000:.1f} mm a dot, {time.time() - start:.0f} s')
            pickle.dump(made, open(keep, 'wb'))
        bones, parents = made[0][3], made[0][4]
        for _, tiles, (x, y, w, h), *_ in made:
            colour[y:y + h, x:x + w, :3], data[y:y + h, x:x + w] = tiles
            colour[y:y + h, x:x + w, 3] = 255
        parts = [m[0] for m in made] + (eagle_sheets(list(bones)) if name == 'eagle' else [])
        first, joined = 0, []
        for pos, normal, uv, index, joints, share in parts:
            joined.append((pos, normal, uv, index + first, joints, share))
            first += len(pos)
        glb.add(name, bones, parents, *(np.concatenate(v) for v in zip(*joined)))
    for face in (0, 1):
        for (x, y, w, h), tile in ((WING_AT[face], draw_wing(face == 0)), (TAIL_AT[face], draw_tail(face == 0))):
            colour[y:y + h, x:x + w] = np.clip(bleed(tile) * 255, 0, 255)
            # Vanes shine a little along the quill.
            data[y:y + h, x:x + w] = (128, 128, 158)
    glb.save(f'{OUT}/steeds.glb')
    cv2.imwrite(f'{OUT}/steeds_albedo.png', colour[:, :, [2, 1, 0, 3]])
    cv2.imwrite(f'{OUT}/steeds_data.png', data[:, :, ::-1])


if __name__ == '__main__':
    main()
