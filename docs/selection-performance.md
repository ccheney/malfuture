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
| Low | 30 | 59.01 | 16.7 | 16.8 | 7.39 | 3.00 | 4.91 | 3.03 |
| Medium | 60 | 59.50 | 16.7 | 16.8 | 7.57 | 3.15 | 5.10 | 3.19 |
| High | 120 | 59.50 | 16.7 | 16.7 | 7.69 | 2.97 | 5.19 | 3.25 |

These are three graphics presets on one Apple M5 Max CPU/GPU running Chrome 159 headless through ANGLE Metal at 1920×1080, 1×, 60 Hz. The environment caps presentations at 60 Hz. Entry and midrange hardware and a 120 Hz display require separate qualification. Medium fell 0.5 FPS below target. The 120 FPS target remains unverified.

All nine runs began sampling at tick 21 with 479 of the 500 units still active, finished at tick 61 with 402 active and returned replay checkpoint `5031273e` with no winner yet. The selected cohort stayed at 200 in each measured run and at zero in the controls. These results cover the spatial index change in isolation, before the separate GPU pipeline changes.
