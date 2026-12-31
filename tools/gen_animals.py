"""Sculpts and paints the animals.

usage: python3 tools/gen_animals.py OUTDIR [name,name...]
needs: pip install numpy scipy scikit-image xatlas fast-simplification opencv-python-headless cairocffi

Writes animals.glb (one skinned mesh for each kind) and two pictures all kinds share: animals_albedo.png, and
animals_data.png (R, G = which way the skin tilts, B = roughness). +z is forward, +y is up, 1 unit is 1 metre.
Sizes and markings follow the living species.
"""
import os
import pickle
import sys
import time

import cv2
import numpy as np

from glb import Glb
from sculpt import Bake, Body, fbm, mix, nearest, noise, rgb, scatter, smooth, unit

OUT = sys.argv[1]
ONLY = [n for n in (sys.argv[2] if len(sys.argv) > 2 else '').split(',') if n]
SHEET = 2048
os.makedirs(OUT, exist_ok=True)


def dist(p, at):
    return np.linalg.norm(p - np.asarray(at, np.float32), axis=1)


def both(p):
    """Folds the left side onto the right, for markings that come in pairs."""
    return p * np.array([1, 1, 1], np.float32) * np.where(np.arange(3) == 0, np.sign(p[:, :1]) + (p[:, :1] == 0), 1)


def eye(p, n, at, r, gaze, iris, pupil=0.42, slit=1.0, white=None):
    """Colour of an eyeball centred at `at` (right side given; both are painted). Returns colour and where it applies."""
    q = both(p)
    d = q - np.asarray(at, np.float32)
    hit = np.linalg.norm(d, axis=1) < r * 1.12
    look = unit(d)
    g = unit(np.asarray(gaze, np.float32))
    side = unit(np.cross([0, 1, 0], g))
    up = np.cross(g, side)
    away = np.sqrt((look @ side / slit) ** 2 + (look @ up) ** 2)
    away = np.where(look @ g < 0, 2, away)
    c = mix(iris * 1.25, iris * 0.55, smooth(0.35, 0.8, away))
    c = mix(rgb('#050403')[None], c, smooth(pupil * 0.85, pupil, away))
    c = mix(c, (rgb('#120c08') if white is None else white)[None], smooth(0.74, 0.82, away))
    return c, hit


