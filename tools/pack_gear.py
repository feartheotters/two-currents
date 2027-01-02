"""Packs the scanned stone axe and woven basket: one sheet of colours, one of directions, and the shape of the axe's head.

Run: python3 tools/pack_gear.py <axe.glb> <basket.glb>
Needs: pip install numpy scipy pillow opencv-python-headless xatlas trimesh embreex fast-simplification

The basket's wall is unrolled from the scan into a strip that closes on itself, without the two loop handles. The game wraps it
round baskets of its own shapes. The axe's head, cord and the wood inside the cord are cut down and baked onto a small
unwrapping; the handle below is unrolled, and the game grows its own, longer handle from it. tools/README.md says where the
scans come from.
"""

import io
import json
import struct
import sys

import cv2
import fast_simplification
import numpy as np
import trimesh
import xatlas
from PIL import Image
from scipy.ndimage import gaussian_filter, distance_transform_edt

WIDTH, HEIGHT = 1024, 768
# Left, top, width and height on the sheet.
WALL = (0, 0, 1024, 272)
HEAD = (0, 280, 720, 488)
HAFT = (736, 280, 128, 488)
SMALL = (872, 280, 152, 488)
# Dots above and below the wall that repeat its edge, so that smaller copies do not mix in what is next to it.
EDGE = 8
SMOOTH = 2  # rays per dot, each way
# The head in a hand, and the head of one that leans on a rack.
TRIANGLES = {'near': 680, 'far': 240}

# The axe stands on its z in the scan, in millimetres, with its blade toward -x. All the game's numbers are in metres.
SCALE = 0.0013
MIDDLE = np.array([131.0, -266.0, 165.0])
LIFT = 0.53
CUT = 95.0


def load(path):
    """Corners, places on the picture, triangles and the pictures of a GLB with one material."""
    data = open(path, 'rb').read()
    size = struct.unpack('<I', data[12:16])[0]
    doc, rest = json.loads(data[20:20 + size]), data[28 + size:]

    def read(number):
        accessor = doc['accessors'][number]
        view = doc['bufferViews'][accessor['bufferView']]
        kind = np.dtype({5126: '<f4', 5125: '<u4', 5123: '<u2'}[accessor['componentType']])
        wide = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3}[accessor['type']]
        start = view.get('byteOffset', 0) + accessor.get('byteOffset', 0)
        return np.ndarray((accessor['count'], wide), kind, rest, start, (view.get('byteStride', kind.itemsize * wide), kind.itemsize)).copy()

    points, places, triangles, first = [], [], [], 0
    for mesh in doc['meshes']:
        for part in mesh['primitives']:
            points.append(read(part['attributes']['POSITION']).astype(float))
            places.append(read(part['attributes']['TEXCOORD_0']).astype(float))
            triangles.append(read(part['indices']).reshape(-1, 3).astype(int) + first)
            first += len(points[-1])
    images = []
    for image in doc['images']:
        view = doc['bufferViews'][image['bufferView']]
        start = view.get('byteOffset', 0)
        images.append(np.asarray(Image.open(io.BytesIO(rest[start:start + view['byteLength']])).convert('RGB')).astype(float))
    return np.concatenate(points), np.concatenate(places), np.concatenate(triangles), images


def sample(image, places):
    """Reads a picture between its dots. Places start at the top left, as in every GLB."""
    high, wide = image.shape[:2]
    x, y = (places[:, 0] % 1) * wide - 0.5, (places[:, 1] % 1) * high - 0.5
    left, top = np.floor(x).astype(int), np.floor(y).astype(int)
    right, down = (x - left)[:, None], (y - top)[:, None]
    dot = lambda i, j: image[(top + j) % high, (left + i) % wide]
    return (dot(0, 0) * (1 - right) + dot(1, 0) * right) * (1 - down) + (dot(0, 1) * (1 - right) + dot(1, 1) * right) * down


class Scan:
    def __init__(self, points, places, triangles, picture):
        # Corners on a seam of the picture are one corner of the shape, or the light would break there.
        shared, which = np.unique(np.round(points, 5), axis=0, return_inverse=True)
        self.places, self.picture, self.loose = places, picture, triangles
        self.mesh = trimesh.Trimesh(shared, which.ravel()[triangles], process=False)
        self.normals = self.mesh.vertex_normals
        self.caster = trimesh.ray.ray_pyembree.RayMeshIntersector(self.mesh, scale_to_box=False)

    def hit(self, origins, ways):
        """The first thing each ray meets: which rays, where, which way it faces and its colour."""
        where, rays, faces = self.caster.intersects_location(origins, ways, multiple_hits=False)
        share = trimesh.triangles.points_to_barycentric(self.mesh.triangles[faces], where)
        normals = (self.normals[self.mesh.faces[faces]] * share[..., None]).sum(1)
        places = (self.places[self.loose[faces]] * share[..., None]).sum(1)
        return rays, where, normals / np.linalg.norm(normals, axis=1, keepdims=True), sample(self.picture, places)


