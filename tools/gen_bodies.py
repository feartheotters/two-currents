"""
Generates a realistic, rigged body with MPFB2 and exports it as a GLB.

    blender --background --python tools/gen_bodies.py -- --variant masc --assets /path/to/system_assets

Pinned: Blender 4.5 LTS, MPFB 2.0.18, MakeHuman system assets (CC0).
See tools/README.md for downloads and checksums.

Every body is built with a fitted cotton underlayer as part of the mesh. MPFB's anatomical
helper geometry is removed, and there is no option that turns the underlayer off.
"""

import os
import sys

import bpy
import numpy as np
from mathutils import Vector

sys.path.insert(0, os.path.dirname(__file__))
from blender_common import BODIES_DIR, MPFB_VERSION, RENAME, check_blender, empty_scene, export_glb, parse, select_only, triangles  # noqa: E402

RACE = {"asian": 0.6, "caucasian": 0.1, "african": 0.3}

PARTS = [
    ("Eyes", "eyes/low-poly/low-poly.mhclo"),
    ("Eyelashes", "eyelashes/eyelashes02/eyelashes02.mhclo"),
    ("Teeth", "teeth/teeth_base/teeth_base.mhclo"),
]

# Face shapes the game blends to tell people apart. Target names are MPFB's, with weights.
# Only the front of the face moves (see face_mask), so every hairstyle still fits.
FACES = {
    "broad": {
        "head/head-square": 0.7, "nose/nose-scale-horiz-incr": 0.8, "nose/nose-flaring-incr": 0.5, "chin/chin-width-incr": 0.7,
        "mouth/mouth-scale-horiz-incr": 0.6, "cheek/l-cheek-bones-incr": 0.6, "cheek/r-cheek-bones-incr": 0.6, "mouth/mouth-lowerlip-volume-incr": 0.5,
    },
    "narrow": {
        "head/head-scale-horiz-decr": 0.5, "nose/nose-hump-incr": 0.6, "nose/nose-scale-vert-incr": 0.6, "nose/nose-width2-decr": 0.5, "chin/chin-height-incr": 0.3,
        "chin/chin-triangle": 0.35, "mouth/mouth-upperlip-volume-decr": 0.4, "eyebrows/eyebrows-angle-up": 0.7, "mouth/mouth-scale-horiz-decr": 0.4,
    },
    "old": {
        "head/head-age-incr": 1.0, "eyes/l-eye-bag-incr": 0.8, "eyes/r-eye-bag-incr": 0.8, "mouth/mouth-laugh-lines-in": 0.7, "cheek/l-cheek-volume-decr": 0.7,
        "cheek/r-cheek-volume-decr": 0.7, "eyes/l-eye-eyefold-down": 0.5, "eyes/r-eye-eyefold-down": 0.5, "mouth/mouth-angles-down": 0.3, "forehead/forehead-temple-decr": 0.5,
    },
}

# What a face does. The game moves these from moment to moment, on top of the face shapes.
# The mouth shapes are at the strength of talking, not shouting: at full strength the gums come through the chin.
UNIT = "expression/units/asian/"
EXPRESSIONS = {
    "blink": {UNIT + "eye-left-closure": 1.0, UNIT + "eye-right-closure": 1.0},
    "open": {UNIT + "mouth-open": 0.45},
    "round": {UNIT + "mouth-pursing": 0.75},
    "smile": {UNIT + "mouth-corner-puller": 0.55},
}

SHAPES = [*FACES, *EXPRESSIONS]

HAIR = {
    "long": "hair/long01/long01.mhclo",
    "bun": "hair/ponytail01/ponytail01.mhclo",  # the tail is replaced by a coil, see make_bun
    "cropped": "hair/short04/short04.mhclo",
}

