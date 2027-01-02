# Performance

## Real hardware

### Phone: measured 26 December 2026

- Device: iPhone. The browser reports only "Apple GPU" and 4 cores, so the exact model is not known.
- Browser: the Claude app's built-in viewer (WebKit)
- Screen: 440 x 806 at 3x. The game draws at 1.5x on phones, by design.
- Bodies: mannequins only. Realistic Kauê was not in the game yet.
- Capture version 1: 60 seconds, plaza only

| Scene | Frame p50 ms | Frame p95 ms | Our code p50 / p95 ms | Draw calls, median (max) | Triangles, median (max) | People simulated (most in view) |
|---|---|---|---|---|---|---|
| Walk the plaza of Itá-Mirim | 17 | 18 | 4 / 5 | 67 (90) | 528k (612k) | 17 (3) |
| Sprint the same loop | 17 | 17 | 4 / 5 | 43 (110) | 459k (758k) | 17 (3) |
| Enter a longhouse and look around | 17 | 17 | 4 / 5 | 61 (99) | 538k (732k) | 17 (6) |
| Whole capture | 17 | 18 | 4 / 5 | 53 (110) | 503k (758k) | 17 (6) |

3,565 frames in 60 seconds, which is 59.4 fps. The walk segment ran at 58.7, the other two at 59.8.

What this does not show

- The screen caps the game at 60 fps, so these times cannot say how much graphics power is left over.
- At most 6 people were in view, all of them mannequins.
- The route is the plaza. The middle of the pier is heavier: up to 149 draw calls and 911k triangles. It has not been measured on a phone.

### Phone, with realistic Kauê and the pier: measured 26 December 2026

- Same phone and viewer: iPhone, 440 x 806 at 3x, "Apple GPU", iOS reported as 18.7
- Bodies: Kauê realistic, everyone else a mannequin
- Capture version 2: 80 seconds, pier included

| Scene | Frame p50 ms | Frame p95 ms | Our code p50 / p95 ms | Draw calls, median (max) | Triangles, median (max) | People simulated (most in view) |
|---|---|---|---|---|---|---|
| Walk the plaza of Itá-Mirim | 17 | 17 | 4 / 5 | 66 (85) | 545k (629k) | 17 (3) |
| Sprint the same loop | 17 | 17 | 4 / 5 | 43 (110) | 477k (777k) | 17 (3) |
| Enter a longhouse and look around | 17 | 17 | 4 / 5 | 61 (99) | 556k (749k) | 17 (6) |
| Turn on the spot in the middle of the pier | 17 | 17 | 4 / 5 | 50 (113) | 372k (864k) | 17 (8) |
| Whole capture | 17 | 17 | 4 / 5 | 53 (113) | 507k (864k) | 17 (8) |

4,795 frames in 80 seconds, which is 59.9 fps. Every leg ran at 59.9 or better. The gate for converting everyone else was 60 fps held on all four legs, so it passed.

The same limit applies as before: the screen caps the game at 60, so this shows it keeps up, not how much is left over.

### Phone, with everyone realistic: measured 26 December 2026

- Same phone and viewer as above
- Bodies: everyone realistic, full detail on
- Capture version 3: 80 seconds, pier included

| Scene | Frame p50 ms | Frame p95 ms | Our code p50 / p95 ms | Draw calls, median (max) | Triangles, median (max) | People simulated (most in view) |
|---|---|---|---|---|---|---|
| Walk the plaza of Itá-Mirim | 17 | 17 | 4 / 5 | 68 (91) | 546k (627k) | 17 (3) |
| Sprint the same loop | 17 | 17 | 4 / 5 | 43 (110) | 477k (780k) | 17 (3) |
| Enter a longhouse and look around | 17 | 17 | 4 / 5 | 61 (99) | 552k (750k) | 17 (6) |
| Turn on the spot in the middle of the pier | 17 | 17 | 4 / 5 | 51 (113) | 408k (904k) | 17 (8) |
| Whole capture | 17 | 17 | 4 / 5 | 53 (113) | 522k (904k) | 17 (8) |

4,796 frames in 80 seconds, which is 59.9 fps. In that build the face shapes were empty by mistake (see HANDOFF.md, "Faces"), so it did not yet pay for them.

### Phone, with moving faces: measured 26 December 2026

- Same phone, now in Safari at the web address
- Bodies: everyone realistic, faces blinking and moving, full detail on
- Capture version 4: 80 seconds, pier included. The route has no conversations, so the conversation close-up is not part of it.

| Scene | Frame p50 ms | Frame p95 ms | Our code p50 / p95 ms | Draw calls, median (max) | Triangles, median (max) | People simulated (most in view) |
|---|---|---|---|---|---|---|
| Walk the plaza of Itá-Mirim | 17 | 17 | 4 / 5 | 68 (92) | 548k (629k) | 17 (3) |
| Sprint the same loop | 17 | 17 | 4 / 5 | 43 (110) | 479k (781k) | 17 (3) |
| Enter a longhouse and look around | 17 | 17 | 4 / 5 | 61 (99) | 554k (751k) | 17 (6) |
| Turn on the spot in the middle of the pier | 17 | 17 | 4 / 6 | 53 (114) | 414k (909k) | 17 (8) |
| Whole capture | 17 | 17 | 4 / 5 | 53 (114) | 525k (909k) | 17 (8) |

