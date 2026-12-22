# Campaign Score Production & Packaging Ledger · The Last District

[The Last District](README.md) · [Audio Cue Sheet](audio-cue-sheet.md) · [Battlefield Audio](../battlefield-audio.md) · Issue `#346`

This document records the complete score audit, Suno MCP production ledger, EBU R128 mastering verification, five-command mix-role mappings, crossfade transition rules, and Fracture three-note chime guard for **MALFUTURE: The Last District**.

Machine-readable contracts and runtime playback live in:
- [scoreCatalog.ts](../../src/engine/campaign/scoreCatalog.ts) — 46-track library audit table, 11 packaged campaign score entries, five-command mix profiles (`opening`, `briefing`, `quiet`, `battle`, `handoff`, `fracture`, `aftermath`), transition rules, and Fracture-only 3-note guard.
- [scoreController.ts](../../src/engine/campaign/scoreController.ts) — dual-deck `CampaignScoreController` supporting local playback, cutscene/briefing skip, equal-power and breath-cut crossfades, voice/chime/PTT ducking, independent music volume, and `resolveAssetUrl` routing for web and offline desktop builds.
- [provenance.json](../../assets/music/campaign/provenance.json) — structured Suno MCP clip IDs, rejected sibling takes, loudness metrics, and credit ledger.
- [campaignScore.test.ts](../../tests/campaignScore.test.ts) — automated verification across every asset, mix role, guard, and playback state.

---

## 1. Suno MCP Credit Ledger & Production Summary