# The game's two bodies. MPFB macro sliders run from 0 to 1. Age 0.5 is a 25-year-old adult; never go lower.
VARIANTS = {
    "masc": {
        "height_m": 1.75,
        "macro": {"gender": 1.0, "age": 0.5, "muscle": 0.78, "weight": 0.42, "proportions": 0.72, "height": 0.5, "cupsize": 0.5, "firmness": 0.5, "race": RACE},
        "skin": "skins/young_asian_male/young_asian_male.mhmat",
        "old_skin": "skins/old_asian_male/old_asian_male.mhmat",
        "parts": [*PARTS, ("Eyebrows", "eyebrows/eyebrow001/eyebrow001.mhclo")],
        "hair": {**HAIR, "short": "hair/short02/short02.mhclo"},
        "top": False,
    },
    "fem": {
        "height_m": 1.64,
        "macro": {"gender": 0.0, "age": 0.5, "muscle": 0.66, "weight": 0.45, "proportions": 0.66, "height": 0.5, "cupsize": 0.42, "firmness": 0.7, "race": RACE},
        "skin": "skins/young_asian_female/young_asian_female.mhmat",
        "old_skin": "skins/old_asian_female/old_asian_female.mhmat",
        "parts": [*PARTS, ("Eyebrows", "eyebrows/eyebrow010/eyebrow010.mhclo")],
        "hair": HAIR,
        "detail": {"breast/nipple-point-decr": 1.0, "breast/nipple-size-decr": 1.0, "eyebrows/eyebrows-angle-up": 0.7, "mouth/mouth-angles-up": 0.35},
        "top": True,
    },
}

SKIN_SIZE = 2048
PART_SIZE = 512


def arguments(parser):
    parser.add_argument("--variant", choices=sorted(VARIANTS), required=True)
    parser.add_argument("--assets", default=os.environ.get("MPFB_ASSETS", ""), help="folder with the unpacked MakeHuman system assets")
    parser.add_argument("--out", default=BODIES_DIR)


def load_mpfb():
    """Enables MPFB and returns the services this script uses. Fails loudly on another version."""
    import addon_utils
    import tomllib

    module = "bl_ext.user_default.mpfb"
    if not addon_utils.enable(module, default_set=False):
        raise SystemExit("MPFB is not installed. See tools/README.md.")
    package = sys.modules[module]
    with open(os.path.join(os.path.dirname(package.__file__), "blender_manifest.toml"), "rb") as handle:
        version = tomllib.load(handle)["version"]
    if version != MPFB_VERSION:
        raise SystemExit(f"Pinned to MPFB {MPFB_VERSION}, found {version}.")
    from bl_ext.user_default.mpfb.services.humanservice import HumanService
    from bl_ext.user_default.mpfb.services.targetservice import TargetService

    return HumanService, TargetService, os.path.join(os.path.dirname(package.__file__), "data", "targets")


# ----------------------------------------------------------------- body ----

def body_height(mesh_object):
    group = mesh_object.vertex_groups["body"].index
    depsgraph = bpy.context.evaluated_depsgraph_get()
    shaped = mesh_object.evaluated_get(depsgraph).data
    heights = [v.co.z for v, base in zip(shaped.vertices, mesh_object.data.vertices) if any(g.group == group for g in base.groups)]
    return max(heights) - min(heights)


def create(services, macro, targets):
    """A human from the macro sliders, with single targets added on top."""
    human_service, target_service, folder = services
    human = human_service.create_human(mask_helpers=False, detailed_helpers=True, extra_vertex_groups=True, feet_on_ground=True, scale=0.1, macro_detail_dict=macro)
    for name, weight in targets.items():
        path = os.path.join(folder, f"{name}.target.gz")
        if not os.path.isfile(path):
            raise SystemExit(f"MPFB has no target called {name}")
        target_service.load_target(human, path, weight=weight, name=name.split("/")[-1])
    return human


def make_human(services, spec):
    """Creates the base human, then nudges the height slider until it stands the right height. Returns it and the sliders used."""
    low, high = 0.0, 1.0
    basemesh = None
    for _ in range(9):
        if basemesh:
            bpy.data.objects.remove(basemesh, do_unlink=True)
        macro = dict(spec["macro"], height=(low + high) / 2)
        basemesh = create(services, macro, spec.get("detail", {}))
        height = body_height(basemesh)
        if abs(height - spec["height_m"]) < 0.002:
            break
        low, high = (macro["height"], high) if height < spec["height_m"] else (low, macro["height"])
    print(f"[tools] height {height:.3f} m, height slider {macro['height']:.3f}")
    return basemesh, macro


