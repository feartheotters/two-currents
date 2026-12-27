"""Sculpting kit for the animals: soft shapes joined like clay, turned into a light mesh with a skeleton,
and painted. Used by gen_animals.py. Everything is worked out from numbers; no outside models or pictures.

- A Body is a list of round-ended cones and balls. Each knows which bone moves it.
- `mesh()` finds the skin over them, thins it to a triangle count, unwraps it and works out the bone weights.
- `bake()` visits every dot of the texture, asks where on the animal it is, and paints colour, bumps and wetness there.
"""
import fast_simplification
import numpy as np
import xatlas
from scipy.ndimage import distance_transform_edt
from scipy.spatial import cKDTree
from skimage.measure import marching_cubes

rng = np.random.default_rng(7)
_TABLE = rng.random((64, 64, 64), dtype=np.float32)


# --------------------------------- Noise ------------------------------------
def noise(p):
    """Smooth random values, 0 to 1, one bump per unit."""
    i = np.floor(p).astype(np.int64)
    f = (p - i).astype(np.float32)
    f = f * f * (3 - 2 * f)
    x, y, z = (i & 63).T
    x1, y1, z1 = (x + 1) & 63, (y + 1) & 63, (z + 1) & 63
    fx, fy, fz = f.T
    a = _TABLE[x, y, z] * (1 - fx) + _TABLE[x1, y, z] * fx
    b = _TABLE[x, y1, z] * (1 - fx) + _TABLE[x1, y1, z] * fx
    c = _TABLE[x, y, z1] * (1 - fx) + _TABLE[x1, y, z1] * fx
    d = _TABLE[x, y1, z1] * (1 - fx) + _TABLE[x1, y1, z1] * fx
    return (a * (1 - fy) + b * fy) * (1 - fz) + (c * (1 - fy) + d * fy) * fz


def fbm(p, octaves=4):
    total, power = np.zeros(len(p), np.float32), 0.5
    for o in range(octaves):
        total += power * noise(p * 2**o + 17.3 * o)
        power *= 0.5
    return total / (1 - 0.5**octaves)


def smooth(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def mix(a, b, t):
    """Blends numbers or colours. One share for each point works for both."""
    if np.ndim(t) == 1 and np.shape(a)[-1:] == (3,):
        t = np.asarray(t)[:, None]
    return a * (1 - t) + b * t


def rgb(text):
    """#rrggbb as linear light, which is what paint is mixed in here."""
    c = np.array([int(text[i:i + 2], 16) for i in (1, 3, 5)], np.float32) / 255
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4).astype(np.float32)


def unit(v):
    return v / np.maximum(np.linalg.norm(v, axis=-1, keepdims=True), 1e-9)


# --------------------------------- Shapes -----------------------------------
class Prim:
    def __init__(self, a, b, ra, rb, squash, k, bones, cut, part):
        self.a, self.b = np.asarray(a, np.float32), np.asarray(b, np.float32)
        self.ra, self.rb, self.k, self.cut, self.part = ra, rb, k, cut, part
        self.s = np.asarray(squash, np.float32)
        self.m = (self.a + self.b) / 2
        self.bones = bones

    def along(self, p):
        ba = self.b - self.a
        return np.clip(((p - self.a) @ ba) / max(float(ba @ ba), 1e-9), 0, 1)

    def dist(self, p):
        q = (p - self.m) / self.s + self.m
        a, b = (self.a - self.m) / self.s + self.m, (self.b - self.m) / self.s + self.m
        ba, pa = b - a, q - a
        t = np.clip((pa @ ba) / max(float(ba @ ba), 1e-9), 0, 1)
        return (np.linalg.norm(pa - t[:, None] * ba, axis=1) - (self.ra + (self.rb - self.ra) * t)) * float(self.s.min())

    def box(self, grow):
        r = max(self.ra, self.rb) * self.s + grow
        return np.minimum(self.a, self.b) - r, np.maximum(self.a, self.b) + r