4,766 frames in 80 seconds, which is 59.6 fps. The plaza walk and the longhouse ran at 59.3, the other two at 59.9. That is about 14 frames missed in each of those two legs. The build before missed 4 in the whole run. Typical and slow frames are unchanged, so these are a few single hitches, not a slower game.

### Phone, with detailed buildings and objects: measured 27 December 2026

- Same phone, in Safari at the web address
- Capture version 4: 80 seconds, pier included

| Scene | Frame p50 ms | Frame p95 ms | Our code p50 / p95 ms | Draw calls, median (max) | Triangles, median (max) | People simulated (most in view) |
|---|---|---|---|---|---|---|
| Walk the plaza of Itá-Mirim | 17 | 17 | 5 / 7 | 134 (163) | 655k (745k) | 17 (3) |
| Sprint the same loop | 17 | 17 | 5 / 7 | 68 (165) | 549k (899k) | 17 (3) |
| Enter a longhouse and look around | 17 | 17 | 6 / 7 | 88 (167) | 659k (834k) | 17 (5) |
| Turn on the spot in the middle of the pier | 17 | 17 | 5 / 7 | 99 (193) | 465k (1,007k) | 17 (7) |
| Whole capture | 17 | 17 | 5 / 7 | 86 (193) | 586k (1,007k) | 17 (7) |

4,793 frames in 80 seconds, which is 59.9 fps. Our own code takes about 1 to 2 ms more per frame than before the detailed buildings, because there are more pieces to hand to the graphics chip.

### Phone, with the new forest, river and sky: measured 27 December 2026

- Same phone, in Safari at the web address
- Capture version 5: 100 seconds. It adds a fifth leg, a run through the forest. The first four legs are the same as before.

| Scene | Frame p50 ms | Frame p95 ms | Our code p50 / p95 ms | Draw calls, median (max) | Triangles, median (max) | People simulated (most in view) |
|---|---|---|---|---|---|---|
| Walk the plaza of Itá-Mirim | 17 | 17 | 6 / 7 | 129 (156) | 477k (531k) | 17 (3) |
| Sprint the same loop | 17 | 17 | 6 / 7 | 77 (154) | 421k (520k) | 17 (3) |
| Enter a longhouse and look around | 17 | 17 | 6 / 8 | 79 (152) | 456k (515k) | 17 (5) |
| Turn on the spot in the middle of the pier | 17 | 17 | 6 / 8 | 98 (170) | 467k (575k) | 17 (7) |
| Run the ridge trail through the forest | 17 | 17 | 5 / 7 | 62 (128) | 449k (544k) | 17 (2) |
| Whole capture | 17 | 17 | 6 / 8 | 79 (170) | 451k (575k) | 17 (7) |

5,987 frames in 100 seconds, which is 59.9 fps. The forest leg ran at 59.8. The new leaves and water cost the graphics chip nothing that shows. Our own code takes about 1 ms more per frame than before, for choosing which trees to draw in full.

### Phone, with the new animals: measured 27 December 2026

- Same phone, in Safari at the web address
- Capture version 5: 100 seconds

| Scene | Frame p50 ms | Frame p95 ms | Our code p50 / p95 ms | Draw calls, median (max) | Triangles, median (max) | People simulated (most in view) |
|---|---|---|---|---|---|---|
| Walk the plaza of Itá-Mirim | 17 | 17 | 6 / 8 | 130 (154) | 483k (532k) | 17 (3) |
| Sprint the same loop | 17 | 17 | 6 / 8 | 73 (148) | 422k (519k) | 17 (3) |
| Enter a longhouse and look around | 17 | 17 | 6 / 8 | 75 (146) | 461k (512k) | 17 (5) |
| Turn on the spot in the middle of the pier | 17 | 17 | 6 / 8 | 95 (166) | 473k (576k) | 17 (7) |
| Run the ridge trail through the forest | 17 | 17 | 6 / 7 | 54 (123) | 456k (539k) | 17 (2) |
| Whole capture | 17 | 17 | 6 / 8 | 79 (166) | 458k (576k) | 17 (7) |

5,981 frames in 100 seconds, which is 59.8 fps. The plaza walk ran at 59.3 and missed about 14 frames in 20 seconds. The other four legs ran at 59.9 or better. That leg starts just after the game loads.

### Phone, how much is left over on Low: measured 28 December 2026

"Find the graphics limit" on the user's iPhone in Safari, 440x796 at 3x. The result does not say which build. It was run shortly after the preview of the three.js 0.188 change went up.

| Place | Most dots that held 60 | At that load, frame p50 / p95 | At 3 times, p95 | Our code p95, over all loads |
|---|---|---|---|---|
| Pier, looking back at the town | 2.5 times | 17 / 18 ms | 20 ms | 4 to 5 ms |
| Ridge trail | 2.5 times | 17 / 17 ms | 22 ms | 7 to 8 ms |

- So there is room for richer materials on Low. New work must still hold at 1.5 times, which leaves a margin for heat and heavier views.
- There is little room for more code on the ridge trail: its slow frames already use 7 to 8 ms of the 8 ms allowed.
- Each step is short, so this does not show a phone that has warmed up.

### Phone, Low with clothing, hair, indoor light and the river: measured 28 December 2026

- The user's iPhone in Safari, 440x796 at 3x. The results do not say which build. They came after the river was live, and before the forest shade and mist.
- Capture version 7: 100 seconds, Low. Sharpness never dropped.