# ---------------------------------------------------------------- faces ----

def coordinates(obj):
    data = np.empty(len(obj.data.vertices) * 3, dtype=np.float32)
    obj.data.vertices.foreach_get("co", data)
    return data.reshape(-1, 3)


def smooth(low, high, value):
    t = np.clip((value - low) / (high - low), 0, 1)
    return t * t * (3 - 2 * t)


def face_mask(points, eyes):
    """1 on the front of the face, fading to 0 at the ears, the hairline and the throat. Faces look along -Y."""
    front = float(np.percentile(eyes[:, 1], 2))
    level = float(eyes[:, 2].mean())
    return smooth(-0.105, -0.06, front - points[:, 1]) * smooth(0.075, 0.045, points[:, 2] - level) * smooth(-0.155, -0.125, points[:, 2] - level)


def store_faces(services, args, macro, basemesh, parts):
    """Rebuilds the person once per face shape and keeps how far each point moved, as attributes that survive joining."""
    human_service, target_service, _ = services
    spec = VARIANTS[args.variant]
    base = {"body": coordinates(basemesh), **{kind: coordinates(part) for kind, part in parts.items()}}
    for face, targets in {**FACES, **EXPRESSIONS}.items():
        other = create(services, macro, {**spec.get("detail", {}), **targets})
        fitted = {kind: human_service.add_mhclo_asset(os.path.join(args.assets, path), other, asset_type=kind, subdiv_levels=0, material_type="MAKESKIN") for kind, path in spec["parts"]}
        target_service.bake_targets(other)
        for kind, obj in {"body": basemesh, **parts}.items():
            moved = coordinates(other if kind == "body" else fitted[kind]) - base[kind]
            if face in FACES:
                moved *= face_mask(base[kind], base["Eyes"])[:, None]
            attribute = obj.data.attributes.new(f"face_{face}", "FLOAT_VECTOR", "POINT")
            attribute.data.foreach_set("vector", moved.ravel())
            if kind == "body":
                print(f"[tools] face {face}: {int((np.abs(moved).max(1) > 1e-4).sum())} points move, at most {np.linalg.norm(moved, axis=1).max() * 1000:.1f} mm")
        for obj in [*fitted.values(), other]:
            bpy.data.objects.remove(obj, do_unlink=True)


def faces_to_shape_keys(mesh_object):
    mesh_object.shape_key_add(name="Basis", from_mix=False)
    base = coordinates(mesh_object)
    for face in SHAPES:
        attribute = mesh_object.data.attributes[f"face_{face}"]
        moved = np.empty(len(base) * 3, dtype=np.float32)
        attribute.data.foreach_get("vector", moved)
        key = mesh_object.shape_key_add(name=face, from_mix=False)
        key.data.foreach_set("co", (base + moved.reshape(-1, 3)).ravel())
    for face in SHAPES:
        mesh_object.data.attributes.remove(mesh_object.data.attributes[f"face_{face}"])


# ----------------------------------------------------------------- hair ----

