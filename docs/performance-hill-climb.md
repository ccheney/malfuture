# MALFUTURE performance experiments

This study starts at `67e502ac`. The [earlier performance study](performance.md) and [WebRTC codec comparison](multiplayer-performance.md) describe improvements already present in that revision. Their hardware and workloads differ from this run. The [later strategy and experiments](performance-strategy.md) start at v1.9.0.

## Release comparison

The game code at `67e502ac` matches v1.5.0. Revision `fd98de3c` contains the performance changes in v1.5.1. On an Apple M5 Max, the same driver ran each match four times per build and engine, alternating which build ran first. Simulation time and p95 tick time both fell in all 80 pairs. Median total simulation time fell by 35.3–58.7% across the twenty comparisons. The 95th percentile tick took 33.8–48.5% less time. Processing multiplayer snapshots took 30.0–55.8% less time.

In the Helios match with a buffered guest, six teams fielded up to 504 units. The p95 tick fell from 4.815 to 2.871 ms in Node and 3.931 to 2.380 ms in Bun. The guest ran at 60 Hz. Its own p95 update time fell from 0.364 to 0.240 ms in Node and 0.375 to 0.236 ms in Bun. These measurements cover CPU work without drawing or network delay. They do not estimate displayed FPS.

The tables report medians for each build. Each total covers the full match. Each p95 is the median of four per-run percentiles. Compare a row with its own baseline because durations, seeds and player counts differ. Both offline matches have one idle human slot. The multiplayer scenarios use AI teams. Snapshot processing includes the host and guest work through receipt. Guest interpolation is timed separately.

**Node v24.22.1**

| Match | Simulation, ms | Change | p95 tick, ms | Change | Snapshot processing, ms | Change |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Rustbasin offline | 898 → 581 | −35.3% | 0.529 → 0.303 | −42.7% | — | — |
| Helios offline | 2319 → 1218 | −47.5% | 1.327 → 0.827 | −37.7% | — | — |
| Rustbasin duel | 1191 → 754 | −36.7% | 0.679 → 0.433 | −36.2% | 597 → 338 | −43.4% |
| Helios, six teams | 2869 → 1390 | −51.5% | 1.674 → 1.011 | −39.6% | 1385 → 688 | −50.3% |
| Blackout duel | 1224 → 719 | −41.3% | 0.694 → 0.423 | −39.1% | 591 → 311 | −47.4% |
| Helios battle | 1830 → 854 | −53.4% | 5.345 → 3.284 | −38.6% | 790 → 485 | −38.6% |
| Helios second seed | 2614 → 1243 | −52.4% | 4.810 → 2.760 | −42.6% | 1169 → 673 | −42.4% |
| Helios with guest playback | 2681 → 1293 | −51.8% | 4.815 → 2.871 | −40.4% | 1135 → 642 | −43.4% |
| Six Sector Ring | 2786 → 1266 | −54.6% | 5.210 → 2.829 | −45.7% | 1211 → 679 | −44.0% |
| Helios, 12,000 ticks | 14675 → 6066 | −58.7% | 2.814 → 1.450 | −48.5% | 6856 → 3027 | −55.8% |

**Bun 1.4.5**

| Match | Simulation, ms | Change | p95 tick, ms | Change | Snapshot processing, ms | Change |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Rustbasin offline | 926 → 559 | −39.7% | 0.483 → 0.320 | −33.8% | — | — |
| Helios offline | 2081 → 1103 | −47.0% | 1.237 → 0.752 | −39.2% | — | — |
| Rustbasin duel | 1313 → 693 | −47.2% | 0.714 → 0.438 | −38.7% | 433 → 267 | −38.4% |
| Helios, six teams | 2427 → 1278 | −47.4% | 1.513 → 0.899 | −40.6% | 972 → 577 | −40.6% |
| Blackout duel | 1331 → 712 | −46.5% | 0.695 → 0.428 | −38.4% | 411 → 249 | −39.4% |
| Helios battle | 1405 → 749 | −46.7% | 4.098 → 2.684 | −34.5% | 567 → 397 | −30.0% |
| Helios second seed | 2120 → 1140 | −46.2% | 3.891 → 2.372 | −39.0% | 886 → 578 | −34.8% |
| Helios with guest playback | 2192 → 1148 | −47.6% | 3.931 → 2.380 | −39.5% | 828 → 522 | −37.0% |
| Six Sector Ring | 2279 → 1110 | −51.3% | 4.151 → 2.401 | −42.1% | 857 → 555 | −35.3% |
| Helios, 12,000 ticks | 11488 → 5396 | −53.0% | 2.274 → 1.288 | −43.4% | 4863 → 2575 | −47.0% |

Some pauses were too rare to affect p95. In the ordinary six-team Helios match in Node, the median of the slowest ticks after the first fell from 30.97 to 5.23 ms. The four original runs peaked between 30.6 and 31.4 ms after the first tick. All four updated runs stayed below 6 ms after that tick. The opening tick still cost 30.34 ms on this workload. In the smaller Rustbasin duel the opening tick went from 25.43 to 25.54 ms. In Bun, the slowest tick after startup in the offline duel rose from 2.41 to 2.97 ms by the same measure. The median time to save at the end of the ordinary six-team match rose from 4.07 to 6.14 ms in Bun. The driver takes only one save timing per game, outside the simulation and snapshot totals.

State checks ran separately every 100 ticks. On each engine all 342 checkpoints over 34,200 ticks matched its own baseline, including saves, replay checksums, visibility, crystals, city traffic and the applicable guest state. The framed streams matched byte for byte across 16,845 snapshots per engine. The Node stream totaled 78,264,960 bytes and the Bun stream 78,038,415 bytes. Each engine is compared to its own reference. The simulation rate stays at 20 ticks per second.

A separate test over an ordered WebRTC channel in Chrome received all 60 snapshots in each of two games, with one keyframe and 59 deltas per game. Both guest commands were acknowledged, no packets were rejected and the crystal amounts matched. The larger game started with 504 units. At tick 120 the host and guest each had 481. Reproduce with `node tools/smoke-webrtc.mjs` and `node tools/smoke-webrtc.mjs --stress`.

The component studies below explain the changes. Their timings overlap. For example, skipping an unreachable order can save both a heap search and many terrain reads. Adding those savings would count some of the same work twice.

## What counts as a win

Keep the fixed 20 Hz simulation, update order, complete AI and traffic, replay behavior, fog of war, visual quality and multiplayer protocol. Measure the expensive work in a real match, try a change, compare against the last accepted version and then check the combined result against the untouched game. A faster local operation can make the whole match slower.

1. **Measure** with fixed seeds and inputs. Separate world creation, deployment, simulation, packet preparation, encoding, decoding, guest application and drawing. Profile separately from timing runs. Look at long ticks as well as total cost.
2. **Remove unnecessary work** before speeding up inner loops. Count path expansions, candidate pairs, active tiles, submitted instances and bytes. Check an ordinary match and an intentionally crowded one.
3. **Keep the same decisions and output.** Compare route sequences, ordered snapshot bytes, serialized states, crystal textures, instance streams, ambient agents and generated maps. Use focused tests for invalidation, rewind and boundary cases. Compare render targets when changing GPU submission.
4. **Repeat** in alternating order. Revert experiments that lose on the intended workload or raise correctness risks. Check a second seed and another engine. Record uncertainty where a machine or browser cannot supply a counter.

## Reproducing a match comparison

Use identical drivers on both versions. These commands take a read-only archive of the original source and build both bundles in a temporary directory. Run from the repository root with Node and Bun available.

```sh
trial=$(mktemp -d)
git archive 67e502ac src tools | tar -xf - -C "$trial"
cp tools/measure-match.mjs "$trial/tools/"
bun build "$trial/tools/measure-match.mjs" --target=node --outfile="$trial/before.mjs"
bun build tools/measure-match.mjs --target=node --outfile="$trial/after.mjs"
node tools/compare-matches.mjs "$trial/before.mjs" "$trial/after.mjs" \
  --runs 4 --scenarios offline,offlineSix,duel,six,city,battle,battle2,playback,ring,late --json > "$trial/results.json"
```