| Scene | Frame p50 / p95 ms | Our code p50 / p95 ms | Draw calls, median (max) | Triangles, median (max) |
|---|---|---|---|---|
| Walk the plaza of Itá-Mirim | 17 / 17 | 6 / 9 | 132 (164) | 678k (743k) |
| Sprint the same loop | 17 / 17 | 7 / 9 | 104 (156) | 585k (709k) |
| Enter a longhouse and look around | 17 / 17 | 7 / 9 | 107 (156) | 636k (762k) |
| Turn on the spot in the middle of the pier | 17 / 17 | 4 / 5 | 145 (203) | 678k (808k) |
| Run the ridge trail through the forest | 17 / 17 | 7 / 9 | 88 (127) | 608k (724k) |
| Whole capture | 17 / 17 | 6 / 9 | 111 (203) | 636k (808k) |

5,953 frames in 100 seconds. "Find the graphics limit", minutes later: 3 times the dots held 60 at both the pier and the ridge trail, and 3.5 times did not (p95 24 ms). Our code took 5 ms at the pier and 8 to 9 on the trail, p95.

- Graphics have more room than before. Our own code was over its 8 ms in four of the five scenes, so the next change cut it (below).
- Nothing here shows a phone that has warmed up.

### Desktop with a graphics card, before Low and High: measured 27 December 2026

- Windows laptop, NVIDIA GeForce RTX 4060 Laptop GPU, Microsoft Edge 159
- Window: 844 x 928 at 1.5x
- Capture version 5: 100 seconds, on the live game, before the graphics settings existed

| Scene | Frame p50 ms | Frame p95 ms | Our code p50 / p95 ms | Draw calls, median (max) | Triangles, median (max) | People simulated (most in view) |
|---|---|---|---|---|---|---|
| Walk the plaza of Itá-Mirim | 6.1 | 6.2 | 2.4 / 2.9 | 151 (174) | 564k (601k) | 17 (3) |
| Sprint the same loop | 6.1 | 6.2 | 2.3 / 4 | 91 (172) | 482k (596k) | 17 (3) |
| Enter a longhouse and look around | 6.1 | 6.2 | 2.4 / 4.1 | 93 (166) | 523k (601k) | 17 (6) |
| Turn on the spot in the middle of the pier | 6.1 | 6.2 | 2.6 / 3.5 | 120 (191) | 544k (639k) | 17 (7) |
| Run the ridge trail through the forest | 6.1 | 6.2 | 1.9 / 2.9 | 67 (152) | 509k (624k) | 17 (7) |
| Whole capture | 6.1 | 6.2 | 2.3 / 3.4 | 95 (191) | 517k (639k) | 17 (7) |

16,412 frames in 100 seconds, about 164 fps. The screen's refresh rate probably caps it.

### High on a graphics card: measured 27 December 2026, before the lighting

- The same laptop, browser and window as above (844 x 928 at 1.5x)
- Capture version 6: 100 seconds, on the live game, High

| Scene | Frame p50 ms | Frame p95 ms | Our code p50 / p95 ms | Draw calls, median (max) | Triangles, median (max) | People simulated (most in view) |
|---|---|---|---|---|---|---|
| Walk the plaza of Itá-Mirim | 6.1 | 6.2 | 2.9 / 4 | 180 (206) | 944k (971k) | 17 (3) |
| Sprint the same loop | 6.1 | 6.2 | 2.8 / 4 | 116 (209) | 829k (953k) | 17 (3) |
| Enter a longhouse and look around | 6.1 | 6.2 | 3 / 4.5 | 125 (198) | 861k (1,048k) | 17 (9) |
| Turn on the spot in the middle of the pier | 6.1 | 6.2 | 3.1 / 4.4 | 128 (211) | 796k (951k) | 17 (7) |
| Run the ridge trail through the forest | 6.1 | 6.2 | 2.5 / 3.6 | 70 (161) | 962k (1,064k) | 17 (4) |
| Whole capture | 6.1 | 6.2 | 2.9 / 4.2 | 120 (211) | 879k (1,064k) | 17 (9) |

16,466 frames in 100 seconds. The graphics card was about half busy, about 90% at its peak, and used 1.0 of 8 GB. Full screen is measured below.

### High with sky light and contact shadows, full screen: measured 28 December 2026

- The same laptop and browser, with the window at 1699 x 935 at 1.5x: 3.6 million dots, twice as many as above
- Capture version 7: 100 seconds, High. The result does not say which build. It was run about 20 minutes after the preview of the three.js 0.188 change went up.

| Scene | Frame p50 / p95 ms | Graphics p50 / p95 ms | Our code p50 / p95 ms | Draw calls, median (max) | Triangles, median (max) | People simulated (most in view) |
|---|---|---|---|---|---|---|
| Walk the plaza of Itá-Mirim | 6.1 / 6.2 | 5.3 / 5.7 | 2.9 / 3.7 | 349 (377) | 1,559k (1,652k) | 17 (4) |
| Sprint the same loop | 6.1 / 6.2 | 5.4 / 5.7 | 2.8 / 3.8 | 269 (382) | 1,388k (1,562k) | 17 (5) |
| Enter a longhouse and look around | 6.1 / 6.3 | 5.5 / 6.4 | 2.9 / 4.2 | 292 (381) | 1,450k (1,763k) | 17 (9) |
| Turn on the spot in the middle of the pier | 6.1 / 12.1 | 6.3 / 6.9 | 3.5 / 5 | 326 (358) | 1,375k (1,463k) | 17 (7) |
| Run the ridge trail through the forest | 6.3 / 12.2 | 8.4 / 8.9 | 3.4 / 4.5 | 146 (374) | 1,687k (1,954k) | 17 (9) |
| Whole capture | 6.1 / 12.1 | 5.5 / 8.6 | 3 / 4.3 | 281 (382) | 1,452k (1,954k) | 17 (9) |