def shrink(values, high, wide):
    return values.reshape(high, SMOOTH, wide, SMOOTH, -1).mean((1, 3))


def fill(image, known):
    """Spreads the nearest known dot into the unknown ones."""
    near = distance_transform_edt(~known, return_distances=False, return_indices=True)
    return image[near[0], near[1]]


def unroll(scan, angles, heights, centre, outside):
    """Looks at a round thing from all sides, toward `centre(height)`. z is up. Gives depth, colour, and normals as [round, up, out]."""
    turn, up = np.meshgrid(angles, heights)
    turn, up = turn.ravel(), up.ravel()
    out = np.stack([np.cos(turn), np.sin(turn), np.zeros_like(turn)], 1)
    origins = centre(up) + out * outside
    rays, where, normals, colours = scan.hit(origins, -out)
    count = len(turn)
    depth, colour, lean = np.full(count, np.nan), np.zeros((count, 3)), np.tile([0.0, 0.0, 1.0], (count, 1))
    depth[rays] = ((where - centre(up[rays])) * out[rays]).sum(1)
    colour[rays] = colours
    along = np.stack([-np.sin(turn[rays]), np.cos(turn[rays]), np.zeros(len(rays))], 1)
    lean[rays] = np.stack([(normals * along).sum(1), normals[:, 2], np.maximum(0.05, (normals * out[rays]).sum(1))], 1)
    return depth, colour, lean


def steps(count, low, high):
    return low + (np.arange(count * SMOOTH) + 0.5) / (count * SMOOTH) * (high - low)


# ------------------------------------------------------------ Basket

RIM, DEEP, ROUND = 0.43, 0.25, 0.19


def bake_wall(path):
    points, places, triangles, images = load(path)
    # Its height is y. Here it is z, turned and not mirrored.
    points = points[:, [0, 2, 1]] * [1, -1, 1]
    shared, which = np.unique(np.round(points, 5), axis=0, return_inverse=True)
    which = which.ravel()
    parts = trimesh.graph.connected_component_labels(trimesh.geometry.faces_to_edges(which[triangles]), len(shared))
    # The two handles are the only pieces that stand above the rim.
    tall = {part for part in np.unique(parts[shared[:, 2] > RIM + 0.02])}
    keep = ~np.isin(parts[which[triangles[:, 0]]], list(tall))
    print(f'basket: {len(tall)} handles taken off, {keep.sum()} of {len(keep)} triangles kept')
    scan = Scan(points, places, triangles[keep], images[1])
    _, _, wide, high = WALL
    inner = high - EDGE * 2
    depth, colour, lean = unroll(scan, steps(wide, 0, 2 * np.pi), steps(inner, RIM - 0.008, RIM - DEEP), lambda z: np.stack([0 * z, 0 * z, z], 1), 0.4)
    # Through a gap one sees the far side of the basket. That is dark, and as deep as a gap goes.
    gap = ~(depth > ROUND - 0.03)
    depth = np.where(gap, ROUND - 0.03, depth)
    lean[gap] = [0, 0, 1]
    depth, colour, lean = (shrink(part, inner, wide) for part in (depth, colour, lean))
    depth = depth[..., 0]
    # How far each dot lies behind what is round it: little light gets down there.
    sunk = np.maximum(0, gaussian_filter(depth, 7, mode=('nearest', 'wrap')) + 0.0015 - depth)
    light = np.clip(1.08 - sunk / 0.013, 0.16, 1)
    # Varnished willow becomes dry vine: paler, greyer, with the same darker and lighter strands.
    grey = colour.mean(2, keepdims=True)
    grey = np.where(grey < 1, 120, grey)
    strand = np.clip(0.3 + 0.7 * grey / np.median(grey), 0.55, 1.35)
    colour = np.array([178, 148, 106]) * strand * light[..., None]
    pad = lambda part: np.pad(part, ((EDGE, EDGE), (0, 0), (0, 0)), mode='edge')
    return pad(colour), pad(lean)


# --------------------------------------------------------------- Axe


def in_hand(points):
    """From the scan to the game's hand: +y out past the thumb, the blade toward +z."""
    x, y, z = (points - MIDDLE).T
    return np.stack([-y * SCALE, z * SCALE + LIFT, -x * SCALE], 1)


