"""Fits pictures of a face onto a body's head: python3 tools/fit_face.py FRONT 45_DEGREES NAME

FRONT looks straight at the camera; in 45_DEGREES the head is turned so that its left side shows. Both on a plain
ground, 2048 x 2048. Writes src/assets/bodies/NAME_face.webp: the front of the head, laid out as in the body's own sheet
but four times finer. view/bodyLook.ts lays it over that sheet for one person (`FACE` there has the same numbers).

The pictures are bent until eyes, brows, nose, mouth and jaw lie on those of the model, their light is taken out, and
their colour is brought to that of the sheet, so a person's tone still comes from the game. Hair, eyeballs and all that
turns away from the camera are left out. The points below were set by hand for each pair of pictures.
Someone with the old skin needs `skin` as well: the sheet whose colour the face is to match.
Needs bpy, opencv-python, numpy and scipy.
"""

import sys
from pathlib import Path

import bpy
import cv2
import numpy as np
from scipy.interpolate import RBFInterpolator

ROOT = Path(__file__).parent.parent
SHEET = (1024, 1280)
FACE = (752, 400, 232, 256)  # Left, top, width and height in the sheet, in dots.
FINE = 4
VIEW = 1000  # The head is seen in a square this large; the points are in it, first on the model, then in the picture.
SCALE = 6400


def both(points):
    return points + [((VIEW - a, b), (VIEW - c, d)) for (a, b), (c, d) in points if a != 500]


