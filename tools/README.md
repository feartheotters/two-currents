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

## Make a body

```
blender --background --python tools/gen_bodies.py -- --variant spike_male --assets /path/to/system_assets
blender --background --python tools/gen_lods.py   -- --body spike_male --ratio 0.3
blender --background --python tools/retarget.py   -- --source walk.fbx --body spike_male --name walk
```

Output goes to `public/models/bodies/`.

- Every body has a cotton underlayer built in. MPFB's anatomical geometry is removed. There is no switch for either.
- The normal, cavity and roughness maps are worked out from the skin photograph.

## Mixamo clips

- Download as FBX, 30 fps, **With Skin**. Without the skin, the file may hold a mid-stride pose as its rest pose. The script checks for that and refuses.
- Mixamo needs an Adobe account, so no real Mixamo file has been through this yet. It was tested on a stand-in: a CC0 Quaternius walk with its bones renamed the Mixamo way, saved as FBX. `make_fbx_fixture.py` makes that file.
- Check Adobe's terms before shipping a Mixamo clip. They are not CC0, and this project's rule so far is CC0 only.