def make_bun(hair):
    """Takes the tail off the ponytail and puts a coil where it was tied."""
    import bmesh

    mesh = bmesh.new()
    mesh.from_mesh(hair.data)
    mesh.verts.ensure_lookup_table()
    seen, islands = set(), []
    for start in mesh.verts:
        if start in seen:
            continue
        stack, island = [start], []
        seen.add(start)
        while stack:
            vertex = stack.pop()
            island.append(vertex)
            for edge in vertex.link_edges:
                other = edge.other_vert(vertex)
                if other not in seen:
                    seen.add(other)
                    stack.append(other)
        islands.append(island)
    width = lambda island: max(v.co.x for v in island) - min(v.co.x for v in island)  # noqa: E731
    cap = max(islands, key=width)
    low = min(v.co.z for v in cap)
    tail = [island for island in islands if min(v.co.z for v in island) < low - 0.05]
    if not tail:
        raise SystemExit("The ponytail has no tail to replace.")
    main = sorted(max(tail, key=len), key=lambda v: -v.co.z)[:12]
    knot = np.mean([v.co for v in main], axis=0)
    bmesh.ops.delete(mesh, geom=[v for island in tail for v in island], context="VERTS")

    uv = mesh.loops.layers.uv.active
    weights = mesh.verts.layers.deform.active
    head = hair.vertex_groups["Head"].index if "Head" in hair.vertex_groups else hair.vertex_groups["head"].index
    rows, columns, radius = 12, 20, 0.038
    grid = []
    for row in range(rows + 1):
        polar = np.pi * row / rows
        line = []
        for column in range(columns):
            turn = 2 * np.pi * column / columns
            coil = 1 + 0.075 * np.sin(3 * turn + 5 * polar)
            size = radius * coil
            vertex = mesh.verts.new((size * np.sin(polar) * np.cos(turn), knot[1] + radius * 0.35 - size * 0.8 * np.cos(polar), knot[2] + size * np.sin(polar) * np.sin(turn)))
            vertex[weights][head] = 1.0
            line.append(vertex)
        grid.append(line)
    for row in range(rows):
        for column in range(columns):
            following = (column + 1) % columns
            face = mesh.faces.new((grid[row][column], grid[row + 1][column], grid[row + 1][following], grid[row][following]))
            for loop, (du, dv) in zip(face.loops, ((column, row), (column, row + 1), (column + 1, row + 1), (column + 1, row))):
                loop[uv].uv = (BUN_PATCH[0] + BUN_PATCH[2] * du / columns, BUN_PATCH[1] + BUN_PATCH[3] * dv / rows)
    mesh.normal_update()
    mesh.to_mesh(hair.data)
    mesh.free()
    print(f"[tools] bun: {len(tail)} tail strands removed, coil at {np.round(knot, 3)}")


def trim_teeth(teeth):
    """Keeps the front faces of the front teeth. Nothing else is ever seen, and the full set is as heavy as a crowd body."""
    import bmesh

    mesh = bmesh.new()
    mesh.from_mesh(teeth.data)
    mesh.normal_update()
    front = min(vertex.co.y for vertex in mesh.verts)
    hidden = [face for face in mesh.faces if face.calc_center_median().y > front + 0.017 or face.normal.y > 0.1]
    bmesh.ops.delete(mesh, geom=hidden, context="FACES")
    mesh.to_mesh(teeth.data)
    mesh.free()


def trim_long(hair, armature):
    """Ends the long hair above the waist and holds it a little off the back, so it hangs over clothes and not inside them."""
    shoulder = armature.data.bones["upperarm_l"].head_local.z
    for vertex in hair.data.vertices:
        below = shoulder - vertex.co.z
        if below > 0:
            vertex.co.z = shoulder - below * 0.76
            vertex.co.y += 0.018 * min(1.0, below / 0.15)


# A streaky, fully solid part of the ponytail's texture, for the coil: u, v, width, height.
BUN_PATCH = (0.13, 0.62, 0.16, 0.16)


def strip_helpers(basemesh):
    """Deletes everything outside the visible body: joint markers, clothes helpers, anatomical helpers."""
    for modifier in list(basemesh.modifiers):
        if modifier.type == "MASK":
            basemesh.modifiers.remove(modifier)
    keep = basemesh.vertex_groups["body"].index
    for vertex in basemesh.data.vertices:
        vertex.select = not any(g.group == keep and g.weight > 0 for g in vertex.groups)
    select_only(basemesh)
    bpy.context.tool_settings.mesh_select_mode = (True, False, False)
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.delete(type="VERT")
    bpy.ops.object.mode_set(mode="OBJECT")


def prune_groups(mesh_object, armature):
    bones = {bone.name for bone in armature.data.bones}
    for group in list(mesh_object.vertex_groups):
        if group.name not in bones:
            mesh_object.vertex_groups.remove(group)


def cloth_material(name):
    material = bpy.data.materials.new(name)
    material.use_nodes = True
    shader = material.node_tree.nodes["Principled BSDF"]
    shader.inputs["Base Color"].default_value = (0.52, 0.44, 0.31, 1)
    shader.inputs["Roughness"].default_value = 0.95
    return material