- **Provider & model**: Suno MCP (`v6`, `instrumental: true`)
- **Starting download credits**: `18` (following `#328`'s single paid audition clip `4dc9c2b4-c98e-4238-925c-92e6979d92e0`)
- **Download credits spent in `#346`**: `10` (1 credit per newly downloaded winning take; `vesper-opening-nine` reused `#328`'s already-paid clip at **0 credits**)
- **Download credits remaining in reserve**: **`8`**
- **Total packaged campaign score files**: **11** audio-only MP3 files under `assets/music/campaign/` (`14.0 MiB` / `14.7 MB` total, `128 kbps`, `44.1 kHz`, stereo, `0` attached cover streams)
- **Audition rigor**: All 22 generated takes across 11 sessions were auditioned via Suno `audio-listen` before downloading a single file. Four takes were explicitly rejected for leaking premature bell/chime motifs (`3feb771e`, `c4787aa0`, `9b19f07f`, `e441ff37`), and `chitin-sea-song-spoons` was regenerated cleanly (`v2`) so the winning take hit C minor with authentic cello, wooden flute/ocarina, and spoon percussion while remaining 100% chime-free.

---

## 2. Suno MCP Provenance & Audition Selection Ledger (11 Tracks)

Every track is anchored in the **C minor / C modal** harmonic family (matching `#328`'s C5 → G5 civic departure chime), resolving into relative Eb major for Pell's closing keyboard lesson and radiant open C major **strictly at the Fracture**.

| Track ID | Cue ID | Mix Role | Command | Winning Suno `sourceId` | Rejected Sibling(s) | Credits | Key · BPM | Rating | Audition Decision |
| --- | --- | --- | --- | --- | --- | ---: | --- | ---: | --- |
| `vesper-opening-nine` | `comm:score:vesper-opening-nine` | `opening` (`briefing`) | Shared | `suno:4dc9c2b4-c98e-4238-925c-92e6979d92e0` | `78934e48` | 0 | C minor · 85.0 | 8/10 | Reused `#328` paid clip (0 credits); warm wet harbor morning, clear voice/street pocket, no vocals or 3-note chime. |
| `ironbloom-hall-march` | `comm:score:ironbloom-hall-march` | `battle` | Ironbloom | `suno:51f7b126-ea35-4856-b9f3-7beb4e23fe02` | `6140faf9` | 1 | C minor · 114.5 | 8/10 | Picked over `6140faf9` (D# major) for strict C minor lock; additive stomp → snare/kettle → brass → xylophone; 2.5 s tail fade smoothed abrupt end. |
| `ironbloom-band-loop` | `comm:score:ironbloom-band-loop` | `briefing` (`quiet`) | Ironbloom | `suno:5063827b-d96b-4419-b4bf-12c4ff74ebdb` | `3feb771e` | 1 | C minor · 91.8 | 8/10 | Rejected `3feb771e` for leaking a 3-note chime; winning take delivers crisp loopable 4/4 mechanical groove with Rhodes & dialogue headroom. |
| `glassbone-dema-sol-club` | `comm:score:glassbone-dema-sol-club` | `briefing` (`quiet`) | Glassbone | `suno:d403fa89-877a-4605-a110-a236a9ab3c26` | `c4787aa0` | 1 | C minor · 115.0 | 9/10 | Rejected `c4787aa0` for leaking a station bell at 0:08/0:23; winning take nails railing arpeggios, warm analog kick, and rain-muted chords. |
| `glassbone-piano-lesson` | `comm:score:glassbone-piano-lesson` | `aftermath` (`quiet`) | Glassbone | `suno:21a1b013-d563-4374-9d35-e7bcb2025289` | `51325ceb` | 1 | Eb major · 70.2 | 10/10 | Rated 10/10 over `51325ceb` (9/10); unadorned solo felt/portable keyboard opening haltingly and resolving warmly in a quiet room. |
| `chitin-heartbeat-swallow` | `comm:score:chitin-heartbeat-swallow` | `battle` | Chitin | `suno:336be9fc-14ee-4ce6-8929-d19ed2cfdcec` | `9b19f07f` | 1 | C minor · 90.0 | 9/10 | Rejected `9b19f07f` for leaking a 3-note chime at 0:05 and dense midrange; winning take swells colossal sub-bass heartbeat cleanly under dark strings. |
| `chitin-sea-song-spoons` | `comm:score:chitin-sea-song-spoons` | `quiet` (`briefing`) | Chitin | `suno:ea5e0a7d-c6d7-466c-b992-aa2b4c4771c6` | `6e6552a7`, `a65690a3`, `e441ff37` | 1 | C minor · 74.4 | 9/10 | Regenerated `v2` after `v1` gave solo piano (`a65690a3`) and a leaked 3-note chime (`e441ff37`); `ea5e0a7d` locks C minor over `6e6552a7` (G minor). |
| `aurelia-company-hymn` | `comm:score:aurelia-company-hymn` | `briefing` (`quiet`) | Aurelia | `suno:3c5a30af-c677-4e1e-a198-e9320715edad` | `86711a8c` | 1 | C major · 72.6 | 9/10 | Picked over `86711a8c` (F major) for C tonic alignment; muffled underwater opening clears into chamber strings, French horn, and glassy organ. |
| `rustborn-dance-printer` | `comm:score:rustborn-dance-printer` | `battle` (`briefing`) | Rustborn | `suno:19dfba08-cf78-48f8-8f03-cab70bf57a99` | `f0afa903` | 1 | C minor · 118.0 | 9/10 | Rated 9/10 over `f0afa903` (8/10); impact-printer clicks accelerate cleanly into gritty desert analog bass and garage road-funk. |
| `day12-core-relay` | `score:campaign:day12-core-relay` | `handoff` | Shared (5 cmds) | `suno:72835eb6-70c9-4902-9fdc-a6024afd62bd` | `d8597c95` | 1 | C minor · 117.3 | 10/10 | Rated 10/10; weaves glass arpeggios, cello ostinato, analog bass, muted brass, and industrial snare with unresolved tension and zero bell chimes. |
| **`fracture-containment-coda`** | `comm:score:fracture-containment-coda` | **`fracture`** | **Fracture ONLY** | `suno:546a5114-c2da-4194-a684-ed108ca51d1f` | `e1bfb18b` | 1 | C major · 76.0 | 10/10 | **FRACTURE ONLY (`unlockGate: 'fracture_only'`)**. Rated 10/10 over `e1bfb18b` (8/10); luminous resonant chime shimmer + soaring cello swell. |

---

## 3. Mastered Loudness & True-Peak Verification Table

All 11 files were processed from raw Suno downloads using `ffmpeg` two-pass linear EBU R128 loudness normalization, dead-air trimming (`silencedetect` at −55 dB), 25 ms click-safe fade-in, musical tail fade-out, cover-art stripping (`-vn -map 0:a:0 -map_metadata -1`), and `libmp3lame` encoding at `128 kbps`, `44.1 kHz`, stereo.

Every file meets the `#328` score loudness budget (`−22.0 to −15.0 LUFS`) and sits safely below the `−1.5 dBFS` true-peak ceiling.

| Packaged File (`assets/music/campaign/`) | Mix Role | Unlock Gate | Dur (s) | Size (KB) | Bitrate | Integrated LUFS | LRA (LU) | True Peak | Mean RMS |
| --- | --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `vesper-opening-nine.mp3` | `opening` | `campaign_open` | 60.45 | 946 | 128 kbps | −17.4 | 3.8 | −6.1 dBFS | −18.5 dB |
| `ironbloom-hall-march.mp3` | `battle` | `campaign_open` | 94.46 | 1,477 | 128 kbps | −16.4 | 4.6 | −3.8 dBFS | −19.1 dB |
| `ironbloom-band-loop.mp3` | `briefing` | `campaign_open` | 74.24 | 1,161 | 128 kbps | −17.8 | 7.3 | −5.5 dBFS | −18.8 dB |
| `glassbone-dema-sol-club.mp3` | `briefing` | `campaign_open` | 74.80 | 1,170 | 128 kbps | −17.9 | 2.5 | −6.5 dBFS | −18.4 dB |
| `glassbone-piano-lesson.mp3` | `aftermath` | `campaign_open` | 78.27 | 1,224 | 128 kbps | −18.4 | 6.4 | −5.5 dBFS | −20.7 dB |
| `chitin-heartbeat-swallow.mp3` | `battle` | `campaign_open` | 93.66 | 1,465 | 128 kbps | −16.4 | 6.2 | −4.2 dBFS | −17.3 dB |
| `chitin-sea-song-spoons.mp3` | `quiet` | `campaign_open` | 77.85 | 1,218 | 128 kbps | −17.9 | 9.2 | −4.4 dBFS | −20.2 dB |
| `aurelia-company-hymn.mp3` | `briefing` | `campaign_open` | 84.41 | 1,320 | 128 kbps | −17.9 | 3.9 | −6.6 dBFS | −20.3 dB |
| `rustborn-dance-printer.mp3` | `battle` | `campaign_open` | 84.30 | 1,318 | 128 kbps | −16.3 | 6.5 | −5.0 dBFS | −18.1 dB |
| `day12-core-relay.mp3` | `handoff` | `campaign_open` | 94.96 | 1,485 | 128 kbps | −16.8 | 6.6 | −4.6 dBFS | −18.8 dB |
| **`fracture-containment-coda.mp3`** | **`fracture`** | **`fracture_only`** | 100.00 | 1,564 | 128 kbps | −16.9 | 5.0 | −4.1 dBFS | −19.1 dB |

---

## 4. Named Library Track Audit (46 Tracks + 3 Discovery Stingers)

Before generating any new song, all **46 named library tracks** and **3 discovery stingers** referenced in [audio-cue-sheet.md](audio-cue-sheet.md) were audited programmatically against `assets/music/*.mp3` and `TRACK_MAP` in `src/engine/music.ts`.

### Audit Findings
1. **100% presence & catalog parity**: All 46 library music MP3s and all 3 stinger MP3s exist on disk and match `TRACK_MAP` / `DISCOVERY_STINGERS` (0 missing files, 0 orphaned IDs).
2. **Loudness mismatch identified & compensated at runtime**: While 23 of the 46 library tracks sit comfortably inside the campaign score loudness band (`−17.3 to −15.5 LUFS`), **23 tracks measure hotter than −15.5 LUFS** (19 above −15.0 LUFS, peaking at `singularity-chase` `−11.0 LUFS / 0.0 dBFS` and `nomad-convoy` `−11.1 LUFS / +0.3 dBFS`). Rather than mutating shared skirmish MP3 files, `CampaignScoreController` applies per-track `playbackGainTrimDb` from `NAMED_LIBRARY_SCORE_AUDIT` so library-to-campaign crossfades match seamlessly around `−16.5 LUFS`.

| Library Track ID | BPM | Mood | Beatless | Dur (s) | Measured LUFS | True Peak | Runtime Trim | Campaign Mix Role | Spotted Scenes |
| --- | ---: | --- | :---: | ---: | ---: | ---: | ---: | --- | --- |
| `acid-harbor` | 92 | battle | no | 199.96 | −13.1 | −3.2 dBFS | −3.4 dB | `battle` | `ironbloom-06` |
| `acid-tempest` | 152 | cataclysm | no | 164.56 | −14.3 | −3.7 dBFS | −2.2 dB | `battle` | `chitin-06` |
| `amber-relay` | 94 | ambient | no | 193.96 | −14.0 | −3.8 dBFS | −2.5 dB | `briefing` | `aurelia-04` |
| `aurelia-citadel` | 108 | battle | no | 180.00 | −12.5 | −0.1 dBFS | −4.0 dB | `battle` | `aurelia-09` |
| `azure-overpass` | 58 | ambient | yes | 202.80 | −16.1 | −5.1 dBFS | 0.0 dB | `quiet` | `glassbone-home`, `visit-1`, `visit-3` |
| `bioluminescent-tide` | 80 | ambient | no | 164.96 | −15.7 | −4.8 dBFS | 0.0 dB | `briefing` | `chitin-02` |
| `blast-plate-advance` | 130 | battle | no | 185.20 | −15.2 | −4.4 dBFS | −1.3 dB | `battle` | `ironbloom-07` |
| `causeway-neon` | 102 | battle | no | 189.96 | −14.0 | −4.5 dBFS | −2.5 dB | `battle` | `rustborn-04` |
| `chitin-stampede` | 144 | battle | no | 187.16 | −14.1 | −2.6 dBFS | −2.4 dB | `battle` | `chitin-05` |
| `citadel-vespers` | 74 | ambient | no | 165.60 | −15.6 | −4.4 dBFS | 0.0 dB | `briefing` | `broadcast-3-public-hearing`, `ironbloom-09` |
| `cobalt-drizzle` | 60 | ambient | yes | 198.36 | −16.3 | −4.2 dBFS | 0.0 dB | `quiet` | `glassbone-01` |
| `copper-horizon` | 56 | ambient | yes | 204.80 | −15.5 | −4.6 dBFS | 0.0 dB | `quiet` | `rustborn-06` |
| `core-extraction` | 154 | cataclysm | no | 164.24 | −14.8 | −3.5 dBFS | −1.7 dB | `battle` | `chitin-09` |
| `ghost-frequency` | 78 | ambient | no | 203.20 | −16.4 | −4.5 dBFS | 0.0 dB | `briefing` | `broadcast-2-after-four`, `glassbone-07` |
| `glass-atrium` | 60 | ambient | yes | 202.80 | −16.1 | −4.9 dBFS | 0.0 dB | `quiet` | `glassbone-02`, `glassbone-closing` |
| `glassbone-resonance` | 112 | battle | no | 153.60 | −15.0 | −4.7 dBFS | −1.5 dB | `battle` | `glassbone-home`, `glassbone-visit-2` |
| `halcyon-foundry` | 90 | ambient | no | 165.00 | −16.3 | −4.4 dBFS | 0.0 dB | `briefing` | `ironbloom-02` |
| `iron-juggernaut` | 142 | cataclysm | no | 164.60 | −13.8 | −3.4 dBFS | −2.7 dB | `battle` | `ironbloom-08` |
| `ironbloom-foundry` | 98 | battle | no | 152.76 | −13.7 | −3.0 dBFS | −2.8 dB | `battle` | `ironbloom-05` |
| `low-orbit-calm` | 54 | ambient | yes | 213.96 | −16.0 | −4.4 dBFS | 0.0 dB | `quiet` | `aurelia-06`, `aurelia-closing`, `the-fracture-last-lift` |
| `mycelial-drift` | 84 | ambient | no | 182.24 | −13.1 | −4.0 dBFS | −3.4 dB | `briefing` | `chitin-01` |
| `neon-underpass` | 76 | ambient | no | 187.92 | −16.3 | −4.1 dBFS | 0.0 dB | `briefing` | `glassbone-04` |
| `nomad-convoy` | 138 | battle | no | 150.00 | −11.1 | +0.3 dBFS | −5.4 dB | `battle` | `rustborn-08` |
| `orbital-burn` | 138 | battle | no | 197.20 | −14.6 | −2.8 dBFS | −1.9 dB | `battle` | `aurelia-06` |
| `overpass-lullaby` | 76 | ambient | no | 165.60 | −16.1 | −5.6 dBFS | 0.0 dB | `briefing` | `transition-campaign-desk`, `ironbloom-home/visits/closing` |
| `quiet-foundry` | 55 | ambient | yes | 208.00 | −16.4 | −4.2 dBFS | 0.0 dB | `quiet` | `ironbloom-01` |
| `rust-twilight` | 56 | ambient | yes | 188.00 | −16.5 | −4.9 dBFS | 0.0 dB | `quiet` | `transition-mission-to-home`, `rustborn-home/visits/09/closing` |
| `rustbasin-drift` | 96 | ambient | no | 187.96 | −14.9 | −5.4 dBFS | −1.6 dB | `briefing` | `rustborn-01` |
| `rustwind-relay` | 84 | ambient | no | 164.92 | −15.8 | −5.1 dBFS | 0.0 dB | `briefing` | `rustborn-07` |
| `scrapyard-siege` | 128 | battle | no | 181.20 | −15.6 | −5.6 dBFS | 0.0 dB | `battle` | `rustborn-03` |
| `singularity-chase` | 152 | cataclysm | no | 45.00 | −11.0 | 0.0 dBFS | −5.5 dB | `battle` | `glassbone-09` |
| `skyline-mist` | 64 | ambient | yes | 204.00 | −15.9 | −4.6 dBFS | 0.0 dB | `quiet` | `aurelia-08` |
| `slag-rain` | 86 | ambient | no | 202.00 | −13.8 | −4.0 dBFS | −2.7 dB | `briefing` | `ironbloom-03` |
| `solarpunk-canopy-morning` | 100 | ambient | no | 149.92 | −14.3 | −3.2 dBFS | −2.2 dB | `briefing` | `aurelia-02` |
| `solarpunk-equinox-reckoning` | 144 | cataclysm | no | 159.80 | −15.4 | −4.3 dBFS | −1.1 dB | `battle` | `aurelia-07` |
| `solitude-tower` | 62 | ambient | yes | 219.20 | −14.7 | −3.9 dBFS | −1.8 dB | `quiet` | `aurelia-home`, `visit-1..3` |
| `spore-canopy` | 62 | ambient | yes | 209.96 | −16.6 | −5.1 dBFS | 0.0 dB | `quiet` | `chitin-home`, `visits`, `03/07/08/closing` |
| `sublevel-haze` | 90 | ambient | no | 213.96 | −14.7 | −5.2 dBFS | −1.8 dB | `briefing` | `glassbone-05`, `chitin-04` |
| `sunken-garden` | 60 | ambient | yes | 204.00 | −15.5 | −5.1 dBFS | 0.0 dB | `quiet` | `glassbone-08` |
| `tectonic-fracture` | 136 | cataclysm | no | 164.80 | −14.4 | −3.6 dBFS | −2.1 dB | `battle` | `the-fracture-last-lift` (seismic rupture phase) |
| `theme-frontier-canyon-convoy` | 122 | battle | no | 74.76 | −16.6 | −5.4 dBFS | 0.0 dB | `battle` | `rustborn-05` |
| `theme-frontier-dust-pulse` | 96 | ambient | no | 75.00 | −16.3 | −4.2 dBFS | 0.0 dB | `briefing` | `rustborn-02` |
| `theme-sunken-harbor-tide` | 92 | ambient | no | 74.80 | −17.3 | −5.4 dBFS | 0.0 dB | `briefing` | `glassbone-06`, `aurelia-01` |
| `velvet-megaplex` | 58 | ambient | yes | 218.00 | −16.5 | −4.6 dBFS | 0.0 dB | `quiet` | `glassbone-03` |
| `verdigris-transit` | 86 | ambient | no | 165.08 | −15.2 | −3.7 dBFS | −1.3 dB | `briefing` | `ironbloom-04`, `aurelia-05` |
| `vitrix-wind` | 60 | ambient | yes | 224.96 | −16.4 | −4.4 dBFS | 0.0 dB | `quiet` | `aurelia-03` |

Audited discovery stingers (`assets/music/stingers/`):
- `discover-bio-glade.mp3` (2.00 s, −16.3 LUFS, −5.1 dBFS)
- `discover-toll-checkpoint.mp3` (2.00 s, −14.3 LUFS, −2.6 dBFS)
- `discover-tunnel-portal.mp3` (2.00 s, −14.9 LUFS, −4.7 dBFS)

---

## 5. Five-Command Mix Roles & Transition Guide

### Primary Score Mapping by Command and Mix Role

| Mix Role | Ironbloom | Glassbone | Chitin | Aurelia | Rustborn | Chime Gate |
| --- | --- | --- | --- | --- | --- | --- |
| `opening` | `vesper-opening-nine` | `vesper-opening-nine` | `vesper-opening-nine` | `vesper-opening-nine` | `vesper-opening-nine` | 2-note max |
| `briefing` | `ironbloom-band-loop` | `glassbone-dema-sol-club` | `chitin-sea-song-spoons` | `aurelia-company-hymn` | `rust-twilight` | 2-note max |
| `quiet` | `quiet-foundry` | `azure-overpass` | `spore-canopy` | `solitude-tower` | `rust-twilight` | 2-note max |
| `battle` | `ironbloom-hall-march` | `glassbone-resonance` | `chitin-heartbeat-swallow` | `aurelia-citadel` | `rustborn-dance-printer` | 2-note max |
| `handoff` | `day12-core-relay` | `day12-core-relay` | `day12-core-relay` | `day12-core-relay` | `day12-core-relay` | 2-note max |
| **`fracture`** | **`fracture-containment-coda`** | **`fracture-containment-coda`** | **`fracture-containment-coda`** | **`fracture-containment-coda`** | **`fracture-containment-coda`** | **3-NOTE UNLOCKED** |
| `aftermath` | `overpass-lullaby` | `glassbone-piano-lesson` | `spore-canopy` | `low-orbit-calm` | `rust-twilight` | Post-Fracture coda (no civic bell) |

### Transition Crossfade & Ducking Contract

| Transition | Duration | Curve | Musical Purpose |
| --- | ---: | --- | --- |
| `opening` → `briefing` | 1.80 s | Equal-power (`cos`/`sin`) | Settles the Number Nine arrival into the player's command desk. |
| `briefing` → `quiet` | 2.00 s | Equal-power | Opens into home base or patrol quiet without percussive jolt. |
| `quiet` / `briefing` → `battle` | 1.20 s | Equal-power | Crisp engagement lift matching C minor tempo families. |
| `battle` → `quiet` | 2.40 s | Equal-power | Measured post-combat cooldown back into exploration or hub calm. |
| `battle` / `quiet` → `handoff` | 1.00 s | Equal-power | Locks into `day12-core-relay` (117.3 BPM) as the Core hits the exchange plate. |
| `handoff` / `*` → **`fracture`** | **0.35 s** | **`breath_cut`** | Drops outgoing music in the first 40% (140 ms), holds a crisp open-air breath for the third departure note (`C6`), then blooms into `fracture-containment-coda`. |
| `fracture` → `aftermath` | 3.00 s | Equal-power | Slow orbital dissolve from broken Vesper into each command's personal closing room. |
| Cutscene / Briefing **Skip** | 0.15 s (or 0 s) | Quick-fade / hard cut | Cancels active ducking timers, halts any inactive deck immediately, and prevents orphan audio or stale load callbacks. |
| **Voice / Chime Ducking** | 40 ms attack / 280–350 ms release | Exponential + 2.35 kHz −3 dB notch | Ducks score by −5.5 dB under departure chimes (`0.5309` gain) and speech; takes `min(voice, chime, ptt)` so overlapping layers never release early. |

---

## 6. Runtime Verification (Browser & Offline Builds)

- **Zero remote URLs**: Every score path resolves via `resolveAssetUrl('./assets/music/...')`, serving cleanly from web root (`/`), share-link routes (`/r/:id`), and offline desktop bundles (`tauri://localhost/`, `file://`, relative `./assets/`).
- **Bundle packaging**: `vite.config.ts` (`shouldCopyStaticAsset`) includes every file under `assets/music/campaign/` in `dist/assets/music/campaign/` for both full web builds and single-locale Tauri desktop builds.
- **Independent music volume**: Adjusting `musicVolume` or toggling `musicMuted` scales only music decks and never alters SFX or voice bus levels.