The comparison alternates process order and checks all untimed results on every run. It stops at the first divergence. Compare each engine against its own baseline. Replace `node` with `bun` to exercise JavaScriptCore. The binary run includes application framing, reconstruction and guest application on one computer. It does not measure WebRTC latency. `--offline` omits replication. A direct run without either mode retains the historical JSON path.

Each run pairs one baseline with one candidate on the same scenario. `changePercent` compares the two medians. `pairedMedianPercent` takes the median percentage change within pairs and is `null` when any baseline is zero. `lower` counts the pairs in which the candidate took less time or missed fewer tick budgets. `tied` counts exact ties. Inspect the raw measurements when the two percentages disagree.

The simulation measurements include the first step in all totals and percentiles. Compare `firstTick` with `maxAfterFirst` to distinguish the cost of starting a full army from the worst pause later in that run. A one-step run omits the latter. A single maximum is sensitive to scheduling and garbage collection.

The packet-only scenarios feed snapshots to the guest without running its frame loop. This stresses receipt and can fill the effect queues. The `playback` scenario uses the same army and seed as `battle2` and polls the send throttle at 60 Hz. It retains snapshot history, runs the real guest buffer and interpolation, ages visual effects and checks guest visuals. All arrivals are immediate and acknowledgments are assumed to succeed. The `client` and `clientP95` metrics measure total and p95 guest update time excluding rendering and receipt. The fixed frame clock changes the packet schedule, so compare each scenario with itself.

For a separate correctness pass, repeat the comparison with `--runs 1 --hash-every 100` and a different output file. Keep the same ten scenarios. At each checkpoint the driver compares saves, replay checksums, raw crystal layers, crystal textures and instances, current fog grids and textures, traffic and buffered guest poses. Saves alone lose the distinction between currently visible and previously explored terrain. Checkpoints can affect garbage collection, so leave them out of timing runs.

### Isolating pathfinding

The route driver records world orders in a seeded, offline game. It saves terrain, blockers, gates and alliances by revision. It copies waypoints before units consume them. An untimed replay must reproduce each waypoint. The following passes time only the requests within each revision. The counts distinguish orders from searches that entered A*. The SHA-256 digest includes inputs and outputs in order. Compare the digest, order count and waypoint count within the same engine. A faster algorithm can change the number of searches.

Use the same temporary checkout as above. Each command captures the scenario once and replays it three times after verification. Alternate process order across repetitions.

```sh
cp tools/measure-routes.mjs "$trial/tools/"
cp tools/bench/pairs.mjs "$trial/tools/bench/"
bun build "$trial/tools/measure-routes.mjs" --target=node --outfile="$trial/routes-before.mjs"
bun build tools/measure-routes.mjs --target=node --outfile="$trial/routes-after.mjs"
for scenario in duel battle ring late
do
  node "$trial/routes-before.mjs" "$scenario" 3
  node "$trial/routes-after.mjs" "$scenario" 3
done
```

The route workloads have their own durations. The duel captures 5,000 ticks on Rustbasin. Battle captures 2,000 ticks on Helios Commons with seed 31781. Ring captures 1,600 ticks on Six Sector Ring with seed 8675309. Both battles add 80 units per team. Late captures 12,000 Helios ticks without reinforcements. The duel and late game use seed 1337.

With the pathfinder changes through `749c2738`, every order and waypoint matched `67e502ac` within its engine. Each time below is the median of three fresh processes, each reporting the median of three warmed replays. Capture, validation and loading a new obstacle revision are outside the timed sections. The small duel was noisy, with two of three Node pairs improving.

| Workload | Node orders | Node A* searches | Node replay, ms | Bun orders | Bun A* searches | Bun replay, ms |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Duel | 227 | 134 → 65 | 8.0 → 7.4 | 227 | 134 → 65 | 9.4 → 7.8 |
| Battle | 26,276 | 26,049 → 6,394 | 373.8 → 159.3 | 25,032 | 24,814 → 5,685 | 277.4 → 113.7 |
| Ring | 20,555 | 20,499 → 6,815 | 156.8 → 101.9 | 19,441 | 19,355 → 6,167 | 85.2 → 56.0 |
| Late | 26,064 | 25,434 → 13,441 | 812.8 → 598.0 | 25,938 | 25,308 → 13,428 | 623.9 → 457.8 |

The largest savings came from avoiding searches for strict, clear segments and reusing detours while the board and gate permissions matched. The last two changes affected the heap and search markers. In a separate five-pair comparison on the same recorded Node orders, these reduced combined replay time another 2.2% in Node and 9.9% in Bun. The marker grid shrank from 288 KiB to 72 KiB per pathfinder. A separate differential test compared 108,000 paths per engine with frequent marker rollover, mixing ground and hover movement, gate permissions, blocked goals, partial paths, slopes and raw or smoothed routes.

### How the simulation changes were selected

The following experiments used temporary instrumented builds on an Apple M5 Max. Each row measures one operation against the preceding version of that operation. Percentages report the reduction in its elapsed time, rounded to the nearest percent. The counts include any warm-up queries used for correctness checks. These workloads repeat operations from fixed game states much more often than a normal match does. Their improvements overlap and cannot be added together.

| Operation | What changed | Workload | Node | Bun |
| --- | --- | --- | ---: | ---: |
| Target selection | Reject grid cells containing only teammates before the ordered target scan | 735,910 probes on received formations | 18% | 26% |
| Target selection | Avoid a callback and reject distant vault guards on either axis before taking the exact distance | 735,910 probes, five pairs | 16% | 18% |
| Target selection | Index the next occupied building cell on each grid rebuild | Same probes, six pairs | 12% | 15% |
| Target selection | Walk each row directly and check diplomacy for candidates that can win | Same probes, six pairs | 12% | 5% |
| Target selection | Separate secondary scoring and reject distant drones and garrisons before computing distance | Same probes, six pairs | 12% | 9% |
| Separation | Bound the search with the largest live radius and motion since grid rebuild | Same formations with sequential movement and grid rebuilds | 26% | 40% |
| Placement failure reason | Share the footprint check and preserve the priority of failure reasons | 1,104,000 checks near buildings | 17% | 40% |
| Vent search | Reject known vents whose candidate area cannot reach a friendly building's influence | 34,560 searches with ordinary and enriched test inputs | 51% | 54% |
| Build candidate search | Clip rows to the search disk and reuse exact distances for common offsets | 2,880 searches | 11% | 25% |
| Build candidate search | Visit just the edges of the one-tile margin | 4,320 searches | 18% | 13% |
| Wall scoring | Bound perimeter checks and reject impossible two-by-two blocks early | Full wall searches among 3,738 build queries, each repeated 12 times | 27% | 41% |
| Chitin cultivation | Clip disks to the board and skip tiles already at their root target | 280,000 calls including edge and saturated cases | 82% | 81% |
| Income and storage | Reuse the income scan to collect facilities, rank them and calculate capacity | 22,400 updates each with 19 and 109 buildings | 28% | 24% |
| Definition resolution | Share merge functions and try the canonical faction row first | 2.2 million lookups each for buildings, units and research | 48% | 52% |

**When to use a summed-area table.** Map generation already [builds one lazily per queried biome](../src/game/map/constants.ts). The same technique looked promising for building margins. With 180 repeated searches per team on fixed boards, the table beat the edge scan by 8 ms in Node and 17 ms in Bun. During 7,200 ordinary ticks, 4,826 searches involved 121,249 margin checks but 535 changes of grid revision across the AI controllers. In this instrumented run, rebuilding the tables took total search time from 86 to 111 ms in Node and from 84 to 113 ms in Bun. Keep the edge scan. Revisit shared tables if the ratio of queries to grid changes rises substantially.

**Scope of the results.** The definition cache saved about 1% of total simulation time in the six-player and late matches and was close to neutral in Ring. Cultivation cut total tick cost by about 1–2% in these games. The facility inspector now computes just the requested row. It took 19% less time in Node and 14% less in Bun. The separate diagnostic that returns every row took 6% longer in Bun. The game loop and inspector no longer call that diagnostic. A differential test across 30,000 randomized team setups checked the ranking, output and inspection results for 507,759 buildings, including unpowered, packing and unfinished structures.

### Sparse target searches

Of the 735,910 searches, 627,340 looked beyond the unit grid. A cheap axis check can reject a distant vault guard or drone. Keep `Math.hypot` for the final decision. Squaring both distances can change ties through rounding or overflow. Vault guards prefer the last equally close candidate. Units and buildings use the lower simulation index.

