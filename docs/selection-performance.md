# Weapon range selection benchmark

Run `bun tools/bench/weapon-ranges.mjs` on both revisions. Copy the script onto the older revision for a like-for-like comparison. The probe uses the same flat terrain, 15-column droid layout, warm-up and line sink on each revision. The regression test compares the emitted segments with a brute-force implementation. CI has no machine-dependent timing gate.

## CPU measurements

Bun on Apple M5 Max, macOS arm64. These are milliseconds per call at c6cd3ee9 and after spatial bucketing. The dense 200-droid median fell by 86%. Both versions emitted 314 line segments for that case.

| Spacing | Droids | Before median | Before p95 | After median | After p95 |
|---|---:|---:|---:|---:|---:|
| 2 | 1 | 0.0079 | 0.0119 | 0.0047 | 0.0119 |
| 2 | 8 | 0.0471 | 0.0602 | 0.0150 | 0.0182 |
| 2 | 50 | 0.2849 | 0.3193 | 0.0835 | 0.1067 |
| 2 | 100 | 0.8995 | 0.9570 | 0.2094 | 0.2165 |
| 2 | 200 | 3.7660 | 3.9837 | 0.5320 | 0.5423 |
| 24 | 50 | 0.8348 | 0.8926 | 0.0324 | 0.0477 |
| 24 | 100 | 3.1680 | 3.3668 | 0.0552 | 0.0841 |
| 24 | 200 | 12.3385 | 12.9153 | 0.1656 | 0.4069 |

## Six-player browser workload

Run `node tools/measure-gameplay.mjs selection --frames 120 --quality low` for each of low, medium and high. Repeat with `--clear` to remove selection and with `--allocations` separately to sample allocated bytes including garbage collected objects. The 60 Hz simulation driver keeps input and tick progression identical. Presentation intervals use the actual browser timestamps. The callback CPU and render columns are means in ms. The final column is the mean render time with selection cleared, so the difference includes the rest of the selection UI too.

| Preset | Target FPS | FPS | Frame median ms | p95 ms | Callback CPU | Sampled MB/frame | Render | Cleared |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| Low | 30 | 60.00 | 16.7 | 16.7 | 8.17 | 3.83 | 5.56 | 3.31 |
| Medium | 60 | 60.00 | 16.7 | 16.7 | 10.19 | 3.84 | 7.03 | 3.96 |
| High | 120 | 60.00 | 16.7 | 16.7 | 9.89 | 3.89 | 6.70 | 3.92 |

These measurements use the three presets on one Apple M5 Max CPU/GPU running Chrome 159 headless through ANGLE Metal at 1920×1080, 1×, 60 Hz. The display path caps presentations at 60 Hz. Low and medium met their respective frame budgets here. Entry and midrange devices still require physical qualification. High fell short by 60 FPS. Its mean CPU callback alone exceeded the 8.33 ms target, so a faster display may still miss 120 FPS.

## Gameplay parity

The selection scenario skips the 3.2 second opening camera glide, restores the original motion settings before warm-up and checks that the camera stays on the battle. A Chrome screenshot confirmed the highlighted squad, range outline, live battle, minimap, production cards and group inspector at that position. Disabling selection removed 2.25–3.07 ms per frame from mean render time in these runs. That difference includes rings, overlays and HUD work. The isolated CPU measurements above measure the outline separately.

In all nine runs on game code at `f8ac60a3`, seed 31781, sampling began at tick 21 with 479 of the 500 units active. Each run finished at tick 61 with 445 active units, replay checkpoint `48cdc889`, and no winner yet. Selection was 200 in the selected and allocation runs and zero in the controls. The six teams’ credits, Alloy, remaining unit HP and order counts matched exactly. At that tick 94 units were attacking, 65 moving, one attack-moving, six heading for Vitrix and 279 idle. This checks the measured battle window through tick 61. The benchmark prints the per-team figures and winner for comparison on other hardware.
