# MALFUTURE performance study

The [follow-up experiments](performance-hill-climb.md) use a newer baseline, the shipped binary codec and additional seeds. The [current strategy](performance-strategy.md) starts at v1.9.0 and adds pixel comparisons. The results below describe the original study.

The largest gain was in group orders. Spawning and ordering 480 reinforcements took 223 ms instead of 1.65 s. Offline simulation time fell by 35%, and six-player simulation time fell by 50%. These results fall short of a 1,000× overall speedup.

The CPU comparison covers `0d708e6` through `5c2ed95`. The [WebRTC measurements](multiplayer-performance.md) cover the subsequent binary transport change through `dd1cbd9`. The binary format reduced application bytes by about 60% in those tests.

## What stayed fixed

The simulation still runs at 20 Hz. The AI keeps its original update schedule, scoring rules and tie breaks. After decoding, multiplayer retains the same snapshot schema and rounding. It keeps the 80 ms send interval, acknowledgements, interpolation, backpressure and recovery behavior. The save and replay formats are unchanged.

The rendering work preserves the full meshes, shader sources, texture sizes, antialias settings, shadow cadence, post-processing, particle budgets and display resolution. The existing optional performance governor still has its original behavior. No new quality reduction or frame skipping was introduced. The direct renderer benchmark uses full quality without governor relief.

## Measurements

The measurements used an Apple M2 Max, Node 24.11.1 and Bun 1.4.5. Headless Chrome 158 used ANGLE Metal. Hardware, thermal state, the JS engine, browser compositing and the simulation seed all affect timings.

### Matches

| Scenario | Work measured | Before | After | Change in time |
| --- | --- | ---: | ---: | ---: |
| Offline Rustbasin | Total simulation time | 2.05 s | 1.33 s | -34.8% |
| Offline Rustbasin | p95 tick | 1.40 ms | 0.64 ms | -54.1% |
| Two slots | Total simulation time | 2.92 s | 1.78 s | -39.2% |
| Two slots | p95 tick | 2.64 ms | 0.96 ms | -63.6% |
| Two slots | Host packing | 354.92 ms | 271.58 ms | -23.5% |
| Two slots | Host reconstruction | 48.09 ms | 30.84 ms | -35.9% |
| Two slots | JSON round trip | 116.94 ms | 116.71 ms | -0.2% |
| Two slots | Guest reconstruction and apply | 840.64 ms | 425.67 ms | -49.4% |
| Six slots | Total simulation time | 8.37 s | 4.18 s | -50.1% |
| Six slots | p95 tick | 9.02 ms | 2.44 ms | -73.0% |
| Six slots | Host packing | 1.28 s | 0.78 s | -39.2% |
| Six slots | Host reconstruction | 180.71 ms | 67.45 ms | -62.7% |
| Six slots | JSON round trip | 214.17 ms | 217.02 ms | +1.3% |
| Six slots | Guest reconstruction and apply | 1.90 s | 0.80 s | -57.9% |
| 504-unit peak | Spawn and group orders | 1.65 s | 0.22 s | -86.5% |
| 504-unit peak | Total simulation time | 5.61 s | 3.34 s | -40.5% |
| 504-unit peak | p95 tick | 17.58 ms | 10.14 ms | -42.3% |
| 504-unit peak | Host packing | 639.79 ms | 377.15 ms | -41.1% |
| 504-unit peak | Host reconstruction | 49.80 ms | 34.57 ms | -30.6% |
| 504-unit peak | JSON round trip | 129.67 ms | 131.78 ms | +1.6% |
| 504-unit peak | Guest reconstruction and apply | 672.12 ms | 389.25 ms | -42.1% |

Each number is the median of three fresh processes per revision, with run order alternated. Each process measures wall time inside the relevant function, including any garbage collection or scheduling delay. The p95 is the median of the three within-run 95th percentiles. The p95 tick is the duration that 95% of ticks met or beat. Match totals exclude startup, hashing and writing the results. The offline run uses an idle human in slot one. Other slots use brutal AI. The two- and six-player network scenarios run AI in every slot and feed one guest, with a JSON round trip and the latest reconstructed state as the next baseline.

