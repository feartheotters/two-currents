"""
Makes a stand-in for a Mixamo download, for testing retarget.py without an Adobe account.
Takes one clip from the CC0 Quaternius library, renames its bones the way Mixamo does, and
writes an FBX. The motion is Quaternius's; nothing in it comes from Mixamo.

    blender --background --python tools/make_fbx_fixture.py -- --source AnimationLibrary_Godot_Standard.glb --clip Walk_Loop --out walk.fbx
"""

import json
import os
import sys

import bpy

sys.path.insert(0, os.path.dirname(__file__))
from blender_common import check_blender, empty_scene, parse, select_only  # noqa: E402


def arguments(parser):
    parser.add_argument("--source", required=True)
    parser.add_argument("--clip", default="Walk_Loop")
    parser.add_argument("--out", required=True)


def main():
    args = parse(arguments)
    check_blender()
    empty_scene()
    bpy.context.scene.render.fps = 30  # before the import: keys are placed by the scene's frame rate
    bpy.ops.import_scene.gltf(filepath=os.path.abspath(args.source))
    armature = next(obj for obj in bpy.data.objects if obj.type == "ARMATURE")
    with open(os.path.join(os.path.dirname(__file__), "bone_map.json"), encoding="utf-8") as handle:
        maps = json.load(handle)
    to_mixamo = {target: name for name, target in maps["mixamo"].items()}
    for name, target in maps["quaternius"].items():
        if name in armature.data.bones:
            armature.data.bones[name].name = f"mixamorig:{to_mixamo[target]}"
    action = next(a for a in bpy.data.actions if a.name.startswith(args.clip))
    armature.animation_data_create()
    armature.animation_data.action = action
    if action.slots:
        armature.animation_data.action_slot = action.slots[0]
    for track in list(armature.animation_data.nla_tracks):
        armature.animation_data.nla_tracks.remove(track)
    for other in [a for a in bpy.data.actions if a != action]:
        bpy.data.actions.remove(other)
    bpy.context.scene.frame_start, bpy.context.scene.frame_end = (int(round(v)) for v in action.frame_range)
    # The skinned mesh goes along: an FBX only records a true rest pose when something is bound to it.
    meshes = [obj for obj in bpy.data.objects if obj.type == "MESH" and obj.find_armature() == armature]
    select_only(armature, *meshes)
    bpy.ops.export_scene.fbx(filepath=os.path.abspath(args.out), use_selection=True, object_types={"ARMATURE", "MESH"}, add_leaf_bones=False, bake_anim=True, bake_anim_use_nla_strips=False, bake_anim_use_all_actions=False)
    print(f"[tools] wrote {args.out}")


main()