class Body:
    """Shapes in the order they are pressed on. `k` is how softly each one melts into what is there already."""

    def __init__(self, name):
        self.name, self.prims, self.bones, self.parents = name, [], {}, {}

    def bone(self, name, at, parent=None):
        self.bones[name] = np.asarray(at, np.float32)
        self.parents[name] = parent

    def cone(self, a, b, ra, rb, bone, k=0.04, squash=(1, 1, 1), to=None, cut=False, part=''):
        """`to`: the bone that takes over toward the b end."""
        self.prims.append(Prim(a, b, ra, rb, squash, k, (bone, to or bone), cut, part))

    def ball(self, at, r, bone, k=0.03, squash=(1, 1, 1), cut=False, part=''):
        self.cone(at, at, r, r, bone, k, squash, cut=cut, part=part)

    def pair(self, a, b, ra, rb, bone, k=0.04, squash=(1, 1, 1), to=None, cut=False, part=''):
        """The same shape on the left (+x) and right. `bone` gets _l or _r added if such a bone exists."""
        for side, tag in ((1, '_l'), (-1, '_r')):
            flip = np.array([side, 1, 1])
            pick = lambda n: None if n is None else (n + tag if n + tag in self.bones else n)
            self.cone(np.asarray(a) * flip, np.asarray(b) * flip, ra, rb, pick(bone), k, squash, pick(to), cut, part)

    def swell(self, bones, centre, factor):
        """Makes everything on these bones bigger, about one point."""
        centre = np.asarray(centre, np.float32)
        for prim in self.prims:
            if prim.bones[0] in bones:
                prim.a, prim.b = (prim.a - centre) * factor + centre, (prim.b - centre) * factor + centre
                prim.m = (prim.a + prim.b) / 2
                prim.ra, prim.rb, prim.k = prim.ra * factor, prim.rb * factor, prim.k * factor
        for name in bones:
            self.bones[name] = (self.bones[name] - centre) * factor + centre

    def side_at(self, y, z):
        """How far out the right-hand skin is at this height and place along the body."""
        x = np.linspace(0, .5, 2001, dtype=np.float32)
        d = self.field(np.stack([x, np.full_like(x, y), np.full_like(x, z)], 1))
        return float(x[np.flatnonzero(d < 0).max()])

    def field(self, p):
        """Distance to the skin: below zero is inside."""
        d = np.full(len(p), 10.0, np.float32)
        for prim in self.prims:
            low, high = prim.box(prim.k * 1.5 + 0.12)
            here = np.flatnonzero(((p > low) & (p < high)).all(axis=1))
            if len(here) == 0:
                continue
            e, old = prim.dist(p[here]), d[here]
            if prim.cut:
                h = np.clip(0.5 - 0.5 * (old + e) / prim.k, 0, 1)
                d[here] = old * (1 - h) - e * h + prim.k * h * (1 - h)
            else:
                k = max(prim.k, 1e-5)
                h = np.clip(0.5 + 0.5 * (old - e) / k, 0, 1)
                d[here] = old * (1 - h) + e * h - k * h * (1 - h)
        return d

    def slope(self, p, step=0.0015):
        g = np.empty_like(p)
        for axis in range(3):
            o = np.zeros(3, np.float32)
            o[axis] = step
            g[:, axis] = self.field(p + o) - self.field(p - o)
        return unit(g)

    def weights(self, p, blend):
        """Four bones and their shares for each point: near shapes pull hardest."""
        names = list(self.bones)
        pull = np.zeros((len(p), len(names)), np.float64)
        near = np.min([prim.dist(p) for prim in self.prims if not prim.cut], axis=0)
        for prim in self.prims:
            if prim.cut:
                continue
            w = np.exp(-(prim.dist(p) - near) / blend)
            t = smooth(0.15, 0.85, prim.along(p))
            pull[:, names.index(prim.bones[0])] += w * (1 - t)
            pull[:, names.index(prim.bones[1])] += w * t
        top = np.argsort(-pull, axis=1)[:, :4]
        share = np.take_along_axis(pull, top, 1)
        share[share < share[:, :1] * 0.03] = 0
        return top.astype(np.uint16), (share / share.sum(1, keepdims=True)).astype(np.float32)

    def skin(self, cell):
        """The full-detail surface."""
        boxes = [prim.box(0.03) for prim in self.prims if not prim.cut]
        low, high = np.min([b[0] for b in boxes], 0), np.max([b[1] for b in boxes], 0)
        size = np.ceil((high - low) / cell).astype(int) + 1
        axes = [low[i] + cell * np.arange(size[i], dtype=np.float32) for i in range(3)]
        d = np.empty(size, np.float32)
        yz = np.stack(np.meshgrid(axes[1], axes[2], indexing='ij'), -1).reshape(-1, 2)
        for i in range(0, size[0], 8):
            xs = axes[0][i:i + 8]
            p = np.concatenate([np.column_stack([np.full(len(yz), x, np.float32), yz]) for x in xs]).astype(np.float32)
            d[i:i + 8] = self.field(p).reshape(len(xs), size[1], size[2])
        verts, faces, _, _ = marching_cubes(d, 0.0, spacing=(cell,) * 3)
        return (verts + low).astype(np.float32), faces[:, ::-1].astype(np.uint32)

    def mesh(self, cell, triangles, blend=0.02, sheets=()):
        """A light mesh. `sheets` are flat extras such as fins and feathers: (positions, faces, uv, bones, weights)."""
        verts, faces = self.skin(cell)
        self.dense = (verts, faces)
        verts, faces = fast_simplification.simplify(verts, faces, target_count=triangles, agg=4)
        verts = verts.astype(np.float32)
        for _ in range(2):
            verts -= self.slope(verts) * self.field(verts)[:, None] * 0.8
        normals = self.slope(verts, 0.003)
        # Thinning can turn a sliver over. Drop those that face inward.
        a, b, c = (verts[faces[:, i]] for i in range(3))
        flat = np.cross(b - a, c - a)
        if np.median(np.einsum('ij,ij->i', flat, normals[faces[:, 0]])) < 0:
            faces = faces[:, ::-1]
        remap, index, uv = xatlas.parametrize(verts, faces.astype(np.uint32), normals)
        self.pos, self.normal, self.uv, self.index = verts[remap], normals[remap], uv.astype(np.float32), index.astype(np.uint32)
        self.joints, self.share = self.weights(self.pos, blend)
        return self