A separate JavaScriptCore check using Bun ran the stress scenario once on each revision. Total simulation work fell from 4.25 s to 2.43 s. The JSON packet and save digests matched within that engine. Different engines produced different baseline hashes, so all comparisons use like-for-like engines.

The standard run is 3,600 ticks on Rustbasin or Helios Commons at seed 1337. The 600-tick stress run adds 80 units per team and gives six orders toward the center. Deployment includes spawning and issuing the initial orders. The 504-unit peak is synthetic. The stress run exercises blocked goals, crowding, path fallback, target selection and substantially larger packets.

The standard matches peaked at 10 units offline, 11 in the two-AI run and 40 in the six-AI run. The 504-unit test is the more useful guide to late-game load. The two-slot, six-slot and stress runs produced 9,635,193, 16,358,549 and 9,795,930 bytes respectively. The 1–2% movement in JSON timings was small and mixed. A faster JSON codec cannot be inferred from these numbers.

The network harness measures packing, host history reconstruction, JSON encoding plus decoding, and guest reconstruction plus application separately. It excludes live WebRTC, signaling, round-trip latency, packet loss, rendering and guest interpolation between packets. Packet sizes include the benchmark's sequence number and exclude transport framing. These results describe CPU cost at each endpoint. These CPU runs deliberately kept the JSON transport constant to isolate the simulation and reconstruction changes.

**Parity checks.** SHA-256 digests matched across revisions for the final serialized state, the sequence of JSON packets, and each side's final crystal texture and instance buffers. Host and guest hashes were each compared with their own baseline. The normal network runs sent 2,250 snapshots per match. An independent comparison of 2,400 path queries on 20 randomized, divided maps returned the same tile paths, including ground and hover movement, smoothed and unsmoothed partial routes, and opening a crossing after a failed search.

**Local WebRTC.** A separate Chrome smoke test starts two NetSessions with manual signaling in a temporary profile. It sends a guest movement command, runs 120 simulation ticks, broadcasts every other tick and steps the guest between sends. The host acknowledged the move. The guest received one keyframe and 59 deltas in order, with no rejected snapshots or errors. Both peers ended with eight units and identical crystal amounts. There were no external signaling or ICE servers.

### Unit layout and memory

Before the final unit layout change, units picked up optional properties in different orders as they moved, took damage, entered fog or activated faction abilities. A V8 diagnostic found 60 distinct object layouts among 387 units after 300 ticks. An experiment reserving only some of these properties helped simulation but made guest updates slower. Reserving the existing interpolation and replicated status properties at the same time improved both.

The optional properties are initialized to `undefined` so that first-use logic and serialized values stay unchanged. In a separate Node heap check after garbage collection, adding 6,000 fresh droids after 1,000 warm-up spawns used roughly 1,700 bytes per droid before and 2,033 bytes after. That is about 164 KiB extra at 504 fresh units. This estimate includes array and index growth, varies by engine, and excludes the later allocations those units would otherwise make. The failed-path cache holds one byte per tile per active pathfinder. Fog texture comparison uses one byte per tile per tracked texture.

### Map generation

Generating all 37 catalog entries in order at seed 1337 took 9.47 s before and 8.63 s after in one paired run. The timer covers generation only. All 37 SHA-256 hashes of the JSON-serializable map data matched. The procedural entry uses four players. Variants with multiple supported sizes use the catalog default. Map generation time varies enough that the total is more useful than the timing of any one cold start.

### WebGL2

