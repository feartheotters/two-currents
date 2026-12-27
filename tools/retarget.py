"""
Retargets one animation clip onto a generated body and writes it as a clip-only GLB.

    blender --background --python tools/retarget.py -- --source walk.fbx --body spike_male --name walk

Several clips from one library at once, into one file:

    ... -- --source library.glb --clips Idle_Loop,Walk_Loop --body real_masc --dir build/bodies --name clips_a --keep-travel

--source takes a Mixamo FBX (download it "With Skin", 30 fps: without the skin the file may not
hold a true rest pose, and this script will refuse it), or a GLB whose bones are in
tools/bone_map.json. --clip picks one clip when the file has several.

How it works: for every bone, take how far the source bone has turned from its own rest pose, in
world space, and turn the target bone by the same amount from its rest pose. This does not care which
way each rig's bones roll. Four things are matched first, because the rigs differ:
  - limbs and fingers are swung to the source's rest direction (arms out here, arms lowered there);
  - hands are matched by palm as well as direction, with half of that twist taken up by the forearm;
  - spine turns are shared out by height, because the rigs put their spine joints at different heights;
  - hip travel is scaled by hip height.
"""

import json
import math
import os
import re
import sys

import bpy
from mathutils import Matrix, Quaternion, Vector

sys.path.insert(0, os.path.dirname(__file__))
from blender_common import BODIES_DIR, check_blender, empty_scene, export_glb, parse  # noqa: E402

FPS = 30
# Bones whose rest direction is matched to the source before turning. Trunk, feet and head keep their own rest.
LIMBS = {"upperarm": "lowerarm", "lowerarm": "hand", "thigh": "calf", "calf": "foot"}
LIMBS.update({f"{finger}_0{i}": f"{finger}_0{i + 1}" for finger in ("thumb", "index", "middle", "ring", "pinky") for i in (1, 2)})
SPINE = ["pelvis", "spine_01", "spine_02", "spine_03"]


def arguments(parser):
    parser.add_argument("--source", required=True)
    parser.add_argument("--clip", default=None, help="one clip by name; the output clip is called --name")
    parser.add_argument("--clips", default=None, help="comma-separated clips; each keeps its own name")
    parser.add_argument("--body", default="spike_male")
    parser.add_argument("--name", default="walk")
    parser.add_argument("--dir", default=BODIES_DIR, help="folder with the body, and where the result goes")
    parser.add_argument("--keep-travel", action="store_true", help="keep forward travel instead of walking on the spot")


def import_armature(path):
    before = set(bpy.data.objects)
    if path.lower().endswith(".fbx"):
        bpy.ops.import_scene.fbx(filepath=path, automatic_bone_orientation=False)
    else:
        bpy.ops.import_scene.gltf(filepath=path, bone_heuristic="BLENDER")
    added = [obj for obj in bpy.data.objects if obj not in before]
    armature = next((obj for obj in added if obj.type == "ARMATURE"), None)
    if not armature:
        raise SystemExit(f"No armature in {path}")
    return armature, added


def bone_pairs(source):
    """target bone name -> source bone name, using whichever map fits the file best."""
    with open(os.path.join(os.path.dirname(__file__), "bone_map.json"), encoding="utf-8") as handle:
        maps = {key: value for key, value in json.load(handle).items() if isinstance(value, dict)}
    plain = {re.sub(r"^mixamorig\d*:", "", bone.name): bone.name for bone in source.data.bones}
    best = max(maps, key=lambda key: len(set(maps[key]) & set(plain)))
    pairs = {target: plain[name] for name, target in maps[best].items() if name in plain}
    missing = [name for name in maps[best] if name not in plain]
    if len(pairs) < 15:
        raise SystemExit(f"Only {len(pairs)} bones matched. Is this a Mixamo or Quaternius rig?")
    print(f"[tools] bone map '{best}': {len(pairs)} bones matched, missing {missing or 'none'}")
    return pairs


def check_rest_pose(source, pairs):
    """A rest pose is symmetrical. A saved mid-stride pose is not, and would bend every frame."""
    for left in [name for name in pairs if name.endswith("_l")]:
        right = left[:-2] + "_r"
        if right not in pairs:
            continue
        a, b = rest(source, pairs[left]).translation, rest(source, pairs[right]).translation
        if abs(a.z - b.z) > 0.02 or abs(a.y - b.y) > 0.02:
            raise SystemExit(f"The source's rest pose is mid-movement ({left} and {right} differ). Download the FBX again with its skin.")


