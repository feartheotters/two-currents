"""
Generates a realistic, rigged body with MPFB2 and exports it as a GLB.

    blender --background --python tools/gen_bodies.py -- --variant spike_male --assets /path/to/system_assets

Pinned: Blender 4.5 LTS, MPFB 2.0.18, MakeHuman system assets (CC0).
See tools/README.md for downloads and checksums.

Every body is built with a fitted cotton underlayer as part of the mesh. MPFB's anatomical
helper geometry is removed, and there is no option that turns the underlayer off.
"""

import os
import sys

import bpy
import numpy as np

sys.path.insert(0, os.path.dirname(__file__))
from blender_common import BODIES_DIR, MPFB_VERSION, RENAME, check_blender, empty_scene, export_glb, parse, select_only, triangles  # noqa: E402

YOUNG_MAN = {
    "height_m": 1.75,
    # MPFB macro sliders, 0 to 1. Age 0.5 is a 25-year-old adult.
    "macro": {"gender": 1.0, "age": 0.5, "muscle": 0.78, "weight": 0.42, "proportions": 0.72, "height": 0.5, "cupsize": 0.5, "firmness": 0.5,
              "race": {"asian": 0.6, "caucasian": 0.1, "african": 0.3}},
    "skin": "skins/young_asian_male/young_asian_male.mhmat",
    "parts": [
        ("Eyes", "eyes/low-poly/low-poly.mhclo"),
        ("Eyebrows", "eyebrows/eyebrow001/eyebrow001.mhclo"),
        ("Eyelashes", "eyelashes/eyelashes02/eyelashes02.mhclo"),
        ("Hair", "hair/short02/short02.mhclo"),
    ],
}

VARIANTS = {
    # The comparison stage's body.
    "spike_male": YOUNG_MAN,
    # The game's realistic masculine body. Kaue uses it.
    "real_masc": YOUNG_MAN,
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

    return HumanService, TargetService


# ----------------------------------------------------------------- body ----

def body_height(mesh_object):
    group = mesh_object.vertex_groups["body"].index
    depsgraph = bpy.context.evaluated_depsgraph_get()
    shaped = mesh_object.evaluated_get(depsgraph).data
    heights = [v.co.z for v, base in zip(shaped.vertices, mesh_object.data.vertices) if any(g.group == group for g in base.groups)]
    return max(heights) - min(heights)


def make_human(human_service, spec):
    """Creates the base human, then nudges the height slider until it stands the right height."""
    low, high = 0.0, 1.0
    basemesh = None
    for _ in range(9):
        if basemesh:
            bpy.data.objects.remove(basemesh, do_unlink=True)
        macro = dict(spec["macro"], height=(low + high) / 2)
        basemesh = human_service.create_human(mask_helpers=False, detailed_helpers=True, extra_vertex_groups=True, feet_on_ground=True, scale=0.1, macro_detail_dict=macro)
        height = body_height(basemesh)
        if abs(height - spec["height_m"]) < 0.002:
            break
        low, high = (macro["height"], high) if height < spec["height_m"] else (low, macro["height"])
    print(f"[tools] height {height:.3f} m, height slider {macro['height']:.3f}")
    return basemesh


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


def add_underlayer(basemesh, armature):
    """Turns the skin round the hips into a fitted cotton brief, standing slightly off the body."""
    hip = armature.data.bones["thigh_l"].head_local
    waist = armature.data.bones["spine_01"].head_local.z
    top = hip.z + (waist - hip.z) * 0.75 + 0.02
    material = bpy.data.materials.new("underlayer")
    material.use_nodes = True
    shader = material.node_tree.nodes["Principled BSDF"]
    shader.inputs["Base Color"].default_value = (0.52, 0.44, 0.31, 1)
    shader.inputs["Roughness"].default_value = 0.95
    basemesh.data.materials.append(material)
    slot = len(basemesh.data.materials) - 1

    def covered(point):
        # The leg opening rises toward the outside of the thigh.
        hem = hip.z - 0.115 + max(0.0, abs(point.x) - 0.06) * 0.55
        return hem <= point.z <= top and abs(point.x) < 0.26

    faces = [p for p in basemesh.data.polygons if all(covered(basemesh.data.vertices[i].co) for i in p.vertices)]
    normals = {i: basemesh.data.vertices[i].normal.copy() for p in faces for i in p.vertices}
    for polygon in faces:
        polygon.material_index = slot
    for index, normal in normals.items():
        basemesh.data.vertices[index].co += normal * 0.006
    if len(faces) < 150:
        raise SystemExit("The underlayer did not find the hips. Refusing to export.")
    print(f"[tools] underlayer: {len(faces)} faces")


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
    human_service, target_service = load_mpfb()
    spec = VARIANTS[args.variant]

    basemesh = make_human(human_service, spec)
    human_service.set_character_skin(os.path.join(args.assets, spec["skin"]), basemesh, skin_type="MAKESKIN", material_instances=False)
    armature = human_service.add_builtin_rig(basemesh, "game_engine", import_weights=True)
    parts = {}
    for kind, path in spec["parts"]:
        parts[kind] = human_service.add_mhclo_asset(os.path.join(args.assets, path), basemesh, asset_type=kind, subdiv_levels=0, material_type="MAKESKIN")
    target_service.bake_targets(basemesh)
    strip_helpers(basemesh)

    for old, new in RENAME.items():
        armature.data.bones[old].name = new
    armature.name = args.variant
    for mesh_object in [basemesh, *parts.values()]:
        prune_groups(mesh_object, armature)

    diffuse = resized(diffuse_of(basemesh.data.materials[0]), SKIN_SIZE)
    normal, packed = skin_maps(diffuse)
    skin = plain_material("skin", new_image("skin_albedo", pixels_of(diffuse)[..., :3], colour=True), 0.55, normal, packed)
    basemesh.data.materials.clear()
    basemesh.data.materials.append(skin)
    for polygon in basemesh.data.polygons:
        polygon.material_index = 0
        polygon.use_smooth = True
    add_underlayer(basemesh, armature)

    for kind, part in parts.items():
        source = diffuse_of(part.data.materials[0])
        size = PART_SIZE if kind != "Hair" else PART_SIZE * 2
        small = pixels_of(resized(source, size))
        cutout = kind != "Eyes"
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
    print(f"[tools] triangles {counts} total {triangles(basemesh)}, bones {len(armature.data.bones)}")
    export_glb(os.path.join(args.out, f"{args.variant}.glb"), [armature, basemesh])


main()