- 14,892 frames in 100 seconds, about 149 fps. The slowest scene, the ridge trail, ran at about 111. The floor for High is 60.
- Sharpness never dropped. A slow frame of 12 ms is one that missed a turn of the 165 Hz screen.
- The limit for graphics time is 13 ms, so the ridge trail leaves about 4 ms for new effects.
- Draw calls peak at 382 of the 400 allowed. New things on High must share meshes, not add them.

### High after the sky and the denser forest, full screen: measured 1 January 2027

- The same laptop, browser and window as above (1699 x 935 at 1.5x)
- Capture version 7: 100 seconds, High. The result does not say which build. It was run about half an hour after the longer view was merged.

| Scene | Frame p50 / p95 ms | Graphics p50 / p95 ms | Our code p50 / p95 ms | Draw calls, median (max) | Triangles, median (max) | People simulated (most in view) |
|---|---|---|---|---|---|---|
| Walk the plaza of Itá-Mirim | 6.1 / 12.2 | 5.9 / 6.9 | 3.4 / 4.9 | 271 (379) | 1,686k (2,373k) | 17 (4) |
| Sprint the same loop | 6.1 / 12.1 | 6.3 / 7.1 | 3.3 / 5.1 | 232 (297) | 1,599k (1,738k) | 17 (5) |
| Enter a longhouse and look around | 6.1 / 12.2 | 6.7 / 7.3 | 3.4 / 5.2 | 232 (343) | 1,589k (1,950k) | 17 (9) |
| Turn on the spot in the middle of the pier | 6.2 / 12.2 | 7.9 / 8.8 | 4.6 / 6.5 | 345 (420) | 1,939k (2,072k) | 17 (7) |
| Run the ridge trail through the forest | 12 / 12.3 | 9.1 / 9.5 | 3.7 / 5.7 | 157 (381) | 2,225k (2,991k) | 17 (9) |
| Whole capture | 6.1 / 12.2 | 6.8 / 9.2 | 3.5 / 5.6 | 245 (420) | 1,698k (2,991k) | 17 (9) |

- 12,712 frames in 100 seconds, about 127 fps, against 149 four days before. The slowest scene, the ridge trail, ran at about 98. Sharpness never dropped.
- Graphics time is up by 0.5 to 1.9 ms and is still 3.5 ms under its limit of 13.
- The pier is over two limits: our code took 6.5 ms of the 6 allowed, and draw calls reached 420 of 400.
- Nobody flies in this version, so the view from the air was not measured. Version 8 adds a flight.

"Find the graphics limit", 14 minutes later:

| Dots | Pier: frame p50 / p95, graphics, our code p95 (ms) | Ridge trail: the same |
|---|---|---|
| 1 | 6.2 / 12.3, 8.2, 6.5 | 12 / 12.3, 8.7, 5.7 |
| 1.5 | 12.1 / 12.3, 10.7, 7.4 | 12.1 / 12.3, 11, 5.6 |
| 2 | 12.2 / 18.3, 13.4, 9.9 | 12.2 / 18.3, 13.3, 5.7 |
| 2.5 | 18.2 / 18.4, 16, 10.9 | 18.1 / 18.3, 15.5, 6.1 |
| 3 | 18.2 / 24.3, 18.4, 11.4 | 18.2 / 18.5, 17.6, 5.9 |

- Twice the dots is the most that keeps 60. The result said 2.5 and 3 held, but those frames came at 55 a second: a 165 Hz screen shows them in steps of 6 ms, and 18.2 passed the test. The test now also asks for an average of 60.
- Each screenful of dots costs about 5 ms at the pier and 4.5 on the trail. What does not depend on dots (triangles, shadows) costs about 3 and 4 ms.

### What the capture led to: the pier, 2 January 2027

Checked on a machine without a graphics card, at the capture's own place on the pier, in 16 directions on High:

- Draw calls went from 292 to 353 down to 281 to 333, 25 fewer on average. The capture saw more, up to 420, with more people about.
- Our code takes about 5% less time. Both versions ran by turns in one browser, with the drawing itself left out.
- So the capture's 6.5 ms should come to about 6.2, still a little over 6. Only a new capture can tell.
- It looks the same, side by side. The settlements test allows 5,000 triangles more on Low, and 20 draws less: a site that is one mesh is drawn whole when any of it is in view.

What changed: the grain of pots and baskets goes at 22 m (18 on Low), and a whole site becomes one draw. Things inside houses go at 25 m instead of 38. Animals in the water throw no shadow beyond 30 m. The river leaves out necklaces and the like on people more than 8 m off. Places and bones are worked out once for the river's picture and the view together.

### The newer engine (WebGPURenderer), tried on 2 January 2027

three.js has a second renderer built on WebGPU. The trial drew what the game itself draws at three places, with plain materials, in both renderers, and timed our side of each frame. Software rendering, 320 x 180, High, the same draw calls in both.