def cut_along(basemesh, planes, near):
    """Splits the faces a plane crosses, so cloth can end in a straight edge. `near` limits where each cut reaches."""
    import bmesh

    mesh = bmesh.new()
    mesh.from_mesh(basemesh.data)
    for point, normal in planes:
        faces = [face for face in mesh.faces if near(face.calc_center_median(), point, normal)]
        geometry = [*faces, *{edge for face in faces for edge in face.edges}, *{vertex for face in faces for vertex in face.verts}]
        bmesh.ops.bisect_plane(mesh, geom=geometry, plane_co=point, plane_no=normal, dist=1e-5)
    mesh.to_mesh(basemesh.data)
    mesh.free()


def broad_facing(mesh, order, reach):
    """Which way the body faces round each point, not at it, so small steep details do not count. Also each point's share of area."""
    index = {i: k for k, i in enumerate(order)}
    area = np.zeros(len(order))
    for polygon in mesh.polygons:
        if all(i in index for i in polygon.vertices):
            for i in polygon.vertices:
                area[index[i]] += polygon.area / len(polygon.vertices)
    at = np.array([mesh.vertices[i].co for i in order])
    normal = np.array([mesh.vertices[i].normal for i in order])
    share = np.exp(-((at[:, None] - at[None]) ** 2).sum(-1) / (2 * reach * reach)) * area
    facing = (share[..., None] * normal[None]).sum(1)
    return facing / np.linalg.norm(facing, axis=1)[:, None], area


def drape(mesh, points, outline, reach):
    """
    Lays cloth over the front and back as one smooth surface: each point's depth becomes the average depth around it,
    weighted by area so that finely modelled spots count no more than plain ones. Edges stay where they are.
    """
    order = sorted(points)
    at = np.array([mesh.vertices[i].co for i in order])
    edge = np.array([mesh.vertices[i].co for i in outline])
    facing, area = broad_facing(mesh, order, reach)
    facing = facing[:, 1]
    for front in (True, False):
        side = np.where((facing < 0) == front)[0]
        flat = (at[side][:, None, 0] - at[None, side, 0]) ** 2 + (at[side][:, None, 2] - at[None, side, 2]) ** 2
        weight = area[side] * np.exp(-flat / (2 * reach * reach))
        depth = (weight * at[side, 1]).sum(1) / weight.sum(1)
        inner = smooth(0.0, 0.03, np.sqrt(((at[side][:, None] - edge[None]) ** 2).sum(-1).min(1)))
        square = smooth(0.35, 0.75, np.abs(facing[side]))
        for k, target, share in zip(side, depth, inner * square):
            mesh.vertices[order[k]].co.y += (target - at[k, 1]) * share


def cover(basemesh, name, inside, rounds, lift, least, reach=0.0):
    """
    Turns the skin inside a region into cloth: evened out so it spans the body instead of tracing it, then lifted
    off the skin. Refuses to go on if the region is not there.
    """
    mesh = basemesh.data
    mesh.materials.append(cloth_material(name))
    slot = len(mesh.materials) - 1
    faces = [p for p in mesh.polygons if all(inside(mesh.vertices[i]) for i in p.vertices)]
    if len(faces) < least:
        raise SystemExit(f"{name} did not find its place on the body ({len(faces)} faces). Refusing to export.")
    for polygon in faces:
        polygon.material_index = slot
    points = {i for p in faces for i in p.vertices}
    near = {i: set() for i in points}
    for polygon in faces:
        ring = list(polygon.vertices)
        for k, i in enumerate(ring):
            near[i].update((ring[k - 1], ring[(k + 1) % len(ring)]))
    outline = {i for p in mesh.polygons if p.material_index != slot for i in p.vertices} & points
    def relax(times, along=None):
        """Evens out the spacing of the mesh. Outline points stay put. With `along`, points only slide over the surface."""
        for _ in range(times):
            moved = {i: sum((mesh.vertices[j].co for j in near[i]), mesh.vertices[i].co * 0) / len(near[i]) for i in points - outline}
            for i, target in moved.items():
                step = (target - mesh.vertices[i].co) * 0.7
                if along:
                    step -= along[i] * step.dot(along[i])
                mesh.vertices[i].co += step
        mesh.update()

    normals = {i: mesh.vertices[i].normal.copy() for i in outline}
    if reach:
        # Fine detail folds over itself when pressed flat, so spread it out first.
        order = sorted(points)
        relax(40, dict(zip(order, map(Vector, broad_facing(mesh, order, reach)[0]))))
        drape(mesh, points, outline, reach)
    relax(rounds)
    normals.update({i: mesh.vertices[i].normal.copy() for i in points - outline})
    for i in points:
        mesh.vertices[i].co += normals[i] * lift
    print(f"[tools] {name}: {len(faces)} faces")


