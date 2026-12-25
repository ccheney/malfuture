# Hill climbing performance without changing the picture

This study starts at `418e9959` (v1.9.0). It covers how to choose, measure and accept a change, then what 70 experiments found. The [first study](performance.md) and the [simulation experiments](performance-hill-climb.md) describe earlier gains that are already in that revision.

Forty-one changes were kept, one of them a repair to an earlier change. Twenty-nine were dropped. On a first visit over a 20 Mbps connection, the start button appears after 1.5 seconds, where v1.9.1 took 3.5. Deploying freezes the page for about 0.18 seconds instead of 0.3. In a sustained battle of about 500 units, the average main-thread frame fell from 5.56 to 4.69 ms and the slowest 5% of frames start at 8.8 ms instead of 11.5 ms. The final screen and the three G-buffer images are byte-identical to v1.9.0 in twelve scenes over 120 frames each. The thirteenth scene loses its graphics context on purpose, and v1.9.0 draws it wrongly. The final code was compared again over 20 frames, in five passes over the held-back scenes. Three passes were identical. In the other two, up to three scenes had a few values off, at most 100 values in a scene and at most 12 out of 255. Each of those scenes was then identical in three runs of its own. Comparing the code with itself also gave a difference in one pass of four, though only two values off by 2. No drawing logic changed after v1.9.2, so the graphics card is the likely source, but that was not proved.

All timings come from one Apple M5 Max with Node 24.22.1, Bun 1.4.5 and headless Chrome on ANGLE Metal. Other GPUs were not measured.

## The method

