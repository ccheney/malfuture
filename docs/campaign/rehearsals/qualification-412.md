# Qualification Report — MALFUTURE: The Last District (#412)

> This report records a previous revision. See the [integration review](../integration-review.md) for current playthroughs, voice counts and release gaps.

*Web and offline desktop release-candidate qualification across all 45 chapters, 5 walkable homes, 10 Last Lift endings, and 8 launch locales.*

- **Source prose:** [`docs/campaign/README.md`](../README.md) · [`docs/campaign/progression.md`](../progression.md) · [`docs/campaign/notes.md`](../notes.md) · [`docs/campaign/operations/README.md`](../operations/README.md)
- **Player docs & release notes:** [`README.md`](../../../README.md) · [`docs/campaign/release-notes.md`](../release-notes.md)
- **Automated qualification suite:** [`tests/campaignQualification412.test.ts`](../../../tests/campaignQualification412.test.ts) · [`src/game/campaign/content/index.ts`](../../../src/game/campaign/content/index.ts)

---

## 1. Linked Verification & Route Reports

| Scope | Issue | Report | Verifier / Suite | Status |
| --- | --- | --- | --- | --- |
| Ironbloom First Shift (Menu → Film → M1 → Home → M2) | `#401` | [`ironbloom-first-shift.md`](ironbloom-first-shift.md) | `tests/campaignFirstShiftRehearsal.test.ts` | PASS |
| Ironbloom Full Campaign (9 chapters + 3 visits) | `#404` | [`ironbloom-campaign.md`](ironbloom-campaign.md) | `tests/campaignVerifyIronbloom404.test.ts` | PASS |
| Glassbone Full Campaign (9 chapters + 3 visits) | `#405` | [`glassbone-campaign.md`](glassbone-campaign.md) | `tests/campaignVerifyGlassbone405.test.ts` | PASS |
| Chitin Full Campaign (9 chapters + 3 visits) | `#406` | [`chitin-campaign.md`](chitin-campaign.md) | `tests/campaignVerifyChitin406.test.ts` | PASS |
| Aurelia Full Campaign (9 chapters + 3 visits) | `#407` | [`aurelia-campaign.md`](aurelia-campaign.md) | `tests/campaignVerifyAurelia407.test.ts` | PASS |
| Rustborn Full Campaign (9 chapters + 3 visits) | `#408` | [`rustborn-campaign.md`](rustborn-campaign.md) | `tests/campaignVerifyRustborn408.test.ts` | PASS |
| Six Shared Battles, Five Final Approaches & Ten Manifests | `#411` | [`shared-battles-reconciliation.md`](shared-battles-reconciliation.md) | `tests/campaignReconcile411.test.ts` | PASS |
| All 8 Locales & Accessible Transcripts | `#409` | [`locales-and-transcripts.md`](locales-and-transcripts.md) | `tests/campaignLocales409.test.ts` | PASS |
| Command Validation, Saves, FoW & Mode Isolation | `#410` | [`parity-and-isolation.md`](parity-and-isolation.md) | `tests/campaignParityIsolation410.test.ts` | PASS |
| Web & Offline Desktop Qualification | `#412` | [`qualification-412.md`](qualification-412.md) | `tests/campaignQualification412.test.ts` | PASS |

---

## 2. Ten Last Lift Ending Checks

Verified end-to-end through `#403` `LastLiftDeliveryController`, `#411` `sharedBattlesReconciliation.ts`, and isolated `CampaignProfileStore` envelopes (10 distinct manifests, exact private closing beats, post-Fracture archive dates unlocked only post-Fracture, zero cross-profile overwrites):

| # | Command | Road | Manifest Option ID | Closing Beat | Profile Isolation | Status |
| ---: | --- | --- | --- | --- | --- | --- |
| 1 | Ironbloom | The bath road (`A2`) | `ironbloom-lift-dies` | `name` (*Apricot Street*) | Verified | PASS |
| 2 | Ironbloom | The bath road (`A2`) | `ironbloom-lift-shop` | `name` (*Apricot Street*) | Verified | PASS |
| 3 | Glassbone | The signal road (`E3`) | `glassbone-lift-racks` | `lesson` (Pell keyboard) | Verified | PASS |
| 4 | Glassbone | The signal road (`E3`) | `glassbone-lift-charts` | `lesson` (Pell keyboard) | Verified | PASS |
| 5 | Chitin | The mine road (`A4`) | `chitin-lift-clutches` | `letter` (*"For you"*, private to Swarm Oracle) | Verified | PASS |
| 6 | Chitin | The mine road (`A4`) | `chitin-lift-mother` | `letter` (*"For you"*, private to Swarm Oracle) | Verified | PASS |
| 7 | Aurelia | The fleet road (`E2`) | `aurelia-lift-column` | `inquiry` (second column) | Verified | PASS |
| 8 | Aurelia | The fleet road (`E2`) | `aurelia-lift-lodgers` | `inquiry` (second column) | Verified | PASS |
| 9 | Rustborn | The school road (`B1`) | `rustborn-lift-buses` | `knock` (`000000` odometer, front door) | Verified | PASS |
| 10 | Rustborn | The school road (`B1`) | `rustborn-lift-yard` | `knock` (`000000` odometer, front door) | Verified | PASS |