def add_underlayer(basemesh, armature, top):
    """Builds the cotton underlayer into the mesh: a brief on every body, and a breast band where `top` is set."""
    bones = armature.data.bones
    hip = bones["thigh_l"].head_local
    waist = bones["spine_01"].head_local.z
    brief_top = hip.z + (waist - hip.z) * 0.75 + 0.02
    hem = hip.z - 0.115
    slack = 1e-4
    # The leg opening rises toward the outside of the thigh.
    slope = 0.55
    tilt = lambda side: ((side * 0.06, 0, hem), (-side * slope, 0, 1))  # noqa: E731
    close = lambda centre, point, normal: abs(sum((c - p) * n for c, p, n in zip(centre, point, normal))) < 0.05  # noqa: E731
    hips = lambda centre, point, normal: close(centre, point, normal) and abs(centre.x) < 0.26 and point[0] * centre.x >= 0  # noqa: E731
    cut_along(basemesh, [((0, 0, brief_top), (0, 0, 1)), ((0, 0, hem), (0, 0, 1)), tilt(1), tilt(-1)], hips)

    def brief(vertex):
        point = vertex.co
        return hem + max(0.0, abs(point.x) - 0.06) * slope - slack <= point.z <= brief_top + slack and abs(point.x) < 0.26

    cover(basemesh, "underlayer", brief, 6, 0.007, 150)
    if not top:
        return
    shoulder = bones["upperarm_l"].head_local
    arms = {basemesh.vertex_groups[name].index for name in ("upperarm_l", "upperarm_r", "lowerarm_l", "lowerarm_r", "clavicle_l", "clavicle_r") if name in basemesh.vertex_groups}
    span = shoulder.z - hip.z
    top_edge, low_edge = shoulder.z - span * 0.085, shoulder.z - span * 0.44
    chest = lambda centre, point, normal: close(centre, point, normal) and abs(centre.x) < abs(shoulder.x) * 1.05  # noqa: E731
    cut_along(basemesh, [((0, 0, top_edge), (0, 0, 1)), ((0, 0, low_edge), (0, 0, 1))], chest)

    def band(vertex):
        point = vertex.co
        held = sum(g.weight for g in vertex.groups if g.group in arms)
        return low_edge - slack <= point.z <= top_edge + slack and abs(point.x) < abs(shoulder.x) * 1.02 and held < 0.5

    cover(basemesh, "underlayer_top", band, 10, 0.009, 150, reach=0.026)


# ------------------------------------------------------------- materials ----

def pixels_of(image):
    data = np.empty(image.size[0] * image.size[1] * 4, dtype=np.float32)
    image.pixels.foreach_get(data)
    return data.reshape(image.size[1], image.size[0], 4)


def new_image(name, rgb, colour, alpha=None):
    height, width = rgb.shape[:2]
    image = bpy.data.images.new(name, width, height, alpha=alpha is not None)
    image.colorspace_settings.name = "sRGB" if colour else "Non-Color"
    data = np.ones((height, width, 4), dtype=np.float32)
    data[..., :3] = np.clip(rgb, 0, 1)
    if alpha is not None:
        data[..., 3] = np.clip(alpha, 0, 1)
    image.pixels.foreach_set(data.ravel())
    image.update()
    image.pack()
    return image