# Body, height of the eyes on it, the points for the two pictures, and where eyes (middle, half width) and mouth are in each.
PEOPLE = {
    "yara": {
        "body": "fem",
        "eye_level": 0.838,
        "front": both([
            ((465, 417), (445, 378)), ((372, 400), (348, 357)), ((318, 436), (299, 386)),  # Brow
            ((440, 455), (433, 446)), ((356, 452), (338, 437)), ((398, 434), (385, 416)), ((398, 464), (385, 456)),  # Eye
            ((442, 580), (433, 580)), ((500, 600), (500, 600)), ((500, 455), (500, 442)), ((500, 560), (500, 552)),  # Nose
            ((425, 668), (407, 681)), ((500, 642), (500, 651)), ((500, 722), (500, 723)), ((500, 673), (500, 681)), ((460, 642), (457, 648)),  # Mouth
            ((500, 812), (500, 830)), ((280, 610), (272, 610)), ((340, 735), (325, 740)), ((262, 450), (258, 450)),  # Outline
            ((500, 250), (500, 220)), ((330, 250), (325, 225)),
        ]),
        "turned": [
            ((222, 455), (425, 447)), ((300, 452), (513, 437)), ((262, 434), (462, 417)), ((235, 392), (470, 350)), ((343, 438), (560, 388)),
            ((200, 590), (405, 590)), ((107, 580), (281, 580)), ((220, 670), (440, 683)), ((112, 665), (280, 681)), ((170, 805), (395, 825)),
            ((520, 608), (690, 617)), ((540, 470), (695, 455)), ((300, 250), (490, 215)),
        ],
        "front_eyes": [(398, 449, 42), (602, 449, 42)],
        "front_mouth": ((500, 682), (88, 46)),
        "turned_eyes": [(261, 449, 40), (110, 449, 30)],
        "turned_mouth": ((160, 682), (70, 46)),
    },
    "kaue": {
        "body": "masc",
        "eye_level": 0.8475,
        "front": both([
            ((462, 420), (460, 408)), ((380, 403), (385, 393)), ((312, 425), (300, 405)),  # Brow
            ((434, 454), (439, 466)), ((351, 444), (339, 460)), ((392, 432), (387, 436)), ((392, 459), (390, 469)),  # Eye
            ((439, 580), (421, 600)), ((468, 595), (460, 610)), ((500, 608), (500, 628)), ((500, 455), (500, 448)), ((500, 560), (500, 578)),  # Nose
            ((424, 692), (397, 716)), ((500, 654), (500, 683)), ((470, 652), (470, 678)), ((500, 689), (500, 714)), ((500, 736), (500, 756)), ((450, 730), (447, 748)),  # Mouth
            ((500, 845), (500, 878)), ((272, 610), (262, 640)), ((320, 740), (312, 765)), ((252, 450), (250, 455)),  # Outline
            ((500, 250), (500, 215)), ((330, 250), (330, 225)),
        ]),
        "turned": [
            ((222, 455), (461, 467)), ((288, 446), (560, 461)), ((245, 433), (510, 437)), ((245, 459), (513, 469)),
            ((180, 418), (430, 410)), ((250, 402), (510, 391)), ((345, 428), (600, 404)),
            ((196, 585), (462, 600)), ((158, 596), (410, 612)), ((97, 575), (375, 578)), ((210, 692), (489, 717)), ((112, 689), (373, 714)), ((115, 737), (378, 757)),
            ((145, 835), (395, 878)), ((535, 600), (718, 640)), ((540, 470), (712, 490)), ((440, 750), (690, 768)), ((300, 250), (540, 225)),
        ],
        "front_eyes": [(393, 446, 42), (607, 446, 42)],
        "front_mouth": ((500, 694), (84, 46)),
        "turned_eyes": [(256, 446, 38), (100, 446, 26)],
        "turned_mouth": ((155, 694), (66, 46)),
    },
    "yacy": {
        "body": "fem",
        "skin": "fem_old",
        "eye_level": 0.838,
        "front": both([
            ((465, 417), (445, 387)), ((372, 400), (368, 360)), ((318, 436), (290, 388)),  # Brow
            ((440, 455), (434, 449)), ((356, 452), (330, 443)), ((398, 434), (380, 412)), ((398, 464), (380, 453)),  # Eye
            ((442, 580), (424, 588)), ((500, 600), (500, 612)), ((500, 455), (500, 442)), ((500, 560), (500, 562)),  # Nose
            ((425, 668), (402, 699)), ((500, 642), (500, 676)), ((500, 722), (500, 731)), ((500, 673), (500, 698)), ((460, 642), (466, 668)),  # Mouth
            ((500, 812), (500, 860)), ((280, 610), (252, 620)), ((340, 735), (290, 755)), ((262, 450), (244, 450)),  # Outline
            ((500, 250), (500, 205)), ((330, 250), (325, 215)),
        ]),
        "turned": [
            ((222, 455), (442, 454)), ((300, 452), (548, 447)), ((262, 434), (485, 418)), ((235, 392), (490, 362)), ((343, 438), (580, 396)),
            ((200, 590), (440, 596)), ((107, 580), (284, 590)), ((220, 670), (468, 705)), ((112, 665), (280, 700)), ((170, 805), (395, 858)),
            ((520, 608), (712, 635)), ((540, 470), (692, 465)), ((300, 250), (510, 208)),
        ],
        "front_eyes": [(398, 449, 42), (602, 449, 42)],
        "front_mouth": ((500, 682), (88, 46)),
        "turned_eyes": [(261, 449, 40), (110, 449, 30)],
        "turned_mouth": ((160, 682), (70, 46)),
    },
    "taina": {
        "body": "fem",
        "skin": "fem_old",
        "eye_level": 0.838,
        "front": both([
            ((465, 417), (452, 387)), ((372, 400), (375, 364)), ((318, 436), (292, 392)),  # Brow
            ((440, 455), (436, 455)), ((356, 452), (338, 445)), ((398, 434), (384, 421)), ((398, 464), (384, 459)),  # Eye
            ((442, 580), (422, 598)), ((500, 600), (500, 624)), ((500, 455), (500, 450)), ((500, 560), (500, 575)),  # Nose
            ((425, 668), (398, 710)), ((500, 642), (500, 690)), ((500, 722), (500, 743)), ((500, 673), (500, 711)), ((460, 642), (470, 681)),  # Mouth
            ((500, 812), (500, 862)), ((280, 610), (268, 620)), ((340, 735), (308, 758)), ((262, 450), (262, 450)),  # Outline
            ((500, 250), (500, 205)), ((330, 250), (335, 225)),
        ]),
        "turned": [
            ((222, 455), (443, 456)), ((300, 452), (545, 449)), ((262, 434), (492, 422)), ((235, 392), (495, 368)), ((343, 438), (588, 396)),
            ((200, 590), (441, 602)), ((107, 580), (294, 600)), ((220, 670), (476, 712)), ((112, 665), (290, 708)), ((170, 805), (395, 860)),
            ((520, 608), (702, 630)), ((540, 470), (678, 465)), ((300, 250), (515, 215)),
            ((277, 750), (528, 776)), ((240, 660), (514, 701)),  # The creases beside the mouth, or they show twice where the pictures meet
        ],
        "front_eyes": [(398, 449, 42), (602, 449, 42)],
        "front_mouth": ((500, 682), (88, 46)),
        "turned_eyes": [(261, 449, 40), (110, 449, 30)],
        "turned_mouth": ((160, 682), (70, 46)),
    },
}
NAME = sys.argv[3]
WHO = PEOPLE[NAME]
EYE_LEVEL = WHO["eye_level"]