def rotation_of(matrix):
    return matrix.to_quaternion().normalized()


def rest(armature, name):
    return armature.matrix_world @ armature.data.bones[name].matrix_local


def joint(armature, name):
    return rest(armature, name).translation


def frame_of(direction, across):
    """A rotation whose X runs along the bone and whose Z faces out of the palm."""
    x = direction.normalized()
    z = x.cross(across).normalized()
    return Matrix((x, z.cross(x), z)).transposed().to_quaternion()


def align_rests(source, target, pairs):
    """For each bone, the turn that brings the target's rest pose onto the source's."""
    align = {}

    def direction(armature, a, b):
        return joint(armature, b) - joint(armature, a)

    for bone in target.data.bones:  # parents come first
        name = bone.name
        inherited = align.get(bone.parent.name, Quaternion()) if bone.parent else Quaternion()
        limb, side = name[:-2], name[-2:]
        child = LIMBS.get(limb, "") + side
        palm = [f"middle_01{side}", f"index_01{side}", f"pinky_01{side}"]
        if name not in pairs:
            align[name] = inherited
        elif limb == "hand" and all(p in pairs for p in palm):
            middle, index, pinky = palm
            from_frame = frame_of(direction(target, name, middle), direction(target, index, pinky))
            to_frame = frame_of(direction(source, pairs[name], pairs[middle]), direction(source, pairs[index], pairs[pinky]))
            align[name] = to_frame @ from_frame.inverted()
            # What the hand turns beyond the forearm is a twist of the wrist. Real forearms share it.
            forearm = f"lowerarm{side}"
            axis = direction(source, pairs[forearm], pairs[name]).normalized()
            extra = align[name] @ align[forearm].inverted()
            twist = 2 * math.atan2(Vector((extra.x, extra.y, extra.z)).dot(axis), extra.w)
            twist = (twist + math.pi) % (2 * math.pi) - math.pi
            align[forearm] = Quaternion(axis, twist * 0.5) @ align[forearm]
        elif child in pairs:
            start = inherited @ direction(target, name, child)
            align[name] = start.rotation_difference(direction(source, pairs[name], pairs[child])) @ inherited
        else:
            align[name] = inherited if limb in ("thumb_03", "index_03", "middle_03", "ring_03", "pinky_03") else Quaternion()
    return align


def share_spine(source, target, pairs):
    """For each target spine bone, how much of each source spine bone's turn it should take, by overlap in height."""

    def spans(armature, names):
        low, high = joint(armature, names["pelvis"]).z, joint(armature, names["neck_01"]).z
        edges = [(joint(armature, names[bone]).z - low) / (high - low) for bone in SPINE] + [1.0]
        return list(zip(edges, edges[1:]))

    own = {name: name for name in pairs}
    shares = {}
    for bone, (low, high) in zip(SPINE, spans(target, own)):
        overlap = {other: max(0.0, min(high, b) - max(low, a)) for other, (a, b) in zip(SPINE, spans(source, pairs))}
        total = sum(overlap.values())
        shares[bone] = {other: value / total for other, value in overlap.items() if value > 0}
    shares["pelvis"] = {"pelvis": 1.0}  # hips carry the legs, so they turn exactly as the source's do
    return shares


def blend(turns):
    """Weighted average of nearby rotations."""
    first = turns[0][0]
    total = Quaternion((0, 0, 0, 0))
    for turn, weight in turns:
        sign = 1 if first.dot(turn) >= 0 else -1
        total = Quaternion([a + b * weight * sign for a, b in zip(total, turn)])
    return total.normalized()


def pick_action(source, wanted):
    if wanted:
        action = next((a for a in bpy.data.actions if a.name == wanted), None) or next((a for a in bpy.data.actions if a.name.startswith(wanted)), None)
        if not action:
            raise SystemExit(f"No clip called {wanted}. Found: {', '.join(a.name for a in bpy.data.actions)}")
        source.animation_data_create()
        source.animation_data.action = action
        if action.slots:
            source.animation_data.action_slot = action.slots[0]
        for track in source.animation_data.nla_tracks:
            track.mute = True
    if not source.animation_data or not source.animation_data.action:
        raise SystemExit("The source has no animation.")
    return source.animation_data.action