# =================================== Jaguar ===================================
def jaguar():
    b = Body('jaguar')
    for name, at, parent in [
        ('hips', (0, .60, -.42), None), ('spine', (0, .61, -.16), 'hips'), ('chest', (0, .60, .14), 'spine'), ('neck', (0, .66, .38), 'chest'), ('head', (0, .755, .58), 'neck'), ('jaw', (0, .735, .665), 'head'),
        ('tail1', (0, .60, -.58), 'hips'), ('tail2', (0, .47, -.72), 'tail1'), ('tail3', (0, .33, -.82), 'tail2'), ('tail4', (0, .22, -.95), 'tail3'),
    ]:
        b.bone(name, at, parent)
    for tag, x in (('_l', 1), ('_r', -1)):
        b.bone('arm' + tag, (.105 * x, .55, .27), 'chest')
        b.bone('fore' + tag, (.125 * x, .36, .175), 'arm' + tag)
        b.bone('hand' + tag, (.118 * x, .105, .245), 'fore' + tag)
        b.bone('thigh' + tag, (.095 * x, .53, -.42), 'hips')
        b.bone('shin' + tag, (.125 * x, .345, -.30), 'thigh' + tag)
        b.bone('foot' + tag, (.118 * x, .165, -.515), 'shin' + tag)
        b.bone('toes' + tag, (.118 * x, .05, -.455), 'foot' + tag)
    # Trunk: deep chest, slung belly, strong hips.
    b.cone((0, .530, .23), (0, .535, -.02), .205, .208, 'chest', .02, (.86, 1, 1), to='spine')
    b.cone((0, .510, .0), (0, .545, -.30), .195, .175, 'spine', .08, (.92, 1, 1), to='hips')
    b.cone((0, .575, -.34), (0, .575, -.49), .172, .142, 'hips', .07, (.98, 1, 1))
    b.cone((0, .69, .20), (0, .69, -.30), .05, .06, 'chest', .10, to='hips')
    b.pair((.065, .665, .23), (.120, .53, .29), .080, .098, 'arm', .05, (.8, 1, 1), part='shoulder')
    # Neck and head: a jaguar's is broad and heavy.
    b.cone((0, .610, .30), (0, .730, .53), .172, .134, 'chest', .08, (.94, 1, 1), to='neck')
    b.ball((0, .775, .600), .108, 'head', .05, (1, .92, 1.05))
    b.pair((.052, .742, .640), (.050, .735, .660), .064, .058, 'head', .03)
    b.cone((0, .798, .640), (0, .772, .745), .055, .038, 'head', .035, (1.05, .85, 1))
    b.pair((.025, .740, .738), (.022, .737, .762), .040, .036, 'head', .022, part='muzzle')
    b.cone((0, .704, .64), (0, .696, .748), .056, .034, 'jaw', .022, (1.08, .85, 1), part='chin')
    b.pair((.045, .815, .648), (.050, .800, .640), .026, .028, 'head', .02)
    b.ball((0, .764, .784), .017, 'head', .010, (1.25, .8, .8), part='nose')
    b.pair((.020, .7165, .800), (.056, .7065, .712), .0030, .0024, 'jaw', .005, cut=True)
    b.pair((.0075, .7605, .802), (.010, .7625, .794), .0032, .0032, 'head', .004, cut=True)
    b.pair((.0465, .7875, .700), (.0465, .7875, .700), .0175, .0175, 'head', .010, cut=True)
    b.pair((.0440, .7870, .692), (.0440, .7870, .692), .0165, .0165, 'head', .002, part='eye')
    b.pair((.072, .845, .575), (.083, .876, .568), .034, .022, 'head', .014, (1, 1, .55), part='ear')
    b.pair((.078, .858, .598), (.084, .874, .590), .021, .013, 'head', .008, (1, 1, .6), cut=True)
    # Legs: thick, with big round paws.
    b.pair((.112, .54, .28), (.128, .37, .185), .098, .070, 'arm', .05, (.85, 1, 1))
    b.pair((.128, .37, .185), (.121, .125, .240), .066, .046, 'fore', .025)
    b.pair((.120, .120, .242), (.118, .050, .270), .046, .048, 'fore', .02, to='hand')
    b.pair((.118, .042, .262), (.118, .040, .292), .051, .048, 'hand', .02, (1.08, .82, 1), part='paw')
    for x, z in ((-.034, .318), (-.012, .333), (.012, .333), (.034, .318)):
        b.pair((.118 + x, .026, z), (.118 + x, .024, z + .006), .0185, .0175, 'hand', .008, part='paw')
    b.pair((.092, .545, -.43), (.124, .375, -.325), .142, .092, 'thigh', .06, (.78, 1, 1))
    b.pair((.126, .365, -.315), (.120, .190, -.495), .074, .040, 'shin', .035, (.85, 1, 1))
    b.pair((.120, .185, -.512), (.118, .075, -.470), .038, .040, 'foot', .015)
    b.pair((.118, .040, -.455), (.118, .038, -.415), .043, .043, 'toes', .02, (1.05, .82, 1), part='paw')
    for x, z in ((-.031, -.388), (-.011, -.374), (.011, -.374), (.031, -.388)):
        b.pair((.118 + x, .025, z), (.118 + x, .023, z + .006), .0175, .0165, 'toes', .008, part='paw')
    # Tail.
    line = [(0, .605, -.54), (0, .56, -.64), (0, .47, -.72), (0, .33, -.82), (0, .225, -.94), (0, .20, -1.10)]
    for i, (p, q) in enumerate(zip(line, line[1:])):
        b.cone(p, q, .048 - i * .004, .044 - i * .004, 'tail%d' % max(1, min(4, i)), .03 if i == 0 else .015)
    heavy, skull = 1.17, np.array([0, .73, .54], np.float32)
    b.swell(('head', 'jaw'), skull, heavy)
    b.mesh(.0065, 6200)

    def paint(k: Bake):
        p, n = k.p, k.n
        # Face markings are given for the head before it was made heavier.
        q = (both(p) - skull) / heavy + skull
        leg = smooth(.50, .36, p[:, 1]) * smooth(.60, .45, p[:, 2])
        head = smooth(.46, .56, p[:, 2])
        tail = smooth(-.60, -.68, p[:, 2]) * smooth(.62, .50, p[:, 1] + np.where(p[:, 2] < -.6, 0, 1))
        flow = np.zeros_like(p)
        flow[:, 2] = -1
        flow[:, 1] = -.35 - 1.6 * leg
        flow = np.where(head[:, None] > .5, unit(p - np.array([0, .75, .80], np.float32)), flow)
        flow = np.where(tail[:, None] > .5, np.array([[0, -.8, -.6]], np.float32), flow)
        hair = k.strokes(flow, .0042)
        coarse = k.strokes(flow, .013, 7, 3.5)
        p = (p - skull) / heavy * head[:, None] + (p - skull) * (1 - head[:, None]) + skull
        # Ground colour: tawny on the back, paler down the sides, white underneath.
        under = smooth(-.15, -.8, n[:, 1] + .25 * (fbm(p * 14) - .5)) * smooth(.60, .44, p[:, 1])
        inner = smooth(.085, .06, q[:, 0]) * leg
        c = mix(rgb('#b07a3c')[None], rgb('#cda163')[None], smooth(.70, .46, p[:, 1] + .10 * (fbm(p * 9) - .5)))
        c = mix(c, rgb('#f0e3c8')[None], np.clip(under + inner * .8, 0, 1) * (1 - tail))
        throat = head * smooth(.728, .700, p[:, 1])
        c = mix(c, rgb('#f2e8d4')[None], throat)
        muzzle = smooth(.052, .036, dist(q, (.022, .728, .770)))
        c = mix(c, rgb('#f3e9d8')[None], np.maximum(muzzle, smooth(.022, .012, dist(q, (.043, .810, .694))) * .7))
        # Rosettes: rings with gaps, some with a dot inside; plain spots on legs, head and belly.
        def gap(v):
            legs = smooth(.52, .34, v[:, 1]) * smooth(.60, .45, v[:, 2])
            face = smooth(.42, .56, v[:, 2])
            rear = smooth(-.58, -.66, v[:, 2])
            g = .090 - .042 * legs - .012 * smooth(.62, .70, v[:, 1])
            return np.maximum(g * (1 - face) + .030 * face, .0) * (1 - rear) + .058 * rear
        seeds, gaps = scatter(b, gap, 4)
        far, who = nearest(seeds, k.p, 2)
        g = gaps[who[:, 0]]
        size = far[:, 0] / g * (1 + .75 * (noise(p * 40 + 5) - .5)) * (1 + .6 * (noise(p * 17 + 50) - .5)) * (1 + .3 * (hair - .5))
        ringed = smooth(.060, .072, g) * (1 - under)
        broken = smooth(.30, .52, noise(p / g[:, None] * 2.3 + who[:, 0, None] * 3.7))
        ring = smooth(.25, .30, size) * smooth(.52, .47, size) * (.12 + .88 * broken)
        dot = smooth(.10, .07, size) * (np.random.default_rng(2).random(len(seeds))[who[:, 0]] > .35)
        solid = smooth(.34, .29, size)
        c = mix(c, c * np.array([.70, .60, .50], np.float32), smooth(.36, .28, size) * ringed * .75)
        spots = np.where(ringed > .5, np.maximum(ring, dot), solid)
        spots *= 1 - np.maximum(muzzle, smooth(.05, .03, dist(q, (.022, .745, .775))))
        spots *= 1 - head * smooth(.70, .73, p[:, 2]) * .9
        bands = smooth(.45, .62, np.sin((p[:, 2] - p[:, 1]) * 46) * .5 + .5 + .25 * (fbm(p * 30) - .5)) * smooth(.36, .24, p[:, 1]) * tail
        spots = np.maximum(spots * (1 - tail * smooth(.40, .28, p[:, 1])), bands)
        spots = np.maximum(spots, tail * smooth(-1.05, -1.09, p[:, 2]))
        ear_back = smooth(.862, .868, p[:, 1]) * smooth(-.15, -.45, n[:, 2]) * head
        spots = np.maximum(spots, ear_back * smooth(.010, .014, dist(q, (.083, .876, .552))))
        c = mix(c, rgb('#17100a')[None], np.clip(spots * (.82 + .35 * hair), 0, 1))
        # Face: dark lids and lips, brick nose, whisker rows.
        lids = smooth(.0235, .0195, dist(q, (.0440, .7870, .692)))
        tear = smooth(.006, .003, np.abs(q[:, 0] - .026 - (p[:, 2] - .72) * -.05)) * smooth(.775, .785, p[:, 1]) * smooth(.80, .79, p[:, 1]) * smooth(.70, .715, p[:, 2]) * smooth(.74, .725, p[:, 2])
        lip_line = .7165 - .10 * np.clip(.800 - p[:, 2], 0, 1) * smooth(.80, .74, p[:, 2])
        lips = smooth(.0050, .0028, np.abs(p[:, 1] - lip_line)) * smooth(.705, .72, p[:, 2]) * head
        rows = sum(smooth(.0032, .0018, dist(q, (.040 - .004 * i + .002 * j, .7315 + .0065 * j, .770 - .008 * i))) for i in range(4) for j in range(3))
        c = mix(c, rgb('#120c08')[None], np.clip(lids + tear * .7 + lips + rows * .7, 0, 1))
        nose = smooth(.021, .016, dist(p * [0.8, 1, 1], (0, .764, .788)))
        c = mix(c, rgb('#6f3c33')[None], nose)
        c *= (.42 + .98 * hair)[:, None] * (.76 + .46 * coarse)[:, None] * k.shade(.05)[:, None]
        rough = .74 + .16 * hair - .30 * nose
        ball, hit = eye(q, n, (.0440, .7870, .692), .0165, (.42, .05, .9), rgb('#b8923c'), .40)
        c[hit], rough[hit] = ball[hit], .10
        height = (hair * .0016 + coarse * .0022) * np.where(hit | (nose > .5), 0, 1)
        return c, height, rough

    return b, paint


