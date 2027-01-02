# The Two Currents — Handoff

A single-player 3D life sim. You walk one continuous world as Yara or Kauê. It is 2,200 m round each way and closes on itself, like a planet. The other lover is simulated by the same behaviour system as every resident. The UI is a thin React overlay on a live three.js world.

## Run it

```
npm install
npm run dev          # dev server
npm run perf         # dev server with the performance overlay on
npm test             # 383 unit tests (Vitest, headless, no browser needed)
npm run typecheck    # tsc --noEmit, strict
npm run build        # typecheck + web build in dist/
npm run build:single # typecheck + one HTML file at dist-single/index.html
npm run size         # checks both against the size limits
npm run check        # single file, web build, tests, size limits, in that order
```

- Web build (`dist/`): the page, the code and every model and texture are separate files. Names carry a hash, so a browser downloads each one once. This is the version that goes online and the one to grow.
- Single-file build (`dist-single/index.html`): everything inside one page. It runs from `file://` with no network, and in locked-down viewers such as the Claude app's preview (a sandboxed frame, or a content policy that allows only inline script and data: images). There, embedded models are decoded from their data: URLs in code, never fetched, and nothing uses WebAssembly. Keep it that way while this build is shipped.
- Both come from the same source. Only `vite.config.ts` knows the difference.
- A failed download is tried twice more before the game gives up.
- If the world cannot start (for example, the viewer has no WebGL), the page says so and shows the reason.
- `npm run assets -- /path/to/raw` rebuilds the textures of the ground, buildings and objects from the raw CC0 downloads (see CREDITS.md). Add names to rebuild only those. `python3 tools/draw_textures.py /path/to/raw/drawn` redraws the two that are drawn rather than photographed: the thatch fringe and the pottery paint.
- `npm run icons` draws a picture of every item, tool and garment from the game's own models onto `src/assets/icons.webp`, and lists them in `src/data/icons.ts`. Run it after adding a thing or changing how one looks. A test fails if one is missing. It needs Playwright and its Chromium, which are not in package.json.
- `npm run bodies` packs both bodies from `build/bodies/` into the game. See tools/README.md.

Controls

- Desktop: WASD move, mouse drag look, wheel zoom, Shift sprint, Space jump, E act, F attack, R change weapon, T light or put out the torch, B set a small fire with it, click a person or object for the wheel, double-click a place to go there, J journal, I pack, G goals, Esc menu, backquote dev panel.
- Trees: jump into a trunk, or use Act, to take hold. Forward climbs, back comes down, left and right go round, Jump leaps clear, Act slides down.
- Rock: jump at a boulder or a cliff of bare stone, or use Act, to take hold. Forward climbs the face the camera looks at, and goes down one it looks away from. Left and right go across, Jump leaps clear, Act slides down. Walk over an edge and you turn and hold on; run and you go over.
- Dolphins: E or the on-screen button takes hold of a fin, V or Whistle calls a tame one. See "Riding dolphins".
- Tapirs and the giant eagle: E or the on-screen button gets on. On the eagle, hold Space or "Up" to rise and C or "Down" to come down and land. In the air, F or the "Swoop" button sends it down for what the marker names, and the same again lets go. See "Riding tapirs and the giant eagle" and "How birds fly, and what the eagle carries".
- Diving: Jump toward water at least 1.35 m deep goes in head first. In a canoe, alone, Jump dives over the side. Hold Jump in the air, off a tree or a bird, to turn the fall into a dive.
- Lily pads: swim up to one and press Jump or Act to climb on. Act again sits. Walk or jump off.
- Touch: left thumb stick, drag anywhere else to look, tap a person or object for the wheel, double-tap a place to go there, Act / Jump / Run buttons. Attack and ⇄ (change weapon) appear once there is a weapon to use.
- The buttons a thumb plays with are `ThumbButton`s (`src/ui/ThumbButton.tsx`). They act on touch, not on click: a phone sends no click while the other thumb is on the stick.

## Hosting

- Live at https://two-currents.rcw24n6svr.workers.dev since 26 December 2026. Open link, no sign-in.
- Code: the private GitHub repo `feartheotters/two-currents`, branch `main`.
- Checks: `.github/workflows/check.yml` runs `npm run check` (both builds, tests, size limits) on every push and pull request.
- On 26 December 2026 GitHub would not start that check because of a billing problem on the account. Cloudflare now runs the same `npm run check` before it publishes, so a failure there keeps a bad version offline. Running it yourself before a push is still quicker than waiting to find out.
- Web host: Cloudflare Workers, files only, no server code. `wrangler.jsonc` holds the settings. The Worker's name must stay `two-currents`, the same as in that file.
- Already connected. If it ever has to be done again: Cloudflare dashboard, Workers & Pages, Create application, GitHub, pick the repo. Build command `npm run check`, deploy command `npx wrangler deploy`. Every push to `main` then goes live by itself.
- `public/_headers` lets browsers keep hashed files for a year, and asks search engines to stay away. `public/robots.txt` says the same.
- The code is private. The web address is not: anyone who has it can play. Cloudflare Access can put a sign-in in front of it.
- Saves live in the browser, per address. A save made in the Claude app or on another address does not carry over.

### Which build goes online

| Build | Command | Writes to | Published |
| --- | --- | --- | --- |
| Web build | `npm run build` | `dist/` | Yes. `wrangler.jsonc` says `"directory": "./dist"` |
| Single file | `npm run build:single` | `dist-single/` | Never |

Both write a page called `index.html`, so they must never share a folder. If they did, every visitor would download the 14 MB single file. Three things prevent it:

1. Separate folders, set by `outDir` in `vite.config.ts`.
2. `npm run check` makes the web build last. Each build empties its folder first, so the web build would win even in a shared folder.
3. `tests/published.test.ts` opens the page in the folder that `wrangler.jsonc` names. It fails if a bundle is written into the page, or if the page does not load `assets/index-<hash>.js`. It also fails if the folders or the order in points 1 and 2 change. `npm run check` runs the tests after the builds, so there is always a page to look at. Plain `npm test` before any build skips the page and still checks the folders and the order.

Cloudflare runs every check before it publishes. Its build command was changed from `npm run build` to `npm run check` on 27 December 2026. A failed test or a web build over its limit stops the publish, and the old version stays online.

- Where the setting is: Cloudflare dashboard, Workers & Pages, `two-currents`, Settings, Build, Build command.
- Deploy command stays `npx wrangler deploy`.
- The output directory has no box there. It comes from `wrangler.jsonc` and stays `./dist`.
- A change to these settings counts from the next push.
- A pull request gets a preview address of its own, posted on it by Cloudflare. That needs the `previews` block in `wrangler.jsonc`. The preview runs only `npm run build`; GitHub's check runs the tests.

## Layout

```
src/sim/      Pure simulation. No three.js, no DOM. Everything here runs in tests.
src/view/     three.js. Builds meshes from the sim layout and draws the sim state. Never changes state.
src/app/      Glue: game loop, input to intents, picking, scene camera, audio, UI store, debug handle.
src/audio/    Makes every sound from numbers, and works out how each is heard. No browser needed, except studio.ts.
src/ui/       React overlay. Reads the zustand store. Never runs per frame.
src/data/     Content: places, rules, residents, garments, affordances, stats, prose, scenes, images.
tests/        Vitest suites.
scripts/      Asset pipeline, the page that takes stills, and the test flight (flight.ts).
tools/        Blender scripts that generate, retarget and simplify realistic bodies. See tools/README.md.
build/bodies/ Output of those scripts, before packing. Not in git.
```

Rule of thumb: content goes in `src/data`, behaviour in `src/sim`, pixels in `src/view`.

## State shape

One plain JSON object, `GameState` (`src/sim/types.ts`). It is the whole save.

