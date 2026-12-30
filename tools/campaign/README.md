# Campaign shot editor

The screening room is a local WebGL workspace. It opens on one silent shot, with no campaign save or running match. Editing or previewing a draft cannot add a cutscene to the game.

## Make a sequence

1. From the repository root run `bun install` and `bun run dev`.
2. Open `/tools/campaign/screening.html` at the address printed by Vite. Use **Edit shot list**.
3. Paste this draft or load a local JSON file. **Preview** validates the shots and plays them. A validation error leaves your last working preview intact.

```json
{
  "set": "chitin-03",
  "shots": [
    { "art": "open", "durationMs": 3200 },
    { "art": "radio", "durationMs": 1800, "speaker": "Scout", "text": "Contact." },
    { "art": "close", "durationMs": 2400 }
  ]
}
```

4. Pause, scrub or step between shots to review the framing. Toggle **Subtitles** to check the composition without text.
5. Choose **Edit shot list** and **Save JSON** to keep your file. A reload discards unsaved edits. URLs store the selected scene, performance and shot number. Share the JSON file itself to pass on a draft.

## Choose a set and camera

- Choose `ironbloom`, `glassbone`, `chitin`, `aurelia` or `rustborn` and a two-digit set number from `01` to `09`.
- Each set supports `open`, `commit`, `radio`, `signal` and `close`. Repeat, omit and reorder these as needed. Durations are positive whole milliseconds. Speaker and text are optional.
- To make a new camera move or pose, add a named shot to the faction director in [story/war](../../src/engine/render/story/war/index.ts). The [compiler](shotList.ts) checks that the director frames the shot. The [stage](../../src/engine/render/story/compose.ts) samples camera and object transforms at the requested time. Scrubbing must give the same result as forward playback.
- The [Pentad rig](pentadStage.ts) can rehearse traffic, the lift and a camera handoff separately. Supply `StageClip[]` to `openPentad` in an authoring harness. The final clip needs at least 30,800 ms to cover the full lift.
- The scene menu also opens historical examples with their original recorded performances. The [art notes](../../docs/campaign/cinematic-art.md) cover casting, camera setup, lighting and source assets. Archived examples stay outside the player build.

To check the compiler, all 225 set and shot combinations, model references, aspect ratios, reduced motion and the Pentad stage, run `bun run test tests/campaignShotList.test.ts tests/pentadOpening.test.ts`.