# --------------------------------- Painting ---------------------------------
class Bake:
    """Every painted dot of a body: where it is, which way it faces, and its place in the picture."""

    def __init__(self, body, width, height, pad=6):
        self.body, self.w, self.h = body, width, height
        px = body.uv * [width - 2 * pad, height - 2 * pad] + pad
        self.uv = px / [width, height]
        owner = np.full((height, width), -1, np.int32)
        bary = np.zeros((height, width, 3), np.float32)
        for t, tri in enumerate(body.index):
            (x0, y0), (x1, y1), (x2, y2) = px[tri]
            area = (x1 - x0) * (y2 - y0) - (x2 - x0) * (y1 - y0)
            if abs(area) < 1e-9:
                continue
            xa, xb = int(max(0, min(x0, x1, x2) - 1)), int(min(width, max(x0, x1, x2) + 2))
            ya, yb = int(max(0, min(y0, y1, y2) - 1)), int(min(height, max(y0, y1, y2) + 2))
            gx, gy = np.meshgrid(np.arange(xa, xb) + 0.5, np.arange(ya, yb) + 0.5)
            w1 = ((gx - x0) * (y2 - y0) - (x2 - x0) * (gy - y0)) / area
            w2 = ((x1 - x0) * (gy - y0) - (gx - x0) * (y1 - y0)) / area
            w0 = 1 - w1 - w2
            inside = (w0 >= -0.02) & (w1 >= -0.02) & (w2 >= -0.02)
            owner[ya:yb, xa:xb][inside] = t
            bary[ya:yb, xa:xb][inside] = np.stack([w0, w1, w2], -1)[inside]
        self.mask = owner >= 0
        self.at = np.flatnonzero(self.mask)
        tri = body.index[owner.ravel()[self.at]]
        w = bary.reshape(-1, 3)[self.at][:, :, None]
        self.p = (body.pos[tri] * w).sum(1).astype(np.float32)
        self.low_n = unit((body.normal[tri] * w).sum(1))
        # How the picture lies on the animal: metres on the skin for one dot right and one dot down.
        a, b, c = (body.pos[tri[:, i]] for i in range(3))
        ua, ub, uc = (px[tri[:, i]] for i in range(3))
        du1, dv1, du2, dv2 = (ub - ua)[:, 0], (ub - ua)[:, 1], (uc - ua)[:, 0], (uc - ua)[:, 1]
        det = du1 * dv2 - du2 * dv1
        det = np.where(np.abs(det) < 1e-12, 1e-12, det)[:, None]
        self.t = ((b - a) * dv2[:, None] - (c - a) * dv1[:, None]) / det
        self.b = ((c - a) * du1[:, None] - (b - a) * du2[:, None]) / det
        e1, e2, st1, st2 = b - a, c - a, ub - ua, uc - ua
        flip = np.einsum('ij,ij->i', np.cross(e1, e2), self.low_n) < 0
        e1[flip], e2[flip] = e2[flip].copy(), e1[flip].copy()
        st1[flip], st2[flip] = st2[flip].copy(), st1[flip].copy()
        self.e1, self.e2, self.st1, self.st2 = e1, e2, st1, st2
        self.dot = np.median(np.linalg.norm(self.t, axis=1))
        self.p -= self.low_n * body.field(self.p)[:, None]
        self.n = body.slope(self.p)

    def shade(self, reach=0.05):
        """Soft shadow in the folds."""
        light = np.ones(len(self.p), np.float32)
        for step in (0.25, 0.6, 1.0):
            d = step * reach
            light *= np.clip(0.35 + 0.65 * self.body.field(self.p + self.n * d) / d, 0.3, 1) ** 0.6
        return light

    def strokes(self, flow, size, steps=9, stretch=5.0):
        """Hairs: fine noise smeared along the lie of the coat. `size` is the width of a hair clump in metres."""
        flow = unit(flow - self.n * np.einsum('ij,ij->i', flow, self.n)[:, None])
        total = np.zeros(len(self.p), np.float32)
        for s in np.linspace(-1, 1, steps):
            total += noise((self.p + flow * s * size * stretch) / size)
        total = total / steps
        return np.clip((total - 0.5) * np.sqrt(steps) * 0.55 + 0.5, 0, 1)

    def image(self, values, fill=True):
        """Spreads painted dots into the gaps, so small copies do not pick up bare edges."""
        flat = np.zeros((self.h * self.w, values.shape[1]), np.float32)
        flat[self.at] = values
        grid = flat.reshape(self.h, self.w, -1)
        if fill:
            near = distance_transform_edt(~self.mask, return_distances=False, return_indices=True)
            grid = grid[near[0], near[1]]
        return grid

    def as_seen(self, want):
        """Directions as shares of the frame three.js builds from a triangle and its place in the picture."""
        q0, q1, n = self.e1, self.e2, self.low_n
        side = np.cross(q1, n)
        down = np.cross(n, q0)
        t = side * self.st1[:, :1] + down * self.st2[:, :1]
        b = side * self.st1[:, 1:] + down * self.st2[:, 1:]
        size = np.sqrt(np.maximum((t * t).sum(1), (b * b).sum(1)))[:, None]
        t, b = t / size, b / size
        c = np.maximum(np.einsum('ij,ij->i', want, n), 0.15)
        wt, wb = np.einsum('ij,ij->i', want, t), np.einsum('ij,ij->i', want, b)
        tt, bb, tb = (t * t).sum(1), (b * b).sum(1), (t * b).sum(1)
        det = np.maximum(tt * bb - tb * tb, 1e-6)
        return unit(np.stack([(wt * bb - wb * tb) / det, (wb * tt - wt * tb) / det, c], 1))

    def finish(self, colour, height, rough, bend=1.0):
        """colour is linear; height is in metres; rough is 0 wet to 1 dry. Returns two 8-bit pictures, RGB."""
        bumps = self.image(height[:, None])[:, :, 0]
        gy, gx = np.gradient(bumps)
        tilt_u = -gx.ravel()[self.at] / np.linalg.norm(self.t, axis=1) * bend
        tilt_v = -gy.ravel()[self.at] / np.linalg.norm(self.b, axis=1) * bend
        # Lean the true skin direction by the bumps, then write it the way the game reads it.
        t, b = unit(self.t), unit(self.b)
        self.lean = t * np.reshape(tilt_u, (-1, 1)) + b * np.reshape(tilt_v, (-1, 1))
        want = unit(self.n + self.lean - self.n * np.einsum('ij,ij->i', self.lean, self.n)[:, None])
        n = self.as_seen(want)
        srgb = np.where(colour <= 0.0031308, colour * 12.92, 1.055 * np.clip(colour, 0, 1) ** (1 / 2.4) - 0.055)
        data = np.stack([n[:, 0] * 0.5 + 0.5, n[:, 1] * 0.5 + 0.5, rough], 1)
        to8 = lambda grid: np.clip(grid * 255 + 0.5, 0, 255).astype(np.uint8)
        return to8(self.image(srgb)), to8(self.image(data))