```ts
{
  meta: { version: 2, seed, rngState, sessionId, tick, journalSeq, spawnSeq },
  config: { content: { heat: 'plain' | 'warm' | 'explicit' } },
  phase: 'menu' | 'playing' | 'ended',
  playerChar: 'yara' | 'kaue' | null,
  clock: { hours, seconds, speed },          // hours since midnight of day 1
  world: { trailResonance, communityTrust, waterLevel },
  characters: {                               // per lover
    yara: { stats: { endurance }, personal: { longing, warmth, arousal, intimacy, exposure }, inventory: string[] },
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

`AgentState` holds `body` (position, velocity, mode foot/swim/canoe, and `boat` while in a canoe: the seat, the stroke, the spin, and `step` while getting in or out), `appearance` (`layers`, `nudity`, skin, hair, scale), `needs` (rest, hunger, social), `relationships` (toward every other agent), `task`, `anim`, `speech`, `sighting`.

Stats

- Stat keys are a registry in `src/data/stats.ts`. Scopes: `world`, `character`, `personal`.
- `arousal`, `intimacy` and `exposure` are in the registry and the dev panel only. Nothing raises, lowers or reads them yet, and the main HUD does not show them. Their names are fixed.
- `MOMENTARY` in the same file lists stats that describe this moment, not the story so far. Today that is `personal.exposure`. A save leaves them out, and loading sets them to their starting value. They do not decay by themselves yet.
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

Heat variants: add an entry with `variantOf: '<base id>'` and `heat: 'warm'` or `'explicit'`. A level with no variant falls to the next one down: explicit, then warm, then plain, then the base line. A variant with no words counts as missing. The settings screen offers all three (`HEAT_LEVELS` in `src/sim/config.ts`). New games start on `warm` (`DEFAULT_HEAT`). A saved game keeps its own level. `explicit` has no lines yet, so it reads the same as `warm`. `config.content.heat` picks the level. `config.content.variantOf(id)` returns the id to render. `narrate(id, vars)` renders it.

## Scene format

- A scene is a list of beats. Each beat may have `camera`, `proseId`, `choices`, `effects`, `when`, `stage`, `dark`.
- `camera` is `{ target, framing, duration }`.
  - `target`: `player`, `companion`, an agent id, a world object id, or a place key (`bluff`, `port`, `pier`, `island`, `causeway`, `river`).
  - `framing`: `close`, `medium`, `over_shoulder`, `wide`, `orbit`, `high` (shot table in `src/app/cinema.ts`).
  - `duration`: seconds to ease in. A beat with no prose and no choice lasts this long.
- `when` and `requires` are conditions: `{ actor, hasItem, stat, min, max }`.
- The runner (`beginScene`, `advanceScene`, `chooseOption`, `skipScene`) is pure. Replays change no stats.
- Scenes play as an overlay over the live world. The towns keep moving; the clock and player pause.
- Every ending resolves by playing a scene id: `ending_a`, `ending_b`, `ending_c`. There are no ending components. `dueEnding` (`src/sim/endings.ts`) picks the id.

Staged scenes

`src/data/scenes/river.scene.ts` (`river_night`) is the worked example: firelight, the river, a cut to dawn. It is not part of the story yet. Play it from Dev, World, Play scene.

- `stage` on a beat puts both lovers on marks at a spot of its own, with an hour, a water level and a camp fire. It stays until another `stage`, or the end of the scene.
  - Places are metres from the middle of the set: `right` along the shore, `out` over the water. `depth` is the water a person stands in.
  - `src/app/stage.ts` remembers the world and gives it back exactly. While a set is up, the simulation leaves both lovers alone, and a save is of the world as it was before.
- `hold` on a mark is how someone holds themselves on top of their animation: `lean`, `gaze`, `bow`, `tip`, `hands`, `reach`, `eyes`, `smile`. `src/view/hold.ts` works it out each frame from where the other person really is, so hands meet on any two bodies.
  - A hand can be `held`, `beside`, or on the partner's `cheek`, `shoulder`, `arm`, or `over_hand`.
- `lens` on a camera beat is a close shot: what it is centred on (`face`, `chest`, `hand_l`, `hand_r`, or a place on the set), the angle, the distance, and `size`, the metres across the short side of the screen. The same shot works on a phone and a desktop.
- `dark` brings the screen to black for that beat. A change of hour or clothes must have one before it. A test checks this.
- A beat with no words shows no box, and moves on by itself.

## The map

- Each lover finds a bark-cloth map on a stake a few steps from where they set out (`map_roll_yara`, `map_roll_kaue`). Taking it adds the tool `bark_map`. A hint points to it after the opening.
- Tools live in `characters[id].tools`. They are kept for good and take no room in the pack. `TOOLS` in `src/data/items.ts` lists them.
- `state.map` holds the ground walked (`seen`, in cells of 20 m, 110 a side), the player's `pin`, and the last `rumour` of the other lover. `src/sim/mapping.ts` is the whole of the logic. High ground shows more.
- The picture is drawn in `src/ui/MapView.tsx` from the terrain, in sheets of 110 m, each painted when someone first needs it. It goes round like the world. The first valley shows pale until walked; beyond it the map is blank until walked, and a place's name is written once it has been found: land, forest, the river at today's height, the ground the flood will still take, houses, trails in the colour of how they stand today, signs, fires, canoes.
- The big map: M, or tap the small round map on the HUD. Tap to put a mark down, tap it to lift it. Zoom, drag, key, share of the world walked.
- **The goal pin.** The step being asked for (`askedNow(state).marks`, the nearest first) has a pin on both maps and a dotted line from the player to it, the shortest way round the world. Past the edge of a map it is an arrow on the rim (`onRim`). Other places that would do have smaller pins. Under the small map, `GoalChip` says who or what it is and how far off; without the map it says where the map hangs.
  - Where a step can be done is `placesFor` in `src/sim/whereTo.ts`: the step's own `marks` if it has any, or else worked out from what it still lacks (people not yet won over, the nearest herbs that are not picked clean, a mortar once there is something to pound). A new kind of `Goal` needs a case in `placesOf` there. Steps with no one place (dawn, wonders) are listed in `tests/whereTo.test.ts`, which fails for any other step without a pin.
- To draw another kind of object on the map, add a row to `MAP_MARKS` in `src/data/mapMarks.ts`.
- Older saves get a blank map and no tools. Saves stay at version 2. A map from a smaller world is fitted into the middle of this one (`refit`).
- A quick tap where the touch stick lives now picks what is there. Before, things on the lower left of a phone could not be tapped.

## The planet, and how to make it bigger

The world is a square, 2,200 m a side, whose edges are joined: walk east long enough and you come back from the west, and the same north and south. It looks round because everything is drawn a little lower the farther off it is. The simulation knows nothing of that curve: to it the ground is flat.

- **Places keep their coordinates.** x and z run from -1100 to 1100. The first valley, with both towns and the island, is the middle 600 m and is unchanged. Object ids and their order are unchanged too; new things are added after the old ones.
- **`src/data/planet.ts`** has the size and the sums. Never take one x from another and use the result as a distance: go through `gap`, `apart`, `nearTo` or `wrap`, or through `distance` in `sim/math.ts`, which does. Otherwise it takes the long way round the world near the seam.
- **Rivers** (`src/data/rivers.ts`): the Blackwater runs right round from east to west and the clear river from north to south. They meet in the first valley.
- **The land beyond** (`wildHeight` in `sim/terrain.ts`) is made of noise that fits the world a whole number of times (`roundFbm`), so it has no seam.
- **Going right round** sets the flag `went_round` once. Finding a place sets `found_<id>`. Each writes a line in the journal (`src/sim/discovery.ts`). Story code can read the flags.

**To add a place:** a file in `src/data/regions/` (see `types.ts` for what it can hold: the shape of the ground, how it looks, how much forest, trails, things, houses, boulders, plants), a line in `index.ts`, and a line `found_<id>` in `src/data/prose/regions.prose.ts`. Ground, forest, route finding, collisions, the map and the discovery follow from it. Keep things that are built at least 330 m from the seam, because they are drawn in one place only; a test says so if you forget. Trails may cross it.

**To make the world bigger:** set `WORLD_SIZE` in `planet.ts` to a larger multiple of 1100, and give the new land some places. Today's places stay where they are, except that the far side of a trail or river that crossed the seam moves out with it: look at the trails in `regions/` whose numbers go past 1100. Cost while playing does not grow, because only what is near is drawn. Loading takes about half a second longer for each doubling of the area, for the trees.

**How it is drawn.** `src/view/roll.ts` keeps what is near the camera in patches of 50 m and makes new ones a little at a time, all within 1.5 ms of a frame. The ground (`terrainMesh.ts`), the forest (`forest.ts`, `planting.ts`) and the two pictures of the land that shaders read (`landWindow.ts`) all use it. `src/view/curve.ts` bends everything: three.js materials by themselves, and any shader written by hand has to include `BEND`. A shader that works out where a dot is in the world from the camera has to add `dropOf` back. `seam.ts` puts people and canoes across the seam where they look to be. `zones.ts` keeps houses and posts of one place out of the frame of another, and draws them across the seam when they are seen from there. `CURVE_RADIUS` is how strongly the world curves. At 5,200 m the horizon is about 690 m off from an eagle at its highest. Change it together with `farTrees` in `QUALITY`, or the land will end before the trees do.

**The view from up high.** Three things end together, and have to: the forest (`farTrees`), the ground (`COARSEST` in `terrainMesh.ts`) and what the haze lets through (`hazeAt` in `air.ts`). On the ground the haze is as thick as it always was; 38 m above it, it has thinned until the last trees are just gone.

Nobody lives beyond the valley yet.

## Going places and greeting

- Double click or double tap: the player goes there. `src/app/input.ts` spots the second tap, `placeAt` in `src/app/picking.ts` turns it into a place, and `src/sim/travel.ts` finds the way. It travels as `travel` on the `InputIntent`.
  - Under 5 m they walk, further they run, and with Run on they sprint (`RULES.strollMetres`). In a canoe they paddle, to the water nearest the place.
  - A house means its door, a trunk its foot, the sky "that way". A double tap on a person or object goes up to it.
  - Where there is no dry way they swim (nav mode `swim`), but not further than their endurance allows.
  - Any steering ends it. `src/view/travelMark.ts` draws the ring at the end of the way.
- Tapping someone within 8 m (`RULES.hailRange`), or pressing Act on them, runs the `greet` interaction at once. They stop, turn and wait for as long as the wheel is open, then go back to what they were doing. `src/sim/attention.ts` does this from `attend` on the `InputIntent`.
  - People further off, or asleep, get the wheel with Greet on it, as before. Someone in a fight cannot be greeted, and a blow ends the waiting.
  - Going somewhere calls off an attack on someone; pressing attack stops the walk.
  - Neither starts while the player is up a tree.
- Nothing up on a deck is in the way of someone underneath it. Anything solid that stands on one has the deck's height as `floor` in its collider (walls, rails, pots, posts), and `resolve` and `clearance` pass over it for feet more than `UNDER_DECK` below. Give new solid things on a deck their `floor`, and give `resolve` the height of the body. `buildingAt` takes a height for the same reason.
  - `NavMode` `under` finds ways between the stilts. `walkTo` picks it for whoever is not on a deck. From under a deck up onto it, the way leads round by the foot of the ramp.
  - The view stays between the water and the boards (`CAMERA.underDeck`), and a tap from down there means the water, not the deck overhead.
  - The shore end of the ramp, where no head would fit, is closed from below (`low`). `tests/under.test.ts` holds all this.
- Nothing is offered through a floor. Someone under the pier or a stilt house gets nothing that is on the boards, and someone on the boards gets nothing under them. `floorBetween` in `src/sim/floors.ts` decides, and `affordancesFor` asks it, so it holds for the Act key, taps, the wheel and a guest alike. Someone beside a deck can still talk to a person on it once the river has risen near the boards.
- Nobody walks, swims or rides through solid things. Walls and trunks are in `src/sim/colliders.ts`, which also decides where things are planted. Everything else is in `src/sim/solids.ts`: canoes, people, the bigger animals, kapok and igapó roots, fires, racks, hammocks, pens and pier stilts. To make a new thing solid, add it in `addThings`, with the height it starts and ends at. A step never ends deeper inside a solid than it began, and whoever is inside one is eased out, so nobody is trapped or thrown. Whoever follows a path slips round what they meet, and is not caught on a `jamb`. Paths cost more past a `wide` solid but are never shut by one. A resident who stands in a player's way steps aside (`giveWay`). Young trees are solid on High only, and not with two players (`youngStems`). Bushes, mats and low seats can still be walked over.

## Going from hearth to hearth

- Standing at a hearth makes it known for good: within 5 m, on its own floor, with no wall between. Flying over it or swimming under it is not enough. `state.map.hearths` holds the ids, so in a room each player has their own (`src/sim/hearths.ts`, numbers in `src/data/hearths.ts`).
- At any hearth, once another is known, the wheel has Travel (`journey`). It opens the map with a list of known hearths, nearest first. Someone without the map has only the list. The second pick goes along as the affordance's `arg`, so a guest needs nothing of its own.
- Only the world's hearths count, not fires set in the forest (`blaze`). A hearth need not burn. One under water can be neither left nor reached.
- They have to be on foot, with nobody fighting and nothing hunting them. What they carry comes along; animals and canoes stay. It takes no game time. After the lovers have met, the other one catches up by `followPartner`.
- They reach for the fire first: `task.journey` says where to and when. Any steering calls it off. `stepJourney` does the move, and clears `world.laps`, so that it does not count as walking round the world. `src/app/veil.ts` keeps the screen black over it.
- Saves from before this have no list. Each fire on ground they had already seen then counts as known.
- A new hearth in a region file is included by itself. Give its `label` a name of its own.

## Using things

Every prop in the world can be used. `tests/uses.test.ts` checks that no object is without something to do.

- `src/data/uses.ts` says what each kind of prop is (`PROP_USES`), and holds the numbers (`USES`), what baskets and trading mats give, and the fishing rules (`FISHING`).
- `src/sim/useObjects.ts` turns every prop from `sim/decor.ts` into a target, and adds fishing stakes, mussel beds and pens, clay banks, copaíba trees and the drumming root. All of it is worked out from the terrain.
- `src/data/affordances.ts` says what can be done with each type. `src/sim/uses.ts` has one small handler for each action.
- To give a new prop a use: a row in `PROP_USES`, a row in the affordance table, and a handler if it does something new.
- Tools (`TOOLS` in `src/data/items.ts`): map, fishing bow, cast net, hand line, paddle, water gourd, sleeping mat. Bows, nets, paddles, gourds and mats hang in the houses. The line is woven at the loom from two palm fibres.
- Items change into others: `cooksTo` (hearth or cooking pots, one firewood), `driesTo` (drying rack or mat, four hours), `poundsTo` (mortar).
- Strengthening dishes (`src/data/dishes.ts`) are cooked from several things and one firewood, with the same Cook action; its `arg` is then the dish. `lifts` on the item says which bar it fills and raises, by how much and for how many minutes of play. `src/sim/meals.ts` does the eating and the wearing off. What is at work is in `characters[id].raised`, and `maxOf` in `src/sim/stats.ts` gives the limit of a stat right now: use it, not 100 or 10. A weaker dish fills the bar but does not replace a stronger one.
- Cacao: every tree with the species `cacao` can be picked, and no other plant shows pods. `addCacaoTargets` in `src/sim/wilds.ts` makes the targets, `addWildCacao` there plants the ones in the forest, and `src/view/pods.ts` draws the pods, so that they go when picked and come back after `RULES.forage.podsHours`. The trees are in the layout, not in `understory`, so Low and High, and two players in a room, have the same ones. The young cacao that High adds between the tall trees has no pods. Other plants are still picked only where `addForage` chose them.
- `leaves` on an item is what eating it leaves in the pack: a cacao pod leaves its seeds, for the porridge or to trade.
- New items go at the end of `ITEMS`: a drying rack saves the place of its item in that list.
- The pack holds 8 kinds of thing, and 3 more for each basket or pot in it (`room` in `src/data/items.ts`), up to three of each (`USES.carriersInUse`). Those in use take no place themselves; a fourth is goods and does. `wouldSpill` in `src/sim/pack.ts` says whether parting with one would leave things with nothing to carry them in, and dropping, giving and trading ask it first. Each town spares one basket from its stacks. A save from when the basket was a tool turns it into an item.
- The pack panel (`src/ui/Pack.tsx`) has a tab for each `kind` of item, and one each for tools and clothes. A new item needs a `kind`.
- `src/ui/ItemIcon.tsx` shows a thing's picture. The pack, the trade sheet and the list of things to give or use all use it.
- The Pack setting (`packView`, kept in the browser by `src/app/packView.ts`) is `icons` or `words`. With `icons`, `src/ui/IconBar.tsx` keeps a row of what is carried and the tools at the bottom during play. Tapping one opens a small card with what can be done with it. The full pack opens from the end of the bar, the Pack button or I, and with `icons` it shows no words either: names are `aria-label`s, and tapping an icon opens the same card (`ThingCard`). With `words` there is no bar, and the full pack has names, notes and buttons on every card. The bar moves its own scrolling, because a browser does not scroll for a second thumb while the first is on the stick.
- The pack holds kinds of thing, not single things. `inventory` is still a plain list with one entry for each thing, so old saves and co-op need nothing special. `src/sim/pack.ts` groups it: `stacksOf` for showing it, `whatFits(state, charId, coming, going)` before anything is added. There is no limit to how many of one kind fit. Anything that swaps one thing for another has to ask `whatFits` first, because the last of a stack may not be what is leaving.
- Things can be put down (`src/sim/drops.ts`, drawn by `src/view/drops.ts`). They are kept in `state.dropped`, saved and shared with a guest, and lie there until someone takes them. One pile is one kind of thing, drawn as one mesh per material with five things in it at most. Nothing can be put down in water, in a canoe, up a tree or on a lily pad. What the flood covers can be swum to: light things float where they are, and heavy ones (`SINKS` in `src/data/afloat.ts`) stay on the bottom. Tools cannot be put down; they take no place. Picking up a pile is never theft: its action is `pick_up`, not `take_…`.
- From the pack: eat, drink from the gourd, unroll the mat and rest, put down. These go through the same affordance system, with the target `self`.
- Taking from the other town's houses without a friend there costs community trust, once for each town.
- Fishing (`src/sim/fishing.ts`): tap a fishing stake, wait for the float to go under, then Act to strike. Too soon or too late and it is gone. Bow by day, net any time, baited line for the big fish and the night fish. `state.fishing` holds the line.
- Mussel beds lie at three heights. The flood puts the low ones out of reach. A pen seeded with two mussels gives five, ten hours later.
- The drumming root on the island: if the other lover is within 330 m, trail resonance goes up, twice a day at most.
- Each lover has a craft of their own (`src/data/skills.ts`): Yara weaves baskets from 3 arumã cane and 1 palm fibre, anywhere dry, from the pack or at the loom. Kauê shapes a pot from 2 clay at the kiln, then fires it with 1 firewood. The affordance rule `lover` keeps each to its own. `flags['<lover>.made_<item>']` counts what was made. The other's work can be got by trade.
- Arumã cane grows in six stands on wet ground above the flood (`aruma`). One cut gives three, and it grows back in four hours.
- Feeding a fire with firewood doubles the rest it gives for six hours.

## What the flood does to things

- The landing at Igapó-Açu lies at 1.6 m. The river comes over it at noon on the second day and stands 1.4 m deep at the crest. Everything else people have put down stays dry.
- `src/data/afloat.ts` says what floats (`FLOATS`), at what depth it comes loose, how deep it rides and how far it drifts. What is not named there stays on the bottom: clay, stone, and posts set in the earth.
- Nothing about it is saved. `driftOf(id, level)` in `src/sim/afloat.ts` works out a thing's place from the water level alone, so saves and both players in a room agree. When the river falls, things settle where they came from.
- `describeTarget` gives the place where a thing floats now, so tapping, the Act key and the walk or swim to it follow. Colliders of things that drift stop counting once they float (`floatsAt`).
- `src/view/afloat.ts` moves their corners inside the merged meshes, so floating costs no draw calls. Parts are marked with a `FloatTag` through the last argument of `Batch.place`. Bobbing, and giving way to a swimmer, are only looks.
- Fires: `flameOf(state, hearth)` in `src/sim/fires.ts`. Water 5 cm over the bed puts a fire out. It burns again six hours after the ground is bare, or at once if a player lights it with firewood. Use `isLit` before anything that needs a fire.
- Affordance rules: `dry` (the target is out of the water) and `lit` (the fire burns).
- Someone sitting or lying gets up when the water over their place is 10 cm deep.
- `tests/afloat.test.ts` holds these.

## Fires, torches and fires in the forest

- The flames are filmed, not painted. `tools/bake_fire.py` burns a small wood fire in simulated air and writes its light to one sheet, `src/assets/tex/flames.webp`: 64 frames from the front, 64 from the side. `src/view/flames.ts` plays it on upright cards, blends each frame into the next, colours the glow by how hot it is (soot, from dark red to pale yellow) and lets tall fires play slower than small ones. No two cards start at the same frame, and half are mirrored. All flames, smoke and sparks in the world are three draw calls.
- `src/view/fires.ts` lays the hearths and says what burns. Two lights serve the whole world: they go to the fires that light most of what the camera sees. `flicker` gives light the rhythm of a fire of that width.
- `instanced()` gives a mesh a copy of its material. Change uniforms on `mesh.material`, never on the one passed in. Every fire stood still for four days because of this; `tests/torches.test.ts` now reads them from the meshes.
- Torch: everyone has one, whatever is in `tools` (`toolsCarried`). `characters[id].torch` is `{ until, left }`: the hour it burns out while lit, or the hours left while it is not. Rules in `src/sim/torches.ts`, numbers in `src/data/fires.ts`. It lasts 12 hours. It takes from a fire, or from the drill anywhere dry. Water, a weapon, climbing, swinging, going down and resting put it out. Firewood makes a spent one new. Jaguars keep off it as off any fire.
- On the screen it is in the left hand (`src/view/torch.ts`), stuck in the ground while both hands are busy, and in the bow of a canoe. Its light falls off more slowly than in nature (`decay`), or the bearer's face would burn out to white.
- Small fires: `state.blazes`, set with `set_blaze` while the torch burns. A fire creeps 2.7 m through the leaves, burns about seven hours, and leaves black ground for thirty. It can be cooked at, fed and put out; rain and the river put it out. It is refused near houses, boats and other fires, on bare or wet ground and in rain. It hurts bare feet, and animals leave. It never spreads further and never burns a tree.
- How far one has crept is worked out from `lit` and the clock (`src/sim/blazes.ts`), so nothing in the state changes as it burns and co-op sends it once. `src/view/blazes.ts` draws it. Small plants inside the burnt ground vanish in the leaf shader (`scorchPlants`), for the six nearest.

## Handling things

Whatever the player uses is moved by their hands: the person reaches, steps up, bends, takes hold, and the thing goes with the hands.

- The sim says who is doing what. `handle(state, agent, move, thing, at, options)` in `src/sim/handling.ts` writes `task.using`: the move, the thing, a second thing, when it began, how long it takes, and where. It is plain data that stays the same until it ends, so a co-op guest sees it. Walking off ends it.
- The result still counts at once. Only what is seen waits: `notYet(state, objectId, 'taken' | 'placed')` is true until the hand is there. The moments are shares of the move in `src/data/handling.ts`, which also holds how long each move takes and where on a thing a hand goes (`HAND_AT`, `HAND_NEAR`).
- `src/view/handling.ts` plays it. `MOVES` gives each move its places for the hands, at shares of its time, and what is carried from when to when. The body bends as far as the hands need, one foot steps up if that is not enough, and both feet stay on the ground.
- `src/view/things.ts` has a model and a grasp (one hand, two hands, or a pole) for every item and tool. A new item needs a row in `BUILD`, and one in `GRASPS` if it is not small. A test fails without the model.
- `src/view/pieces.ts` takes single things out of the merged props. Parts wrapped in `loose('carry_basket', parts)` in `props.ts` can be hidden and copied into the hand, with no extra draw call while they lie there. A tool that was taken stays gone from its pile. Things that grow back show again when they do.
- Actions with `close: true` in `data/affordances.ts` are done from right beside the thing, so the player walks up to it first.
- To animate a new action: call `handle` (or `doing` in `uses.ts`) in its handler, with a move from the table. For a new move, add its time to `HANDLING` and its places to `MOVES`.
- Cost: about 0.15 ms a frame for the one who is doing something (Node, on a cloud machine), and a few draw calls for what is in the hands. Not measured on a phone.
- `tests/handling.test.ts` holds these.

## Appearance contract

- `createCharacter(variant, opts)` (`src/view/character.ts`) builds any character. `variant` is `'masc' | 'fem'`. `opts` is `{ id, appearance, metrics? }`.
- There are two realistic bodies, one per variant. They share bone names and one animation set. Variation is face, skin tone, hair, scale, proportions and garments.
- Garments are separate meshes in six slots: `head`, `face`, `torso`, `legs`, `feet`, `adornment`. Each slot clears on its own. Definitions are data in `src/data/garments.ts`.
- The character record carries `appearance.layers` and `appearance.nudity`.
- `nudity` has two states. `clad`: dressed. `under`: down to the cotton underlayer.
  - `setUndressed(state, id, true)` goes to `under` and keeps the clothes. `false` puts them back on.
  - Otherwise it follows the clothes: `clad` if `torso`, `legs` or `feet` holds a piece, `under` if none does. Putting on clothes means getting dressed.
  - Older saves have a yes-or-no `undressed`. Loading turns it into a state, and any value the game does not know is worked out from the clothes. Saves stay at version 2.
- `resolveAppearance(charId, { layers, nudity })` (`src/sim/appearance.ts`) returns `{ variant, skin, hair, hairStyle, scale, nudity, undressed, pieces, hidden }`. `undressed` is `nudity` as a yes or no.
  - `pieces` are the garments to show, in layer order.
  - `under` hides `torso`, `legs`, `feet`. `head`, `face` and `adornment` stay. Layer ids are kept, so dressing again restores them.
- `character.applyAppearance(record)` rebuilds only the garment meshes.
- To add a garment: add a row to `GARMENTS` with a `shape` (`shell`, `skirt`, `rings`, `pendant`, `soles`), a `fabric` and a `fitProfile`. No code changes.
- `fabric` (`src/view/fabric.ts`) is what it is made of. Cloth, plaited palm and fibre use pictures the houses already load, so they cost no memory. Body paint is a stencil drawn in code, with skin between the lines.
- `src/view/skirtSwing.ts` makes skirts swing. A skirt has a small skeleton of its own: hips, waist, and a front and a back panel for each thigh. A panel follows its thigh late and settles, moves outward freely and hardly at all into the leg. `LOOSE` is how lively cloth and fibre are. Only people in full detail have it.
- `src/view/drape.ts` shapes skirts and headbands. A skirt is one open sheet that wraps past a full turn, with uneven folds. Each point of it follows the leg as much as the skin beneath does, so it lies over the thighs of someone sitting.
- Every garment mesh needs `uv` and `color`. Without `color` it is drawn black. `tests/look.test.ts` checks this.
- A `pendant` is skinned: each point of its cord moves with the skin it lies on. The cord is laid where a line from inside the neck leaves the skin, because the bodies have a mouth and throat inside that would otherwise be met first.
- `shell` garments are cut from the wearer's own surface, straight along the edges of their bands. The mesh does not need edge loops there.

## Packed pictures for Low

A `.webp` opens to 4 bytes per dot in graphics memory. A `.ktx2` stays packed there, at half a byte to one byte per dot.

- `src/view/packed.ts` loads the `.ktx2` files. If one fails, or the browser cannot unpack them, the `.webp` is used, and the console says so.
- The choice is made once, when the game opens. Changing Low or High while playing keeps the pictures already loaded.
- After changing anything in `src/assets/tex`, run `node scripts/compressTextures.mjs <name>`. `tests/packed.test.ts` checks that every picture has a packed one of the same size, but it cannot tell that a packed one is out of date.
- `clouds`, `foliage_data`, people and hair stay as `.webp` everywhere. The script says why.
- The red earth uses a finer packing, because the usual one gave it green and pink specks.
- The single file leaves the packed pictures out, so it uses the `.webp` files on both settings.

## People

Everyone is realistic: both lovers and all fifteen residents. The mannequins are gone from the game. They are in the git history up to commit `ac78162`.

Files, 4.68 MB inside the page

- `src/assets/models/masc.glb` and `fem.glb`: skeleton, near and far meshes, face shapes. All 22 clips are in `masc.glb`.
- `src/assets/bodies/`: per body, a colour, normal and packed map, plus colour and normal for an older skin. One hair sheet, `hair.webp`, serves both bodies.

How a person is drawn

- Two materials (`src/view/bodyLook.ts`): solid (skin, underlayer, eyes) and cut-out (hair, brows, lashes). So two draws, plus one for the shadow.
- The packed map says what each texel is. A person's skin tone never stains the eyes or cloth.
- The nearest five people within 15 m get full detail. The rest get the crowd version. The rule is in `src/view/characters.ts` (`NEAR`, `MOST_NEAR`).
- To compare speed: Dev panel, Body tab, "Full detail up close: On / Off".

| | Near | Far |
|---|---|---|
| Triangles, body with teeth | 29k | 7.5k |
| Triangles, hair with brows and lashes | 1.6k to 4.7k, long hair 9.3k on Low and 12k on High | 0.7k to 2.2k |

Skin and eyes (`src/view/bodyLook.ts`)

- Light soaks a little way past the edge of a shadow, red furthest. `SOFT_LIGHT` holds how far. More than about 0.2 of red looks like sunburn.
- Pores and patches of redder or oilier skin come from one small picture made in code (`src/view/skinDetail.ts`).
- Eyes are worked out for each dot in `EYE` (`bodyLook.ts`): a white with veins, a cornea that bends what is behind it, an iris from a picture made in code (`src/view/iris.ts`), a tear line, and the shade of the upper lid wherever it has come to. The eye picture in the sheet is no longer used. No extra draws.
- `src/view/eyelids.ts` rebuilds the blink when a body is made ready: the upper lid rolls over the eyeball and lands on the lower one. The model's own blink stood well clear of the eye. `blinkHalf` bends the way there, because a shape alone goes in a straight line. A shut lid takes its skin from under the eye (`CLEAN`); its own strip of the picture is five dots wide.
- `src/view/lashes.ts` puts single lashes where the model has cards: about 250 to a person, 1.3k triangles for the cards' 0.4k. Up close only.
- `src/view/pupil.ts`: pupils answer to the light where the player looks, after a fifth of a second.
- To look at an eye from close by: `npm run dev`, open `/scripts/eyes.html`, and call `look({ who: 'yara', lens: 4, eye: 0.03, face: { blink: 0.5 } })` in the console.
- `src/view/gaze.ts` picks who to look at: the person they are with, then the nearest one, with a glance away now and then. Only people in full detail do it. Nothing is saved.
- `src/view/standing.ts` is how someone stands with nothing to do: weight on one leg, that hip up, the shoulders the other way, a look about, and after five seconds perhaps a hand on the hip or both in front. `footing.ts` runs it for people in full detail, and puts the slack foot where it says. Hands that hold, use or react to something are left alone.
- A person can have a face picture of their own, laid over the body's skin (`faces` in `src/view/assets.ts`, `FACE` in `bodyLook.ts`). Today Yara, Kauê and Yacy do. For someone with the old skin, give `skin` in `PEOPLE` too, so the face matches that sheet. `tools/fit_face.py` makes it from a front and a 45 degree picture: it bends them onto the head by hand-set points and takes the light out. A new face needs its own points (`PEOPLE` there), and must be of someone who does not exist or has agreed.
- Brows and lashes have no shine. The flat cards showed as a white strip on a closed lid. The brows of a grey person are paler and softer than black ones, not white (`grey` in `bodyLook.ts`).

Faces

- `src/data/features.ts`: each person is a blend of `broad`, `narrow` and `old`, plus `grey` hair. It is not in the save, so old saves pick up any change.
- From `old: 0.6` up, a person also gets the older skin. Today that is the three elders.
- Ids that are not in the table get a stable face of their own.
- Only the front of the face moves for these, so every hairstyle still fits. Far versions all share one still face.
- Commit `9471c74` shipped these shapes empty: glTF-Transform 4 writes sparse normalized values as zeros, so everyone had the same face. They are now written as plain integers. The packer reads its own file back and stops if a shape is empty, and a test measures them.

Moving faces (`src/view/faceMotion.ts`)

- Four more shapes: `blink`, `open`, `round`, `smile`. Teeth sit behind the lips, and the inside of the mouth is painted dark.
- Blinks come about seventeen times a minute, irregular and different for each person, and carry on during scenes. Shut in 80 ms, held 50, open softly in about 250. Some stop a little short. A wide jump of the eyes brings one too. Lids follow the eyes up and down (`lidsWith`).
- Mouths follow the words in the speech bubble, letter by letter: open on a, round on o and u, shut on m, b and p, resting at commas and full stops. A long line is sped up to fit its bubble.
- Two residents chatting with nothing on screen take turns.
- A line's `mood` sets how much of a smile goes with it. Sleeping people, and a resting player, close their eyes.
- It is worked out from the state and the clock each frame, for people in full detail only. Nothing is saved.

The close-up (`src/app/talkCamera.ts`)

- When the player greets, chats, asks or gives, the camera eases in on the person answering, and back when they finish. From the normal camera on a phone, a face is about 15 pixels tall, too small to see any of the above.
- Walking or looking around ends it at once. People who call out in passing do not trigger it. It skips itself if a wall is in the way on both sides.
- Numbers are in `CAMERA.talk` in `src/data/rules.ts`.

Hair

- `hairStyle` picks one of four: `long`, `bun`, `cropped`, `short`. The woman's body has no `short`, so it falls back to `cropped`. No named resident needs it.
- `src/view/hairStrands.ts` works out which way the strands lie at every point and grows loose locks over the smooth shell of cropped hair and buns, in the same mesh. Cropped hair gets them only above its hem: the shell goes on below the hair in its picture, and locks there look like crumbs.
- `src/view/bodyLook.ts` shines light along the strands. The picture is divided by a blurred copy of itself, because it has the light of its own studio painted in.
- Long hair is laid in strips up close (`src/view/hairStrips.ts`): four layers from the parting down, darker the deeper they lie (`LAYERS`), and fine short hairs along the hairline. The shell stays underneath, drawn in and dark. From afar there is only the shell.
- Short hair is laid the same way in short strips that grow out from the crown like shingles (`SHORT`). They end at the hem in the picture (`HEM` in `hairStrands.ts`, set by hand). Cropped hair lies too close to the skin for this: the shell cannot draw back, so the strips showed as patches.
- `tools/draw_hair.py` draws the strips strand by strand into the top left of `hair.webp`. Run it after `npm run bodies`, which writes that sheet afresh. Where each strip lies is written in both files.
- Long hair moves by `src/view/hairFlow.ts`, for people in full detail. 17 guides hang from the head, each a chain of 8 links. Gravity, air, water and the head pull at them, and 14 rounded bars measured from the body (head, neck, trunk, shoulders, arms) and the ground or bed hold them up. About 0.1 ms a person on the cloud machine.
- The hair's shader (`HANGING` in `bodyLook.ts`) moves every strip with the two guides beside it, then pushes it out of the same bars. The attribute `hang` says where a point hangs. All of a strip follows the guides at its tip, and the side strips keep close to one guide: otherwise strips stretch across the shoulder where hair parts round it.
- The shell of long hair is cut short under the strips (`SHELL_ENDS`), because its straight hem showed. In front of the ears only strips go on, down to the chest (`FRONT` in `hairFlow.ts`).
- High draws more fine strands (`fine` in `LAYERS`, `fineHair` in `quality.ts`). They are last in the mesh, so Low only draws less of it.
- Each lock has a soft wave of its own, more toward the tips (`WAVE` in `bodyLook.ts`). How wavy someone's hair is, is `wave` in `src/data/features.ts`. Strips that end side by side are drawn together into locks (`LOCKS` in `hairStrips.ts`), and High adds short stray hairs (`STRAYS`).
- The shader bends hair in a curve through the links, and starts to bend it just before it touches the body. It pushes a strip to the side of a shoulder that its guide is on.
- Roots that show must start high on the head (`from` in `LAYERS`). Lower down, their tops show as a ragged line across the back.
- Hair gets wet in the river (not in rain): flatter, straighter, heavier and shinier. It dries in about two minutes (`DRIES` in `hairFlow.ts`).
- To change how it moves: `ALONG` is how much hair goes along with the head, `STIFF` how firmly it keeps its combed shape, `DRAG`, `GRIP` and `TOGETHER` the rest.

Builds (`src/view/build.ts`)

- `frame` (slight to broad) and `weight` (lean to heavy) in `src/data/features.ts`. Height, head, hands and feet stay the same, so every pose and clip still fits.
- Everyone with the same body still shares one mesh. A build is folded into the skeleton's `boneInverses`, so it costs no memory and no draws. Clothes are cut on the plain body, then the build is put on.

Feet (`src/view/footing.ts`)

- A foot on the ground is locked at the ball of the foot, and follows the height and slope there. Steps are as long as the speed needs. Someone who stands brings their feet together, shifts their weight, and takes small steps to turn.
- On the move, the knee keeps to the way the clip bends it, straight ahead. It falls a little outward only at ease or in a crouch (`loose` in `setFoot`, `src/view/hold.ts`).
- It runs for people within 32 m and only while they are on foot. Anyone readying a weapon keeps the clip's wide stance.
- `pace` in `src/data/animations.ts` is measured from the clips. If a clip changes, measure it again, or feet slide.
- About 0.2 ms a frame for eight people on a cloud machine. Not measured on a phone.

The underlayer

- Every body has a fitted cotton underlayer built into both meshes: a brief, and a breast band on the woman's body. The skin under it does not exist.
- There is no unclothed version and no switch for one. `under` shows the same body as `clad`, without the clothes. A test checks this, and that a made-up value in a save changes nothing. Keep it for any body added later.
- A close-fitting garment lends its colour to the piece beneath it, so the two read as one. Under a skirt the underlayer is a dark shade of the skirt.

Shared clips

- The clips belong to `masc`. Its rig and `fem`'s differ by one fixed turn per bone. `scripts/packBodies.mjs` solves for those turns and stores them in `fem.glb`; `src/view/sharedClips.ts` applies them at load.
- Checked against a direct conversion: half of all bone angles are within 0.01 degrees, 99% within 1.6, the worst 2.8.

Swimming

- `src/view/breaststroke.ts` makes the breaststroke when the bodies load. It takes the arms and legs of the library's `Swim_Fwd_Loop`, times them afresh (pull and breathe, kick, glide), and gives them a back, a head and a rise of its own. No model file changed.
- One stroke is 1.9 seconds at full speed, and slower when the swimmer is. The face clears the water once in every stroke and the mouth opens for air. The curves at the top of the file are what to change.
- `floatLine` on a character is where the water comes to on that body. `characters.ts` raises or lowers the swimmer to match, so both bodies float alike.
- Each stroke leaves two rings on the water, as the head comes up and as the legs kick. The splash is heard on the kick.
- `tests/swim.test.ts` holds these.

Climbing and falls

- `src/data/trunks.ts` holds the shape of every trunk and all the numbers: how fast people climb, how far they leap, what a fall costs. `src/view/trees.ts` draws the trunks from the same shapes, so the climber and the picture agree.
- `src/sim/climb.ts` finds the trunks, puts the body on the bark and moves it. `stretchOf` is how each tree differs from the next of its kind; the forest is drawn with it too. Change it there only.
- `src/view/climbPose.ts` puts hands and feet on the bark after the animation has run.
- A fall is measured from its highest point. The first 3 metres are free, then each metre costs 9 health. Deep water (1.6 metres or more) costs nothing. The cost goes through `hurtPerson` in `src/sim/combat.ts`, so falls and fights share one health value.
- `tests/climb.test.ts` and `tests/climbPose.test.ts` hold these. `SHOW=1` prints how far each hand and foot is from the bark.

Sitting in trees

- `src/sim/boughs.ts` works out where the boughs of each tree are, and which have room to sit (`perchesOf`). `src/view/trees.ts` draws the same lines. The shape of each crown is `CROWNS` and the rules for a seat are `PERCH`, both in `src/data/trunks.ts`. Palms have none, and some flat-topped trees have none near enough to the trunk.
- `src/sim/perching.ts` takes a climber onto a bough, along it, over to its other side, to the next one and back. The body stays in mode `climb` with `climb.perch` set. Ask `isPerched` or `seatUnder`, not the mode.
- `src/view/perchPose.ts` is the pose. It runs before `fighting.ts`, which turns the back and arms toward the mark.
- From a bough, weapons that carry (bow, spear-thrower, blowgun) work in every direction: `turnToAim` picks which way to sit, and the back does the rest. Other weapons reach only what is beside them. Animals come before people in `pickFoe`, and the one that would be hit has a sign over it (`markFromPerch`).
- The tree stays whole while someone sits in it. `src/view/clearView.ts` takes the camera round the trunk, limbs and twigs to the nearest place they can be seen from, and prefers ways with fewer leaves. It reads the wood from `limbsOf` in `src/view/trees.ts`, so wood added to a tree there has to be added to that list as well. While they sit, aim and steering go by `input.facing`, which is where the camera ended up, not by `input.yaw`.
- Only leaves give way in the line of sight, as they do on the ground. `lookOut` carries that on ahead of someone who has a weapon that carries.
- `tests/clearView.test.ts` holds the view. `SHOW=1` prints how often they would be hidden without it.
- `tests/perch.test.ts` holds these. `SHOW=1` prints how far the limbs are from the bark.

Rock

- `src/sim/boulders.ts` holds the shape of every boulder. `src/view/boulders.ts` draws it, `colliders.ts` keeps bodies out of it at the height they are at (`outline`), and `boulderTop` is the floor on top of it. Change the shape there only. They used to be circles narrower than the drawn stone, which is why people sank in.
- Bare stone ground (`look().rock` of a region) is counted as the flat faces that are drawn, not the smooth curve: `groundHeight` in `terrain.ts`. On a cliff the two are up to a metre apart. `GROUND_CELL` must stay the size of the fine squares in `terrainMesh.ts`.
- `src/sim/rockClimb.ts` finds the nearest face and how it lies, and moves the climber along it. Any new boulder, or any region with steep bare stone, can be climbed without more work. Numbers: `ROCK` in `src/data/trunks.ts`.
- `src/view/rockPose.ts` moves the limbs the way people climb: one sets off each quarter of a round, a foot steps up, the leg pushes until it is long, the hand across from it reaches on, and the weight goes over the standing foot. How far each limb goes depends on the distance climbed, not on time, so nobody folds up at any speed. Arms hold about 0.7 of their length above the shoulder. If you make climbing faster than about 0.9 m/s, lengthen `ROUND` too, or it looks like scurrying.
- Rock takes endurance (`climbEnduranceSec` in `RULES`): going up or across costs the same as swimming, coming down half, holding still a quarter. With none left nobody falls: they let themselves down and cannot go up until some has come back.
- `clearance` counts boulders unless told not to. The camera and arrows leave them out, because `standingHeight` already has them.
- `tests/rocks.test.ts` holds these, with how far the elbows and knees open. `SHOW=1` prints the numbers.

To add another body

1. Add a variant to `tools/gen_bodies.py` and a base height to `scripts/packBodies.mjs`, then follow tools/README.md.
2. Add its measurements to `BODIES`. The tests print the measured values if they are wrong.
3. Load it in `loadAssets`.

## Trading

At the port's trading mats and with residents, the player picks what to give and what to get on one sheet (`src/ui/Trade.tsx`).

- Every item has a `value` in `src/data/items.ts`. A new item needs one. Tools are kept for good and are not traded.
- The two sides must be comparable: within 15% of the larger, or 1 point (`TRADE` in `src/data/uses.ts`). Until then the Trade button is off, and once one side holds something, only what is comparable, or part of something that is, can be picked on the other.
- A mat counts everything at its plain value and never runs out. A resident counts what they are given by their `rate` and `likes` (`tradeWorth`), and has one of each of their goods.
- At most 4 of one kind change hands at once, and the same kind cannot be on both sides.
- Rules: `src/sim/trading.ts`. The sheet and the handlers both ask `judge`, so a trade that went stale while the sheet was open is refused. The deal travels as the intent's `arg`, such as `dried_fish*2>painted_pot*1`, so a guest in a shared world trades the same way.
- `tests/trading.test.ts` holds these.

## What residents are like

Each of the fifteen has a temperament: a row in `TEMPERAMENTS` (`src/data/temperaments.ts`). What they say is in `src/data/prose/voices.prose.ts`, one block each, with ids by convention (`greet_<id>_warm`, `no_<id>`, `tell_<id>` and so on).

- `regard` moves their first feeling toward a lover, `warms` how fast kindness counts, `outgoing` how readily they call out and chat, `talks` how well they must think of you before they sit and talk.
- `honesty` is how they answer Ask: `plain`, `guarded` (will not say), `muddled` (vague place and hour) or `misleads` (names the wrong place). From the feeling `trusts` up, everyone tells the truth.
- Trade (`barter`): each carries their own goods, one of each, back after 24 hours. `rate` is how generous they are, `likes` what they prize. How a trade is put together is under "Trading" below.
- Favour (`favour`): what a friend is good for. A tool, an item, tending, which crossings are open, or where the other lover is now.
- The wheel shows how they feel about you, and their nature once you have chatted.
- Rules: `src/sim/temperament.ts` reads, `src/sim/dealings.ts` acts. Memory is in `state.flags` (`caught_`, `favour_`, `sold_`, `false_by`, `false_at`). No new save fields.

False word cannot spoil the story. It is only about where the other lover was seen, never about water, crossings or a task. The place is dry and can be walked to and back. It comes out when the player gets there, hears truer word, or finds the other lover; then the mark leaves the map. Whoever is found out never misleads that lover again, and nobody does once the story after the flood has begun. Gifts are never refused, so every `gave` goal can be met. `tests/temperament.test.ts` holds all of this.

To add a resident's temperament: a row, a block of lines, and nothing else. One without a row gets `PLAIN_FOLK`.

## How people react

People notice what a player does near them and react to it, each in their own way. It holds for whichever player does it.

- `src/data/reactions.ts` is all the content. `MANNERS` gives each resident `nerve`, `mirth` and `care`, 0 to 1. `DEEDS` lists 29 things that can be noticed (a fall, a swing at the air, a visit after time away), from how far, and the rules for who does what. The first rule that fits is used. `RESPONSES` is what each of the 19 reactions is made of: feet, hands, face, seconds. `REACT` holds the numbers.
- `src/sim/reactions.ts` runs once a tick after the fighting. It works out the deeds, asks who saw (in front of them, no wall between) or heard, and moves whoever stopped. A reaction starts 0.2 to 0.6 seconds after the deed.
- `src/view/reactPose.ts` turns the head and moves the hands and face, on top of the animation. `src/data/prose/reactions.prose.ts` has the words: `re_<say>_<id>` is one person's own line, and `re_<say>_1`, `_2` are anybody's.
- `state.reactions` holds who is reacting to what, and is saved. What people remember seeing (`world.notice`) is not.
- A thing seen twice gets only a glance, and after four times nothing, for six hours. Only one or two speak about the same thing. Someone talking with a player ignores all but grave deeds. No one reacts during a scene.
- Being helped up gives 15 health and 1 endurance. Work done for a town, a gift, a near miss, theft and killing a boto move feeling a little, once in six hours each. After blood is drawn, people of that town who are not friends turn their backs and do not call out for the 12 hours of the feud. They can still be spoken to.
- To add a deed: a row in `DEEDS`, a line for each new `say`, and one `raise` or `notice.deeds.push(...)` in `sim/reactions.ts`.

### What is documented and what is a guess

Nothing written survives from the Amazon of 1300. The sources below are later: Europeans on the coast and the river in the 1500s, and people living with particular nations in the last century. Each speaks for its own people, not for "the Amazon". Using them for these two towns is itself a guess.

| In the game | Recorded of | Source |
| --- | --- | --- |
| "You have come" to someone arriving | Tupinambá (1500s), Amahuaca, Yaminahua | [Tearful salutation](https://en.wikipedia.org/wiki/Tearful_salutation), [Erikson 2009](https://revistas.ufpr.br/campos/article/download/18577/13021/70573) |
| Guests are waved in and offered food | Tupinambá; Chacobo offer beer first; Kalapalo prize generosity | [Léry](https://eada.lib.umd.edu/text-entries/history-of-a-voyage-to-the-land-of-brazil-also-called-america-abridged), Erikson 2009, [Kalapalo](https://pib.socioambiental.org/en/Povo:Kalapalo) |
| "You bathed?" to someone wet, and remarks on food | Matis | Erikson 2009 |
| Laughing at a stumble, little fuss over small hurts, help when it is plainly needed | Pirahã | [Everett](https://vishvasa.github.io/notes/sapiens/branches/americas/amazon/articles/everett_piraha/01_LIFE/06_Families_and_Community) |
| Teasing instead of anger | Piaroa | [Overing, summarised](https://peacefulsocieties.uncg.edu/?p=58) |
| Turning away from a violent person instead of striking back | Kalapalo ("denigrated and avoided"); exclusion among the Pirahã | [Kalapalo, Carib-speaking Indians](https://open.uapress.arizona.edu/read/carib-speaking-indians/section/9a1e10e5-0c4d-4568-be6c-e197aa6b6cb9), Everett |
| Bystanders do not pull fighters apart; kin of the hurt person answer for them (this is in `sim/combat.ts`) | Tupinambá | Léry |
| Watching a stranger from a guarded place, or leaving and coming back | Aparia's people on the river, 1540s | [First contacts, 1500 to 1562](https://www.scielo.br/j/tem/a/hvhyBxFfB9mHBgYBfCfGXFp/?lang=en) |
| Horror at a killed river dolphin, which is a person | Andoque | [Aeon](https://aeon.co/essays/why-the-andoque-of-the-amazon-fear-the-seductive-dolphin) |

Guesses, with no source found: every gesture (hand over the mouth, open palms, shading the eyes, the open hand held out, beckoning palm down), every face, all distances and times, reactions to hopping, running, climbing and standing too close, and who is brave or merry. These follow what people do in general, and each resident's temperament.

Left out on purpose: the Tupinambá wept aloud over arrivals, and Karajá, Kayapó and Wayampi relatives met in silence without looking. Both are well recorded, but would read as a fault without a scene to explain them.

## Buildings and objects

Everything here is built in code at start-up and skinned with photographed or drawn textures. There are no building or object model files.

- `src/view/geo.ts`: the parts kit. `log` and `tube` make round wood and rope, `lashing` ties a joint, `turned` spins a pot, `Batch` gathers parts and makes one mesh per material. Everything in a batch that casts a shadow shares one buffer, and one mesh draws the shadow of them all.
- `src/view/materials.ts`: every material, by name (`thatch`, `fringe`, `cane`, `mat`, `timber`, `pottery` and so on). Give a new thing one of these and it costs no extra draw call inside its batch.
- `src/view/roofShape.ts`: roof shapes as plain maths. The house builder and the camera both read it.
- `src/view/houses.ts`: malocas and stilt houses in three levels of detail. Full frame up to 24 m, leaves and walls to 95 m, then a plain shape. Each kind of house is built once and shared.
- `src/view/decks.ts`: piers, board by board. One plain slab per deck throws the shadow.
- `src/view/props.ts`: household things. `src/view/canoe.ts`: canoes and their paddles. `src/view/paddling.ts`: the body of whoever is in one. `src/view/fires.ts`: hearths, flames and smoke.
- `src/sim/decor.ts`: what stands where. It is in the sim because the bigger things have colliders. `src/view/furnish.ts` draws it. Seen from more than some 20 metres, all the solid things of a site are one mesh in the average colours of their materials (`Batch.distant`); it shares its buffer with the near version, so what floats off or is picked up is gone from both. If a material's picture or tint changes, measure `TONES` again.

To add a thing: add its name to `DecorKind`, a builder to `BUILD` in `props.ts`, a collider to `SOLID` if people should not walk through it, and a place for it in `decor.ts`. Decor has its own random stream and is placed last, so it never moves a tree.

The camera indoors (`src/view/cameraRig.ts`) stays below the roof and the beams, and may look in or out only through the door. If it cannot, the roof turns see-through, as before. The picture brightens under a roof, the way eyes adjust (`src/view/eye.ts`): it follows how open the spot is where the player stands and looks, closes a little toward the sun, and takes longer to get used to the dark than to the light.

### Light indoors

Rooms are lit by what gets in, on Low and High (`src/view/roomLight.ts`).

- `src/view/roomField.ts` sends rays from a grid of points in and round each kind of house, against the roof and wall shapes in `roofShape.ts`, and lets the light bounce three times. This runs once at load, about half a second for both kinds on a slow machine. If you move a wall, a door or a roof, it follows by itself, as long as the shape in `walled` is right.
- The result is one small 3D picture. Each dot near the nearest house looks into it once, and twice under the roof. Only the nearest house has it; it fades in between `NEAR.starts` and `NEAR.full`, so two houses must not be so near that the change shows.
- The sun on the floor by a door lights the room (`PATCH`), and so does firelight from the walls (`GLOW`). Hearths, torches and forest fires share two lights (`fires.ts`).
- The picture is read a little way off the surface, toward the camera, because a wall is one sheet with two sides. Its triangles must turn the way its normals point, or three.js swaps the light of the two sides. A test in `tests/room.test.ts` holds that.
- `roomSun` takes the sun away above the doors. The roof's shadow starts too far under the roof to cover the poles tied to it.

### Sitting and lying down

- `src/sim/repose.ts` says where a body is when it sits or lies. The sim keeps the person standing beside the bed; only the drawn body goes onto it, so nobody gets stuck in a collider.
- **Rest** always lies down (`lie`): on a hammock, sleeping platform, floor mat or the shelter's mat, or else on the nearest clear, dry, level ground (`groundBed`).
- **Sit** takes the log or stool someone is at. With no seat within reach, `chooseAnim` turns `sit` into `sitGround`, cross-legged. Ask for `sit` in new code and this is settled for you. Every seat is in `getSeats()`, which also draws the logs.
- One person to a bed. A resident whose hammock is taken sleeps on the platform in the same house, then on the floor.
- `src/view/reposePose.ts` lays hips, back, head, knees and heels on whatever surface is under them. A hammock's sag is `hammockSag`, used by the cloth and the body alike.
- The standing clip has rounded shoulders and a neck that leans forward. Laid on its back as it is, that lifts the shoulders and hangs the head backward from them, so `lie` lays every link of the spine, then turns the face up (`Holder.face`). Long hair lies on `bed`, the height under the shoulders, and not on the floor under a hammock.
- `tests/repose.test.ts` measures both bodies on each kind of bed and seat.

Tests in `tests/settlement.test.ts` hold these: no shape is inside out, every hearth and hammock can be reached, the camera stays indoors, and the settlements leave room in the draw-call limit.

## Graphics settings: Low and High

One table, `QUALITY` in `src/view/quality.ts`, holds every difference. Each part of the view reads it in its own `setQuality`, so the setting can be changed while playing, with no reload.

| | Low | High |
| --- | --- | --- |
| For | phones, and computers without a graphics card | computers with a graphics card |
| Dots per CSS pixel | up to 1.5 | 1.5 to 2, at most 9 million in all |
| Sun shadows | 1024, to 46 m | 4096, to 80 m |
| Full trees, then lighter ones | to 35 m, 112 m | to 88 m, 202 m |
| Farthest trees, as pictures | to 500 m | to 650 m |
| Leaf shadows | near trees | lighter trees and small plants too |
| Small plants | to 30 m, half as thick again as at first | to 60 m, twice as thick as at first |
| Shade under trees, haze and morning mist | yes | the same |
| Fallen leaves and pebbles | to 12 m, seven in ten | to 20 m |
| Scanned plants, in one part of the forest | to 19 m, about half of them, light version only | to 48 m, in full within 11 m |
| Stone at a slant | softer | sharp |
| Houses and household things | | keep their detail 1.9 times as far |
| People in full detail | 5 within 15 m | 12 within 30 m |
| River reflections | 10 steps | 22 steps |
| Surface pictures | packed (`src/assets/gpu`) | originals (`src/assets/tex`) |
| Light from the sky and ground | one colour above, one below | from every side, following the hour |
| Sky mirrored on smooth things | | skin, wood, pots |
| The bed seen through the river | covered by the water's colour | bent by every ripple, and tinted for the way the light takes |
| Waves round the player | 192 x 192 cells of 11 cm | 384 x 384 cells of 6 cm, and the surface rises and falls with them |
| World mirrored in the river | | people, canoes, piers, houses, animals, tall trees |
| Light in rooms | from the doors, the sun on the floor and the fire | the same |
| Contact shadows | | 16 looks round each dot, at half size |
| Shafts of sun in the air | | 22 looks along each line of sight, at half size |
| Glow round bright things, crisper edges, film grain | | yes |
| Film colours | yes | the same |

- `src/view/skyLight.ts` works out the light from all round from the same colours the sky is drawn with. Seen from above it is as bright as the plain light of Low, so set brightness in `KEYS` (sky.ts), for both. `MIRRORED` is how strongly smooth things mirror the sky; rough things mirror nothing.
- three.js is 0.188. Every change to its shader text goes through `swap` in `src/view/shaderEdit.ts`, which throws when three.js no longer has that text. A new one also goes in the list in `tests/shaders.test.ts`. Before the next upgrade, compare pictures of the plaza, the pier at dusk and the inside of a longhouse, on both settings: 0.188 took out `LightProbe`, mirrored the plain light on all ground, and turned soft shadows to grain, all without an error.
- `src/view/contact.ts` draws the world into a picture first, then lays the shade over it. Strength and reach are in `QUALITY`. The river has no depth there, so nothing under its level is shaded. The shafts of sun ride in the second channel of the same half-size pictures: they ask the sun's shadow map which air is lit, so they only show where trees break the light up, looking toward a low sun. `SHAFTS` is how strong they are.
- `src/view/film.ts` is the colour of everything: the ACES curve of three.js, then `GRADE`. Change `GRADE` only there. The haze (`asOnFilm`) and the river's reflections (`OFF_FILM_GLSL`) follow it, and each of its rows must add up to 1 or greys take on a tint.
- Low is what phones drew before there was a choice, so the phone measurements in PERF.md are measurements of Low.
- The player picks Auto, Low or High under Graphics, on the title screen and in the menu. It is kept in this browser (`src/app/graphics.ts`), not in the save.
- Auto gives High to graphics cards it knows by name (`CARDS`) and Low to everything else, touch devices included.
- If Auto picked High and the middle frame is over 36 ms for two stretches of five seconds, it goes down to Low, says so, and does not try High again on that graphics chip. A setting the player picked is never changed.
- To add an effect for High only: a field in `Quality`, a value for each level, and a `setQuality` in the part that draws it. Add new parts to the list in `setQuality` in `engine.ts`.
- `tests/quality.test.ts` holds which chips get which setting, and that going to High and back leaves Low exactly as it was.

## Our own time on each frame

A phone has graphics power to spare but not much time for code (PERF.md). `src/view/thrift.ts` has the ways to save it:

- `settle(thing)` for what is placed once and never moved. three.js then stops working out where it is.
- `restWhileHidden(root)` for people and animals. To read a bone of someone out of view, go through `partAt`, or call `updateMatrixWorld(true)` first.
- The scene has `matrixAutoUpdate` off. If you set a `matrix` by hand, also set `matrixWorldNeedsUpdate`.
- `forMany(material)` and `ownShadow(mesh)`: a material used by a plain mesh and by an `InstancedMesh` or `SkinnedMesh` makes three.js look its shader up again at every change between them. `instanced` in `geo.ts` does this for you.

## Automatic sharpness

Both settings draw fewer dots when the graphics chip falls behind, and give them back when it has room. The target is 60 frames a second.

- `src/app/sharpness.ts` decides, once a second. It goes no lower than 0.7 along each side, about half the dots. All its numbers are in `SHARPNESS`.
- Where the browser tells how long the graphics chip took (Chrome, Edge), `src/app/gpuTimer.ts` reads it, and the picture softens above 13 ms, before a frame is missed.
- Safari does not tell, so there it goes by missed frames. If fewer dots do not help, as when a phone holds itself to 30 to save power, it goes back to full sharpness and waits a minute or more before trying again.
- It climbs back a step at a time. A step that proves too much is tried less and less often, so the size does not keep changing.
- A menu, a scene and the 2-minute capture are under it too. The graphics-limit test is not: that sets its own sharpness.
- An effect that costs graphics time shows up as `gpuP50` and `gpuP95` in a capture. Keep High's `gpuP95` at 13 or less, full screen.

## Forest, river and sky

Trees stand where the sim puts them (`layout.ts`), because their trunks have colliders. Everything else here is view only.

- `src/view/trees.ts`: the shape of each kind of tree. `TREES` lists the kinds, with how far away each level of detail reaches. Leaves are flat cards that show cells of one leaf sheet (`LEAF`).
- `src/view/leafMaterial.ts`: how leaves take light, glow with the sun behind them and move in the wind. Leaves between the camera and the player dissolve.
- `src/view/forest.ts`: picks full tree, lighter tree or picture for each one, and rebuilds the lists as the camera moves. `src/view/blend.ts` changes one for the next without a jump: for a few metres both are drawn, each in the dots the other leaves out. Each tree carries the two distances in the attribute `shown`, and the lists reach a little further than that (`shows`), because the camera moves on before they are made again. Keep that margin in any new list, or things pop. `src/view/impostors.ts` takes the far pictures once, at start-up: each kind from the side and from above, and a card leans back and shows the second as the camera rises over it.
- `src/view/horizon.ts`: the forest more than five patches off, all of it pictures in one draw, all round the camera. Its list is made again only when the camera comes into another patch. Wooded ground beyond 90 m takes the green of the tree tops (`TOPS` and `woodsAt` in `terrainMesh.ts`), so gaps between far trees do not show bare earth.
- `src/view/undergrowth.ts`: small plants within 30 m of the camera. Each square of ground always grows the same plant. None on trails, decks or in houses. Beyond their reach the ground itself turns green where they would stand (`THICK`, in `terrainMesh.ts`).
- `src/view/litter.ts`: fallen leaves, twigs and pebbles near the camera, as small shapes laid flat on the ground as it is drawn. Leaves under the trees, pebbles along paths, banks and rocks, only chips, husks and potsherds in the swept towns. `litterAt` decides. It shares its grid with the small plants (`src/view/scatter.ts`).
- `src/view/scans.ts`: plants and dead wood from scans, a trial in one piece of forest: 25 m round a point on the ridge trail, a short walk east of Itá-Mirim (`SCANNED` in `src/sim/deadwood.ts`). Fallen trunks, stumps and roots are solid, so the sim places them (`PLACES`); the plants are view only.
  - The shapes and their sheet come from `scripts/packScans.mjs`, which takes downloads from polyhaven.org. tools/README.md says how.
  - The sheet has no packed copy for Low: Low halves the picture as it loads, which saves about 0.5 MB in the build.
  - To spread it, add places to `deadwood.ts`. The forest is within a few thousand triangles of its limit on Low (`tests/nature.test.ts`), so older small plants would have to make room there.
- `src/sim/trodden.ts`: how the people of the hill town use its ground, as `use` in `groundBlend`: paths worn pale from every front door to the fire and out of the gates, weeds where nobody walks, and low spots. Its puddles are drawn in the ground's shader and fill with `puddled` (`wet.ts`) when it rains. Low spots share an attribute with pale sand: below 0 is low. Work places in the open (`WORKED`) stay dry and clear, so add a new one there as well as in `decor.ts`.
- Residents with `chores` (`data/residents.ts`) change workplace every 2.5 hours, so those who garden or watch the gate are in the plaza for part of the day. The plaza is within 2,000 triangles of its limit on Low.
- `src/view/stone.ts`: bare stone, for boulders and cliffs. The picture is thrown at a stone from the sides instead of wrapped round it, so no face is streaked. `terrainMesh.ts` adds stains and broken ledges, and shows stone wherever the ground is too steep to hold earth.
- The ground shader reads 15 pictures on Low and 16 on High, and 16 is all that WebGL promises. To add one, take one out first.
- `src/view/canopy.ts`: how much forest stands over each spot, drawn from the crowns as a small picture that follows the camera (`landWindow.ts`). Every lit material reads it once for each dot: less and greener light from the sky, and no sun past the reach of the shadows. The camera opens in it (`SHADE` in `eye.ts`), or faces on a trail cannot be made out. It works through text put into three.js's own shaders, as `roomLight.ts` does.
- `src/view/air.ts`: haze and mist, in place of three.js's fog, for every material. It glows toward the sun and is dark and green among trees. `MIST` and `MORNING` are how thick mist lies and when.
- Far thickets (`thicket` in `planting.ts`): pictures of bushes, 5 m or so tall, that close the gaps between far trunks. They are in the same draw as the far trees and shrink away between 66 and 40 m, so nobody meets one. `layers` adds half-grown trees and palms behind them, up to three for each tree, so no bare sky shows under the crowns.
- Young trees and palms (`understory` in `planting.ts`, `understory` in `QUALITY`, High only): up to four round each tree, in clumps with gaps (`clump`), at least 4.5 m from a trail. They have no colliders, so one walks through them like the bushes. `YOUNG` in `forest.ts` is how soon they turn to the lighter tree and then the picture.
- Each tree has its own green (`LEAF_TINT`) and its own shape (`loose` in `LeafOptions`), both worked out from where it stands. Its shadow and its far picture use the same sums.
- `src/view/flora.ts`: puts it all together, with the bushes, the Great Samaúma and the lilies.
- `src/view/sky.ts`: the colours for each hour (`KEYS`), the clouds, the sun and the haze. `SKY_GLSL` is the sky as a function, so the river mirrors the same sky. The dome sets `SKY_FULL`, which adds thin high cloud, fine cloud edges and the ceiling of rain. It is drawn after everything solid, so it costs only where it shows.
  - Two suns: `sunDir` is where light comes from (the moon by night, and never very flat), `sunAt` is the sun itself, also under the horizon. They change over while `clear` is 0, so nobody sees shadows jump. `clear` also falls when a cloud stands before the sun, and in rain.
  - `cloudyAt` is how full of cloud each hour is. `update` takes `overcast`, 0 to 1, which the engine raises while `isRaining`.
  - Clouds are one photograph. They are lit by comparing how deep the cloud is here and a little nearer the sun (`cloudSun`).
- `src/view/waterMesh.ts`: the river. It reads a map of the land from above (ground, tree tops, roofs) to know its own depth and what to mirror. `muddy` is how much silt hangs in it: most along the banks and in a high flood, half as much in the clear river, so the line between the two currents still shows. Clouds are mirrored from a soft copy of their picture (`CLOUD_BLUR`), or their edges look torn in moving water.
- `src/view/waveField.ts`: real waves round the player, worked out on the graphics chip 60 times a second. `partsIn` lists what pushes water (swimmers, waders, canoes); `Ripples.add` drops something in, for animals, strokes and splashes. Add a new swimmer or boat to `partsIn`, and call `ripples.add` for anything that breaks the surface once. Where the grid does not reach, `ripples.ts` still draws a ring. It costs 4 to 8 tiny draws a frame and nothing once the water has been still for 12 seconds. Waves do not turn back from posts or banks, they run out there.
- Light on the bed (caustics) has two parts. The small ripples' net is worked out once, at start-up, by sending rays through a tile of round waves (`lightUnder`), and lies in `A` of the wave picture. The light of wakes and rings is worked out each frame from the waves themselves, by the two-pass method of Yuksel and Keyser (2009), and lies in `waveLight`. Both fade at night and with depth and silt, so they show best over pale sand.
- `src/view/seeThrough.ts`: on High, a copy of everything solid is taken inside the graphics chip just before the river is drawn, and the river draws its bed from that. `takes` in `waterMesh.ts` is how much of each colour a metre of water swallows. Ripples bend what is deep more than what is near the surface (`BEND_UNDER_GLSL`), or a swimmer's arms show twice. Low cannot do this, so there the net of light is added over the bed.
- Rain makes rings all over the river (`rings` in `waterMesh.ts`, `fallingRain` in `wet.ts`), but not under houses and decks, which the map of the land knows.
- `src/view/mirror.ts`: on High, the world drawn once more from under the river at half size, and only when there is river within 55 metres in front of the camera. It costs some 30 to 70 draw calls. To turn it down, lower `mirrored.size` in `QUALITY` or set it to null. Things in or on the water, and small things, are marked with `leaveOut`; mark new ones too. Houses use their plainest version in it. It counts as the same frame as the view that follows, so bones and places go to the graphics card once: move nothing between the two (`engine.ts`).
- `src/view/wet.ts`: earth and wood near the river's level are dark and shiny. It goes by height alone and follows the flood.
- `tools/draw_foliage.py`: makes the leaf sheet and the cloud map from the CC0 photographs in CREDITS.md.

- `tools/draw_twigs.py`: makes six cells of that sheet from one picture of twigs: whole twigs for `laurel` and `sparse`, and single leaves cut out and laid anew for `broad`, `kapok` (like hands), `fine` (rows of leaflets) and `cacao` (long and hanging). Run it after `npm run assets`, then `node scripts/compressTextures.mjs foliage_albedo`. Their stems are at the bottom of the cell, so a card is laid from stem to tip along its twig.
- Crowns are grown (`branching` in `trees.ts`): boughs fork into branches, and sprays of leaves sit along them. `HABIT` says how, and each kind changes what is its own: steep in `canopy_tall`, level in `canopy_flat`, hanging in the flooded forest and in cacao. A tall one needs `boughs: true` in `TREES`, so that its bark takes each tree's own shape along with the leaves (`shapeBoughs`). `loosened` is the same sum for the monkeys that sit there.
- Far thickets are pictures of `thickened`, not of the bush one meets. A picture costs the same however much is in it, and thin ones let the sky through under the trees.

To add a kind of tree: add it to `TreeKind` and `TREES`, and map its species in `kindOf` in `planting.ts`. If it is tall, add its crown to `CROWNS` in `waterMesh.ts` so the river mirrors it.

Night is brighter than a real one, on purpose, so the game can be played on a phone outdoors. The numbers are `EXPOSURE.night` in `eye.ts` and the night rows of `KEYS`.

Tests in `tests/nature.test.ts` hold these: the forest stays inside its share of draw calls and triangles, near trees are always drawn, small plants keep off trails, and night is never black.

## Animals

Seven models, one shared material and one shared pair of pictures. Left alone they live in the view only. What they do with people is under "Animals and people".

- `tools/gen_animals.py`: each animal's shape, skeleton and coat. `tools/sculpt.py` is the kit it uses, `tools/glb.py` writes the file. It takes about a minute. How to run it is in tools/README.md.
- `src/data/species.ts`: which animals there are, how many and where. Also the tame macaws on roofs (`ROOF_MACAWS`) and where caimans lie in the sun (`BASKING`).
- `src/view/animals.ts`: the material, `Rig` (turn a bone by name) and `reach`, which bends a leg so the paw lands where it should.
- `src/view/fauna.ts`: how each kind behaves. One function per kind.
- `src/view/routes.ts`: closed paths. `waterRoute` stays over deep water, `landRoute` steps round trunks.
- `src/view/ripples.ts`: rings on the water.

What they do

- Jaguar: lies down by day, walks from about 17:00 to 06:30. Stops and looks if you come close.
- Botos: surface to breathe every 9 to 12 seconds, beak first.
- Giant otters: a family of three swims in line by the pier.
- Caimans: float, or lie on the bank until the flood lifts them. The three in the flooded forest appear once there is water there.
- Howlers: sit on real boughs along the ridge trail. They call at first light and before dusk, and carry as far as the towns.
- Macaws: fly in pairs by day round the Great Samaúma and over the causeway. Five tame ones sit on roofs in the towns.
- Morphos: on the ridge and east of the bluff, by day.

Tests in `tests/fauna.test.ts` hold these: every bone the code names exists, nothing swims aground, the jaguar's paws do not slide or sink and it never walks through a tree.

## Animals and people

Each kind has its own dealings with the lovers. Two are dangerous, the rest help. Dolphins, tapirs and the giant eagle have their own sections.

| Animal | What happens | How to do it |
| --- | --- | --- |
| Jaguar | Hunts someone on foot, at night, within 19 m. By day only if walked into. | Do not run. Stand still and she loses her nerve, or Stand tall to hurry it. Fire within 10 m, a village, a house, deep water or a canoe ends it, and so does a thrown fish or meat. Whoever runs is chased and bitten twice at most. |
| Black caiman | Hunts whoever swims or wades within 9.5 m. On the bank it hisses at whoever is within 3.2 m. One bite, after a warning of about 3 seconds. | Get out, step back, or throw it a fish. Canoes and dolphin riders are safe. |
| Giant otters | Share a fish, and the family leads the way by water to a fishing stake. It waits for stragglers. There the fish bite sooner and one more comes up for 8 hours, and they leave a tucunaré. | While they are about, no caiman comes near. |
| Tame macaw (roofs) | Offer fruit, and it sits on a shoulder for half a day. It gives a feather once a day, says where the other lover is, and screams at a jaguar or caiman within 32 m. | It flies home from someone who swims, climbs or rides. |
| Wild macaws | See where it flies: the way to the nearest place not yet found, with a pin if there is a map and no pin on it. | |
| Howlers | Listen: which way the nearest jaguar keeps her ground, marked on the map for a day. Wait for fruit: açaí, or dung. | |
| Blue morpho | Follow it to fallen fruit, two of a kind, once every 3 hours. | |

- `src/data/wildlife.ts`: every number, and what each eats.
- `src/sim/wildlife.ts`: the rules. An animal in one of the modes `stalk`, `feed`, `lead`, `come`, `perch`, `stay` or `leave` is moved here. Taking its record away gives it back to the view, so end on something that is out of sight.
- `src/sim/combat.ts` runs the bites. A record with `bites` is a hunt that nobody has struck back at. Once it is hurt it is a full fight.
- In `src/data/affordances.ts`, `urgent` is what the Act key does at once, and `afar` is what can be done from out of reach. The words are in `prose/wildlife.prose.ts`.
- `DangerCard` in `src/ui/Hud.tsx` is the red card with the answers as buttons.
- A new jaguar: add it at the end of `WILD_ANIMALS`.

What is known and what is made up. Known: giant otters live in families and drive off caimans; tame macaws were kept for their feathers; morphos drink from fallen fruit; howlers may foul whoever stands under them; the usual advice for a big cat is to face it and not run. Made up: otters and butterflies that lead people, howlers that point out a jaguar, and all distances and times. Tests: `tests/wildlife.test.ts`.

## Snakes

Four kinds, 25 snakes. Each moves and hunts in the way of its kind, and each may tell a secret to someone who stands still and listens.

| Snake | Where, and how it moves | The danger | The way out |
| --- | --- | --- | --- |
| Boa constrictor (3.9 m) | Lies along a real bough over a trail, tail wound round it, head hanging. | Lets herself down when someone comes within 6 m, and drops on whoever stays under her for half a second. Then she holds on and squeezes at each breath out. | Keep walking, or stand back. If she falls wide she crawls off. |
| Green anaconda (5.4 m) | Swims rounds with her head out. Where the water is too low to swim, she lies coiled on the mud. | Comes for swimmers and waders, and holds them. On land she only hisses and strikes at whoever is close. | Get out of the water, or into a canoe. |
| Lancehead (1.35 m) | Coiled in the leaf litter by day, the colour of the leaves. Goes about at night. | Buzzes its tail in the leaves, then strikes whoever keeps coming closer, or runs up to it. Venom goes on hurting. | Stand still or back away. A remedy, herbs or copaíba oil stops the venom. |
| Coral snake (0.95 m) | Crawls in the litter. Hides its head and holds up its tail when afraid. | Bites only whoever treads on it. | Keep your feet away. |

- Held: every press of jump, hit or Act loosens the coils (`HEAVE`), and a blow with a club, axe or spear in the hand does more. About seven presses are enough. A blow from the other lover counts too. A hold ends by itself in the end, and nobody dies of it.
- Listening: Act, from the distance in `LISTEN.range`, then 3.4 seconds without moving. It may say nothing. Each snake then rests for hours. Killing one silences them all for a day (`snake.feud`).
- What they tell is always true, and most of it is of use: where a thing lies hidden (it is put there), who in the towns has lied to you, what somebody would like as a gift, when the water will stand highest, a place not found yet, where the other lover is, and that a fever is coming. `SECRETS` are in `src/sim/snakeTalk.ts`. To add one: a function there that gives a line and its words, or null when it has nothing to say.
- The story: the road `serpents` of the goal `forest`. It ends at the Mother of the River, a very large anaconda in the Deep Lake (`MOTHER`).
- `src/data/snakes.ts`: places and every number. `src/sim/snakes.ts`: the rules. Record modes `drop`, `hold` and `speak` are theirs. `heldBy` says which snake holds someone, and `world.ts` gives a held player no steps.
- `src/view/snakes.ts`: one body of 58 points for all kinds. It coils, hangs, falls, winds round a person, and crawls or swims along the line its neck has taken, so the body follows and never slides sideways. `src/view/snakeSkin.ts` paints skins and builds heads in code, so nothing is downloaded. A snake farther off than the eye can find is not worked out at all. One in sight costs 0.05 to 0.4 ms on the test machine.
- Boas need the boughs in `src/sim/boughs.ts`. They lie past the bend of a bough, and people sit before it. Add new snakes at the end of `SNAKES`.

What is known and what is made up. Known: boas hunt from branches and hold with the tail; anacondas are heavy on land and hunt in water; lanceheads lie still by day, hunt at night and shake their tails; coral snakes hide the head and show the tail; some peoples of the north-west Amazon tell of an ancestor canoe that was an anaconda. Made up or stretched: a boa does not take grown people for prey, and an anaconda very rarely does; both let go here when they find out. Snakes do not talk. All distances and times are for play. Tests: `tests/snakes.test.ts` and `tests/snakeView.test.ts`.

## Riding dolphins

Six river dolphins live in the world, two in each of three stretches (`src/data/dolphins.ts`). Someone in deep water or in a canoe can take hold of one by the fin. At first it throws them off within seconds. About 90 seconds of holding on, over as many rides as it takes, tames that dolphin for that rider. A tame one goes where it is steered, never throws anyone, and comes to a whistle.

- Controls: take hold with E or the on-screen button. While it fights, push the way the arrow points. Run makes a tame one go faster. Space or "Let go" lets go. V or the "Whistle" button whistles, once a dolphin is tame.
- All the numbers are in `RIDE` and `WHISTLE` in `src/data/dolphins.ts`. `tameAfter` is how long taming takes, `slip` and `lean` how hard it is to hold on.
- Trust is `state.bonds[dolphin][lover]`, 0 to 1, and is saved. Older saves load with none. Attacking a dolphin loses most of it, and killing one loses all of it.
- `src/sim/riding.ts`: the ride. The rider is a body in mode `ride`, and `mountOf` says where the dolphin is from the rider, so the two never part. What it does next comes from the ride itself, not from the world's dice, so a guest foresees the same lurch as the host.
- `src/sim/dolphins.ts`: trust, the whistle and what a dolphin does between rides. Record modes `carry`, `come`, `stay` and `leave` belong to the sim. Deleting the record gives the dolphin back to its own route in `src/view/fauna.ts`.
- `src/sim/waterways.ts`: whether deep water joins two places at today's level, and the way there. The whistle works wherever it finds a way from the dolphin's home, so a dry ford can cut one off.
- `src/view/dolphinPose.ts`: the rider's pose. Each beat of the tail goes through them from the hips to the feet, and the legs swing late round a turn.
- New dolphins: add a pod at the end of `WILD_ANIMALS` in `src/data/species.ts`, so that the ids of the others stay as saves know them, and names at the end of the list in `src/data/dolphins.ts`. Its home needs water 1.6 m deep at dawn, or it is not drawn.

## Riding tapirs and the giant eagle

Five tapirs and three giant harpy eagles (the uiraçu of the stories) can be ridden. They fight a new rider and grow tame with riding, as dolphins do. Someone on the eagle, or up a tree, can leap onto the back of a tapir below them.

| Where (x, z) | Tapir | Eagle |
| --- | --- | --- |
| By Itá-Mirim, where Kauê starts | -32, -176 | -66, -193 |
| By Igapó-Açu, where Yara starts | -223, 164 | -204, 150 |
| East of the middle of the valley | 90, -9 | |
| Healers' grove | 148, 699 | |
| Old mounds | 589, -97 | 622, -130 |

- Taming takes about 45 seconds on a tapir and 75 on the eagle, in as many rides as it takes. Push the way the arrow points to stay on. A tapir's rider slides off. The eagle comes down low first, so losing hold never hurts.
- The eagle: hold Space or "Up" to rise, C or "Down" to sink and land, Run to go faster. It never stops in the air: with nothing pushed it glides round in a wide circle and holds its height. It keeps clear of ground, trunks and houses by itself. "Get off" is refused more than `LEAP.dares` metres up, unless there is deep water below.
- Leaping: when a tapir is in reach below, the button and the marker say so. One press does it (E on the eagle, Space or "Leap" in a tree). The way through the air is worked out so that it always lands. The tapir stands still for it, and there is no fall damage. Someone who simply falls onto a tapir lands on it too. A leap onto a wild one counts toward taming it.
- V or "Whistle" calls the tame ones of every kind. The tapir comes from about 40 m off, and waits under a rider who is flying. The eagle lands where there is room within 22 m. A tame one that is being ridden answers from where it is.
- The jump press that gets someone off an animal does nothing more until it is let go (`body.spent`, `unspent` in `src/sim/world.ts`). Only a fall of `LEAP.drop` or more lands on a tapir's back by itself.
- All the numbers are in `src/data/steeds.ts`. `src/sim/steeds.ts` has the two rides and the leap, `src/sim/herd.ts` getting on and off, calling and going home, `src/sim/temper.ts` the fight to stay on (dolphins use it too), and `src/sim/bonds.ts` trust.
- `src/view/steeds.ts` moves the animals and `src/view/steedPose.ts` seats the rider. A ridden animal says how it is moving (`rig.tell`, `Stride`), and the rider's hips, back, head, arms and legs go with that. `SEATS` is where hips, knees, feet and hands go, in metres from the animal's middle. `Spring` makes a body late to start, stop and turn. A skirt has a second shape, drawn in round the thighs, for sitting astride (`gather`). Getting off is eased in `characters.ts` (`SLIDES`), since the sim puts the rider on the ground at once. `EAGLE.stands` is the height of the eagle's middle over its feet, and must change with the model.
- Someone flying over the island has not reached it until they land. New places are found from the air, and the map fills in further out the higher they are.
- New ones: add a row at the end of `WILD_ANIMALS` in `src/data/species.ts`. A tapir needs a trunk more than 8 m tall within 6 m, and the eagle 3 m of open ground. `tests/steeds.test.ts` checks both.

## How birds fly, and what the eagle carries

Every bird that leaves the ground uses `src/sim/flight.ts`, with its numbers (mass, span, wing area, speeds) in `src/data/flight.ts`.

- **Always forward.** Nothing flies slower than its stall speed. A tighter turn or a heavier load raises that speed.
- **Turning is banking.** The turn rate follows from the bank angle and the speed, so a fast bird turns wide.
- **Height and speed trade.** A dive gains speed, a pull-up spends it. Gliding sinks at a rate that depends on the speed, and climbing is limited by what the bird has to spare. A load makes that less.
- **Wingbeats** follow Pennycuick's formula for mass, span and wing area, and get deeper when climbing or carrying. Between them the bird glides.
- **Landing** (`src/sim/alight.ts`): glide in below the perch, sweep up, flare, feet first. A bird that comes in badly flies past and comes round again.

Swooping and carrying (`src/sim/talons.ts`, numbers in `TALONS` and `LOADS`):

- One press sends the eagle down, another calls it off, and Up does too. It lines up first, and goes round if it is too close or too steep. It takes what it finds without landing. A press with something in its feet drops it.
- It takes things on the ground, people, howlers, otters, caimans and jaguars. A full-grown tapir is too heavy, and snakes are left alone for now. To allow another animal, add its weight to `LOADS` and how it is held to `GRIPS`.
- What is dropped keeps the eagle's speed and falls. People and animals are hurt by the height they fall from, and not in deep water. People who are carried off complain, think less of whoever did it, and walk home. Nobody who is being played can be taken, nor the other lover before the story after the flood, since the two have to find each other by themselves.
- `state.talons[eagle]` is `{ aim, holds, since }`. Old saves get an empty one.

Sources: wingbeats, Pennycuick 1996 (J Exp Biol 199:1613); gliding and turning, Pennycuick 1971 on vultures (J Exp Biol 55:13); landing, KleinHeerenbrink and others 2022 on hawks (Nature, PMC9259480); what harpy eagles carry, Wikipedia. Made up: an eagle this big. Its numbers are a harpy's scaled up, and no real bird could carry a rider. Macaw speed is from general knowledge.

Tests: `tests/flight.test.ts` and `tests/talons.test.ts`.

## Canoes

The numbers are `BOAT` and `MOTOR.canoeCruise`/`canoeSpeed` in `src/data/rules.ts`; the behaviour is `src/sim/boating.ts`. It is all plain sim, so it is the same for a resident, a companion and a guest.

- **The stick is a wish, not a direction.** `stepCanoe` picks a stroke for where the player wants to go. Only a blade in the water (`pushAt`, the first half of a stroke) pushes the boat. Between strokes she glides against drag along the hull, which is small, and across it, which is large. She takes about six seconds to reach cruising speed, and longer to stop.
- **Sides.** Two strokes on one side, then two on the other, to go straight. To turn, sweep strokes on the outside. To turn right round, back strokes first. `Boating.side` is 1 for left, `phase` runs 0 to 1 through a stroke and is negative while the paddle crosses over.
- **Getting in and out** is a `BoatStep`, timed by `partsOf`: down to the hull, over the side, along it, and onto the seat. Getting out is the same run backward. `by` is `step` (from the bank), `ladder` (from a deck) or `water`. `boardings` lists the ways in, `makeForShore` brings a canoe in to the nearest bank or ladder first, and moving the stick calls a landing off.
- **Ladders.** The port deck stands 3.3 m over the river at the start, so `layout.ladders` has four, and the port's canoes lie at the foot of three of them.
- **The body.** `BoatPose` in `src/view/paddling.ts` moves hips, trunk, feet and hands after the clip has been played. `STROKE` holds seven moments of one stroke on the left; the right is its mirror. The paddle goes where the stroke has it and the hands go to the paddle. Ripples and the paddle sound come from the blade going in.
- **The camera** follows `watched(body)`, which is where the person is during a step and the boat's middle otherwise.
- **Two players.** Snapshots carry `boat` in 5 bytes, and 12 more during a step. The guest predicts their own canoe with the same code; the host has the say during a step.

## Lily pads

Any floating pad holds a person. `src/sim/pads.ts` has the rules, and `PAD` in `src/data/rules.ts` the numbers.

- **Getting on**: Jump beside one, Act, the wheel, or a double tap from further off, which swims there first. All of them end in `startHaul`. `body.haul` then runs for three seconds in mode `foot`, and `stepHaul` moves the body from the water to where it will stand. From water shallow enough to step out of, they just walk on.
- **On it** they walk, jump, sit (`sit_pad`) and rest as on a deck. `padUnder(body, level)` says which pad someone is on. Walking off the edge drops them in, and a jump with the stick held toward open water dives. A jump without a direction is a hop on the pad. The motor gets the leaf as a floor from `padFloor`, not from `surfaceHeight`, because canoes must not take a leaf for a deck.
- **In the water** a leaf is solid: swimmers and waders are turned aside at its edge (`skirtPads`). A fall of more than about two metres goes through it. Canoes still pass over pads.
- A pad is never the dry ground a tired swimmer is carried back to.
- `src/view/haulPose.ts` holds the climb as eight moments: palms on the leaf, press up, one knee, the other, a foot, stand. `src/view/lilies.ts` draws the leaves and tips a loaded one. A lid in the depth buffer keeps the river from being drawn on a leaf that is pressed below it, as in the canoes.
- Real giant lily leaves carry about a child's weight unless it is spread out. Holding a grown person is a liberty of the game.
- Residents and the companion do not use them.
- `tests/pads.test.ts` holds these.

## Diving

Any jump that would come down in water deep enough becomes a dive. `src/sim/dive.ts` moves the body, `src/view/divePose.ts` poses it, `src/view/splash.ts` throws the drops. The numbers are `DIVE` in `data/rules.ts`.

- **Setting off**: `tryDive` (from a floor), `diveFromAir` (Jump held while falling, after letting go of the press that got them off a tree or an animal) and `diveFromBoat` work out the whole flight first, and look for things in the way, pads, canoes and depth along the glide. If none of the ways they try is clear, it stays an ordinary jump. A dive from higher up asks for deeper water.
- **On the run** the push comes within `DIVE.edge` of the edge. Jump pressed up to 0.6 s too early waits for it (`divesSoon`).
- **On the way**: `body.dive` goes through `gather`, `fly` and `under`. The mode stays `foot` until the hands touch, then it is `swim`. `stepDive` returns the landing on that tick. Anything that takes hold of a body (mounting, falling down in a fight, a scene) sets `body.dive` to null.
- **The pose** is worked out on top of the `idle` clip, blending from the pose before and into the first swimming stroke. From high up the arms open wide and close before the water.
- **The camera** stays above the edge and turns down after the diver, then comes down once it is clear of the pier or bank (`CameraRig.lookDown`, `CAMERA.dive`).
- **Playing together**: the dive is part of the body in each snapshot, and the guest works out their own with the same motor.

## Swinging on vines

A liana is strung between two tall trees and another hangs from the middle of it, down to half a metre above the ground. `src/sim/vines.ts` works out where, from the trees near a place; nothing is stored, and the answer is always the same. About 560 hang in the first valley. Numbers are in `src/data/vines.ts`.

- **Getting on**: Act or Jump beside one, from the ground or the water, or Jump from up a tree towards one. **On it**: hold the stick and the swing grows. Jump picks the vine ahead (or a tree, if no vine is near) and leaps as soon as the swing brings it within reach; Jump again, or with nothing ahead, lets go. Act slides down.
- `src/sim/swing.ts` is a pendulum with the hands as its weight (`body.mode` is `swing`, `body.swing` holds the rest). A leap is worked out before the hands let go, so it cannot miss: `leapFrom` looks for a throw within what the arms can add (`push`, `up`, `down`) with nothing in the way. If a goal takes too long to reach, raise `pump` or `push`.
- Swinging takes half the endurance of climbing rock, hanging still a quarter (`swingShare`, `climbHoldShare`). With none left they slide down unhurt. Residents do not swing.
- `src/view/swingPose.ts` hangs the body from the hands, with long arms, legs out in front on the way forward and trailing on the way back. The arms turn at most `ARMS` radians a second into a new pose: from down to up is half a turn, and a plain mix would flip. `src/view/vines.ts` draws them all in a few instanced meshes; only a vine in use is a real rope.
- `CharacterLayer.update` stands every body upright before anything poses it. A pose that tips the whole body (vine, rock, animal, dive, bed, a knock-down) does so anew each frame and never has to undo it. Before this, a tilt from a vine could stay for good: people went up trees and walked about lying flat.
- The co-op snapshot carries it, so both players need the same build. `tests/vines.test.ts` holds all of this.

## Weapons and fighting

Six weapons besides bare hands: club, stone axe, spear, bow, spear-thrower with darts, blowgun with poisoned darts. Racks stand on the bluff plaza and at the landing. The bow is on the bow rack, as before.

- All the balance is in `src/data/weapons.ts`: damage, reach, time to strike and recover, what each does to people, animals and armoured hides, who in the towns fights with what and how well, and how each animal takes being hurt. Health is a stat, 0 to 100 (`data/stats.ts`), and more after a strengthening dish. A player's does not come back with time or rest, only with a remedy, a dish or a helping hand. Residents still heal by themselves.
- `src/sim/combat.ts` runs it inside `stepWorld`: blows, shots, people who hit back, friends who help, animals that charge or flee. `src/sim/fighters.ts` only answers questions. State is in `state.combat`.
- To take health from the player for any reason, call `hurtPerson`. Never lower the stat directly: it also handles going down and getting up.
- Rules that protect the story: nobody dies. Someone beaten lies where they fell for 40 seconds, then gets up hurt. The player gets up after 5. The other lover cannot be attacked. A scene starting ends every fight.
- A first blow costs 35 regard with that person, 8 with anyone of their town who sees it, and 1 community trust, at most once in 12 hours for each town.
- Animals that are killed can be dressed for meat, hide or feathers. Another of the kind comes after about 20 game hours. A boto gives nothing.
- The view moves calm animals and tells the sim where they are (`fauna.sightings` to `noteAnimals`, every frame). Once one is hurt the sim moves it and the view follows.
- `src/view/weaponModels.ts` builds the weapons. `src/view/fighting.ts` holds the poses: for each weapon a guard, a wind-up, a blow and a follow-through, given as where the hands go. The blow falls at `windup`, the same moment the sim counts it. `src/view/shots.ts` draws what is in the air.

Tests in `tests/combat.test.ts` hold these.

## Life in the river

About 460 animals: sixteen schools of small fish, tucunaré in threes, four pirarucu, a ray for every mussel bed and pen, and six turtles.

- `src/view/fishSim.ts` is how they move, with no three.js in it, so tests run it. `src/view/fish.ts` draws them: one instanced mesh for each kind, five draw calls at most, and none for a kind with no fish within 90 m. One step costs about a quarter of a millisecond.
- A school is a leader nobody sees and fish that follow the path it has just swum, each a little behind and to one side. It swims in bursts, opens out when a wader comes near, and closes up again. Now and then one fish clears the water.
- Small fish gather under a fishing float.
- A pirarucu comes up to breathe about once a minute: back out of the water, a ring and a splash.
- Rays slide over the bed of the shallows. Turtles drift with their heads out, and go under when anyone comes within nine metres.
- Every animal keeps to water of a depth that suits it. Where the flood has not come yet there are none, and they move in as it rises.
- The swimming itself is done on the graphics card: a wave down the body, a ray's wings, a turtle's flippers.
- Fish are drawn after the water and fade with their own depth. They show from above in any water, and not from the side.
- To add a kind: a shape and a line of movement in `fish.ts`, a class in `fishSim.ts`, a row in `RANGES`.

## Surprises

Things that happen once, when the player is in the right place at the right hour. One table: `SURPRISES` in `src/sim/surprises.ts`. Each row has `when(now)` and `then(now)`; `now` is a `Moment` (hour, night, woods, depth, byFire). `stepSurprises` runs once a second and lets at most one happen.

| id | when | what happens |
| --- | --- | --- |
| `night_glow` | night, on foot in the wild woods, away from a fire | the forest floor glows green around you |
| `jaguar_eyes` | the same, more than an hour after the glow | two eyes beyond the light; twice at most |
| `poraque` | wading knee to waist deep in flooded forest, from noon on day 1 | an electric eel's jolt costs 2 endurance |
| `boto_escort` | in the canoe on deep water, at first or last light | the river dolphins leave their rounds and swim beside the canoe for 45 seconds (`boto` in `src/view/fauna.ts`); trail resonance +1 |
| `macaw_feather` | sunrise, on foot on the island | a red tail feather to keep (a gift item) |
| `rain_squall` | the second afternoon (hours 37.5 to 41) | rain for 2.5 hours: streaks, louder leaves, endurance drain in the open |
| `curupira` | by day, on foot in the woods near the ridge trail | scene with a choice: leave a gift, follow the tracks, walk away |
| `stranger` | at night, resting by either town's fire | scene: the man who never takes off his hat (the boto) |

- A choice in a scene sets a flag; what the flag leads to is a row in `AFTERMATH` (same file). The urn (`struck_urn`, second dig at a clay bank), the drum answered at midnight and the first pirarucu landed are there too.
- Memory is in `state.flags`: `wonder_<id>` (the hour it last happened) and `wonders_<id>` (how often). No new save fields.
- What it looks like: `src/view/wonders.ts` (glow flecks, eyes, rain; three draw calls at most). Rain stops at every roof, the lean-to on the island included once it is up: `src/view/rainCover.ts` hands their heights to the rain's shader. A new kind of roof goes in `allRoofs` there. What it sounds like: `wonder()` in `src/app/game.ts`.
- To add one: a row in `SURPRISES`, its lines in `src/data/prose/surprises.prose.ts`, and a scene in `src/data/scenes/surprises.scene.ts` if it has a choice.

## The goals

Seven goals, open from the first morning in any order. Each is a knot in the cord the lovers carry. Any 4 (`KNOTS_NEEDED` in `src/data/chapters.ts`) bring both councils to the island, and that feast finishes the game. The three endings at the crest are the middle of the story, not the end of it.

| goal | roads to it |
| --- | --- |
| `trail` Find Each Other's Trail | `read` two signs, `leave` three and have one found, `call` with fire and drum from the island |
| `bluff` An Open Gate at Itá-Mirim | `bluff_friends`, `bluff_hands` (make something, give it to the elders), `bluff_healer` |
| `port` A Mooring at Igapó-Açu | `port_friends`, `port_hull` (the canoe on the stocks), `port_catch` (land, dry and give fish) |
| `quarrel` The Salt and the Weirs | `table` (each town eats the other's food), `trade`, `weir` (after the crest) |
| `fever` The Fever After the Flood | `ready` (until the crest), `cure` and `nurse` (once it has come) |
| `home` A Place of Your Own | `roof` on the island, `hearth` (trusted at someone's fire), `camp` |
| `forest` What the Forest Keeps | `carvings`, three `wonders`, `giant` (land a pirarucu and give it away), `serpents` (hear a snake, hear three secrets, find the Mother of the River) |

- Data: `src/data/goals.ts`. A road is a run of steps made of the same `Goal`s as the chapters. `from` and `until` say when it is open. `settles` on a step means the steps before it stop mattering once it holds. `closes` is a scene. The head of the file says how to add a road or a goal. Text: `src/data/prose/goals.prose.ts`.
- Rules: `src/sim/goals.ts`. `stepGoals` runs twice a second and moves every open road on, whichever one is followed. The first road finished ties the knot: 10 endurance and 1 warmth for both, plus what `TIED` gives. Winning over a town makes `welcomeIn` true there for good.
- What has been done is measured in `src/sim/deeds.ts`. `noteDid` counts only actions that some road asks for (`did`).
- `state.goals`: `roads` (step and since), `done` (which road, and when), `follow` (the road each lover follows). A save without it is given the knots its old chapters had earned (`adoptOldStory`).
- The fever comes 6 hours after the crest (`FEVER_AFTER_HOURS`), as flag `story.fever`, unless the fever goal is done.
- On screen: the card under the clock shows the step being followed (`askedNow`), and opens the panel (`src/ui/Goals.tsx`, key G). In a shared game, following a road is an order (`follow`), and each player follows their own.

## The story after the flood

Each of the three endings leads on. The ending card's first button is "Go on with their story" (`actions.keepWalking` calls `beginStory`). A save made at an ending is taken up from there when loaded.

| chapter | follows | what it asks |
| --- | --- | --- |
| `other_tide` The Other Tide | C only | reach the island, feed the fire, drum on the root, keep watch till dawn. The other lover arrives. |
| `cord` The Cord | all | have 4 of the 7 goals done (see The goals) |
| `quiet` A Night of Your Own | all | rest by the island fire. Closes with the staged scene `river_night`. |
| `joining` The Joining | all | bring a grilled fish, steamed mussels and something from the gardens; lay the feast. Closing card. |

- Data: `src/data/chapters.ts`. A chapter is a run of steps. A step is done when all its `Goal`s hold (`carry`, `flag`, `fed`, `stamp`, `dawn`, `resting`, `waterBelow`, `gave`, `at`, `knots`, and those listed at the top of the file). Text is by convention: `chapter_<id>_title`, `chapter_<id>`, `chapter_<id>_done`, `step_<id>` in `src/data/prose/chapters.prose.ts`. Scenes: `src/data/scenes/chapters.scene.ts`.
- Rules: `src/sim/story.ts`. `stepStory` runs twice a second. `state.story` (`StoryRecord`: path, chapter, step, since, began) is null until an ending has been gone on from; old saves load with null. Save format is still v2.
- `stamp(state, name)` marks a deed for a `stamp` goal (drum, cook, weir_catch). `noteGift` records the hour of each gift in `gave.<item>.<resident>`, and the same for each of `GIFT_GROUPS` and for `anyone`. A `gave` goal with `fresh` counts only gifts made since its step began, so an old gift cannot finish `share_catch`.
- Affordance rules added: `story`, `notStory` (the step the story is waiting on), `flagMin`, `flagMax`.
- The other lover: once `state.story` is set, `followPartner` replaces `updateCompanion`. On foot they keep a few steps behind; in a canoe they climb into the bow seat once the paddler is in, and get out after them; left 44 m behind they catch up. On the C path `story.apart` keeps them away until the reunion.
- The river: `waterLevelAt` now stands 12 hours at the crest, then falls 0.04 m an hour to 1.2 m (`WATER` in `src/data/rules.ts`). Riderless canoes follow the water down (`floatCanoes`).
- New places (`src/sim/useObjects.ts`): `island_driftwood`, `island_shelter`, `island_feast`, `shell_pen_island`, `ford_weir`. Drawn in stages by `BUILT` in `src/view/finds.ts`, from `story.roof`, `story.weir`, `story.feast`.
- On screen: the chapter and step sit under the clock (`hud.objective`); a pin on the map shows where to go (see The map).
- To add a chapter: a row in `CHAPTERS`, its lines, and any scene it opens or closes with. `FINISH` in `story.ts` holds what finishing it changes.

## The bars at the top

The river, health and endurance bars open a panel when tapped: what the bar is, how it stands, ways to raise it, and what brings it down. The river cannot be raised, so its panel says so, and shows which crossings are open.

- Words: `src/data/meters.ts`. Numbers in them come from the rules. `tests/meters.test.ts` checks the claims about crossings, food, remedies and places. If a rule changes what helps or harms, change the words too.
- Endurance comes back by itself, one point in 32 seconds (`recoverEnduranceSec`), except while sprinting, swimming, on rock or a vine, or out in the rain. Rest is twice as fast.
- Running and hard paddling with Run on take one point in 9 seconds (`sprintEnduranceSec`). With none left the flag `<lover>.winded` is set, and `hampered` in `src/sim/combat.ts` keeps them at the ordinary pace until 1.5 points are back (`windBack`). A guest's own prediction goes through `hampered` too.
- Holding on to an animal that is not tame takes one point in 8 seconds, down to 2.5 (`holdOnEnduranceSec`, `holdOnLeaves`). A tame one costs nothing, with Run or in the rain, and endurance comes back while riding.
- What a dish has added shows in gold at the end of the bar, and the panel counts down the time left.
- Bars and panels: `src/ui/Meters.tsx`. A bar takes taps a little way past what is drawn (`reach`), so the layout stays as it was. Tapping the same bar again closes the panel.

## Sound

Footsteps are recordings: five takes each for earth, leaves and boards, in `src/assets/sounds/`, 54 KB in all. They are mixed from Kenney's CC0 footsteps by `tools/pack_steps.mjs`. The howlers are a field recording, in `calls/` beside them, cut by `tools/pack_calls.mjs`. To give another animal a recording, add it there, name it after its sound (`potoo_0.mp3`), and credit it in CREDITS.md. `src/audio/recordings.ts` finds it. Everything else is made from numbers: 47 sounds, once, just after the first tap, in a worker (`src/audio/voiceWorker.ts`). It takes about half a second on the test machine and 12 MB of memory. Opened from a file, where a worker is not allowed, they are made one by one on the main thread.

- `src/data/sounds.ts`: every sound's name, loudness and how far it carries. Also the birds, frogs and insects you hear but never see (`UNSEEN`): their hours, how often, how far off. `rest` on a sound is how long an animal's idle call stays unheard after it has been heard once, whoever makes it. Growls and hisses have none, because they are warnings.
- `src/audio/synth.ts`: the kit. `throat` is a voice box, `whistle` a pure note, `band` a hollow space it rings in, `bubble` and `knock` what they say.
- `src/audio/voices.ts`: how each sound is made.
- `src/audio/ear.ts`: distance, side, dullness, echo, the steady sounds of a place by hour, and which footstep fits the ground.
- `src/audio/chorus.ts`: who calls from the forest, and when. One animal at a time settles in one spot, calls a few times in its own voice, and stops; then quiet for `LULL` seconds. About 2 to 4 calls a minute, a little more at first light, none in rain. For a busier or quieter forest, change `LULL`.
- `src/audio/footfall.ts`: a step sounds when the foot lands on screen (`landed` in `src/view/footing.ts`), or by distance when the feet are not followed. `footWeight` makes a walk soft and dull, and a sprint heavier.
- Insects and frogs swell and sink over minutes (`swellAt`), and every steady sound plays from two places in its loop, left and right.
- `src/app/audio.ts`: plays them. Walls and roofs muffle what is outside.
- `src/view/fauna.ts`: an animal calls `call('name', place)` at the moment it does the thing. A dolphin's breath plays when its beak is up, and a howler's roar when its mouth opens.

To hear one by itself: Menu, Dev, Sounds. To change how loud one is, change `level` in `sounds.ts`. To add one: add its name to `VoiceId` and `SOUNDS`, and a maker to `MAKERS` in `voices.ts`.

Phone speakers play almost nothing below 200 Hz, so big animals are built to be heard above that. An iPhone on silent plays no web sound.

Tests in `tests/sound.test.ts` hold these: no sound clips or clicks, loops join cleanly, birds are at the right pitch, near is louder than far, and left is left.

## Body metrics contract

`src/data/bodies.ts`

```ts
interface BodyMetrics { height; shoulderWidth; chestDepth; waistWidth; hipWidth; limbGirth; headScale }
```

- All in metres except `headScale`. At 1, the head's mean diameter is 11% of the height.
- How each one is measured is written beside it in the file. Heights are found from the hip joints, shoulder joints and head, never from the spine joints. Rigs disagree on where spine joints go.
- `BODIES[variant].metrics` is the default set. The shipped values are the base meshes' own measurements, so by default a body is not reshaped at all.
- `createCharacter(variant, { metrics })` overrides it for one person. A person's `appearance.scale` still multiplies the result.
- `reshapeBody` (`src/view/bodyShape.ts`) stretches the mesh and moves the joints together, then measures and corrects until it matches. Tests hold it to 2%.
- Joint rotations never change, so every clip still plays. Only the hips' travel is scaled.
- Metrics are not in the save. The save format is still v2.

To dial in proportions: Dev panel, Body tab, move the sliders, press Log JSON, paste it over a `metrics` block in `bodies.ts`.

Garment fit

```ts
fitProfile: { anchors: BoneName[], scales: Partial<BodyMetrics> }
```

- `anchors`: the bones a garment hangs from. The first is its origin.
- `scales`: the garment's own dimensions as multiples of the wearer's metrics. Each `shape` says which it reads.
- Shape fields are ratios too. No garment states a size. A test doubles the body and checks that every garment doubles.
- Hang upper-body pieces from `upperarm_l` (shoulder height), not from a spine bone. That is what lets them land correctly on another rig.

## Face slot and `anchor_face`

- `setLayer(state, id, 'face', garmentId)` and `clearLayer(state, id, 'face')` work like any other layer. No face pieces exist yet, so the Attire panel hides the row.
- Saves made before this layer existed load with it empty.
- `anchor_face` is a bone the factory adds under `Head`. It carries no skin weights and nothing hangs from it. Reach it as `character.faceAnchor`.
- In the bind pose it is square to the world: +Z out of the face, +Y up, +X to the character's left. It sits on the front of the face at eye height.
- Local transform under `Head`, at default metrics:

| Body | Position (m) | Rotation (quaternion x, y, z, w) |
|---|---|---|
| masc | 0, 0.038, 0.1068 | 0.0336, 0, 0, 0.9994 |
| fem | 0, 0.036, 0.1063 | 0.0229, 0, 0, 0.9997 |

- It is worked out from the mesh, so it moves with `metrics`. `eyeLine` in `bodies.ts` sets its height for each base mesh.

## Bone names

Stable names, the same on both bodies:

`root, pelvis, spine_01, spine_02, spine_03, neck_01, Head`, then with `_l` and `_r`: `clavicle, upperarm, lowerarm, hand, thigh, calf, foot, ball`, and `thumb, index, middle, ring, pinky` each with `_01` to `_03`.

- MPFB's `game_engine` rig already uses these, apart from `Root` and `head`. `tools/gen_bodies.py` renames those two.

Mixamo to ours. The full table, with fingers, is `tools/bone_map.json`. Prefixes such as `mixamorig:` are stripped first.

| Mixamo | Ours | Mixamo | Ours |
|---|---|---|---|
| Hips | pelvis | LeftUpLeg / RightUpLeg | thigh_l / thigh_r |
| Spine | spine_01 | LeftLeg / RightLeg | calf_l / calf_r |
| Spine1 | spine_02 | LeftFoot / RightFoot | foot_l / foot_r |
| Spine2 | spine_03 | LeftToeBase / RightToeBase | ball_l / ball_r |
| Neck | neck_01 | LeftShoulder / RightShoulder | clavicle_l / clavicle_r |
| Head | Head | LeftArm / RightArm | upperarm_l / upperarm_r |
| | | LeftForeArm / RightForeArm | lowerarm_l / lowerarm_r |
| | | LeftHand / RightHand | hand_l / hand_r |

## Image manifest

- `src/data/images.ts` lists every slot as `{ id, ratio, alt }`. Portraits are 3:4, scene art is 16:9.
- `<ImageSlot slotId>` (`src/ui/ImageSlot.tsx`) is the only way an image reaches the screen. A missing slot or file falls back to a labelled box.
- The files are `src/assets/slots/<id>.webp`, stills from the game on High. `scripts/stills.ts` says where the camera, the light and the people are for each.
- To retake one: `npm run dev`, open `/scripts/stills.html?still=<id>` in a window of 960x540 (480x640 for a portrait), wait until the page's title says `ready`, take a screenshot, and save it as `.webp` over the old file. Retake them when the look of the game changes much.
- The menu shows the two portraits. The card at the end of the story shows the rest.

## Debug handle

`window.__GAME__`

- `state` — the live `GameState`.
- `setState(patch | fn)` — deep-merge a partial state, or edit in place.
- `playScene(id, { replay })`.
- `teleport(to, agentId?)` — `to` is a landmark id, object id, agent id or `{ x, z }`.
- `spawnNpc({ x, z, name, variant, settlement, role })`.
- `resolveAppearance(charId, { layers, nudity })`.
- `window.__PERF__` (with `?perf=1`, or once the overlay is on): `snapshot()`, `reset()`, `capture()`, `loadTest()`, `lastCapture`.
- Extras: `look(yaw, pitch)`, `actions` (what the buttons do), `setHour(hours)`, `screenOf(targetId)`, `pickAt(x, y)`, `stats()`.

Dev panel (backquote key, or Menu then Dev). World tab: stats, teleports, clock jumps, spawn, scene list, clothes on or off. Body tab: live proportions. Performance tab: overlay and capture.

## Playing together

Two players, one world: one is Yara, the other Kauê, each in their own browser. A game for one is untouched by it: no network, no PeerJS, its own save.

- **Host.** The player who opens the room runs the only `stepWorld`. The guest has a copy of the world, seen from their side (`playerChar` is the guest's lover), and never steps it.
- **Rules for two** (`src/sim/players.ts`). The rules are written for "the player". `state.other` holds the second player's share (map, fishing line, fight, wounds), and `asPlayer(world, id, fn)` swaps it into place while something of theirs is worked out. It is null in a game for one. A lover someone plays has `kind: 'player'`; loop over `players(state)`, never over `playerChar` alone.
- **Who is told.** What is worked out inside `asPlayer` is private: `emit` puts `event.for` on it and `addJournal` puts `entry.for`. Sounds and speech are for anyone.
- **`world.absent`**: players who are in a scene or have lost their line. They stand still and nothing hurts them.
- **Over the line** (`src/net`). `patch.ts` compares the state with what was sent before and sends the differences ten times a second, so a new field in `GameState` is shared by itself. Keep it plain JSON, and do not put values in it that change every tick. `snapshot.ts` sends who stands where twenty times a second. `messages.ts` checks everything that comes in.
- **Movement.** The guest's own steps are worked out at once with `steerCommand` and `stepMotor` and put right when the host's answer comes. Everyone else is drawn 105 ms in the past.
- **Rooms** (`src/net/peer.ts`). PeerJS over WebRTC, with its free public meeting point and relays. It is loaded only when someone opens or joins a room. The two browsers then talk directly, so each can learn the other's network address. Nothing runs on our Cloudflare account. If the free service ever closes, run a PeerServer and put its address in `brokerOptions`.
- **Phones.** A phone stops a page that is not on its screen, and the meeting point then forgets the room. So the room signs on afresh when its player comes back, a page the phone threw away opens its waiting room again, whoever joins goes on looking for two minutes, and the screen is kept from going dark (`peer.ts`, `coop.ts`).
- **Both need the same build.** `__BUILD__` is the commit. A guest with another one is told to reload.
- **Scenes** play for one player and the world goes on. A staged scene borrows both lovers, so the world waits. The guest sends its choices and the host works out what they change (`settleScene`).
- **Rest** speeds the clock only when both rest, or one rests and the other presses Let time pass.
- **When someone goes.** A guest who drops is waited for for 60 seconds, then their lover goes on as the companion. When the host goes, the guest's game takes the world and the room over (`src/app/coop.ts`). Either can come back with the code. Leaving with a message makes this happen at once; a crash takes about 25 seconds.
- **Saves** are under `two-currents-3d/coop`, on both devices. They never touch the one-player save.
- **Off in a room**: Save and Load, the dev panel, the performance capture.
- To try it alone, open two windows side by side.

## World systems, briefly

- Terrain is one analytic height function (`src/sim/terrain.ts`) shared by the mesh, collision, navigation and flood gating.
- Water is `waterLevelAt(hours)` (`src/sim/water.ts`). It rises through each day and peaks at 18:00 on day 3. `routeStatus` says which crossings are open. The nav grid takes the water level per query, so paths change with the flood.
- Residents (`src/sim/npc.ts`) have needs, a shifted daily schedule and relationships. They sleep, eat, work, wander, chat, greet the player and remember where they last saw the other lover.
- The companion (`src/sim/companion.ts`) walks or paddles to the island, leaves signs, and notices signs the player leaves on its road.
- Endings: A needs both on the island, resonance 6 and trust 1. B is the same with trust below 1. C is anything else, or the flood peak.

## Budgets, as measured

- Web build, shipped: 20.67 MB in 132 files. It holds the surface pictures twice, and a visit loads one set: about 13.6 MB on Low and 10.5 MB on High. Limit 25 MB for everything a first visit downloads, and 25 MiB for any one file (Cloudflare's rule). Over either, `npm run check` fails.
- Single file, not shipped: 15.50 MB, without the packed pictures. Limit 15 MB. Over it, `npm run check` warns and still passes.
- Images ship in the web build and should be lazy-loaded per slot, not preloaded: bytes are cheap here and load time is not.
- People are 3.5 MB of the web build. The clips' JSON is about 0.4 MB of that and could be packed tighter.
- Draw calls: 31 to 210 in 60 views, 76 in the middle one (limit 400). At most 628k triangles. PERF.md has the detail. Those are from before shadows were merged: the middle of the plaza on Low at 10:00 then took 260 and now takes 200.
- 17 people in the world: 15 residents and both lovers.
- Frame rate: 59.9 fps over the 100-second capture on an iPhone, with everyone realistic, detailed buildings the new forest, river and sky, and the new animals. The new sounds came after that. High runs at about 127 fps full screen on an RTX 4060 laptop, and about 98 on the ridge trail. See PERF.md.

## What was checked, and how

- 383 unit tests pass. They cover automatic sharpness, the graphics timer, the graphics-limit test, two players in one world and the line between them (delay, loss, changes, endings, taking over), what residents are like, how they react to a player, which build gets published, loading and retries, buildings and objects, the forest, the animals, every sound and how it carries, the river's map of the land, daylight, the indoor camera, body metrics, garment fit, both bodies and their clips, faces, blinking and talking, the conversation close-up, hair, the detail rule, the draw-call budget, the capture route, flood gating, clue scoring, companion movement, all three endings, `migrateSave` v1 to v2, the map, a use for every object, fishing, mussels, tools, the river's animals, every surprise and what each choice leads to, every chapter of the story after the flood, the falling river, the companion following, scene sequencing, the stage, held poses and the framing of close shots, the two clothing states, `resolveAppearance`, the controller, intents over the transport, going to a place by double tap, greeting, interactions and the resident sim.
- `tsc --noEmit` is clean in strict mode.
- The web build was run from a local server at 390x844: a full journey, a server that drops requests at random (it recovers), and one with a file missing (it says which).
- The detailed buildings were checked in the web build at 390x844 (a full journey, a save, an ending) and in still pictures from 25 places. The forest, river and sky were checked the same way, from about 30 places, day, dusk and night.
- Before the detailed buildings, the single-file build was run from `file://` in headless Chrome with software WebGL at 1280x720 and at 390x844 with touch. Checked there: menu, both openings, walking, the wheel by click and by tap, give, leave a sign, read a sign, save and reload, an ending, the journal. The console showed no errors, no warnings from the game and no network requests.
- The sound was recorded from the running game in 13 places and times of day, and measured: loudness, balance, left and right, and which calls came when.
- The night on the island was played in the web build at 390x844 and 1280x720, start to finish. It draws 25 to 41 calls. The world came back as it was.
- Playing together was run in two browsers on one computer against a local meeting point: wrong codes, joining by code and by link, walking, clothes, rest, both kinds of scene, a reload, leaving, and a host that crashed. Also a room whose page was stopped or thrown away while waiting. The user has played with the room opened on a PC and an iPhone joining, through the public meeting point. Not checked: a room opened on a real phone, and different networks.
- Not checked: frame rate on a desktop graphics card, sound by ear, and a full walk from a town to the island by hand. The companion's full journey and the endings were run in the headless sim.