def head():
    """Corners of the head's triangles: place in the sheet (dots), position and normal."""
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=str(ROOT / f"src/assets/models/{WHO['body']}.glb"))
    mesh = bpy.data.objects["full_body"].data
    mesh.calc_loop_triangles()
    at = np.array([v.co[:] for v in mesh.vertices])
    out = np.array([v.normal[:] for v in mesh.vertices])
    uv = np.array([one.uv[:] for one in mesh.uv_layers[0].data]) * (SHEET[0], -SHEET[1]) + (0, SHEET[1])
    corners = np.array([t.vertices[:] for t in mesh.loop_triangles])
    loops = np.array([t.loops[:] for t in mesh.loop_triangles])
    left, top, wide, tall = FACE
    place = uv[loops]
    inside = (at[corners][:, :, 2].min(1) > EYE_LEVEL - 0.078) & (place[:, :, 0].max(1) > left) & (place[:, :, 0].min(1) < left + wide) & (place[:, :, 1].max(1) > top) & (place[:, :, 1].min(1) < top + tall)
    return (place[inside] - (left, top)) * FINE, at[corners[inside]], out[corners[inside]]


def spread(place, *values):
    """The values at every dot of the face picture."""
    w, h = FACE[2] * FINE, FACE[3] * FINE
    sheet = np.zeros((h, w, 3 * len(values)), np.float32)
    known = np.zeros((h, w), bool)
    for corner, value in zip(place, np.concatenate(values, 2)):
        x0, y0 = np.maximum(np.floor(corner.min(0) - 1).astype(int), 0)
        x1, y1 = np.minimum(np.ceil(corner.max(0) + 1).astype(int), (w, h))
        if x0 >= x1 or y0 >= y1:
            continue
        (ax, ay), (bx, by), (cx, cy) = corner
        turn = (bx - ax) * (cy - ay) - (cx - ax) * (by - ay)
        if abs(turn) < 1e-9:
            continue
        x, y = np.meshgrid(np.arange(x0, x1) + 0.5 - ax, np.arange(y0, y1) + 0.5 - ay)
        b = (x * (cy - ay) - (cx - ax) * y) / turn
        c = ((bx - ax) * y - x * (by - ay)) / turn
        hit = (b >= -0.02) & (c >= -0.02) & (b + c <= 1.02)
        sheet[y0:y1, x0:x1][hit] = ((1 - b - c)[..., None] * value[0] + b[..., None] * value[1] + c[..., None] * value[2])[hit]
        known[y0:y1, x0:x1] |= hit
    return sheet, known