def read_frames(source, pairs, action):
    """World rotation of every mapped bone, and hip travel from rest, for each frame."""
    first, last = (int(round(edge)) for edge in action.frame_range)
    hips_rest = joint(source, pairs["pelvis"])
    frames = []
    for frame in range(first, last + 1):
        bpy.context.scene.frame_set(frame)
        world = {name: source.matrix_world @ source.pose.bones[source_name].matrix for name, source_name in pairs.items()}
        frames.append(({name: rotation_of(matrix) for name, matrix in world.items()}, world["pelvis"].translation - hips_rest))
    return frames


class Retargeter:
    def __init__(self, source, target, pairs):
        self.target = target
        self.pairs = pairs
        self.source_rest = {name: rotation_of(rest(source, source_name)) for name, source_name in pairs.items()}
        self.target_rest = {bone.name: rotation_of(target.matrix_world @ bone.matrix_local) for bone in target.data.bones}
        self.align = align_rests(source, target, pairs)
        self.spine_shares = share_spine(source, target, pairs)
        self.hips_ratio = joint(target, "thigh_l").z / joint(source, pairs["thigh_l"]).z
        for bone in target.pose.bones:
            bone.rotation_mode = "QUATERNION"

    def write(self, name, frames, keep_travel):
        """Keys one clip onto the target. Returns the action."""
        drift = Vector((frames[-1][1].x - frames[0][1].x, frames[-1][1].y - frames[0][1].y, 0))
        if keep_travel:
            drift = Vector((0, 0, 0))
        clip = bpy.data.actions.new(name)
        clip.use_fake_user = True
        self.target.animation_data_create()
        self.target.animation_data.action = clip
        previous = {}
        for index, (turned, hips) in enumerate(frames):
            self.pose(turned, previous, index)
            travel = (hips - drift * (index / max(1, len(frames) - 1))) * self.hips_ratio
            pelvis = self.target.pose.bones["pelvis"]
            pelvis.location = self.target_rest["pelvis"].inverted() @ travel
            pelvis.keyframe_insert("location", frame=index)
        print(f"[tools] {name}: {len(frames)} frames at {FPS} fps, removed drift {drift.length:.2f} m")
        return clip

    def pose(self, turned, previous, frame):
        posed = {}
        for bone in self.target.data.bones:  # parents come first
            name = bone.name
            parent = bone.parent.name if bone.parent else None
            inherited = self.target_rest[name] if not parent else posed[parent] @ self.target_rest[parent].inverted() @ self.target_rest[name]
            posed[name] = inherited
            if name not in self.pairs:
                continue
            shares = self.spine_shares.get(name, {name: 1.0})
            turn = blend([(turned[other] @ self.source_rest[other].inverted(), weight) for other, weight in shares.items()])
            posed[name] = (turn @ self.align[name] @ self.target_rest[name]).normalized()
            local = (inherited.inverted() @ posed[name]).normalized()
            if name in previous:
                local.make_compatible(previous[name])
            previous[name] = local
            pose_bone = self.target.pose.bones[name]
            pose_bone.rotation_quaternion = local
            pose_bone.keyframe_insert("rotation_quaternion", frame=frame)


def main():
    args = parse(arguments)
    check_blender()
    empty_scene()
    bpy.context.scene.render.fps = FPS  # before importing: keys are placed by the scene's frame rate

    source, _ = import_armature(os.path.abspath(args.source))
    target, parts = import_armature(os.path.join(args.dir, f"{args.body}.glb"))
    pairs = bone_pairs(source)
    check_rest_pose(source, pairs)
    retargeter = Retargeter(source, target, pairs)
    print(f"[tools] hip height ratio {retargeter.hips_ratio:.3f}")

    wanted = args.clips.split(",") if args.clips else [args.clip]
    made = []
    for clip in wanted:
        frames = read_frames(source, pairs, pick_action(source, clip))
        name = clip if args.clips else args.name
        made.append((name, retargeter.write(name, frames, args.keep_travel), len(frames)))

    for obj in parts:
        if obj.type != "ARMATURE":
            bpy.data.objects.remove(obj, do_unlink=True)
    bpy.data.objects.remove(source, do_unlink=True)
    for other in [a for a in bpy.data.actions if a not in [action for _, action, _ in made]]:
        bpy.data.actions.remove(other)
    # Each finished clip gets its own track, which is how the exporter keeps them apart.
    target.animation_data.action = None
    for name, action, _ in made:
        track = target.animation_data.nla_tracks.new()
        track.name = name
        track.strips.new(name, 0, action)
    bpy.context.scene.frame_start, bpy.context.scene.frame_end = 0, max(length for _, _, length in made) - 1
    export_glb(os.path.join(args.dir, f"{args.body}_{args.name}.glb"), [target], animations=True)


main()
