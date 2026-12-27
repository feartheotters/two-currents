"""
Makes a lighter copy of a body for crowds: about 30% of the triangles, same skeleton and bone names.

    blender --background --python tools/gen_lods.py -- --body spike_male --ratio 0.3

Hair is thinned less than skin, because a card that loses half its triangles is a hole. Eyelashes are
dropped. Textures shrink to 512, and the normal map goes: at crowd distance nobody can see it.
"""

import os
import sys

import bpy

sys.path.insert(0, os.path.dirname(__file__))
from blender_common import BODIES_DIR, check_blender, empty_scene, export_glb, parse, select_only, triangles  # noqa: E402

TEXTURE = 512
DROP = {"eyelashes"}


def arguments(parser):
    parser.add_argument("--body", default="spike_male")
    parser.add_argument("--ratio", type=float, default=0.3)
    parser.add_argument("--dir", default=BODIES_DIR, help="folder with the body, and where the result goes")


def material_name(obj):
    return obj.data.materials[0].name.split(".")[0] if obj.data.materials else ""


def decimate(obj, ratio):
    modifier = obj.modifiers.new("Decimate", "DECIMATE")
    modifier.ratio = ratio
    modifier.use_symmetry = False
    select_only(obj)
    bpy.ops.object.modifier_move_to_index(modifier=modifier.name, index=0)
    bpy.ops.object.modifier_apply(modifier=modifier.name)


def main():
    args = parse(arguments)
    check_blender()
    empty_scene()
    bpy.ops.import_scene.gltf(filepath=os.path.join(args.dir, f"{args.body}.glb"), bone_heuristic="BLENDER", merge_vertices=True)
    armature = next(obj for obj in bpy.data.objects if obj.type == "ARMATURE")
    mesh = next(obj for obj in bpy.data.objects if obj.type == "MESH" and obj.find_armature() == armature)
    full = triangles(mesh)

    select_only(mesh)
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.mesh.separate(type="MATERIAL")
    bpy.ops.object.mode_set(mode="OBJECT")
    pieces = [obj for obj in bpy.data.objects if obj.type == "MESH" and obj.find_armature() == armature]
    for piece in [p for p in pieces if material_name(p) in DROP]:
        pieces.remove(piece)
        bpy.data.objects.remove(piece, do_unlink=True)

    # Spend what is left of the budget on the skin after the parts that cannot lose much.
    fixed = {"eyes": 1.0, "eyebrows": 1.0, "hair": 0.6}
    spent = sum(triangles(p) * fixed[material_name(p)] for p in pieces if material_name(p) in fixed)
    soft = [p for p in pieces if material_name(p) not in fixed]
    skin_ratio = max(0.08, (full * args.ratio - spent) / sum(triangles(p) for p in soft))
    for piece in pieces:
        ratio = fixed.get(material_name(piece), skin_ratio)
        if ratio < 1:
            decimate(piece, ratio)

    for piece in pieces:
        tree = piece.data.materials[0].node_tree
        shader = next(n for n in tree.nodes if n.type == "BSDF_PRINCIPLED")
        for link in list(shader.inputs["Normal"].links):
            tree.links.remove(link)
    for image in bpy.data.images:
        if image.size[0] > TEXTURE:
            image.scale(TEXTURE, TEXTURE)
            image.pack()

    select_only(*pieces)
    bpy.ops.object.join()
    body = bpy.context.view_layer.objects.active
    body.name = body.data.name = f"{args.body}_lod1"
    count = triangles(body)
    print(f"[tools] {full} -> {count} triangles ({count / full:.0%})")
    export_glb(os.path.join(args.dir, f"{args.body}_lod1.glb"), [armature, body])


main()