def scatter(body, spacing, seed=1, tries=60000):
    """Points spread over the skin, no two closer than `spacing(points)` metres. For spots."""
    verts, faces = body.dense
    r = np.random.default_rng(seed)
    a, b, c = (verts[faces[:, i]] for i in range(3))
    area = np.linalg.norm(np.cross(b - a, c - a), axis=1)
    pick = r.choice(len(faces), tries, p=area / area.sum())
    u, v = r.random((2, tries))
    over = u + v > 1
    u[over], v[over] = 1 - u[over], 1 - v[over]
    p = a[pick] + (b - a)[pick] * u[:, None] + (c - a)[pick] * v[:, None]
    gap = spacing(p)
    kept, gaps = [], []
    cells = {}
    size = float(gap.max())
    for i in range(tries):
        key = tuple((p[i] // size).astype(int))
        close = [j for dx in (-1, 0, 1) for dy in (-1, 0, 1) for dz in (-1, 0, 1) for j in cells.get((key[0] + dx, key[1] + dy, key[2] + dz), ())]
        if any(((p[i] - kept[j]) ** 2).sum() < (0.5 * (gap[i] + gaps[j])) ** 2 for j in close):
            continue
        cells.setdefault(key, []).append(len(kept))
        kept.append(p[i])
        gaps.append(gap[i])
    return np.array(kept, np.float32), np.array(gaps, np.float32)


def nearest(points, p, k=2):
    return cKDTree(points).query(p, k=k)