---

## 3. Supported 8-Locale Smoke Matrix (Web & Slim Offline Desktop)

Measured against built `dist/assets/locale-*.js` chunks, `src-tauri/locales/tauri.<locale>.conf.json`, `auditCampaignLocaleLayoutBudgets`, `scanCampaignCatalogForLeaks`, and `resolveLocalizedCampaignVoicePlayback`:

| Locale | Keys | Layout Overflows | Leak Scan | Web Chunk Size | Slim Desktop Chunk | Tauri Config | Slim Desktop Voice Mode | Offline Readability |
| --- | ---: | ---: | --- | ---: | ---: | --- | --- | --- |
| `en` | 327 | 0 | 0 violations | 437.55 kB (`122.35 kB` gz) | 437.54 kB (others 415 B) | Present | `native_audio` (40 MP3s) | PASS |
| `de` | 327 | 0 | 0 violations | 452.99 kB | Single-locale pruned | Present | `silent_transcript_recovery` | PASS |
| `es` | 327 | 0 | 0 violations | 464.17 kB | Single-locale pruned | Present | `silent_transcript_recovery` | PASS |
| `ja` | 327 | 0 | 0 violations | 480.27 kB (`135.22 kB` gz) | 480.27 kB (others 415 B) | Present | `silent_transcript_recovery` | PASS |
| `ko` | 327 | 0 | 0 violations | 477.52 kB | Single-locale pruned | Present | `silent_transcript_recovery` | PASS |
| `ru` | 327 | 0 | 0 violations | 604.95 kB | Single-locale pruned | Present | `silent_transcript_recovery` | PASS |
| `uk` | 327 | 0 | 0 violations | 622.33 kB | Single-locale pruned | Present | `silent_transcript_recovery` | PASS |
| `zh-CN` | 327 | 0 | 0 violations | 435.68 kB | Single-locale pruned | Present | `silent_transcript_recovery` | PASS |

- Web build emits all 8 pre-rendered `dist/_i18n/<locale>/index.html` + `manifest.webmanifest` pairs plus all 96 packaged campaign MP3s (`11` score, `45` SFX/chimes, `40` voices).
- Slim desktop builds (`MALFUTURE_BUNDLE_LOCALE=en` & `MALFUTURE_BUNDLE_LOCALE=ja` verified directly) prune all 7 non-target locale bundles to `415 B` stubs and exclude non-target `assets/sfx/voices/<other>/` folders while keeping all 11 campaign score MP3s and 45 campaign SFX/chime MP3s intact.

---

## 4. Performance, Audio & Save-Size Comparison (Campaign vs Existing Modes)

Measured directly on Apple Silicon (macOS arm64, Bun 1.4.5, Node 24.22.1) over 300 deterministic 20 Hz simulation ticks (`dt = 0.05 s`, 50.00 ms tick budget / 16.67 ms 60 fps frame budget) with full `CampaignScenarioEngine` attached for campaign runs:

### Map Load, Simulation Tick, Horizon & Save-Size Matrix

| Scenario | Mode | Play Area | Units / Bldgs | Map Load | Living Surface Mesh | Mean Tick | p95 Tick | Save / Checkpoint Raw | Save / Checkpoint Gzip | Horizon Passes |
| --- | --- | --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| `ironbloom-01` (Quiet) | Campaign | `60×55` | 4 / 2 | 10.83 ms | 1.42 ms (`2,532` tris) | 0.240 ms | 0.379 ms | 176,031 B | 8,221 B | `intact` (living surface + sky dome; space sky/rim/islands off) |
| `rustbasin` 2p (Quiet) | Skirmish | `192×192` | 8 / 6 | 263.86 ms | N/A | 0.236 ms | 0.398 ms | 222,248 B | 18,342 B | `fractured` (unchanged orbital rim + space sky) |
| `ironbloom-09` (Crowded) | Campaign | `135×150` | 88 / 5 | 3.54 ms | 0.60 ms (`2,532` tris) | 0.249 ms | 0.382 ms | 271,846 B | 11,763 B | `intact` |
| `rustborn-08` (Crowded) | Campaign | `175×145` | 88 / 5 | 7.35 ms | 0.49 ms (`2,532` tris) | 0.213 ms | 0.289 ms | 267,751 B | 10,951 B | `intact` |
| `helios-commons` 6p (Crowded) | Skirmish | `192×192` | 36 / 6 | 166.38 ms | N/A | 0.202 ms | 0.369 ms | 251,282 B | 18,965 B | `fractured` |