def bake_axe(path):
    points, places, triangles, images = load(path)
    # Its number is painted on the stone in white, twice. Nothing else there is so bright.
    picture = images[0].astype(np.uint8)
    paint = (picture.min(2) > 118).astype(np.uint8)
    paint[:, 340:] = 0
    paint[:80] = 0
    picture = cv2.inpaint(picture, cv2.dilate(paint, np.ones((7, 7), np.uint8)), 6, cv2.INPAINT_TELEA).astype(float)
    print(f'axe: {paint.sum()} dots of museum paint taken off')
    scan = Scan(points, places, triangles, picture)

    # The handle, unrolled round its own axis, clear of the cord and of the label on its end.
    shaft = scan.mesh.vertices[(scan.mesh.vertices[:, 2] > -112) & (scan.mesh.vertices[:, 2] < 84)]
    bins = np.arange(-112, 85, 14.0)
    middles = np.array([(shaft[(shaft[:, 2] >= a) & (shaft[:, 2] < a + 14)].min(0) + shaft[(shaft[:, 2] >= a) & (shaft[:, 2] < a + 14)].max(0)) / 2 for a in bins[:-1]])
    line = [np.polyfit(middles[:, 2], middles[:, k], 2) for k in (0, 1)]
    _, _, wide, high = HAFT
    _, wood, grain = unroll(scan, steps(wide, 0, 2 * np.pi), steps(high, 82, -110), lambda z: np.stack([np.polyval(line[0], z), np.polyval(line[1], z), z], 1), 40)
    wood, grain = shrink(wood, high, wide), shrink(grain, high, wide)

    # The head, without the crumbs that float round the cord.
    across, _, up = np.moveaxis(scan.mesh.vertices[scan.mesh.faces], 2, 0)
    above = (up > CUT).all(1)
    # A loose end of cord stands off by itself. So small, it would only look like a speck in the air.
    above &= ~((up > 209) & (across < 114)).any(1)
    top = scan.mesh.submesh([above], append=True, repair=False)
    parts = trimesh.graph.connected_component_labels(top.edges, len(top.vertices))
    top.update_faces(parts[top.faces[:, 0]] == np.bincount(parts).argmax())
    top.remove_unreferenced_vertices()
    fine = Scan(in_hand(points), places, triangles, picture)
    heads = {name: bake_head(top, fine, TRIANGLES[name], room) for name, room in (('near', HEAD), ('far', SMALL))}
    return heads, (wood * [1.12, 1.02, 0.88], grain)