# ================================= Howler monkey ==============================
def howler():
    """A red howler, sitting: the way they spend most of the day. Its seat is at y = 0."""
    b = Body('howler')
    for name, at, parent in [('hips', (0, .09, -.02), None), ('spine', (0, .20, -.02), 'hips'), ('chest', (0, .32, .03), 'spine'), ('neck', (0, .415, .07), 'chest'), ('head', (0, .455, .10), 'neck'), ('jaw', (0, .445, .125), 'head'),
                             ('tail1', (0, .05, -.10), 'hips'), ('tail2', (0, -.10, -.17), 'tail1'), ('tail3', (0, -.28, -.17), 'tail2'), ('tail4', (0, -.42, -.10), 'tail3')]:
        b.bone(name, at, parent)
    for tag, x in (('_l', 1), ('_r', -1)):
        b.bone('arm' + tag, (.105 * x, .365, .05), 'chest')
        b.bone('fore' + tag, (.165 * x, .205, .07), 'arm' + tag)
        b.bone('hand' + tag, (.085 * x, .045, .165), 'fore' + tag)
        b.bone('thigh' + tag, (.075 * x, .085, .02), 'hips')
        b.bone('shin' + tag, (.150 * x, .205, .165), 'thigh' + tag)
        b.bone('foot' + tag, (.075 * x, .025, .185), 'shin' + tag)
    b.cone((0, .10, -.02), (0, .24, -.02), .112, .118, 'hips', .02, (1, 1, .92), to='spine')
    b.cone((0, .24, -.01), (0, .345, .035), .122, .112, 'spine', .05, (1.02, 1, .92), to='chest')
    b.pair((.075, .37, .045), (.10, .36, .05), .062, .060, 'arm', .04)
    b.cone((0, .36, .05), (0, .43, .08), .092, .078, 'chest', .05, to='neck')
    b.ball((0, .492, .098), .068, 'head', .03, (1, .98, 1.05))
    b.cone((0, .418, .118), (0, .385, .125), .062, .046, 'jaw', .03, (1.05, 1, .85), part='beard')
    b.ball((0, .470, .150), .043, 'head', .02, (1.05, 1, .8), part='face')
    b.ball((0, .448, .172), .030, 'head', .014, (1.1, .75, .9), part='muzzle')
    b.pair((.022, .497, .158), (.030, .494, .154), .014, .014, 'head', .010)
    b.pair((.0205, .4835, .1735), (.0205, .4835, .1735), .0105, .0105, 'head', .006, cut=True)
    b.pair((.0200, .4835, .1690), (.0200, .4835, .1690), .0098, .0098, 'head', .001, part='eye')
    b.pair((.0065, .459, .2005), (.0095, .4605, .1985), .0032, .0032, 'head', .003, cut=True)
    b.pair((.0, .4395, .202), (.026, .4375, .180), .0022, .0018, 'jaw', .003, cut=True)
    b.pair((.066, .486, .098), (.070, .490, .090), .018, .014, 'head', .008, (.5, 1, 1), part='ear')
    b.pair((.108, .36, .05), (.165, .205, .07), .050, .040, 'arm', .03)
    b.pair((.165, .205, .07), (.088, .055, .155), .038, .026, 'fore', .02)
    b.pair((.086, .038, .165), (.080, .012, .195), .024, .018, 'hand', .012, (1.1, .8, 1), part='skin')
    for i in range(4):
        b.pair((.098 - i * .013, .018, .188), (.096 - i * .012, -.022, .196), .0075, .006, 'hand', .004, part='skin')
    b.pair((.072, .085, .02), (.150, .200, .155), .072, .050, 'thigh', .04)
    b.pair((.150, .200, .160), (.080, .035, .170), .044, .026, 'shin', .02)
    b.pair((.078, .020, .175), (.070, .008, .235), .024, .018, 'foot', .012, (1.1, .75, 1), part='skin')
    for i in range(4):
        b.pair((.086 - i * .012, .006, .236), (.084 - i * .011, -.020, .250), .0075, .006, 'foot', .004, part='skin')
    line = [(0, .06, -.09), (0, -.02, -.145), (0, -.12, -.17), (0, -.24, -.175), (0, -.35, -.15), (0, -.43, -.09), (0, -.44, -.02), (0, -.39, .02), (0, -.345, -.005)]
    for i, (p, q) in enumerate(zip(line, line[1:])):
        b.cone(p, q, .031 - i * .0018, .029 - i * .0018, 'tail%d' % (1 + min(3, i // 2)), .012)
    b.mesh(.005, 4200, .016)

    def paint(k):
        p, n = k.p, k.n
        q = both(p)
        head = smooth(.41, .45, p[:, 1])
        flow = np.zeros_like(p)
        flow[:, 1] = -1
        flow[:, 2] = -.3
        flow = np.where(head[:, None] > .5, unit(p - np.array([0, .47, .22], np.float32)), flow)
        hair = k.strokes(flow, .0032, 9, 6)
        coarse = k.strokes(flow, .010, 7, 4)
        # Wine-red limbs and head, a golden saddle over the back and flanks.
        c = mix(rgb('#9a4a22')[None], rgb('#6b3016')[None], fbm(p * 16))
        saddle = smooth(.16, .24, p[:, 1]) * smooth(.40, .34, p[:, 1]) * smooth(.135, .105, q[:, 0]) * smooth(.14, .06, p[:, 2])
        c = mix(c, rgb('#d09a50')[None], saddle * (.75 + .5 * (fbm(p * 20) - .5)))
        c = mix(c, rgb('#a8582a')[None], smooth(-.02, -.14, p[:, 1]) * .6)
        beard = smooth(.445, .42, p[:, 1]) * smooth(.08, .13, p[:, 2]) * smooth(.34, .38, p[:, 1])
        c = mix(c, rgb('#7a3216')[None], beard)
        bare = smooth(.054, .044, dist(q * [1, .86, 1], (0, .470 * .86, .172))) * smooth(.118, .135, p[:, 2])
        hands = np.maximum(smooth(.050, .036, p[:, 1]) * smooth(.155, .172, p[:, 2]), 0) * smooth(-.05, -.03, p[:, 1])
        ears = smooth(.016, .010, dist(q, (.074, .489, .094)))
        skin = np.clip(bare + hands + ears, 0, 1)
        c *= (.36 + 1.05 * hair)[:, None] * (.70 + .58 * coarse)[:, None]
        c = mix(c, (rgb('#2b211d')[None] * (.8 + .5 * noise(p * 260)[:, None])), skin)
        lids = smooth(.0145, .0115, dist(q, (.0200, .4835, .1690))) * bare
        c = mix(c, rgb('#0b0807')[None], lids * .7)
        c *= k.shade(.035)[:, None]
        rough = mix(.80 + .12 * hair, .52, skin)
        ball, hit = eye(p, n, (.0200, .4835, .1690), .0098, (.18, -.08, 1), rgb('#6b3f1d'), .5)
        c[hit], rough[hit] = ball[hit], .10
        height = (hair * .0014 + coarse * .0022) * (1 - skin) + skin * .0004 * noise(p * 420)
        return c, np.where(hit, 0, height), rough

    return b, paint


# ================================== Giant otter ===============================
def otter():
    """Swimming flat, legs trailing. y = 0 runs through the middle of the body."""
    b = Body('otter')
    for name, at, parent in [('chest', (0, 0, .20), None), ('spine', (0, 0, -.06), 'chest'), ('hips', (0, 0, -.30), 'spine'), ('neck', (0, .005, .34), 'chest'), ('head', (0, .02, .46), 'neck'), ('jaw', (0, .0, .50), 'head'),
                             ('tail1', (0, 0, -.46), 'hips'), ('tail2', (0, -.005, -.68), 'tail1'), ('tail3', (0, -.01, -.88), 'tail2')]:
        b.bone(name, at, parent)
    for tag, x in (('_l', 1), ('_r', -1)):
        b.bone('arm' + tag, (.075 * x, -.05, .23), 'chest')
        b.bone('thigh' + tag, (.075 * x, -.04, -.34), 'hips')
    b.cone((0, 0, .22), (0, -.005, -.06), .108, .118, 'chest', .02, (1, .92, 1), to='spine')
    b.cone((0, -.005, -.06), (0, 0, -.34), .118, .100, 'spine', .05, (1, .92, 1), to='hips')
    b.cone((0, 0, -.32), (0, 0, -.52), .100, .062, 'hips', .06, (1.05, .85, 1), to='tail1')
    b.cone((0, 0, .22), (0, .015, .44), .100, .080, 'chest', .05, (1, .95, 1), to='neck')
    b.ball((0, .030, .490), .080, 'head', .04, (1.02, .80, 1.12))
    b.cone((0, .018, .555), (0, .016, .600), .050, .040, 'head', .03, (1.18, .78, 1), part='muzzle')
    b.cone((0, -.010, .52), (0, -.006, .590), .042, .030, 'jaw', .018, (1.15, .7, 1))
    b.pair((.022, .012, .600), (.020, .010, .612), .024, .021, 'head', .012, (1, .85, 1))
    b.ball((0, .032, .628), .0125, 'head', .008, (1.2, .8, .7), part='nose')
    b.pair((.064, .068, .470), (.068, .072, .464), .017, .014, 'head', .008, (.9, .9, .6), part='ear')
    b.pair((.036, .054, .563), (.036, .054, .563), .0095, .0095, 'head', .006, cut=True)
    b.pair((.0345, .0525, .5600), (.0345, .0525, .5600), .0090, .0090, 'head', .001, part='eye')
    b.pair((.0, -.004, .634), (.040, -.008, .575), .0022, .0018, 'jaw', .003, cut=True)
    b.cone((0, 0, -.50), (0, -.006, -.80), .062, .044, 'tail1', .04, (1.15, .62, 1), to='tail2')
    b.cone((0, -.006, -.80), (0, -.012, -1.08), .044, .018, 'tail2', .02, (1.15, .55, 1), to='tail3')
    b.pair((.075, -.055, .23), (.110, -.120, .140), .040, .026, 'arm', .03)
    b.pair((.112, -.125, .130), (.118, -.132, .070), .030, .034, 'arm', .015, (1.15, .32, 1), part='web')
    b.pair((.070, -.045, -.34), (.120, -.080, -.47), .055, .030, 'thigh', .04)
    b.pair((.122, -.082, -.48), (.135, -.090, -.60), .032, .046, 'thigh', .015, (1.15, .28, 1), part='web')
    b.mesh(.005, 3200, .02)

    def paint(k):
        p, n = k.p, k.n
        q = both(p)
        head = smooth(.42, .48, p[:, 2])
        flow = np.tile(np.array([[0, -.12, -1]], np.float32), (len(p), 1))
        hair = k.strokes(flow, .0036, 9, 7)
        coarse = k.strokes(flow, .011, 7, 5)
        c = mix(rgb('#4b2d1c')[None], rgb('#6b4429')[None], smooth(.3, -.9, n[:, 1]) * .6 + .4 * fbm(p * 11))
        # Each giant otter has its own cream patches under the chin.
        patch = smooth(.46, .56, fbm(p * np.array([26, 26, 15]) + 3.3, 3)) * smooth(.01, -.03, p[:, 1] + .02 * (fbm(p * 30) - .5)) * smooth(.24, .32, p[:, 2])
        patch = np.maximum(patch, smooth(-.004, -.012, p[:, 1]) * smooth(.52, .56, p[:, 2]))
        c = mix(c, rgb('#e2cfa6')[None], patch)
        c = mix(c, rgb('#8a6444')[None], smooth(.055, .035, dist(q * [1, 1, .8], (.02, .004, .608 * .8))) * .45)
        c *= (.42 + .98 * hair)[:, None] * (.74 + .5 * coarse)[:, None] * k.shade(.035)[:, None]
        nose = smooth(.0165, .0125, dist(p * [.8, 1, 1], (0, .032, .631)))
        web = smooth(.022, .012, np.abs(p[:, 1] + .13)) * smooth(.12, .10, p[:, 2]) * smooth(.03, .06, p[:, 2]) + smooth(.030, .018, np.abs(p[:, 1] + .088)) * smooth(-.50, -.54, p[:, 2]) * smooth(.08, .1, q[:, 0])
        c = mix(c, rgb('#17100c')[None], np.clip(nose + web * .7, 0, 1))
        rough = .40 + .22 * hair - .2 * nose
        ball, hit = eye(p, n, (.0345, .0525, .5600), .0090, (.45, .30, .85), rgb('#2a1a10'), .6)
        c[hit], rough[hit] = ball[hit], .08
        return c, np.where(hit | (nose > .5), 0, hair * .0010 + coarse * .0014), rough

    return b, paint


# =============================== Pink river dolphin ===========================
def boto():
    b = Body('boto')
    for name, at, parent in [('chest', (0, 0, .22), None), ('spine', (0, 0, -.18), 'chest'), ('tail1', (0, .0, -.52), 'spine'), ('tail2', (0, .01, -.82), 'tail1'), ('fluke', (0, .012, -1.02), 'tail2'), ('neck', (0, 0, .46), 'chest'), ('head', (0, 0, .60), 'neck'), ('jaw', (0, -.05, .74), 'head')]:
        b.bone(name, at, parent)
    for tag, x in (('_l', 1), ('_r', -1)):
        b.bone('fin' + tag, (.15 * x, -.09, .30), 'chest')
    b.cone((0, 0, .30), (0, -.01, -.12), .200, .218, 'chest', .02, (.94, 1, 1), to='spine')
    b.cone((0, -.01, -.12), (0, .005, -.66), .216, .100, 'spine', .10, (.86, 1, 1), to='tail1')
    b.cone((0, .005, -.60), (0, .012, -1.02), .105, .042, 'tail1', .08, (.66, 1.05, 1), to='tail2')
    b.cone((0, 0, .28), (0, .0, .56), .190, .150, 'chest', .08, (.96, 1, 1), to='neck')
    b.ball((0, .005, .63), .152, 'head', .06, (.98, .96, 1.05))
    b.ball((0, .085, .735), .088, 'head', .06, (.95, 1, 1), part='melon')
    b.pair((.075, -.035, .72), (.070, -.04, .70), .070, .070, 'head', .05)
    b.cone((0, -.035, .78), (0, -.028, 1.16), .046, .022, 'head', .05, (1.0, .8, 1))
    b.cone((0, -.068, .74), (0, -.056, 1.145), .042, .018, 'jaw', .02, (.95, .7, 1))
    b.pair((.0, -.0445, 1.19), (.090, -.040, .74), .0042, .0040, 'jaw', .006, cut=True)
    b.pair((.124, .012, .742), (.124, .012, .742), .013, .013, 'head', .010, part='eye')
    b.ball((0, .158, .635), .012, 'head', .008, (1.5, .8, .8), cut=True)
    b.cone((0, .165, .02), (0, .172, -.14), .036, .046, 'spine', .10, (.6, 1, 1))
    b.cone((0, .172, -.14), (0, .095, -.52), .046, .020, 'spine', .07, (.5, 1, 1), to='tail1')
    b.pair((.135, -.085, .31), (.300, -.165, .185), .070, .085, 'fin', .04, (1, .34, 1))
    b.pair((.300, -.165, .185), (.390, -.205, .035), .082, .030, 'fin', .03, (1, .28, 1))
    b.pair((.0, .012, -1.00), (.180, .012, -1.085), .060, .070, 'fluke', .04, (1, .22, 1))
    b.pair((.180, .012, -1.085), (.310, .012, -1.185), .066, .014, 'fluke', .03, (1, .20, 1))
    b.mesh(.008, 3000, .03)

    def paint(k):
        p, n = k.p, k.n
        blotch = fbm(p * np.array([5, 5, 3.2]), 4)
        c = mix(rgb('#e0a09c')[None], rgb('#c98487')[None], blotch)
        back = smooth(.05, .85, n[:, 1] + .9 * (blotch - .5)) * smooth(-.05, .10, p[:, 1])
        c = mix(c, rgb('#8d7f86')[None], back * .75)
        c = mix(c, rgb('#ecbab2')[None], smooth(-.3, -.9, n[:, 1]) * .7)
        # Old rake marks, a few long thin pale lines.
        lines = np.zeros(len(p), np.float32)
        r = np.random.default_rng(3)
        for _ in range(26):
            at = np.array([r.choice([-1, 1]) * .15, r.uniform(-.08, .18), r.uniform(-.7, .5)])
            way = unit(np.array([0, r.uniform(-.5, .5), 1.0]))
            along = (p - at) @ way
            off = np.linalg.norm(p - at - along[:, None] * way, axis=1)
            for gap in (0, .012, .024):
                lines = np.maximum(lines, smooth(.0030, .0012, np.abs((p - at) @ np.cross(way, [1, 0, 0]) - gap)) * smooth(.12, .06, np.abs(along)) * smooth(.12, .08, np.abs(p[:, 0] - at[0])))
        c = mix(c, rgb('#f3d0c8')[None], lines * .6)
        c = mix(c, rgb('#9a5f63')[None], smooth(.010, .004, np.abs(p[:, 1] + .043)) * smooth(.74, .78, p[:, 2]) * .7)
        c *= (.93 + .14 * noise(p * 60))[:, None] * k.shade(.06)[:, None]
        rough = .24 + .12 * noise(p * 25)
        q = both(p)
        c = mix(c, rgb('#4a3338')[None], smooth(.024, .013, dist(q, (.124, .012, .742))) * .7)
        ball, hit = eye(p, n, (.124, .012, .742), .013, (1, .1, .25), rgb('#22181a'), .7)
        c[hit], rough[hit] = ball[hit], .06
        return c, .0006 * noise(p * 45) - lines * .0008, rough

    return b, paint


def plates(across, along, wide, long):
    """Rows of overlapping scales or feathers. Returns height (highest at each tip), and how close to an edge."""
    row = np.floor(along / long)
    v = along / long - row
    u = across / wide + .5 * (row % 2)
    u = u - np.floor(u) - .5
    tip = 1 - np.sqrt(np.clip(1 - (2 * u) ** 2 * .92, 0, 1)) * .55
    # The scale of the row before hangs over this one.
    low = v < 1 - tip
    h = np.where(low, v * .5 + .5, v * .5)
    edge = np.minimum(np.abs(v - (1 - tip)) * 3.2, (.5 - np.abs(u)) * 3)
    return h.astype(np.float32), smooth(.45, .0, edge)


# ================================== Black caiman ==============================
def caiman():
    """Lies along the surface: y = 0 is about the waterline of a floating one."""
    b = Body('caiman')
    for name, at, parent in [('chest', (0, -.04, .30), None), ('hips', (0, -.04, -.22), 'chest'), ('neck', (0, -.03, .56), 'chest'), ('head', (0, -.02, .74), 'neck'), ('jaw', (0, -.055, .78), 'head'),
                             ('tail1', (0, -.03, -.42), 'hips'), ('tail2', (0, -.02, -.70), 'tail1'), ('tail3', (0, -.01, -.98), 'tail2'), ('tail4', (0, .0, -1.26), 'tail3')]:
        b.bone(name, at, parent)
    for tag, x in (('_l', 1), ('_r', -1)):
        b.bone('arm' + tag, (.16 * x, -.07, .36), 'chest')
        b.bone('fore' + tag, (.30 * x, -.13, .27), 'arm' + tag)
        b.bone('thigh' + tag, (.15 * x, -.07, -.28), 'hips')
        b.bone('shin' + tag, (.33 * x, -.13, -.20), 'thigh' + tag)
    b.cone((0, -.045, .34), (0, -.05, -.02), .180, .200, 'chest', .02, (1.16, .74, 1), to='hips')
    b.cone((0, -.05, -.02), (0, -.04, -.32), .200, .160, 'hips', .08, (1.14, .76, 1))
    b.cone((0, -.04, .34), (0, -.03, .66), .170, .135, 'chest', .08, (1.12, .78, 1), to='neck')
    b.cone((0, -.005, .72), (0, -.004, .84), .125, .120, 'head', .05, (1.12, .66, 1))
    b.cone((0, -.012, .86), (0, -.022, 1.20), .118, .078, 'head', .05, (1.14, .50, 1))
    b.cone((0, -.065, .72), (0, -.066, 1.18), .112, .070, 'jaw', .03, (1.12, .42, 1))
    b.ball((0, .006, 1.232), .031, 'head', .03, (1.3, .8, 1), part='nostrils')
    b.pair((.012, .040, 1.245), (.014, .040, 1.238), .0055, .0055, 'head', .004, cut=True)
    b.pair((.062, .062, .865), (.060, .060, .835), .034, .034, 'head', .025, part='brow')
    b.cone((-.05, .040, .915), (.05, .040, .915), .014, .014, 'head', .02)
    b.pair((.082, .074, .878), (.082, .074, .878), .0185, .0185, 'head', .006, cut=True)
    b.pair((.0775, .073, .8745), (.0775, .073, .8745), .0180, .0180, 'head', .002, part='eye')
    # The long wavy smile.
    path = [(.0, -.044, 1.32), (.065, -.050, 1.235), (.098, -.038, 1.12), (.112, -.048, 1.00), (.134, -.040, .88), (.140, -.020, .77)]
    for a, c in zip(path, path[1:]):
        b.pair(a, c, .0045, .0045, 'jaw', .006, cut=True)
    b.cone((0, -.04, -.28), (0, -.03, -.72), .158, .100, 'hips', .06, (.92, .86, 1), to='tail1')
    b.cone((0, -.03, -.70), (0, -.012, -1.20), .100, .058, 'tail2', .05, (.60, 1.0, 1), to='tail3')
    b.cone((0, -.012, -1.18), (0, .0, -1.62), .058, .022, 'tail3', .04, (.36, 1.15, 1), to='tail4')
    # Crests: two rows from the hips, one from the middle of the tail.
    for i in range(9):
        z = -.34 - i * .062
        t = i / 8
        x, y = .070 * (1 - t) + .010 * t, .092 - .036 * t
        b.pair((x, y - .02, z), (x * 1.08, y + .026 + .012 * t, z - .022), .022, .004, 'tail%d' % (1 + (z < -.62) + (z < -.88)), .012, (.5, 1, 1), part='crest')
    for i in range(11):
        z = -.91 - i * .060
        b.cone((0, .045 - i * .002, z), (0, .094 - i * .0035, z - .026), .024, .004, 'tail%d' % (3 + (z < -1.2)), .012, (.32, 1, 1), part='crest')
    b.pair((.15, -.07, .36), (.30, -.13, .27), .062, .042, 'arm', .04)
    b.pair((.30, -.13, .27), (.355, -.20, .36), .040, .028, 'fore', .02)
    b.pair((.14, -.07, -.28), (.33, -.13, -.20), .085, .052, 'thigh', .05)
    b.pair((.33, -.13, -.20), (.385, -.20, -.36), .050, .030, 'shin', .02)
    for i in range(4):
        a = -.5 + i * .33
        b.pair((.357, -.205, .365), (.357 + np.sin(a) * .075, -.222, .365 + np.cos(a) * .075), .018, .007, 'fore', .012, (1, .6, 1))
        b.pair((.387, -.205, -.365), (.387 + np.sin(a) * .100, -.224, -.365 - np.cos(a) * .100), .020, .008, 'shin', .014, (1, .6, 1))
    b.mesh(.008, 5200, .03)

    def paint(k):
        p, n = k.p, k.n
        q = both(p)
        # Distance round the body from the middle of the back.
        round_ = np.arctan2(np.abs(p[:, 0]), p[:, 1] + .10) * .17
        top = smooth(-.10, .35, n[:, 1]) * smooth(.62, .56, p[:, 2])
        head = smooth(.62, .70, p[:, 2])
        limb = smooth(.19, .24, q[:, 0]) * (1 - head)
        # Bony plates down the back: straight rows, each with a keel.
        row, col = p[:, 2] / .066, round_ / .044
        fr, fc = row - np.floor(row) - .5, col - np.floor(col) - .5
        plate = smooth(.5, .36, np.abs(fr)) * smooth(.5, .36, np.abs(fc))
        keel = smooth(.30, .0, np.abs(fc)) * smooth(.5, -.1, np.abs(fr)) * plate
        small_h, small_e = plates(round_, -p[:, 2], .024, .020)
        cells = scatter(b, lambda v: np.full(len(v), .017), 6, 90000)[0]
        far, _ = nearest(cells, p, 2)
        crack = smooth(.0032, .0006, far[:, 1] - far[:, 0])
        grid = 1 - np.clip(plate, 0, 1)
        c = mix(rgb('#2b2d21')[None], rgb('#15170f')[None], fbm(p * 12))
        flank = smooth(.15, -.45, n[:, 1])
        c = mix(c, rgb('#6e6748')[None], flank * smooth(.35, .65, fbm(p * np.array([20, 20, 12]) + 9)) * .75 * (1 - head))
        c = mix(c, rgb('#c9bf96')[None], smooth(-.55, -.92, n[:, 1]) * (1 - limb))
        # Pale bars on the jaw and broken cross-bands on the tail.
        bars = smooth(.52, .66, np.sin(p[:, 2] * 52) * .5 + .5) * head * smooth(-.045, -.055, p[:, 1])
        c = mix(c, rgb('#a79c78')[None], bars * .8)
        band = smooth(.60, .82, np.sin(p[:, 2] * 30 + 2 * fbm(p * 10)) * .5 + .5) * smooth(-.2, -.45, p[:, 2]) * smooth(.45, -.1, n[:, 1])
        c = mix(c, rgb('#857a50')[None], band * .55)
        edges = np.where(top > .5, grid, np.where(head > .5, crack * .7, small_e * .8))
        c *= (1 - .62 * edges)[:, None] * (.80 + .4 * noise(p * 70))[:, None] * k.shade(.05)[:, None]
        c = mix(c, c * 1.7, keel * top)
        lip = smooth(.010, .004, np.abs(p[:, 1] - np.interp(p[:, 2], [v[2] for v in path[::-1]], [v[1] for v in path[::-1]]))) * head * smooth(.06, .08, q[:, 0] + smooth(1.15, 1.24, p[:, 2]))
        teeth = lip * smooth(.72, .9, np.sin(p[:, 2] * 150 + 4 * noise(p * 9)) * .5 + .5) * smooth(-.040, -.047, p[:, 1])
        c = mix(c, rgb('#0d0b08')[None], lip * .8)
        c = mix(c, rgb('#d9d0b0')[None], teeth * .75)
        height = top * (plate * .0045 + keel * .0065) + (1 - top) * (1 - head) * small_h * .0024 - head * crack * .0014
        rough = .34 + .22 * noise(p * 40)
        ball, hit = eye(p, n, (.0775, .073, .8745), .0180, (.86, .28, .42), rgb('#a08a35'), .55, slit=.32)
        c[hit], rough[hit] = ball[hit], .06
        return c, np.where(hit, 0, height), rough

    return b, paint


# ================================= Scarlet macaw ==============================
RED, YELLOW, BLUE, GREEN = '#c2170f', '#eeb51d', '#1c56b0', '#3f8f3c'


def macaw(perched):
    """Along z, beak forward. The perched one is stood up in the game. Flying wings are flat sheets."""
    b = Body('macaw_perched' if perched else 'macaw')
    for name, at, parent in [('body', (0, 0, 0), None), ('neck', (0, .015, .105), 'body'), ('head', (0, .035, .165), 'neck'), ('tail', (0, 0, -.15), 'body')]:
        b.bone(name, at, parent)
    for tag, x in (('_l', 1), ('_r', -1)):
        b.bone('wing' + tag, (.045 * x, .030, .060), 'body')
        b.bone('elbow' + tag, (.190 * x, .034, .075), 'wing' + tag)
        b.bone('tip' + tag, (.330 * x, .034, .050), 'elbow' + tag)
    b.cone((0, 0, .06), (0, -.004, -.06), .062, .056, 'body', .01, (1, .98, 1))
    b.cone((0, -.004, -.06), (0, 0, -.17), .056, .026, 'body', .04, (1, .8, 1), to='tail')
    b.cone((0, .004, .07), (0, .026, .145), .058, .045, 'body', .04, to='neck')
    b.ball((0, .044, .172), .045, 'head', .025, (.92, 1.02, 1.10))
    b.pair((.019, .032, .190), (.018, .030, .186), .024, .024, 'head', .015, part='cheek')
    # The great hooked beak.
    beak = [(0, .046, .204), (0, .044, .228), (0, .030, .247), (0, .008, .254), (0, -.010, .247)]
    for i, (p, q) in enumerate(zip(beak, beak[1:])):
        b.cone(p, q, [.023, .021, .016, .009][i], [.021, .016, .009, .002][i], 'head', .003 if i == 0 else .007, (.74, 1, 1), part='beak')
    b.cone((0, .013, .206), (0, .006, .232), .016, .010, 'head', .003, (.8, .9, 1), part='lower')
    out = b.side_at(.050, .186) - .0032
    b.pair((out, .050, .186), (out, .050, .186), .0064, .0064, 'head', .001, part='eye')
    # Tail: long streamers, layered.
    for x, z, w in ((0, -.62, .016), (.012, -.54, .015), (.022, -.45, .014), (.030, -.36, .013)):
        for side in ((1, -1) if x else (1,)):
            b.cone((x * side * .5, .004 - x * .15, -.15), (x * side * 1.5, .004 - x * .3, z), w, w * .55, 'tail', .004, (1, .26, 1), part='tail')
    if perched:
        for side, tag in ((1, '_l'), (-1, '_r')):
            b.cone((.044 * side, .022, .062), (.046 * side, .012, -.06), .036, .034, 'body', .012, (.50, 1, 1), part='wing')
            b.cone((.046 * side, .012, -.05), (.018 * side, .012, -.26), .033, .012, 'body', .010, (.42, .9, 1), part='wing')
    b.pair((.024, -.045, -.02), (.026, -.078, .004), .018, .009, 'body', .015)
    for i, z in enumerate((.032, .030, -.024, -.022)):
        b.pair((.026, -.080, .004), (.020 + .014 * (i % 2), -.086, .004 + z), .0065, .005, 'body', .004, part='foot')
    b.mesh(.0032, 2600 if perched else 1900, .010)

    def paint(k):
        p, n = k.p, k.n
        q = both(p)
        round_ = np.arctan2(p[:, 0], p[:, 1] + .001) * .055
        h, e = plates(round_, -p[:, 2], .015, .016)
        head = smooth(.125, .15, p[:, 2])
        hs, es = plates(round_ * .8, -p[:, 2], .007, .007)
        flow = np.tile(np.array([[0, 0, -1]], np.float32), (len(p), 1))
        hair = k.strokes(flow, .0016, 7, 6)
        c = np.tile(rgb(RED)[None], (len(p), 1)) * (.8 + .4 * fbm(p * 40))[:, None]
        rump = smooth(-.09, -.12, p[:, 2]) * smooth(.0, .02, p[:, 1]) * smooth(-.20, -.17, p[:, 2])
        c = mix(c, rgb('#5fa6d8')[None], rump)
        tail = smooth(-.17, -.20, p[:, 2])
        c = mix(c, mix(rgb('#a8170f')[None], rgb(BLUE)[None], smooth(-.40, -.58, p[:, 2] - q[:, 0] * 5)), tail)
        height = h * .0010 * (1 - head) * (1 - tail) + hs * .0005 * head
        edge = e * (1 - head) * (1 - tail) * .35 + es * .22 * head
        if perched:
            wing = smooth(.040, .046, q[:, 0] + .05 * smooth(-.06, -.24, p[:, 2])) * smooth(.105, .09, p[:, 2]) * smooth(-.275, -.265, p[:, 2]) * smooth(-.03, -.015, p[:, 1] + .02)
            s = -p[:, 2] + .5 * (.03 - p[:, 1])
            hw, ew = plates(p[:, 1] * 1.0, s, .013, .020)
            hf, ef = plates(p[:, 1] * 1.0, s, .009, .085)
            flight = smooth(.052, .060, s)
            w = mix(rgb(RED)[None], rgb(YELLOW)[None], smooth(-.022, -.012, s + .012 * hw))
            w = mix(w, rgb(GREEN)[None], smooth(.030, .040, s + .010 * hw) * .8)
            w = mix(w, rgb(BLUE)[None], smooth(.040, .052, s + .012 * hw))
            c = mix(c, w * (1.05 - .45 * (ew * (1 - flight) + ef * flight))[:, None], wing)
            height = mix(height, (hw * .0014) * (1 - flight) + hf * .0016 * flight, wing)
            edge = edge * (1 - wing)
        c *= (1 - edge)[:, None] * (.70 + .55 * hair)[:, None]
        # Bare white face with fine rows of red.
        face = smooth(.0265, .0225, dist(q * [.6, 1, .9], (.032 * .6, .036, .192 * .9))) * smooth(.010, .018, q[:, 0])
        rows = smooth(.62, .80, np.sin((p[:, 1] + .4 * p[:, 2]) * 900) * .5 + .5) * smooth(.010, .013, dist(q, (out, .050, .186)))
        c = mix(c, mix(rgb('#efe6dc')[None], rgb('#b5352a')[None], rows * .45), face)
        beak_ = smooth(.2085, .2100, p[:, 2] + .18 * np.abs(p[:, 0])) * head
        horn = mix(rgb('#e8d9bd')[None], rgb('#191412')[None], np.maximum(smooth(.018, .008, p[:, 1]), smooth(.030, .022, p[:, 1]) * smooth(.232, .226, p[:, 2])))
        c = mix(c, horn, beak_)
        foot = smooth(-.060, -.068, p[:, 1])
        c = mix(c, rgb('#3a3532')[None], foot)
        c *= k.shade(.02)[:, None]
        rough = .62 + .15 * hair - .30 * beak_
        ball, hit = eye(p, n, (out, .050, .186), .0064, (1, .12, .25), rgb('#e6dca0'), .48, white=rgb('#5a4a42'))
        c[hit], rough[hit] = ball[hit], .08
        return c, np.where(hit | (beak_ > .5), 0, height), rough

    def sheets():
        """Two wings, each with an upper and a lower face. u runs from the body to the tip, v from front to back."""
        pos, nor, uv, index, joints, share = [], [], [], [], [], []
        names = list(b.bones)
        across, deep = 9, 3
        for side, tag in ((1, '_l'), (-1, '_r')):
            bones = [names.index(n + tag) for n in ('wing', 'elbow', 'tip')]
            for face in (1, -1):
                base = len(pos)
                for i in range(across + 1):
                    u = i / across
                    for j in range(deep + 1):
                        v = j / deep
                        x = .040 + u * .500
                        pos.append((x * side, .034 + .020 * np.sin(v * 2.4) * (1 - .4 * u) + face * .0012, .095 - v * .245))
                        nor.append((.0, face, -.15))
                        uv.append((u, v * .5 + (0 if face > 0 else .5)))
                        a, c = smooth(.18, .40, u), smooth(.48, .70, u)
                        joints.append((bones[0], bones[1], bones[2], 0))
                        share.append((1 - a, a * (1 - c), a * c, 0))
                for i in range(across):
                    for j in range(deep):
                        k = base + i * (deep + 1) + j
                        quad = [k, k + deep + 1, k + deep + 2, k, k + deep + 2, k + 1]
                        index += quad if side * face > 0 else quad[::-1]
        return [np.array(v, t) for v, t in ((pos, np.float32), (unit(np.array(nor, np.float32)), np.float32), (uv, np.float32), (np.array(index).reshape(-1, 3), np.uint32), (joints, np.uint16), (share, np.float32))]

    return b, paint, (None if perched else sheets)


# =============================== Drawn feathers and wings ======================
def draw_wing(w, h, upper):
    """A macaw wing from the shoulder (left) to the tip (right), front edge at the top. Straight-alpha RGBA, 0 to 1."""
    import cairocffi as cairo
    scale = 2
    surface = cairo.ImageSurface(cairo.FORMAT_ARGB32, w * scale, h * scale)
    g = cairo.Context(surface)
    g.scale(w * scale, h * scale)
    r = np.random.default_rng(11)
    hexed = lambda t: [int(t[i:i + 2], 16) / 255 for i in (1, 3, 5)]

    def feather(x, y, angle, length, wide, colour, tip=None):
        """A vane with a quill, a paler edge and a few splits."""
        g.save()
        g.translate(x, y)
        g.scale(1, w / h)
        g.rotate(angle)
        shade = r.uniform(.88, 1.08)
        a, b_ = [min(1, c * shade) for c in hexed(colour)], [min(1, c * shade) for c in hexed(tip or colour)]
        paint = cairo.LinearGradient(0, 0, 0, length)
        paint.add_color_stop_rgb(0, *[c * .62 for c in a])
        paint.add_color_stop_rgb(.45, *a)
        paint.add_color_stop_rgb(1, *b_)
        def outline():
            g.move_to(-wide * .2, 0)
            g.curve_to(-wide * .62, length * .3, -wide * .55, length * .9, 0, length)
            g.curve_to(wide * .50, length * .92, wide * .52, length * .3, wide * .2, 0)
            g.close_path()
        outline()
        g.set_source(paint)
        g.fill_preserve()
        g.set_source_rgba(.02, .02, .05, .55)
        g.set_line_width(.0028)
        g.stroke()
        g.set_line_width(.0013)
        for t in np.linspace(.2, .95, 14):
            for side in (-1, 1):
                g.set_source_rgba(0, 0, 0, .13)
                g.move_to(0, length * t)
                g.line_to(side * wide * .45, length * min(1, t + .07))
                g.stroke()
        g.set_source_rgba(.05, .04, .04, .7)
        g.set_line_width(.0030)
        g.move_to(0, 0)
        g.line_to(0, length * .95)
        g.stroke()
        g.restore()

    blue, tip = (BLUE, '#16397d') if upper else ('#8f2a1c', '#5a2320')
    # Flight feathers from the tip inward, so each lies over the next.
    for i in range(10):
        t = i / 9
        feather(.70 - t * .10, .30 + t * .02, -1.42 + t * 1.18, .30 - .035 * abs(t - .3), .050, blue, tip)
    for i in range(11):
        t = i / 10
        feather(.60 - t * .56, .34 + .03 * np.sin(t * 3), -.22 + t * .28, .245 - .02 * t, .062, blue, tip)
    if upper:
        for row, (y, colour, tone, length) in enumerate(((.26, '#2f7fb0', GREEN, .115), (.20, YELLOW, GREEN, .098), (.13, YELLOW, YELLOW, .085), (.08, RED, '#e07a1c', .070), (.04, RED, RED, .060))):
            for i in range(15):
                t = i / 14
                feather(.70 - t * .68, y + .04 * (1 - np.sin(t * 2.6)), -.30 + t * .36, length * (1 - .25 * (1 - t)), .056, colour, tone)
    else:
        for y, length in ((.24, .11), (.16, .10), (.08, .09), (.03, .07)):
            for i in range(15):
                t = i / 14
                feather(.70 - t * .68, y + .04 * (1 - np.sin(t * 2.6)), -.30 + t * .36, length, .056, '#b02015', '#c4391f')
    image = np.frombuffer(surface.get_data(), np.uint8).reshape(h * scale, -1, 4)[:, :w * scale].astype(np.float32) / 255
    image = cv2.resize(image, (w, h), interpolation=cv2.INTER_AREA)
    alpha = image[:, :, 3:]
    return np.concatenate([image[:, :, 2::-1] / np.maximum(alpha, 1e-3), alpha], 2)


def draw_morpho(size, upper):
    """The right-hand wings of a blue morpho. The body is along the left edge, the head at the top."""
    import cairocffi as cairo
    s = 4
    surface = cairo.ImageSurface(cairo.FORMAT_ARGB32, size * s, size * s)
    g = cairo.Context(surface)
    g.scale(size * s, size * s)

    def fore():
        g.move_to(.03, .36)
        g.curve_to(.25, .12, .60, .00, .93, .04)
        g.curve_to(1.0, .10, .88, .28, .82, .50)
        g.curve_to(.62, .60, .30, .56, .03, .50)
        g.close_path()

    def hind():
        g.move_to(.03, .42)
        g.curve_to(.35, .44, .68, .48, .80, .56)
        g.curve_to(.86, .74, .66, .92, .46, .96)
        g.curve_to(.26, .94, .12, .74, .03, .56)
        g.close_path()

    for shape, centre in ((hind, (.36, .66)), (fore, (.42, .34))):
        shape()
        g.save()
        g.clip()
        if upper:
            paint = cairo.RadialGradient(*centre, .05, *centre, .56)
            for at, c in ((0, (.12, .52, .98)), (.45, (.05, .36, .92)), (.68, (.02, .19, .62)), (.80, (.01, .03, .09)), (1, (.01, .012, .02))):
                paint.add_color_stop_rgb(at, *c)
        else:
            paint = cairo.RadialGradient(*centre, .05, *centre, .6)
            for at, c in ((0, (.42, .30, .19)), (.6, (.30, .20, .12)), (1, (.17, .11, .07))):
                paint.add_color_stop_rgb(at, *c)
        g.set_source(paint)
        g.paint()
        g.set_line_width(.008)
        g.set_source_rgba(0, 0, .02, .35 if upper else .45)
        for i in range(7):
            a = (-.75 + i * .22) if shape is fore else (.12 + i * .20)
            g.move_to(.03, .46)
            g.line_to(.03 + np.cos(a) * 1.1, .46 + np.sin(a) * 1.1)
            g.stroke()
        g.restore()
        shape()
        g.set_line_width(.03)
        g.set_source_rgb(*((.008, .01, .016) if upper else (.12, .08, .05)))
        g.stroke()
    if upper:
        for x, y in ((.90, .12), (.86, .22), (.83, .32), (.80, .42), (.75, .62), (.72, .72), (.64, .82), (.54, .89)):
            g.arc(x, y, .012, 0, 7)
            g.set_source_rgb(.85, .88, .92)
            g.fill()
    else:
        for x, y, r in ((.52, .28, .055), (.66, .36, .040), (.40, .70, .060), (.56, .74, .050), (.26, .62, .045)):
            for k, c in ((1, (.62, .50, .30)), (.74, (.05, .04, .03)), (.42, (.36, .22, .12)), (.18, (.92, .90, .84))):
                g.arc(x, y, r * k, 0, 7)
                g.set_source_rgb(*c)
                g.fill()
    # Half of the body.
    g.move_to(0, .28)
    g.curve_to(.05, .30, .045, .40, .05, .46)
    g.curve_to(.045, .58, .03, .70, 0, .74)
    g.close_path()
    g.set_source_rgb(.05, .04, .04)
    g.fill()
    image = np.frombuffer(surface.get_data(), np.uint8).reshape(size * s, -1, 4)[:, :size * s].astype(np.float32) / 255
    image = cv2.resize(image, (size, size), interpolation=cv2.INTER_AREA)
    alpha = image[:, :, 3:]
    return np.concatenate([image[:, :, 2::-1] / np.maximum(alpha, 1e-3), alpha], 2)


def bleed(tile):
    """Runs colour out past cut edges, so small copies do not turn dark round the outside."""
    from scipy.ndimage import distance_transform_edt
    near = distance_transform_edt(tile[:, :, 3] < .5, return_distances=False, return_indices=True)
    tile = tile.copy()
    tile[:, :, :3] = tile[near[0], near[1], :3]
    return tile


# Where each kind is on the sheet: x, y, width, height.
KINDS = {
    'jaguar': (jaguar, (0, 0, 1024, 1024)),
    'caiman': (caiman, (1024, 0, 1024, 1024)),
    'howler': (howler, (0, 1024, 1024, 512)),
    'otter': (otter, (0, 1536, 1024, 512)),
    'boto': (boto, (1024, 1024, 512, 512)),
    'macaw': (lambda: macaw(False), (1536, 1024, 512, 512)),
    'macaw_perched': (lambda: macaw(True), (1024, 1536, 512, 512)),
}
WINGS = (1536, 1536, 512, 384)  # upper face, then lower face, 192 high each
MORPHO = (1536, 1920, 256, 128)  # upper and lower face side by side


def main():
    colour, data = np.zeros((SHEET, SHEET, 4), np.uint8), np.full((SHEET, SHEET, 3), 128, np.uint8)
    glb = Glb()
    for name, (make, (x, y, w, h)) in KINDS.items():
        keep = f'{OUT}/{name}.pkl'
        if ONLY and name not in ONLY:
            if not os.path.exists(keep):
                continue
            body, tiles = pickle.load(open(keep, 'rb'))
        else:
            start = time.time()
            body, paint, *more = make()
            bake = Bake(body, w, h)
            tiles = bake.finish(*paint(bake))
            body.uv = (bake.uv * [w, h] + [x, y]) / SHEET
            if more and more[0]:
                pos, normal, uv, index, joints, share = more[0]()
                body.index = np.concatenate([body.index, index + len(body.pos)])
                body.uv = np.concatenate([body.uv, (uv * [WINGS[2] - 2, WINGS[3] - 2] + [WINGS[0] + 1, WINGS[1] + 1]) / SHEET])
                body.pos, body.normal = np.concatenate([body.pos, pos]), np.concatenate([body.normal, normal])
                body.joints, body.share = np.concatenate([body.joints, joints]), np.concatenate([body.share, share])
            pickle.dump((body, tiles), open(keep, 'wb'))
            print(f'{name}: {len(body.index)} triangles, {len(body.pos)} points, {len(body.bones)} bones, {bake.dot * 1000:.1f} mm a dot, {time.time() - start:.0f} s')
        colour[y:y + h, x:x + w, :3], data[y:y + h, x:x + w] = tiles
        colour[y:y + h, x:x + w, 3] = 255
        glb.add(name, body.bones, body.parents, body.pos, body.normal, body.uv, body.index, body.joints, body.share)
    for face in (0, 1):
        x, y, w, h = WINGS[0], WINGS[1] + face * WINGS[3] // 2, WINGS[2], WINGS[3] // 2
        colour[y:y + h, x:x + w] = np.clip(bleed(draw_wing(w, h, face == 0)) * 255, 0, 255)
        data[y:y + h, x:x + w] = (128, 128, 150)
        x, y, w, h = MORPHO[0] + face * MORPHO[2] // 2, MORPHO[1], MORPHO[2] // 2, MORPHO[3]
        colour[y:y + h, x:x + w] = np.clip(bleed(draw_morpho(w, face == 0)) * 255, 0, 255)
        data[y:y + h, x:x + w] = (128, 128, 90 if face == 0 else 200)
    glb.save(f'{OUT}/animals.glb')
    cv2.imwrite(f'{OUT}/animals_albedo.png', colour[:, :, [2, 1, 0, 3]])
    cv2.imwrite(f'{OUT}/animals_data.png', data[:, :, ::-1])


if __name__ == '__main__':
    main()