| Place | Draw calls | WebGLRenderer p50 / p95 ms | WebGPURenderer p50 / p95 ms |
|---|---|---|---|
| Under the stilt houses | 256 | 4.2 / 5.9 | 6.3 / 9.1 |
| Plaza | 221 | 3.4 / 4.5 | 5.6 / 11.1 |
| Ridge trail | 135 | 3.1 / 4.1 | 4.8 / 7.9 |

- It needs half to two thirds more of our time, and time in our code is what High is short of. Others report the same (three.js issue 30560).
- It does not run ShaderMaterial or onBeforeCompile. The river, sky, leaves, skin, hair, fires, haze, shade and bounced light, 26 files, would have to be written again.
- Graphics time could not be measured without a graphics card. Its own shortcut for things that never move (BundleGroup) stopped with an error when shadows were on, so that is not measured.
- So the game stays on WebGLRenderer. Look again when that issue is closed, or if an effect is wanted that only WebGPU can do.

### High before it was measured

What it asks for is known from software rendering, at 1280 x 720 (Low) and the same window at 1.5x (High):

| View | Draw calls, Low / High | Triangles, Low / High |
|---|---|---|
| Plaza | 177 / 198 | 637k / 1,006k |
| Pier | 166 / 201 | 586k / 945k |
| Forest trail | 132 / 134 | 615k / 1,062k |
| River | 102 / 113 | 517k / 672k |

Capture version 8 takes 120 seconds. It adds a sixth scene, 20 seconds on an eagle over the forest at about the height where it will climb no further. The first five scenes are the same as before. From capture version 6 on, the result says which setting was on (`graphics`). From version 7 on, it also gives the time the graphics chip took (`gpuP50`, `gpuP95`, null in Safari) and the lowest sharpness used (`sharpnessMin`). Below 1, the picture was softened to keep up, so the frame times are not those of the full picture.

### How to run the capture

1. Open the game and start a journey.
2. Menu, then Dev, then the Performance tab.
3. Press "Run 2-minute capture". It plays by itself for 2 minutes, then puts you back. Your save is not touched.
4. Press Copy. The text has every number above, plus the browser, the graphics chip, and whether full detail was on.

To see what the close-up bodies cost, turn off "Full detail up close" in the Body tab and run it again.

### How to find the graphics limit

The capture cannot say how much power a phone has left, because its screen stops at 60. "Find the graphics limit", beside the capture button, can. It stands still at the end of the pier and on the forest trail, and draws 1, 1.25, 1.5 and up to 5 times as many dots until 60 frames a second no longer holds. It takes 72 seconds at most. On a big screen it stops earlier, at 14 million dots, to spare graphics memory.

- A load held if 95 frames in 100 came within 18.5 ms and the average was within 17. Before 2 January 2027 only the first was asked, which is too easy on a screen faster than 60 Hz.
- `most` is the highest multiple that held. At 2, the graphics chip could do about twice the work at that place.
- `most: 0` means even the normal picture did not hold 60. On an iPhone, check that Low Power Mode is off.
- It measures work done for each dot, such as richer materials. It does not measure more objects or triangles.

On a computer: `npm run perf` opens the dev server with the overlay on. The console has `await window.__PERF__.capture()`.

## Software rendering (no graphics card)

These frame times say nothing about a real phone or PC. They are here to compare one build with the next on the same machine. Draw calls, triangles and "our code" times do carry over.

- Machine: cloud Linux, 2 CPU cores, no GPU
- Browser: headless Chrome 159
- Renderer: ANGLE on llvmpipe (Mesa software Vulkan)

### 1280 x 720

| Scene | Frame p50 ms | Frame p95 ms | Our code p50 / p95 ms | Draw calls, median (max) | Triangles, median (max) | People simulated (most in view) |
|---|---|---|---|---|---|---|
| Walk the plaza of Itá-Mirim | 1950 | 2267 | 5.4 / 82.9 | 108 (108) | 719k (719k) | 17 (4) |
| Sprint the same loop | 1933 | 2617 | 4.9 / 5.8 | 107 (108) | 719k (719k) | 17 (4) |
| Enter a longhouse and look around | 2050 | 2366 | 6.4 / 14.4 | 107 (135) | 689k (740k) | 17 (4) |
| Whole capture | 2016 | 2366 | 5.4 / 14.4 | 107 (135) | 719k (740k) | 17 (4) |

### 390 x 844, phone layout

| Scene | Frame p50 ms | Frame p95 ms | Our code p50 / p95 ms | Draw calls, median (max) | Triangles, median (max) | People simulated (most in view) |
|---|---|---|---|---|---|---|
| Walk the plaza of Itá-Mirim | 383 | 417 | 4 / 17.4 | 66 (80) | 532k (558k) | 17 (3) |
| Sprint the same loop | 267 | 383 | 3.6 / 7.8 | 49 (67) | 495k (542k) | 17 (3) |
| Enter a longhouse and look around | 350 | 467 | 3.8 / 5.6 | 39 (86) | 436k (595k) | 17 (1) |
| Whole capture | 367 | 467 | 3.8 / 6.9 | 54 (86) | 496k (595k) | 17 (3) |

### Moving faces against the build before them, 390 x 844

The four-leg route, twice each, alternating. Frames drawn in 80 seconds, so more is better.

| Build | First run | Second run | Most triangles |
|---|---|---|---|
| Before, faces still | 166 | 179 | 779k |
| Now, faces moving | 194 | 196 | 706k |

No slower. The difference is within what this machine varies by on its own.