def bake_head(top, fine, most, room):
    """Cuts the head down to as few triangles as asked, unwraps it into its room on the sheet, and bakes the scan onto it."""
    corners, faces = fast_simplification.simplify(top.vertices.astype(np.float32), top.faces.astype(np.int32), target_count=most, agg=7)
    low = trimesh.Trimesh(in_hand(corners.astype(float)), faces, process=True)
    left, top_dot, wide, high = room
    atlas = xatlas.Atlas()
    atlas.add_mesh(low.vertices.astype(np.float32), low.faces.astype(np.uint32), low.vertex_normals.astype(np.float32))
    pack = xatlas.PackOptions()
    pack.padding, pack.texels_per_unit, pack.bilinear = 5, 2600 * (wide * high / (HEAD[2] * HEAD[3])) ** 0.5, True
    atlas.generate(pack_options=pack)
    which, faces, uv = atlas[0]
    print(f'axe: {len(faces)} triangles, {len(which)} corners, {atlas.chart_count} pieces on a sheet of {atlas.width} x {atlas.height}')
    vertices, normals = low.vertices[which], low.vertex_normals[which]
    # Laid along its room, and stretched a little if it must be, so that all of the room is used.
    spots = (uv if (atlas.width > atlas.height) == (wide > high) else uv[:, ::-1]) * [wide, high]

    colour, lean = np.zeros((high * SMOOTH, wide * SMOOTH, 3)), np.zeros((high * SMOOTH, wide * SMOOTH, 3))
    known = np.zeros((high * SMOOTH, wide * SMOOTH), bool)
    dots, froms, tos, frames = [], [], [], []
    for face in faces:
        a, b, c = spots[face] * SMOOTH
        x0, y0 = np.floor(np.minimum(np.minimum(a, b), c)).astype(int)
        x1, y1 = np.ceil(np.maximum(np.maximum(a, b), c)).astype(int)
        x, y = np.meshgrid(np.arange(max(0, x0), min(wide * SMOOTH, x1 + 1)), np.arange(max(0, y0), min(high * SMOOTH, y1 + 1)))
        x, y = x.ravel(), y.ravel()
        side, over = b - a, c - a
        area = side[0] * over[1] - side[1] * over[0]
        if abs(area) < 1e-9:
            continue
        px, py = x + 0.5 - a[0], y + 0.5 - a[1]
        s, t = (px * over[1] - py * over[0]) / area, (side[0] * py - side[1] * px) / area
        inside = (s >= -1e-6) & (t >= -1e-6) & (s + t <= 1 + 1e-6)
        x, y, s, t = x[inside], y[inside], s[inside], t[inside]
        p, n = vertices[face], normals[face]
        facing = n[0] + s[:, None] * (n[1] - n[0]) + t[:, None] * (n[2] - n[0])
        facing /= np.linalg.norm(facing, axis=1, keepdims=True)
        across = ((p[1] - p[0]) * over[1] - (p[2] - p[0]) * side[1]) / area
        down = ((p[2] - p[0]) * side[0] - (p[1] - p[0]) * over[0]) / area
        dots.append(np.stack([y, x], 1))
        froms.append(p[0] + s[:, None] * (p[1] - p[0]) + t[:, None] * (p[2] - p[0]))
        tos.append(facing)
        # The game's pictures have v running up, so the second direction does too.
        frames.append(np.broadcast_to(np.stack([across, -down]), (len(x), 2, 3)))
    dots, froms, tos, frames = (np.concatenate(part) for part in (dots, froms, tos, frames))

    reach = 0.012
    rays, where, facing, seen = fine.hit(froms + tos * reach, -tos)
    near = np.linalg.norm(where - froms[rays], axis=1) < reach * 1.6
    rays, where, facing, seen = rays[near], where[near], facing[near], seen[near]
    print(f'axe: {100 * len(rays) / len(froms):.1f}% of the dots found the scan')
    out = tos[rays]
    flat = frames[rays] - (frames[rays] * out[:, None]).sum(2, keepdims=True) * out[:, None]
    flat /= np.linalg.norm(flat, axis=2, keepdims=True)
    at = tuple(dots[rays].T)
    lean[at] = np.stack([(facing * flat[:, 0]).sum(1), (facing * flat[:, 1]).sum(1), np.maximum(0.05, (facing * out).sum(1))], 1)
    # Ground greenstone, darker where hands and sap have been, instead of a beach stone from the coast of Chile.
    bare = np.clip((where[:, 2] - 0.062) / 0.012, 0, 1) * np.clip(1.6 - (seen.max(1) - seen.min(1)) / np.maximum(1, seen.max(1)) / 0.35, 0, 1)
    stone = (seen.mean(1, keepdims=True) * 0.8 + 12) * [0.72, 0.86, 0.7]
    colour[at] = seen * 1.25 * (1 - bare[:, None]) + stone * bare[:, None]
    known[at] = True
    colour, lean = (shrink(fill(part, known), high, wide) for part in (colour, lean))
    places = (spots + [left, top_dot]) / [WIDTH, HEIGHT] * [1, -1] + [0, 1]
    whole = lambda values, scale: np.round(values * scale).astype(int).ravel().tolist()
    # Tenths of a millimetre, hundredths, and ten-thousandths of the sheet.
    shape = {'position': whole(vertices, 1e4), 'normal': whole(normals, 100), 'uv': whole(places, 1e4), 'index': faces.ravel().tolist()}
    return (colour, lean), shape


# -------------------------------------------------------------- Sheet


def main(axe, basket):
    colours, leans = np.full((HEIGHT, WIDTH, 3), 90.0), np.tile([0.0, 0.0, 1.0], (HEIGHT, WIDTH, 1))
    heads, haft = bake_axe(axe)
    for (left, top, wide, high), (colour, lean) in ((WALL, bake_wall(basket)), (HEAD, heads['near'][0]), (SMALL, heads['far'][0]), (HAFT, haft)):
        colours[top:top + high, left:left + wide] = colour
        leans[top:top + high, left:left + wide] = lean
    leans /= np.linalg.norm(leans, axis=2, keepdims=True)
    Image.fromarray(np.clip(colours, 0, 255).round().astype(np.uint8)).save('src/assets/tex/gear_albedo.webp', quality=76, method=6)
    half = leans.reshape(HEIGHT // 2, 2, WIDTH // 2, 2, 3).mean((1, 3))
    half /= np.linalg.norm(half, axis=2, keepdims=True)
    Image.fromarray(((half * 0.5 + 0.5) * 255).round().astype(np.uint8)).save('src/assets/tex/gear_normal.webp', quality=78, method=6)

    with open('src/assets/models/axe.json', 'w') as file:
        json.dump({name: shape for name, (_, shape) in heads.items()}, file, separators=(',', ':'))
        file.write('\n')


main(*sys.argv[1:3])