def bent(path, points, soft):
    """The picture, bent so that it lies on the model as seen from the same side, with twice the dots of VIEW."""
    picture = cv2.imread(path).astype(np.float32) / 255
    model, there = (np.array(p, float) for p in zip(*points))
    y, x = np.mgrid[0:VIEW + 1:10, 0:VIEW + 1:10]
    grid = RBFInterpolator(model, there, smoothing=soft)(np.stack([x.ravel(), y.ravel()], 1)).reshape(*x.shape, 2)
    fine_y, fine_x = np.mgrid[0:VIEW * 2, 0:VIEW * 2].astype(np.float32) / 20
    to = cv2.remap(grid.astype(np.float32), fine_x, fine_y, cv2.INTER_LINEAR) * picture.shape[0] / VIEW
    return cv2.remap(picture, to[:, :, 0], to[:, :, 1], cv2.INTER_LINEAR)


def ellipse(shape, middle, size, soft):
    y, x = np.mgrid[0:shape[0], 0:shape[1]] / 2.0
    away = np.hypot((x - middle[0]) / size[0], (y - middle[1]) / size[1])
    return np.clip((1 + soft - away) / soft, 0, 1).astype(np.float32)


def smooth(picture, weight, size):
    """Blurred, counting only what the weight lets through."""
    small = cv2.resize(np.dstack([picture * weight[:, :, None], weight]), None, fx=0.25, fy=0.25, interpolation=cv2.INTER_AREA)
    small = cv2.GaussianBlur(small, (0, 0), size / 4)
    small = cv2.resize(small, picture.shape[1::-1], interpolation=cv2.INTER_LINEAR)
    return small[:, :, :3] / np.maximum(small[:, :, 3:], 1e-4), small[:, :, 3]


def unlit(picture, eyes, mouth):
    """The skin as if lit evenly, with 1 as its average, and how far each dot can be trusted."""
    # An eyeball has its own mesh. Without this, some of its white would show on the rims of the lids.
    ball = np.max([ellipse(picture.shape, (x, y), (w * 0.86, 11), 0.15) for x, y, w in eyes], 0)
    skin_near, _ = smooth(picture, 1 - np.max([ellipse(picture.shape, (x, y), (w * 1.2, 24), 0.1) for x, y, w in eyes], 0), 40)
    picture = picture * (1 - ball[:, :, None]) + skin_near * 0.5 * ball[:, :, None]
    bright = picture.max(2)
    skin = np.clip((bright - 0.33) / 0.12, 0, 1) * np.clip((picture[:, :, 2] - picture[:, :, 0] - 0.08) / 0.08, 0, 1)
    plain = skin * (1 - ellipse(picture.shape, *mouth, 0.4)) * (1 - np.max([ellipse(picture.shape, (x, y - 14), (w * 1.7, 48), 0.3) for x, y, w in eyes], 0))
    plain = cv2.erode(plain, np.ones((9, 9)))
    near, sure = smooth(picture, plain, 44)
    far, _ = smooth(picture, plain, 150)
    sure = np.clip(sure * 3, 0, 1)[:, :, None]
    wide = np.maximum(near * sure + far * (1 - sure), 0.05)
    average = (picture * plain[:, :, None]).sum((0, 1)) / plain.sum()
    # Broad changes of brightness are light and go. Broad changes of colour are blood under the skin and a little of them stays.
    light = wide.mean(2, keepdims=True) / average.mean()
    colour = wide / average / light
    level = picture / average / light ** 0.92 / colour ** 0.8
    # What still shines is oil on the skin, and the game adds its own.
    grey = level.mean(2, keepdims=True)
    hue = level / np.maximum(grey, 1e-3)
    pale = np.clip((grey - 1) * 2.5, 0, 0.8)  # Oil mirrors the grey of the studio.
    hue = hue * (1 - pale) + pale
    # Hollows are half shade: the head's own shape makes that again.
    level = hue * np.where(grey > 1, 1 + (grey - 1) * 0.45, grey ** 0.68)
    trust = cv2.GaussianBlur(cv2.erode((cv2.GaussianBlur(skin, (0, 0), 12) > 0.45).astype(np.float32), np.ones((25, 25))), (0, 0), 12)
    inner = np.max([ellipse(picture.shape, (x, y - 14), (w * 1.9, 52), 0.3) for x, y, w in eyes] + [ellipse(picture.shape, *mouth, 0.4)], 0)
    return level.astype(np.float32), np.maximum(trust, inner)