### Everyone realistic, 390 x 844

The four-leg route, run back to back. "Off" draws the crowd version of everyone, even up close.

| Scene | Frame p50 ms, full detail on / off | Draw calls, median (max), on | Draw calls, off | Triangles, median (max), on | Triangles, off |
|---|---|---|---|---|---|
| Walk the plaza | 433 / 383 | 66 (75) | 66 (75) | 545k (560k) | 524k (539k) |
| Sprint the same loop | 317 / 300 | 49 (64) | 49 (68) | 531k (552k) | 489k (535k) |
| Enter a longhouse | 333 / 350 | 43 (75) | 38 (75) | 475k (610k) | 432k (589k) |
| Turn on the pier | 433 / 367 | 56 (77) | 60 (77) | 389k (657k) | 406k (680k) |
| Whole capture | 417 / 383 | 57 (77) | 60 (77) | 531k (657k) | 489k (680k) |

Converting the other sixteen people cost nothing measurable against the build with Kauê alone (683k triangles at most, 417 ms). Their crowd version, at 8k to 10k triangles, is lighter than the 14k mannequin it replaced. Eight residents gathered in the plaza, with Yara in front, came to 132 draw calls and 812k triangles.

Start-up took the same time as the last build: about 4.5 seconds to the menu on this machine.

### Realistic Kauê against the mannequin, 390 x 844

Same build, same four-leg route, run back to back.

| Scene | Frame p50 ms, realistic / mannequin | Draw calls, median (max), realistic | Draw calls, mannequin | Triangles, median, realistic | Triangles, mannequin |
|---|---|---|---|---|---|
| Walk the plaza | 417 / 417 | 66 (75) | 66 (74) | 550k | 533k |
| Sprint the same loop | 317 / 317 | 49 (64) | 50 (64) | 514k | 497k |
| Enter a longhouse | 367 / 350 | 42 (75) | 44 (75) | 462k | 449k |
| Turn on the pier | 400 / 433 | 59 (76) | 60 (78) | 425k | 408k |
| Whole capture | 417 / 400 | 60 (76) | 61 (78) | 514k | 497k |

He costs about 17k triangles more and the same number of draw calls. The frame times differ by less than the run-to-run noise.

### New forest, river and sky against the build before, 390 x 844

Same machine, same route, run back to back on 27 December 2026.

| Scene | Frame p50 ms, new / before | Draw calls, median (max), new | Draw calls, before | Triangles, median (max), new | Triangles, before |
|---|---|---|---|---|---|
| Walk the plaza | 433 / 467 | 122 (138) | 129 (146) | 483k (494k) | 668k (685k) |
| Sprint the same loop | 433 / 383 | 80 (118) | 75 (125) | 458k (473k) | 599k (660k) |
| Enter a longhouse | 550 / 517 | 82 (132) | 104 (145) | 451k (511k) | 672k (773k) |
| Turn on the pier | 483 / 483 | 88 (117) | 98 (111) | 428k (490k) | 504k (737k) |
| Run through the forest | 483 / not in the old route | 64 (64) | | 449k (453k) | |

About a quarter fewer triangles, because far trees are now pictures. Frame times are the same within the noise. Leaves and water ask more of the graphics chip for each dot on the screen. The phone run above shows it copes.

### Realism spike stage, 1280 x 720

| Scene | Frame p50 ms | Frame p95 ms | Draw calls with shadows | Triangles with shadows |
|---|---|---|---|---|
| Mannequin beside the full-detail body | 167 | 183 | 16 | 46k |
| Mannequin beside the crowd version | 133 | 133 | 15 | 25k |

## What the numbers say

- With everyone realistic, detailed buildings and the new forest, river and sky, the game holds 60 fps on the phone tested, pier and forest included. The new animals changed nothing that shows. The new sounds came after that run. They are made in a worker and played by the browser's own sound thread, so they should cost the picture little, but no phone run has checked that.
- Our own code takes about 4 ms of the 16.7 ms a frame allows on that phone, and about 5 ms on the 2-core test machine. If a device struggles, look at the drawing first.
- The most draw calls found are 210, from the end of the pier looking back along it. The most triangles are 628k, from the shore at Igapó-Açu. That came from a sweep of ten places in six directions with the new animals. Half of those views cost 76 calls or fewer. The animals added 2 calls and 27k triangles to the heaviest views. Before the new forest, the heaviest view was 239 calls and 951k triangles.
- The scripted capture uses the plaza of Itá-Mirim. The brief asked for the densest "downtown" view and a building to enter. The plaza is the closest match with both. A fourth leg turns on the spot in the middle of the pier, the heaviest place found.

## Correction

The old fps figure could never read below 10, because it was worked out from a clamped time step. Earlier notes that quoted 10 to 65 fps in software rendering were wrong. The counter now uses the real gap between frames.

## Forest shade, mist and less code, against the build before: 28 December 2026

Our own code on each frame, Low, on the cloud machine. The capture route was played at an even 60 frames a second with drawing left out, twice each, in turn. Both runs are given.

| Scene | Before, p50 / p95 ms | After, p50 / p95 ms |
|---|---|---|
| Walk the plaza | 2.6 / 3.7, 2.7 / 3.9 | 2.0 / 2.9, 2.0 / 2.9 |
| Sprint the same loop | 2.7 / 3.6, 2.4 / 3.2 | 1.9 / 2.5, 1.9 / 2.5 |
| Enter a longhouse | 2.5 / 3.3, 2.5 / 3.5 | 1.9 / 2.5, 2.0 / 2.6 |
| Turn on the pier | 2.9 / 4.2, 3.2 / 4.2 | 2.4 / 3.3, 2.5 / 3.5 |
| Ridge trail | 3.1 / 4.3, 2.4 / 3.7 | 2.0 / 2.8, 2.0 / 2.9 |