[Hill climbing](https://en.wikipedia.org/wiki/Hill_climbing) keeps one version, tries one change, and moves only if a score improves. It stops at a point where no single step helps, which may not be the best point. These rules keep the score honest and the search moving.

### Two gates, never mixed

1. **Fidelity is pass or fail.** Pixels, match hashes, saves, replays, fog, crystals, city traffic and the packet stream must match the untouched original. A speed gain never buys an exception. The threshold is not relaxed after seeing a result.
2. **Speed is a comparison.** A change must beat the last accepted version by more than the same comparison gives for two copies of one build. A tie is dropped, unless the change makes the code simpler.

### The loop

1. Profile a real workload. Start with the largest cost.
2. **Price the idea before building it.** Remove the work entirely, ignoring the damage, and time that. The result is the most the idea could ever save. Ten ideas ended here.
3. Make one change. Prove the output is identical.
4. Time it in pairs, in random order, on a quiet machine. Repeat anything close.
5. Keep or revert. Write down the result either way.
6. Compare with the untouched original as well as the last accepted version.
7. When gains flatten, check the instruments, then look at a different part of the game.

### Measuring

- **Pair and shuffle.** Clock speed drifts, so the two builds must take turns. `tools/compare-render.mjs` runs both in one page, and `tools/compare-matches.mjs` alternates processes. [zenbench's method notes](https://docs.rs/crate/zenbench/0.1.1/source/METHODOLOGY.md) explain the reasoning.
- **Count independent runs.** One page load can favour either build by 5–8% for as long as it lives. More frames in the same page do not fix that. The interval resamples whole page loads.
- **Measure the noise.** Compare a build with itself first. For renderer timings that gave −0.3 to −0.9% wall time in favour of the second build. For match timings it reached ±5%.
- **Prefer wall time for drawing.** GPU timer queries count overlapping frames twice on this GPU. In `ring` the timer rose 14% while the frames finished 6.3% sooner. With one frame in flight at a time, the timer fell 2.1%.
- **Time what the player can use.** For page load that is the start button, and the lobby for someone who presses it at once. A status text that says the game is ready proves nothing.
- **Measure with a real connection.** A local server hides the download. `First visit` figures below use a server limited to a set speed and delay, with an empty browser cache.
- **Hold scenes back.** Seven scenes, extra seeds and a second JavaScript engine are kept out of tuning.
- **Use workloads that resemble play.** The `fronts` match, with three crater-heavy battles, was added midway. It showed at once that an accepted change was 3% slower than the original there.

## Results against v1.9.0

### Whole game in the browser

Median of five pairs, 1080p, governor off. These are main-thread times per frame. End states were identical in every run. The duel's p95 simulation tick read 0.8 ms instead of 0.7, one step of the browser's clock. In Node it fell 7%.

| | Duel | Battle | Sustained battle (`fronts --sustain`) |
| --- | ---: | ---: | ---: |
| Mean frame, ms | 2.26 → 1.60 (−29.2%) | 4.30 → 3.29 (−23.5%) | 5.56 → 4.69 (−15.5%) |
| p95 frame, ms | 5.1 → 2.7 (−47.1%) | 10.0 → 6.8 (−32.0%) | 11.5 → 8.8 (−23.5%) |
| p99 frame, ms | 5.6 → 3.1 (−44.6%) | 13.3 → 10.7 (−19.5%) | 14.3 → 11.0 (−23.1%) |
| Drawing code, p95, ms | 4.5 → 1.8 (−60.0%) | 5.6 → 2.9 (−48.2%) | 6.2 → 4.4 (−29.0%) |
| Simulation, mean, ms | 0.20 → 0.20 | 1.31 → 1.02 (−21.9%) | 1.48 → 1.20 (−18.9%) |
| Style recalculation | −58.8% | −59.6% | −54.2% |

### Simulation

Median of five pairs in Node, with every hash equal. `step` is the total time for the match.

| Match | Step | p95 tick | Slowest after the first | First tick |
| --- | ---: | ---: | ---: | ---: |
| Duel | −7.9% | −7.0% | +4.0% | −3.1% |
| Blackout duel | −23.1% | −30.7% | −4.0% | −1.4% |
| Six teams | −24.8% | −29.4% | −14.7% | +0.6% |
| Six teams, offline | −23.1% | −23.2% | −15.9% | −0.5% |
| Battle | −33.4% | −37.9% | −5.7% | +6.7% |
| Battle, second seed | −28.0% | −33.5% | −14.2% | +8.2% |
| Six Sector Ring | −31.6% | −37.8% | −12.1% | +11.9% |
| Three fronts | −26.0% | −29.4% | −5.0% | +3.3% |

The first tick of a large battle takes 1–4 ms longer, because it works out the sight masks for every unit at once. It was already the slowest tick. It now takes 37–39 ms, still under the 50 ms budget.

### Drawing

Median wall time per frame over six page loads. The change is the median within pairs, with its 95% interval, so it can differ from the change between the two medians. Scenes in italics were held back.

| Scene | Wall time, ms | Change | Triangles | Draws |
| --- | ---: | ---: | ---: | ---: |
| base | 2.65 → 2.65 | −0.9% [−2.7, 2.6] | −14% | 287 → 253 |
| wide | 3.80 → 3.54 | −6.2% [−7.6, −5.5] | −38% | 623 → 500 |
| close | 2.71 → 2.77 | −2.7% [−8.9, 7.9] | −53% | 152 → 88 |
| battle | 6.28 → 5.98 | −4.5% [−7.3, −3.2] | −11% | 758 → 725 |
| shroud | 5.14 → 4.30 | −16.1% [−17.9, −15.3] | −48% | 411 → 300 |
| reveal | 4.36 → 4.00 | −8.5% [−9.7, −6.1] | −49% | 289 → 196 |
| *ring* | 3.53 → 3.28 | −6.3% [−9.4, −4.1] | −33% | 355 → 265 |
| *ringWide* | 6.35 → 5.93 | −6.4% [−7.7, −5.6] | −12% | 903 → 701 |
| *heliosBase* | 3.59 → 3.53 | −1.9% [−6.4, 0.3] | −55% | 200 → 151 |
| *rustEdge* | 3.48 → 3.26 | −5.9% [−7.8, −4.8] | −35% | 391 → 308 |
| *rustClose* | 2.83 → 2.78 | −1.4% [−6.2, 3.6] | −32% | 169 → 94 |

`base`, `close`, `heliosBase` and `rustClose` did not change measurably. Their intervals include zero.

### Page load

Production build with an empty browser cache, median of seven visits per version, in turns. "Lobby" is when it opens for a player who presses the button the moment it appears.

| Connection | | v1.9.1 | v1.9.2 | Now |
| --- | --- | ---: | ---: | ---: |
| 20 Mbps, 40 ms round trip | Start button, ms | 3,501 | 2,725 | 1,452 (−59%) |
| | Lobby, ms | 4,071 | 3,298 | 2,323 (−43%) |
| Same machine | Start button, ms | 2,292 | 1,133 | 885 (−61%) |
| | Lobby, ms | 2,882 | 1,781 | 1,579 (−45%) |

The last connection is a server on the same machine, which is close to what a returning player gets from the cache.

Three workers start from the page's head, before the main script has arrived: one builds the models, one generates the opening map and one draws the fixed textures. The page and the map workers share one file of map code, so that split costs no extra download. The main script shrank from 9.3 to 5.2 MB, or from 2.9 to 1.6 MB compressed. It no longer carries the model builders, the scenery tables' source, the agent interface or the campaign. The campaign is closed to players, and a build includes it again once `CAMPAIGN_ENABLED` is true.

A match plays behind the lobby, out of sight. It now waits until the start button is on screen. If the player presses at once, the splash stays up until that match is ready, so the battlefield never shows. If a worker is blocked or its file is missing, the page does the work itself.

### Match start

Working out the ink lines for all 3,133 models took 132 ms, spread over the opening frames. It now takes 64 ms.

The longest freeze after pressing Deploy, in the production build:

| | Before | Now |
| --- | ---: | ---: |
| Opening map, a rematch or a restart, ms | 305 | 171 (−44%) |
| A newly chosen map, ms | 317 | 182 (−43%) |

These are medians of five and four pairs, and no two runs overlapped. A match changes its map's ground, so the last four maps are kept as they were generated, and a match plays a copy. Choosing a map in the lobby used to stop the page for 90–130 ms while it was generated. A worker now makes it, which leaves the page free. The picture appears about 40 ms later than it did and is identical on the ten maps compared. If the player deploys before the worker is done, the page generates the map itself, as before.

Monolith Siege is the exception. Its lobby draws the map for the chosen team split, but the match does not pass the split on, so it asks for another map and has to generate it. With 2v1 or 2v2 teams the two have different ground. That was already so in v1.9.0. Correcting it would change what existing saves and replays load, so it was left alone.

Building those models when the page loads fell from 662–700 ms to 572–583 ms, and every model is byte-identical. The match timings above were taken before that change, which does not run during a match.

## What was kept

| # | Change | Result when accepted |
| ---: | --- | --- |
| 2, 16 | Keep a line-of-sight mask per tile. Rebuild it only when a terrain edit crosses the height it looks from | Step −23 to −30% in the four larger matches |
| 3 | Remember deleted edge buffers in JavaScript instead of asking `gl.isBuffer`, which waits for the GPU process | Duel p95 frame −42.9% |
| 4, 5, 20 | Edit text nodes in place, skip unchanged writes, move the countdown bar with a transform | Battle tasks −10.2%, style −23.5% (5) |
| 6 | Pause the comms ring while its panel is hidden | −0.24 ms of browser work per frame |
| 10 | Draw only shadow casters whose shadow can reach the view | `wide` −4.9% |
| 15 | Skip smoke texture reads that cannot change the result | `shroud` −13.3% |
| 19 | Search for targets outward from the shooter's row, and stop when nothing further out can score higher | `fronts` step −4.8% |
| 22, 25 | Refresh only the props that changed, and list lamps once | `fronts` p95 drawing −9.8% |
| 23 | Remove two DOM lookups made every frame | About 25 µs per frame |
| 26 | Cull props by an upright column instead of a sphere | Triangles −11% in `battle`, −19% in `city` |
| 27 | Rebuild every model properly after a lost graphics context | Draws 3,686 → 633, and ink lines return |
| 31 | Work out per-frame constants once for unit motion | −50 µs per frame in `fronts` |
| 36 | Find ink lines with edge lists and reused arrays | 132 → 64 ms at match start |
| 39 | Weld model corners by number instead of by text key, and use plain square roots for texture lengths | 12–17% less time building models at page load |
| 40 | Build and upload campaign scenery with the first campaign map or film | Model library 527 → 417 ms, 70 MB fewer GPU buffers |
| 41 | Start compiling shaders before building the models | Ready 1,987 → 1,921 ms |
| 42 | Draw the fixed textures in a worker | Ready 1,919 → 1,538 ms |
| 43 | Show the opening match's map as the lobby preview instead of generating it again | Ready 1,554 → 1,482 ms |
| 44 | Build the models in a worker | Ready 1,446 → 1,404 ms, long tasks 1,134 → 588 ms |
| 45 | Generate the opening map while that worker runs | Ready 1,448 → 1,207 ms |
| 46 | Bake the opening match's icons while the loading screen waits for a click | Ready 1,156 → 1,002 ms |
| 49 | Keep an untouched copy of the last map generated | Freeze after Deploy 305 → 171 ms |
| 50 | Generate the map chosen in the lobby in a worker | Page blocked 90–130 → 0–1 ms per choice |
| 51 | Have that worker make the whole map, for the lobby to draw and the match to copy | Freeze after Deploy on a new map 317 → 182 ms |
| 55 | Start the model worker from the page's head | Ready text 2,700 → 2,482 ms |
| 57 | Fetch a language's two files together | Ready text in German 2,583 → 2,537 ms |
| 58 | Take the model builders out of the main script | Ready text 2,487 → 2,366 ms, 316 kB less |
| 59 | Leave the closed campaign out of builds | Ready text 2,361 → 2,123 ms, 553 kB less |
| 60 | Write the scenery tables out as plain data | Ready text 2,121 → 2,070 ms, 125 kB less |
| 61 | Generate the opening map in a worker that shares the page's code file | Ready text 2,080 → 2,035 ms |
| 62 | Start the texture worker from the page's head too | Ready text 2,045 → 1,874 ms |
| 63 | Open storage first, and make no error object while doing so | Ready text 1,852 → 1,825 ms |
| 64 | Wait for the model worker's download instead of fetching the same code twice | 2,237 → 2,027 ms when the server sends the main script first, otherwise a tie |
| 65 | Open the graphics context, compile shaders and upload models while the texts download | Ready text 1,827 → 1,764 ms |
| 66 | Count the splash's minimum time from the first paint | Start button 2,086 → 1,740 ms |
| 67 | Let the hidden match behind the lobby make way for the start button | Start button 1,755 → 1,437 ms, lobby 2,327 → 2,287 ms |
| 69 | Load the agent interface after the start button | Start button 1,451 → 1,404 ms, lobby 2,302 → 2,256 ms |

Rows 41–51 were timed with a local server. Rows 55–69 are first visits at 20 Mbps with a 40 ms round trip.

The countdown bar now moves by transform, so its edge can sit a fraction of a pixel from where it did. It is the only intended change to the HUD's appearance.

## What was dropped

| # | Idea | Why |
| ---: | --- | --- |
| 1 | Build a sight mask on the second visit | 3–4% slower overall |
| 7 | Power bar stripes on their own layer | Moves the stripes to sub-pixel positions |
| 8 | Draw the ground last | No gain here, and equal depths change pixels |
| 9 | Skip props in unexplored fog | At most 4–15% of the props on screen |
| 11 | Cheaper reads in the traced lighting | No gain |
| 12, 13, 14 | Three more smoke shortcuts | Two ties, one slower |
| 17 | Reject slag pools by one axis first | Tie |
| 18 | Search for targets outward in columns too | 28% fewer sight checks, yet 8.4% slower |
| 21 | Contain the voice meter's layout | No change |
| 24 | Merge render passes and discard depth | `wide` +2.6% |
| 28 | Test point lights four at a time | 9–22% slower with identical pixels |
| 29 | Fewer lights per ground patch | Saves at most 0.09 ms and adds about 50 draws |
| 30 | Shared corners for shadow meshes | A quarter of the vertices, about 1% at best, and more CPU time |
| 32 | Skip posing units outside the view | Worth about 1%, and poses carry animation state |
| 33 | Skip the baked-light march where no light is near | Every pixel has light in reach in 7 of 11 scenes |
| 34 | Skip traced lighting under thick smoke | The smoke lets up to 1.2% through, so it is not exact |
| 35 | Avoid a font change that forces a style pass | The same work moves to later in the frame |
| 37 | Reuse searches during map generation | 42 of 48 are different |
| 38 | Grow vertex buffers in larger steps | Tie across six policies, 514–525 ms |
| 47 | Split the models across two workers | Ready 3% sooner, but long tasks after it grew by as much |
| 48 | Build the renderer while the page waits for its models | Slower in 4 of 6 pairs |
| 52 | Draw the road texture in sweeps | First call 18.5 → 23 ms, since most of the cost is code not yet compiled |
| 53 | Cheaper autosaves | At most 4 ms every ten seconds |
| 54 | Prepare the map's ground in the worker | 35 MB per map, and hard to know when it is out of date |
| 56 | Fetch the texts from the page's head | Tie, and the first paint came 36 ms later |
| 68 | Hold the models back until the main script has arrived | Button 190 ms sooner, but the lobby 160 ms later |
| 70 | Load the simulation and AI after the start button | Button 32–50 ms later. The bundler moves the shared code into a file of its own, which competes with the models |

Experiments 8, 24 and 30 may help other GPUs. Merged passes and shared corners target hardware with less bandwidth or vertex throughput than this one. Measure there before trying them again.

## Lessons

- **Compare pixels with the original, for long enough.** Experiment 22 left some collapsing buildings standing. A 12-frame check missed it, as did a comparison with the previous checkpoint, which had the same fault. A 120-frame check against v1.9.0 found it, and experiment 25 fixed it.
- **Break the code to test the tests.** Each new test was run against deliberate faults. A fault that goes unnoticed means a missing case or redundant code.
- **Less work can be slower.** Experiments 18 and 28 did fewer operations and lost. The simple loop was already easy for the processor or shader compiler.
- **Watch for work that only moves.** A function can look expensive because it triggers work the frame needs anyway. Judge by the whole frame.
- **A profiler can invent idle time.** Experiment 48 filled a wait that showed in the CPU profile. Without the profiler, the page never waited there.
- **Compare every case before reusing a result.** Experiment 43 looked safe on the default map. A comparison of all 36 maps at each player count found four that generate differently when a match asks for another number of players.
- **A hidden wait can turn real gains into ties.** Experiments 61–65 moved the ready text and left the button where it was, because the splash had a fixed minimum time. Experiment 66 found it by timing the button.
- **Do not trade one player for another.** Experiment 68 showed the button sooner and made whoever pressed it wait longer. Both are now timed.
- **Splitting a script can slow it down.** Files on one connection share its speed. A new file takes its share from whatever the page needs next.
- **Ask early, from outside.** Loading the agent interface later left a moment in which it answered that it had no tools. Requests now wait for it. A browser test that asked as early as possible found this.
- **Shader edits can change rounding.** Moving arithmetic across a branch changed one value by one step in experiment 15. Keeping it inside the branch fixed it.
- **Run pixel checks in a browser of their own.** After heavy use, this GPU can flip a few values between two copies of the same build. Repeat with the same code on both sides before blaming a change.

## Running the checks

```sh
base=$(mktemp -d)
git archive 418e9959 | tar -xf - -C "$base"
ln -s "$PWD/node_modules" "$base/node_modules"

# Pixels, then timing. Pass this checkout as its own baseline to see the noise.
node tools/compare-render.mjs "$base" --check
node tools/compare-render.mjs "$base" --check --holdout
node tools/compare-render.mjs "$base" --loads 6

# Match state in one engine. Repeat with bun and --target=bun.
cp tools/measure-match.mjs "$base/tools/" && cp tools/bench/*.mjs "$base/tools/bench/"
(cd "$base" && bun build tools/measure-match.mjs --target=node --outfile="$base/before.mjs")
bun build tools/measure-match.mjs --target=node --outfile="$base/after.mjs"
node tools/compare-matches.mjs "$base/before.mjs" "$base/after.mjs" --runs 1 --hash-every 100
node tools/compare-matches.mjs "$base/before.mjs" "$base/after.mjs" --runs 5

# The whole game, and a profile of where its time goes.
node tools/measure-gameplay.mjs fronts --sustain --frames 1200
node tools/measure-gameplay.mjs fronts --sustain --profile
```

`--check` exits with code 2 if any pixel differs. The held-back scene `restored` always differs from v1.9.0, because that version does not rebuild its models after losing the graphics context.

## Where the time goes now

In the sustained battle, a frame's main-thread time splits into about half drawing, a quarter simulation and a tenth HUD overlay. Past the first 40 ticks, no simulation function takes more than about 5% of a tick. On the GPU the G-buffer and traced lighting are the largest passes, and the exact shortcuts tried in both have run out.

Larger gains need a decision about looks, such as traced lighting at a lower rate, fewer shadow samples or simpler HUD animation. Those belong to an art review, with a different fidelity gate.

## Sources

- [Cline, a practical guide to hill climbing](https://cline.bot/blog/a-practical-guide-to-hill-climbing): change one thing at a time and repeat close calls.
- [Google, hill climbing with evaluation](https://developers.googleblog.com/hill-climbing-agent-quality-with-agents-cli-evaluation/): a small fixed test set, a constant judge and differences per case.
- [Anthropic, automated weak-to-strong researcher](https://alignment.anthropic.com/2026/automated-w2s-researcher/): held-out evaluation, score hacking and the value of varied starting points.
- [GeeksforGeeks](https://www.geeksforgeeks.org/artificial-intelligence/introduction-hill-climbing-artificial-intelligence/) and [Wikipedia](https://en.wikipedia.org/wiki/Hill_climbing): local maxima, plateaus, ridges and restarts.
- [O'Reilly, 40 experiments overnight](https://www.oreilly.com/radar/i-let-an-ai-agent-run-40-experiments-while-i-slept/): most experiments fail, and a plateau can be a broken instrument.
- [autoresearch](https://github.com/dnh33/autoresearch): an append-only log and a backlog of ideas.
- [Web Performance Calendar, better experiments](https://calendar.perfplanet.com/2020/running-better-performance-experiments/): decide the smallest effect worth detecting.
- [ANGLE's Metal backend](https://github.com/google/angle/blob/4db0d99cc671968dc4a45e7ddadeda904ddf3960/src/libANGLE/renderer/metal/ContextMtl.mm#L2205-L2260): changing the draw framebuffer ends a render pass.