def blur(field, radius):
    """Three wrapped box blurs, close to a gaussian."""
    size = 2 * radius + 1
    for _ in range(3):
        for axis in (0, 1):
            total = np.cumsum(np.concatenate([np.take(field, range(-radius - 1, 0), axis=axis), field, np.take(field, range(radius), axis=axis)], axis=axis), axis=axis, dtype=np.float64)
            field = ((np.take(total, range(size, total.shape[axis]), axis=axis) - np.take(total, range(total.shape[axis] - size), axis=axis)) / size).astype(np.float32)
    return field


def resized(image, size):
    copy = image.copy()
    copy.scale(size, size)
    return copy


def skin_maps(diffuse):
    """
    Detail maps from the skin photograph. Small dark marks (pores, creases) are read as dips.
    Returns a tangent-space normal map, and a packed map: R cavity, G roughness, B metalness (0).
    """
    colour = pixels_of(diffuse)[..., :3]
    luma = colour @ np.array([0.3, 0.6, 0.1], dtype=np.float32)
    fine = luma - blur(luma, 4)
    broad = luma - blur(luma, 24)
    noise = np.random.default_rng(1300).normal(0, 1, luma.shape).astype(np.float32)
    pores = blur(noise, 1) - blur(noise, 3)
    pores *= 0.0045 / max(1e-6, float(pores.std()))
    relief = np.clip(fine, -0.06, 0.05) + 0.45 * np.clip(broad, -0.1, 0.08) + pores
    dx = (np.roll(relief, -1, 1) - np.roll(relief, 1, 1)) * 9
    dy = (np.roll(relief, -1, 0) - np.roll(relief, 1, 0)) * 9
    length = np.sqrt(dx * dx + dy * dy + 1)
    normal = np.stack([-dx / length, -dy / length, 1 / length], -1) * 0.5 + 0.5
    cavity = np.clip(1 + 5 * np.minimum(fine, 0) + 2.2 * np.minimum(broad, 0), 0.35, 1)
    roughness = np.clip(0.56 - 2.4 * fine - 0.5 * broad + 10 * np.minimum(pores, 0) * -1, 0.36, 0.86)
    packed = np.stack([cavity, roughness, np.zeros_like(cavity)], -1)
    return new_image("skin_normal", normal, colour=False), new_image("skin_arm", packed, colour=False)


def diffuse_of(material):
    """The colour image of whatever node setup MPFB made."""
    trees = [material.node_tree]
    for tree in trees:
        for node in tree.nodes:
            if node.type == "TEX_IMAGE" and node.image and node.image.size[0] > 0 and "norm" not in node.image.name.lower():
                return node.image
            if node.type == "GROUP" and node.node_tree:
                trees.append(node.node_tree)
    return None


def plain_material(name, image, roughness, normal=None, packed=None, cutout=False):
    """A plain Principled material, which is what the glTF exporter understands."""
    material = bpy.data.materials.new(name)
    material.use_nodes = True
    nodes, links = material.node_tree.nodes, material.node_tree.links
    shader = nodes["Principled BSDF"]
    shader.inputs["Roughness"].default_value = roughness

    def texture(source):
        node = nodes.new("ShaderNodeTexImage")
        node.image = source
        return node

    if image:
        node = texture(image)
        links.new(node.outputs["Color"], shader.inputs["Base Color"])
        if cutout:
            links.new(node.outputs["Alpha"], shader.inputs["Alpha"])
    if normal:
        bump = nodes.new("ShaderNodeNormalMap")
        links.new(texture(normal).outputs["Color"], bump.inputs["Color"])
        links.new(bump.outputs["Normal"], shader.inputs["Normal"])
    if packed:
        split = nodes.new("ShaderNodeSeparateColor")
        links.new(texture(packed).outputs["Color"], split.inputs["Color"])
        links.new(split.outputs["Green"], shader.inputs["Roughness"])
        links.new(split.outputs["Blue"], shader.inputs["Metallic"])
    return material


# ----------------------------------------------------------------- main ----