About a quarter less. Time to draw the same view in software went up by 4 to 9% on Low and about 4% on High (one view), with the same number of draw calls. No phone or graphics card has run it yet.

## Sun shafts, glow and film colours, against the build before: 31 December 2026

Software renderer, 640 x 360, one run each. These say nothing about a real graphics card; the shafts and glow still need a capture on High.

| View | High before | High after | Low before | Low after |
|---|---|---|---|---|
| Forest, toward the sun | 5354 ms | 5492 ms | 537 ms | 538 ms |
| Two people on the plaza | 2252 ms | 2162 ms | 402 ms | 399 ms |

High makes one more small pass. Low gains one matrix in the shader and nothing in our own code.

## Worn ground, weeds and puddles in the hill town, against the build before: 1 January 2027

Software renderer, 640 x 360, one run each. No real device has run it.

| View | High before | High after | Low before | Low after | Objects before and after, Low |
|---|---|---|---|---|---|
| Across the plaza | 1905 ms | 1966 ms | 237 ms | 237 ms | 99, 115 |
| Behind the houses, among the weeds | 2080 ms | 2470 ms | 236 ms | 245 ms | 111, 121 |

## Denser forest, against the build before: 1 January 2027

Software renderer, 640 by 360, trail in the thickest forest, all far forest planted. No real device has run it.

| | Low before | Low now | High before | High now |
|---|---|---|---|---|
| Frame, trail | 436 to 456 ms | 481 to 504 ms | 5135 to 5363 ms | 5192 to 5407 ms |
| Frame, noon | 504 to 562 ms | 421 to 483 ms | 4568 to 4818 ms | 4982 to 5033 ms |
| Triangles | 0.54 million | 0.54 million | 2.00 million | 2.24 million |
| Draw calls | 90 | 90 | 122 | 130 |
| Far pictures | 448 | 893 | 306 | 912 |
| Sorting the trees, when the camera has moved | 0.2 ms | 0.3 to 0.5 ms | 0.2 ms | 0.5 ms |

The two Low rows disagree by more than the change could cost, so read Low as no clear difference. Take pictures of the far forest only once `forest.ready` is true: before that it is still being planted, and the gaps are not real.

## Standing poses and skirts that swing, against the build before: 1 January 2027

Time to move twelve people in the plaza each frame, our own code only, on the cloud machine. Five of them are in full detail on Low, all twelve on High. Two runs each; the machine is noisy. Nothing more is drawn.

| | Low before | Low now | High before | High now |
|---|---|---|---|---|
| All standing about | 0.42 to 0.45 ms | 0.70 to 0.99 ms | 0.59 to 0.98 ms | 1.17 to 1.33 ms |
| All walking | 0.40 to 0.55 ms | 0.46 to 0.48 ms | 0.61 to 1.07 ms | 0.74 to 0.85 ms |

Hands that rest somewhere cost the most. Closing fingers was made cheaper to help pay for it, in every pose that uses hands.

## The new sky, against the build before: 1 January 2027

Time for one frame at 640 x 360 in a software renderer, which does the graphics card's work on a processor. Only the difference between the columns means anything. No real device has run it. The number of things drawn is the same.

| | Low before | Low now | High before | High now |
|---|---|---|---|---|
| Looking up by day | 119 to 126 ms | 135 to 148 ms | 1597 ms | 1415 to 1445 ms |
| Looking up by night | 116 to 122 ms | 137 to 145 ms | 1437 ms | 1271 to 1294 ms |
| River at noon | 274 to 302 ms | 282 to 377 ms | 2645 ms | 2397 to 2455 ms |
| Forest trail | 450 to 484 ms | 445 to 462 ms | 5259 ms | 5183 to 5207 ms |
| Rain | 311 to 329 ms | 308 to 393 ms | 2350 ms | 2357 to 2402 ms |

Each dot of sky costs more than it did. To pay for it, the sky is now drawn after everything solid, and so only where it shows. High was timed once before and twice now, so read it as no clear difference.

## The long view from up high, against the build before: 1 January 2027

Software renderer, 640 x 360, all far forest planted. Only the difference between the columns means anything. No real device has run it. "Up high" is 46 m up, as from an eagle. Two runs each on Low, one on High.

| | Low before | Low now | High before | High now |
|---|---|---|---|---|
| Frame, up high | 429 to 449 ms | 549 to 774 ms | 3740 ms | 4983 ms |
| Frame, forest trail | 604 to 818 ms | 604 to 691 ms | not timed | not timed |
| Draw calls, up high | 107 | 114 | 205 | 216 |
| Triangles, up high | 0.56 million | 0.63 million | 2.51 million | 2.64 million |
| Our own code, flying at 22 m/s, p50 / p95 | 1.1 to 1.4 / 3.3 to 4.0 ms | 1.2 to 1.7 / 3.7 to 4.7 ms | | |
| Our own code, running, p50 / p95 | 0.5 / 2.2 ms | 0.5 to 0.7 / 2.5 to 3.0 ms | | |
| The forest alone, flying, p50 / p95 | | | 0.1 / 2.0 ms | 0.2 / 2.2 ms |

