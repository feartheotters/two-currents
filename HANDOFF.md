# The Two Currents (3D, phase one) — Handoff

A single-player 3D life sim. You walk one continuous 600 m map as Yara or Kauê. The other lover is simulated by the same behaviour system as every resident. The UI is a thin React overlay on a live three.js world.

## Run it

```
npm install
npm run dev          # dev server
npm test             # 53 unit tests (Vitest, headless, no browser needed)
npm run typecheck    # tsc --noEmit, strict
npm run build        # typecheck + single-file build at dist/index.html
```

- `dist/index.html` is one file. Models, textures, CSS and JS are inlined. It runs from `file://` with no network.
- It also runs in locked-down viewers (a sandboxed frame, or a content policy that allows only inline script and data: images). Embedded models are decoded from their data: URLs in code, never fetched, and nothing uses WebAssembly. Keep it that way: `fetch()` on a data: URL is blocked in those viewers.
- If the world cannot start (for example, the viewer has no WebGL), the page says so and shows the reason.
- `npm run assets -- /path/to/raw` rebuilds the GLB and WebP files from the raw CC0 downloads (see CREDITS.md). You only need this to change models or textures.
- `npm run placeholders` rewrites the placeholder image for every slot in the image manifest.

Controls

- Desktop: WASD move, mouse drag look, wheel zoom, Shift sprint, Space jump, E act, click a person or object for the wheel, J journal, I pack, Esc menu, backquote dev panel.
- Touch: left thumb stick, drag anywhere else to look, tap a person or object for the wheel, Act / Jump / Run buttons.

## Layout

```
src/sim/      Pure simulation. No three.js, no DOM. Everything here runs in tests.
src/view/     three.js. Builds meshes from the sim layout and draws the sim state. Never changes state.
src/app/      Glue: game loop, input to intents, picking, scene camera, audio, UI store, debug handle.
src/ui/       React overlay. Reads the zustand store. Never runs per frame.
src/data/     Content: places, rules, residents, garments, affordances, stats, prose, scenes, images.
tests/        Vitest suites.
scripts/      Asset pipeline and placeholder generator.
```

Rule of thumb: content goes in `src/data`, behaviour in `src/sim`, pixels in `src/view`.

## State shape

One plain JSON object, `GameState` (`src/sim/types.ts`). It is the whole save.

```ts
{
  meta: { version: 2, seed, rngState, sessionId, tick, journalSeq, spawnSeq },
  config: { content: { heat: 'plain' | 'warm' } },
  phase: 'menu' | 'playing' | 'ended',
  playerChar: 'yara' | 'kaue' | null,
  clock: { hours, seconds, speed },          // hours since midnight of day 1
  world: { trailResonance, communityTrust, waterLevel },
  characters: {                               // per lover
    yara: { stats: { endurance }, personal: { longing, warmth }, inventory: string[] },
    kaue: { ... }
  },
  agents: { [id]: AgentState },               // both lovers and every resident
  clues: Clue[],                              // signs left on posts and doorframes
  canoes: { [id]: { x, z, yaw, riderId } },
  journal: JournalEntry[],                    // prose ids, never text
  gallery: string[],                          // scene ids seen
  flags: { [key]: number },
  ending: { id, converged, coda } | null
}
```

`AgentState` holds `body` (position, velocity, mode foot/swim/canoe), `appearance` (`layers`, `undressed`, skin, hair, scale), `needs` (rest, hunger, social), `relationships` (toward every other agent), `task`, `anim`, `speech`, `sighting`.

Stats

- Stat keys are a registry in `src/data/stats.ts`. Scopes: `world`, `character`, `personal`.
- To add a stat, add one row. It is seeded into new games, filled into old saves on load, and listed in the dev panel. No logic changes.
- Read and write with `readStat` / `bumpStat` / `setStat` (`src/sim/stats.ts`). Paths: `trailResonance`, `endurance`, `personal.longing`, `flag.<name>`, and read-only `pair.<name>` (both lovers summed).

Randomness

- `mulberry32` in `src/sim/rng.ts`. The seed is `meta.seed`. The stream position is `meta.rngState`, so a loaded game continues the same stream.

## Save schema and migration

`src/sim/save.ts`

- `state.meta.version = 2`. `SAVE_VERSION` lives in `src/sim/state.ts`.
- Saves are keyed by session: `two-currents-3d/save/<sessionId>`. `two-currents-3d/latest` holds the latest session id.
- `saveGame(storage, state)`, `loadGame(storage, sessionId?)`, `serialize`, `deserialize`.
- `migrateSave(old, fromVersion)` runs one step per version from the `MIGRATIONS` table, then `hydrate` fills any missing key from a fresh state.
- v1 was flat: `{ version: 1, seed, rng, player, hours, resonance, trust, heat, yara: { x, z, endurance, longing, warmth, items }, kaue: {...}, clues: [{ anchor, author, type, meaning, at, found }] }`. `v1ToV2` rebuilds a full v2 state from it.