- **Geometry budget:** All 15 procedural campaign scene props total **2,882 triangles** combined (max single prop **312 triangles**, well under the 1,500-triangle ceiling); the continuous Living Surface outer skirt builds in **0.49–1.42 ms** with **2,532 triangles**.
- **Campaign profile envelope size:**
  - Fresh 5-command profile (`schemaVersion: 1`): **18,483 B** raw / **1,358 B** gzip (`1.33 KiB`).
  - Fully completed 5-command profile (45 chapters, 15 visits, 45 discoveries, 5 Last Lift manifests): **41,224 B** raw / **5,252 B** gzip (`5.13 KiB`).
- **Audio footprint:**
  - 11 campaign score MP3s: **14.01 MiB** (`3.56%` of `assets/music/`)
  - 45 campaign SFX/ambience/chime MP3s: **3.78 MiB** (`4.20%` of `assets/sfx/`)
  - 40 campaign voice MP3s (`en`): **3.02 MiB** (web & `en` desktop); **0.00 MiB** on non-`en` slim desktop builds
  - **Total campaign media:** **20.80 MiB** (web / `en` desktop) · **17.79 MiB** (non-`en` slim desktop) — **zero blockers**.

---

## 5. Browser Profile, Offline Desktop & Zero-Generation-Service Audit

- **Fresh browser startup:** `StorageManager` initializes clean v1 profiles in isolated `malfuture.campaignProfiles.v1` keys without touching skirmish saves (`malfuture_save_v2:*`).
- **Upgraded browser profile:** Legacy `malfuture.campaignProfiles.v0` payloads auto-migrate to v1 preserving completed missions and story flags, persist shadow-copy `.bak`, and remove the retired legacy key.
- **Corrupt write recovery:** Corrupted primary envelopes automatically fall back to `.bak` and quarantine raw damaged bytes under `.quarantine` without interrupting startup.
- **Offline desktop lifecycle (`tauri://localhost`):** Verified startup → live chapter simulation → checkpoint save → simulated unexpected exit (`interrupted` state) → checkpoint retry with exact tick parity → chapters 1..9 & visits completion → Last Lift manifest commit → clean return to skirmish (`isCampaignMap === false`, `campaignRuntime === null`, `fractured` orbital horizon).
- **Zero generation services:** All 96 local MP3s, 3 provenance JSON files, 15 procedural props, 8 locale JSON catalogs, 70 civilian archive documents, and 20 broadcast scripts resolve locally with zero remote URLs or external API dependencies.

---

## 6. Assembled Revision Verification Results

- `ASDF_NODEJS_VERSION=24.22.1 bun run verify:all` (**PASS — exit code 0 in 2m 24s**):
  - `vp check`: **1,075** files formatted; **0 warnings, 0 lint errors, 0 type errors** across **978** files
  - `verify:release`: **5/5** desktop installer schedule, receipt assembly, Studio guard, staging, and Ed25519 signature tests passed
  - `verify:shaders`: **32/32** WebGL2 shaders compiled and validated in `114.9 ms`
  - `cpd`: **0 clones · 0.0% duplication** across **790** files
  - `vp test`: **251/251** test files (**2,284/2,284** tests) passed in `141.75 s`
  - `vp build`: **747** modules built cleanly in `694 ms` (`dist/assets/index-*.js` + all 8 `locale-*.js` chunks + all 96 campaign MP3s + 8 `_i18n` HTML/manifest bundles)
- `cargo test --manifest-path src-tauri/Cargo.toml`: **PASS — 8/8 Rust desktop unit tests passed** (API proxy allowlist, external URL scheme filter, 8-locale title/normalization, ML-KEM-768 & ML-DSA-65 PQC interop).
- `ASDF_NODEJS_VERSION=24.22.1 bun tools/rehearse-campaign.mjs --all`: **PASS — exit code 0** across all named rehearsal samples.
- `MALFUTURE_BUNDLE_LOCALE=en bun run build` & `MALFUTURE_BUNDLE_LOCALE=ja bun run build`: **PASS — 682 ms / 610 ms**, single-locale chunk & voice pruning verified.