From up high a frame costs at least a quarter more on Low and about a third more on High, because land now stands where there was pale haze. On the ground it costs the same within the noise. Look at the High frame time in flight first when it is next captured on the laptop.

## Smooth changes of detail, against the build before: 2 January 2027

The test flight moves a camera along the same path every time and compares pictures of the same spot before and after the lists of what to draw are made again. A pop is a block of 8 x 8 dots whose mean brightness jumps by more than 5 of 255. Flicker is what comes and goes between three looks 2 cm apart.

Popped blocks for each 1.25 m, mean (steps in brackets, before and now):

| | Before | Now |
|---|---|---|
| Trees, from the eagle, Low (16, 12) | 21.4 | 0 |
| Trees, low flight, Low (16, 12) | 26.1 | 0 |
| Trees, walking, Low (16, 12) | 19.6 | 0 |
| Vines, walking, Low (16, 12) | 0.75 | 0 |
| Trees, from the eagle, High (2, 2) | 3.5 | 0 |

Far trees are also as high and as wide as the same trees up close now. Before, a tree could grow or shrink by as much as a seventh as you came near.

Flicker: 0.40 before and 0.39 now from the eagle, 2.7 and 2.1 walking. Left as they are, because they are small: houses change detail at about half a block a step in town, and the shoreline at 0.13.

What it costs, by software renderer, so only the difference means anything. No real device has run it.

| | Before | Now |
|---|---|---|
| Capture on Low, 320 x 180, frame p50 / p95 | 283 / 467 ms | 267 / 400 ms |
| Capture on Low, our own code p50 / p95 | 16.6 / 30.4 ms | 13.4 / 28.2 ms |
| Capture on Low, triangles, median (max) | 707k (839k) | 718k (913k) |
| Capture on High, triangles, median (max) | 1,637k (2,531k) | 1,765k (2,721k) |
| From the eagle on Low, frame, median | 1436 ms | 1480 ms |
| From the eagle on High, frame, median | 7431 ms | 8167 ms |

On Low no cost shows over the noise: full trees now end at 35 m instead of 37, which pays for drawing some trees twice. On High a frame from the eagle costs about a tenth more.

To run it: `npm run dev`, then open `/scripts/flight.html?path=eagle&level=low&steps=24` in a small window and wait for the title to say `ready`. The paths are `eagle`, `low`, `walk`, `town` and `river`. The numbers are in `window.report`. Anything above 0 under `trees`, `plants` or `land` is new, and should be looked at in `window.worst`.

## Texture memory on Low

Added up on 28 December 2026 from what the game gives the graphics chip in the test browser, with every smaller copy, not read from a device. Shadow maps and the canvas are not counted.

| | Memory |
|---|---|
| Before, everything unpacked | about 304 MB |
| Packed, with the formats an iPhone uses | about 115 MB |
| Packed, with the formats a PC uses | about 140 MB |

The plan's limit for phones is 120 MB. High is unchanged at about 304 MB. A first visit on Low downloaded about 13.6 MB then, against 10.5 MB on High (see Build size for today).

## Build size

Measured with `npm run check`: the download on 2 January 2027, the single file on 28 December 2026. 1 MB is 1,000,000 bytes.

| Build | Limit | Measured | Headroom | Over the limit |
|---|---|---|---|---|
| One player's download | 25 MB | 17.98 MB on Low, 14.49 MB on High | 7.02 MB | Fails. `npm run check` exits with an error |
| Single file, not shipped | 15 MB | 15.00 MB | none | Warns only. `npm run check` still passes |

- The player's download hard-fails. The single file does not.
- Until 2 January 2027 the limit counted the whole web build, which holds most surface pictures twice: a `.ktx2` for Low and a `.webp` for High. Now it counts the larger of what Low and High load (`scripts/playerDownload.mjs`). The whole web build was 23.98 MB that day.
- Checked against real visits in a browser, from opening the page to walking about: 17.63 MB on Low, 13.93 MB on High, and 14.22 MB on Low with a graphics chip that cannot keep pictures packed. The count is a little higher because it includes the pictures of the island and the endings, and the code for two players.
- Not counted: if the packed pictures download but then cannot be opened, the game loads the plain ones too, 23.11 MB in all.
- Sizes are before the host compresses code and models on the way, so the real download is smaller.
- Any one file in the web build over 25 MiB fails too. That is Cloudflare's own limit. The biggest today is 1.71 MB.
- Tested on 27 December 2026 by setting the web limit to 11 MB for one run: the check failed and said the build was over by 0.14 MB.
- The single file is bigger than the web build because everything in it is stored as text, which takes a third more room.

## Draw-call budget

`tests/perf.test.ts` builds 400 dressed people from the real models and counts calls, with every one in view and casting a shadow. The limit is 4,000.

| Build | Main | Shadow | Total | Result |
|---|---|---|---|---|
| Before this phase | 4,711 | 3,882 | 8,593 | over |
| Spike phase | 2,166 | 1,107 | 3,273 | passes |
| Now, everyone realistic | 2,166 | 707 | 2,873 | passes |

The saving came from merging hair, eyes, brows, feathers and pendants into single meshes, and from not drawing shadows for cloth that lies flat on the skin. In the game, the same plaza view went from 166 calls to 134.

The game itself keeps its older and stricter limit of 400 calls for the real world of 17 people.
