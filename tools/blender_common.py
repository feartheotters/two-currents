"""Shared by the Blender tools: arguments, versions, bone names, GLB export."""

import argparse
import os
import sys

import bpy

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
BODIES_DIR = os.path.join(ROOT, "build", "bodies")

BLENDER_VERSION = (4, 5)
MPFB_VERSION = "2.0.18"

# The game's stable bone names. MPFB's "game_engine" rig already uses all but these two.
RENAME = {"Root": "root", "head": "Head"}


def parse(configure):
    """Reads the arguments after `--` on Blender's command line."""
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    parser = argparse.ArgumentParser(prog=os.path.basename(sys.argv[0]))
    configure(parser)
    return parser.parse_args(argv)


def check_blender():
    if bpy.app.version[:2] != BLENDER_VERSION:
        raise SystemExit(f"These tools are pinned to Blender {BLENDER_VERSION[0]}.{BLENDER_VERSION[1]}; this is {bpy.app.version_string}.")


def empty_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def triangles(obj):
    obj.data.calc_loop_triangles()
    return len(obj.data.loop_triangles)


def select_only(*objects):
    bpy.ops.object.select_all(action="DESELECT")
    for obj in objects:
        obj.select_set(True)
    bpy.context.view_layer.objects.active = objects[0]


def export_glb(path, objects, animations=False, morphs=False):
    """Writes the objects as one GLB: Y up, facing +Z, metres, textures as WebP inside the file."""
    os.makedirs(os.path.dirname(path), exist_ok=True)
    select_only(*objects)
    bpy.ops.export_scene.gltf(
        filepath=path,
        export_format="GLB",
        use_selection=True,
        export_yup=True,
        export_apply=False,
        export_skins=True,
        export_influence_nb=4,
        export_def_bones=False,
        export_rest_position_armature=True,
        export_animations=animations,
        export_animation_mode="NLA_TRACKS" if animations else "ACTIONS",
        export_force_sampling=True,
        export_optimize_animation_size=True,
        export_morph=morphs,
        export_morph_normal=False,
        export_morph_tangent=False,
        export_image_format="WEBP",
        export_image_quality=82,
        export_materials="EXPORT",
        export_tangents=False,
        export_cameras=False,
        export_lights=False,
    )
    print(f"[tools] wrote {os.path.relpath(path, ROOT)}  {os.path.getsize(path) / 1024:.0f} KB")
