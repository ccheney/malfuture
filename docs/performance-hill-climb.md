# MALFUTURE performance experiments

This study starts at `67e502ac`. The [earlier performance study](performance.md) and [WebRTC codec comparison](multiplayer-performance.md) describe improvements already present in that revision. Their hardware and workloads differ from this run.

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
  --runs 6 --scenarios offline,offlineSix,duel,six,city,battle,battle2,playback,ring,late --json > "$trial/results.json"
```

The comparison alternates process order and checks all untimed results on every run. It stops at the first divergence. Compare each engine against its own baseline. Replace `node` with `bun` to exercise JavaScriptCore. The binary run includes application framing, reconstruction and guest application on one computer. It does not measure WebRTC latency. `--offline` omits replication. A direct run without either mode retains the historical JSON path.

Each run pairs one baseline with one candidate on the same scenario. `changePercent` compares the two medians. `pairedMedianPercent` takes the median percentage change within pairs and is `null` when any baseline is zero. `lower` counts the pairs in which the candidate took less time or missed fewer tick budgets. `tied` counts exact ties. Inspect the raw measurements when the two percentages disagree.

The packet-only scenarios feed snapshots to the guest without running its frame loop. This stresses receipt and can fill the effect queues. The `playback` scenario uses the same army and seed as `battle2` and polls the send throttle at 60 Hz. It retains snapshot history, runs the real guest buffer and interpolation, ages visual effects and checks guest visuals. All arrivals are immediate and acknowledgments are assumed to succeed. The `client` and `clientP95` metrics measure total and p95 guest update time excluding rendering and receipt. The fixed frame clock changes the packet schedule, so compare each scenario with itself.

For a separate correctness pass, use `node tools/compare-matches.mjs "$trial/before.mjs" "$trial/after.mjs" --runs 1 --scenarios offline,playback,late --hash-every 100`. At each checkpoint the driver compares saves, replay checksums, raw crystal layers, crystal textures and instances, current fog grids and textures, traffic and buffered guest poses. Saves alone lose the distinction between currently visible and previously explored terrain. Checkpoints can affect garbage collection, so leave them out of timing runs.

### Separating CPU, GPU and allocation costs

- Use `node tools/measure-geometry.mjs --all` on each build to compare generated data before upload. Compare hashes within each engine. Even [ECMAScript's definition of Math.hypot](https://tc39.es/ecma262/multipage/numbers-and-dates.html#sec-math.hypot) allows different approximations, so replacing a distance calculation with an algebraic equivalent can change a route, a turn or the last bit of a vertex.
- Use `node tools/measure-render.mjs helios_commons --stress --advance --images` for a moving crowd. Hash all three G-buffer attachments and the final composited frames. Repeat on `six_sector_ring`, then omit `--stress` for ordinary matches. Remove `--images` for timing to avoid the additional composited-frame readbacks. Run against a complete checkout with `robots.txt`. If the dev server serves the main page instead, the extra game loop invalidates the timing.
- Use `node tools/measure-intro-frames.mjs --maps rustbasin,blackout_megaplex` to distinguish synchronous launch work, animation callback gaps, shader compilation and GPU time. Keep the browser, resolution, quality settings and graphics backend fixed across comparisons.
- Look for transient allocations with [Chrome's sampling heap profiler](https://raw.githubusercontent.com/ChromeDevTools/devtools-protocol/master/pdl/js_protocol.pdl). Include objects collected by minor and major GC, warm the same camera first and compare equal frame counts. These are statistical estimates of allocated bytes. They cannot measure a memory leak or a frame rate improvement by themselves. Disable profiling when collecting timings.

## Research and application

### Navigation and spatial queries

| Technique | What matters in this game |
| --- | --- |
| Negative caching | A failed search is reusable evidence only within its movement rules and obstacle revision. [Factorio's path-cache study](https://factorio.com/blog/post/fff-121) describes the cost of repeated requests. [RFC 2308](https://www.rfc-editor.org/info/rfc2308/) is an analogy for scoping and expiring negative answers. Here invalidation follows graph changes. Keep the exhausted search's visited set, team, alliance and movement class together. A predecessor chain expires on the next search. |
| Reachability checks | An unreachable target can make A* visit an entire component. [Patel's implementation notes](https://theory.stanford.edu/~amitp/GameProgramming/ImplementationNotes.html) and [A* Pathfinding Project's reachability API](https://arongranberg.com/astar/documentation/stable/pathutilities/ispathpossible.html) explain the connectivity shortcut and traversal constraints. A bounded flood that ignores slopes can prove a disconnection. A successful flood cannot prove that a ground unit can traverse those slopes. Partial orders still need the exact fallback and tie order. |
| Spatial partitioning | [Nystrom's spatial partition](https://github.com/munificent/game-programming-patterns/blob/master/book/spatial-partition.markdown) trades maintenance for fewer neighbors per query. MALFUTURE already buckets units by location and movement layer. Account for inserts during a tick, stale membership while units move, and grid rebuilds after replay seeks. |
| Broad-phase rejection | A coarse test may admit extra work. It must admit every valid interaction. [GPU Gems 3, chapter 32](https://developer.nvidia.com/gpugems/gpugems3/part-v-physics-simulation/chapter-32-broad-phase-collision-detection-cuda) describes this split and cell-size tradeoffs. Preserve the exact distance test, per-unit radii, target concealment and accumulation order after rejection. |
| Summed-area tables | Four corner reads give the sum of an axis-aligned rectangle after a linear pass over a grid, as shown in [UW's texture mapping notes](https://courses.cs.washington.edu/courses/csep557/24au/assets/lectures/texture-mapping.pdf#page=17). Use a table for repeated occupancy tests on a fixed map layer. Rebuild after writes, and keep exact circle, height and slope tests for candidates that pass. |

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
| Shadow caster culling | Shadows are rendered from the light's point of view. [Microsoft's depth map walkthrough](https://learn.microsoft.com/en-us/windows/win32/dxtecharts/common-techniques-to-improve-shadow-depth-maps) and [GPU Gems, chapter 15](https://developer.nvidia.com/gpugems/gpugems/part-ii-lighting-and-shadows/chapter-15-managing-visibility-pixel-lighting) explain why a caster outside the camera can affect a visible surface. Test the light volume separately. Preserve fog visibility before either pass. |
| Partial buffer uploads | [WebGL 2](https://registry.khronos.org/webgl/specs/2.0/) and [MDN's bufferSubData reference](https://developer.mozilla.org/en-US/docs/Web/API/WebGLRenderingContext/bufferSubData) distinguish the destination byte offset from typed source elements. Skip zero-length writes because a zero length can mean the remaining source. Count total bytes and calls, including extra draws or transfers caused by sharing a buffer between passes. |
| Shader warmup | [KHR_parallel_shader_compile](https://developer.mozilla.org/en-US/docs/Web/API/KHR_parallel_shader_compile) allows nonblocking completion checks. [Unity's warmup documentation](https://docs.unity.com/en-us/engine/7000.0/script-reference/unityengine/shadervariantcollection/warmup) describes how the real vertex layout and target can matter on first draw. Check MALFUTURE's async compile path and actual intro draws independently. Keep blocking queries out of live rendering as recommended in [WebGL best practices](https://developer.mozilla.org/en-US/docs/Web/API/WebGL_API/WebGL_best_practices). |

The outline pass uses only positions. [Meshoptimizer's shadow indexing](https://github.com/zeux/meshoptimizer#shadow-indexing) explains why material seams can be ignored in a position-only pass. Preserve exact position bits and triangle order. [WebGL 2 reserves the maximum index for fixed primitive restart](https://registry.khronos.org/webgl/specs/2.0/), so the compact 16-bit path must exclude index 65,535. Keep the original mesh available as a fallback.

For larger changed instance ranges, [typed array set](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/TypedArray/set) copies the exact source window in bulk. Match the backing buffer, byte offset and length before reusing a view. A shared staging buffer can replace the source even when the row count stays the same. The CPU mirror of a GPU buffer must keep its previous tail when a shorter prefix is drawn.

### Replication and measurement

| Technique | What matters in this game |
| --- | --- |
| Delta snapshots | [Fiedler's snapshot compression](https://gafferongames.com/post/snapshot_compression/) explains why the receiver needs an available baseline. The host already selects a recently acknowledged shared baseline and sends keyframes to lagging guests. Keep baseline rows immutable, retain removal and append order, and verify recovery on missing history. |
| Binary serialization | [V8's DataView implementation](https://v8.dev/blog/dataview) explains the tradeoffs of typed byte access. The game already has a lossless V1 codec for its rounded wire model. Measure encoding, framing, decoding, reconstruction and apply separately. Count actual framed bytes. Keep the schema, limits and error handling. |
| Seeded benchmarks | [Factorio's benchmark options](https://wiki.factorio.com/Command_line_parameters), [Google Benchmark's guide](https://github.com/google/benchmark/blob/main/docs/user_guide.md) and [V8's real-world measurements](https://v8.dev/blog/real-world-performance) motivate repeatable workloads, interleaving and validation on complete games. Use a fixed [simulation timestep](https://gafferongames.com/post/fix_your_timestep/) and a [monotonic measurement clock](https://developer.mozilla.org/en-US/docs/Web/API/Performance/now). |
| p95 tick time | [Google SRE on latency distributions](https://sre.google/sre-book/service-level-objectives/) motivates measuring the tail. Sort each run's steps and take rank ceil(0.95 × sample count), starting at one. Report the median of those per-run results. A 50 ms simulation budget at 20 Hz still shares the main thread with drawing and input. Browser CPU submission and [valid, non-disjoint GPU timers](https://registry.khronos.org/webgl/extensions/EXT_disjoint_timer_query_webgl2/) measure different work. |
| State hashes | [Deterministic lockstep](https://gafferongames.com/post/deterministic_lockstep/) describes using checksums to detect divergence. Compare each role and stream to its own baseline on the same engine. A guest sees a filtered, rounded view. A final save alone can miss transient or visual changes. Hash the framed packet stream and additional render data outside the timed sections. |
