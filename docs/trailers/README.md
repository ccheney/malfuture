# Trailers

Both trailers were made from [MALFUTURE v1.9.11](https://github.com/ccheney/malfuture/releases/tag/v1.9.11). The game simulates and draws everything in the world. The camera moves, motion blur, titles and sound mix were added for the trailers.

## One Take

[Watch the gameplay trailer](../../README.md#gameplay-trailer--one-take)

The gameplay trailer is one unbroken camera move through one 14-minute stretch of a skirmish on Pentad Concourse. All five factions are played by the built-in AI on Brutal, each starting with 7,500 credits. The map seed is 42, and both caches and disasters are set to Chaos.

There are no cuts, but time doesn't run evenly. The clock in the corner shows the match time and how fast it is passing: up to 47× between events, and slower than real time for the crash.

| Trailer | Match | What to look for |
| --- | --- | --- |
| 0:00 | 0:00 | Ironbloom builds its base, seen through the in-game HUD. |
| 0:09 | 2:58 | The camera drops to street level inside the Ironbloom base. |
| 0:14 | 4:33 | Rain moves in over the megacity towers. |
| 0:21 | 6:22 | A dreadnought falls out of orbit. It hits the city at 0:28. |
| 0:33 | 7:50 | Aurelia's base, just before its launchpad fires. |
| 0:48 | 8:23 | The launch tower catches the returning booster. |
| 0:52 | 9:38 | Chitin swarms Ironbloom's refinery. |
| 1:00 | 10:28 | Chitin's hives, across the map. |
| 1:03 | 11:42 | Rustborn fights over a refinery. |
| 1:07 | 11:54 | Glassbone's base. |
| 1:12 | 12:43 | A meteor shower lands in the streets. |
| 1:20 | 12:59 | The camera pulls back until all five bases are in view. |

## Nobody Looked Up

[Watch the cinematic trailer](../../README.md#cinematic-trailer--nobody-looked-up)

Five commanders report that their superweapons are ready, one second before a dreadnought lands on all of them.

This one is staged. Five armies were placed around a crossroads with extra health and told to attack. The disasters, the strikes and the closing salvage convoy were set off on cue. The fighting, the explosions and the wreck come from the simulation. The counter in the corner is the simulation's own clock, slowed to about 1/50 speed while it hangs.

## Home and first visit

The [menu reel](../../assets/lobby-bg/frontline.mp4) follows seven staged encounters across all five factions. It opens on Aurelia fighting Chitin, then follows a train ambush, crystal harvesting and refinery deliveries, a base capture, a bridge demolition, a recovery convoy and an air raid. The simulation handles movement, fire, deliveries, construction, captures and destruction. The recording scripts set the starting forces, orders, terrain and camera. The game plays one silent video under the menu and releases it when a match starts.

To record another take, use Node, Chrome and FFmpeg with libx264 and libsvtav1. Allow about 24 GB of scratch space. Run from the repository root.

```sh
frames=$(mktemp -d)
node tools/render-menu-reel.mjs --out "$frames"
node tools/reel/encode.mjs --input "$frames" --out assets/lobby-bg
bun run assets:versions
```

Use `--preview` on the render command for 640 × 360 contact frames twice a second. Append individual shot names to reshoot them, for example `train bridge`. The full render saves 1920 × 1080 frames at 120 fps. The engine advances in fixed simulation steps and interpolates between them. The encoder presents those frames at 30 fps for just over two minutes of quarter-speed play. The last dissolve ends on the frame immediately preceding the opening frame.

Adjust individual shot exposure and the shared soft focus, color and highlight curve in `tools/reel/encode.mjs`. Applying these during encoding saves work on every browser frame. The vignette and scanlines in `styles/loading.css` sit behind the controls.

The website selects one file. Browsers reporting smooth, power-efficient AV1 playback get 1080p. Others get 720p H.264. A narrow desktop window, a 3G connection or a reported download speed under 5 Mbps selects a smaller encode of the same loop (576p AV1 or 432p H.264). Data Saver, 2G and reduced motion keep the existing still art. The local desktop player reads the bundled file as a blob so WebKit can seek.

The browser holds speculative battle sound downloads while streaming the reel. Music and requested effects can still play. Pausing, hiding the tab or leaving Home releases that bandwidth for the game. The pause button remembers the player’s choice across visits.
