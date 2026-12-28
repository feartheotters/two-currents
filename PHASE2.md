# Phase Two: Two-Player Co-op — Design

Built. HANDOFF.md, "Playing together", says how it works now. This is the design it was built from. What came out differently:

- Room codes have six letters and digits, not four, so that nobody guesses one.
- Snapshots go twenty times a second, not ten. The rest of the state goes as differences ten times a second, not as a digest in each snapshot.
- The guest does not replay its intents. It compares where it was after an intent with where the host says it was, and moves by the difference.
- There is no `NetTransport`. The host's session listens to the same `LocalTransport`.
- The two players' saves are under the room, not the `sessionId`.

## Goal

Two players share one world. One plays Yara, one plays Kauê. They start in different towns and must find each other. Nothing about single-player changes.

## Rooms and signalling

- Library: PeerJS over WebRTC data channels. One reliable ordered channel for events and state, one unreliable channel for transforms.
- Host clicks Co-op, gets a room code. The code is a short PeerJS id, for example `TC-7K3F`. The session's `sessionId` is derived from it.
- Guest types the code. The guest connects to the host's peer id through the PeerJS broker. After that, traffic is peer to peer.
- Handshake: `hello { sessionId, buildVersion, saveVersion }`. A mismatch in build or save version refuses the join with a clear message.
- The broker is the only runtime network dependency. It is loaded only when Co-op is opened, so single-player still runs from `file://` offline. A TURN server is needed for some networks; note it as an ops cost.

## Authority

- The host runs `stepWorld`. It is the only simulation.
- The guest runs no sim. It sends `InputIntent` messages and draws snapshots.
- This is why phase one already routes local input through intents and reads events off the transport. `NetTransport` replaces `LocalTransport`; there is no second code path.

Messages

- Guest to host: `intent { tick, intent }` at 30 Hz, unreliable. Affordance picks are sent reliable.
- Host to guest: `snapshot` at 10 Hz, unreliable. `events { tick, events }` reliable. `full { state }` reliable on join and resync.

## Prediction and interpolation

- Own character: the guest runs `stepMotor` locally on its own intents, so movement feels instant. Each snapshot carries the last intent tick the host applied. The guest rewinds to the host's position and replays unacknowledged intents. Small errors are blended out over 100 ms; errors over 2 m snap.
- Everyone else: transforms are interpolated between the two latest snapshots, rendered 100 ms in the past. At 10 Hz this hides jitter and one lost packet.
- Animation: the snapshot sends the anim key and speed. Crossfades run locally.
- The water level and clock are functions of `clock.hours`, so only the hour is sent.

## Authoritative versus cosmetic state

Authoritative, host only

- Positions and modes of all agents, canoes and riders.
- Clock, water level, stats, flags, inventory, relationships, needs.
- Clues, journal, ending.

Cosmetic, per client

- Camera, focus target, wheel and panels.
- Animation blending, footsteps, ambience, particles, wildlife.
- Speech bubble layout. The speech event itself is authoritative.

## Two-character world

- `startGame` takes two player ids. Both lover agents get `kind: 'player'` and an owner peer id. The companion brain is not run.
- `stepWorld` keeps one intent inbox per player.
- Each client's HUD shows its own character's endurance and personal stats. World stats are shared.
- Scenes: an opening plays per client. Sign-reading scenes play only for the reader. Ending scenes play for both, started by the same `ending` event.
- Resting speeds the clock only when both players rest, or one rests and the other agrees.

## Clues and the shared world

- There is one world, so there is no handoff. A sign placed by one player exists for the other the moment the host applies it.
- Visibility rule stays as in phase one: your own signs are plain, your partner's unread signs glow.
- Reading is authoritative. The host marks the clue read and scores resonance once.
- Players can see each other across the water. That is intended. Speech between players is not added; signs stay the only channel.

## Reconnect and host migration

- Guest drops: the host keeps the guest's character in the world, idle, for 60 s. On rejoin with the same `sessionId` and peer token, the host sends `full` and the guest resumes.
- After 60 s the companion brain takes the character over until the guest returns.
- Host drops: the guest holds the last `full` plus later snapshots. It promotes itself to host, runs `stepWorld` from that state, and opens the same room code for rejoin. A few seconds of host-side change may be lost; stats and clues are in every snapshot digest to keep this small.
- Both clients autosave under the shared `sessionId`. Either can reopen the room from its save.

## Test plan

Unit, headless

- `NetTransport` against a fake channel with delay, loss and reordering. Intents arrive once and in order where required.
- Snapshot encode and decode round trip. Size under 2 KB for 17 agents.
- Reconciliation: guest and host positions converge within 100 ms after a 200 ms stall.
- Two-player `stepWorld`: both inboxes drive the right bodies; endings fire once.
- Host migration: a state promoted from the guest's last snapshot steps without error and keeps clues and stats.

Integration, two browser contexts

- Create and join by code. Wrong code and version mismatch show errors.
- Both walk; each sees the other within 150 ms.
- Leave a sign as one, read it as the other; resonance changes on both HUDs.
- Throttle to 200 ms latency and 5% loss; movement stays smooth and corrections stay under 0.5 m.
- Kill the guest tab and rejoin. Kill the host tab and continue as the promoted host.
- Reach each of the three endings with two players.

Performance

- Host frame cost of snapshots under 0.5 ms.
- Bandwidth under 20 KB/s per peer.

## Order of work

1. `NetTransport` and message codec.
2. Two-player `startGame` and per-player inboxes.
3. Snapshots and remote interpolation.
4. Own-character prediction and reconciliation.
5. Room UI, errors, reconnect.
6. Host migration.
7. Scene and rest rules for two players.
