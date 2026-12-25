# Hill climbing performance without changing the picture

This study starts at `418e9959` (v1.9.0). It covers how to choose, measure and accept a change, then what 47 experiments found. The [first study](performance.md) and the [simulation experiments](performance-hill-climb.md) describe earlier gains that are already in that revision.

Twenty-five changes were kept, one of them a repair to an earlier change. Twenty-two were dropped. The page is ready to play in 1.0 second instead of 2.0. In a sustained battle of about 500 units, the average main-thread frame fell from 5.56 to 4.69 ms and the slowest 5% of frames start at 8.8 ms instead of 11.5 ms. The final screen and the three G-buffer images are byte-identical to v1.9.0 in twelve scenes over 120 frames each. The thirteenth scene loses its graphics context on purpose, and v1.9.0 draws it wrongly. The final code was compared again over 20 frames. One of 11 runs of the `relief` scene had two colour values off by at most 2 out of 255 in one frame. The other ten were identical, and the cause was not found.

All timings come from one Apple M5 Max with Node 24.22.1, Bun 1.4.5 and headless Chrome on ANGLE Metal. Other GPUs were not measured.

## The method

[Hill climbing](https://en.wikipedia.org/wiki/Hill_climbing) keeps one version, tries one change, and moves only if a score improves. It stops at a point where no single step helps, which may not be the best point. These rules keep the score honest and the search moving.

### Two gates, never mixed

1. **Fidelity is pass or fail.** Pixels, match hashes, saves, replays, fog, crystals, city traffic and the packet stream must match the untouched original. A speed gain never buys an exception. The threshold is not relaxed after seeing a result.
2. **Speed is a comparison.** A change must beat the last accepted version by more than the same comparison gives for two copies of one build. A tie is dropped, unless the change makes the code simpler.

### The loop

1. Profile a real workload. Start with the largest cost.
2. **Price the idea before building it.** Remove the work entirely, ignoring the damage, and time that. The result is the most the idea could ever save. Seven ideas ended here.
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

Production build served from the same machine, six pairs of fresh browsers, against v1.9.1.

| | v1.9.1 | Now |
| --- | ---: | ---: |
| Ready to deploy, ms | 2,043 | 1,001 (−51%) |
| Long tasks until then, ms | 1,749 | 492 (−72%) |
| GPU buffers, MB | 315 | 245 |

Neither timing overlapped between the two versions in any run. The page now does one thing while a worker does another: it generates the opening match's map while the worker builds the models. The worker script adds 1.5 MB to a 9.3 MB download. On a connection too slow for it to arrive in time, the page builds the models itself, as before.

### Match start

Working out the ink lines for all 3,133 models took 132 ms, spread over the opening frames. It now takes 64 ms. Creating the map still takes about 300 ms.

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

Experiments 8, 24 and 30 may help other GPUs. Merged passes and shared corners target hardware with less bandwidth or vertex throughput than this one. Measure there before trying them again.

## Lessons

- **Compare pixels with the original, for long enough.** Experiment 22 left some collapsing buildings standing. A 12-frame check missed it, as did a comparison with the previous checkpoint, which had the same fault. A 120-frame check against v1.9.0 found it, and experiment 25 fixed it.
- **Break the code to test the tests.** Each new test was run against deliberate faults. A fault that goes unnoticed means a missing case or redundant code.
- **Less work can be slower.** Experiments 18 and 28 did fewer operations and lost. The simple loop was already easy for the processor or shader compiler.
- **Watch for work that only moves.** A function can look expensive because it triggers work the frame needs anyway. Judge by the whole frame.
- **Compare every case before reusing a result.** Experiment 43 looked safe on the default map. A comparison of all 36 maps at each player count found four that generate differently when a match asks for another number of players.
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