def main():
    args = parse(arguments)
    check_blender()
    if not os.path.isdir(os.path.join(args.assets, "skins")):
        raise SystemExit("--assets must point at the unpacked MakeHuman system assets (it has a skins/ folder).")
    empty_scene()
    services = load_mpfb()
    human_service, target_service, _ = services
    spec = VARIANTS[args.variant]

    basemesh, macro = make_human(services, spec)
    human_service.set_character_skin(os.path.join(args.assets, spec["old_skin"]), basemesh, skin_type="MAKESKIN", material_instances=False)
    old = resized(diffuse_of(basemesh.data.materials[0]), SKIN_SIZE)
    human_service.set_character_skin(os.path.join(args.assets, spec["skin"]), basemesh, skin_type="MAKESKIN", material_instances=False)
    armature = human_service.add_builtin_rig(basemesh, "game_engine", import_weights=True)
    fit = lambda kind, path: human_service.add_mhclo_asset(os.path.join(args.assets, path), basemesh, asset_type=kind, subdiv_levels=0, material_type="MAKESKIN")  # noqa: E731
    parts = {kind: fit(kind, path) for kind, path in spec["parts"]}
    hair = {f"hair_{style}": fit("Hair", path) for style, path in spec["hair"].items()}
    target_service.bake_targets(basemesh)
    store_faces(services, args, macro, basemesh, parts)
    trim_teeth(parts["Teeth"])
    make_bun(hair["hair_bun"])
    trim_long(hair["hair_long"], armature)
    parts.update(hair)
    strip_helpers(basemesh)

    for old_name, new in RENAME.items():
        armature.data.bones[old_name].name = new
    armature.name = args.variant
    for mesh_object in [basemesh, *parts.values()]:
        prune_groups(mesh_object, armature)

    diffuse = resized(diffuse_of(basemesh.data.materials[0]), SKIN_SIZE)
    normal, packed = skin_maps(diffuse)
    skin = plain_material("skin", new_image("skin_albedo", pixels_of(diffuse)[..., :3], colour=True), 0.55, normal, packed)
    os.makedirs(args.out, exist_ok=True)
    for name, image in zip(("albedo", "normal"), (new_image("old_albedo", pixels_of(old)[..., :3], colour=True), skin_maps(old)[0])):
        image.filepath_raw = os.path.join(args.out, f"{args.variant}_old_{name}.png")
        image.file_format = "PNG"
        image.save()
    basemesh.data.materials.clear()
    basemesh.data.materials.append(skin)
    for polygon in basemesh.data.polygons:
        polygon.material_index = 0
        polygon.use_smooth = True
    add_underlayer(basemesh, armature, spec["top"])

    for kind, part in parts.items():
        source = diffuse_of(part.data.materials[0])
        size = PART_SIZE * 2 if kind.startswith("hair_") else PART_SIZE
        small = pixels_of(resized(source, size))
        cutout = kind not in ("Eyes", "Teeth")
        image = new_image(f"{kind.lower()}_albedo", small[..., :3], colour=True, alpha=small[..., 3] if cutout else None)
        part.data.materials.clear()
        part.data.materials.append(plain_material(kind.lower(), image, 0.12 if kind == "Eyes" else 0.6, cutout=cutout))
        for modifier in [m for m in part.modifiers if m.type != "ARMATURE"]:
            part.modifiers.remove(modifier)
        for polygon in part.data.polygons:
            polygon.use_smooth = True

    counts = {"body": triangles(basemesh), **{kind.lower(): triangles(part) for kind, part in parts.items()}}
    # One mesh, one skeleton; each material becomes its own primitive.
    select_only(basemesh, *parts.values())
    bpy.ops.object.join()
    basemesh.name = basemesh.data.name = f"{args.variant}_body"
    for modifier in [m for m in basemesh.modifiers if m.type != "ARMATURE"]:
        basemesh.modifiers.remove(modifier)
    faces_to_shape_keys(basemesh)
    print(f"[tools] triangles {counts} total {triangles(basemesh)}, bones {len(armature.data.bones)}")
    export_glb(os.path.join(args.out, f"{args.variant}.glb"), [armature, basemesh], morphs=True)


main()