To add v3: write `v2ToV3(old)`, add `2: v2ToV3` to `MIGRATIONS`, set `SAVE_VERSION = 3`, add a test beside `tests/save.test.ts`.

## Registries, with worked examples

Everything below is called at module load. `src/sim/content.ts` registers the built-in content.

### registerScene (`src/sim/scenes.ts`)

Drop a file in `src/data/scenes/` named `*.scene.ts`. It is loaded automatically.

```ts
import type { SceneDefinition } from '../../sim/scenes';

const scenes: SceneDefinition[] = [{
  id: 'night_fishing',
  act: 2,
  title: 'Night Fishing',
  beats: [
    { camera: { target: 'pier', framing: 'wide', duration: 4 }, proseId: 'night_fishing_1' },
    { camera: { target: 'player', framing: 'close', duration: 2 }, proseId: 'night_fishing_2',
      choices: [
        { id: 'share', labelId: 'night_fishing_share', effects: [{ stat: 'communityTrust', delta: 1 }] },
        { id: 'keep', labelId: 'night_fishing_keep', effects: [{ stat: 'personal.longing', delta: 1 }] },
      ] },
  ],
}];
export default scenes;
```

Play it with `playScene('night_fishing')` (app) or by emitting `{ type: 'scene', sceneId }` from an interaction.

### registerAffordance (`src/sim/affordances.ts`)

Add a row to `src/data/affordances.ts`. The wheel shows it on matching targets when its rule holds.

```ts
{ id: 'mend_net', label: 'Mend Net', glyph: '#', targets: ['workspot'], rule: { anyItem: true }, interaction: 'mend_net', range: 2 }
```

Rule vocabulary: `anyItem`, `clue: 'free' | 'unread'`, `aboard`, `afloat`, `relationshipMin`, `tired`. `ask: 'item' | 'meaning'` makes the wheel ask a second question and passes the answer as `arg`.

### registerInteraction (`src/sim/affordances.ts`)

What happens when the actor arrives. Handlers get `{ state, actor, charId, target, arg, emit }`.

```ts
registerInteraction('mend_net', (context) => {
  bumpStat(context.state, context.charId, 'communityTrust', 1);
  context.emit({ type: 'toast', proseId: 'toast_net_mended' });
});
```

The player and NPCs both walk to the target first; `requestAffordance` handles pathing and range.

### registerProse (`src/data/prose/index.ts`)

All narrative text is in `src/data/prose/*.prose.ts` as `{ id, act, beat, text, mood }`. Files are loaded automatically. Components hold no narrative strings; button labels live in `src/data/ui.ts`.

Heat variants: add an entry with `variantOf: '<base id>'` and `heat: 'warm'`. `config.content.heat` picks the level. `config.content.variantOf(id)` returns the id to render. `narrate(id, vars)` renders it.

## Scene format

- A scene is a list of beats. Each beat may have `camera`, `proseId`, `imageSlot`, `choices`, `effects`, `when`.
- `camera` is `{ target, framing, duration }`.
  - `target`: `player`, `companion`, an agent id, a world object id, or a place key (`bluff`, `port`, `pier`, `island`, `causeway`, `river`).
  - `framing`: `close`, `medium`, `over_shoulder`, `wide`, `orbit`, `high` (shot table in `src/app/cinema.ts`).
  - `duration`: seconds to ease in. A beat with no prose and no choice lasts this long.
- `when` and `requires` are conditions: `{ actor, hasItem, stat, min, max }`.
- The runner (`beginScene`, `advanceScene`, `chooseOption`, `skipScene`) is pure. Replays change no stats.
- Scenes play as an overlay over the live world. The towns keep moving; the clock and player pause.
- Every ending resolves by playing a scene id: `ending_a`, `ending_b`, `ending_c`. There are no ending components. `dueEnding` (`src/sim/endings.ts`) picks the id.

## Appearance contract