| Scene | Triangles before → after | Fewer triangles | Draw calls before → after | GPU ms before → after |
| --- | ---: | ---: | ---: | ---: |
| Rustbasin base | 359,076 → 206,170 | 42.6% | 187 → 149 | 6.70 → 6.03 |
| Rustbasin wide | 2,009,211 → 1,613,346 | 19.7% | 319 → 286 | 6.68 → 6.83 |
| Rustbasin close | 722,182 → 416,528 | 42.3% | 200 → 139 | 6.63 → 6.30 |
| Helios Commons base | 2,058,992 → 748,824 | 63.6% | 174 → 141 | 7.53 → 7.02 |
| Helios Commons wide | 5,391,836 → 3,351,536 | 37.8% | 316 → 314 | 9.50 → 9.77 |
| Helios Commons close | 1,621,882 → 690,774 | 57.4% | 118 → 101 | 7.82 → 5.60 |

The paired browser test alternates blocks of frames with the existing coarse prop chunks and with per-instance clipping enabled. Each timed run has 50 GPU timer samples per mode at 1920 × 1080. The GPU column shows the median of five per-run medians. The camera starts over the player's base with fog, then views the center and a close-up with observer visibility. Shadows, bloom, outlines and ray tracing are enabled. This GPU used sRGB. The harness disables live signage, uses a fixed simulation state and advances visual effects. It reports the last sampled frame's geometry counts, so small differences in particle counts between blocks are possible.

Across 30 comparisons, all normal, depth and object-ID attachment bytes matched. The color and emissive buffers showed some variation. The largest color difference was 2,437 bytes out of at least 8,294,400. A control that drew the same path twice also varied by up to 2,341 color bytes. This checks geometry and visibility directly, but cannot certify identical final pixel values on every GPU.

Both wide views had slightly higher median GPU times with clipping, by 0.15 and 0.27 ms respectively. The direction varied across runs. The clearest gain was the close view of Helios Commons, where the median dropped by 2.22 ms.

During the rendering pass, the existing 1280 × 720 introduction test with the governor off reported median GPU times of 5.16 → 4.77 ms on Rustbasin and 5.58 → 5.02 ms on Blackout Megaplex. Both sampled introductions stayed below 16.7 ms of GPU work on every frame. The largest intervals between frame callbacks still exceeded 300 ms at the opening curtain. These are single-run timing observations, and headless presentation can stall independently of the GPU.

The GPU time includes the full renderer. Removing off-screen triangles leaves full-screen lighting, GI, bloom, compositing and visible fragment shading in place. Measure GPU time and player-visible FPS separately from geometry counts. The browser benchmark excludes HUD layout, presentation pacing and native WebView overhead.

## Why the changes help

- **Orders and movement.** A fully exhausted A* search proves that no visited tile can reach an unvisited goal under the same movement and alliance rules. The pathfinder remembers that set. A retry with the same start and goal can reuse the predecessor chain. For another start in the set, the best possible octile distance bounds the partial search. It still uses the original heap and tie order until that fallback is settled. Obstacle, terrain and diplomacy updates invalidate the proof. Path smoothing locates the first ford once per anchor.
- **AI and combat.** A build candidate can replace the incumbent only if its score is strictly better and it passes the same placement checks. An AI saving up only needs to establish that some legal site exists. Before it buys, it ranks the sites again. Target acquisition checks concealment before accepting a candidate that could win. Scouts share an ordered list of damaged vehicles for the healing phase and recheck health before each heal.
- **Resource simulation.** Terrain moisture and alpha are constant during play. Rebuilding the crystal layer updates root colors and instance data, clearing stale colors even when both the crystal and its root vanish. Empty cells skip the growth and packing math. Instance order, scale, material, animation phase and object IDs are preserved.
- **Networking.** Ordered rows compare directly until the first ID mismatch. The remaining suffix uses an ID map for additions, reordering and removals. A patch list is allocated only for a changed row. Crystal updates with unchanged membership share unmodified rows and copy patched ones. The general merge still handles insertions, removals and out-of-order data. A guest receiving the same immutable tile array can apply new reserve levels without rebuilding the geometry.
- **Fog, minimap and observers.** Visibility decays four cells at a time, with a scalar tail. A private cache compares the packed grid with the previous texture contents. The simulation's visibility counters still advance as before. The renderer can skip uploading an unchanged texture. The minimap clears old colors before drawing published crystal tiles and applies the current viewer's exploration mask. Dirty or legacy data takes the full scan.
- **Rendering.** Prop chunks remain the broad filter. Bounding spheres include rotating parts, UV pivots, per-instance scale and the building height multiplier. A camera-invisible object can still enter the light's pass. The packed prefix keeps visible instance order and the tail retains off-screen shadow casters. Matrix changes trigger classification, and unchanged membership can keep the same GPU buffers. WebGL2 range uploads avoid short-lived typed-array slices.
- **Startup.** Strict and relaxed expansion placement share reachability and clearance checks. Sign selection builds ordered lists of valid mounts. Opening-frame placement evaluates fields in the original order and sorts only candidates in the frame. The map recipe and RNG draws stay unchanged.
- **Audio, saves and replays.** Inaudible ambient emitters can be rejected before querying fog. Slot matching preserves exact-key priority, fallback order and all fades. Save and replay paths share a byte-view encoder with a native fast path and compatibility fallback. Saves reuse a temporary fog buffer and the local team's encoded exploration data. These changes reduce work and allocations. Their isolated frame-time impact was not measured.