The 39 × 39 building grid changes much less often than it is searched. On rebuild, scan it backwards and store the next occupied cell at or after each position, including a sentinel past the end. Each query walks only those cells within its row bounds. This costs 6,088 bytes per grid and keeps the original visit order for multi-cell structures and effects that stop early.

The two received formations provided 1,290,807 correctness probes per engine, but none chose an enemy building. A second test generated 1,450 boards with 51,620 buildings and 52,351 units, including large footprints, empty grids and positions on map boundaries. It checked 464,000 selections, including 72,130 building results, and 793,259 ordered visits in 116,000 building queries. Another 804 boards exercised occupied garrisons, which won 2,918 of 257,280 searches. Both engines matched the original selections, misses, visits and early exits.

The changes from `85ec4cbb` through `09b388a8` reduced median total simulation time by 2.8–4.6% in Node and 3.3–5.1% in Bun across the three reinforced matches. The p95 tick time fell by 1.6–3.5% and 1.8–2.7% respectively. The first six Node pairs on Blackout showed a 0.009 ms p95 increase. In a repeat with 14 pairs the two medians rounded to 0.420 ms each. The first tick there still went from 23.18 to 23.50 ms. In eight further Bun pairs, total time and p95 on Blackout were within 0.5%.

### First tick and shared terrain