- `createCharacter(variant, opts)` (`src/view/character.ts`) builds any character. `variant` is `'masc' | 'fem'`. `opts` is `{ id, appearance }`.
- Two rigged CC0 bases share one skeleton and one animation set. Variation is skin tone, hair, scale and garments.
- Garments are separate meshes in five slots: `head`, `torso`, `legs`, `feet`, `adornment`. Each slot clears on its own. Definitions are data in `src/data/garments.ts`.
- The character record carries `appearance.layers` and `appearance.undressed`.
- `resolveAppearance(charId, { layers, undressed })` (`src/sim/appearance.ts`) returns `{ variant, skin, hair, hairStyle, scale, undressed, pieces, hidden }`.
  - `pieces` are the garments to show, in layer order.
  - `undressed` hides `torso`, `legs`, `feet`. `head` and `adornment` stay. Layer ids are kept, so dressing again restores them.
- `character.applyAppearance(record)` rebuilds only the garment meshes.
- To add a garment: add a row to `GARMENTS` with a `shape` (`shell`, `skirt`, `rings`, `pendant`, `soles`). No code changes.
- The base bodies are featureless mannequins. There are no sculpted faces; eyes and brows are simple meshes on the head bone.

## Image manifest

- `src/data/images.ts` lists every slot as `{ id, ratio, alt }`. Portraits are 3:4, scene art is 16:9.
- `<ImageSlot slotId>` (`src/ui/ImageSlot.tsx`) is the only way an image reaches the screen. A missing slot or file falls back to a labelled box.
- Replace `src/assets/slots/<id>.svg` with real art of the same name. Nothing else changes.

## Debug handle

`window.__GAME__`

- `state` — the live `GameState`.
- `setState(patch | fn)` — deep-merge a partial state, or edit in place.
- `playScene(id, { replay })`.
- `teleport(to, agentId?)` — `to` is a landmark id, object id, agent id or `{ x, z }`.
- `spawnNpc({ x, z, name, variant, settlement, role })`.
- `resolveAppearance(charId, { layers, undressed })`.
- Extras: `setHour(hours)`, `screenOf(targetId)`, `pickAt(x, y)`, `stats()`.

Dev panel (backquote key, or Menu then Dev): stats, teleports, clock jumps, spawn, scene list, undressed flag.

## Co-op seam (phase one)

- `Transport` in `src/sim/transport.ts`: `send`, `onMessage`, `close`. `LocalTransport` is a loopback and is in use every frame.
- Player control is an `InputIntent` (`move`, `look`, `jump`, `sprint`, `interact`, `focus`, `affordance`). Input never touches the controller directly.
- `stepWorld(world, dt)` is the only function that advances the sim. It drains queued intents and returns a `WorldEvent[]`. The same events go out over the transport, and the UI listens there.
- Saves carry `sessionId` and are keyed by it.
- The menu has a disabled Co-op entry with a room-code field.
- No signalling, serialisation or interpolation exists. See PHASE2.md.

## World systems, briefly

- Terrain is one analytic height function (`src/sim/terrain.ts`) shared by the mesh, collision, navigation and flood gating.
- Water is `waterLevelAt(hours)` (`src/sim/water.ts`). It rises through each day and peaks at 18:00 on day 3. `routeStatus` says which crossings are open. The nav grid takes the water level per query, so paths change with the flood.
- Residents (`src/sim/npc.ts`) have needs, a shifted daily schedule and relationships. They sleep, eat, work, wander, chat, greet the player and remember where they last saw the other lover.
- The companion (`src/sim/companion.ts`) walks or paddles to the island, leaves signs, and notices signs the player leaves on its road.
- Endings: A needs both on the island, resonance 6 and trust 1. B is the same with trust below 1. C is anything else, or the flood peak.

## Budgets, as measured

- Shipped build: 5.9 MB single file (limit 10 MB).
- Draw calls: 26 to 170 in the views tested (limit 400).
- 17 people in the world: 15 residents and both lovers.
- Frame rate was only measured in software WebGL (no GPU in the build machine), so it is not a real-hardware figure.

## What was checked, and how

- 53 unit tests pass. They cover flood gating, clue scoring, companion movement, all three endings, `migrateSave` v1 to v2, scene sequencing, `resolveAppearance`, the controller, intents over the transport, interactions and the resident sim.
- `tsc --noEmit` is clean in strict mode.
- The single-file build was run from `file://` in headless Chrome with software WebGL at 1280x720 and at 390x844 with touch. Checked there: menu, both openings, walking, the wheel by click and by tap, give, leave a sign, read a sign, save and reload, an ending, the journal. The console showed no errors, no warnings from the game and no network requests.
- Not checked: frame rate on real graphics hardware, sound by ear, and a full walk from a town to the island by hand. The companion's full journey and the endings were run in the headless sim.

## Known gaps

- No sculpted faces or facial animation.
- Flora and buildings are procedural low-poly, not scanned assets. Only ground, thatch, bark and planks use PBR scans.
- Residents do not use canoes.
- Audio is synthesised; there is no music.