def look(at, degrees):
    """Where points on the head come to lie in the picture of `VIEW`, twice as fine."""
    a = np.radians(degrees)
    x = at[:, :, 0] * np.cos(a) + at[:, :, 1] * np.sin(a)
    return ((VIEW / 2 + x * SCALE) * 2).astype(np.float32), ((VIEW / 2 - (at[:, :, 2] - EYE_LEVEL) * SCALE) * 2).astype(np.float32)


def main():
    place, at, out = head()
    sheet, known = spread(place, at, out)
    at, out = sheet[:, :, :3], sheet[:, :, 3:] / np.maximum(np.linalg.norm(sheet[:, :, 3:], axis=2, keepdims=True), 1e-6)
    straight = unlit(bent(sys.argv[1], WHO["front"], 2), WHO["front_eyes"], WHO["front_mouth"])
    turned = unlit(bent(sys.argv[2], WHO["turned"], 20), WHO["turned_eyes"], WHO["turned_mouth"])
    mirrored = at * (-1, 1, 1)
    sums, weights = np.zeros_like(at), np.zeros(at.shape[:2], np.float32)
    angle = np.degrees(np.arctan2(np.abs(at[:, :, 0]), -at[:, :, 1] - 0.0))
    left = at[:, :, 0] > 0
    for (level, trust), (x, y), share in (
        (straight, look(at, 0), np.clip((52 - angle) / 16, 0, 1)),
        (turned, look(np.where(left[:, :, None], at, mirrored), 45), np.clip((angle - 36) / 16, 0, 1)),
    ):
        w = cv2.remap(trust, x, y, cv2.INTER_LINEAR) * share + 1e-6
        sums += cv2.remap(level, x, y, cv2.INTER_LINEAR) * w[:, :, None]
        weights += w.astype(np.float32)
    level = sums / weights[:, :, None]
    # Let go at the ears, under the jaw and at the crown.
    cover = np.clip(weights, 0, 1) * np.clip((88 - angle) / 14, 0, 1) * np.clip(np.maximum((0.62 + out[:, :, 2]) / 0.25, (at[:, :, 2] - EYE_LEVEL + 0.042) / 0.006), 0, 1) * np.clip((at[:, :, 2] - EYE_LEVEL + 0.052) / 0.006, 0, 1) * known
    edge = np.minimum.reduce(np.meshgrid(np.r_[0:cover.shape[1] // 2, cover.shape[1] // 2:0:-1], np.r_[0:cover.shape[0] // 2, cover.shape[0] // 2:0:-1])) / 90
    cover = cv2.GaussianBlur((cover * np.clip(edge, 0, 1)).astype(np.float32), (0, 0), 3)
    own = cv2.imread(str(ROOT / f"src/assets/bodies/{WHO.get('skin', WHO['body'])}_albedo.webp")).astype(np.float32) / 255
    own = cv2.resize(own[FACE[1]:FACE[1] + FACE[3], FACE[0]:FACE[0] + FACE[2]], cover.shape[::-1], interpolation=cv2.INTER_CUBIC)
    tone = (own * cover[:, :, None]).sum((0, 1)) / cover.sum()
    colour = np.clip(level * tone, 0, 1)
    colour = np.where(cover[:, :, None] > 0.02, colour, tone)
    done = np.dstack([colour, cover])
    path = ROOT / f"src/assets/bodies/{NAME}_face.webp"
    cv2.imwrite(str(path), (done * 255 + 0.5).astype(np.uint8), [cv2.IMWRITE_WEBP_QUALITY, 84])
    print(path.name, done.shape, path.stat().st_size // 1024, "KB")


main()