The crowded scenarios exposed a cost that p95 missed. [V8 documents how a field can change representation](https://v8.dev/blog/react-cliff) when its first fractional value arrives. Even units created with identical keys in identical order can then need migration. A Node trace from deployment through tick two in Helios with 80 extra units per team reported 4,911 migrations. Initializing eight continuous fields and the two health fields from double precision storage brought that to 855. The game still starts each timer at positive zero and uses the exact health calculated for each spawn.

In separate uninstrumented runs, the first tick was faster in all 18 Node comparisons across the three reinforced scenarios. The medians for the two Helios seeds went from 46.2 to 39.1 ms and 42.7 to 38.0 ms. Ring went from 46.9 to 39.3 ms. The benefit depends on the runtime and army size. An ordinary six-player start was 2% slower in Node. Bun saw little first-tick change on Helios and a 7% increase in Ring, but total simulation time fell in all 20 Bun pairs across five scenarios, including 3–5% in the reinforced games.

The first AI controller computes the initial ground, hover, shoreline and high-ground layers. Subsequent controllers with matching inputs can copy these layers while keeping their own crossing overlays and visibility. Check the biome and walkability bytes before copying, resample elevation and compare it before reusing the high-ground result. Release the temporary copy when the last controller consumes it. A comparison on 7,488 generated inputs per engine checked all six arrays, including changed grids and views at nonzero offsets.

In six alternating pairs, the median sum of all controllers' terrain refresh times in the first tick fell from 5.02 to 2.71 ms on Node and 4.83 to 2.92 ms on Bun for the reinforced Helios match. With six ordinary starts on Ring it fell from 4.64 to 2.95 ms and 4.45 to 2.35 ms respectively. The benefit was smaller with two controllers on Rustbasin, from 2.95 to 2.51 ms and 2.87 to 2.04 ms. These timings isolate the refresh routine inside an instrumented first tick.

### Traffic and steering

The ground traffic generator chooses the next road tile in a cardinal direction. In 1,800 ticks of a Rustbasin duel, all 1,171,890 target checks were on the same row or column. The lane offset meant that both components of the remaining movement vector were usually nonzero. Use the tile step directly for turn and lane selection, keeping the full vector for steering. A 6,000-tick traffic replay took 179 → 174 ms for ground vehicles on Node and 218 → 195 ms on Bun, using medians of five trials.

Steering wraps small angles by subtracting a whole number of turns. The [ECMAScript remainder](https://tc39.es/ecma262/multipage/ecmascript-data-types-and-values.html#sec-numeric-types-number-remainder) uses a quotient truncated toward zero. With the binary64 value of two pi, the first eight products are exact. The general remainder still handles larger angles. Checks on 18,779,859 pairs per engine included neighboring floats around either side of every cutoff.

The combined changes had a small effect on match time. In four alternating pairs the offline duel took 579 → 576 ms in Node and 586 → 549 ms in Bun. Blackout took 732 → 715 ms and 734 → 699 ms respectively. Per-engine comparisons with the original game matched at 342 checkpoints across 34,200 ticks.

A later trial initialized the cars' pause timers from the same double precision storage used for units. This prevented 679 V8 migrations by tick two, but total simulation time changed by less than 1% in either direction on all five Node scenarios. Bun improved by 2–4% in the two reinforced six-player scenarios and slowed down in all four offline duels. The cars retain their simpler initialization.

### Fog of war and remembered objects

Decay and texture publication both scan the live grid. In 21 recorded team views, most groups of 32 tiles either had no live sight to decay or matched the preceding texture. A bitwise OR detects any visibility bit in eight words. For texture changes, OR the eight word differences. Two identical edits must both survive the check. Continue testing each word of a changed group so the uploaded rectangle stays tight. The comparisons work with direct grid edits, replacements on replay seeks and unaligned grids.

| Replay of fog operations | Node ms | Bun ms |
| --- | ---: | ---: |
| Original scan at `23c4ac31` | 289.3 | 186.1 |
| Skip groups without current sight | 234.2 | 173.3 |
| Also skip unchanged texture groups | 181.6 | 154.0 |

These are medians of five fresh processes per variant after two passes in each process. The trace includes a Rustbasin duel, reinforced Helios playback, a reinforced Ring battle and late Helios play. Across 15,979 decays and 393,024 reveals, all 16,005 grid checks matched on each engine. Of these, 9,910 also checked texture bytes. Most sight sources in the reinforced host moved between updates. Just 21% repeated at the same list position, compared with 82% in late play. A stationary-source cache would cover very different fractions of the work.

The end-to-end gain was smaller. In four alternating pairs the Node offline duel took 601 → 589 ms in simulation and p95 fell from 0.30 to 0.29 ms. Six-player playback without reinforcements took 973 → 965 ms in simulation and 207 → 199 ms for guest receipt. Both reinforced simulation times were within 1% of the prior version on both engines.

Last-seen memory checks bridge spans, choke endpoints and pumps without constructing point arrays. After a visibility check succeeds, the record can be updated without another grid lookup. Repeating 283 captured states 140 times took 61.7 → 57.7 ms in Node and 52.3 → 46.1 ms in Bun, using medians of five trials. Separate checks randomized 12,000 worlds per engine with six visibility updates each, including missing coordinates, team changes and save restores. The records and their saved order matched.

### Separating CPU, GPU and allocation costs

- Use `node tools/measure-gameplay.mjs city --frames 390 --seed 31781` to include the normal browser interface, live signs, audio updates, minimap and render submission. Run `duel` for the ordinary two-player game, `city` for two reinforced teams, or `battle` and `ring` for six reinforced teams. Each launch starts a fresh 1920 × 1080 profile at high quality with graphics relief disabled. Compare the same scenario, seed, initial and final ticks, unit counts and replay checksum.
- The gameplay driver uses the local development build's named `frame` callback. It advances its timestamps at 60 Hz, skips the intro and warms 65 frames. Chrome controls delivery. The full callback duration includes any 20 Hz simulation ticks that fell on that frame. The render interval includes the HUD and minimap. Chrome's page task, style and layout counters span the sampling window and overlap these timings. None of them measure GPU completion or displayed FPS.
- Use `node tools/measure-geometry.mjs --all` on each build to compare generated data before upload. Compare hashes within each engine. Even [ECMAScript's definition of Math.hypot](https://tc39.es/ecma262/multipage/numbers-and-dates.html#sec-math.hypot) allows different approximations, so replacing a distance calculation with an algebraic equivalent can change a route, a turn or the last bit of a vertex.
- Use `node tools/measure-render.mjs helios_commons --stress --advance --images` for a moving crowd. Hash all three G-buffer attachments and the final composited frames. Repeat on `six_sector_ring`, then omit `--stress` for ordinary matches. Remove `--images` for timing to avoid the additional composited-frame readbacks. Run against a complete checkout with `robots.txt`. If the dev server serves the main page instead, the extra game loop invalidates the timing.
- Add `--signage` to include live street signs, their buffer traffic and an extra set of hashes after the overlays. The sign atlas uses the Canvas2D path and a fixed 60 Hz update clock for repeatability. The gameplay benchmark exercises the browser's normal atlas selection. Upload counts and bytes cover `bufferSubData` calls. Texture transfers and driver-internal copies are outside these counters.
- Use `node tools/measure-intro-frames.mjs --maps rustbasin,blackout_megaplex` to distinguish synchronous launch work, animation callback gaps, shader compilation and GPU time. Keep the browser, resolution, quality settings and graphics backend fixed across comparisons.
- Run `node tools/measure-render.mjs rustbasin --warmup --signage` for an untimed WebGL check. The [audit](../tools/bench/warmup.mjs) starts the renderer three times in one context with different cameras and a shield impact. It fails on WebGL errors or a warmup draw that changes the screen outside the hidden frame. Compare its nine pixel hashes between builds. `firstSeenInPlay` lists configurations missed before first use. `warmupOnly` lists configurations the test did not exercise afterward. Both lists depend on the map and camera. The reported states are visible to WebGL and cannot tell us how many pipelines a particular driver compiled.
- Look for transient allocations with [Chrome's sampling heap profiler](https://raw.githubusercontent.com/ChromeDevTools/devtools-protocol/master/pdl/js_protocol.pdl). Include objects collected by minor and major GC, warm the same camera first and compare equal frame counts. These are statistical estimates of allocated bytes. They cannot measure a memory leak or a frame rate improvement by themselves. Disable profiling when collecting timings.

### What changed in the renderer

Each comparison isolates a change or group of related changes. Times are in milliseconds per workload, rounded to a tenth. Node and Bun each ran the same inputs against their own reference. The drawing tests here stop before the graphics driver. Costs overlap, so these differences cannot be added or interpreted as frame times.

| Work timed | Workload | Node before → after | Bun before → after |
| --- | --- | ---: | ---: |
| Build CPU models | Full library, six fresh builds | 456.8 → 290.7 | 342.5 → 309.6 |
| Build map rims | Three maps, same geometry runs | 117.3 → 69.6 | 106.5 → 83.0 |
| Find visible scenery and stage changed rows | 432 camera positions per map on Helios, Blackout and Rustbasin | 66.7 → 48.2 | 38.6 → 30.0 |
| Pose model parts with shared parent transforms | 600 animated units over 700 frames | 317.3 → 287.1 | 281.9 → 262.4 |
| Pack entity instances | 600 units, 6.68 million parts | 143.9 → 102.8 | 164.9 → 98.3 |
| Select and stage instance rows | Same run, 190,762 simulated uploads | 117.0 → 66.7 | 77.8 → 41.7 |
| Place weather particles | 13,000 frames, deterministic wind and wrapping | 151.7 → 100.2 | 107.7 → 77.4 |
| Populate the particle pool | Same run, direct writes into recycled slots | 50.2 → 38.1 | 52.4 → 33.7 |
| Build vehicle tracks | 5,200 frames with a 900-mark pool | 213.6 → 143.6 | 267.9 → 162.7 |
| Gather lights | 10,500 views on Blackout, Helios and Rustbasin, half with fog | 207.5 → 113.3 | 181.4 → 128.9 |
| Collect sign quads | Same views, including changing exploration | 402.3 → 221.6 | 330.1 → 210.1 |

**Geometry and shadows.** Reusable double-precision storage keeps coordinates intact until vertex packing. Model primitives and mesh merges reuse rotations. The comparison checks the resulting bytes before upload. An outline mesh now shares vertices with identical position bits across material seams. The eight outline copies benefited most at wide angles, with median GPU time down 2.3–3.7% in four interleaved Helios and Ring comparisons. Gains at other distances were less consistent. Keeping a compact mesh for the shadow pass as well cost over 700 KiB in the tested matches for little extra benefit. The outline-only variant used about 223 KiB.

**Buffer lifetime.** Entity submissions retain a copy of uploaded rows. Matching camera and shadow lists share a transform stream. If the lists differ, the shadow buffer needs only 12 floats per transform. A separate 2,400-unit replay compared the exact resident data through 249,820 uploads. In a moving 1080p Helios view with 480 extra units, Chrome's allocation sampler attributed about 423 MiB to rendering over 220 frames before material and instance reuse and 372 MiB after it. The corresponding earlier sample, before the work on emitter callbacks and animation transforms, was about 448 MiB. These are cumulative transient allocations.

**Visibility and memory.** The camera and the light have different visibility tests. Moving a rejected part ahead of another can also change tie order, so keep per-pass draw order stable. A light beyond the distance limit now skips appearance lookup. Sign mounts reuse their atlas keys and read the current slot. Each sign samples power and district influence only while its own tile is visible. The GPU clip test runs after updating sign memories and visible atlas slots. A four-map replay checked the light buffers, sign descriptors and memories at all 2,160 frames while changing fog, damage, mount transforms and atlas availability.

**Browser work.** Reading [layout-dependent dimensions](https://developer.mozilla.org/en-US/docs/Web/API/Element/clientWidth) after HUD changes can [force a synchronous layout](https://web.dev/articles/avoid-large-complex-layouts-and-layout-thrashing). The outline pass uses the [observed canvas size](https://developer.mozilla.org/en-US/docs/Web/API/ResizeObserverEntry/contentRect). The HUD defers font setup until a visible popup needs it. Removing only the width read shifted the work to the HUD. With both changes, a 390-frame high-quality trial after 65 warm-up frames saw style recalculations fall from 791 to 401 in Blackout and 802 to 412 on Helios. For each run, average the render times and take the median across four pairs per scene. That measure fell from 2.49 to 2.07 ms in Blackout and from 2.85 to 2.72 ms on Helios. Total page task time fell about 4% and 2%. A separate guard against repeated HUD attribute writes cut style calculation time by 18–23% in two trials with little change to whole-frame timing.

### Shader warmup and rematches

WebGL reported `INVALID_OPERATION` on the crystal draw when starting another match in the same context. A sampler still referenced a texture attached to the draw framebuffer. [WebGL forbids that feedback loop](https://registry.khronos.org/webgl/specs/latest/1.0/#webgl_gl_differences:~:text=Feedback%20Loops%20Between%20Textures%20and%20the%20Framebuffer) even if the triangle covers no pixels. Invalidate the lighting texture cache before binding the crystal samplers. The other draw calls can still reuse the lighting uniform block.

The driver can use both the [vertex layout](https://github.com/google/angle/blob/main/src/libANGLE/renderer/metal/mtl_state_cache.h#L266-L287) and the [attachment write mask](https://github.com/google/angle/blob/main/src/libANGLE/renderer/metal/mtl_state_cache.h#L430-L434) when caching pipelines. Rustbasin used eight explicit warmup configurations that never appeared in the subsequent draws, and first saw the shield dome during play. The revised pass uses the live write masks and strides. This includes both the 48-byte and 160-byte shadow streams. Repeated vertex indices keep the triangles degenerate, even with a populated effects buffer. Restore that buffer's index binding after the draw.

All nine explicit configurations occurred in the hidden or visible frames of the three-start audit on Rustbasin, Blackout, reinforced Helios and reinforced Ring. The 36 screen hashes matched before and after moving the explicit draws behind the hidden frame. In a separate check with opening cameras across 37 maps and two seeds, some openings needed the extra shadow, outline and effect draws. A few reached new billboard blends or water after the hidden frame. Camera coverage limits what warmup can predict.

For a separate timing experiment, start a fresh 1920 × 1080 Chrome profile with signs enabled, advance 60 ticks and center on the local yard at height 48. Flush after inserting a [GPU fence](https://developer.mozilla.org/en-US/docs/Web/API/WebGL2RenderingContext/fenceSync) and poll it from subsequent browser tasks. Measure from the start of warmup to the first signaled result. This includes CPU work and polling overhead. An empty fence took about 0.6 ms. No fences or readbacks were added to the game.

Across six trials per order, submitting the hidden scene first brought the median time to the fence from 82.8 to 77.3 ms in Rustbasin and 91.7 to 86.3 ms in reinforced Helios. In Rustbasin the next two frames took 14.6 and 5.9 ms before the reorder and 6.9 and 12.7 ms afterward. Some work moved to the second frame. These isolated measurements cannot predict the delay before a player sees the game.

The full 10-second intro test alternated the two orders four times on each of three maps. The median synchronous setup time went from 303.1 to 303.4 ms in Rustbasin, 297.3 to 304.6 ms in Blackout and 333.9 to 328.9 ms in Helios. The median of the per-run GPU p95 times went from 4.66 to 3.43 ms, 2.28 to 2.32 ms and 4.96 to 3.86 ms respectively. Across both orders, all 14,081 sampled callbacks took less than 16.7 ms each on the CPU and separately on the GPU. Chrome logged no calls to `compileShader` or `linkProgram` during setup or playback. Gaps between callback entries still reached 38.3 ms. There was no consistent improvement to total setup time.

### Light masks and shadow samples

The CPU already selects up to 24 lights for the whole scene. Can individual fragments skip most of those lights? [Ikkala et al.](https://webpages.tuni.fi/vga/publications/HBIG_Ikkala2024_preprint.pdf#page=3) describe intersecting per-axis bitmasks to find candidate volumes. A test shader divided the map into strips along X and Z. Each strip stored one bit per overlapping light. A fragment intersected the two masks, visited the remaining bits from low to high, then tested the actual 3D radius. That preserved the order of floating-point additions. The [GLSL ES 3.00 bit conversion functions](https://registry.khronos.org/OpenGL/specs/es/3.0/GLSL_ES_Specification_3.00.pdf#page=98) let the shader recover a light index from the exponent of a single positive power of two.

Four, eight and sixteen world units per strip passed 2.88 million boundary checks apiece. With eight-unit strips, all three G-buffer targets matched in 87 synthetic and 36 moving Helios views. The small candidate lists still cost time. In the close Helios view, the median change in full-frame GPU time was **+27.5%**, slower in all 18 blocks. The same test switching between equivalent copies of the original shader measured +1.0%. Each block had four frames per shader in balanced order, after 36 warmup frames. Timing the second draw of a repeated frame against its first proved misleading, so the same-frame tests were used for pixel comparisons only.

Different fragments can now request different uniform records. [NVIDIA's shader guidance](https://developer.nvidia.com/blog/advanced-api-performance-shaders/) explains one possible cost of divergent access. These measurements on Apple silicon do not isolate its cause. Checking for an empty intersection helped in the wide view with little consistency elsewhere. A version with 24 expanded calls lost the WebGL context during a test run and was discarded. The game retains the sequential light loop.

Two attempts to simplify the nine shadow comparisons changed one color value in a wide Helios frame. Both moved the sampling offsets to integer texels. Offsetting the original floating-point coordinates before converting each sample matched the 36-frame comparison, but showed no consistent GPU gain. Keep the original sampling positions.

### Cables, posts and tire tracks

A cable's centerline lies between its straight chord and that chord lowered by the maximum sag. Test the four corners of this region against each clip plane. Pad for the sway, ribbon width and the extent of the two lights. An entirely hidden cable can skip all six segment calculations. Partially visible spans still use the ordinary per-quad test. A rejected span counts toward the original drawing budget. Map links and posts use the destination buffer's view, since the game may send these quads directly to the main renderer.

These isolated comparisons replayed five sets of map data from Helios, Ring, Rustbasin and two Blackout seeds. Wide and close cameras used heights 102 and 22. Each span trial used a moving, rotating camera. The mixed trials also moved the camera across the map and varied the zoom. The table gives median total milliseconds after 241 warmup frames, with five paired runs for the spans and six for the tracks.

| Work and total frames including warmup | Node before → after | Bun before → after |
| --- | ---: | ---: |
| Tower cables and lights, 12,000 wide | 294.7 → 156.0 | 324.8 → 132.8 |
| Tower cables and lights, 12,000 mixed | 124.1 → 56.5 | 141.2 → 47.9 |
| Tower cables and lights, 12,000 close | 75.7 → 24.7 | 87.5 → 21.6 |
| Overhead power, pipes and marker posts, 11,200 wide | 169.0 → 57.2 | 197.6 → 50.5 |
| Overhead power, pipes and marker posts, 11,200 mixed | 73.3 → 41.4 | 76.6 → 39.2 |
| Prepare tire tracks, 8,200 with a 900-mark pool | 228.1 → 123.0 | 209.9 → 162.6 |

The tower runs compared `b0bb9097` with `95349085`. Separating the loop and tabulating only the fixed sine samples accounted for 45 ms of the wide-view improvement in Node. Storing every interpolated coordinate brought little further benefit. Skipping individual clip checks for fully visible cables helped in wide views but cost more in close views. Separate comparisons checked the complete instance stream over 48,000 frames per engine for tower cables and 23,800 for map links and posts. These included missing cameras, modified coordinates, fog changes and over-budget maps.

The track timing compares `95349085` with `a5fbb8d3`. [V8's representation selection](https://v8.dev/blog/maglev) can keep floating-point values in registers when the compiler can see through the calculations. [JavaScriptCore](https://docs.webkit.org/Deep%20Dive/JSC/JavaScriptCore.html) makes its own inlining decisions. In Node the original writer was too large to inline at the track call site. Moving buffer growth into a separate function and applying defaults at the stores helped only when paired with a small per-mark function. The trace then showed both the writer and clip test inlined. Chrome's estimated allocations for the entire renderer fell from 358 to 318 MiB over 220 wide frames. All 3,454,899 quads in a 6,300-frame track check matched by hash on both engines.

**When to reuse a row.** Comparing the entire effects buffer with a CPU copy saved bandwidth but cost more CPU time. In two Chrome sessions per map, a Helios pan went from 80.0 to 30.9 kB per draw, but median CPU time rose from 3.6 to 9.1 µs and median GPU time barely changed (453 to 454 µs). A Ring pan showed the same pattern. [ANGLE's Metal buffer code](https://raw.githubusercontent.com/google/angle/main/src/libANGLE/renderer/metal/BufferMtl.mm) illustrates why API bytes alone are incomplete. An in-use buffer may require additional copies to preserve the unmodified regions.

Instead, `5488e4db` reuses the clip result for a stationary tread mark. Bounds and exploration remain live. The row must still be in the same slot with unchanged color and full opacity. Changing the view, fading a mark, recycling its slot or skipping a frame invalidates reuse. Only contiguous, already uploaded rows at the start of the stream can bypass WebGL submission. Subsequent rows can still save CPU work.

In six paired runs over 7,300 frames with five new track pairs per frame, a fixed projection reduced geometry preparation from 109 to 86 ms in Node and 146 to 95 ms in Bun after 201 warmup frames. With a moving projection, the same work cost an extra 0.47 and 0.29 µs per frame respectively. Across 24,300 frames per engine, the full geometry hashes matched through fog changes, expiration, camera jumps and recoloring.

The following Chrome checks used four poses per map, 100 frames per motion after 12 warmup frames, one simulation tick every third frame. Every [GPU buffer readback](https://developer.mozilla.org/en-US/docs/Web/API/WebGL2RenderingContext/getBufferSubData) matched the active CPU rows. Uncached track emission was also checked in the same frame. The totals below exclude warmup. All 5,265 readbacks including warmup were checked.

| Map | Wave 2 uploads, MB | Bytes saved while stationary | Saved with a camera move every 14 frames | Saved while panning or rotating |
| --- | ---: | ---: | ---: | ---: |
| Helios Commons | 57.30 → 38.92 | 66.5% | 60.2% | 0% |
| Six Sector Ring | 76.54 → 54.86 | 60.3% | 51.9% | 0% |
| Blackout Megaplex | 12.83 → 12.53 | 0% | 8.8% | 0% |

### Live signs and map updates

The live-sign pass now submits one 76-byte record per rectangle. It shares a static quad and suppresses uploads of unchanged rows. On Blackout with a moving camera, clipping and then instancing took average sign traffic from 89,855 to 79,950 to 17,948 bytes per wide frame. At the closer pose the sequence was 48,271 to 4,042 to 527 bytes. The 54 matched image checks covered the G-buffer, overlays and final composites on Blackout and Helios.

To isolate the sign draw, replay the same collected signs at the same atlas revision. Two Chrome trials per scene used 97 panning poses and 100 paired blocks of 10 draws, alternating order. After clipping, changing the drawing method lowered median GPU time per sign pass from 0.130 to 0.070 ms and 0.116 to 0.067 ms on Blackout. On Helios the two pairs were 0.098 to 0.050 ms and 0.101 to 0.052 ms. With 324 stationary signs, the buffer went from 80,352 bytes per frame to zero after the first upload. Whole-frame GPU timings were too variable to infer the same percentage improvement for gameplay.

Smoke and glow share the sign shader. They keep independent instance buffers because the two blend operations must run in order. Four full-precision corners, a color and three effect parameters take 72 bytes per quad, down from 248 with repeated vertices and indices. An unchanged prefix needs no transfer. Across the five ordinary camera sequences in the sign benchmark, the old pass averaged up to 3,224 bytes per frame. After warmup the new pass sent no geometry in those sampled windows. Animation still runs in the shader.

A separate test rotated through 97 poses at height 102 over 250 closely spaced masts and refineries, generating 282 quads before clipping. Average upload per pass fell from 69,936 to 19,868 bytes. Four paired Chrome sessions on Blackout and Helios used 99 blocks of nine submissions after 30 warmup blocks. Within each session, median GPU time for this pass fell by 25–53%. The shared shader's sign timings were within 5% of their previous median in either direction. All 135 scene image checks matched. A further 26 dense poses with all four sprite types matched the previous color and emissive pixels.

The [map update driver](../tools/measure-map-updates.mjs) exercises the game's actual WebGL 2 uploads in a local Chrome page with no other game loop. For the earlier build, copy the driver into the same location in a complete checkout of `0b3d75d0`. These measurements compare that revision with `a70010bb`.

```sh
node tools/measure-map-updates.mjs --check-every 1
node tools/measure-map-updates.mjs --stride 5 --check-every 1
node tools/measure-map-updates.mjs --stride 40 --check-every 5
```

In each run the camera follows a fixed path. Five offline matches cover Rustbasin (2,400 ticks), Blackout (1,300), a reinforced Helios battle (1,450), Six Sector Ring (4,800) and a longer Helios match (8,400). The driver includes the initial draw and each final state. It checks [texture pixels](https://developer.mozilla.org/en-US/docs/Web/API/WebGLRenderingContext/readPixels) and [active buffer ranges](https://developer.mozilla.org/en-US/docs/Web/API/WebGL2RenderingContext/getBufferSubData) byte for byte against the CPU and hashes the checked output in order. Readbacks [can block](https://developer.mozilla.org/en-US/docs/Web/API/WebGL_API/WebGL_best_practices#avoid_blocking_api_calls_in_production), so use this run for transfer volume and correctness only.

| One draw per tick | MB before → after | Upload calls before → after |
| --- | ---: | ---: |
| Fog | 680.51 → 23.91 | 4,615 → 4,615 |
| Underground roots | 2,309.01 → 17.62 | 15,659 → 816 |
| Snow tracks | 31.06 → 31.06 | 474 → 474 |
| Both crystal meshes | 137.48 → 20.14 | 31,520 → 5,934 |
| **Total** | **3,158.07 → 92.73** | **52,268 → 11,839** |

Volumes use decimal MB of application submissions. Each of 18,355 draws and all 3,675 draws at stride five passed comparison. At stride five, total traffic fell from 897.65 MB to 74.28 MB. At stride forty, 98 readbacks matched and traffic fell from 123.27 MB to 14.07 MB.

- Fog and roots track the pixels that actually changed. Surface harvests can leave every underground byte intact. Each renderer has its own last revision. A 640-byte history per texture covers 40 changes, enough for a 250 ms frame at 8× replay speed and 20 ticks per second. The union of missed edits costs one upload. Older revisions or different sources get a complete image. Retaining just one edit cost 266.88 MB of fog traffic at stride five, compared with 14.06 MB for the longer history.
- A [source offset](https://developer.mozilla.org/en-US/docs/Web/API/WebGLRenderingContext/texSubImage2D) and [row length](https://developer.mozilla.org/en-US/docs/Web/API/WebGLRenderingContext/pixelStorei) address a rectangle in the original array. The renderer restores the row length after use. A 256-byte snow row fits every valid unpack alignment, saving a graphics state query per snow upload.
- The crystal renderer indexes source positions and variants. It reads live transforms and compares packed words against the lighting arrays, preserving signed zeros, order and the prefix already on the GPU. A separate CPU replay of the 4,653,161 visible records took 85.8 → 34.2 ms in Node and 108.4 → 35.3 ms in Bun. These are medians of five paired runs, each normalized to one replay after timing six passes. The driver was stubbed in the CPU test.

### Crystal growth and reserved space

The first growth change skips saturated neighbors that already have a surface crystal. Empty neighbors can still sprout. The second captures the sources in tile order before spreading, so newly sprouted crystals still wait for the next pass. The scratch list is independent of the published render data. Other systems can edit the raw arrays between publications.

The test restored 20 fields from four maps and ran 8,000 timed updates per workload with fixed terrain, flat height queries and no units. Times are median milliseconds over four interleaved trials, starting at `c0b62056`. The 250 ms case exercises more spread work per update than ordinary 50 ms ticks.

| Workload | Engine | Original | Skip saturated neighbors | Also reuse the source list |
| --- | --- | ---: | ---: | ---: |
| 50 ms, force publication | Node | 267 | 226 | 221 |
| 50 ms, force publication | Bun | 261 | 217 | 190 |
| 250 ms | Node | 544 | 344 | 305 |
| 250 ms | Bun | 506 | 275 | 244 |

Separate differential runs mixed raw edits, guest packets, terrain changes and a fully occupied board. Both engines agreed with their own reference on 1,500 updates and 20,526,616 published rows each. Reusing cached positions and avoiding redundant clamps in a subsequent test saved about 10% of publication time in Bun and was close to neutral in Node.

The five GPU replay matches peaked at 757 active surface tiles. Reserve 1,024 rows up front and grow geometrically up to the original 36,864 limit. The simulation's instance array and active list now start at 36 KiB combined instead of 1,296 KiB. The two renderer arrays and two GPU buffers start at 128 KiB combined instead of 4,608 KiB. Together this saves 5.61 MiB of requested storage. Resident memory and driver overhead can differ.

Run `node tools/measure-map-updates.mjs --initial-rows 16 --check-every 1` to force both meshes to grow, or start at 350 rows to exercise independent growth. The test defaults to full-map buffers for comparison with older builds. Growth [replaces storage on the same buffer](https://developer.mozilla.org/en-US/docs/Web/API/WebGLRenderingContext/bufferData) and uploads a fresh active prefix. The driver checks the resulting [WebGL buffer sizes](https://developer.mozilla.org/en-US/docs/Web/API/WebGLRenderingContext/getBufferParameter) against their CPU arrays. All 18,355 forced-growth draws and 3,675 stride-five draws with the normal start size matched the earlier full-capacity hashes.

### Snapshot production and playback

The host keeps its own full history and a guest reconstructs another copy. A change to packing can move work into either reconstruction or the codec. The timings below come from separate experiments. Each compares against the previous version of that operation, with the same game data and existing packet format.

- **Binary encoding.** On 375 recorded battle packets totaling 6.692 MB, the short ASCII path and small cache for escaped field names brought encoding from 35.9 to 24.6 ms in Node and 83.3 to 66.1 ms in Bun. Decoding went from 37.9 to 23.1 ms and 31.3 to 22.3 ms respectively. These are the fifth ordered samples of eight passes after two warmups. Node read the recorded objects through V8 serialization and Bun used their JSON form. Each engine checked its encoded bytes and decoded values against its own control. A second set contained 750 duel packets totaling 1.255 MB.
- **Reconstruction.** In the common case, a cursor can walk entity IDs in order and apply removals and appends. Retain the general merge for reordered IDs, duplicate patches and tile insertions. On 162 recorded sets replayed repeatedly, the ordered unit merge took 32% less time in Node and 15% less in Bun. A differential test compared 80,000 randomized inputs per engine.
- **Event history.** The host retains up to 1,000 events. Across 7,625 sends, the median number of new events in the battle was ten. In both ordinary games it was zero. Walk backward from the newest event, or copy everything if the first sequence already exceeds the acknowledgement. In a replay of the retained lengths and requested suffixes, five passes took 71.3 → 1.6 ms in Node and 60.3 → 1.9 ms in Bun, using medians of five trials. Scripted setup can leave gaps in the sequence numbers, so subtracting them to get an array index would be incorrect.

Packing crystal tiles now skips empty eight-cell blocks in the live arrays. The host compares quantized rows against the acknowledged baseline and copies the outer array only when a row changes. Tests include frozen history, removals at the end, cargo flags, rounding, older acknowledgements and invalid numbers. In 1,300 randomized updates per engine, all 1,955,906 packed rows and their patches agreed with the scalar reference.

| Recorded crystal packing and delta comparison | Node ms | Bun ms |
| --- | ---: | ---: |
| Before the direct scan | 345.9 | 297.2 |
| Scan live cells | 304.9 | 257.7 |
| Also share unchanged rows | 266.3 | 199.0 |

The isolated test sampled 311 updates from a duel, a reinforced battle and late play, then forced 42 fresh packs and comparisons per sample. The table shows medians across five alternating trials. In a separate 3,600-tick six-player game, the host reused 2,446,021 of 2,504,025 tile rows and all rows on 1,020 of 2,250 fresh packs.

An extra shortcut for identical arrays was faster in isolation. It made the full six-player run slower, primarily in reconstruction. With the existing row comparison and shared arrays, four Node trials gave median packing time of 313 → 290 ms and total measured networking time of 770 → 755 ms. This includes an encoding increase of 55 → 60 ms. Three Bun trials per scenario showed a 6% networking improvement with a crowded buffered guest, a 1% increase in the ordinary six-player match and a 2% increase in the duel. These small differences are sensitive to compiler and garbage collection timing.

### Numeric snapshot fields

In the 375 recorded battle packets, small integers, signed 16-bit values and exact hundredths accounted for 1,805,983 of 2,492,067 values. The writer now separates numbers from recursive records. The reader handles those three frequent tags together before dispatching the rest. The format, depth limit, size limits and exact round-trip check for hundredths stay the same.

The following replay compares the codec just before `f73c9fc4` with `fd98de3c`. Each cell gives milliseconds for the entire recording, using the fifth ordered time of eight alternating passes after two warmups. The small Bun duel gave back 0.22 ms on decoding.

| Packets | Node encode | Node decode | Bun encode | Bun decode |
| --- | ---: | ---: | ---: | ---: |
| Duel, 750 | 4.47 → 4.09 | 4.69 → 4.20 | 5.44 → 4.12 | 3.82 → 4.04 |
| Battle, 375 | 24.72 → 23.05 | 23.46 → 19.43 | 76.82 → 40.79 | 21.97 → 19.23 |

Both engines reproduced the original bytes and values for the recordings. A separate comparison on each engine checked 24,388 encodes and 72,651 decodes, including nested containers, views with nonzero offsets, Unicode, numeric boundaries, truncated packets and bit changes. The same 139 encodes and 34,074 decodes were rejected in each version.

In six alternating pairs per match, Node decoding took 4–19% less time across the duel, six-player, Blackout, battle, playback and late scenarios. Total snapshot processing ranged from 1.5% faster in playback to 0.8% slower in Blackout. In four Bun pairs, the largest gain came in the 600-tick Helios battle. Encoding and framing took 77.1 → 37.7 ms, bringing total snapshot processing from 440.4 to 395.3 ms. The other five Bun comparisons ranged from 2.9% faster to 0.2% slower overall. Encoding alone took 3.7% longer in Bun playback in all four pairs, while the combined time fell 1.9%. The change saves processing time without reducing packet sizes.

### Unit and building records

In a sample of 8,741 battle unit records, 6,746 had optional data. The [unit packer](../src/game/sim/netCommands.ts) builds a dense array with room for status at index 33. It removes the last slot when unused, keeping the explicit null if airlift data follows at index 34. Building and unit status objects are created on their first field. [V8's explanation of element storage](https://v8.dev/blog/elements-kinds) motivated testing several array layouts. The timings include moving the unit loop out of the general snapshot routine, so they cannot isolate the effect of array growth.

The [guest](../src/game/sim/netEntityApply.ts) now reconciles units and buildings in dedicated loops, then rebuilds entity indexes once all rosters have arrived. The same IDs must retain their objects for interpolation. A restored dropship passenger must also keep the host's production count. Tests cover these cases and optional fields disappearing. Randomized comparisons on each engine checked 82,273 host unit records, 82,261 guest unit records and 37,200 building records in each direction. The packet streams, reconstructed rows and resulting guest fields matched, including short rows and repeated IDs.

| Buffered Helios Commons game | Node ms | Bun ms |
| --- | ---: | ---: |
| Pack, reinforced | 275 → 225 | 187 → 162 |
| Pack, ordinary | 208 → 190 | 136 → 133 |
| Receive, reinforced | 298 → 255 | 237 → 228 |
| Receive, ordinary | 231 → 208 | 185 → 181 |

The reinforced game uses the `playback` scenario. The ordinary one uses six players, 2,400 ticks and seed 1337 with `--binary --playback`. The table shows median total time per match. Packing compares `5165bbb9` with `f7a2657b` in three pairs. Receipt compares `f7a2657b` with `23c4ac31` in four pairs. Each experiment alternates fresh processes. The guest changes reduced total networking time in the reinforced game by 6% in Node and 1% in Bun. A separate Rustbasin duel took 6% less networking time in Node and 1% more in Bun. A one-percent change is hard to separate from run-to-run variation.

## Research and application

### Navigation and spatial queries

| Technique | What matters in this game |
| --- | --- |
| Negative caching | A failed search is reusable evidence only within its movement rules and obstacle revision. [Factorio's path-cache study](https://factorio.com/blog/post/fff-121) describes the cost of repeated requests. [RFC 2308](https://www.rfc-editor.org/info/rfc2308/) is an analogy for scoping and expiring negative answers. Here invalidation follows graph changes. Keep the exhausted search's visited set, team, alliance and movement class together. A predecessor chain expires on the next search. |
| Reachability checks | An unreachable target can make A* visit an entire component. [Patel's implementation notes](https://theory.stanford.edu/~amitp/GameProgramming/ImplementationNotes.html) and [A* Pathfinding Project's reachability API](https://arongranberg.com/astar/documentation/stable/pathutilities/ispathpossible.html) explain the connectivity shortcut and traversal constraints. A bounded flood that ignores slopes can prove a disconnection. A successful flood cannot prove that a ground unit can traverse those slopes. Partial orders still need the exact fallback and tie order. |
| Spatial partitioning | [Nystrom's spatial partition](https://github.com/munificent/game-programming-patterns/blob/master/book/spatial-partition.markdown) trades maintenance for fewer neighbors per query. MALFUTURE already buckets units by location and movement layer. Account for inserts during a tick, stale membership while units move, and grid rebuilds after replay seeks. |
| Broad-phase rejection | A coarse test may admit extra work. It must admit every valid interaction. [GPU Gems 3, chapter 32](https://developer.nvidia.com/gpugems/gpugems3/part-v-physics-simulation/chapter-32-broad-phase-collision-detection-cuda) describes this split and cell-size tradeoffs. Preserve the exact distance test, per-unit radii, target concealment and accumulation order after rejection. |
| Summed-area tables | Four corner reads give the sum of an axis-aligned rectangle after a linear pass over a grid, as shown in [UW's texture mapping notes](https://courses.cs.washington.edu/courses/csep557/24au/assets/lectures/texture-mapping.pdf#page=17). Use a table for repeated occupancy tests on a fixed map layer. Rebuild after writes, and keep exact circle, height and slope tests for candidates that pass. |

The game must preserve the exact path through equal-cost alternatives. [Research on A* tie breaking](https://www.ijcai.org/proceedings/2018/0655.pdf) explains how a tie rule affects expansion order. The heap keeps the left child first on equal scores, with an equal replacement ahead of either child. [Classic Jump Point Search](https://www.harabor.net/data/papers/harabor-grastien-aaai11.pdf) assumes uniform terrain cost. The [weighted variant](https://people.eng.unimelb.edu.au/pstuckey/papers/wjps.pdf) uses a different cost model from MALFUTURE's 1.25× ground cost on entry to a ford. Neither gives a drop-in guarantee for partial routes, slope clearance, smoothing or tie order.

Like [PathHandler's search IDs](https://www.arongranberg.com/astar/documentation/3_6_8_eaccccc/class_pathfinding_1_1_path_handler.php), the search grid avoids clearing a board on every query. Here each search owns two consecutive values in a 16-bit grid. The odd value marks an open tile, the following even value marks a closed tile, and smaller values are stale. Both marks count as walkable for the current search. Only a closed tile is final. Clear the grid before reusing the first pair, once every 32,767 searches. A failed search keeps a separate copy of its closed set.

### Simulation data and allocation

| Technique | What matters in this game |
| --- | --- |
| Dirty flags | [Dirty Flag](https://github.com/munificent/game-programming-patterns/blob/master/book/dirty-flag.markdown) recommends deferring derived work and making invalidation explicit. Crystal removals must erase the previous texture values, even when no new crystal replaces them. Keep the union of old and incoming tiles until publication. For sparse iteration, visit the lowest set bit and clear it, following [Lemire's bitset technique](https://lemire.me/blog/2018/02/21/iterating-over-set-bits-quickly/) with [JavaScript's 32-bit leading-zero count](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Math/clz32). |
| Stable object shapes | [V8's fast properties](https://v8.dev/blog/fast-properties) and [JavaScriptCore's structures and speculation](https://webkit.org/blog/10308/speculation-in-javascriptcore/) explain why consistent property insertion order helps hot accesses. Reserve existing optional unit fields in a common order. Keep absent values undefined where zero, false or null have distinct game meanings. Check actual game timings on both engines. |
| Zero-allocation hot loops | [Red Blob's queue and search notes](https://www.redblobgames.com/pathfinding/a-star/implementation.html) cover reusable search storage. [Chrome's memory guide](https://developer.chrome.com/docs/devtools/memory-problems) describes allocation churn and GC. Reuse typed scratch buffers, expire visited stamps safely on wrap, and avoid creating a collection for each frontier depth. Returned routes, saves and sent packets still need ownership independent of reused scratch. |
| Particle pooling | [Object Pool](https://github.com/munificent/game-programming-patterns/blob/master/book/object-pool.markdown) discusses capacity, reset and reference lifetime. Reuse renderer-owned slots only while preserving effect budgets, spawn order and per-particle fields. Stale color, life, size or motion can cause visible errors even when the pool length looks correct. |

The fog reveal path applies [Anderson's zero-byte test](https://graphics.stanford.edu/~seander/bithacks.html#ZeroInWord) to four adjacent tiles. Only the existence of a zero byte matters. Subtraction can propagate a borrow between lanes, so a set bit in the test result alone would be unsafe evidence about an individual tile. The scalar edges of a span also keep a reveal within its assigned row.

### WebGL 2 rendering

| Technique | What matters in this game |
| --- | --- |
| GPU instancing | [WebGL2 Fundamentals](https://webgl2fundamentals.org/webgl/lessons/webgl-instanced-drawing.html) and [MDN's indexed instancing reference](https://developer.mozilla.org/en-US/docs/Web/API/WebGL2RenderingContext/drawElementsInstanced) show how per-instance data allows many objects to share a draw. Group compatible geometry, material and state. Count both draws and instances. One draw of invisible objects still costs vertex work. |
| Frustum culling | [Gribb and Hartmann](https://scottfielder.com/Literature/fast-extraction-viewing-frustum-planes-from-world-view-projection-matrix.pdf#page=1) derive the clip planes. [Giesen](https://fgiesen.wordpress.com/2010/10/17/view-frustum-culling/) explains box tests. Use WebGL clip conventions, conservative bounds and a margin for shader motion. Keep intersections, including a mesh whose origin lies outside the view. |
| Shadow caster culling | Shadows are rendered from the light's point of view. [Microsoft's depth map walkthrough](https://learn.microsoft.com/en-us/windows/win32/dxtecharts/common-techniques-to-improve-shadow-depth-maps) and [GPU Gems, chapter 15](https://developer.nvidia.com/gpugems/gpugems/part-ii-lighting-and-shadows/chapter-15-managing-visibility-pixel-lighting) explain why a caster outside the camera can affect a visible surface. Test the light volume separately, then extend each caster along the light and keep it only if that shadow can reach the view. Preserve fog visibility before either pass. |
| Partial buffer uploads | [WebGL 2](https://registry.khronos.org/webgl/specs/2.0/) and [MDN's bufferSubData reference](https://developer.mozilla.org/en-US/docs/Web/API/WebGLRenderingContext/bufferSubData) distinguish the destination byte offset from typed source elements. Skip zero-length writes because a zero length can mean the remaining source. Count total bytes and calls, including extra draws or transfers caused by sharing a buffer between passes. |
| Shader warmup | [KHR_parallel_shader_compile](https://developer.mozilla.org/en-US/docs/Web/API/KHR_parallel_shader_compile) allows nonblocking completion checks. [Unity's warmup documentation](https://docs.unity.com/en-us/engine/7000.0/script-reference/unityengine/shadervariantcollection/warmup) describes how the real vertex layout and target can matter on first draw. Check MALFUTURE's async compile path and actual intro draws independently. Keep blocking queries out of live rendering as recommended in [WebGL best practices](https://developer.mozilla.org/en-US/docs/Web/API/WebGL_API/WebGL_best_practices). |

The outline pass uses only positions. [Meshoptimizer's shadow indexing](https://github.com/zeux/meshoptimizer#shadow-indexing) explains why material seams can be ignored in a position-only pass. Preserve exact position bits and triangle order. [WebGL 2 reserves the maximum index for fixed primitive restart](https://registry.khronos.org/webgl/specs/2.0/), so the compact 16-bit path must exclude index 65,535. Keep the original mesh available as a fallback. The shadow pass gained almost nothing from the same treatment, as [experiment 30](performance-strategy.md#what-was-dropped) records.

For larger changed instance ranges, [typed array set](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/TypedArray/set) copies the exact source window in bulk. Match the backing buffer, byte offset and length before reusing a view. A shared staging buffer can replace the source even when the row count stays the same. The CPU mirror of a GPU buffer must keep its previous tail when a shorter prefix is drawn.

### Replication and measurement

| Technique | What matters in this game |
| --- | --- |
| Delta snapshots | [Fiedler's snapshot compression](https://gafferongames.com/post/snapshot_compression/) explains why the receiver needs an available baseline. The host already selects a recently acknowledged shared baseline and sends keyframes to lagging guests. Keep baseline rows immutable, retain removal and append order, and verify recovery on missing history. |
| Binary serialization | [V8's DataView implementation](https://v8.dev/blog/dataview) explains the tradeoffs of typed byte access. The game already has a lossless V1 codec for its rounded wire model. Measure encoding, framing, decoding, reconstruction and apply separately. Count actual framed bytes. Keep the schema, limits and error handling. |
| Seeded benchmarks | [Factorio's benchmark options](https://wiki.factorio.com/Command_line_parameters), [Google Benchmark's guide](https://github.com/google/benchmark/blob/main/docs/user_guide.md) and [V8's real-world measurements](https://v8.dev/blog/real-world-performance) motivate repeatable workloads, interleaving and validation on complete games. Use a fixed [simulation timestep](https://gafferongames.com/post/fix_your_timestep/) and a [monotonic measurement clock](https://developer.mozilla.org/en-US/docs/Web/API/Performance/now). |
| p95 tick time | [Google SRE on latency distributions](https://sre.google/sre-book/service-level-objectives/) motivates measuring the tail. Sort each run's steps and take rank ceil(0.95 × sample count), starting at one. Report the median of those per-run results. A 50 ms simulation budget at 20 Hz still shares the main thread with drawing and input. Browser CPU submission and [valid, non-disjoint GPU timers](https://registry.khronos.org/webgl/extensions/EXT_disjoint_timer_query_webgl2/) measure different work. |
| State hashes | [Deterministic lockstep](https://gafferongames.com/post/deterministic_lockstep/) describes using checksums to detect divergence. Compare each role and stream to its own baseline on the same engine. A guest sees a filtered, rounded view. A final save alone can miss transient or visual changes. Hash the framed packet stream and additional render data outside the timed sections. |