## Checks

`bun run verify:all` passed. That includes formatting, lint, type checking, 32 shader validations, duplicate detection, 1,429 tests in 131 files and the production build. Regression cases are covered in `tests/perfMatch.test.ts`, `tests/propCulling.test.ts` and `tests/snapshotBinary.test.ts`.

## Reproduction

Run the following from the repository root. Use the same measurement scripts for both game revisions. To measure an older revision, place the scripts in its tools directory before bundling. Keep the rest of the machine idle during timing runs.

```sh
bun install --frozen-lockfile
bun build tools/measure-match.mjs --target=node --outfile=/tmp/match.mjs
node /tmp/match.mjs 2 3600 --offline
node /tmp/match.mjs 2 3600
node /tmp/match.mjs 6 3600
node /tmp/match.mjs 6 600 helios_commons 80
node --cpu-prof --cpu-prof-dir=/tmp /tmp/match.mjs 6 3600
bun build tools/measure-maps.mjs --target=node --outfile=/tmp/maps.mjs
node /tmp/maps.mjs 1337
node tools/smoke-webrtc.mjs
node tools/measure-render.mjs rustbasin
node tools/measure-render.mjs helios_commons
node tools/measure-intro-frames.mjs --maps rustbasin,blackout_megaplex
bun run verify:all
```

The results above used a separate temporary bundle of each revision with the same measurement entry point. The browser commands start a temporary Vite server and a fresh Chrome profile. The paired renderer test needs the new culling code to switch between paths. The match benchmark and its `tools/bench/scenarios.mjs` helper keep JSON constant across revisions. The separate WebRTC test compares actual frame formats. CPU profiling is a separate run because profiling itself affects timing.

## Remaining costs and limits

The 504-unit test still spends about 223 ms spawning and issuing six orders together. A real-time frame budget cannot accommodate that entire burst. Ordinary simulation ticks are much shorter, but this scenario can still hitch. Moving work across ticks would change the order in which player and AI decisions take effect.

In the stress case, moving units, spatial queries, combat and serializing changed unit state still dominate. During ordinary matches, ambient traffic, AI, crystal spread and fog still run on the main thread. Large GPU gains beyond the measured clipping savings require addressing visible-pixel work. A change to lighting math, texture sampling or update frequency would need its own fidelity evidence. This pass leaves those settings alone.

The production build still warns about the 5.48 MB main JavaScript chunk (1.60 MB gzipped). Locales already load separately. Splitting the eager game, model and agent code would require measuring the effect on time to a playable match and first use of those features. This change leaves startup feature availability intact.

The tests cover the shared game code. A real multi-machine session, long-running thermal behavior, low-end GPUs, HDR displays, native desktop packages, and individual browser engines beyond Chrome were outside these measurements.
