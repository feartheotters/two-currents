# Body tools

Blender scripts that make realistic bodies for the game. Run them from the project folder.

## Pinned versions

| What | Version | SHA-256 |
|---|---|---|
| Blender | 4.5.18 LTS, linux-x64 | 1109ac2261edee8d1074283ddefc6f150a7590e1d6c73ac00144ce64cc81ffad |
| MPFB | 2.0.18, from extensions.blender.org | c075b3e9b94b8e5556a5f03f4653602d02ea306de08126e8f55ed6dee28a2dad |
| MakeHuman system assets (CC0) | makehuman_system_assets_cc0.zip, from files.makehumancommunity.org | b542127a8e25547c7c29c19f2d1d2adb9a664c80396ecd694095dbc8028a0107 |

The scripts stop if they find another Blender 4.x line or another MPFB version.

## Set up

```
blender --command extension install-file -r user_default -e add-on-mpfb-v2.0.18.zip
unzip makehuman_system_assets_cc0.zip -d /path/to/system_assets
```

## Make the game's two bodies

`$LIB` holds the two Quaternius GLB files. `$ASSETS` is the unpacked system assets.

```
for BODY in masc fem; do
  blender --background --python tools/gen_bodies.py -- --variant $BODY --assets $ASSETS
  blender --background --python tools/gen_lods.py   -- --body $BODY
  blender --background --python tools/retarget.py   -- --source $LIB/AnimationLibrary_Godot_Standard.glb --body $BODY --clips "$CLIPS_A" --name clips_a
  blender --background --python tools/retarget.py   -- --source $LIB/UAL2_Standard.glb --body $BODY --clips "$CLIPS_B" --name clips_b
done
npm run bodies
```

- `CLIPS_A`: `Idle_Loop,Idle_Talking_Loop,Walk_Loop,Jog_Fwd_Loop,Sprint_Loop,Jump_Start,Jump_Loop,Jump_Land,Sitting_Enter,Sitting_Idle_Loop,Sitting_Talking_Loop,Sitting_Exit,Interact,PickUp_Table,Swim_Fwd_Loop,Swim_Idle_Loop,Fixing_Kneeling`
- `CLIPS_B`: `Farm_Harvest,Idle_FoldArms_Loop,Yes,Walk_Carry_Loop,Consume`
- The game's own list is `src/data/animations.ts`. It uses 19 of the 22 clips. The other three (`Jump_Land`, `Sitting_Enter`, `Sitting_Exit`) are spare.
- Output goes to `build/bodies/`, which is not in git. The packed result in `src/assets` is.
- The clips only need converting again if a skeleton changes. New hair, faces or cloth do not need it.

What `gen_bodies.py` does

- Sets the body from MPFB's sliders. Age 0.5 is a 25-year-old adult. Never go lower.
- Builds in a cotton underlayer: a brief, and a breast band on `fem`. The band is laid over the chest as one smooth surface, so it does not trace the body. MPFB's anatomical geometry is removed. There is no switch for any of this, and the script refuses to export if the cloth did not find its place.
- Adds the hairstyles. The bun is the ponytail with its tail replaced by a coil. The long hair is shortened to end above the waist.
- Stores the three face shapes in `FACES` as shape keys. `face_mask` keeps them to the front of the face.
- Stores the four moving shapes in `EXPRESSIONS` the same way: blink, open, round, smile. The mouth is set to talking strength. At full strength the gums come through the chin.
- Keeps only the front faces of the front teeth.
- Works out the normal, cavity and roughness maps from the skin photograph.

What `npm run bodies` (`scripts/packBodies.mjs`) does

- Merges the materials into two, and puts all hair on one grey sheet.
- Evens out broad light and dark in the skin and hair photographs, and blanks any part of the skin sheet the mesh does not use.
- Paints the lining of the mouth and the teeth in shade.
- Reads each file back after writing it, and stops if a face shape came out empty.
- Solves for the fixed turns that let `fem` play `masc`'s clips, and prints how closely they fit.
- Drops the fingers from the greeting clip, so it is an open hand and not a thumbs-up.

## Mixamo clips

- Download as FBX, 30 fps, **With Skin**. Without the skin, the file may hold a mid-stride pose as its rest pose. The script checks for that and refuses.
- Mixamo needs an Adobe account, so no real Mixamo file has been through this yet. It was tested on a stand-in: a CC0 Quaternius walk with its bones renamed the Mixamo way, saved as FBX. `make_fbx_fixture.py` makes that file.
- Check Adobe's terms before shipping a Mixamo clip. They are not CC0, and this project's rule so far is CC0 only.

## Animals

`gen_animals.py` needs only Python: `pip install numpy scipy scikit-image xatlas fast-simplification opencv-python-headless cairocffi`.

1. `python3 tools/gen_animals.py /tmp/animals` makes all of them. Add names to make only some: `... /tmp/animals jaguar,otter`. The rest are kept from the last run.
2. Copy `animals_albedo.png` and `animals_data.png` to `RAW/drawn`, then `node scripts/buildAssets.mjs RAW animals`.
3. Copy `animals.glb` to `src/assets/models`.

The tapir and the giant eagle have a sheet of their own, made the same way: `python3 tools/gen_steeds.py /tmp/steeds`, copy the two pictures to `RAW/drawn`, `node scripts/buildAssets.mjs RAW steeds`, `node scripts/compressTextures.mjs steeds_albedo steeds_data`, and copy `steeds.glb` to `src/assets/models`.

To add an animal: write a function that returns a `Body` and a `paint` function, and give it a place on the sheet in `KINDS`. Then add its name to `AnimalModel` in `src/view/animals.ts` and a behaviour to `src/view/fauna.ts`.

## The scanned axe and basket

`pack_gear.py` needs only Python: `pip install numpy scipy pillow opencv-python-headless xatlas trimesh embreex fast-simplification`.

| What | File at https://horrd.com/assets/files/ | SHA-256 |
|---|---|---|
| Stone axe (CC0) | other-mnhncl-cf8f724459a5-model.glb | 8a079d1f7ee02b93a511f9aa3f782440d77e4ed3b58341f26b4ea110ed5e0fb7 |
| Round woven basket (CC0) | other-rileyb3d-6705801-model.glb | 4c7759e049d42c74cdc53efaa5b6c43d2c472b23bdefbf378db16f66294f762d |

`python3 tools/pack_gear.py axe.glb basket.glb` writes `gear_albedo.webp`, `gear_normal.webp` and `axe.json` into `src/assets`. Then `npm run icons`. CREDITS.md links each scan's own page.

## Footsteps

`src/assets/sounds/` is mixed from Kenney's Impact Sounds (CC0): `footstep_carpet`, `footstep_grass` and `footstep_wood`, five takes of each. They were taken from the npm package `game-sound-effects` 0.2.6 (SHA-256 92ac6b3f6a5920d030edf433f6a0f6b46afc01260b56679ff591ac66a5e46020), which carries Kenney's sounds trimmed and as MP3.

```
npm pack game-sound-effects@0.2.6 && tar xzf game-sound-effects-0.2.6.tgz
node tools/pack_steps.mjs package/public/sounds/impact-sounds
```