## Known gaps

- Goals: the lover from the port starts with friends there, and the one from the bluff likewise, so winning over the home town by friendship is the easiest knot. Most roads were walked in tests that set the state for each step; no one has played all of them from start to finish by hand.
- Playing together: no chat or voice. A phone that is locked or switches app stops its game; if it was the host, the other player is offered to go on. Some work and school networks block the connection.
- Kapoks and the Great Samaúma are too broad to climb, peach palms have spines and cacao is too small. Nobody can stand on a bough. Residents and the companion do not climb, trees or rocks. Climbing a tree takes no strength; climbing rock does.
- Eyes blink but do not look around on their own; heads turn. Faces show fear, surprise and anger with the eyelids and mouth only, since the models have no moving brows. People react to players, not to each other's falls or to animals passing by.
- The player's own lips stay shut in a conversation: they have no lines.
- Short hair and buns do not move. Long hair does, up close only. It does not feel other people, walls or what someone carries.
- The river's animals cannot be seen from under the water, and are not mirrored. A catch comes out of the water a few steps from the shore, not from the float.
- Animals can be hunted and some fight back, but nothing in the story knows they are there. Residents never hunt or fight each other.
- Fighting: there is no blocking or dodging beyond moving away, no blood or wounds on the body, and arrows are not counted. A shaft that hits someone disappears. The blows are worked-out poses, not recorded movement.
- Which weapons people used here around 1300 is from general knowledge, not checked against a source. The blowgun is the least certain.
- Up close, fur is painted on. It has no loose hairs at the outline.
- Trees change to a lighter version, then to a picture, as you walk away. The change can be seen if you look for it.
- On Low the river mirrors the banks, trees, houses and sky, but not people, animals, canoes or fires. The one exception is a staged scene's camp fire.
- In a staged scene, people do not cast firelight shadows on each other, and wet skin and hair look dry.
- Hammock cords can cross the view for a moment indoors.
- Thatch, pots and tools follow the general forms of Amazonian building and craft. The pottery patterns are invented for the game, not copied from a people or a museum piece.
- Residents do not use canoes.
- The story after the flood: the councils are told of in the last scene but nobody walks to the island; the fever shows in words only, residents look as they always do; the weir's catch does not depend on the hour. The other lover carries nothing and does no work, only follows.
- Surprises: the eyes in the dark can be hidden behind a trunk; rain does not wet the ground, and puts out only the fires set in the forest.
- Every sound but the footsteps and the howlers is made from numbers, not recorded. They were checked by measuring and by looking at pictures of them. Nobody who worked on them could listen. There is no music.
